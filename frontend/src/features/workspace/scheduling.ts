import { differenceInCalendarDays, parseISO } from "date-fns";
import { getExaminationDates, slotMinutes } from "@/features/planning/draft/capacity";
import { validateConfig } from "@/features/planning/draft/validation";
import type { Constraints, Cycle, ExamEvent, Mapping, Proposal, ReferenceData, Sitting } from "./model";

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

export function constraintsError(constraints: Constraints) {
  const issue = periodError(constraints.periods);
  if (issue) return issue;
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

export function activeMappings(reference: ReferenceData) {
  return reference.mappings.filter((mapping) => {
    if (!mapping.sourceProgram && !mapping.sourceSpo && !mapping.targetProgram && !mapping.targetSpo) return true;
    const { source, target } = mappingEndpoints(mapping, reference);
    return Boolean(source && target);
  });
}

export function sharedCode(code: string, reference: ReferenceData) {
  const mapping = reference.mappings.find((item) => item.code === code);
  if (!mapping) return code;
  if (!mapping.sourceProgram && !mapping.sourceSpo && !mapping.targetProgram && !mapping.targetSpo) return mapping.sharedCode;
  const { source, target } = mappingEndpoints(mapping, reference);
  return source && target ? mapping.sharedCode : code;
}

export function registrationIssues(reference: ReferenceData, codes: string[]) {
  const known = new Set(reference.exams.map((exam) => exam.code));
  const mapped = new Set(reference.exams.map((exam) => sharedCode(exam.code, reference)));
  return codes.filter((code) => !known.has(code) && !mapped.has(code));
}

function prepareEvents(cycle: Cycle, reference: ReferenceData, referenceRevision: number, previous?: Proposal) {
  const groups = new Map<string, ReferenceData["exams"]>();
  for (const exam of reference.exams) {
    if (exam.format === "other") continue;
    const code = sharedCode(exam.code, reference);
    groups.set(code, [...(groups.get(code) ?? []), exam]);
  }

  const events = [...groups].flatMap(([code, definitions]): ExamEvent[] => {
    const definition = definitions.find((exam) => exam.code === code) ?? definitions[0];
    const memberCodes = new Set(definitions.map((exam) => exam.code));
    const registrations = cycle.registrations;
    const registered = registrations && (
      !memberCodes.has(code) && code in registrations ? registrations[code] :
        [...memberCodes].some((member) => member in registrations)
          ? [...memberCodes].reduce((sum, member) => sum + (registrations[member] ?? 0), 0)
          : null
    );
    const prior = previous?.events.find((event) => event.code === code);
    const referenceEstimate = Math.max(...definitions.map((exam) => exam.estimate ?? -1));
    const referenceChanged = previous?.referenceRevision !== referenceRevision;
    const manualCount = prior?.countSource === "Manual";
    const students = manualCount ? prior.students : registered ?? prior?.students ?? (referenceEstimate >= 0 ? referenceEstimate : null);
    return [{
      code,
      title: definition.title,
      programs: [...new Set(definitions.map((exam) => exam.program))],
      examiner: prior && (prior.examinerEdited ?? !referenceChanged) ? prior.examiner
        : definition.examiner || definitions.find((exam) => exam.examiner)?.examiner || "",
      duration: prior && (prior.durationEdited ?? !referenceChanged) ? prior.duration : definition.duration,
      examinerEdited: prior?.examinerEdited ?? false,
      durationEdited: prior?.durationEdited ?? false,
      students,
      countSource: manualCount ? "Manual" : registered !== null ? "Registered" : students === null ? "Pending" : "Estimated",
      digital: definition.format === "digital",
      sittings: prior?.sittings ?? 1,
      excluded: prior?.scopeEdited ? prior.excluded : registered === 0,
      scopeEdited: prior?.scopeEdited,
    }];
  });
  return [...events, ...(previous?.events.filter((event) => event.manual && !groups.has(event.code)) ?? [])];
}

export function sittingProblems(proposal: Proposal, sitting: Sitting, availableDates = new Set(examDates(proposal.constraints))) {
  const event = proposal.events.find((item) => item.code === sitting.code);
  const slot = proposal.constraints.slots.find((item) => item.id === sitting.slotId);
  const room = proposal.rooms.find((item) => item.code === sitting.room);
  if (!event || !slot || !room) return ["Choose a valid exam, time slot and room."];
  const problems: string[] = [];
  if (!availableDates.has(sitting.date)) problems.push("Date is outside the enabled examination days.");
  if (event.duration <= 0) problems.push("Enter the exam duration.");
  if ((slotMinutes(slot.start, slot.end) ?? 0) < event.duration) problems.push("The exam is longer than the selected slot.");
  if (event.students !== null) {
    const sittingSize = Math.floor(event.students / event.sittings) + Number(sitting.number <= event.students % event.sittings);
    if (room.capacity < sittingSize) problems.push("Room capacity is too small.");
  }
  if (event.digital && !room.digital) problems.push("This exam requires a digital room.");
  const blocked = proposal.constraints.blocks.some((block) =>
    block.date === sitting.date && (!block.slotId || block.slotId === sitting.slotId) && (
      block.kind === "date" ||
      (block.kind === "room" && block.target === room.code) ||
      (block.kind === "examiner" && block.target.toLowerCase() === event.examiner.trim().toLowerCase())
    ),
  );
  if (blocked) problems.push("A date, room or examiner is unavailable.");
  const overlaps = proposal.sittings.filter((other) =>
    (other.code !== sitting.code || other.number !== sitting.number) &&
    other.date === sitting.date && other.slotId === sitting.slotId,
  );
  if (overlaps.some((other) => other.room === sitting.room)) problems.push("The room is already booked.");
  const examiner = event.examiner.trim().toLowerCase();
  if (examiner && overlaps.some((other) =>
    proposal.events.find((item) => item.code === other.code)?.examiner.trim().toLowerCase() === examiner,
  )) problems.push("The examiner is already booked.");
  if (overlaps.some((other) => other.code === event.code)) problems.push("Two sittings of this exam overlap.");
  return problems;
}

export function getPendingEvents(proposal: Proposal) {
  return proposal.events.filter((event) => !event.excluded &&
    proposal.sittings.filter((sitting) => sitting.code === event.code).length < event.sittings,
  );
}

export function generateProposal(cycle: Cycle, reference: ReferenceData, referenceRevision: number, previous?: Proposal): Proposal | null {
  if (constraintsError(cycle.constraints) || !reference.rooms.length) return null;
  const events = prepareEvents(cycle, reference, referenceRevision, previous);
  if (!events.length) return null;

  const proposal: Proposal = {
    id: crypto.randomUUID(),
    version: cycle.proposals.length + 1,
    createdAt: new Date().toISOString(),
    revision: cycle.revision,
    referenceRevision,
    constraints: cycle.constraints,
    rooms: reference.rooms,
    events,
    sittings: [],
  };
  const dates = examDates(cycle.constraints);
  const dateSet = new Set(dates);
  const valid = (candidate: Sitting) => !sittingProblems(proposal, candidate, dateSet).length;

  // Reserve viable placements from the previous proposal before filling empty slots.
  for (const saved of previous?.sittings ?? []) {
    const event = events.find((entry) => entry.code === saved.code);
    if (event && !event.excluded && saved.number <= event.sittings && valid(saved)) {
      proposal.sittings.push(saved);
    }
  }

  for (const event of events) {
    if (event.excluded || !event.duration) continue;
    const historicalRoom = reference.history.findLast((entry) => entry.code === event.code)?.room;
    const rooms = [...reference.rooms].filter((room) => !event.digital || room.digital).sort((a, b) =>
      Number(b.code === historicalRoom) - Number(a.code === historicalRoom) || a.capacity - b.capacity,
    );
    for (let number = 1; number <= event.sittings; number++) {
      if (proposal.sittings.some((sitting) => sitting.code === event.code && sitting.number === number)) continue;
      const sittingSize = event.students === null ? 0 :
        Math.floor(event.students / event.sittings) + Number(number <= event.students % event.sittings);
      const candidateRooms = rooms.filter((room) => room.capacity >= sittingSize);
      if (!candidateRooms.length) continue;
      findPlacement: for (const date of dates) {
        for (const slot of cycle.constraints.slots) {
          for (const room of candidateRooms) {
            const candidate = { code: event.code, number, date, slotId: slot.id, room: room.code };
            if (valid(candidate)) {
              proposal.sittings.push(candidate);
              break findPlacement;
            }
          }
        }
      }
    }
  }
  return proposal;
}
