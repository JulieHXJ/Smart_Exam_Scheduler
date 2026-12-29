import type { TimeSlot, Weekday } from "@/features/planning/draft/types";

export type Term = "WS" | "SS";
export type Period = { start: string; end: string };
export type ExamDefinition = {
  internalId?: string;
  code: string;
  title: string;
  program: string;
  spo: string;
  semester: string;
  requirement: string;
  format: "written" | "digital" | "other";
  duration: number;
  examiner: string;
  estimate?: number;
  secondExaminer?: string;
  page?: number;
  /** Labels such as the full name of the major, e.g. "Systems Engineering". */
  tags?: string[];
};

/** Split "Systems Engineering, Wirtschaftsinformatik" into distinct labels. */
export function parseTags(value: string) {
  return [...new Set(value.split(/[,;]/).map((tag) => tag.trim()).filter(Boolean))];
}

export function mergeTags(...lists: (string[] | undefined)[]) {
  const tags = [...new Set(lists.flatMap((list) => list ?? []))];
  return tags.length ? tags : undefined;
}
export type StudyPlanReviewRow = Omit<ExamDefinition, "format" | "duration"> & {
  id: string;
  sourceCode: string;
  reason: string;
  description: string;
  note: string;
  suggestedFormat?: "written" | "digital" | null;
  suggestedDuration?: number | null;
};
export type Room = { code: string; name: string; capacity: number; equipment: string; digital: boolean };
export type Mapping = {
  code: string; sharedCode: string;
  sourceProgram?: string; sourceSpo?: string; targetProgram?: string; targetSpo?: string;
  sourceTitle?: string; targetTitle?: string;
};
export type MappingReviewEndpoint = {
  program: string;
  spo: string;
  title: string;
  code: string;
  workbookCode: string;
  candidates: string[];
};
export type MappingReviewRow = {
  id: string;
  source: MappingReviewEndpoint;
  target: MappingReviewEndpoint;
};
export type HistoricalEntry = {
  term: string; code: string; date: string; start: string; room: string;
  title?: string; group?: string; sourceStatus?: string;
};
export type Registrations = Record<string, number>;
export type RegistrationDetails = { titles: string[]; programmes: string[] };
export type RegistrationSource = { historical: boolean; term?: string };
export type RegistrationDecision = {
  included: boolean;
  exam?: { title: string; duration: number; digital: boolean };
};
export type RegistrationConflicts = [string, string][];
export type ReferenceData = {
  exams: ExamDefinition[];
  mappings: Mapping[];
  rooms: Room[];
  history: HistoricalEntry[];
};
export type Constraints = {
  dailyProgrammeTarget?: number;
  periods: Period[];
  weekdays: Weekday[];
  slots: TimeSlot[];
  blocks: { id: string; date: string; slotId: string; kind: "date" | "room" | "examiner"; target: string; reason?: string }[];
};
export type Cycle = {
  id: string;
  term: Term;
  year: number;
  constraints: Constraints;
  registrations: Registrations | null;
  registrationDetails?: Record<string, RegistrationDetails>;
  registrationConflicts?: RegistrationConflicts;
  registrationSource?: RegistrationSource;
  registrationDecisions?: Record<string, RegistrationDecision>;
  registrationImport?: {
    file: string;
    previous: Registrations | null;
    previousDetails?: Record<string, RegistrationDetails>;
    previousConflicts?: RegistrationConflicts;
    previousSource?: RegistrationSource;
  };
  revision: number;
  proposals: Proposal[];
  nextProposalVersion?: number;
  currentProposalId?: string | null;
  archived?: boolean;
};
export type ExamCohort = { program: string; semester: string; compulsory: boolean; repeater: boolean };
export type ExamEvent = {
  code: string;
  title: string;
  programs: string[];
  tags?: string[];
  cohorts?: ExamCohort[];
  examiner: string;
  secondExaminer?: string;
  secondExaminerEdited?: boolean;
  duration: number;
  students: number | null;
  countSource: "Registered" | "Historical" | "Estimated" | "Pending" | "Manual";
  digital: boolean;
  sittings: number;
  excluded: boolean;
  scopeEdited?: true;
  examinerEdited?: boolean;
  durationEdited?: boolean;
  manual?: true;
  registrationAdded?: true;
  sittingRules?: Record<number, SittingRule>;
  labRooms?: string[];
  allowedRooms?: string[];
  roomBatching?: boolean;
};
export type SittingRule = {
  time?: { kind: "date"; date: string } | { kind: "slot"; date: string; slotId: string; start: string; end: string };
  room?: string;
  manual?: boolean;
  manualSlot?: { start: string; end: string };
};
export type Sitting = { code: string; number: number; date: string; slotId: string; room: string; secondRoom?: string; thirdRoom?: string };

