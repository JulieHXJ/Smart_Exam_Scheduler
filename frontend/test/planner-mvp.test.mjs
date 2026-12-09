import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
after(() => server.close());
const { generateProposal, proposalAdvisories, sittingProblems, suggestPlacements } = await server.ssrLoadModule("/src/features/workspace/scheduling.ts");
const date = "2027-01-21";
const tomorrow = "2027-01-22";
const constraints = {
  periods: [{ start: date, end: tomorrow }],
  weekdays: [4, 5],
  slots: [
    { id: "first", start: "09:00", end: "10:00" },
    { id: "batch", start: "10:15", end: "11:15" },
    { id: "next", start: "11:30", end: "12:30" },
  ],
  blocks: [],
};
const rooms = [
  { code: "M1.01", capacity: 40, digital: false },
  { code: "M1.02", capacity: 40, digital: false },
  { code: "M3.01", capacity: 90, digital: true },
];
const event = (code, options = {}) => ({
  code, title: code, examiner: "", programs: [], duration: 60, students: 20,
  countSource: "Registered", digital: false, sittings: 1, excluded: false, ...options,
});
const placement = (code, room = "M1.01", slotId = "first", number = 1) => ({ code, number, date, slotId, room });
const proposal = (events, sittings, options = {}) => ({ constraints, rooms, events, sittings, ...options });
const cohort = { program: "IN", semester: "2", compulsory: true, repeater: false };
const regular = (code, options = {}) => event(code, { programs: ["IN"], cohorts: [cohort], ...options });

test("validates simultaneous compulsory exams, same-day cohorts and exact programme gaps", () => {
  const events = [regular("A"), regular("B")];
  const assigned = placement("B", "M1.02");
  const errors = sittingProblems(proposal(events, [placement("A")]), assigned);
  for (const rule of ["H02", "H15", "H16"]) assert(errors.some((error) => error.startsWith(rule)));
  const repeater = regular("B", { cohorts: [{ ...cohort, repeater: true }] });
  const expected = sittingProblems(proposal([events[0], repeater], [placement("A")]), { ...assigned, slotId: "batch" });
  assert.match(expected.join(" "), /H16/);
  assert.doesNotMatch(expected.join(" "), /H15/);
  assert.deepEqual(sittingProblems(proposal([events[0], repeater], [placement("A")]), { ...assigned, slotId: "next" }), []);
});

test("validates additional examiner overlaps and availability", () => {
  const events = [event("A", { secondExaminer: "Dr Test" }), event("B", { examiner: "dr test" })];
  const draft = proposal(events, [placement("B", "M1.02")], {
    constraints: { ...constraints, blocks: [{ date, slotId: "first", kind: "examiner", target: "Dr Test" }] },
  });
  const errors = sittingProblems(draft, placement("A")).join(" ");
  assert.match(errors, /unavailable/);
  assert.match(errors, /H03/);
});

test("enforces room type and checks all rooms of a split", () => {
  const draft = proposal([event("A", { students: 70 }), event("B", { digital: true })], []);
  assert.match(sittingProblems(draft, placement("A", "M3.01")).join(" "), /H08/);
  assert.match(sittingProblems(draft, placement("B")).join(" "), /H11/);
  assert.deepEqual(sittingProblems(draft, { ...placement("A"), secondRoom: "M1.02" }), []);
});

test("requires ordered batches on the same day with a 15-minute break", () => {
  const draft = proposal([event("A", { sittings: 2 })], [placement("A")]);
  assert.deepEqual(sittingProblems(draft, placement("A", "M1.01", "batch", 2)), []);
  assert.match(sittingProblems(draft, placement("A", "M1.01", "next", 2)).join(" "), /15 minutes/);
  assert.match(sittingProblems(draft, { ...placement("A", "M1.01", "batch", 2), date: tomorrow }).join(" "), /same day/);
});

