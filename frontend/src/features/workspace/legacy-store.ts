/** Retired local workflow, retained only for regression tests until PR5. */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { isDemo } from "@/lib/demo";
import { exams, rooms } from "@/features/planning/mock-data";
import { mergeTags, nextProposalVersion, type Constraints, type Cycle, type ImportAudit, type ImportBatch, type ImportRecord, type EditableReference, type Proposal, type ReferenceChange, type ReferenceData, type RegistrationDecision, type Term, type UndoResult, UNDO_LIMIT } from "./model";
import { generateProposal, getPendingEvents, sittingProblems } from "./scheduling";

const sampleData: ReferenceData = {
  exams: exams.map((exam) => ({
    code: `DEMO-${exam.id.slice(2)}`, title: exam.title, program: exam.program,
    spo: exam.spo, semester: String(exam.semester), requirement: exam.flags.includes("repeater") ? "Compulsory repeater" : "Mandatory",
    format: exam.flags.includes("digital") ? "digital" : "written",
    duration: exam.durationMinutes, examiner: exam.examiner, estimate: exam.estimatedStudents,
  })),
  rooms: rooms.map((room) => ({
    code: room.name.toUpperCase(), name: room.name, capacity: room.capacity,
    equipment: room.type === "lab" ? "Computer lab" : "", digital: room.type === "lab",
  })),
  mappings: [],
  history: [],
};

function upsert<T>(existing: T[], incoming: T[], key: (entry: T) => string) {
  const indexed = new Map(existing.map((entry) => [key(entry), entry]));
  for (const entry of incoming) indexed.set(key(entry), entry);
  return [...indexed.values()];
}

export function referenceKey(kind: keyof ReferenceData, row: ReferenceData[keyof ReferenceData][number]) {
  if (kind === "exams" && "program" in row) return JSON.stringify([row.code, row.program, row.spo]);
  if (kind === "history") return JSON.stringify(Object.values(row));
  return row.code;
}

type ReferenceKind = keyof ReferenceData;
type ReferenceRow = ReferenceData[ReferenceKind][number];

/** The rows of one kind that differ between two reference states, as changes from old to new. */
function diffReference(kind: ReferenceKind, before: ReferenceData, after: ReferenceData): ReferenceChange[] {
  const previous = new Map<string, ReferenceRow>(before[kind].map((row) => [referenceKey(kind, row), row]));
  return after[kind].flatMap((row) => {
    const key = referenceKey(kind, row);
    const old = previous.get(key);
    return old && JSON.stringify(old) === JSON.stringify(row) ? [] : [{ key, before: old, after: row }];
  });
}

/**
 * Only the newest import of each kind can be undone, so an undo always restores the state from just before it.
 * Kinds never touch each other's rows, so each kind keeps its own stack.
 */
export function latestImport(imports: ImportRecord[], kind: ImportRecord["kind"]) {
  return imports.find((record) => record.kind === kind && !record.undone);
}

/** Validate the complete candidate graph before committing a mapping undo. */
function hasMappingLoop(rows: ReferenceData["mappings"]) {
  const links = new Map(rows.map(({ code, sharedCode }) => [code, sharedCode]));
  const checked = new Set<string>();
  for (const start of links.keys()) {
    const path = new Set<string>();
    let cursor: string | undefined = start;
    while (cursor !== undefined && !checked.has(cursor)) {
      if (path.has(cursor)) return true;
      path.add(cursor);
      cursor = links.get(cursor);
    }
    for (const code of path) checked.add(code);
  }
  return false;
}

type WorkspaceStore = {
  reference: ReferenceData;
  referenceRevision: number;
  imports: ImportRecord[];
  cycles: Cycle[];
  deleteCycle: (id: string) => void;
  createCycle: (term: Term, year: number, constraints: Constraints) => string;
  importData: (batch: ImportBatch, filename: string, cycleId?: string, audit?: ImportAudit) => void;
  referenceImportUndo?: { id: string; reference: ReferenceData };
  /** Undo the newest import of one kind (last in, first out). Rows changed since that import are kept. */
  undoLatestImport: (kind: ReferenceKind) => UndoResult | undefined;
  undoRegistrationImport: (cycleId: string) => void;
  editReference: (previous: EditableReference, updated: EditableReference) => string | undefined;
  setRegistrationDecision: (cycleId: string, code: string, decision: RegistrationDecision) => void;
  updateConstraints: (cycleId: string, constraints: Constraints) => void;
  acceptProposal: (cycleId: string, proposal: Proposal, base?: Proposal) => boolean;
  saveProposal: (cycleId: string, proposal: Proposal) => void;
  confirm: (cycleId: string, id: string) => boolean;
  deleteConfirmedProposal: (cycleId: string, id: string) => void;
};

