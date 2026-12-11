import { useI18n } from "@/features/language/language";
import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { Notice } from "./fields";
import { IMPORT_LABELS } from "./import-data";
import { leftOutCount, UNDO_LIMIT, type ImportAudit, type ImportRecord, type UndoResult } from "./model";
import { useWorkspace } from "./store";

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

function ImportDetails({ record, canUndo, onUndo, onClose }: {
  record: ImportRecord; canUndo: boolean; onUndo: () => void; onClose: () => void;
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
        {!!record.audit?.notes.length && <ul className="grid gap-1 rounded-md bg-muted/60 px-3 py-2 text-sm text-muted-foreground">
          {record.audit.notes.map((note, index) => <li key={index}>{note}</li>)}
        </ul>}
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
              const entry = parseEntry(line);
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
      {canUndo && <div className="flex justify-end border-t px-6 py-4">
        <Button variant="destructive" onClick={onUndo}>{t("Undo this import")}</Button>
      </div>}
    </SheetContent>
  </Sheet>;
}

export function ImportHistory({ records, canEdit }: { records: ImportRecord[]; canEdit: boolean }) {
  const { language, t } = useI18n();
  const undoImports = useWorkspace((state) => state.undoImports);
  const legacyUndo = useWorkspace((state) => state.referenceImportUndo?.id);
  const [selected, setSelected] = useState<string[]>([]);
  const [opened, setOpened] = useState<ImportRecord>();
  const [confirming, setConfirming] = useState<string[]>();
  const [result, setResult] = useState<UndoResult>();
  const undoable = (record: ImportRecord) => canEdit && !record.undone && (!!record.changes || record.id === legacyUndo);
  const candidates = records.filter(undoable).map((record) => record.id);
  const chosen = selected.filter((id) => candidates.includes(id));
  const allChosen = candidates.length > 0 && chosen.length === candidates.length;
  const toggle = (id: string, on: boolean) => setSelected((current) => on ? [...current, id] : current.filter((item) => item !== id));
  const confirmFiles = records.filter((record) => confirming?.includes(record.id));

  return <section className="grid gap-3" aria-labelledby="import-history">
    <h2 id="import-history" className="text-sm font-medium">{t("Import history")}</h2>
    {result && <Notice>{[
      t("{count} imports undone", { count: result.undone }),
      t("{count} rows restored", { count: result.restored }),
      result.kept > 0 && t("{count} rows kept because they changed after the import", { count: result.kept }),
    ].filter(Boolean).join(" · ")}</Notice>}
    <div className="overflow-hidden rounded-lg border bg-card">
      {canEdit && <div className="flex h-12 items-center gap-3 border-b px-4">
        <Checkbox aria-label={t("Select all imports that can be undone")} disabled={!candidates.length}
          checked={allChosen ? true : chosen.length ? "indeterminate" : false}
          onCheckedChange={(value) => setSelected(value === true ? candidates : [])} />
        <span className="flex-1 text-sm text-muted-foreground tabular-nums">
          {chosen.length ? t("{count} selected", { count: chosen.length }) : t("Select imports to undo them")}
        </span>
        {chosen.length > 0 && <>
          <Button size="sm" variant="ghost" onClick={() => setSelected([])}>{t("Clear")}</Button>
          <Button size="sm" variant="destructive" onClick={() => setConfirming(chosen)}>
            {t("Undo {count} imports", { count: chosen.length })}
          </Button>
        </>}
      </div>}
      <ul className="divide-y">
        {records.map((record) => {
          const canUndo = undoable(record);
          const isSelected = chosen.includes(record.id);
          return <li key={record.id} className={cn("flex items-center gap-3 pl-4 transition-colors",
            isSelected ? "bg-brand-soft" : "hover:bg-hover")}>
            {canEdit && <Checkbox checked={isSelected} disabled={!canUndo}
              aria-label={t("Select {file}", { file: record.file })}
              title={canUndo ? undefined : record.undone ? t("Already undone") : t("Undo is kept for the {count} most recent imports", { count: UNDO_LIMIT })}
              onCheckedChange={(value) => toggle(record.id, value === true)} />}
            <button type="button" onClick={() => setOpened(record)}
              className="flex min-w-0 flex-1 items-center gap-4 py-3 pr-4 text-left outline-none focus-visible:bg-hover active:bg-pressed">
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className={cn("truncate text-sm font-medium", record.undone && "text-muted-foreground line-through")}>{record.file}</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {new Date(record.date).toLocaleDateString(language)} · {t(IMPORT_LABELS[record.kind])}
                </span>
              </span>
              <RecordStatus record={record} />
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </button>
          </li>;
        })}
      </ul>
    </div>

    {opened && <ImportDetails record={records.find((record) => record.id === opened.id) ?? opened}
      canUndo={undoable(records.find((record) => record.id === opened.id) ?? opened)}
      onUndo={() => setConfirming([opened.id])} onClose={() => setOpened(undefined)} />}

    <Dialog open={!!confirming} onOpenChange={() => setConfirming(undefined)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Undo {count} imports?", { count: confirming?.length ?? 0 })}</DialogTitle>
          <DialogDescription>{t("This removes the rows these imports added and restores the rows they replaced. Rows edited since the import stay as they are.")}</DialogDescription>
        </DialogHeader>
        <ul className="grid gap-1 rounded-md bg-muted/60 px-3 py-2 text-sm">
          {confirmFiles.map((record) => <li key={record.id} className="truncate">{record.file}</li>)}
        </ul>
        <DialogFooter>
          <Button variant="outline" onClick={() => setConfirming(undefined)}>{t("Cancel")}</Button>
          <Button className="bg-destructive text-white hover:bg-destructive/90" onClick={() => {
            setResult(undoImports(confirming ?? []));
            setSelected([]);
            setConfirming(undefined);
          }}>{t("Undo {count} imports", { count: confirming?.length ?? 0 })}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </section>;
}
