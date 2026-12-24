import type { Cycle, ExamEvent, ImportRecord, Proposal, ReferenceData, Sitting } from "./model";
import { constraintsError, getPendingEvents, proposalAdvisories, sittingProblems, unscheduledReason } from "./scheduling";

/** The four stages of a planning cycle, in order. */
export const STAGES = ["Set up term", "Generate draft", "Resolve conflicts", "Confirm schedule"] as const;

export type Overview = {
  proposal?: Proposal;
  /** Index into STAGES of the first unfinished stage; STAGES.length once the schedule is confirmed. */
  stage: number;
  setupProblem?: "exams" | "rooms" | "constraints";
  stale: boolean;
  examsInScope: number;
  examsTotal: number;
  sittingsPlaced: number;
  sittingsNeeded: number;
  conflicts: { sitting: Sitting; event?: ExamEvent; problems: string[] }[];
  dailyLoad: { date: string; program: string; codes: string[] }[];
  pending: { event: ExamEvent; next: number; reason: string }[];
  unverified: ExamEvent[];
};

/** Where a cycle stands, from its latest proposal. Everything here is computed in the browser, as on Planning. */
export function cycleOverview(cycle: Cycle, reference: ReferenceData, referenceRevision: number): Overview {
  const proposal = cycle.proposals.at(-1);
  const setupProblem = !reference.exams.length ? "exams" : !reference.rooms.length ? "rooms"
    : constraintsError(cycle.constraints) ? "constraints" : undefined;
  const stale = !!proposal && !proposal.confirmedAt
    && (proposal.revision !== cycle.revision || proposal.referenceRevision !== referenceRevision);
  const active = proposal?.events.filter((event) => !event.excluded) ?? [];
  const placedBy = new Map<string, number>();
  for (const sitting of proposal?.sittings ?? []) placedBy.set(sitting.code, (placedBy.get(sitting.code) ?? 0) + 1);
  const conflicts = proposal ? proposal.sittings.flatMap((sitting) => {
    const problems = sittingProblems(proposal, sitting);
    return problems.length ? [{ sitting, event: proposal.events.find((event) => event.code === sitting.code), problems }] : [];
  }) : [];
  const pending = proposal ? getPendingEvents(proposal).map((event) => ({
    event, next: (placedBy.get(event.code) ?? 0) + 1, reason: unscheduledReason(proposal, event),
  })) : [];
  const stage = setupProblem ? 0 : !proposal || stale ? 1 : proposal.confirmedAt ? STAGES.length
    : conflicts.length || pending.length ? 2 : 3;
  return {
    proposal, stage, setupProblem, stale,
    examsInScope: active.length,
    examsTotal: proposal?.events.length ?? 0,
    sittingsPlaced: active.reduce((sum, event) => sum + Math.min(placedBy.get(event.code) ?? 0, event.sittings), 0),
    sittingsNeeded: active.reduce((sum, event) => sum + event.sittings, 0),
    conflicts,
    dailyLoad: proposal ? proposalAdvisories(proposal).dailyLoad : [],
    pending,
    unverified: active.filter((event) => event.students === null || !event.examiner),
  };
}

export type Activity =
  | { kind: "import"; date: string; record: ImportRecord }
  | { kind: "draft" | "confirmed"; date: string; cycle: Cycle; proposal: Proposal };

/** Imports and schedule versions across all cycles, newest first. */
export function recentActivity(cycles: Cycle[], imports: ImportRecord[], limit = 3): Activity[] {
  const entries: Activity[] = [
    ...imports.map((record) => ({ kind: "import" as const, date: record.date, record })),
    ...cycles.flatMap((cycle) => cycle.proposals.flatMap((proposal) => [
      { kind: "draft" as const, date: proposal.createdAt, cycle, proposal },
      ...(proposal.confirmedAt ? [{ kind: "confirmed" as const, date: proposal.confirmedAt, cycle, proposal }] : []),
    ])),
  ];
  return entries.sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit);
}
