import { useI18n } from "@/features/language/language";
import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronRight, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { EditReferenceForm } from "./EditReferenceDialog";
import { Labels, Notice, Select } from "./fields";
import type { ExamDefinition } from "./model";
import { sharedCode } from "./scheduling";
import { referenceKey, useWorkspace } from "./store";

const SORTS = {
  program: { label: "Program", value: (exam: ExamDefinition) => exam.program },
  title: { label: "Exam title", value: (exam: ExamDefinition) => exam.title },
  semester: { label: "Recommended semester", value: (exam: ExamDefinition) => exam.semester },
  requirement: { label: "Requirement", value: (exam: ExamDefinition) => requirementKey(exam.requirement) },
  format: { label: "Examination type", value: (exam: ExamDefinition) => exam.format },
} as const;
type SortKey = keyof typeof SORTS;
const FORMATS = { written: "Written", digital: "Digital", other: "Other" } as const;
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

function requirementKey(requirement: string) {
  if (/\b(elective|wahlpflicht\w*|wahlfach|fwp|awpf|wpm)\b/i.test(requirement)) return "Elective";
  if (/\b(mandatory|compulsory|pflicht\w*)\b/i.test(requirement)) return "Mandatory";
  return requirement.trim();
}

/** SPO values arrive as "2019" from study plans and as "SPO 2024" from spreadsheets. */
function spoLabel(exam: ExamDefinition) {
  return `${exam.program} ${/^spo\b/i.test(exam.spo) ? exam.spo : `SPO ${exam.spo}`}`;
}

function examiners(exam: ExamDefinition) {
  return [exam.examiner, exam.secondExaminer].filter(Boolean).join(" / ");
}

