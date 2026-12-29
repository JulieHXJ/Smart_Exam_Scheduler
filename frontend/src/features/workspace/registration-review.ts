import type { ImportRecord, ReferenceData } from "./model";

export function registrationCatalog(reference: ReferenceData, canonicalCodes: Record<string, string> = {}) {
  const catalog = new Map<string, { eventCode: string; exams: ReferenceData["exams"] }>();
  for (const exam of reference.exams) {
    const eventCode = canonicalCodes[exam.code] ?? exam.code;
    for (const code of new Set([exam.code, eventCode])) {
      const match = catalog.get(code);
      if (match) match.exams.push(exam);
      else catalog.set(code, { eventCode, exams: [exam] });
    }
  }
  return catalog;
}

export function knownPrerequisiteCodes(imports: ImportRecord[]) {
  const codes = new Set<string>();
  for (const entry of imports) {
    if (entry.kind !== "exams" || entry.undone || !entry.audit) continue;
    // The Study Plan importer retains linked and unlinked BZV findings in its audit.
    for (const line of [...(entry.audit.prerequisites ?? []), ...(entry.audit.review ?? [])]) {
      const [, code, , reason] = line.split(" · ");
      if (/^[0-9]+$/.test(code ?? "") && (reason === "BZV linked as a prerequisite" ||
        reason === "BZV could not be linked to an importable final exam")) codes.add(code);
    }
  }
  return codes;
}