export function sittingRooms(sitting: Sitting) {
  return [sitting.room, sitting.secondRoom, sitting.thirdRoom].filter((room): room is string => Boolean(room));
}

export function sittingKey(sitting: Pick<Sitting, "code" | "number">) {
  return `${sitting.code}:${sitting.number}`;
}

export function sittingRoomLabel(proposal: Proposal, sitting: Sitting) {
  return sittingRooms(sitting).map((code) => proposal.rooms.find((room) => room.code === code)?.name ?? code).join(" + ");
}

export function sittingRuleLabels(rule?: SittingRule, t = (message: string) => message) {
  return [
    rule?.time?.kind === "date" && `${t("Fixed date")} · ${rule.time.date}`,
    rule?.time?.kind === "slot" && `${t("Fixed slot")} · ${rule.time.date} ${rule.time.start}–${rule.time.end}`,
    rule?.room && `${t("Fixed room")} · ${rule.room}`,
    rule?.manual && t("Manually managed"),
  ].filter(Boolean);
}
export type Proposal = {
  id: string;
  editRevision?: number;
  status?: "draft" | "confirmed";
  baselineId?: string | null;
  version: number;
  createdAt: string;
  confirmedAt?: string;
  revision: number;
  referenceRevision: number;
  constraints: Constraints;
  rooms: Room[];
  events: ExamEvent[];
  registrationConflicts?: Record<string, string[]>;
  registrationSource?: RegistrationSource;
  sittings: Sitting[];
};
export function nextProposalVersion(cycle: Cycle) {
  return Math.max(cycle.nextProposalVersion ?? 1, ...cycle.proposals.map((proposal) => proposal.version + 1));
}

export type ImportKind = "exams" | "mappings" | "rooms" | "history" | "registrations";
export type ImportBatch =
  | { kind: "exams"; rows: ExamDefinition[]; reviewRows?: StudyPlanReviewRow[] }
  | { kind: "mappings"; rows: Mapping[]; reviewRows?: MappingReviewRow[] }
  | { kind: "rooms"; rows: Room[] }
  | { kind: "history"; rows: HistoricalEntry[] }
  | {
    kind: "registrations";
    rows: { code: string; students: number; details?: RegistrationDetails }[];
    conflictPairs?: RegistrationConflicts;
    sourceTerm?: string | null;
    historical?: boolean;
  };

export type EditableReference = {
  [K in keyof ReferenceData]: { kind: K; row: ReferenceData[K][number] }
}[keyof ReferenceData];

export type ImportAudit = {
  notes: string[];
  ready?: string[];
  review?: string[];
  excluded?: string[];
  prerequisites?: string[];
  manuallyApproved?: string[];
  /** Rows the user unticked in the check step. */
  deselected?: string[];
};

/** One row an import added (no before) or replaced. Undo restores before while the row still equals after. */
export type ReferenceChange = {
  key: string;
  before?: ReferenceData[keyof ReferenceData][number];
  after: ReferenceData[keyof ReferenceData][number];
};

export type ImportRecord = {
  id: string; file: string; kind: ImportKind; count: number; date: string;
  audit?: ImportAudit;
  undone?: boolean;
  changes?: ReferenceChange[];
};

export type UndoResult = { file: string; restored: number; kept: number; error?: string };

/** Undo data is kept for this many of the most recent imports, to bound undo payload size. */
export const UNDO_LIMIT = 20;

/** Rows of an import that were neither imported nor approved: review and excluded rows, plus rows the user unticked. */
/** "IN SPO 2019": SPO values arrive as "2019" from study plans and as "SPO 2024" from spreadsheets. */
export function spoLabel(exam: Pick<ExamDefinition, "program" | "spo">) {
  return `${exam.program} ${/^spo\b/i.test(exam.spo) ? exam.spo : `SPO ${exam.spo}`}`;
}

export function leftOutCount(audit?: ImportAudit, approved = audit?.manuallyApproved?.length ?? 0) {
  return Math.max(0, (audit?.review?.length ?? 0) + (audit?.excluded?.length ?? 0) - approved) + (audit?.deselected?.length ?? 0);
}

export function termLabel(term: Term, year: number) {
  return term === "WS" ? `WS ${year}/${String(year + 1).slice(-2)}` : `SS ${year}`;
}
