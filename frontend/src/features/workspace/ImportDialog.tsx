import { useI18n } from "@/features/language/language";
import { useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  IMPORT_COLUMNS, IMPORT_LABELS, REQUIRED_COLUMNS, parseImport, readImportFile, suggestColumns, suggestSource,
  type ColumnMapping, type ImportSheet,
} from "./import-data";
import { api, ApiError } from "@/lib/api";
import { isDemo } from "@/lib/demo";
import { Field, Notice, Select } from "./fields";
import { ImportNotes } from "./ImportNotes";
import { mappingImportIssue, selectImportRows } from "./import-selection";
import { MappingReview } from "./MappingReview";
import { StudyPlanReview } from "./StudyPlanReview";
import { leftOutCount, type Cycle, type ExamDefinition, type HistoricalEntry, type ImportAudit, type ImportBatch, type ImportKind, type Mapping, type Room } from "./model";
import { knownPrerequisiteCodes } from "./registration-review";

import { referenceKey, useWorkspace } from "./store";

type Step = "file" | "check" | "review" | "import";
type Translate = ReturnType<typeof useI18n>["t"];
const STEP_LABELS: Record<Step, string> = { file: "Choose file", check: "Check rows", review: "Review", import: "Import" };

/** One readable line pair per imported row, so the preview never needs a wide table. */
function describeRow(batch: ImportBatch, row: unknown, t: Translate, previous?: number): { title: string; meta: string } {
  const meta = (...parts: (string | number | false | undefined)[]) => parts.filter(Boolean).join(" · ");
  switch (batch.kind) {
    case "exams": {
      const exam = row as ExamDefinition;
      const format = { written: "Written", digital: "Digital", other: "Other" }[exam.format];
      return { title: exam.title, meta: meta(exam.code, `${exam.program} SPO ${exam.spo}`,
        exam.semester && t("Semester {number}", { number: exam.semester }),
        exam.duration ? `${t(format)}, ${exam.duration} min` : t(format), exam.examiner) };
    }
    case "mappings": {
      const mapping = row as Mapping;
      return { title: `${mapping.code} → ${mapping.sharedCode}`, meta: meta(mapping.sourceTitle, mapping.targetTitle && `→ ${mapping.targetTitle}`) };
    }
    case "rooms": {
      const room = row as Room;
      return { title: room.name, meta: meta(room.code !== room.name && room.code, t("{count} seats", { count: room.capacity }), room.equipment, room.digital && t("Digital")) };
    }
    case "history": {
      const entry = row as HistoricalEntry;
      return { title: entry.title || entry.code, meta: meta(entry.title && entry.code, entry.term, entry.date, entry.start, entry.room) };
    }
    case "registrations": {
      const entry = row as { code: string; students: number };
      return { title: entry.code, meta: meta(t("{count} students", { count: entry.students }),
        previous !== undefined && t("previously {count}", { count: previous })) };
    }
  }
}

