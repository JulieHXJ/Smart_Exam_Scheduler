import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
after(() => server.close());
const { selectImportRows, mappingImportIssue } = await server.ssrLoadModule("/src/features/workspace/import-selection.ts");
const m = (code, sharedCode) => ({ code, sharedCode });
const loop = /circular exam mapping/;

test("an unticked mapping cannot hide a cycle with an existing mapping", () => {
  const existing = [m("100", "200")];
  const batch = { kind: "mappings", rows: [m("100", "300")] };
  const selected = selectImportRows(batch, new Set([0]));
  assert.match(mappingImportIssue(existing, [...selected.rows, m("200", "100")]), loop);
  assert.equal(mappingImportIssue(existing, [...batch.rows, m("200", "100")]), undefined);
});

test("unticked mappings do not produce false cycle or duplicate errors", () => {
  const batch = { kind: "mappings", rows: [m("100", "200")] };
  const selected = selectImportRows(batch, new Set([0]));
  assert.equal(mappingImportIssue([], [...selected.rows, m("200", "100")]), undefined);
  assert.equal(mappingImportIssue([], [...selected.rows, m("100", "300")]), undefined);
});

test("revalidating after changing selection rejects previously approved mappings", () => {
  const batch = { kind: "mappings", rows: [m("100", "300")] };
  const reviewed = [m("200", "100")];
  const existing = [m("100", "200")];
  assert.equal(mappingImportIssue(existing, [...selectImportRows(batch, new Set()).rows, ...reviewed]), undefined);
  assert.match(mappingImportIssue(existing, [...selectImportRows(batch, new Set([0])).rows, ...reviewed]), loop);
  assert.match(mappingImportIssue([], [m("100", "200"), m("200", "300"), m("300", "100")]), loop);
});

test("revalidating catches changed reference data, duplicates and ready-only loops", () => {
  const incoming = [m("100", "200")];
  assert.equal(mappingImportIssue([], incoming), undefined);
  assert.match(mappingImportIssue([m("200", "100")], incoming), loop);
  assert.match(mappingImportIssue([], [m("100", "200"), m("100", "300")]), /already selected/);
  assert.match(mappingImportIssue([], [m("100", "100")]), loop);
});

test("registration selection removes only conflicts involving unticked exams", () => {
  const batch = {
    kind: "registrations", historical: true, sourceTerm: "SS 2025",
    rows: ["A", "B", "C"].map((code) => ({ code, students: 10 })),
    conflictPairs: [["A", "B"], ["A", "C"], ["B", "C"]],
  };
  const selected = selectImportRows(batch, new Set([1]));
  assert.deepEqual(selected.rows.map(({ code }) => code), ["A", "C"]);
  assert.deepEqual(selected.conflictPairs, [["A", "C"]]);
  assert.equal(selected.historical, true);
  assert.equal(selected.sourceTerm, "SS 2025");
  assert.equal(batch.conflictPairs.length, 3);
  assert.deepEqual(selectImportRows(batch, new Set([0, 1, 2])).conflictPairs, []);
});

test("shared registrations retain raw-code conflicts while their canonical exam is selected", () => {
  const resolve = (code) => ({ OLD: "A", OLDER: "A" }[code] ?? code);
  const batch = {
    kind: "registrations", rows: ["A", "B", "C"].map((code) => ({ code, students: 10 })),
    conflictPairs: [["OLD", "B"], ["OLDER", "C"], ["B", "C"]],
  };
  assert.deepEqual(selectImportRows(batch, new Set([2]), resolve).conflictPairs, [["OLD", "B"]]);
  assert.deepEqual(selectImportRows(batch, new Set([0]), resolve).conflictPairs, [["B", "C"]]);
});

test("unknown conflict data remains unknown; verified empty conflicts stay empty", () => {
  const batch = { kind: "registrations", rows: [{ code: "A", students: 1 }, { code: "B", students: 2 }] };
  assert.equal(selectImportRows(batch, new Set([1])).conflictPairs, undefined);
  assert.deepEqual(selectImportRows({ ...batch, conflictPairs: [] }, new Set([1])).conflictPairs, []);
});
