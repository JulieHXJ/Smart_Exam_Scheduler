import { useI18n } from "@/features/language/language";
import { useState } from "react";
import { ChevronRight, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { Notice } from "./fields";
import { IMPORT_LABELS } from "./import-data";
import { ImportNotes } from "./ImportNotes";
import { leftOutCount, type ImportAudit, type ImportRecord, type ReferenceData, type UndoResult } from "./model";
import { latestImport, useWorkspace } from "./store";

type ReferenceKind = keyof ReferenceData;

type Tone = "teal" | "amber" | "neutral";
const TONES: Record<Tone, { dot: string; chip: string }> = {
  teal: { dot: "bg-teal", chip: "bg-teal-soft text-teal-ink" },
  amber: { dot: "bg-amber", chip: "bg-amber-soft text-amber-ink" },
  neutral: { dot: "bg-muted-foreground/50", chip: "bg-muted text-foreground ring-1 ring-border ring-inset" },
};
const SECTIONS: { id: Exclude<keyof ImportAudit, "notes">; label: string; tone: Tone }[] = [
  { id: "ready", label: "Ready", tone: "teal" },
  { id: "manuallyApproved", label: "Approved in review", tone: "teal" },
  { id: "review", label: "Needed review", tone: "amber" },
  { id: "excluded", label: "Excluded", tone: "neutral" },
  { id: "deselected", label: "Unticked by you", tone: "neutral" },
  { id: "prerequisites", label: "BZV", tone: "neutral" },
];

/** Audit lines read "BIS SPO 2025, p. 1 · 8101010 · Title · 90 min, written · description". */
function parseEntry(line: string) {
  const [source, code, title, detail, ...rest] = line.split(" · ");
  if (detail === undefined) return { title: line };
  return { source, code, title, detail: detail.charAt(0).toUpperCase() + detail.slice(1), description: rest.join(" · ") };
}

function StatusChip({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return <span className={cn("inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium tabular-nums", TONES[tone].chip)}>
    <span className={cn("size-1.5 rounded-full", TONES[tone].dot)} aria-hidden="true" />{children}
  </span>;
}

function RecordStatus({ record }: { record: ImportRecord }) {
  const { t } = useI18n();
  if (record.undone) return <StatusChip tone="neutral">{t("Undone")}</StatusChip>;
  const leftOut = leftOutCount(record.audit);
  return <span className="flex flex-wrap justify-end gap-1.5">
    <StatusChip tone="teal">{t("{count} imported", { count: record.count })}</StatusChip>
    {leftOut > 0 && <StatusChip tone="amber">{t("{count} left out", { count: leftOut })}</StatusChip>}
  </span>;
}

function ImportDetails({ record, canUndo, undoNote, onUndo, onClose }: {
  record: ImportRecord; canUndo: boolean; undoNote?: string; onUndo: () => void; onClose: () => void;
}) {
  const { language, t } = useI18n();
  const sections = SECTIONS.filter((section) => record.audit?.[section.id]?.length);
  const [active, setActive] = useState(sections[0]?.id);
  const entries = (active && record.audit?.[active]) || [];
  return <Sheet open onOpenChange={onClose}>
    <SheetContent className="flex flex-col gap-0 sm:max-w-xl">
      <SheetHeader className="gap-2 border-b p-6">
        <SheetTitle className="pr-8 break-all">{record.file}</SheetTitle>
        <SheetDescription>
          {new Date(record.date).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" })} · {t(IMPORT_LABELS[record.kind])}
        </SheetDescription>
        <RecordStatus record={record} />
      </SheetHeader>
      <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto p-6">
        <ImportNotes notes={record.audit?.notes ?? []} />
        {sections.length > 0 ? <>
          <div role="tablist" aria-label={t("Import report")} className="flex flex-wrap gap-1.5">
            {sections.map((section) => {
              const selected = section.id === active;
              return <button key={section.id} type="button" role="tab" aria-selected={selected}
                onClick={() => setActive(section.id)}
                className={cn(
                  "inline-flex h-8 items-center gap-2 rounded-md border px-3 text-sm transition-[background-color,color,transform] focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-[0.98]",
                  selected ? cn("border-transparent font-medium", TONES[section.tone].chip)
                    : "text-muted-foreground hover:bg-hover hover:text-foreground active:bg-pressed",
                )}>
                <span className={cn("size-1.5 rounded-full", TONES[section.tone].dot)} aria-hidden="true" />
                {t(section.label)}
                <span className="tabular-nums">{record.audit?.[section.id]?.length}</span>
              </button>;
            })}
          </div>
          <ul role="tabpanel" className="divide-y rounded-md border">
            {entries.map((line, index) => {
              const entry = parseEntry(line.split(" · ").map((part) => t(part)).join(" · "));
              return <li key={index} className="grid gap-1 px-4 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-medium">{entry.title}</span>
                  {entry.code && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{entry.code}</span>}
                </div>
                {entry.source && <p className="text-xs text-muted-foreground">{entry.source} · {entry.detail}</p>}
                {entry.description && <p className="line-clamp-3 text-xs text-muted-foreground">{entry.description}</p>}
              </li>;
            })}
          </ul>
        </> : <Notice>{t("This import has no detailed report.")}</Notice>}
      </div>
      {canUndo ? <div className="flex justify-end border-t px-6 py-4">
        <Button variant="destructive" onClick={onUndo}>{t("Undo this import")}</Button>
      </div> : undoNote && <p className="border-t px-6 py-4 text-sm text-muted-foreground">{undoNote}</p>}
    </SheetContent>
  </Sheet>;
}

export function ImportHistory({ kind, records, canEdit }: { kind: ReferenceKind; records: ImportRecord[]; canEdit: boolean }) {
  const { language, t } = useI18n();
  const saving = useWorkspace(s => s.busy || s.needsReload);
  const undoLatestImport = useWorkspace((state) => state.undoLatestImport);
  const legacyUndo = useWorkspace((state) => state.referenceImportUndo?.id);
  const [opened, setOpened] = useState<ImportRecord>();
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<UndoResult>();
  // Last in, first out: only the newest import of this kind can be undone, and only while its changes are kept.
  const latest = latestImport(records, kind);
  const undoable = canEdit && !!latest && (!!latest.changes || latest.id === legacyUndo) ? latest : undefined;
  const current = opened && (records.find((record) => record.id === opened.id) ?? opened);

  return <section className="grid gap-3" aria-labelledby="import-history">
    <div className="flex min-h-8 items-center justify-between gap-3">
      <h2 id="import-history" className="text-sm font-medium">{t("Import history")}</h2>
      {undoable && <Button size="sm" variant="outline" onClick={() => setConfirming(true)}><Undo2 /> {t("Undo last import")}</Button>}
    </div>
    {result && <Notice error={!!result.error}>{result.error ? t(result.error) : [
      t("{file} undone", { file: result.file }),
      t("{count} rows restored", { count: result.restored }),
      result.kept > 0 && t("{count} rows kept because they changed after the import", { count: result.kept }),
    ].filter(Boolean).join(" · ")}</Notice>}
    <ul className="divide-y overflow-hidden rounded-lg border bg-card">
      {records.map((record) => <li key={record.id}>
        <button type="button" onClick={() => setOpened(record)}
          className="flex w-full items-center gap-4 px-4 py-3 text-left transition-colors outline-none hover:bg-hover focus-visible:bg-hover active:bg-pressed">
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className={cn("truncate text-sm font-medium", record.undone && "text-muted-foreground line-through")}>{record.file}</span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {new Date(record.date).toLocaleDateString(language)} · {t(IMPORT_LABELS[record.kind])}
            </span>
          </span>
          <RecordStatus record={record} />
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      </li>)}
    </ul>

    {current && <ImportDetails record={current} canUndo={current.id === undoable?.id}
      undoNote={canEdit && !current.undone && current.kind !== "registrations"
        ? t(current.id === latest?.id ? "Undo is no longer available for this import." : "Only the most recent import can be undone. Undo the newer imports first.")
        : undefined}
      onUndo={() => setConfirming(true)} onClose={() => setOpened(undefined)} />}

    <Dialog open={confirming && !!undoable} onOpenChange={() => setConfirming(false)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Undo the import of {file}?", { file: undoable?.file ?? "" })}</DialogTitle>
          <DialogDescription>{t("This removes the rows this import added and restores the rows it replaced. Rows edited since the import stay as they are.")}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => setConfirming(false)}>{t("Cancel")}</Button>
          <Button disabled={saving} className="bg-destructive text-white hover:bg-destructive/90" onClick={async () => {
            try { setResult(await undoLatestImport(kind)); setConfirming(false); setOpened(undefined); } catch { /* Retain dialog on error. */ }
          }}>{t("Undo import")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </section>;
}
