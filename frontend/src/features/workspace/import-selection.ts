import type { ImportBatch, Mapping } from "./model";

/** Keep row selection and its derived registration conflicts in sync. */
export function selectImportRows(
  batch: ImportBatch, deselected: ReadonlySet<number>, resolveCode = (code: string) => code,
): ImportBatch {
  const selected = { ...batch, rows: (batch.rows as unknown[]).filter((_, index) => !deselected.has(index)) } as ImportBatch;
  if (selected.kind !== "registrations" || !deselected.size) return selected;
  const codes = new Set(selected.rows.map(({ code }) => resolveCode(code)));
  return {
    ...selected,
    // The server counts shared registrations together but returns conflicts using original codes.
    conflictPairs: selected.conflictPairs?.filter(([left, right]) =>
      codes.has(resolveCode(left)) && codes.has(resolveCode(right))),
  };
}

/** Validate the entire graph that would actually be saved, including existing mappings. */
export function mappingImportIssue(existing: Mapping[], incoming: Mapping[]): string | undefined {
  const selected = new Set<string>();
  const links = new Map(existing.map(({ code, sharedCode }) => [code, sharedCode]));
  for (const { code, sharedCode } of incoming) {
    if (selected.has(code)) return "This original exam number is already selected in this import.";
    selected.add(code);
    links.set(code, sharedCode);
  }
  const checked = new Set<string>();
  for (const start of links.keys()) {
    const path = new Set<string>();
    let cursor: string | undefined = start;
    while (cursor !== undefined && !checked.has(cursor)) {
      if (path.has(cursor)) return "This mapping would create a circular exam mapping.";
      path.add(cursor);
      cursor = links.get(cursor);
    }
    for (const code of path) checked.add(code);
  }
}
