import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";
import { createServer } from "vite";

const backend = fileURLToPath(new URL("../../backend/", import.meta.url));
const fixtures = JSON.parse(readFileSync(new URL("../../backend/test/fixtures/generator-parity.json", import.meta.url), "utf8"));
const bridge = spawnSync(process.env.PYTHON || "python", ["test/scheduling/generator_parity_runner.py"], { cwd: backend, encoding: "utf8" });
assert.equal(bridge.status, 0, bridge.stderr);
const actual = JSON.parse(bridge.stdout);
const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
after(() => server.close());
const { generateProposal } = await server.ssrLoadModule("/src/features/workspace/scheduling.ts");

function observable(proposal) {
  const fields = ["code", "title", "programs", "cohorts", "examiner", "secondExaminer", "duration", "students", "countSource", "digital", "sittings", "excluded", "allowedRooms"];
  return {
    events: proposal.events.map((event) => ({
      ...Object.fromEntries(fields.filter((key) => event[key] !== undefined && event[key] !== null).map((key) => [key, event[key]])),
      // A pending count has semantic meaning; optional room fields do not.
      students: event.students ?? null,
      sittingRules: Object.fromEntries(Object.entries(event.sittingRules || {}).map(([n, rule]) => [n, {
        ...rule, manual: rule.manual || false,
      }])),
      roomBatching: event.roomBatching || false,
    })),
    sittings: proposal.sittings,
    registrationConflicts: proposal.registrationConflicts || {},
  };
}

for (const fixture of fixtures.cases) {
  const scenario = { id: fixture.id, ...structuredClone(fixtures.baseline) };
  for (const [path, value] of Object.entries(fixture.set)) {
    const keys = path.split(".");
    let target = scenario;
    for (const key of keys.slice(0, -1)) target = target[key];
    target[keys.at(-1)] = structuredClone(value);
  }
  test(`generator parity: ${scenario.id}`, () => {
    const before = structuredClone(scenario);
    const legacy = generateProposal({ ...scenario.inputs, proposals: [], revision: 0 }, scenario.reference,
      scenario.referenceRevision, scenario.previous);
    assert(legacy);
    assert.deepEqual(observable(actual[scenario.id]), observable(legacy));
    assert.deepEqual(scenario, before);
  });
}
