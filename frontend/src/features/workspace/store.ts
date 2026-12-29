/** In-memory query cache. PostgreSQL owns all production planning data. */
import { create } from 'zustand';
import { ApiError } from '@/lib/api';
import { isDemo } from '@/lib/demo';
import { useAuth } from '@/features/auth/store';
import { exams, rooms } from '@/features/planning/mock-data';
import { planningApi, fromCycle, fromProposal, cycleInputs, type Check, type Generated, type LegacyImport, type PlanningApi } from './api';
import { failureText } from './feedback';
import { editReference, importReference, undoReference, type ReferenceState } from './reference-state';
import type { Constraints, Cycle, EditableReference, ImportAudit, ImportBatch, Proposal, ReferenceData, RegistrationDecision, Sitting, Term } from './model';
export { referenceKey, latestImport } from './reference-state';
const emptyReference = (): ReferenceData => ({ exams: [], mappings: [], rooms: [], history: [] });
type Data = ReferenceState & { referenceRevision: number; cycles: Cycle[]; canonicalCodes: Record<string, string>; checks: Record<string, Check> };
type State = Data & { status: 'idle' | 'loading' | 'ready' | 'error'; busy: boolean; error?: string; needsReload: boolean };
const initial = (): State => ({ reference: emptyReference(), imports: [], referenceRevision: 0, cycles: [], canonicalCodes: {}, checks: {}, status: 'idle', busy: false, needsReload: false });
const draft = (proposal: Proposal) => ({ events: proposal.events, sittings: proposal.sittings });

