import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { formatDisplayDateWithWeekday } from "@/features/planning/draft/capacity";
import { Field, Notice, Select } from "./fields";
import { sittingRuleLabels, sittingRooms, type ExamEvent, type Proposal, type SittingRule } from "./model";
import { examDates, sittingProblems, suggestPlacements } from "./scheduling";

export function ExamDetails({ event, sittingNumber, proposal, onSave, onClose, rebalance = false }: {
  event: ExamEvent;
  sittingNumber: number;
  proposal: Proposal;
  onSave?: (proposal: Proposal) => void;
  onClose: () => void;
  rebalance?: boolean;
}) {
  const placement = proposal.sittings.find((item) => item.code === event.code && item.number === sittingNumber);
  const [examiner, setExaminer] = useState(event.examiner);
  const [secondExaminer, setSecondExaminer] = useState(event.secondExaminer ?? "");
  const [duration, setDuration] = useState(event.duration ? String(event.duration) : "");
  const [students, setStudents] = useState(event.students === null ? "" : String(event.students));
  const [count, setCount] = useState(String(event.sittings));
  const [excluded, setExcluded] = useState(event.excluded);
  const rule = event.sittingRules?.[sittingNumber];
  const [timeMode, setTimeMode] = useState(rule?.time?.kind ?? "");
  const [fixedRoom, setFixedRoom] = useState(Boolean(rule?.room));
  const [manual, setManual] = useState(Boolean(rule?.manual));
  const [date, setDate] = useState(rule?.time?.date ?? placement?.date ?? "");
  const [slotId, setSlotId] = useState(rule?.time?.kind === "slot" ? rule.time.slotId : placement?.slotId ?? "");
  const [room, setRoom] = useState(rule?.room ?? placement?.room ?? "");
  const [secondRoom, setSecondRoom] = useState(placement?.secondRoom ?? "");
  const [showSuggestions, setShowSuggestions] = useState(() => rebalance || Boolean(placement && sittingProblems(proposal, placement).length));
  const slot = proposal.constraints.slots.find((item) => item.id === slotId);
  const [timeEdited, setTimeEdited] = useState(false);
  const time: SittingRule["time"] = timeMode === "date" && date ? { kind: "date", date }
    : timeMode === "slot" && date && slotId
      ? (!timeEdited && rule?.time?.kind === "slot" ? rule.time : slot ? { kind: "slot", date, slotId, start: slot.start, end: slot.end } : undefined)
      : undefined;
  const manualSlot = manual
    ? (!timeEdited && rule?.manualSlot) || (slot ? { start: slot.start, end: slot.end } : undefined)
    : undefined;
  const updatedRule = { time, room: fixedRoom && room ? room : undefined, manual, manualSlot };
  const sittingRules = Object.fromEntries(Object.entries(event.sittingRules ?? {}).filter(([number]) => Number(number) <= Number(count)));
  if (sittingNumber <= Number(count)) sittingRules[sittingNumber] = updatedRule;
  const [inputError, setInputError] = useState("");
  const updatedEvent: ExamEvent = {
    ...event, examiner: examiner.trim(), duration: Number(duration),
    secondExaminer: secondExaminer.trim() || undefined,
    secondExaminerEdited: event.secondExaminerEdited || secondExaminer.trim() !== (event.secondExaminer ?? ""),
    examinerEdited: event.examinerEdited || examiner.trim() !== event.examiner,
    durationEdited: event.durationEdited || Number(duration) !== event.duration, students: students === "" ? null : Number(students),
    sittings: Number(count), excluded, sittingRules,
    scopeEdited: excluded !== event.excluded ? true : event.scopeEdited,
    countSource: students === "" ? "Pending" : students === String(event.students) ? event.countSource : "Manual",
  };
  const target = !excluded && sittingNumber <= updatedEvent.sittings && date && slotId && room
    ? { code: event.code, number: sittingNumber, date, slotId, room, secondRoom: !fixedRoom && secondRoom ? secondRoom : undefined } : null;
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
  const suggestions = showSuggestions ? suggestPlacements(updated, updatedEvent, sittingNumber, date, slotId, room, rebalance && problems.length === 0) : [];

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
        if (!excluded && ((timeMode && !time) || (fixedRoom && !room))) {
          return setInputError("Choose the date, slot or room required by the lock.");
        }
        const partialPlacement = (!timeMode && date) || (timeMode !== "slot" && slotId) || (!fixedRoom && room) || secondRoom;
        if (!excluded && !target && partialPlacement) {
          return setInputError("Choose a date, slot and room, or clear the placement.");
        }
        onSave?.(updated);
      }}>
        <fieldset className="grid gap-3" disabled={!editable}>
          <Field label="Examiner"><Input value={examiner} placeholder="Unassigned" onChange={(e) => setExaminer(e.target.value)} /></Field>
          <Field label="Additional assigned examiner"><Input value={secondExaminer} placeholder="Optional" onChange={(e) => setSecondExaminer(e.target.value)} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Duration (minutes)"><Input type="number" min="1" max="1440" value={duration} onChange={(e) => setDuration(e.target.value)} /></Field>
            <Field label={`Students · ${event.countSource}`}><Input type="number" min="0" value={students} onChange={(e) => setStudents(e.target.value)} /></Field>
          </div>
          <Field label="Number of sittings"><Input type="number" min="1" max="20" value={count} onChange={(e) => setCount(e.target.value)} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={excluded} onChange={(e) => setExcluded(e.target.checked)} /> Exclude from this proposal</label>
        </fieldset>
        <fieldset disabled={!editable || excluded} className="grid gap-3 border-t pt-3">
          <Field label="Time constraint"><Select value={timeMode} onChange={(e) => {
            setTimeMode(e.target.value as typeof timeMode); setTimeEdited(true);
          }}>
            <option value="">Flexible</option><option value="date">Fixed date</option><option value="slot">Fixed slot</option>
          </Select></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={fixedRoom} onChange={(e) => {
            setFixedRoom(e.target.checked); if (e.target.checked) setSecondRoom("");
          }} /> Fixed room</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={manual} onChange={(e) => setManual(e.target.checked)} /> Manually managed</label>
          <Field label="Exam date"><Select value={date} onChange={(e) => { setDate(e.target.value); setTimeEdited(true); }}>
            <option value="">Choose a date</option>{date && !dates.includes(date) && <option value={date}>{date} (unavailable)</option>}{dates.map((item) => <option key={item} value={item}>{formatDisplayDateWithWeekday(item)}</option>)}
          </Select></Field>
          <Field label="Exam time slot"><Select value={slotId} onChange={(e) => { setSlotId(e.target.value); setTimeEdited(true); }}>
            <option value="">Choose a slot</option>{slotId && !slot && <option value={slotId}>Removed slot</option>}{proposal.constraints.slots.map((slot) => <option key={slot.id} value={slot.id}>{slot.start}–{slot.end}</option>)}
          </Select></Field>
          <Field label="Room"><Select value={room} onChange={(e) => setRoom(e.target.value)}>
            <option value="">Choose a room</option>{room && !proposal.rooms.some((item) => item.code === room) && <option value={room}>{room} (unavailable)</option>}{proposal.rooms.map((item) => <option key={item.code} value={item.code}>{item.name} · {item.capacity} seats</option>)}
          </Select></Field>
          {!fixedRoom && <Field label="Second room (optional)"><Select value={secondRoom} onChange={(e) => setSecondRoom(e.target.value)}>
            <option value="">Single room</option>{secondRoom && !proposal.rooms.some((item) => item.code === secondRoom) && <option value={secondRoom}>{secondRoom} (unavailable)</option>}
            {proposal.rooms.filter((item) => item.code !== room).map((item) =>
              <option key={item.code} value={item.code}>{item.name} · {item.capacity} seats</option>)}
          </Select></Field>}
          {sittingRuleLabels(rule).map((label) => <p key={String(label)} className="text-xs text-muted-foreground">{label}</p>)}
          {editable && <Button type="button" variant="outline" className="justify-self-start" onClick={() => {
            setDate(""); setSlotId(""); setRoom(""); setSecondRoom(""); setTimeMode(""); setFixedRoom(false); setManual(false);
          }}>Clear placement</Button>}
        </fieldset>
        {problems.length > 0 && <Notice error>{problems.join(" ")}</Notice>}
        {editable && !manual && !excluded && (!target || problems.length > 0 || rebalance) && <>
          <Button type="button" variant="outline" onClick={() => setShowSuggestions(true)}>{rebalance ? "Suggest less crowded dates" : "Suggest placements"}</Button>
          {showSuggestions && !suggestions.length && <Notice>{rebalance && !problems.length ? "No valid single-sitting move reduces the daily load. Check the locks and availability or regenerate to move grouped sittings." : "No valid placement within the configured days, slots and locks."}</Notice>}
          {suggestions.map((candidate) => {
            const option = proposal.constraints.slots.find((item) => item.id === candidate.slotId);
            return <Button key={candidate.date} type="button" variant="outline" className="h-auto whitespace-normal" onClick={() => {
              setDate(candidate.date); setSlotId(candidate.slotId); setRoom(candidate.room); setSecondRoom(candidate.secondRoom ?? "");
              setShowSuggestions(false);
            }}>{candidate.date} · {option?.start} · {sittingRooms(candidate).join(" + ")}</Button>;
          })}
        </>}
        {inputError && <Notice error>{inputError}</Notice>}
        {editable && <SheetFooter className="p-0"><Button type="submit">Save exam changes</Button></SheetFooter>}
      </form>
    </SheetContent>
  </Sheet>;
}
