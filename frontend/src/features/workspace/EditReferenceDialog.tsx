import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field, Notice, Select } from "./fields";
import type { EditableReference } from "./model";
import { useWorkspace } from "./store";

export function EditReferenceDialog({ entry, onClose }: { entry: EditableReference; onClose: () => void }) {
  const [row, setRow] = useState(entry.row);
  const [error, setError] = useState("");
  const save = useWorkspace((state) => state.editReference);

  function input(
    name: string, value: string | number | undefined,
    update: (raw: string) => void, options: React.ComponentProps<typeof Input> = {},
  ) {
    return <Field label={name}><Input value={value ?? ""} onChange={(event) => update(event.target.value)} {...options} /></Field>;
  }

  return <Dialog open onOpenChange={onClose}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>Edit reference data</DialogTitle>
        <DialogDescription>Changes apply to reference data in this browser. Generate a new proposal to use the updated values.</DialogDescription>
      </DialogHeader>
      <form className="grid gap-4" onSubmit={(event) => {
        event.preventDefault();
        const values = Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof value === "string" ? value.trim() : value]));
        if (entry.kind !== "history" && !values.code) return setError("Enter an identifier.");
        if (["exams", "rooms"].includes(entry.kind) && (!values.title && !values.name)) return setError("Enter a name.");
        if (entry.kind === "exams" && (!values.program || !values.spo)) return setError("Enter the programme and SPO.");
        if (entry.kind === "mappings" && !values.sharedCode) return setError("Enter the shared exam number.");
        if (entry.kind === "history" && (!values.term || !values.date || !values.start || (!values.title && !values.code))) {
          return setError("Enter a semester, date, start time and exam title or number.");
        }
        if (entry.kind !== "history") values.code = String(values.code).toUpperCase();
        if (entry.kind === "exams") values.program = String(values.program).toUpperCase();
        if (entry.kind === "mappings") {
          values.sharedCode = String(values.sharedCode).toUpperCase();
          if (values.code !== entry.row.code) delete values.sourceTitle;
          if (values.sharedCode !== entry.row.sharedCode) delete values.targetTitle;
        }
        const issue = save(entry, { kind: entry.kind, row: values } as EditableReference);
        if (issue) setError(issue); else onClose();
      }}>
        {"program" in row ? <>
          <div className="grid grid-cols-2 gap-3">
            {input("Exam number", row.code, (code) => setRow({ ...row, code }), { required: true })}
            {input("Programme code", row.program, (program) => setRow({ ...row, program }), { required: true })}
          </div>
          {input("Exam title", row.title, (title) => setRow({ ...row, title }), { required: true })}
          <div className="grid grid-cols-2 gap-3">
            {input("SPO version", row.spo, (spo) => setRow({ ...row, spo }), { required: true })}
            {input("Recommended semester", row.semester, (semester) => setRow({ ...row, semester }))}
            {input("Requirement", row.requirement, (requirement) => setRow({ ...row, requirement }))}
            {input("Duration (minutes)", row.duration, (value) => setRow({ ...row, duration: Number(value) }), { type: "number", min: 0, required: true })}
          </div>
          <Field label="Examination type"><Select value={row.format} onChange={(event) => setRow({ ...row, format: event.target.value as typeof row.format })}>
            <option value="written">Written</option><option value="digital">Digital</option><option value="other">Other</option>
          </Select></Field>
          {input("First examiner", row.examiner, (examiner) => setRow({ ...row, examiner }))}
          {input("Second examiner", row.secondExaminer, (secondExaminer) => setRow({ ...row, secondExaminer }))}
        </> : "capacity" in row ? <>
          {input("Room code", row.code, (code) => setRow({ ...row, code }), { required: true })}
          {input("Room name", row.name, (name) => setRow({ ...row, name }), { required: true })}
          {input("Default capacity", row.capacity, (value) => setRow({ ...row, capacity: Number(value) }), { type: "number", min: 1, required: true })}
          {input("Equipment or room type", row.equipment, (equipment) => setRow({ ...row, equipment }))}
          <label className="flex gap-2 text-sm"><input type="checkbox" checked={row.digital}
            onChange={(event) => setRow({ ...row, digital: event.target.checked })} />Digital room</label>
        </> : "sharedCode" in row ? <>
          {input("Original exam number", row.code, (code) => setRow({ ...row, code }), { required: true })}
          {input("Shared exam number", row.sharedCode, (sharedCode) => setRow({ ...row, sharedCode }), { required: true })}
          <div className="grid grid-cols-2 gap-3">
            {input("Original programme", row.sourceProgram, (value) => setRow({ ...row, sourceProgram: value.toUpperCase() }))}
            {input("Original SPO", row.sourceSpo, (sourceSpo) => setRow({ ...row, sourceSpo }))}
            {input("Shared programme", row.targetProgram, (value) => setRow({ ...row, targetProgram: value.toUpperCase() }))}
            {input("Shared SPO", row.targetSpo, (targetSpo) => setRow({ ...row, targetSpo }))}
          </div>
        </> : <>
          {input("Semester", row.term, (term) => setRow({ ...row, term }), { required: true })}
          {input("Exam title", row.title, (title) => setRow({ ...row, title }))}
          {input("Exam number", row.code, (code) => setRow({ ...row, code: code.toUpperCase() }))}
          {input("Study group", row.group, (group) => setRow({ ...row, group }))}
          <div className="grid grid-cols-2 gap-3">
            {input("Date", row.date, (date) => setRow({ ...row, date }), { type: "date", required: true })}
            {input("Start time", row.start, (start) => setRow({ ...row, start }), { type: "time", required: true })}
          </div>
          {input("Room or exam format", row.room, (room) => setRow({ ...row, room }))}
        </>}
        {error && <Notice error>{error}</Notice>}
        <DialogFooter>
          <Button variant="outline" type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit">Save changes</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