export function ImportDialog({ initialKind, cycle, onClose }: { initialKind: ImportKind; cycle?: Cycle; onClose: () => void }) {
  const { t } = useI18n();
  const [kind, setKind] = useState(initialKind);
  const [file, setFile] = useState<File>();
  const [historical, setHistorical] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [sheets, setSheets] = useState<ImportSheet[]>([]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [headerRow, setHeaderRow] = useState("1");
  const [columns, setColumns] = useState<ColumnMapping>({});
  const sheet = sheets[sheetIndex];
  const heading = sheet?.rows[Number(headerRow) - 1] ?? [];
  const [batch, setBatch] = useState<ImportBatch>();
  const [audit, setAudit] = useState<ImportAudit>();
  const [approvals, setApprovals] = useState<Record<string, ExamDefinition>>({});
  const [mappingApprovals, setMappingApprovals] = useState<Record<string, Mapping>>({});
  // Rows of the file the user unticked in the check step; they are left out of the import.
  const [deselected, setDeselected] = useState<ReadonlySet<number>>(new Set());
  const [query, setQuery] = useState("");
  const automatic = kind === "mappings" || kind === "registrations";
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<Step>("file");
  const [error, setError] = useState("");
  const saving = useWorkspace(s => s.busy || s.needsReload);
  const importData = useWorkspace((state) => state.importData);
  const reference = useWorkspace((state) => state.reference);
  const imports = useWorkspace((state) => state.imports);
  const prerequisites = knownPrerequisiteCodes(imports);
  const canonicalCodes = useWorkspace(s => s.canonicalCodes);
  const [expectedReferenceRevision] = useState(useWorkspace.getState().referenceRevision);
  const [expectedCycleRevision] = useState(cycle?.revision);
  const canonical = (code: string) => canonicalCodes[code] ?? code;
  const selectedBatch = batch && selectImportRows(batch, deselected, canonical);
  const issues = selectedBatch?.kind === "registrations"
    ? selectedBatch.rows.map(row => row.code).filter(code => !reference.exams.some(exam => exam.code === code || canonical(exam.code) === code)).filter((code) => !prerequisites.has(code)) : [];
  const approved = Object.values(approvals);
  const approvedMappings = Object.values(mappingApprovals);
  const rows = selectedBatch?.kind === "exams" ? [...selectedBatch.rows, ...approved]
    : selectedBatch?.kind === "mappings" ? [...selectedBatch.rows, ...approvedMappings] : selectedBatch?.rows ?? [];
  const reviewCount = batch?.kind === "exams" || batch?.kind === "mappings" ? batch.reviewRows?.length ?? 0 : 0;
  const reviewable = kind === "exams" || kind === "mappings";
  const steps: Step[] = ["file", "check", ...(reviewable ? ["review" as const] : []), "import"];
  const skipped = leftOutCount(audit, approved.length) + deselected.size;

  function showBatch(next: ImportBatch) {
    setBatch(next);
    setDeselected(new Set());
    setQuery("");
    setStep("check");
  }
  const choices = (Object.keys(IMPORT_LABELS) as ImportKind[]).filter((item) =>
    cycle ? item === "registrations" : item !== "registrations",
  );

  function selectSource(nextSheets: ImportSheet[], nextSheet: number, nextRow: string, nextKind: ImportKind) {
    setSheetIndex(nextSheet);
    setHeaderRow(nextRow);
    setColumns(suggestColumns(nextSheets[nextSheet]?.rows[Number(nextRow) - 1] ?? [], nextKind));
    setBatch(undefined);
    setAudit(undefined);
    setApprovals({});
    setMappingApprovals({});
    setError("");
    setStep("file");
  }

  async function readFile() {
    if (!file) return;
    setBusy(true);
    setError("");
    setBatch(undefined);
    setAudit(undefined);
    setApprovals({});
    setMappingApprovals({});
    try {
      const nativeReferenceFile = (kind === "exams" && /\.pdf$/i.test(file.name))
        || ((kind === "rooms" || kind === "history") && /\.xls[xm]$/i.test(file.name));
      if (nativeReferenceFile && !isDemo) {
        const data = new FormData();
        data.set("file", file);
        try {
          const { notes, review, audit, ...parsed } = await api<ImportBatch & { notes: string[]; review?: string[]; audit?: Omit<ImportAudit, "notes"> }>(
            `/imports/${kind}/preview`, { method: "POST", headers: {}, body: data },
          );
          setAudit({ notes, review, ...audit });
          showBatch(parsed);
          return;
        } catch (problem) {
          const unsupportedTemplate = problem instanceof ApiError && (
            (kind === "rooms" && problem.message.startsWith("No schedulable rooms found.")) ||
            (kind === "history" && problem.message.startsWith("No faculty schedule table found."))
          );
          if (!unsupportedTemplate) throw problem;
        }
      }
      const workbook = await readImportFile(file);
      const source = suggestSource(workbook, kind);
      if (!automatic) {
        setSheets(workbook);
        selectSource(workbook, source.sheetIndex, String(source.headerIndex + 1), kind);
        return;
      }

      const sheet = workbook[source.sheetIndex];
      const columns = suggestColumns(sheet?.rows[source.headerIndex] ?? [], kind);
      if (sheet && REQUIRED_COLUMNS[kind].every((column) => columns[column] !== undefined)) {
        const parsed = parseImport(sheet, kind, source.headerIndex, columns);
        if (parsed.kind === "registrations" && cycle) {
          const label = /(?<![a-z0-9])(wintersemester|sommersemester|ws|ss)[\s_-]*(20\d{2})(?!\d)/i.exec(file.name);
          const sourceTerm = label && `${/^(ws|wintersemester)$/i.test(label[1]) ? "WS" : "SS"} ${label[2]}`;
          const cycleTerm = `${cycle.term} ${cycle.year}`;
          if (sourceTerm && sourceTerm !== cycleTerm && !historical) {
            throw new Error(t("The file is for {source}, but this planning cycle is {cycle}. Choose Historical data (test planning) to use it for a simulation.", { source: sourceTerm, cycle: cycleTerm }));
          }
          showBatch({ ...parsed, historical, sourceTerm });
        } else {
          showBatch(parsed);
        }
        return;
      }

      if (/\.csv$/i.test(file.name)) {
        throw new Error(t("This CSV is missing the required columns: {columns}.", { columns: REQUIRED_COLUMNS[kind].join(", ") }));
      }
      if (isDemo) {
        throw new Error("School exports need the connected PrufPlan app. The public demo accepts the prepared CSV template.");
      }

      const data = new FormData();
      data.set("file", file);
      if (cycle) {
        data.set("cycle_term", `${cycle.term} ${cycle.year}`);
        data.set("allow_historical", String(historical));
        data.set("aliases", JSON.stringify(Object.fromEntries(reference.mappings.map(({ code }) => [code, canonical(code)]))));
      }
      if (kind === "mappings") {
        data.set("catalog", JSON.stringify(reference.exams.map(({ code, program, spo, title }) => ({ code, program, spo, title }))));
      }
      const { notes, review, audit, ...parsed } = await api<ImportBatch & { notes: string[]; review?: string[]; audit?: Omit<ImportAudit, "notes"> }>(`/imports/${kind}/preview`, {
        method: "POST",
        headers: {},
        body: data,
      });
      setAudit({ notes, review, ...audit });
      showBatch(parsed.kind === "registrations" ? { ...parsed, historical } : parsed);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "This file could not be read.");
    } finally {
      setBusy(false);
    }
  }

  function preview() {
    if (!sheet) return;
    setError("");
    try {
      showBatch(parseImport(sheet, kind, Number(headerRow) - 1, columns));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "This sheet could not be imported.");
    }
  }

  async function applyImport() {
    if (!file || !batch || !selectedBatch) return;
    const selected = selectedBatch.kind === "exams" ? { kind: "exams" as const, rows: [...selectedBatch.rows, ...approved] }
      : selectedBatch.kind === "mappings" ? { kind: "mappings" as const, rows: [...selectedBatch.rows, ...approvedMappings] } : selectedBatch;
    // Selection may have changed after review, or mappings may have changed in another view.
    if (selected.kind === "mappings") {
      const issue = mappingImportIssue(useWorkspace.getState().reference.mappings, selected.rows);
      if (issue) { setError(issue); return; }
    }
    const manuallyApproved = [
      ...approved.map((exam) =>
        `${exam.program} SPO ${exam.spo}, p. ${exam.page} · ${exam.code} · ${exam.title} · ${exam.format}, ${exam.duration} min`),
      ...Object.entries(mappingApprovals).map(([row, mapping]) =>
        `${row} · ${mapping.code} ${mapping.sourceTitle} → ${mapping.sharedCode} ${mapping.targetTitle}`),
    ];
    const left = [...deselected].sort((a, b) => a - b).map((index) => {
      const { title, meta } = describeRow(batch, batch.rows[index], t);
      return meta ? `${title} (${meta.replaceAll(" · ", ", ")})` : title;
    });
    const report = manuallyApproved.length || left.length
      ? { notes: [], ...audit, ...(manuallyApproved.length ? { manuallyApproved } : {}), ...(left.length ? { deselected: left } : {}) }
      : audit;
    try { await importData(selected, file.name, cycle?.id, report, expectedReferenceRevision, expectedCycleRevision); onClose(); }
    catch (error) { setError(error instanceof Error ? error.message : "Import failed."); }
  }

  // Programmes and SPOs in an exam import, e.g. "BIS SPO 2019 · 12 exams", shown again before importing.
  const planCounts = new Map<string, number>();
  if (batch?.kind === "exams") {
    for (const exam of rows as ExamDefinition[]) {
      const plan = `${exam.program} SPO ${exam.spo}`;
      planCounts.set(plan, (planCounts.get(plan) ?? 0) + 1);
    }
  }
  const plans = [...planCounts].map(([plan, count]) => t("{plan} · {count} exams", { plan, count }));
  const position = steps.indexOf(step);
  const next = steps[position + 1];
  const back = steps[position - 1];
  const notes = audit?.notes ?? [];
  const described = step === "check" && batch ? batch.rows.map((row, index) => ({ index, ...describeRow(batch, row, t,
    batch.kind === "registrations" ? cycle?.registrations?.[batch.rows[index].code] : undefined) })) : [];
  const needle = query.trim().toLowerCase();
  const visible = needle ? described.filter(({ title, meta }) => `${title} ${meta}`.toLowerCase().includes(needle)) : described;
  const allVisibleSelected = visible.every(({ index }) => !deselected.has(index));
  function toggleRows(items: { index: number }[], include: boolean) {
    setDeselected((current) => {
      const next = new Set(current);
      for (const { index } of items) if (include) next.delete(index); else next.add(index);
      return next;
    });
  }

  return <Dialog open onOpenChange={onClose}>
    <DialogContent className="flex max-h-[90dvh] flex-col gap-0 p-0 sm:max-w-2xl">
      <DialogHeader className="gap-4 border-b p-6 pb-0">
        <div className="grid gap-1">
          <DialogTitle>{cycle ? t("Import registrations") : t("Import reference data")}</DialogTitle>
          <DialogDescription>{file && step !== "file" ? file.name : automatic
            ? t("Choose a file and check the preview before applying it.")
            : kind === "exams" && !isDemo
              ? t("Choose a Study Plan PDF. Review the extracted exams before applying the import.")
              : kind === "rooms" && !isDemo
                ? t("Choose the faculty room workbook and review the detected room list.")
                : kind === "history" && !isDemo
                  ? t("Choose the faculty schedule workbook to preview the Gesamt worksheet.")
                  : t("Choose a spreadsheet and review its columns before importing.")}</DialogDescription>
        </div>
        <ol className="-mb-px flex gap-6" aria-label={t("Import steps")}>
          {steps.map((item, index) => <li key={item} aria-current={item === step ? "step" : undefined}
            className={cn("flex items-center gap-2 border-b-2 pb-3 text-sm",
              item === step ? "border-brand text-foreground" : "border-transparent",
              index < position ? "text-foreground" : item !== step && "text-muted-foreground")}>
            <span className={cn("grid size-5 place-items-center rounded-full border text-xs tabular-nums",
              index < position && "border-foreground bg-foreground text-background")}>
              {index < position ? <Check className="size-3" aria-hidden="true" /> : index + 1}
            </span>
            {t(STEP_LABELS[item])}
          </li>)}
        </ol>
      </DialogHeader>

      <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto p-6">
        {step === "file" && <>
          {!cycle && <Field label={t("File type")}><Select value={kind} disabled={busy} onChange={(e) => {
            const nextKind = e.target.value as ImportKind;
            setKind(nextKind);
            const source = suggestSource(sheets, nextKind);
            selectSource(sheets, source.sheetIndex, String(source.headerIndex + 1), nextKind);
          }}>{choices.map((item) => <option value={item} key={item}>{t(IMPORT_LABELS[item])}</option>)}</Select></Field>}
          <Field label={t("Choose file")}><Input type="file" accept={kind === "exams" && !isDemo ? ".pdf,.csv,.xlsx,.xlsm" : ".csv,.xlsx,.xlsm"} disabled={busy} onChange={(e) => {
            setFile(e.target.files?.[0]); setSheets([]); selectSource([], 0, "1", kind);
          }} /></Field>
          {(!automatic || isDemo) && <a className="w-fit text-sm font-medium text-foreground underline underline-offset-4 hover:text-muted-foreground" download={`${kind}-template.csv`}
            href={`data:text/csv;charset=utf-8,${encodeURIComponent(IMPORT_COLUMNS[kind] + "\n")}`}>{t("Download CSV template")}</a>}
          {automatic && isDemo && <Notice>{t("The public demo accepts prepared files using the CSV template.")}</Notice>}
          {kind === "registrations" && <>
            <Field label={t("Use registrations as")}>
              <Select value={historical ? "historical" : "current"} disabled={busy} onChange={(e) => {
                setHistorical(e.target.value === "historical");
                setBatch(undefined); setAudit(undefined); setError("");
              }}>
                <option value="current">{t("Current cycle registrations")}</option>
                <option value="historical">{t("Historical data (test planning)")}</option>
              </Select>
            </Field>
            <Notice>{historical
              ? t("Use a past semester’s registrations to generate test schedules for the selected cycle. Applying replaces this cycle’s active registration data.")
              : t("Applying this import replaces the registration counts for this cycle.")}</Notice>
          </>}
          {!automatic && sheet && <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("Worksheet")}><Select value={sheetIndex} onChange={(e) =>
                selectSource(sheets, Number(e.target.value), "1", kind)}>
                {sheets.map((item, index) => <option key={index} value={index}>{item.name}</option>)}
              </Select></Field>
              <Field label={t("Header row")}><Input type="number" min="1" max={sheet.rows.length} value={headerRow}
                onChange={(e) => selectSource(sheets, sheetIndex, e.target.value, kind)} /></Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {IMPORT_COLUMNS[kind].split(",").map((field) => <Field key={field}
                label={REQUIRED_COLUMNS[kind].includes(field) ? t("{field} (required)", { field }) : field}>
                <Select value={columns[field] ?? ""} onChange={(e) => {
                  setColumns({ ...columns, [field]: e.target.value === "" ? undefined : Number(e.target.value) });
                  setBatch(undefined); setError("");
                }}>
                  <option value="">{t("Select column")}</option>
                  {heading.map((value, index) => <option key={index} value={index}>{t("Column")} {index + 1} · {value || t("(blank heading)")}
                  </option>)}
                </Select>
              </Field>)}
            </div>
          </>}
        </>}

        {step === "check" && batch && <>
          <ImportNotes notes={notes} />
          {batch.kind === "registrations" && batch.historical && <Notice>
            {t("Historical test data")} · {batch.sourceTerm ?? t("Source semester unknown")}
          </Notice>}
          {issues.length > 0 && <Notice>{t("Unmatched codes:")} {issues.slice(0, 10).join(", ")}{issues.length > 10 ? "…" : ""}. {t("They are stored but excluded from proposal generation until matched.")}</Notice>}
          <section className="grid gap-2">
            <div className="flex min-h-7 items-center justify-between gap-3">
              <h3 className="text-sm font-medium tabular-nums">{deselected.size
                ? t("{selected} of {total} rows selected", { selected: batch.rows.length - deselected.size, total: batch.rows.length })
                : t("{count} rows ready to import", { count: batch.rows.length })}</h3>
              {batch.rows.length > 1 && <Button size="sm" variant="ghost" onClick={() => toggleRows(visible, !allVisibleSelected)}>
                {allVisibleSelected ? query ? t("Deselect shown") : t("Deselect all") : query ? t("Select shown") : t("Select all")}
              </Button>}
            </div>
            {batch.rows.length > 1 && <p className="text-xs text-muted-foreground">{t("Untick the rows you don’t need. They are left out of the import.")}</p>}
            {batch.rows.length > 10 && <Input type="search" value={query} placeholder={t("Filter rows")} aria-label={t("Filter rows")}
              onChange={(e) => setQuery(e.target.value)} />}
            {batch.rows.length ? visible.length ? <ul className="divide-y rounded-md border">
              {visible.map(({ index, title, meta }) => {
                const included = !deselected.has(index);
                return <li key={index}>
                  <label className="flex cursor-pointer items-start gap-3 px-3 py-2 hover:bg-muted/50">
                    <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-foreground" checked={included}
                      onChange={(e) => toggleRows([{ index }], e.target.checked)} />
                    <span className={cn("grid min-w-0 gap-0.5", !included && "text-muted-foreground")}>
                      <span className={cn("text-sm font-medium", !included && "line-through decoration-muted-foreground/60")}>{title}</span>
                      <span className="text-xs text-muted-foreground tabular-nums">{meta}</span>
                    </span>
                  </label>
                </li>;
              })}
            </ul> : <Notice>{t("No rows match this filter.")}</Notice>
              : <Notice>{t("No rows can be imported directly. Continue to review the remaining rows.")}</Notice>}
          </section>
          {reviewCount > 0 && <p className="text-sm text-muted-foreground">
            {t("{count} more rows need your review before they can be imported.", { count: reviewCount })}
          </p>}
        </>}

        {step === "review" && !reviewCount && <Notice>{t("Every row in this file is ready. Nothing needs review.")}</Notice>}

        {step === "review" && batch?.kind === "exams" && !!reviewCount && <>
          <p className="text-sm text-muted-foreground">{t("Approve only written or digital components that need scheduling. Leave other rows unselected.")}</p>
          <p className="text-sm font-medium tabular-nums">{t("{selected} of {total} approved", { selected: approved.length, total: reviewCount })}</p>
          <div className="grid gap-3">
            {batch.reviewRows?.map((row) => <StudyPlanReview key={row.id} row={row} approved={approvals[row.id]}
              onApprove={(exam) => {
                const key = referenceKey("exams", exam);
                if ([...(selectedBatch?.kind === "exams" ? selectedBatch.rows : []), ...approved].some((entry) => referenceKey("exams", entry) === key)) {
                  return "An exam with this number, programme and SPO is already selected.";
                }
                setApprovals((current) => ({ ...current, [row.id]: exam }));
              }}
              onRemove={() => setApprovals((current) => Object.fromEntries(Object.entries(current).filter(([id]) => id !== row.id)))} />)}
          </div>
        </>}

        {step === "review" && batch?.kind === "mappings" && !!reviewCount && <>
          <p className="text-sm text-muted-foreground">{t("Select the official exam numbers. Mappings with missing exam list entries become active once both entries are imported.")}</p>
          <p className="text-sm font-medium tabular-nums">{t("{selected} of {total} approved", { selected: approvedMappings.length, total: reviewCount })}</p>
          <div className="grid gap-3">
            {batch.reviewRows?.map((row) => <MappingReview key={row.id} row={row} exams={reference.exams}
              approved={mappingApprovals[row.id]}
              onApprove={(mapping) => {
                const existing = new Map(reference.mappings.map((entry) => [entry.code, entry.sharedCode]));
                const staged = [...(selectedBatch?.kind === "mappings" ? selectedBatch.rows : []), ...approvedMappings];
                if (staged.some((entry) => entry.code === mapping.code)) {
                  return "This original exam number is already selected in this import.";
                }
                if (existing.has(mapping.code) && existing.get(mapping.code) !== mapping.sharedCode) {
                  return "This exam already maps to a different number. Check the existing entry in Exam Mappings.";
                }
                const issue = mappingImportIssue(reference.mappings, [...staged, mapping]);
                if (issue) return issue;
                setMappingApprovals((current) => ({ ...current, [row.id]: mapping }));
              }}
              onRemove={() => setMappingApprovals((current) =>
                Object.fromEntries(Object.entries(current).filter(([id]) => id !== row.id)))} />)}
          </div>
        </>}

        {step === "import" && batch && <div className="grid gap-4">
          <p className="grid gap-1">
            <span className="text-3xl font-medium tabular-nums">{rows.length}</span>
            <span className="text-sm text-muted-foreground">{t("rows will be added to {target}", { target: t(IMPORT_LABELS[batch.kind]) })}</span>
          </p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-md border px-4 py-3 text-sm">
            <dt className="text-muted-foreground">{t("File")}</dt><dd className="min-w-0 truncate">{file?.name}</dd>
            <dt className="text-muted-foreground">{t("Ready from the file")}</dt><dd className="tabular-nums">{batch.rows.length - deselected.size}</dd>
            {deselected.size > 0 && <><dt className="text-muted-foreground">{t("Unticked by you")}</dt>
              <dd className="tabular-nums">{deselected.size}</dd></>}
            {reviewCount > 0 && <><dt className="text-muted-foreground">{t("Approved in review")}</dt>
              <dd className="tabular-nums">{approved.length + approvedMappings.length}</dd></>}
            {batch.kind === "exams" && skipped > 0 && <><dt className="text-muted-foreground">{t("Left out")}</dt>
              <dd className="tabular-nums">{skipped} · <span className="text-muted-foreground">{t("listed in the import report")}</span></dd></>}
          </dl>
          {batch.kind === "registrations" && <Notice>{t("Applying this import replaces the registration counts for this cycle.")}</Notice>}
        </div>}

        {error && <Notice error>{t(error)}</Notice>}
      </div>

      <DialogFooter className="m-0 px-6 py-4 sm:justify-between">
        {back ? <Button variant="outline" onClick={() => setStep(back)}>{t("Back")}</Button>
          : <Button variant="outline" onClick={onClose}>{t("Cancel")}</Button>}
        {step === "file" ? batch ? <Button onClick={() => setStep("check")}>{t("Continue")}</Button>
          : !automatic && sheet ? <Button onClick={preview}>{t("Preview import")}</Button>
            : <Button disabled={!file || busy} onClick={() => void readFile()}>
              {busy ? t("Reading file…") : automatic || (kind === "history" && !isDemo) ? t("Preview import") : t("Read file")}
            </Button>
          : step === "import" ? <Button disabled={!rows.length} onClick={() => setConfirming(true)}>{t("Import {count} rows", { count: rows.length })}</Button>
            : next && <Button onClick={() => setStep(next)}>
              {next === "review" && reviewCount ? t("Review {count} rows", { count: reviewCount }) : t("Continue")}
            </Button>}
      </DialogFooter>
    </DialogContent>

    {/* A last look at the file name, so a wrong file (e.g. another SPO) is caught before it changes the data. */}
    <Dialog open={confirming} onOpenChange={setConfirming}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="break-all">{t("Import {file}?", { file: file?.name ?? "" })}</DialogTitle>
          <DialogDescription>{t("Check that this is the right file. {count} rows will be added to {target}.", {
            count: rows.length, target: t(IMPORT_LABELS[batch?.kind ?? kind]),
          })}</DialogDescription>
        </DialogHeader>
        {plans.length > 0 && <ul className="grid gap-1 rounded-md bg-muted/60 px-3 py-2 text-sm">
          {plans.map((plan) => <li key={plan} className="tabular-nums">{plan}</li>)}
        </ul>}
        <DialogFooter>
          <Button variant="outline" onClick={() => setConfirming(false)}>{t("Back")}</Button>
          <Button disabled={saving} onClick={() => { setConfirming(false); void applyImport(); }}>{t("Import {count} rows", { count: rows.length })}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </Dialog>;
}
