import { differenceInCalendarDays, parseISO } from "date-fns";
import { getExaminationDates, slotMinutes, toMinutes } from "@/features/planning/draft/capacity";
import { validateConfig } from "@/features/planning/draft/validation";
import { nextProposalVersion, sittingKey, sittingRoomLabel, sittingRooms, type Constraints, type Cycle, type ExamEvent, type Mapping, type Proposal, type ReferenceData, type Sitting } from "./model";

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

export function activeMappings(reference: ReferenceData) {
  return reference.mappings.filter((mapping) => {
    if (!mapping.sourceProgram && !mapping.sourceSpo && !mapping.targetProgram && !mapping.targetSpo) return true;
    const { source, target } = mappingEndpoints(mapping, reference);
    return Boolean(source && target);
  });
}

export function sharedCode(code: string, reference: ReferenceData) {
  const visited = new Set<string>();
  let current = code;
  while (!visited.has(current)) {
    visited.add(current);
    const mapping = reference.mappings.find((item) => item.code === current);
    if (!mapping) return current;
    const scoped = mapping.sourceProgram || mapping.sourceSpo || mapping.targetProgram || mapping.targetSpo;
    const endpoints = scoped ? mappingEndpoints(mapping, reference) : undefined;
    if (endpoints && (!endpoints.source || !endpoints.target)) return current;
    current = mapping.sharedCode;
  }
  return code;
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
    const previousEstimate = prior?.countSource === "Estimated" ? prior.students : null;
    const students = manualCount ? prior.students : registered ?? previousEstimate ?? (referenceEstimate >= 0 ? referenceEstimate : null);
    return [{
      code,
      title: definition.title,
      programs: [...new Set(definitions.map((exam) => exam.program))],
      cohorts: definitions.map((entry) => ({
        program: entry.program.trim().toUpperCase(), semester: entry.semester.trim(),
        compulsory: /\b(mandatory|compulsory|pflicht|pflichtmodul|pflichtmodule)\b/i.test(entry.requirement),
        repeater: /\b(repeater|repeat|wiederholung)\b/i.test(entry.requirement),
      })),
      secondExaminer: prior?.secondExaminerEdited ? prior.secondExaminer : definition.secondExaminer,
      secondExaminerEdited: prior?.secondExaminerEdited,
      examiner: prior && (prior.examinerEdited ?? !referenceChanged) ? prior.examiner
        : definition.examiner || definitions.find((exam) => exam.examiner)?.examiner || "",
      duration: prior && (prior.durationEdited ?? !referenceChanged) ? prior.duration : definition.duration,
      examinerEdited: prior?.examinerEdited ?? false,
      durationEdited: prior?.durationEdited ?? false,
      students,
      countSource: manualCount ? "Manual" : registered !== null
        ? cycle.registrationSource?.historical ? "Historical" : "Registered"
        : students === null ? "Pending" : "Estimated",
      digital: definition.format === "digital",
      sittings: prior?.sittings ?? 1,
      excluded: prior?.scopeEdited ? prior.excluded : registered === 0,
      scopeEdited: prior?.scopeEdited,
      sittingRules: prior?.sittingRules,
    }];
  });
  return [...events, ...(previous?.events.filter((event) => event.manual && !groups.has(event.code)) ?? [])];
}

export function adjacentRooms(first: string, second: string) {
  const pattern = /^([A-Z]+)([0-9])\.([0-9]+)$/i;
  const left = pattern.exec(first.trim());
  const right = pattern.exec(second.trim());
  return !!left && !!right && left[1].toUpperCase() === right[1].toUpperCase() &&
    left[2] === right[2] && Math.abs(Number(left[3]) - Number(right[3])) === 1;
}

function assignedExaminers(event: ExamEvent) {
  return [event.examiner, event.secondExaminer].flatMap((name) => name?.trim() ? [name.trim().toLowerCase()] : []);
}

function programCodes(event: ExamEvent) {
  return event.programs.map((program) => program.trim().toUpperCase()).filter(Boolean);
}