test("flags cross-programme registration clashes without blocking separated exams", () => {
  const events = [event("A"), event("B")];
  const draft = proposal(events, [placement("B", "M1.02")], { registrationConflicts: { A: ["B"] } });
  assert.match(sittingProblems(draft, placement("A")).join(" "), /H20/);
  assert.deepEqual(sittingProblems(draft, placement("A", "M1.01", "batch")), []);
  assert.match(proposalAdvisories(proposal(events, [])).information[0], /not verified/);
});

test("collapses a shared-exam chain and ignores student collision within the shared exam", () => {
  const exam = (code, program) => ({
    code, title: code, program, spo: "2024", semester: "1", requirement: "Mandatory",
    examiner: code, duration: 60, estimate: 10, format: "written",
  });
  const reference = {
    exams: [exam("A", "IN"), exam("B", "WI"), exam("C", "TI")], rooms, history: [],
    mappings: [{ code: "A", sharedCode: "B" }, { code: "B", sharedCode: "C" }],
  };
  const draft = generateProposal({
    constraints, proposals: [], revision: 0, registrations: { C: 20 }, registrationConflicts: [["A", "B"]],
  }, reference, 0);
  assert.deepEqual(draft.events.map((item) => item.code), ["C"]);
  assert.deepEqual(draft.registrationConflicts, {});
  assert.equal(draft.sittings.length, 1);
});

test("counts multiple sittings of one exam once in the S05 daily advisory", () => {
  const events = [regular("A", { sittings: 2 }), regular("B"), regular("C")];
  const draft = proposal(events, [placement("A"), placement("A", "M1.01", "batch", 2), placement("B"), placement("C")]);
  assert.deepEqual(proposalAdvisories(draft).warnings, ["S05 · 2027-01-21 · IN has 3 exams."]);
});

test("uses newly available dates to spread existing exams while preserving locked placements", () => {
  const crowded = ["A", "B", "C", "D"];
  const manual = event("A", { programs: ["IIS"], sittingRules: { 1: { manual: true } } });
  const fixed = event("B", { programs: ["IIS"], sittingRules: { 1: { time: { kind: "date", date } } } });
  const slots = [9, 11, 13, 15].map((hour, index) => ({
    id: String(index), start: `${String(hour).padStart(2, "0")}:00`, end: `${hour + 1}:00`,
  }));
  const original = {
    ...constraints, periods: [{ start: "2027-01-18", end: "2027-02-05" }],
    slots, weekdays: [1, 2, 3, 4, 5],
    blocks: [{ date: "2027-01-11", kind: "date", slotId: "" }],
  };
  const previous = proposal(
    [manual, fixed, ...["C", "D"].map((code) => event(code, { programs: ["IIS"] }))],
    crowded.map((code, index) => placement(code, "M1.01", String(index))),
    { id: "original", constraints: original, referenceRevision: 0 },
  );
  const reference = {
    exams: crowded.map((code) => ({
      code, title: code, program: "IIS", spo: "2024", semester: "", requirement: "Elective",
      examiner: code, duration: 60, format: "written", estimate: 20,
    })),
    rooms, history: [], mappings: [],
  };
  const expanded = { ...original, periods: [{ start: "2027-01-11", end: "2027-02-15" }] };
  const cycle = { constraints: expanded, proposals: [previous], revision: 1, registrations: null };
  const draft = generateProposal(cycle, reference, 0, previous);
  assert.equal(draft.sittings.length, 4);
  assert.deepEqual(draft.sittings.filter((item) => item.date === date).map((item) => item.code).sort(), ["A", "B"]);
  assert.deepEqual(draft.sittings.filter((item) => item.date !== date).map((item) => item.date), ["2027-01-12", "2027-01-12"]);
  assert.equal(previous.sittings.filter((item) => item.date === date).length, 4);
  assert.deepEqual(proposalAdvisories(draft).warnings, []);
  for (const sitting of draft.sittings) assert.deepEqual(sittingProblems(draft, sitting), []);
  const relaxed = generateProposal({ ...cycle, constraints: { ...expanded, dailyProgrammeTarget: 4 } }, reference, 0, previous);
  assert.equal(relaxed.sittings.filter((item) => item.date === date).length, 4);
  assert.deepEqual(proposalAdvisories(relaxed).warnings, []);

  const alternatives = suggestPlacements({ ...previous, constraints: expanded }, previous.events[2], 1, date, "2", "M1.01", true);
  assert.equal(alternatives[0].date, "2027-01-12");
});

