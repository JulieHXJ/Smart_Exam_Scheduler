import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";
import { createServer } from "vite";

const backend = fileURLToPath(new URL("../../backend/", import.meta.url));
const cases = JSON.parse(readFileSync(new URL("../../backend/test/fixtures/validator-parity.json", import.meta.url), "utf8"));
const bridge = spawnSync(process.env.PYTHON || "python", ["test/scheduling/parity_runner.py"], { cwd: backend, encoding: "utf8" });
assert.equal(bridge.status, 0, `Activate the backend Python environment or install backend requirements before npm test:\n${bridge.stderr}`);
const actualBackend = JSON.parse(bridge.stdout);
const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
after(() => server.close());
const legacy = await server.ssrLoadModule("/src/features/workspace/scheduling.ts");

function modified(base, assignments) {
  const result = structuredClone(base);
  for (const [path, value] of Object.entries(assignments)) {
    const keys = path.split(".");
    let target = result;
    for (const key of keys.slice(0, -1)) target = target[key];
    target[keys.at(-1)] = structuredClone(value);
  }
  return result;
}

const messages = new Map([
  ["Choose a valid exam, time slot and distinct rooms.", "REFERENCE"],
  ["This exam has a fixed date.", "FIXED_DATE"],
  ["The fixed slot no longer matches the configured slot.", "FIXED_SLOT"],
  ["The slot for this manually managed sitting has changed.", "MANUAL_SLOT"],
  ["This exam requires its fixed room.", "FIXED_ROOM"],
  ["Written exams can use at most two rooms per sitting.", "ROOM_COUNT"],
  ["Split rooms must be adjacent on the same floor.", "ROOM_ADJACENCY"],
  ["Date is outside the enabled examination days.", "EXAM_DATE"],
  ["Enter the exam duration.", "DURATION"],
  ["The exam is longer than the selected slot.", "SLOT_DURATION"],
  ["Choose only the rooms allowed for this exam.", "ALLOWED_ROOM"],
  ["The scheduled sittings do not have enough seats for all students.", "CAPACITY"],
  ["Combined room capacity is too small.", "CAPACITY"],
  ["A date, room or examiner is unavailable.", "UNAVAILABLE"],
]);

function family(message, event) {
  if (message.startsWith("H06/H10") || message.startsWith("Sittings need")) return event.digital ? "H10" : "H06";
  const code = /^(H\d\d|S05)\b/.exec(message)?.[1];
  if (code) return code;
  assert(messages.has(message), `Unmapped legacy validation message: ${message}`);
  return messages.get(message);
}

for (const scenario of cases.placements) {
  test(`validator parity: ${scenario.id}`, () => {
    const snapshot = modified(cases.baseline, scenario.set);
    const before = structuredClone(snapshot);
    const errors = [...new Set(snapshot.sittings.flatMap((sitting) =>
      legacy.sittingProblems(snapshot, sitting).map((text) => family(text, snapshot.events.find((e) => e.code === sitting.code)))) )].sort();
    const warnings = [...new Set(legacy.proposalAdvisories(snapshot).warnings.map((text) => family(text)))].sort();
    assert.deepEqual({ errors, warnings }, { errors: [...scenario.expected.errors].sort(), warnings: [...scenario.expected.warnings].sort() });
    const expectedBackend = scenario.backend || scenario.expected;
    assert.deepEqual(actualBackend.placements[scenario.id], {
      valid: expectedBackend.errors.length === 0,
      errors: [...expectedBackend.errors].sort(), warnings: [...expectedBackend.warnings].sort(),
    });
    if (scenario.difference) assert(["whole-proposal-completeness", "excluded-placement-hardening", "cohort-normalization"].includes(scenario.difference));
    if (!scenario.difference) assert.deepEqual({ errors, warnings }, { errors: actualBackend.placements[scenario.id].errors, warnings: actualBackend.placements[scenario.id].warnings });
    assert.deepEqual(snapshot, before);
  });
}

for (const scenario of cases.constraints) {
  test(`constraint parity: ${scenario.id}`, () => {
    const constraints = modified(cases.baseline.constraints, scenario.set);
    const valid = !legacy.constraintsError(constraints);
    assert.equal(valid, scenario.valid);
    assert.equal(actualBackend.constraints[scenario.id], valid);
  });
}

for (const scenario of cases.shared) {
  test(`shared exam parity: ${scenario.id}`, () => {
    const reference = {
      ...scenario.reference,
      exams: scenario.reference.exams.map((e) => ({ title: e.code, semester: "", requirement: "Elective", duration: 60, examiner: "", format: "written", ...e })),
      rooms: cases.baseline.rooms, history: [],
    };
    const groups = {};
    for (const e of reference.exams) {
      if (e.format === "other" || !e.code) continue;
      const code = legacy.sharedCode(e.code, reference);
      groups[code] = [...new Set([...(groups[code] || []), e.code])];
    }
    const generated = legacy.generateProposal({ constraints: cases.baseline.constraints, proposals: [], revision: 0,
      registrations: scenario.registrations, registrationConflicts: scenario.conflictPairs }, reference, 0);
    const canonicalCodes = Object.fromEntries(scenario.codes.map((code) => [code, legacy.sharedCode(code, reference)]));
    const targets = [...new Set([...Object.keys(groups), ...Object.values(canonicalCodes).filter(Boolean)])];
    const registrationCounts = Object.fromEntries(targets.map((code) => [code,
      generated?.events.find((e) => e.code === code)?.students ?? scenario.registrations?.[code] ?? null]));
    const registrationConflicts = Object.fromEntries(Object.entries(generated?.registrationConflicts || {}).map(([code, values]) => [code, [...values].sort()]));
    assert.deepEqual(actualBackend.shared[scenario.id], { canonicalCodes, groups, registrationCounts, registrationConflicts,
      unmatchedCodes: legacy.registrationIssues(reference, scenario.codes) });
  });
}