export function sittingProblems(proposal: Proposal, sitting: Sitting, availableDates = new Set(examDates(proposal.constraints))) {
  const event = proposal.events.find((item) => item.code === sitting.code);
  const slot = proposal.constraints.slots.find((item) => item.id === sitting.slotId);
  const codes = sittingRooms(sitting);
  const rooms = proposal.rooms.filter((room) => codes.includes(room.code));
  if (!event || !slot || rooms.length !== codes.length) return ["Choose a valid exam, time slot and distinct rooms."];
  const rule = event.sittingRules?.[sitting.number];
  const problems: string[] = [];
  if (rule?.time && sitting.date !== rule.time.date) problems.push("This exam has a fixed date.");
  if (rule?.time?.kind === "slot" && (sitting.slotId !== rule.time.slotId || slot.start !== rule.time.start || slot.end !== rule.time.end)) {
    problems.push("The fixed slot no longer matches the configured slot.");
  }
  if (rule?.manualSlot && (slot.start !== rule.manualSlot.start || slot.end !== rule.manualSlot.end)) {
    problems.push("The slot for this manually managed sitting has changed.");
  }
  if (rule?.room && (sitting.room !== rule.room || sitting.secondRoom)) problems.push("This exam requires its fixed room.");
  if (sitting.secondRoom && !adjacentRooms(sitting.room, sitting.secondRoom)) problems.push("Split rooms must be adjacent on the same floor.");
  if (!availableDates.has(sitting.date)) problems.push("Date is outside the enabled examination days.");
  if (event.duration <= 0) problems.push("Enter the exam duration.");
  if ((slotMinutes(slot.start, slot.end) ?? 0) < event.duration) problems.push("The exam is longer than the selected slot.");
  if (event.students !== null && rooms.reduce((sum, room) => sum + room.capacity, 0) < sittingAttendance(event, sitting.number)) {
    problems.push("Combined room capacity is too small.");
  }
  if (rooms.some((room) => room.digital !== event.digital)) {
    problems.push(event.digital ? "H11 · Digital exams require labs." : "H08 · Written exams require normal examination rooms.");
  }
  const examiners = assignedExaminers(event);
  const blocked = proposal.constraints.blocks.some((block) =>
    block.date === sitting.date && (!block.slotId || block.slotId === sitting.slotId) && (
      block.kind === "date" ||
      (block.kind === "room" && codes.includes(block.target)) ||
      (block.kind === "examiner" && examiners.includes(block.target.trim().toLowerCase()))
    ),
  );
  if (blocked) problems.push("A date, room or examiner is unavailable.");
  const reasons = new Set<string>();
  const start = toMinutes(slot.start);
  const end = start + event.duration;
  const programs = programCodes(event);
  const compulsory = event.cohorts?.filter((cohort) => cohort.compulsory) ?? [];
  for (const other of proposal.sittings) {
    if (other.code === sitting.code && other.number === sitting.number) continue;
    if (other.code === sitting.code && event.sittings > 1 && other.date !== sitting.date) {
      reasons.add("H06/H10 · Consecutive sittings must occur on the same day.");
    }
    if (other.date !== sitting.date) continue;
    const otherEvent = proposal.events.find((item) => item.code === other.code);
    const otherSlot = proposal.constraints.slots.find((item) => item.id === other.slotId);
    if (!otherEvent || otherEvent.excluded || !otherSlot) continue;
    const otherStart = toMinutes(otherSlot.start);
    const otherEnd = otherStart + otherEvent.duration;
    const overlap = start < otherEnd && otherStart < end;
    const gap = Math.max(start, otherStart) - Math.min(end, otherEnd);
    if (overlap && sittingRooms(other).some((code) => codes.includes(code))) reasons.add("H07 · A room is already booked.");
    if (overlap && assignedExaminers(otherEvent).some((name) => examiners.includes(name))) {
      reasons.add("H03 · An assigned examiner is already booked.");
    }
    if (other.code === sitting.code) {
      const expected = (sitting.number - other.number) * (event.duration + 15);
      if (start - otherStart !== expected) reasons.add("H06/H10 · Sittings need exactly 15 minutes between them, in sitting order.");
      continue;
    }
    if (overlap && proposal.registrationConflicts?.[event.code]?.includes(other.code)) {
      reasons.add("H20 · A student is registered for both overlapping exams.");
    }
    if (programCodes(otherEvent).some((program) => programs.includes(program)) && gap < 30) {
      reasons.add("H16 · Exams of the same programme require a 30-minute gap.");
    }
    for (const cohort of otherEvent.cohorts ?? []) {
      if (!cohort.compulsory || !cohort.program) continue;
      const matching = compulsory.filter((entry) => entry.program === cohort.program);
      if (overlap && matching.length) reasons.add("H02 · Compulsory exams of the same programme overlap.");
      if (!cohort.repeater && cohort.semester && matching.some((entry) => !entry.repeater && entry.semester === cohort.semester)) {
        reasons.add("H15 · Regular compulsory exams of the same programme and semester share a day.");
      }
    }
  }
  problems.push(...reasons);
  return problems;
}

