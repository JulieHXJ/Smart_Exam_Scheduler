import { useI18n } from "@/features/language/language";
import { useState, type ReactNode } from "react";
import { NavLink, useSearchParams } from "react-router-dom";
import { ArrowDown, ArrowDownUp, ArrowUp, Pencil, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isDemo } from "@/lib/demo";
import { cn } from "@/lib/utils";
import { useAuth } from "@/features/auth/store";
import { EditReferenceDialog } from "@/features/workspace/EditReferenceDialog";
import { ExamList } from "@/features/workspace/ExamList";
import { ImportHistory } from "@/features/workspace/ImportHistory";
import { ImportDialog } from "@/features/workspace/ImportDialog";
import { Notice } from "@/features/workspace/fields";
import type { EditableReference, ImportKind } from "@/features/workspace/model";
import { mappingEndpoints } from "@/features/workspace/scheduling";
import { referenceKey, useWorkspace } from "@/features/workspace/store";

const VIEWS = [{ id: "exams", label: "Exam list" }, { id: "mappings", label: "Exam mappings" }, { id: "rooms", label: "Rooms" }, { id: "history", label: "History" }] as const;

type View = (typeof VIEWS)[number]["id"];
type Sort = { column: number; direction: "ascending" | "descending" };
const sortableColumns: Record<View, number[]> = { exams: [], mappings: [1, 3], rooms: [0, 2], history: [] };
const numericColumns: Record<View, number[]> = { exams: [], mappings: [], rooms: [1], history: [] };
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

function compareText(left: string, right: string, direction: Sort["direction"]) {
  if (!left || !right) return Number(!left) - Number(!right);
  return collator.compare(left, right) * (direction === "ascending" ? 1 : -1);
}

