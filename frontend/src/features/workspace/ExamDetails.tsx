import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { formatDisplayDateWithWeekday } from "@/features/planning/draft/capacity";
import { Field, Notice, Select } from "./fields";
import type { ExamEvent, Proposal } from "./model";
import { examDates, sittingProblems } from "./scheduling";

export function ExamDetails({ event, sittingNumber, proposal, onSave, onClose }: {
  event: ExamEvent;
  sittingNumber: number;
  proposal: Proposal;
  onSave?: (proposal: Proposal) => void;
  onClose: () => void;
}) {
  const placement = proposal.sittings.find((item) => item.code === event.code && item.number === sittingNumber);
  const [examiner, setExaminer] = useState(event.examiner);
  const [duration, setDuration] = useState(event.duration ? String(event.duration) : "");
  const [students, setStudents] = useState(event.students === null ? "" : String(event.students));
  const [count, setCount] = useState(String(event.sittings));
  const [excluded, setExcluded] = useState(event.excluded);
  const [date, setDate] = useState(placement?.date ?? "");
  const [slotId, setSlotId] = useState(placement?.slotId ?? "");
  const [room, setRoom] = useState(placement?.room ?? "");
  const [inputError, setInputError] = useState("");
  const updatedEvent: ExamEvent = {
    ...event, examiner: examiner.trim(), duration: Number(duration),
    examinerEdited: event.examinerEdited || examiner.trim() !== event.examiner,
    durationEdited: event.durationEdited || Number(duration) !== event.duration, students: students === "" ? null : Number(students),
    sittings: Number(count), excluded,
    scopeEdited: excluded !== event.excluded ? true : event.scopeEdited,
    countSource: students === "" ? "Pending" : students === String(event.students) ? event.countSource : "Manual",
  };
  const target = !excluded && sittingNumber <= updatedEvent.sittings && date && slotId && room
    ? { code: event.code, number: sittingNumber, date, slotId, room } : null;
  const sittings = proposal.sittings.filter((item) => item.code !== event.code ||
    (!excluded && item.number !== sittingNumber && item.number <= updatedEvent.sittings));
  const updated = {
    ...proposal,
    events: proposal.events.map((item) => item.code === event.code ? updatedEvent : item),
    sittings: target ? [...sittings, target] : sittings,
  };
  const problems = target ? sittingProblems(updated, target) : [];
  const dates = examDates(proposal.constraints);
  const editable = Boolean(onSave);

  return <Sheet open onOpenChange={onClose}>
    <SheetContent className="overflow-y-auto sm:max-w-md">
      <SheetHeader><SheetTitle>{event.title}</SheetTitle>
        <SheetDescription>{event.code} · {event.programs.join(", ") || "Planning cycle"} · Sitting {sittingNumber}</SheetDescription>
      </SheetHeader>
      <form className="grid gap-4 px-4 pb-4" onSubmit={(e) => {
        e.preventDefault();
        if (!Number.isInteger(updatedEvent.sittings) || updatedEvent.sittings < 1 || updatedEvent.sittings > 20 ||
          !Number.isInteger(updatedEvent.duration) || updatedEvent.duration < 1 || updatedEvent.duration > 1440 ||
          (updatedEvent.students !== null && (!Number.isInteger(updatedEvent.students) || updatedEvent.students < 0))) {
          return setInputError("Enter a valid duration, attendance and sitting count.");
        }
        if (!excluded && [date, slotId, room].some(Boolean) && ![date, slotId, room].every(Boolean)) {
          return setInputError("Choose a date, slot and room, or clear the placement.");
        }
        onSave?.(updated);
      }}>
        <fieldset className="grid gap-3" disabled={!editable}>
          <Field label="Examiner"><Input value={examiner} placeholder="Unassigned" onChange={(e) => setExaminer(e.target.value)} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Duration (minutes)"><Input type="number" min="1" max="1440" value={duration} onChange={(e) => setDuration(e.target.value)} /></Field>
            <Field label={`Students · ${event.countSource}`}><Input type="number" min="0" value={students} onChange={(e) => setStudents(e.target.value)} /></Field>
          </div>
          <Field label="Number of sittings"><Input type="number" min="1" max="20" value={count} onChange={(e) => setCount(e.target.value)} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={excluded} onChange={(e) => setExcluded(e.target.checked)} /> Exclude from this proposal</label>
        </fieldset>
        <fieldset disabled={!editable || excluded} className="grid gap-3 border-t pt-3">
          <Field label="Exam date"><Select value={date} onChange={(e) => setDate(e.target.value)}>
            <option value="">Choose a date</option>{dates.map((item) => <option key={item} value={item}>{formatDisplayDateWithWeekday(item)}</option>)}
          </Select></Field>
          <Field label="Exam time slot"><Select value={slotId} onChange={(e) => setSlotId(e.target.value)}>
            <option value="">Choose a slot</option>{proposal.constraints.slots.map((slot) => <option key={slot.id} value={slot.id}>{slot.start}–{slot.end}</option>)}
          </Select></Field>
          <Field label="Room"><Select value={room} onChange={(e) => setRoom(e.target.value)}>
            <option value="">Choose a room</option>{proposal.rooms.map((item) => <option key={item.code} value={item.code}>{item.name} · {item.capacity} seats</option>)}
          </Select></Field>
          {editable && <Button type="button" variant="outline" className="justify-self-start" onClick={() => {
            setDate(""); setSlotId(""); setRoom("");
          }}>Clear placement</Button>}
        </fieldset>
        {problems.length > 0 && <Notice error>{problems.join(" ")}</Notice>}
        {inputError && <Notice error>{inputError}</Notice>}
        {editable && <SheetFooter className="p-0"><Button type="submit">Save exam changes</Button></SheetFooter>}
      </form>
    </SheetContent>
  </Sheet>;
}
