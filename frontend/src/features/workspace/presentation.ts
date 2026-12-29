/** Calendar enumeration and form feedback; backend validation is authoritative. */
import { differenceInCalendarDays, parseISO } from "date-fns";
import { getExaminationDates } from "@/features/planning/draft/capacity";
import { validateConfig } from "@/features/planning/draft/validation";
import type { Constraints, Mapping, ReferenceData } from "./model";

export function examDates(constraints: Constraints) {
  return [...new Set(constraints.periods.flatMap(({ start, end }) =>
    getExaminationDates(start, end, constraints.weekdays),
  ))].sort();
}

export function periodError(periods: Constraints["periods"]) {
  if (periods.length === 0) return "Add an examination period.";
  for (const { start, end } of periods) {
    const days = differenceInCalendarDays(parseISO(end), parseISO(start));
    if (!(days >= 0 && days <= 120)) return "Each period needs valid dates no more than 120 days apart.";
  }
  const sorted = [...periods].sort((a, b) => a.start.localeCompare(b.start));
  if (sorted.some((period, index) => index > 0 && period.start <= sorted[index - 1].end)) {
    return "Examination periods must not overlap.";
  }
  return "";
}

export function dailyProgrammeTarget(constraints: Constraints) {
  return constraints.dailyProgrammeTarget ?? 2;
}

export function constraintsError(constraints: Constraints) {
  const issue = periodError(constraints.periods);
  if (issue) return issue;
  const target = dailyProgrammeTarget(constraints);
  if (!Number.isSafeInteger(target) || target < 1) return "Enter a positive whole number for the daily programme target.";
  const period = constraints.periods.find(({ start, end }) =>
    getExaminationDates(start, end, constraints.weekdays).length > 0,
  ) ?? constraints.periods[0];
  return validateConfig({
    startDate: period.start,
    endDate: period.end,
    weekdays: constraints.weekdays,
    timeSlots: constraints.slots,
    slotExceptions: [],
    roomIds: ["room"],
    roomExceptions: [],
    rules: { maxExamsPerDay: null, minDaysBetweenExams: null, notes: "" },
  })[0] ?? "";
}

export function mappingEndpoints(mapping: Mapping, reference: ReferenceData) {
  const find = (code: string, program?: string, spo?: string) => reference.exams.find((exam) =>
    exam.code === code && (!program || exam.program === program) && (!spo || exam.spo === spo),
  );
  return {
    source: find(mapping.code, mapping.sourceProgram, mapping.sourceSpo),
    target: find(mapping.sharedCode, mapping.targetProgram, mapping.targetSpo),
  };
}