test("reuses one historical import across drafts and clears obsolete registration counts when inputs change", () => {
  const reference = {
    exams: ["A", "B"].map((code) => ({
      code, title: code, program: "IN", spo: "2024", semester: "", requirement: "Elective",
      examiner: code, duration: 60, format: "written", estimate: 10,
    })),
    rooms, history: [], mappings: [],
  };
  const registrationSource = { historical: true, term: "SS 2025" };
  const cycle = { constraints, proposals: [], revision: 1, registrations: { A: 20, B: 12 }, registrationSource,
    registrationConflicts: [["A", "B"]] };
  const first = generateProposal(cycle, reference, 0);
  const second = generateProposal({ ...cycle, proposals: [first] }, reference, 0, first);
  assert.equal(second.version, 2);
  assert.deepEqual(second.registrationSource, registrationSource);
  assert.deepEqual(second.events.map((exam) => [exam.students, exam.countSource]), [[20, "Historical"], [12, "Historical"]]);
  assert.deepEqual(second.registrationConflicts, { A: ["B"], B: ["A"] });
  const third = generateProposal({ ...cycle, proposals: [first, second], revision: 2,
    registrations: { A: 15 }, registrationSource: { historical: false }, registrationConflicts: undefined }, reference, 0, second);
  assert.deepEqual(third.events.map((exam) => [exam.students, exam.countSource]), [[15, "Registered"], [10, "Estimated"]]);
  assert.equal(third.registrationConflicts, undefined);
});

test("deletes only the selected confirmed schedule and preserves the next version number", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  const persisted = new Map();
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { localStorage: {
      getItem: (key) => persisted.get(key) ?? null,
      setItem: (key, value) => persisted.set(key, value),
      removeItem: (key) => persisted.delete(key),
    } },
  });
  try {
    const { useWorkspace } = await server.ssrLoadModule("/src/features/workspace/store.ts");
    const reference = { exams: [], rooms, history: [], mappings: [] };
    const first = { id: "first", version: 1, confirmedAt: "2027-01-15T12:00:00Z" };
    const draft = { id: "draft", version: 2 };
    const latest = { id: "latest", version: 3, confirmedAt: "2027-01-16T12:00:00Z" };
    const cycle = { id: "ws-2026", constraints, registrations: { A: 20 }, revision: 1, proposals: [first, draft, latest] };
    useWorkspace.setState({ reference, referenceRevision: 0, cycles: [cycle] });
    useWorkspace.getState().deleteConfirmedProposal(cycle.id, draft.id);
    useWorkspace.getState().deleteConfirmedProposal(cycle.id, latest.id);
    const updated = useWorkspace.getState().cycles[0];
    assert.deepEqual(updated.proposals, [first, draft]);
    assert.deepEqual(updated.registrations, cycle.registrations);
    assert.deepEqual(updated.constraints, cycle.constraints);
    assert.equal(updated.nextProposalVersion, 4);
    assert.equal(useWorkspace.getState().acceptProposal(cycle.id, {
      id: "next", version: 4, revision: 1, referenceRevision: 0,
    }), true);
    assert.deepEqual(JSON.parse([...persisted.values()][0]).state.cycles[0].proposals.map(({ id }) => id),
      ["first", "draft", "next"]);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "window", descriptor);
    else delete globalThis.window;
  }
});
