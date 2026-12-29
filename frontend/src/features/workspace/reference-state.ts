/** Import selection, reference editing and undo are UI data transformations. */
import { mergeTags, UNDO_LIMIT, type EditableReference, type ImportAudit, type ImportBatch, type ImportRecord, type ReferenceChange, type ReferenceData, type UndoResult } from './model';

export type ReferenceState = { reference: ReferenceData; imports: ImportRecord[]; referenceImportUndo?: { id: string; reference: ReferenceData } };
type Row = ReferenceData[keyof ReferenceData][number];
export function referenceKey(kind: keyof ReferenceData, row: Row) {
  if (kind === 'exams' && 'program' in row) return row.code ? JSON.stringify([row.code, row.program, row.spo]) : JSON.stringify(['missing-number', row.internalId ?? [row.program,row.spo,row.title,row.page ?? null]]);
  if (kind === 'history') return stable(row);
  return row.code;
}
function stable(value: unknown): string {
  const ordered = (item: unknown): unknown => Array.isArray(item) ? item.map(ordered) : item && typeof item === 'object'
    ? Object.fromEntries(Object.entries(item).filter(([,v]) => v !== undefined).sort(([a],[b]) => a.localeCompare(b)).map(([k,v]) => [k,ordered(v)])) : item;
  return JSON.stringify(ordered(value));
}
function equal(kind: keyof ReferenceData, left: Row, right: Row) {
  // JSONB changes object key order; DTOs materialize optional defaults. Neither
  // is a manual edit and neither may disable import undo after a round trip.
  const normalize = (row: Row) => {
    const optional = new Set(['estimate','secondExaminer','tags','sourceProgram','sourceSpo','targetProgram','targetSpo']);
    const defaults = kind === 'exams' ? { examiner: '' } : kind === 'rooms' ? { name: '', equipment: '' } : {};
    return { ...defaults, ...Object.fromEntries(Object.entries(row).filter(([key,value]) => value !== undefined && !(value === null && optional.has(key)))) };
  };
  return stable(normalize(left)) === stable(normalize(right));
}
export function latestImport(imports: ImportRecord[], kind: ImportRecord['kind']) {
  return imports.find(record => record.kind === kind && !record.undone);
}
function changes(kind: keyof ReferenceData, before: ReferenceData, after: ReferenceData): ReferenceChange[] {
  const old = new Map(before[kind].map(row => [referenceKey(kind, row), row]));
  return after[kind].flatMap(row => {
    const key = referenceKey(kind, row), previous = old.get(key);
    return previous && equal(kind, previous, row) ? [] : [{ key, before: previous, after: row }];
  });
}
function mappingLoop(rows: ReferenceData['mappings']) {
  const links = new Map(rows.map(row => [row.code, row.sharedCode]));
  for (const code of links.keys()) {
    const visited = new Set<string>(); let cursor: string | undefined = code;
    while (cursor !== undefined) { if (visited.has(cursor)) return true; visited.add(cursor); cursor = links.get(cursor); }
  }
  return false;
}
export function importReference(state: ReferenceState, batch: Exclude<ImportBatch, { kind: 'registrations' }>, file: string, audit?: ImportAudit): ReferenceState {
  const reference = structuredClone(state.reference);
  const kind = batch.kind;
  const index = new Map<string, Row>(reference[kind].map(row => [referenceKey(kind, row), row]));
  for (const raw of batch.rows) {
    const incoming = kind === 'exams' && 'program' in raw && !raw.code && !raw.internalId ? { ...raw, internalId: crypto.randomUUID() } : raw;
    const key = referenceKey(kind, incoming), old = index.get(key);
    index.set(key, kind === 'exams' && 'program' in incoming
      ? { ...incoming, tags: mergeTags(old && 'tags' in old ? old.tags : undefined, incoming.tags) } : incoming);
  }
  Object.assign(reference, { [kind]: [...index.values()] });
  const record: ImportRecord = { id: crypto.randomUUID(), file, kind, count: batch.rows.length, date: new Date().toISOString(), audit, changes: changes(kind, state.reference, reference) };
  return { reference, imports: [record, ...state.imports].map((item, i) => i >= UNDO_LIMIT ? { ...item, changes: undefined } : item) };
}
export function undoReference(state: ReferenceState, kind: keyof ReferenceData): { next?: ReferenceState; result?: UndoResult } {
  const record = latestImport(state.imports, kind);
  const diff = record && (record.changes ?? (state.referenceImportUndo?.id === record.id ? changes(kind, state.referenceImportUndo.reference, state.reference) : undefined));
  if (!record || !diff) return {};
  const result: UndoResult = { file: record.file, restored: 0, kept: 0 };
  let rows: Row[] = state.reference[kind];
  for (const change of diff) {
    const index = rows.findIndex(row => referenceKey(kind, row) === referenceKey(kind, change.after));
    if (index < 0 || !equal(kind, rows[index], change.after)) { result.kept++; continue; }
    rows = change.before ? rows.map((row, i) => i === index ? change.before! : row) : rows.filter((_, i) => i !== index);
    result.restored++;
  }
  if (kind === 'mappings' && mappingLoop(rows as ReferenceData['mappings'])) return { result: { file: record.file, restored: 0, kept: 0, error: 'Undo would create a circular exam mapping. Adjust the manually edited mappings and try again. No data was changed.' } };
  return { result, next: { reference: { ...state.reference, [kind]: rows }, imports: state.imports.map(item => item.id === record.id ? { ...item, undone: true, changes: undefined } : item) } };
}
export function editReference(state: ReferenceState, previous: EditableReference, updated: EditableReference): ReferenceState {
  if (previous.kind !== updated.kind) throw new Error('The reference record type changed.');
  const kind = previous.kind, key = referenceKey(kind, previous.row), nextKey = referenceKey(kind, updated.row);
  const records: Row[] = state.reference[kind];
  const current = records.find(row => referenceKey(kind, row) === key);
  if (!current || !equal(kind, current, previous.row)) throw new Error('The original record changed. Reload before editing.');
  if (key !== nextKey && records.some(row => referenceKey(kind, row) === nextKey)) throw new Error('A record with this identifier already exists.');
  const edited = records.map(row => referenceKey(kind, row) === key ? updated.row : row);
  if (kind === 'mappings' && mappingLoop(edited as ReferenceData['mappings'])) throw new Error('The mapping would create a loop.');
  return { reference: { ...state.reference, [kind]: edited }, imports: state.imports };
}