export function createWorkspace(client: PlanningApi = planningApi, options: { canWrite?: () => boolean; demo?: boolean; onUnauthorized?: () => void } = {}) {
  let epoch = 0;
  return create<State & {
    clear: () => void; load: () => Promise<void>;
    createCycle: (term: Term, year: number, constraints: Constraints) => Promise<string>;
    archiveCycle: (id: string, revision: number) => Promise<void>;
    importData: (batch: ImportBatch, file: string, cycleId?: string, audit?: ImportAudit, expectedReferenceRevision?: number, expectedCycleRevision?: number) => Promise<void>;
    undoLatestImport: (kind: keyof ReferenceData) => Promise<import('./model').UndoResult | undefined>;
    undoRegistrationImport: (cycle: Cycle) => Promise<void>;
    editReference: (previous: EditableReference, updated: EditableReference) => Promise<void>;
    updateConstraints: (cycle: Cycle, constraints: Constraints) => Promise<void>;
    setRegistrationDecision: (cycle: Cycle, code: string, decision: RegistrationDecision) => Promise<void>;
    generate: (cycle: Cycle, previous?: Proposal) => Promise<{ proposal: Proposal; changes: Generated['changes'] }>;
    saveProposal: (cycleId: string, proposal: Proposal) => Promise<Proposal>;
    validate: (proposalId: string) => Promise<Check>;
    preview: (cycle: Cycle, proposal: Proposal) => Promise<Check>;
    confirm: (cycle: Cycle, proposal: Proposal) => Promise<Proposal>;
    suggestions: (cycle: Cycle, proposal: Proposal, code: string, number: number, preferences?: { preferredDate?: string; preferredSlot?: string; preferredRoom?: string; rebalance?: boolean }) => Promise<Sitting[]>;
    batches: (cycle: Cycle, proposal: Proposal, code: string, preferredDate?: string) => Promise<Sitting[]>;
    importLegacy: (body: Omit<LegacyImport, 'expectedReferenceRevision'>) => Promise<void>;
  }>((set, get) => {
    type Patch = Partial<State>;
    async function run<T>(task: (state: State) => Promise<{ patch?: Patch; value: T }>, write = true): Promise<T> {
      const state = get(), token = epoch;
      if (state.busy) throw new ApiError(409, 'Wait for the current request.', { code: 'BUSY' });
      if (state.status !== 'ready' || state.needsReload) throw new ApiError(409, 'Reload required.', { code: 'RELOAD_REQUIRED' });
      if (write && (options.demo || options.canWrite?.() === false)) throw new ApiError(403, 'Only administrators can change planning data.');
      set({ busy: true, error: undefined });
      try {
        const result = await task(state);
        if (token !== epoch) throw new Error('The active session changed.');
        set({ ...result.patch, busy: false });
        return result.value;
      } catch (error) {
        if (token === epoch) {
          const uncertain = error instanceof ApiError ? error.status === 409 || error.status >= 500 : write;
          set({ error: failureText(error), busy: false, needsReload: uncertain || get().needsReload });
          if (error instanceof ApiError && error.status === 401) { get().clear(); options.onUnauthorized?.(); }
        }
        throw error;
      }
    }
    async function referencePatch(next: ReferenceState, state: State): Promise<Patch> {
      const saved = await client.saveReference({ reference: next.reference, imports: next.imports, expectedRevision: state.referenceRevision });
      const resolution = await client.resolve(saved.reference);
      return { reference: saved.reference, imports: saved.imports, referenceRevision: saved.revision, canonicalCodes: resolution.canonicalCodes, checks: {}, referenceImportUndo: undefined };
    }
    const replaceCycle = (state: State, cycle: Cycle) => ({ cycles: state.cycles.map(item => item.id === cycle.id ? cycle : item), checks: {} });
    const guards = (cycle: Cycle, proposal?: Proposal) => ({ expectedCycleRevision: cycle.revision, expectedReferenceRevision: get().referenceRevision, ...(proposal ? { expectedEditRevision: proposal.editRevision ?? 0 } : {}) });
    async function updateCycle(cycle: Cycle, inputs: ReturnType<typeof cycleInputs>, state: State) {
      return replaceCycle(state, fromCycle(await client.saveCycle(cycle.id, { expectedRevision: cycle.revision, inputs })));
    }
    return {
      ...initial(),
      clear: () => { epoch++; set(initial()); },
      load: async () => {
        if (get().busy) return;
        const token = ++epoch;
        set({ busy: true, status: get().status === 'ready' ? 'ready' : 'loading', error: undefined });
        try {
          if (options.demo) {
            set({ ...initial(), status: 'ready', reference: { exams: exams.map(exam => ({ code: `DEMO-${exam.id}`, title: exam.title, program: exam.program, spo: exam.spo, semester: String(exam.semester), requirement: 'Mandatory', format: exam.flags.includes('digital') ? 'digital' : 'written', duration: exam.durationMinutes, examiner: exam.examiner, estimate: exam.estimatedStudents })), rooms: rooms.map(room => ({ code: room.name, name: room.name, capacity: room.capacity, digital: room.type === 'lab', equipment: '' })), mappings: [], history: [] } });
            return;
          }
          const [reference, summaries] = await Promise.all([client.reference(), client.cycles()]);
          const [cycles, resolved] = await Promise.all([Promise.all(summaries.map(cycle => client.cycle(cycle.id))), client.resolve(reference.reference)]);
          if (token === epoch) set({ reference: reference.reference, imports: reference.imports, referenceRevision: reference.revision, referenceImportUndo: reference.referenceImportUndo, cycles: cycles.map(fromCycle), canonicalCodes: resolved.canonicalCodes, checks: {}, status: 'ready', busy: false, needsReload: false });
        } catch (error) {
          if (token === epoch) {
            set({ status: get().status === 'ready' ? 'ready' : 'error', busy: false, error: failureText(error), needsReload: true });
            if (error instanceof ApiError && error.status === 401) { get().clear(); options.onUnauthorized?.(); }
          }
          throw error;
        }
      },
      createCycle: (term, year, constraints) => run(async state => {
        const saved = fromCycle(await client.createCycle({ term, year, inputs: { constraints, registrations: null } }));
        return { patch: { cycles: [...state.cycles, saved] }, value: saved.id };
      }),
      archiveCycle: (id, revision) => run(async state => ({ patch: replaceCycle(state, fromCycle(await client.archive(id, revision))), value: undefined })),
      importData: (batch, file, cycleId, audit, expectedReferenceRevision, expectedCycleRevision) => run(async state => {
        if (batch.kind !== 'registrations') {
          if (expectedReferenceRevision !== undefined && expectedReferenceRevision !== state.referenceRevision) throw new ApiError(409, 'Reference changed.', { code: 'STALE_REFERENCE' });
          return { patch: await referencePatch(importReference(state, batch, file, audit), state), value: undefined };
        }
        const cycle = state.cycles.find(item => item.id === cycleId);
        if (!cycle) throw new Error('Choose a planning cycle.');
        if (expectedCycleRevision !== undefined && expectedCycleRevision !== cycle.revision) throw new ApiError(409, 'Cycle changed.', { code: 'STALE_CYCLE' });
        const inputs = { ...cycleInputs(cycle), registrationImport: { file, previous: cycle.registrations, previousDetails: cycle.registrationDetails, previousSource: cycle.registrationSource, previousConflicts: cycle.registrationConflicts }, registrations: Object.fromEntries(batch.rows.map(row => [row.code, row.students])), registrationDetails: Object.fromEntries(batch.rows.flatMap(row => row.details ? [[row.code, row.details]] : [])), registrationConflicts: batch.conflictPairs ?? [], registrationSource: { historical: !!batch.historical, term: batch.sourceTerm ?? undefined } };
        return { patch: await updateCycle(cycle, inputs, state), value: undefined };
      }),
      undoLatestImport: kind => run(async state => {
        const undo = undoReference(state, kind);
        return { patch: undo.next ? await referencePatch(undo.next, state) : undefined, value: undo.result };
      }),
      undoRegistrationImport: cycle => run(async state => {
        const previous = cycle.registrationImport;
        if (!previous) return { value: undefined };
        const inputs = { ...cycleInputs(cycle), registrations: previous.previous, registrationDetails: previous.previousDetails, registrationConflicts: previous.previousConflicts ?? [], registrationSource: previous.previousSource, registrationImport: undefined };
        return { patch: await updateCycle(cycle, inputs, state), value: undefined };
      }),
      editReference: (previous, updated) => run(async state => ({ patch: await referencePatch(editReference(state, previous, updated), state), value: undefined })),
      updateConstraints: (cycle, constraints) => run(async state => ({ patch: await updateCycle(cycle, { ...cycleInputs(cycle), constraints }, state), value: undefined })),
      setRegistrationDecision: (cycle, code, decision) => run(async state => ({ patch: await updateCycle(cycle, { ...cycleInputs(cycle), registrationDecisions: { ...cycle.registrationDecisions, [code]: decision } }, state), value: undefined })),
      generate: (cycle, previous) => run(async state => {
        const response = await client.generate(cycle.id, { ...guards(cycle), ...(previous ? { previousProposalId: previous.id, expectedPreviousEditRevision: previous.editRevision ?? 0 } : {}) });
        const proposal = fromProposal(response);
        const cached = state.cycles.find(item => item.id === cycle.id) ?? cycle;
        const updated = { ...cached, proposals: [...cached.proposals, proposal] };
        const check: Check = { ...response.validation, pending: response.pending, notices: response.notices, readyForConfirmation: response.readyForConfirmation, editRevision: proposal.editRevision };
        return { patch: { ...replaceCycle(state, updated), checks: { ...state.checks, [proposal.id]: check } }, value: { proposal, changes: response.changes } };
      }),
      saveProposal: (cycleId, proposal) => run(async state => {
        const cycle = state.cycles.find(item => item.id === cycleId);
        if (!cycle) throw new Error('Planning cycle not found.');
        const saved = fromProposal(await client.saveProposal(proposal.id, { ...guards(cycle, proposal), draft: draft(proposal) }));
        // Commit the saved envelope even if the follow-up validation fails. The UI
        // shows the failure and disables confirm until a successful revalidation.
        let check: Check | undefined, validationError: string | undefined;
        try { check = await client.validate(saved.id); } catch (error) { validationError = failureText(error); }
        const checks = { ...state.checks }; delete checks[saved.id]; if (check) checks[saved.id] = check;
        return { patch: { cycles: state.cycles.map(item => item.id === cycleId ? { ...item, proposals: item.proposals.map(p => p.id === saved.id ? saved : p) } : item), checks, error: validationError, needsReload: !!validationError }, value: saved };
      }),
      validate: proposalId => run(async state => {
        const check = await client.validate(proposalId);
        return { patch: { checks: { ...state.checks, [proposalId]: check } }, value: check };
      }, false),
      preview: async (cycle, proposal) => {
        const token = epoch;
        try {
          const response = await client.preview(proposal.id, { ...guards(cycle, proposal), draft: draft(proposal) });
          if (token !== epoch) throw new Error('The active session changed.');
          return { ...response.validation, pending: response.pending, notices: response.notices, readyForConfirmation: response.readyForConfirmation };
        } catch (error) {
          if (token === epoch && error instanceof ApiError && error.status === 401) { get().clear(); options.onUnauthorized?.(); }
          throw error;
        }
      },
      confirm: (cycle, proposal) => run(async state => {
        const saved = fromProposal(await client.confirm(proposal.id, guards(cycle, proposal)));
        return { patch: { ...replaceCycle(state, { ...cycle, currentProposalId: saved.id, proposals: cycle.proposals.map(p => p.id === saved.id ? saved : p) }) }, value: saved };
      }),
      suggestions: (cycle, proposal, code, number, preferences = {}) => run(async () => ({ value: (await client.suggestions(proposal.id, { ...guards(cycle, proposal), code, number, ...preferences, draft: draft(proposal) })).suggestions }), false),
      batches: (cycle, proposal, code, preferredDate) => run(async () => ({ value: (await client.batches(proposal.id, { ...guards(cycle, proposal), code, preferredDate, releaseManual: true, draft: draft(proposal) })).suggestions }), false),
      importLegacy: body => run(async state => {
        await client.importLegacy({ ...body, expectedReferenceRevision: state.referenceRevision });
        // A successful import needs a full reload before any further operation.
        return { patch: { needsReload: true }, value: undefined };
      }),
    };
  });
}
export const useWorkspace = createWorkspace(planningApi, { demo: isDemo, canWrite: () => useAuth.getState().user?.role === 'admin', onUnauthorized: () => { void useAuth.getState().load(); } });
