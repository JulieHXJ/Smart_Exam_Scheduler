import { useI18n } from "@/features/language/language";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Field, Notice, Select } from "./fields";
import { parseTags, type EditableReference } from "./model";
import { failureText } from "./feedback";
import { useWorkspace } from "./store";

export function EditReferenceDialog({ entry, onClose }: { entry: EditableReference; onClose: () => void }) {
  const { t } = useI18n();
  return <Dialog open onOpenChange={onClose}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>{t("Edit reference data")}</DialogTitle>
        <DialogDescription>{t("Changes are saved on the server. Generate a new proposal to use the updated values.")}</DialogDescription>
      </DialogHeader>
      <EditReferenceForm entry={entry} onCancel={onClose} onSaved={onClose} />
    </DialogContent>
  </Dialog>;
}

/** The fields for one reference row; `panel` lays it out to fill a side sheet with a fixed footer. */
export function EditReferenceForm({ entry, onCancel, onSaved, panel = false }: {
  entry: EditableReference; onCancel: () => void; onSaved: (saved: EditableReference) => void; panel?: boolean;
}) {
  const { t } = useI18n();
  const [row, setRow] = useState(entry.row);
  const [labels, setLabels] = useState("tags" in entry.row ? (entry.row.tags ?? []).join(", ") : "");
  const [error, setError] = useState("");
  const busy = useWorkspace(s => s.busy || s.needsReload);
  const save = useWorkspace((state) => state.editReference);

  function input(
    name: string, value: string | number | undefined,
    update: (raw: string) => void, options: React.ComponentProps<typeof Input> = {},
  ) {
    return <Field label={name}><Input value={value ?? ""} onChange={(event) => update(event.target.value)} {...options} /></Field>;
  }

  return <form className={cn(panel ? "flex min-h-0 flex-1 flex-col" : "grid gap-4")} onSubmit={async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof value === "string" ? value.trim() : value]));
    if (entry.kind !== "history" && entry.kind !== "exams" && !values.code) return setError("Enter an identifier.");
    if (["exams", "rooms"].includes(entry.kind) && (!values.title && !values.name)) return setError("Enter a name.");
    if (entry.kind === "exams" && (!values.program || !values.spo)) return setError("Enter the programme and SPO.");
    if (entry.kind === "mappings" && !values.sharedCode) return setError("Enter the shared exam number.");
    if (entry.kind === "history" && (!values.term || !values.date || !values.start || (!values.title && !values.code))) {
      return setError("Enter a semester, date, start time and exam title or number.");
    }
    if (entry.kind !== "history") values.code = String(values.code).toUpperCase();
    if (entry.kind === "exams") {
      values.program = String(values.program).toUpperCase();
      const tags = parseTags(labels);
      if (tags.length) values.tags = tags; else delete values.tags;
    }
    if (entry.kind === "mappings") {
      values.sharedCode = String(values.sharedCode).toUpperCase();
      if (values.code !== entry.row.code) delete values.sourceTitle;
      if (values.sharedCode !== entry.row.sharedCode) delete values.targetTitle;
    }
    const updated = { kind: entry.kind, row: values } as EditableReference;
    try { await save(entry, updated); onSaved(updated); } catch (error) { setError(failureText(error)); }
  }}>
    <div className={cn("grid gap-4", panel && "min-h-0 flex-1 content-start overflow-y-auto p-6")}>
      {"program" in row ? <>
        <div className="grid grid-cols-2 items-end gap-3">
          {input(t("Exam number"), row.code, (code) => setRow({ ...row, code }))}
          {input(t("Programme code"), row.program, (program) => setRow({ ...row, program }), { required: true })}
        </div>
        {input(t("Exam title"), row.title, (title) => setRow({ ...row, title }), { required: true })}
        {input(t("Labels"), labels, setLabels, { placeholder: t("Systems Engineering, Wirtschaftsinformatik") })}
        <div className="grid grid-cols-2 items-end gap-3">
          {input(t("SPO version"), row.spo, (spo) => setRow({ ...row, spo }), { required: true })}
          {input(t("Recommended semester"), row.semester, (semester) => setRow({ ...row, semester }))}
          {input(t("Requirement"), row.requirement, (requirement) => setRow({ ...row, requirement }))}
          {input(t("Duration (minutes)"), row.duration, (value) => setRow({ ...row, duration: Number(value) }), { type: "number", min: 0, required: true })}
        </div>
        <Field label={t("Examination type")}><Select value={row.format} onChange={(event) => setRow({ ...row, format: event.target.value as typeof row.format })}>
          <option value="written">{t("Written")}</option><option value="digital">{t("Digital")}</option><option value="other">{t("Other")}</option>
        </Select></Field>
        {input(t("First examiner"), row.examiner, (examiner) => setRow({ ...row, examiner }))}
        {input(t("Second examiner"), row.secondExaminer, (secondExaminer) => setRow({ ...row, secondExaminer }))}
      </> : "capacity" in row ? <>
        {input(t("Room code"), row.code, (code) => setRow({ ...row, code }), { required: true })}
        {input(t("Room name"), row.name, (name) => setRow({ ...row, name }), { required: true })}
        {input(t("Default capacity"), row.capacity, (value) => setRow({ ...row, capacity: Number(value) }), { type: "number", min: 1, required: true })}
        {input(t("Equipment or room type"), row.equipment, (equipment) => setRow({ ...row, equipment }))}
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={row.digital}
          onChange={(event) => setRow({ ...row, digital: event.target.checked })} />{t("Digital room")}</label>
      </> : "sharedCode" in row ? <>
        {input(t("Original exam number"), row.code, (code) => setRow({ ...row, code }), { required: true })}
        {input(t("Shared exam number"), row.sharedCode, (sharedCode) => setRow({ ...row, sharedCode }), { required: true })}
        <div className="grid grid-cols-2 items-end gap-3">
          {input(t("Original programme"), row.sourceProgram, (value) => setRow({ ...row, sourceProgram: value.toUpperCase() }))}
          {input(t("Original SPO"), row.sourceSpo, (sourceSpo) => setRow({ ...row, sourceSpo }))}
          {input(t("Shared programme"), row.targetProgram, (value) => setRow({ ...row, targetProgram: value.toUpperCase() }))}
          {input(t("Shared SPO"), row.targetSpo, (targetSpo) => setRow({ ...row, targetSpo }))}
        </div>
      </> : <>
        {input(t("Semester"), row.term, (term) => setRow({ ...row, term }), { required: true })}
        {input(t("Exam title"), row.title, (title) => setRow({ ...row, title }))}
        {input(t("Exam number"), row.code, (code) => setRow({ ...row, code: code.toUpperCase() }))}
        {input(t("Study group"), row.group, (group) => setRow({ ...row, group }))}
        <div className="grid grid-cols-2 items-end gap-3">
          {input(t("Date"), row.date, (date) => setRow({ ...row, date }), { type: "date", required: true })}
          {input(t("Start time"), row.start, (start) => setRow({ ...row, start }), { type: "time", required: true })}
        </div>
        {input(t("Room or exam format"), row.room, (room) => setRow({ ...row, room }))}
      </>}
      {error && <Notice error>{t(error)}</Notice>}
    </div>
    <div className={cn("flex justify-end gap-2", panel && "border-t px-6 py-4")}>
      <Button variant="outline" type="button" onClick={onCancel}>{t("Cancel")}</Button>
      <Button type="submit" disabled={busy}>{t("Save changes")}</Button>
    </div>
  </form>;
}
