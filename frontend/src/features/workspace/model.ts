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
export type Room = { code: string; name: string; capacity: number; equipment: string; digital: boolean };
export type Mapping = {
  code: string; sharedCode: string;
  sourceProgram?: string; sourceSpo?: string; targetProgram?: string; targetSpo?: string;
};
export type HistoricalEntry = {
  term: string; code: string; date: string; start: string; room: string;
  title?: string; group?: string; sourceStatus?: string;
};
export type Registrations = Record<string, number>;
export type ReferenceData = {
  exams: ExamDefinition[];
  mappings: Mapping[];
  rooms: Room[];
  history: HistoricalEntry[];
};
export type Constraints = {
  periods: Period[];
  weekdays: Weekday[];
  slots: TimeSlot[];
  blocks: { id: string; date: string; slotId: string; kind: "date" | "room" | "examiner"; target: string }[];
};
export type Cycle = {
  id: string;
  term: Term;
  year: number;
  constraints: Constraints;
  registrations: Registrations | null;
  registrationImport?: { file: string; previous: Registrations | null };
  revision: number;
  proposals: Proposal[];
};
export type ExamEvent = {
  code: string;
  title: string;
  programs: string[];
  examiner: string;
  duration: number;
  students: number | null;
  countSource: "Registered" | "Estimated" | "Pending" | "Manual";
  digital: boolean;
  sittings: number;
  excluded: boolean;
  scopeEdited?: true;
  examinerEdited?: boolean;
  durationEdited?: boolean;
  manual?: true;
};
export type Sitting = { code: string; number: number; date: string; slotId: string; room: string };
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
  sittings: Sitting[];
};
export type ImportKind = "exams" | "mappings" | "rooms" | "history" | "registrations";
export type ImportBatch =
  | { kind: "exams"; rows: ExamDefinition[] }
  | { kind: "mappings"; rows: Mapping[] }
  | { kind: "rooms"; rows: Room[] }
  | { kind: "history"; rows: HistoricalEntry[] }
  | { kind: "registrations"; rows: { code: string; students: number }[] };

export type EditableReference = {
  [K in keyof ReferenceData]: { kind: K; row: ReferenceData[K][number] }
}[keyof ReferenceData];

export type ImportAudit = {
  notes: string[];
  ready?: string[];
  review?: string[];
  excluded?: string[];
  prerequisites?: string[];
};

export type ImportRecord = {
  id: string; file: string; kind: ImportKind; count: number; date: string;
  audit?: ImportAudit;
  undone?: boolean;
};

export function termLabel(term: Term, year: number) {
  return term === "WS" ? `WS ${year}/${String(year + 1).slice(-2)}` : `SS ${year}`;
}
