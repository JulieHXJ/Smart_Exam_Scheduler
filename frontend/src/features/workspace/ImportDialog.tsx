import { useI18n } from "@/features/language/language";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  IMPORT_COLUMNS, IMPORT_LABELS, REQUIRED_COLUMNS, parseImport, readImportFile, suggestColumns, suggestSource,
  type ColumnMapping, type ImportSheet,
} from "./import-data";
import { api, ApiError } from "@/lib/api";
import { isDemo } from "@/lib/demo";
import { Field, Notice, Select } from "./fields";
import { ImportAuditDetails } from "./ImportAuditDetails";
import { MappingReview } from "./MappingReview";
import { StudyPlanReview } from "./StudyPlanReview";
import type { Cycle, ExamDefinition, ImportAudit, ImportBatch, ImportKind, Mapping } from "./model";
import { knownPrerequisiteCodes } from "./registration-review";
import { activeMappings, registrationIssues, sharedCode } from "./scheduling";
import { referenceKey, useWorkspace } from "./store";

export function ImportDialog({ initialKind, cycle, onClose }: { initialKind: ImportKind; cycle?: Cycle; onClose: () => void }) {
  const { t } = useI18n();
  const [kind, setKind] = useState(initialKind);
  const [file, setFile] = useState<File>();
  const [historical, setHistorical] = useState(false);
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
  const automatic = kind === "mappings" || kind === "registrations";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const importData = useWorkspace((state) => state.importData);
  const reference = useWorkspace((state) => state.reference);
  const imports = useWorkspace((state) => state.imports);
  const prerequisites = knownPrerequisiteCodes(imports);
  const issues = batch?.kind === "registrations"
    ? registrationIssues(reference, batch.rows.map((row) => row.code)).filter((code) => !prerequisites.has(code)) : [];
  const approved = Object.values(approvals);
  const approvedMappings = Object.values(mappingApprovals);
  const rows = batch?.kind === "exams" ? [...batch.rows, ...approved]
    : batch?.kind === "mappings" ? [...batch.rows, ...approvedMappings] : batch?.rows ?? [];
  const headers = Object.keys(rows[0] ?? {}).filter((key) => key !== "details");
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
          setBatch(parsed);
          setAudit({ notes, review, ...audit });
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
          setBatch({ ...parsed, historical, sourceTerm });
        } else {
          setBatch(parsed);
        }
        return;
      }

      if (/\.csv$/i.test(file.name)) {
        throw new Error(t("This CSV is missing the required columns: {columns}.", { columns: REQUIRED_COLUMNS[kind].join(", ") }));
      }
      if (isDemo) {
        throw new Error("School exports need the connected Smart Exam app. The public demo accepts the prepared CSV template.");
      }

      const data = new FormData();
      data.set("file", file);
      if (cycle) {
        data.set("cycle_term", `${cycle.term} ${cycle.year}`);
        data.set("allow_historical", String(historical));
        data.set("aliases", JSON.stringify(Object.fromEntries(activeMappings(reference).map(({ code }) => [code, sharedCode(code, reference)]))));
      }
      if (kind === "mappings") {
        data.set("catalog", JSON.stringify(reference.exams.map(({ code, program, spo, title }) => ({ code, program, spo, title }))));
      }
      const { notes, review, audit, ...parsed } = await api<ImportBatch & { notes: string[]; review?: string[]; audit?: Omit<ImportAudit, "notes"> }>(`/imports/${kind}/preview`, {
        method: "POST",
        headers: {},
        body: data,
      });
      setBatch(parsed.kind === "registrations" ? { ...parsed, historical } : parsed);
      setAudit({ notes, review, ...audit });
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
      setBatch(parseImport(sheet, kind, Number(headerRow) - 1, columns));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "This sheet could not be imported.");
    }
  }

  return <Dialog open onOpenChange={onClose}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>{cycle ? t("Import Registrations") : t("Import Reference Data")}</DialogTitle>
        <DialogDescription>{automatic
          ? t("Choose a file and check the preview before applying it.")
          : kind === "exams" && !isDemo
            ? t("Choose a Study Plan PDF. Review the extracted exams before applying the import.")
            : kind === "rooms" && !isDemo
              ? t("Choose the faculty room workbook and review the detected room list.")
              : kind === "history" && !isDemo
                ? t("Choose the faculty schedule workbook to preview the Gesamt worksheet.")
                : t("Choose a spreadsheet and review its columns before importing.")}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-3">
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
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label={t("Worksheet")}><Select value={sheetIndex} onChange={(e) =>
              selectSource(sheets, Number(e.target.value), "1", kind)}>
              {sheets.map((item, index) => <option key={index} value={index}>{item.name}</option>)}
            </Select></Field>
            <Field label={t("Header row")}><Input type="number" min="1" max={sheet.rows.length} value={headerRow}
              onChange={(e) => selectSource(sheets, sheetIndex, e.target.value, kind)} /></Field>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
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
        {error && <Notice error>{t(error)}</Notice>}
        {batch && <>
          {batch.kind === "registrations" && batch.historical && <Notice>
            {t("Historical test data")} · {batch.sourceTerm ?? t("Source semester unknown")}
          </Notice>}
          {audit && <ImportAuditDetails audit={audit} />}
          {batch.kind === "exams" && !!batch.reviewRows?.length && <details open className="grid gap-2 rounded-md border p-3">
            <summary className="cursor-pointer font-medium">{t("Review Study Plan exams ({count})", { count: batch.reviewRows.length })}</summary>
            <p className="my-2 text-sm text-muted-foreground">{t("Approve only written or digital components that need scheduling. Leave other rows unselected.")}</p>
            <div className="grid max-h-96 gap-2 overflow-y-auto">
              {batch.reviewRows.map((row) => <StudyPlanReview key={row.id} row={row} approved={approvals[row.id]}
                onApprove={(exam) => {
                  const key = referenceKey("exams", exam);
                  if ([...batch.rows, ...approved].some((entry) => referenceKey("exams", entry) === key)) {
                    return "An exam with this number, programme and SPO is already selected.";
                  }
                  setApprovals((current) => ({ ...current, [row.id]: exam }));
                }}
                onRemove={() => setApprovals((current) => Object.fromEntries(Object.entries(current).filter(([id]) => id !== row.id)))} />)}
            </div>
          </details>}
          {batch.kind === "mappings" && !!batch.reviewRows?.length && <details open className="rounded-md border p-3">
            <summary className="cursor-pointer font-medium">{t("Confirm exam mappings ({selected} of {total} selected)", { selected: approvedMappings.length, total: batch.reviewRows.length })}</summary>
            <p className="my-2 text-sm text-muted-foreground">{t("Select the official exam numbers. Mappings with missing Exam List entries become active once both entries are imported.")}</p>
            <div className="grid gap-2">
              {batch.reviewRows.map((row) => <MappingReview key={row.id} row={row} exams={reference.exams}
                approved={mappingApprovals[row.id]}
                onApprove={(mapping) => {
                  const existing = new Map(reference.mappings.map((entry) => [entry.code, entry.sharedCode]));
                  const staged = [...batch.rows, ...approvedMappings];
                  if (staged.some((entry) => entry.code === mapping.code)) {
                    return "This original exam number is already selected in this import.";
                  }
                  if (existing.has(mapping.code) && existing.get(mapping.code) !== mapping.sharedCode) {
                    return "This exam already maps to a different number. Check the existing entry in Exam Mappings.";
                  }
                  for (const entry of staged) existing.set(entry.code, entry.sharedCode);
                  const visited = new Set([mapping.code]);
                  let next: string | undefined = mapping.sharedCode;
                  while (next !== undefined) {
                    if (visited.has(next)) return "This mapping would create a circular exam mapping.";
                    visited.add(next);
                    next = existing.get(next);
                  }
                  setMappingApprovals((current) => ({ ...current, [row.id]: mapping }));
                }}
                onRemove={() => setMappingApprovals((current) =>
                  Object.fromEntries(Object.entries(current).filter(([id]) => id !== row.id)))} />)}
            </div>
          </details>}
          <p className="text-sm font-medium">{t("{count} rows ready to import", { count: rows.length })}{issues.length ? ` · ${t("{count} unmatched codes", { count: issues.length })}` : ""}</p>
          {issues.length > 0 && <Notice>{t("Unmatched codes:")} {issues.slice(0, 10).join(", ")}{issues.length > 10 ? "…" : ""}. {t("They are stored but excluded from proposal generation until matched.")}</Notice>}
          <div className="overflow-hidden rounded-md border">
            <Table>
              <TableHeader><TableRow>{batch.kind === "registrations" && <TableHead>{t("Previous count")}</TableHead>}
                {headers.map((heading) => <TableHead key={heading}>{heading === "sharedCode" ? t("Shared exam number") :
                  heading === "code" ? batch.kind === "mappings" ? t("Original exam number") : t("Exam number") :
                    heading === "students" ? t("Students") : heading}</TableHead>)}</TableRow></TableHeader>
              <TableBody>{rows.slice(0, 8).map((row, index) => <TableRow key={index}>
                {batch.kind === "registrations" && <TableCell>{cycle?.registrations?.[batch.rows[index].code] ?? "—"}</TableCell>}
                {headers.map((heading) => <TableCell key={heading}>{String(row[heading as keyof typeof row] ?? "—")}</TableCell>)}
              </TableRow>)}</TableBody>
            </Table>
          </div>
          {rows.length > 8 && <p className="text-xs text-muted-foreground">{t("Showing the first 8 selected rows.")}</p>}
        </>}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>{t("Cancel")}</Button>
        {batch ? <Button disabled={!rows.length} onClick={() => {
          if (!file) return;
          const selected = batch.kind === "exams" ? { kind: "exams" as const, rows: [...batch.rows, ...approved] }
            : batch.kind === "mappings" ? { kind: "mappings" as const, rows: [...batch.rows, ...approvedMappings] } : batch;
          const manuallyApproved = [
            ...approved.map((exam) =>
              `${exam.program} SPO ${exam.spo}, p. ${exam.page} · ${exam.code} · ${exam.title} · ${exam.format}, ${exam.duration} min`),
            ...Object.entries(mappingApprovals).map(([row, mapping]) =>
              `${row} · ${mapping.code} ${mapping.sourceTitle} → ${mapping.sharedCode} ${mapping.targetTitle}`),
          ];
          const report = audit && manuallyApproved.length ? { ...audit, manuallyApproved } : audit;
          importData(selected, file.name, cycle?.id, report);
          onClose();
        }}>{t("Apply import")}</Button> : !automatic && sheet ? <Button onClick={preview}>{t("Preview import")}</Button>
          : <Button disabled={!file || busy} onClick={() => void readFile()}>
            {busy ? t("Reading file…") : automatic || (kind === "history" && !isDemo) ? t("Preview import") : t("Read file")}
          </Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