function sittingAttendance(event: ExamEvent, number: number) {
  const students = event.students ?? 0;
  return Math.floor(students / event.sittings) + Number(number <= students % event.sittings);
}

function roomChoices(proposal: Proposal, event: ExamEvent, number: number, preferredRoom?: string) {
  const required = sittingAttendance(event, number);
  const fixedRoom = event.sittingRules?.[number]?.room;
  const rooms = proposal.rooms.filter((room) => room.digital === event.digital && (!fixedRoom || room.code === fixedRoom))
    .sort((a, b) => Number(b.code === preferredRoom) - Number(a.code === preferredRoom) ||
      a.capacity - b.capacity || a.code.localeCompare(b.code));
  const single = rooms.filter((room) => room.capacity >= required).map((room) => ({ room: room.code }));
  const pairs = fixedRoom || !required ? [] : rooms.flatMap((first, index) => rooms.slice(index + 1)
    .filter((second) => adjacentRooms(first.code, second.code) && first.capacity + second.capacity >= required)
    .map((second) => ({ room: first.code, secondRoom: second.code })));
  return { single, pairs };
}

function* candidates(proposal: Proposal, event: ExamEvent, number: number, dates: string[], preferredRoom?: string, preferredSlot?: string) {
  const rule = event.sittingRules?.[number];
  const allowedDates = rule?.time ? dates.filter((date) => date === rule.time?.date) : dates;
  const slots = proposal.constraints.slots.filter((slot) => rule?.time?.kind !== "slot" || slot.id === rule.time.slotId)
    .sort((a, b) => Number(b.id === preferredSlot) - Number(a.id === preferredSlot) || a.start.localeCompare(b.start));
  const { single, pairs } = roomChoices(proposal, event, number, preferredRoom);
  // Try one room before splitting, within each date.
  for (const date of allowedDates) {
    for (const choices of [single, pairs]) {
      for (const slot of slots) {
        for (const rooms of choices) yield { code: event.code, number, date, slotId: slot.id, ...rooms };
      }
    }
  }
}

function programmeDays(proposal: Proposal) {
  const events = new Map(proposal.events.filter((event) => !event.excluded).map((event) => [event.code, event]));
  const days = new Map<string, Map<string, Set<string>>>();
  for (const sitting of proposal.sittings) {
    const event = events.get(sitting.code);
    if (!event) continue;
    const programmes = days.get(sitting.date) ?? new Map<string, Set<string>>();
    for (const program of programCodes(event)) {
      const exams = programmes.get(program) ?? new Set<string>();
      exams.add(event.code);
      programmes.set(program, exams);
    }
    days.set(sitting.date, programmes);
  }
  return days;
}

function dailyPenalty(days: ReturnType<typeof programmeDays>, target: number, event: ExamEvent, date: string) {
  const programmes = days.get(date);
  const penalty = (count: number) => Math.max(0, count - target);
  return [...new Set(programCodes(event))].reduce((total, program) => {
    const exams = programmes?.get(program);
    const count = exams?.size ?? 0;
    return total + (exams?.has(event.code) ? 0 : penalty(count + 1) - penalty(count));
  }, 0);
}

function rankedDates(dates: string[], penalty: (date: string) => number) {
  return dates.map((date) => ({ date, penalty: penalty(date) })).sort((a, b) => a.penalty - b.penalty);
}

