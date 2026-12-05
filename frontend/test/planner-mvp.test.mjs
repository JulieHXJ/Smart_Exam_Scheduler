import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
after(() => server.close());
const { generateProposal, proposalAdvisories, sittingProblems } = await server.ssrLoadModule("/src/features/workspace/scheduling.ts");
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
