import type { TimeSlot, Weekday } from "@/features/planning/draft/types";

export type Term = "WS" | "SS";
export type Period = { start: string; end: string };
export type ExamDefinition = {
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
};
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
export type RegistrationSource = { historical: boolean; term?: string };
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
  registrationConflicts?: RegistrationConflicts;
  registrationSource?: RegistrationSource;
  registrationImport?: {
    file: string;
    previous: Registrations | null;
    previousConflicts?: RegistrationConflicts;
    previousSource?: RegistrationSource;
  };
  revision: number;
  proposals: Proposal[];
  nextProposalVersion?: number;
};
export type ExamCohort = { program: string; semester: string; compulsory: boolean; repeater: boolean };
export type ExamEvent = {
  code: string;
  title: string;
  programs: string[];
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
  sittingRules?: Record<number, SittingRule>;
};
export type SittingRule = {
  time?: { kind: "date"; date: string } | { kind: "slot"; date: string; slotId: string; start: string; end: string };
  room?: string;
  manual?: boolean;
  manualSlot?: { start: string; end: string };
};
export type Sitting = { code: string; number: number; date: string; slotId: string; room: string; secondRoom?: string };

export function sittingRooms(sitting: Sitting) {
  return sitting.secondRoom ? [sitting.room, sitting.secondRoom] : [sitting.room];
}

export function sittingKey(sitting: Pick<Sitting, "code" | "number">) {
  return `${sitting.code}:${sitting.number}`;
}

export function sittingRoomLabel(proposal: Proposal, sitting: Sitting) {
  return sittingRooms(sitting).map((code) => proposal.rooms.find((room) => room.code === code)?.name ?? code).join(" + ");
}

export function sittingRuleLabels(rule?: SittingRule) {
  return [
    rule?.time?.kind === "date" && `Fixed date · ${rule.time.date}`,
    rule?.time?.kind === "slot" && `Fixed slot · ${rule.time.date} ${rule.time.start}–${rule.time.end}`,
    rule?.room && `Fixed room · ${rule.room}`,
    rule?.manual && "Manually managed",
  ].filter(Boolean);
}
export type Proposal = {
  id: string;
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
    rows: { code: string; students: number }[];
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
};

export type ImportRecord = {
  id: string; file: string; kind: ImportKind; count: number; date: string;
  audit?: ImportAudit;
  undone?: boolean;
};

export function termLabel(term: Term, year: number) {
  return term === "WS" ? `WS ${year}/${String(year + 1).slice(-2)}` : `SS ${year}`;
}