export function suggestPlacements(proposal: Proposal, event: ExamEvent, number: number, preferredDate?: string, preferredSlot?: string, preferredRoom?: string, rebalance = false) {
  if (event.sittingRules?.[number]?.manual) return [];
  const dates = examDates(proposal.constraints);
  const eligible = preferredDate && !rebalance ? dates.filter((date) => date >= preferredDate) : dates;
  const dateSet = new Set(eligible);
  const days = programmeDays({ ...proposal, sittings: proposal.sittings.filter((item) => item.code !== event.code || item.number !== number) });
  const penalty = (date: string) => dailyPenalty(days, dailyProgrammeTarget(proposal.constraints), event, date);
  const ordered = rebalance && preferredDate
    ? rankedDates(eligible, penalty).filter((entry) => entry.penalty < penalty(preferredDate)).map((entry) => entry.date)
    : eligible;
  const suggestions: Sitting[] = [];
  for (const candidate of candidates(proposal, event, number, ordered, preferredRoom, preferredSlot)) {
    if (!suggestions.some((item) => item.date === candidate.date) && !sittingProblems(proposal, candidate, dateSet).length) {
      suggestions.push(candidate);
      if (suggestions.length === 2) break;
    }
  }
  return suggestions;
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

  const conflicts = new Map<string, Set<string>>();
  for (const [first, second] of cycle.registrationConflicts ?? []) {
    const left = sharedCode(first, reference);
    const right = sharedCode(second, reference);
    if (left === right) continue;
    for (const [code, other] of [[left, right], [right, left]]) {
      const pairs = conflicts.get(code) ?? new Set<string>();
      pairs.add(other);
      conflicts.set(code, pairs);
    }
  }
  const proposal: Proposal = {
    id: crypto.randomUUID(),
    version: nextProposalVersion(cycle),
    createdAt: new Date().toISOString(),
    revision: cycle.revision,
    referenceRevision,
    constraints: cycle.constraints,
    rooms: reference.rooms,
    events,
    registrationSource: cycle.registrationSource,
    registrationConflicts: cycle.registrationConflicts && Object.fromEntries([...conflicts].map(([code, pairs]) => [code, [...pairs]])),
    sittings: [],
  };
  const dates = examDates(cycle.constraints);
  const dateSet = new Set(dates);
  const valid = (candidate: Sitting) => !sittingProblems(proposal, candidate, dateSet).length;

  const previousSittings = previous?.sittings ?? [];
  const eventFor = (sitting: Sitting) => events.find((event) =>
    event.code === sitting.code && !event.excluded && sitting.number <= event.sittings);

  // Manual placements still occupy rooms when a new constraint makes them invalid.
  for (const saved of previousSittings) {
    if (eventFor(saved)?.sittingRules?.[saved.number]?.manual) proposal.sittings.push(saved);
  }

  const pending = events.filter((event) => !event.excluded && event.duration > 0).flatMap((event) =>
    Array.from({ length: event.sittings }, (_, index) => {
      const number = index + 1;
      const rule = event.sittingRules?.[number];
      return { event, number, rule, priority: Number(Boolean(rule?.time)) + Number(rule?.time?.kind === "slot") + Number(Boolean(rule?.room)) };
    }).filter(({ rule }) => !rule?.manual),
  ).sort((a, b) => b.priority - a.priority || sittingAttendance(b.event, b.number) - sittingAttendance(a.event, a.number));

  const firstValid = (choices: Iterable<Sitting>) => {
    for (const candidate of choices) {
      if (valid(candidate)) return candidate;
    }
  };

  // Place locked sittings before preserving flexible assignments.
  for (const { event, number } of pending.filter((entry) => entry.priority > 0)) {
    const saved = previousSittings.find((item) => item.code === event.code && item.number === number);
    if (saved && valid(saved)) { proposal.sittings.push(saved); continue; }
    const historicalRoom = reference.history.findLast((entry) => entry.code === event.code)?.room;
    const placement = firstValid(candidates(proposal, event, number, dates, saved?.room ?? historicalRoom, saved?.slotId));
    if (placement) proposal.sittings.push(placement);
    else if (saved) proposal.sittings.push(saved); // Keep the blocked assignment visible for review.
  }
  for (const saved of previousSittings) {
    const entry = pending.find(({ event, number }) => event.code === saved.code && number === saved.number);
    if (entry?.priority === 0 && valid(saved)) proposal.sittings.push(saved);
  }
  for (const { event, number, priority } of pending) {
    if (priority || proposal.sittings.some((item) => item.code === event.code && item.number === number)) continue;
    const historicalRoom = reference.history.findLast((entry) => entry.code === event.code)?.room;
    const counts = programmeDays(proposal);
    const ordered = rankedDates(dates, (date) => dailyPenalty(counts, dailyProgrammeTarget(proposal.constraints), event, date));
    const placement = firstValid(candidates(proposal, event, number, ordered.map((entry) => entry.date), historicalRoom));
    if (placement) proposal.sittings.push(placement);
  }

  // Move an entire exam only when the move reduces the total number of exams over the daily targets.
  for (const event of events) {
    const current = proposal.sittings.filter((item) => item.code === event.code);
    const from = current[0]?.date;
    if (!from || event.excluded || current.length !== event.sittings || current.some((item) => {
      const rule = event.sittingRules?.[item.number];
      return item.date !== from || rule?.manual || rule?.time;
    })) continue;
    const target = dailyProgrammeTarget(proposal.constraints);
    const saved = proposal.sittings;
    const remaining = saved.filter((item) => item.code !== event.code);
    const counts = programmeDays({ ...proposal, sittings: remaining });
    const penalty = (date: string) => dailyPenalty(counts, target, event, date);
    const currentPenalty = penalty(from);
    if (!currentPenalty) continue;
    for (const { date, penalty: nextPenalty } of rankedDates(dates, penalty)) {
      if (nextPenalty >= currentPenalty) break;
      proposal.sittings = [...remaining];
      for (const sitting of [...current].sort((a, b) => a.number - b.number)) {
        const next = firstValid(candidates(proposal, event, sitting.number, [date], sitting.room, sitting.slotId));
        if (!next) break;
        proposal.sittings.push(next);
      }
      if (proposal.sittings.length === saved.length) break;
      proposal.sittings = saved;
    }
  }
  return proposal;
}

