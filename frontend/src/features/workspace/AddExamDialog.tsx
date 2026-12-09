import { useI18n } from "@/features/language/language";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Notice } from "./fields";
import type { ExamEvent, Proposal } from "./model";

export function AddExamDialog({ proposal, onAdd, onClose }: {
  proposal: Proposal; onAdd: (event: ExamEvent) => void; onClose: () => void;
}) {
  const { t } = useI18n();
  const [code, setCode] = useState("");
  const [title, setTitle] = useState("");
  const [duration, setDuration] = useState("90");
  const [error, setError] = useState("");
  return <Dialog open onOpenChange={onClose}>
    <DialogContent>
      <DialogHeader><DialogTitle>{t("Add Exam")}</DialogTitle>
        <DialogDescription>{t("Add an exam to this cycle. You can assign it from Unscheduled Exams.")}</DialogDescription>
      </DialogHeader>
      <form className="grid gap-3" onSubmit={(e) => {
        e.preventDefault();
        const examCode = code.trim().toUpperCase();
        if (!examCode || !title.trim()) return setError("Enter a code and title.");
        if (proposal.events.some((event) => event.code === examCode)) return setError("This exam is already in the proposal.");
        onAdd({
          code: examCode, title: title.trim(), duration: Number(duration), examiner: "", programs: [],
          students: null, countSource: "Pending", digital: false, sittings: 1, excluded: false, manual: true,
        });
      }}>
        <Field label={t("Exam code")}><Input required value={code} onChange={(e) => setCode(e.target.value)} /></Field>
        <Field label={t("Exam title")}><Input required value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label={t("Duration (minutes)")}><Input type="number" required min="1" max="1440" value={duration}
          onChange={(e) => setDuration(e.target.value)} /></Field>
        {error && <Notice error>{t(error)}</Notice>}
        <DialogFooter><Button type="submit">{t("Add exam")}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