export const useWorkspace = create<WorkspaceStore>()(persist((set, get) => {
  const updateCycle = (id: string, update: (cycle: Cycle) => Cycle) => {
    set((state) => ({ cycles: state.cycles.map((cycle) => cycle.id === id ? update(cycle) : cycle) }));
  };
  return {
    reference: isDemo ? sampleData : { exams: [], rooms: [], mappings: [], history: [] },
    referenceRevision: 0,
    imports: [],
    cycles: [],
    deleteCycle: (id) => set((state) => ({ cycles: state.cycles.filter((cycle) => cycle.id !== id) })),
    createCycle: (term, year, constraints) => {
      const state = get();
      const existing = state.cycles.find((cycle) => cycle.term === term && cycle.year === year);
      if (existing) return existing.id;
      const cycle: Cycle = { id: `${term.toLowerCase()}-${year}`, term, year, constraints, registrations: null, revision: 0, proposals: [] };
      const first = generateProposal(cycle, state.reference, state.referenceRevision);
      if (first) cycle.proposals = [first];
      set({ cycles: [...state.cycles, cycle] });
      return cycle.id;
    },
    importData: (batch, file, cycleId, audit) => {
      if (batch.kind === "registrations") {
        if (cycleId) {
          updateCycle(cycleId, (cycle) => ({
            ...cycle, revision: cycle.revision + 1,
            registrationImport: {
              file, previous: cycle.registrations, previousConflicts: cycle.registrationConflicts,
              previousSource: cycle.registrationSource, previousDetails: cycle.registrationDetails,
            },
            registrationConflicts: batch.conflictPairs,
            registrationDetails: Object.fromEntries(batch.rows.flatMap(({ code, details }) => details ? [[code, details]] : [])),
            registrationSource: { historical: Boolean(batch.historical), term: batch.sourceTerm ?? undefined },
            registrations: Object.fromEntries(batch.rows.map(({ code, students }) => [code, students])),
          }));
        }
        return;
      }
      set((state) => {
        const reference = { ...state.reference };
        switch (batch.kind) {
          case "exams":
            reference.exams = upsert(reference.exams, batch.rows.map((exam) => {
              const existing = reference.exams.find((item) => referenceKey("exams", item) === referenceKey("exams", exam));
              return { ...exam, tags: mergeTags(existing?.tags, exam.tags) };
            }), (exam) => referenceKey("exams", exam));
            break;
          case "mappings":
            reference.mappings = upsert(reference.mappings, batch.rows, (mapping) => mapping.code);
            break;
          case "rooms":
            reference.rooms = upsert(reference.rooms, batch.rows, (room) => room.code);
            break;
          case "history":
            reference.history = upsert(reference.history, batch.rows, (entry) => JSON.stringify(Object.values(entry)));
            break;
        }
        const record = {
          id: crypto.randomUUID(), file, kind: batch.kind, count: batch.rows.length, date: new Date().toISOString(), audit,
          changes: diffReference(batch.kind, state.reference, reference),
        };
        return {
          reference, referenceRevision: state.referenceRevision + 1,
          imports: [record, ...state.imports].map((item, index) =>
            index >= UNDO_LIMIT && item.changes ? { ...item, changes: undefined } : item),
          referenceImportUndo: undefined,
        };
      });
    },
    undoLatestImport: (kind) => {
      const { referenceImportUndo, imports, referenceRevision } = get();
      const record = latestImport(imports, kind);
      // Imports saved before change tracking: the last one can still be undone from its snapshot.
      const changes = record && (record.changes ?? (referenceImportUndo?.id === record.id
        ? diffReference(kind, referenceImportUndo.reference, get().reference) : undefined));
      if (!record || !changes) return undefined;
      const result: UndoResult = { file: record.file, restored: 0, kept: 0 };
      let rows: ReferenceRow[] = get().reference[kind];
      for (const change of changes) {
        const index = rows.findIndex((row) => referenceKey(kind, row) === change.key);
        // Rows edited by hand since the import stay as they are.
        if (index < 0 || JSON.stringify(rows[index]) !== JSON.stringify(change.after)) {
          result.kept += 1;
          continue;
        }
        rows = change.before
          ? rows.map((row, position) => position === index ? change.before! : row)
          : rows.filter((_, position) => position !== index);
        result.restored += 1;
      }
      // Restoring old rows alongside preserved manual edits can introduce a loop.
      // Reject the whole undo so neither data nor its undo history is partly changed.
      if (kind === "mappings" && hasMappingLoop(rows as ReferenceData["mappings"])) {
        return {
          file: record.file, restored: 0, kept: 0,
          error: "Undo would create a circular exam mapping. Adjust the manually edited mappings and try again. No data was changed.",
        };
      }
      set({
        reference: { ...get().reference, [kind]: rows },
        referenceRevision: referenceRevision + 1,
        imports: imports.map((item) => item.id === record.id ? { ...item, undone: true, changes: undefined } : item),
        referenceImportUndo: referenceImportUndo?.id === record.id ? undefined : referenceImportUndo,
      });
      return result;
    },
    undoRegistrationImport: (id) => updateCycle(id, (cycle) => cycle.registrationImport ? {
      ...cycle, registrations: cycle.registrationImport.previous, registrationConflicts: cycle.registrationImport.previousConflicts,
      registrationSource: cycle.registrationImport.previousSource, registrationDetails: cycle.registrationImport.previousDetails,
      registrationImport: undefined,
      revision: cycle.revision + 1,
    } : cycle),
    editReference: (previous, updated) => {
      if (previous.kind !== updated.kind) return "The reference record type changed.";
      const { reference, referenceRevision } = get();
      const kind = previous.kind;
      const records: ReferenceData[keyof ReferenceData][number][] = reference[kind];
      const originalKey = referenceKey(kind, previous.row);
      const nextKey = referenceKey(kind, updated.row);
      if (!records.some((item) => referenceKey(kind, item) === originalKey)) return "The original record is no longer available.";
      if (originalKey !== nextKey && records.some((item) => referenceKey(kind, item) === nextKey)) {
        return "A record with this identifier already exists.";
      }
      if (updated.kind === "mappings") {
        const links = new Map(reference.mappings.filter((item) => item.code !== originalKey).map((item) => [item.code, item.sharedCode]));
        const visited = new Set([updated.row.code]);
        let cursor: string | undefined = updated.row.sharedCode;
        while (cursor !== undefined) {
          if (visited.has(cursor)) return "The mapping would create a loop.";
          visited.add(cursor);
          cursor = links.get(cursor);
        }
      }
      const edited = records.map((item) => referenceKey(kind, item) === originalKey ? updated.row : item);
      set({ reference: { ...reference, [kind]: edited }, referenceRevision: referenceRevision + 1, referenceImportUndo: undefined });
      return undefined;
    },
    setRegistrationDecision: (id, code, decision) => updateCycle(id, (cycle) => ({
      ...cycle, revision: cycle.revision + 1,
      registrationDecisions: { ...cycle.registrationDecisions, [code]: decision },
    })),
    updateConstraints: (id, constraints) => updateCycle(id, (cycle) => ({
      ...cycle, constraints, revision: cycle.revision + 1,
    })),
    acceptProposal: (id, proposal, base) => {
      const { cycles, referenceRevision } = get();
      const cycle = cycles.find((item) => item.id === id);
      if (!cycle || proposal.revision !== cycle.revision || proposal.referenceRevision !== referenceRevision ||
        proposal.version !== nextProposalVersion(cycle) || (base && !cycle.proposals.includes(base))) return false;
      updateCycle(id, (current) => ({ ...current, proposals: [...current.proposals, proposal] }));
      return true;
    },
    saveProposal: (cycleId, proposal) => updateCycle(cycleId, (cycle) => ({
      ...cycle,
      proposals: cycle.proposals.map((item) => item.id === proposal.id && !item.confirmedAt ? proposal : item),
    })),
    deleteConfirmedProposal: (cycleId, id) => updateCycle(cycleId, (cycle) => {
      if (!cycle.proposals.some((proposal) => proposal.id === id && proposal.confirmedAt)) return cycle;
      return {
        ...cycle,
        nextProposalVersion: nextProposalVersion(cycle),
        proposals: cycle.proposals.filter((proposal) => proposal.id !== id),
      };
    }),
    confirm: (cycleId, id) => {
      const state = get();
      const cycle = state.cycles.find((item) => item.id === cycleId);
      const proposal = cycle?.proposals.find((item) => item.id === id);
      if (!cycle || !proposal || proposal.confirmedAt || proposal.revision !== cycle.revision ||
        proposal.referenceRevision !== state.referenceRevision || getPendingEvents(proposal).length ||
        !proposal.sittings.length || proposal.sittings.some((sitting) => sittingProblems(proposal, sitting).length)) return false;
      state.saveProposal(cycleId, { ...proposal, confirmedAt: new Date().toISOString() });
      return true;
    },
  };
}, { name: isDemo ? "smart-exam-demo-workspace-v1" : "smart-exam-local-workspace-v1" }));
