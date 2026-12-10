import { useI18n } from "@/features/language/language";
import { useState } from "react";
import { Labels, Notice } from "./fields";
import type { ExamDefinition } from "./model";
import { sortRows, useListControls, type SortOption } from "./list-controls";
import { DetailsSheet, ListToolbar, RecordRow } from "./ReferenceRows";
import { sharedCode } from "./scheduling";
import { referenceKey, useWorkspace } from "./store";

const SORTS = {
  program: { label: "Program", value: (exam) => exam.program },
  title: { label: "Exam title", value: (exam) => exam.title },
  semester: { label: "Recommended semester", value: (exam) => exam.semester },
  requirement: { label: "Requirement", value: (exam) => requirementKey(exam.requirement) },
  format: { label: "Examination type", value: (exam) => exam.format },
} satisfies Record<string, SortOption<ExamDefinition>>;
const FORMATS = { written: "Written", digital: "Digital", other: "Other" } as const;

function requirementKey(requirement: string) {
  if (/\b(elective|wahlpflicht\w*|wahlfach|fwp|awpf|wpm)\b/i.test(requirement)) return "Elective";
  if (/\b(mandatory|compulsory|pflicht\w*)\b/i.test(requirement)) return "Mandatory";
  return requirement.trim();
}

/** SPO values arrive as "2019" from study plans and as "SPO 2024" from spreadsheets. */
function spoLabel(exam: ExamDefinition) {
  return `${exam.program} ${/^spo\b/i.test(exam.spo) ? exam.spo : `SPO ${exam.spo}`}`;
}

export function ExamList({ canEdit }: { canEdit: boolean }) {
  const { t } = useI18n();
  const reference = useWorkspace((state) => state.reference);
  const controls = useListControls<keyof typeof SORTS>("program");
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

  const exams = sortRows(
    reference.exams.filter((exam) => controls.matches([exam.title, exam.code, exam.program, exam.spo, exam.examiner, ...(exam.tags ?? [])])),
    SORTS[controls.sortKey], controls.ascending, (exam) => `${exam.title} ${exam.code}`,
  );
  const exam = reference.exams.find((item) => referenceKey("exams", item) === opened);

  return <section className="grid gap-3" aria-label={t("Exam list")}>
    <ListToolbar controls={controls} sorts={SORTS} count={t("{count} exams", { count: exams.length })}
      placeholder={t("Search exams, programs, labels or examiners")} searchLabel={t("Search exam definitions")} />
    {exams.length ? <ul className="divide-y overflow-hidden rounded-lg border bg-card">
      {exams.map((exam) => <RecordRow key={referenceKey("exams", exam)} onOpen={() => setOpened(referenceKey("exams", exam))}
        aside={<>
          <span>{exam.code}</span>
          <span className="max-w-48 truncate">{[exam.examiner, exam.secondExaminer].filter(Boolean).join(" / ") || t("Unassigned")}</span>
        </>}>
        <span className="text-sm font-medium">{exam.title}</span>
        <Labels labels={exam.tags} />
        <span className="text-xs text-muted-foreground tabular-nums">{[
          spoLabel(exam),
          exam.semester && t("Semester {value}", { value: exam.semester }),
          exam.requirement && t(requirementKey(exam.requirement)),
          [t(FORMATS[exam.format]), exam.duration && `${exam.duration} min`].filter(Boolean).join(", "),
        ].filter(Boolean).join(" · ")}</span>
      </RecordRow>)}
    </ul> : <Notice>{controls.query ? t("No exams match your search.") : t("No records yet. Use “Import data” to add a file.")}</Notice>}
    {exam && <DetailsSheet key={opened} title={exam.title} description={`${exam.code} · ${spoLabel(exam)}`}
      extra={<Labels labels={exam.tags} />} editLabel={t("Edit exam")} canEdit={canEdit}
      entry={{ kind: "exams", row: exam }}
      details={[
        ["Exam number", exam.code],
        ["Program", exam.program],
        ["SPO version", exam.spo],
        ["Recommended semester", exam.semester || "—"],
        ["Requirement", exam.requirement ? t(requirementKey(exam.requirement)) : "—"],
        ["Examination type", t(FORMATS[exam.format])],
        ["Duration", exam.duration ? `${exam.duration} min` : "—"],
        ["First examiner", exam.examiner || t("Unassigned")],
        ["Second examiner", exam.secondExaminer || "—"],
        ["Mapped exams", mappedWith(exam).join(", ") || "—"],
        ...(exam.page ? [["Source page", exam.page] as [string, number]] : []),
      ]}
      onSaved={(saved) => setOpened(referenceKey("exams", saved.row))} onClose={() => setOpened(undefined)} />}
  </section>;
}
