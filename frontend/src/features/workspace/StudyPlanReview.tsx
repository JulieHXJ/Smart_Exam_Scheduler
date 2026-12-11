import { useI18n } from "@/features/language/language";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, Notice, Select } from "./fields";
import type { ExamDefinition, StudyPlanReviewRow } from "./model";

/** Rejoin lines that the PDF wrapped; keep bullets, numbered items and lines after a colon apart. */
function reflow(text: string) {
  return text.split("\n").map((line) => line.trim()).filter(Boolean).reduce((lines: string[], line) => {
    const last = lines.at(-1);
    if (last === undefined || /^(•|-|–|\d+[.)])\s/.test(line) || /:$/.test(last)) return [...lines, line];
    lines[lines.length - 1] = /\w-$/.test(last) && /^[a-zäöüß]/.test(line) ? last.slice(0, -1) + line : `${last} ${line}`;
    return lines;
  }, []).join("\n");
}

function sentence(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function StudyPlanReview({ row, onApprove, onRemove, approved }: {
  row: StudyPlanReviewRow;
  approved?: ExamDefinition;
  onApprove: (exam: ExamDefinition) => string | undefined;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [code, setCode] = useState(row.code);
  const [format, setFormat] = useState<"written" | "digital" | "">(row.suggestedFormat ?? "");
  const [duration, setDuration] = useState(row.suggestedDuration?.toString() ?? "");
  const [error, setError] = useState("");
  const minutes = Number(duration);

  return <div className="grid gap-2 rounded-md border p-4 text-sm">
    <div className="grid gap-0.5">
      <p className="font-medium">{row.title}</p>
      <p className="text-xs text-muted-foreground tabular-nums">{row.program} · SPO {row.spo} · p. {row.page}{row.sourceCode ? ` · ${row.sourceCode}` : ""}</p>
    </div>
    <p className="text-muted-foreground">{sentence(t(row.reason))}</p>
    {!approved && <>
      <p className="whitespace-pre-line">{reflow(row.description)}</p>
      {row.note && <p className="whitespace-pre-line text-muted-foreground">{reflow(row.note)}</p>}
      <p className="text-muted-foreground">{[t(row.requirement), row.semester && t("Semester {number}", { number: row.semester }), row.examiner, row.secondExaminer].filter(Boolean).join(" · ")}</p>
    </>}
    {approved ? <div className="flex flex-wrap items-center justify-between gap-2">
      <span>{t("Approved")} · {approved.code} · {t(approved.format === "written" ? "Written" : "Digital")} · {approved.duration} min</span>
      <Button type="button" size="sm" variant="outline" onClick={onRemove}>{t("Remove approval")}</Button>
    </div> : editing ? <>
      {!row.code && <Field label={t("Official exam number")}><Input value={code} inputMode="numeric"
        placeholder={t("Enter the confirmed exam number")} onChange={(e) => setCode(e.target.value)} /></Field>}
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label={t("Examination type")}><Select value={format} onChange={(e) => setFormat(e.target.value as typeof format)}>
          <option value="">{t("Choose exam type")}</option>
          <option value="written">{t("Written")}</option>
          <option value="digital">{t("Digital")}</option>
        </Select></Field>
        <Field label={t("Duration (minutes)")}><Input type="number" min={1} max={1440} step={1} value={duration}
          onChange={(e) => setDuration(e.target.value)} /></Field>
      </div>
      {error && <Notice error>{t(error)}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={!format || !/^[0-9]+$/.test(code.trim()) || !Number.isInteger(minutes) || minutes < 1 || minutes > 1440}
          onClick={() => {
            if (!format) return;
            const issue = onApprove({
              code: code.trim(), title: row.title, program: row.program, spo: row.spo, semester: row.semester,
              requirement: row.requirement, format, duration: minutes, examiner: row.examiner,
              secondExaminer: row.secondExaminer, page: row.page, tags: row.tags,
            });
            setError(issue ?? "");
            if (!issue) setEditing(false);
          }}>{t("Approve for import")}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => { setEditing(false); setError(""); }}>{t("Leave unselected")}</Button>
      </div>
    </> : <Button type="button" size="sm" variant="outline" className="justify-self-start" onClick={() => setEditing(true)}>{t("Review exam")}</Button>}
  </div>;
}
