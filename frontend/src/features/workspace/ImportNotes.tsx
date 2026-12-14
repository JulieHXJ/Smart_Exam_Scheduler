import { useI18n } from "@/features/language/language";
import { cn } from "@/lib/utils";

/** What each count in the parser notes means, keyed by its label. */
const EXPLANATIONS: Record<string, string> = {
  // Mapping workbooks: each row links a module of the old SPO to the same module in the new SPO.
  "Pairs detected": "Rows that link an exam of the old SPO to its exam in the new SPO. A linked pair is scheduled as one exam.",
  "Resolved": "Both exam numbers are known, from the file or the exam list. These pairs are imported directly.",
  "Pairs to review": "One or both exam numbers are missing or ambiguous. You choose them in the Review step.",
  "Rows without a counterpart": "A module on one side only, or a section heading. There is nothing to link, so these rows are skipped.",
  "Repeated pairs": "The same pair appears more than once in the file. It is imported once.",
  "Already use the same code": "Both SPOs already share the exam number, so no link is needed.",
  // Study plans.
  "Source rows": "Module rows read from the study plan table for this SPO.",
  "Ready": "Written or digital final exams with a number and a fixed length. These are imported directly.",
  "Review": "Rows that need your decision, e.g. a portfolio, a missing exam number or no fixed length.",
  "Excluded": "Rows that are never scheduled, such as the thesis, the internship or a reference to the elective catalogue.",
  "BZV rows": "Coursework that must be passed before an exam (BZV). Linked to its exam, not scheduled.",
};

type Count = { label: string; value: number };
type Note = { text: string } | { heading?: string; counts: Count[] };

/**
 * Parser notes come as sentences such as "14 pairs detected · 0 resolved · 14 pairs to review." or
 * "BIS SPO 2019: 48 source rows · 10 ready · 37 review." Notes made only of counts become a list; others stay text.
 */
function parseNote(note: string): Note {
  const [, heading, body] = /^([^:·]+):\s+(.+)$/.exec(note) ?? [undefined, undefined, note];
  const parts = body.replace(/\.$/, "").split(" · ");
  const counts = parts.map((part) => /^(\d+)\s+(.+)$/.exec(part.trim()));
  if (parts.length < 2 || counts.some((match) => !match)) return { text: note };
  return {
    heading,
    counts: counts.map((match) => ({ value: Number(match![1]), label: match![2].charAt(0).toUpperCase() + match![2].slice(1) })),
  };
}

export function ImportNotes({ notes }: { notes: string[] }) {
  const { t } = useI18n();
  if (!notes.length) return null;
  const parsed = notes.map(parseNote);
  const texts = parsed.filter((note): note is { text: string } => "text" in note);
  const tables = parsed.filter((note) => "counts" in note);
  // One table explains each count in place; several tables (one per SPO) share one legend below.
  const inline = tables.length === 1;
  const legend = [...new Set(tables.flatMap((note) => note.counts.map((count) => count.label)))]
    .filter((label) => EXPLANATIONS[label]);
  return <div className="grid gap-3 rounded-md bg-muted/60 px-4 py-3 text-sm">
    {texts.map((note, index) => <p key={index} className="text-muted-foreground">{t(note.text)}</p>)}
    {tables.length > 0 && <div className={cn("grid gap-x-8 gap-y-3", tables.length > 1 && "sm:grid-cols-2")}>
      {tables.map((note, index) => <div key={index} className="grid content-start gap-1">
        {note.heading && <p className="pb-0.5 font-medium">{note.heading}</p>}
        <dl className={cn("grid", inline ? "gap-2.5" : "gap-1")}>
          {note.counts.map((count) => <div key={count.label} className="grid gap-0.5">
            <div className="flex items-baseline justify-between gap-4">
              <dt className={cn(count.value ? "text-foreground" : "text-muted-foreground")}>{t(count.label)}</dt>
              <dd className={cn("tabular-nums", count.value ? "font-medium" : "text-muted-foreground")}>{count.value}</dd>
            </div>
            {inline && EXPLANATIONS[count.label] && <dd className="pr-8 text-xs text-muted-foreground">{t(EXPLANATIONS[count.label])}</dd>}
          </div>)}
        </dl>
      </div>)}
    </div>}
    {!inline && legend.length > 0 && <dl className="grid gap-1.5 border-t pt-3 text-xs">
      {legend.map((label) => <div key={label}>
        <dt className="inline font-medium">{t(label)}: </dt>
        <dd className="inline text-muted-foreground">{t(EXPLANATIONS[label])}</dd>
      </div>)}
    </dl>}
  </div>;
}
