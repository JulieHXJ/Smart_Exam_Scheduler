import type { ImportAudit } from "./model";
import { Notice } from "./fields";

export function ImportAuditDetails({ audit }: { audit: ImportAudit }) {
  const sections = [
    ["Ready to import", audit.ready],
    ["Rows flagged for review at source", audit.review],
    ["Manually approved for import", audit.manuallyApproved],
    ["Excluded from import", audit.excluded],
    ["Prerequisites (BZV)", audit.prerequisites],
  ] as const;
  return <div className="grid gap-2">
    {audit.notes.map((note, index) => <Notice key={index}>{note}</Notice>)}
    {sections.map(([title, entries]) => entries?.length ? <details key={title} className="text-sm">
      <summary className="cursor-pointer font-medium">{title} ({entries.length})</summary>
      <ul className="mt-2 max-h-64 list-disc space-y-1 overflow-y-auto pl-5">
        {entries.map((entry, index) => <li key={index}>{entry}</li>)}
      </ul>
    </details> : null)}
  </div>;
}