export function ReferenceDataPage() {
  const { t } = useI18n();
  const reference = useWorkspace((state) => state.reference);
  const imports = useWorkspace((state) => state.imports);
  const [params] = useSearchParams();
  const [sorts, setSorts] = useState<Partial<Record<View, Sort>>>({});
  const [opened, setOpened] = useState(false);
  const [editing, setEditing] = useState<EditableReference>();
  const role = useAuth((state) => state.user?.role);
  const canEdit = isDemo || role === "admin";
  const view = VIEWS.find((item) => item.id === params.get("view"))?.id ?? "exams";
  const sort: Sort | undefined = sorts[view] ?? (view === "history" ? undefined
    : { column: view === "rooms" ? 0 : 1, direction: "ascending" });
  let headers: string[];
  let records: {
    id: string; cells: ReactNode[]; edit: EditableReference; name: string;
    sortValues?: Record<number, string>;
  }[];
  if (view === "rooms") {
    headers = ["Room", "Default capacity", "Equipment", "Digital"];
    records = reference.rooms.map((room) => ({
      id: room.code, edit: { kind: "rooms", row: room }, name: room.name,
      sortValues: { 0: room.code.trim() || room.name.trim(), 2: room.equipment.trim() },
      cells: [room.code.toLowerCase() === room.name.toLowerCase() ? room.name : `${room.name} (${room.code})`,
        room.capacity, room.equipment || "—", room.digital ? t("Yes") : "—"],
    }));
  } else if (view === "history") {
    headers = ["Semester", "Exam", "Exam code", "Study group", "Date", "Start", "Room / format"];
    records = reference.history.map((item) => ({
      id: referenceKey("history", item), edit: { kind: "history", row: item }, name: item.title || item.code, cells: [
        [item.term, item.sourceStatus].filter(Boolean).join(" · "),
        item.title || "—", item.code || "—", item.group || "—", item.date, item.start, item.room || "—",
      ],
    }));
  } else if (view === "mappings") {
    headers = ["Original exam", "Original programme / SPO", "Shared exam", "Shared programme / SPO", "Exam list match"];
    records = reference.mappings.map((mapping) => {
      const { source, target } = mappingEndpoints(mapping, reference);
      const sourceTitle = source?.title || mapping.sourceTitle;
      const targetTitle = target?.title || mapping.targetTitle;
      const sourceProgram = (mapping.sourceProgram || source?.program || "").trim();
      const targetProgram = (mapping.targetProgram || target?.program || "").trim();
      return {
        id: mapping.code,
        edit: { kind: "mappings", row: mapping },
        name: mapping.code,
        sortValues: { 1: sourceProgram, 3: targetProgram },
        cells: [
          sourceTitle ? `${mapping.code} · ${sourceTitle}` : mapping.code,
          [sourceProgram, mapping.sourceSpo ?? source?.spo].filter(Boolean).join(" / ") || "—",
          targetTitle ? `${mapping.sharedCode} · ${targetTitle}` : mapping.sharedCode,
          [targetProgram, mapping.targetSpo ?? target?.spo].filter(Boolean).join(" / ") || "—",
          t(source && target ? "Both found" : !source && !target ? "Both missing from the exam list" : !source ? "Original missing from the exam list" : "Shared missing from the exam list"),
        ],
      };
    });
  } else {
    headers = [];
    records = [];
  }

  if (sort) {
    records.sort((left, right) => compareText(
      left.sortValues?.[sort.column] ?? "",
      right.sortValues?.[sort.column] ?? "",
      sort.direction,
    ) || collator.compare(left.name, right.name) || collator.compare(left.id, right.id));
  }
  const category: Record<View, ImportKind[]> = { exams: ["exams"], mappings: ["mappings"], rooms: ["rooms"], history: ["history"] };
  const history = imports.filter((record) => category[view].includes(record.kind));
  return <div className="grid gap-5">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="text-3xl font-medium tracking-tight">{t("Reference data")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("Exam definitions, rooms and historical schedules used across planning cycles.")}</p></div>
      <Button onClick={() => setOpened(true)}><Upload /> {t("Import data")}</Button>
    </header>
    <nav aria-label={t("Reference data sections")} className="flex gap-1 border-b">
      {VIEWS.map((item) => <NavLink key={item.id} to={`?view=${item.id}`}
        aria-current={view === item.id ? "page" : false}
        className={`border-b-2 px-3 py-2 text-sm font-medium ${view === item.id ? "border-brand text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
        {t(item.label)}
      </NavLink>)}
    </nav>
    {view === "exams" ? <ExamList canEdit={canEdit} /> : records.length ? <div className="overflow-hidden rounded-lg border bg-card">
      <Table>
        <TableHeader><TableRow>{headers.map((header, column) => {
          if (!sortableColumns[view].includes(column)) {
            return <TableHead key={header} scope="col" className={cn(numericColumns[view].includes(column) && "text-right")}>{t(header)}</TableHead>;
          }
          const direction = sort?.column === column ? sort.direction : undefined;
          const next = direction === "ascending" ? "descending" : "ascending";
          const Icon = direction === "ascending" ? ArrowUp : direction === "descending" ? ArrowDown : ArrowDownUp;
          const label = t(view === "rooms" && column === 0 ? "building and room code" : header);
          const sortLabel = t("Sort by {label}, {direction}", { label, direction: t(next) });
          return <TableHead key={header} scope="col" aria-sort={direction}>
            <Button type="button" variant="ghost" size="sm" className="-ml-2 h-8 gap-1 px-2 text-sm font-medium"
              aria-label={sortLabel} title={sortLabel}
              onClick={() => setSorts((current) => ({ ...current, [view]: { column, direction: next } }))}>
              {t(header)}<Icon aria-hidden="true" className="text-muted-foreground" />
            </Button>
          </TableHead>;
        })}{canEdit && <TableHead scope="col">{t("Actions")}</TableHead>}</TableRow></TableHeader>
        <TableBody>{records.map((record) => <TableRow key={record.id}>{record.cells.map((cell, index) =>
          <TableCell key={index} className={cn(index === 0 && "font-medium", numericColumns[view].includes(index) && "text-right tabular-nums")}>{cell}</TableCell>,
        )}{canEdit && <TableCell><Button size="sm" variant="outline" aria-label={t("Edit {name}", { name: record.name })}
          onClick={() => setEditing(record.edit)}><Pencil /> {t("Edit")}</Button></TableCell>}</TableRow>)}</TableBody>
      </Table>
    </div> : <Notice>{t("No records yet. Use “Import data” to add a file.")}</Notice>}
    {history.length > 0 && <ImportHistory kind={view} records={history} canEdit={canEdit} />}
    {editing && <EditReferenceDialog entry={editing} onClose={() => setEditing(undefined)} />}
    {opened && <ImportDialog initialKind={view} onClose={() => setOpened(false)} />}
  </div>;
}