function ExamSheet({ exam, mapped, canEdit, onSaved, onClose }: {
  exam: ExamDefinition; mapped: string[]; canEdit: boolean;
  onSaved: (exam: ExamDefinition) => void; onClose: () => void;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const details: [string, ReactNode][] = [
    ["Exam number", exam.code],
    ["Program", exam.program],
    ["SPO version", exam.spo],
    ["Recommended semester", exam.semester || "—"],
    ["Requirement", exam.requirement ? t(requirementKey(exam.requirement)) : "—"],
    ["Examination type", t(FORMATS[exam.format])],
    ["Duration", exam.duration ? `${exam.duration} min` : "—"],
    ["First examiner", exam.examiner || t("Unassigned")],
    ["Second examiner", exam.secondExaminer || "—"],
    ["Mapped exams", mapped.join(", ") || "—"],
    ...(exam.page ? [["Source page", exam.page] as [string, ReactNode]] : []),
  ];
  return <Sheet open onOpenChange={onClose}>
    <SheetContent className="flex flex-col gap-0 sm:max-w-lg">
      <SheetHeader className="gap-2 border-b p-6">
        <SheetTitle className="pr-8">{editing ? t("Edit exam") : exam.title}</SheetTitle>
        <SheetDescription className="tabular-nums">
          {editing ? exam.title : `${exam.code} · ${spoLabel(exam)}`}
        </SheetDescription>
        {!editing && <Labels labels={exam.tags} />}
      </SheetHeader>
      {editing ? <EditReferenceForm key={referenceKey("exams", exam)} panel entry={{ kind: "exams", row: exam }}
        onCancel={() => setEditing(false)}
        onSaved={(saved) => { setEditing(false); onSaved(saved.row as ExamDefinition); }} />
        : <>
          <dl className="grid min-h-0 flex-1 content-start gap-x-6 gap-y-4 overflow-y-auto p-6 sm:grid-cols-[10rem_1fr]">
            {details.map(([label, value]) => <div key={label} className="grid gap-1 sm:col-span-2 sm:grid-cols-subgrid">
              <dt className="text-sm text-muted-foreground">{t(label)}</dt>
              <dd className="text-sm tabular-nums">{value}</dd>
            </div>)}
          </dl>
          {canEdit && <div className="flex justify-end border-t px-6 py-4">
            <Button onClick={() => setEditing(true)}><Pencil /> {t("Edit exam")}</Button>
          </div>}
        </>}
    </SheetContent>
  </Sheet>;
}

export function ExamList({ canEdit }: { canEdit: boolean }) {
  const { t } = useI18n();
  const reference = useWorkspace((state) => state.reference);
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("program");
  const [ascending, setAscending] = useState(true);
  const [opened, setOpened] = useState<string>();

  const mappedGroups = new Map<string, string[]>();
  for (const exam of reference.exams) {
    const code = sharedCode(exam.code, reference);
    const members = mappedGroups.get(code) ?? [];
    const label = `${exam.program} (${exam.code})`;
    if (!members.includes(label)) members.push(label);
    mappedGroups.set(code, members);
  }
  const mappedWith = (exam: ExamDefinition) => (mappedGroups.get(sharedCode(exam.code, reference)) ?? [])
    .filter((member) => member !== `${exam.program} (${exam.code})`);

  const search = query.trim().toLowerCase();
  const value = SORTS[sortKey].value;
  const exams = reference.exams
    .filter((exam) => [exam.title, exam.code, exam.program, exam.spo, exam.examiner, ...(exam.tags ?? [])]
      .some((text) => text.toLowerCase().includes(search)))
    .sort((left, right) => {
      const [a, b] = [value(left).trim(), value(right).trim()];
      if (!a || !b) return Number(!a) - Number(!b) || collator.compare(left.title, right.title);
      return collator.compare(a, b) * (ascending ? 1 : -1) || collator.compare(left.title, right.title)
        || collator.compare(left.code, right.code);
    });
  const openedExam = reference.exams.find((exam) => referenceKey("exams", exam) === opened);
  const Direction = ascending ? ArrowUp : ArrowDown;
  const directionLabel = t(ascending ? "ascending" : "descending");

  return <section className="grid gap-3" aria-label={t("Exam list")}>
    <div className="flex flex-wrap items-center gap-2">
      <Input className="max-w-sm" value={query} onChange={(event) => setQuery(event.target.value)}
        placeholder={t("Search exams, programs, labels or examiners")} aria-label={t("Search exam definitions")} />
      <div className="ml-auto flex items-center gap-2">
        <span className="text-sm whitespace-nowrap text-muted-foreground tabular-nums">{t("{count} exams", { count: exams.length })}</span>
        <Select className="w-48" value={sortKey} aria-label={t("Sort by")}
          onChange={(event) => setSortKey(event.target.value as SortKey)}>
          {Object.entries(SORTS).map(([key, sort]) => <option key={key} value={key}>{t("Sort by {label}", { label: t(sort.label) })}</option>)}
        </Select>
        <Button variant="outline" size="icon" aria-label={directionLabel} title={directionLabel}
          onClick={() => setAscending((current) => !current)}><Direction /></Button>
      </div>
    </div>
    {exams.length ? <ul className="divide-y overflow-hidden rounded-lg border bg-card">
      {exams.map((exam) => {
        const key = referenceKey("exams", exam);
        return <li key={key}>
          <button type="button" onClick={() => setOpened(key)}
            className="flex w-full items-center gap-4 px-4 py-3 text-left transition-colors outline-none hover:bg-hover focus-visible:bg-hover active:bg-pressed">
            <span className="grid min-w-0 flex-1 gap-1.5">
              <span className="text-sm font-medium">{exam.title}</span>
              <Labels labels={exam.tags} />
              <span className="text-xs text-muted-foreground tabular-nums">{[
                spoLabel(exam),
                exam.semester && t("Semester {value}", { value: exam.semester }),
                exam.requirement && t(requirementKey(exam.requirement)),
                [t(FORMATS[exam.format]), exam.duration && `${exam.duration} min`].filter(Boolean).join(", "),
              ].filter(Boolean).join(" · ")}</span>
            </span>
            <span className="hidden shrink-0 gap-0.5 text-right sm:grid">
              <span className="text-xs text-muted-foreground tabular-nums">{exam.code}</span>
              <span className="max-w-48 truncate text-xs text-muted-foreground">{examiners(exam) || t("Unassigned")}</span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </button>
        </li>;
      })}
    </ul> : <Notice>{query ? t("No exams match your search.") : t("No records yet. Use “Import data” to add a file.")}</Notice>}
    {openedExam && <ExamSheet exam={openedExam} mapped={mappedWith(openedExam)} canEdit={canEdit}
      onSaved={(saved) => setOpened(referenceKey("exams", saved))} onClose={() => setOpened(undefined)} />}
  </section>;
}
