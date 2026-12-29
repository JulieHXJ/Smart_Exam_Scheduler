import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { createServer } from "vite";

const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
const persisted = new Map();
Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
  getItem: (key) => persisted.get(key) ?? null,
  setItem: (key, value) => persisted.set(key, value),
  removeItem: (key) => persisted.delete(key),
} } });
const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
after(async () => {
  await server.close();
  if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
  else delete globalThis.window;
});
const { useWorkspace: store } = await server.ssrLoadModule("/src/features/workspace/legacy-store.ts");
beforeEach(() => store.setState({
  reference: { exams: [], rooms: [], mappings: [], history: [] },
  referenceRevision: 0, imports: [], cycles: [], referenceImportUndo: undefined,
}));
const m = (code, sharedCode) => ({ code, sharedCode });
const add = (file, rows) => store.getState().importData({ kind: "mappings", rows }, file);
const edit = (before, after) => assert.equal(store.getState().editReference(
  { kind: "mappings", row: before }, { kind: "mappings", row: after },
), undefined);

test("blocks cyclic undo atomically, retaining data, history and persistence, and permits retry", () => {
  add("A.csv", [m("100", "200")]);
  add("B.csv", [m("100", "300"), m("200", "400")]);
  edit(m("200", "400"), m("200", "100"));
  const before = store.getState();
  assert(persisted.size > 0, "store must persist through the browser storage mock");
  const savedBefore = [...persisted.entries()];
  const result = before.undoLatestImport("mappings");
  assert.match(result.error, /circular exam mapping/);
  assert.equal(result.restored, 0);
  assert.equal(store.getState(), before);
  assert.deepEqual([...persisted.entries()], savedBefore);
  assert.equal(store.getState().imports[0].undone, undefined);
  edit(m("200", "100"), m("200", "500"));
  const retried = store.getState().undoLatestImport("mappings");
  assert.equal(retried.error, undefined);
  assert.equal(retried.restored, 1);
  assert.equal(retried.kept, 1);
  assert.deepEqual(store.getState().reference.mappings, [m("100", "200"), m("200", "500")]);
  assert.equal(store.getState().imports[0].undone, true);
});

test("detects indirect loops through multiple manually edited mappings", () => {
  add("A.csv", [m("100", "200")]);
  add("B.csv", [m("100", "500"), m("200", "600"), m("300", "700")]);
  edit(m("200", "600"), m("200", "300"));
  edit(m("300", "700"), m("300", "100"));
  const before = store.getState();
  assert.match(before.undoLatestImport("mappings").error, /circular exam mapping/);
  assert.equal(store.getState(), before);
});

test("preserves room LIFO undo and manually edited values", () => {
  const room = (capacity) => ({ code: "R", name: "R", capacity, digital: false });
  const importRoom = (file, capacity) => store.getState().importData({ kind: "rooms", rows: [room(capacity)] }, file);
  importRoom("A.csv", 30);
  importRoom("B.csv", 45);
  store.getState().undoLatestImport("rooms");
  assert.deepEqual(store.getState().reference.rooms, [room(30)]);
  store.getState().undoLatestImport("rooms");
  assert.deepEqual(store.getState().reference.rooms, []);
  importRoom("C.csv", 30);
  assert.equal(store.getState().editReference({ kind: "rooms", row: room(30) }, { kind: "rooms", row: room(60) }), undefined);
  assert.equal(store.getState().undoLatestImport("rooms").kept, 1);
  assert.deepEqual(store.getState().reference.rooms, [room(60)]);
});
