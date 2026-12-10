import { useI18n } from "@/features/language/language";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, Notice } from "./fields";
import type { ExamDefinition, Mapping, MappingReviewEndpoint, MappingReviewRow } from "./model";

function ExamNumber({ side, endpoint, exams, value, disabled, onChange }: {
  side: string;
  endpoint: MappingReviewEndpoint;
  exams: ExamDefinition[];
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const listId = useId();
  const options = exams.filter((exam) => /^\d+$/.test(exam.code)
    && exam.program.trim().toUpperCase() === endpoint.program
    && exam.spo.trim() === endpoint.spo);
  const orderedOptions = [...options].sort((a, b) =>
    Number(endpoint.candidates.includes(b.code)) - Number(endpoint.candidates.includes(a.code))
    || a.title.localeCompare(b.title));
  return <div className="min-w-0 space-y-1">
    <p className="text-sm font-medium">{endpoint.title}</p>
    <p className="text-xs text-muted-foreground">{endpoint.program || t("Unknown programme")} · SPO {endpoint.spo}</p>
    <Field label={t(side === "Original" ? "Original exam number" : "Shared exam number")}>
      <Input value={value} inputMode="numeric" list={listId} disabled={disabled || !endpoint.program}
        placeholder={t("Choose or enter official number")} onChange={(event) => onChange(event.target.value)} />
    </Field>
    <datalist id={listId}>
      {orderedOptions.map((exam) => <option key={exam.code} value={exam.code}>{exam.title}</option>)}
    </datalist>
    {!endpoint.code && endpoint.workbookCode && <p className="text-xs text-muted-foreground">{t("Workbook value:")} {endpoint.workbookCode}</p>}
    {!!endpoint.candidates.length && !endpoint.code && <p className="text-xs text-muted-foreground">{t("Matching numbers in the exam list:")} {endpoint.candidates.join(", ")}
    </p>}
  </div>;
}

export function MappingReview({ row, exams, approved, onApprove, onRemove }: {
  row: MappingReviewRow;
  exams: ExamDefinition[];
  approved?: Mapping;
  onApprove: (mapping: Mapping) => string | undefined;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const { source, target } = row;
  const [sourceNumber, setSourceNumber] = useState(source.code);
  const [targetNumber, setTargetNumber] = useState(target.code);
  const [error, setError] = useState("");
  const code = sourceNumber.trim();
  const sharedCode = targetNumber.trim();
  const hasScope = Boolean(source.program && target.program);
  const hasExam = (number: string, endpoint: MappingReviewEndpoint) => exams.some((exam) =>
    exam.code === number && exam.program === endpoint.program && exam.spo === endpoint.spo);

  function approve() {
    setError(onApprove({
      code, sharedCode, sourceProgram: source.program, sourceSpo: source.spo, sourceTitle: source.title,
      targetProgram: target.program, targetSpo: target.spo, targetTitle: target.title,
    }) ?? "");
  }

  return <div className="grid gap-2 rounded-md border p-3">
    <p className="text-xs text-muted-foreground">{row.id}</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <ExamNumber side="Original" endpoint={source} exams={exams} value={sourceNumber}
        disabled={Boolean(approved)} onChange={(value) => { setSourceNumber(value); setError(""); }} />
      <ExamNumber side="Shared" endpoint={target} exams={exams} value={targetNumber}
        disabled={Boolean(approved)} onChange={(value) => { setTargetNumber(value); setError(""); }} />
    </div>
    {!hasScope && <Notice>{t("The workbook needs to identify both programmes before this pair can be selected.")}</Notice>}
    {code && code === sharedCode && <Notice>{t("Both entries already use the same exam number.")}</Notice>}
    {/^\d+$/.test(code) && /^\d+$/.test(sharedCode) && code !== sharedCode
      && (!hasExam(code, source) || !hasExam(sharedCode, target))
      && <Notice>{t("One or both exam numbers are missing from the matching programme and SPO in the exam list.")}</Notice>}
    {error && <Notice error>{t(error)}</Notice>}
    <div className="flex items-center gap-2">
      {approved ? <>
        <span className="text-sm">{t("Selected for import")}</span>
        <Button size="sm" variant="outline" onClick={onRemove}>{t("Remove selection")}</Button>
      </> : <Button size="sm" variant="outline" onClick={approve}
        disabled={!hasScope || !/^\d+$/.test(code) || !/^\d+$/.test(sharedCode) || code === sharedCode}>{t("Select mapping")}</Button>}
    </div>
  </div>;
}