export function proposalChanges(previous: Proposal, next: Proposal) {
  const before = new Map(previous.sittings.map((item) => [sittingKey(item), item]));
  const after = new Map(next.sittings.map((item) => [sittingKey(item), item]));
  const describe = (proposal: Proposal, item?: Sitting) => {
    if (!item) return "Unscheduled";
    const slot = proposal.constraints.slots.find((entry) => entry.id === item.slotId);
    return `${item.date} · ${slot ? `${slot.start}–${slot.end}` : "Unavailable slot"} · ${sittingRoomLabel(proposal, item)}`;
  };
  return [...new Set([...before.keys(), ...after.keys()])].flatMap((key) => {
    const original = before.get(key);
    const updated = after.get(key);
    const from = describe(previous, original);
    const to = describe(next, updated);
    if (from === to && (!original || !updated ||
      (original.slotId === updated.slotId && sittingRooms(original).join("|") === sittingRooms(updated).join("|")))) return [];
    const sitting = updated ?? original!;
    const event = next.events.find((item) => item.code === sitting.code) ?? previous.events.find((item) => item.code === sitting.code);
    return [{ key, title: `${event?.title ?? sitting.code} · Sitting ${sitting.number}`, from, to }];
  });
}

export function proposalAdvisories(proposal: Proposal) {
  const warnings: string[] = [];
  const information: string[] = [];
  const dailyLoad: { date: string; program: string; codes: string[] }[] = [];
  for (const event of proposal.events.filter((entry) => !entry.excluded)) {
    if (event.students === null || !event.examiner || !event.cohorts?.some((cohort) => cohort.program)) {
      information.push(`${event.code} · Review attendance, examiner or programme data.`);
    }
  }
  for (const [date, programmes] of programmeDays(proposal)) {
    for (const [program, exams] of programmes) {
      if (exams.size <= dailyProgrammeTarget(proposal.constraints)) continue;
      dailyLoad.push({ date, program, codes: [...exams] });
      warnings.push(`S05 · ${date} · ${program} has ${exams.size} exams.`);
    }
  }
  if (proposal.registrationSource?.historical) {
    information.unshift(proposal.registrationConflicts
      ? "H20 · Clash checks use exam pairs observed in the historical export."
      : "H20 · The historical file supplies counts only. Student-level clashes cannot be checked with this file.");
  } else {
    information.unshift(proposal.registrationConflicts
      ? "H20 · Clash checks cover the exam pairs in the supplied registration export."
      : "H20 · Student-level clashes are not verified by aggregate registration counts.");
  }
  return { warnings, information, dailyLoad };
}
