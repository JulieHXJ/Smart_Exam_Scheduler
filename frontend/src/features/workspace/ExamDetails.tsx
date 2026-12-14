import { useI18n } from "@/features/language/language";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { formatDisplayDateWithWeekday } from "@/features/planning/draft/capacity";
import { RoomBatchFields, type BatchRow } from "./RoomBatchFields";
import { Field, Labels, Notice, Select } from "./fields";
import { sittingRuleLabels, sittingRooms, type ExamEvent, type Proposal, type Sitting, type SittingRule } from "./model";
import { examDates, sittingProblems, planExamSittings, suggestPlacements } from "./scheduling";

const emptyBatchRow: BatchRow = { slotId: "", room: "", secondRoom: "", thirdRoom: "" };

export function ExamDetails({ event, sittingNumber, proposal, onSave, onClose, rebalance = false }: {
  event: ExamEvent;
  sittingNumber: number;
  proposal: Proposal;
  onSave?: (proposal: Proposal) => void;
  onClose: () => void;
  rebalance?: boolean;
}) {
  const { language, t } = useI18n();
  const placement = proposal.sittings.find((item) => item.code === event.code && item.number === sittingNumber);
  const examPlacements = proposal.sittings.filter((item) => item.code === event.code);
  const [allowedRooms, setAllowedRooms] = useState(() => (event.allowedRooms ?? event.labRooms) ?? proposal.rooms.filter((room) => room.digital === event.digital).map((room) => room.code));
  const [batchDate, setBatchDate] = useState(placement?.date ?? examPlacements[0]?.date ?? "");
  const [roomRows, setBatchRows] = useState<BatchRow[]>(() => Array.from({ length: event.sittings }, (_, index) => {
    const saved = examPlacements.find((item) => item.number === index + 1);
    return saved ? { slotId: saved.slotId, room: saved.room, secondRoom: saved.secondRoom ?? "", thirdRoom: saved.thirdRoom ?? "" } : emptyBatchRow;
  }));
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
  const [batchMode, setBatchMode] = useState(Boolean(event.digital || event.roomBatching));
  const batchRows = Array.from({
    length: Number.isInteger(Number(count)) ? Math.max(0, Math.min(20, Number(count))) : 0,
  }, (_, index) => roomRows[index] ?? emptyBatchRow);
  const batchSittings: Sitting[] = !batchMode || excluded || !batchDate ? [] : batchRows.flatMap((row, index) =>
    row.slotId && row.room ? [{
      code: event.code, number: index + 1, date: batchDate, slotId: row.slotId,
      room: row.room, secondRoom: row.secondRoom || undefined, thirdRoom: row.thirdRoom || undefined,
    }] : [],
  );
  const batchLocks = Object.fromEntries(Object.entries(event.sittingRules ?? {}).flatMap(([number, saved]) =>
    saved.time || saved.room ? [[number, { time: saved.time, room: saved.room }]] : [],
  ));
  const batchRules: Record<number, SittingRule> = { ...batchLocks };
  for (const item of batchSittings) {
    const period = proposal.constraints.slots.find((slot) => slot.id === item.slotId);
    batchRules[item.number] = {
      ...batchLocks[item.number], manual: true, manualSlot: period && { start: period.start, end: period.end },
    };
  }
  const updatedEvent: ExamEvent = {
    ...event, examiner: examiner.trim(), duration: Number(duration),
    secondExaminer: secondExaminer.trim() || undefined,
    secondExaminerEdited: event.secondExaminerEdited || secondExaminer.trim() !== (event.secondExaminer ?? ""),
    examinerEdited: event.examinerEdited || examiner.trim() !== event.examiner,
    durationEdited: event.durationEdited || Number(duration) !== event.duration, students: students === "" ? null : Number(students),
    sittings: Number(count), excluded, sittingRules: batchMode ? batchRules : sittingRules,
    allowedRooms: batchMode ? allowedRooms : undefined,
    labRooms: undefined,
    roomBatching: batchMode,
    scopeEdited: excluded !== event.excluded ? true : event.scopeEdited,
    countSource: students === "" ? "Pending" : students === String(event.students) ? event.countSource : "Manual",
  };
  const target = !batchMode && !excluded && sittingNumber <= updatedEvent.sittings && date && slotId && room
    ? { code: event.code, number: sittingNumber, date, slotId, room, secondRoom: !fixedRoom && secondRoom ? secondRoom : undefined } : null;
  const sittings = proposal.sittings.filter((item) => item.code !== event.code ||
    (!batchMode && !excluded && item.number !== sittingNumber && item.number <= updatedEvent.sittings));
  const updated = {
    ...proposal,
    events: proposal.events.map((item) => item.code === event.code ? updatedEvent : item),
    sittings: batchMode ? [...sittings, ...batchSittings] : target ? [...sittings, target] : sittings,
  };
  const problems = batchMode ? [...new Set(batchSittings.flatMap((item) => sittingProblems(updated, item)))]
    : target ? sittingProblems(updated, target) : [];
  const dates = examDates(proposal.constraints);
  const editable = Boolean(onSave);
  const suggestions = !batchMode && showSuggestions ? suggestPlacements(updated, updatedEvent, sittingNumber, date, slotId, room, rebalance && problems.length === 0) : [];

  return <Sheet open onOpenChange={onClose}>
    <SheetContent className="overflow-y-auto sm:max-w-md">
      <SheetHeader><SheetTitle>{event.title}</SheetTitle>
        <SheetDescription>{event.code} · {event.programs.join(", ") || t("Planning cycle")} · {t("Sitting")} {sittingNumber}</SheetDescription>
        <Labels labels={event.tags} />
      </SheetHeader>
      <form className="grid gap-4 px-4 pb-4" onSubmit={(e) => {
        e.preventDefault();
        if (!Number.isInteger(updatedEvent.sittings) || updatedEvent.sittings < 1 || updatedEvent.sittings > 20 ||
          !Number.isInteger(updatedEvent.duration) || updatedEvent.duration < 1 || updatedEvent.duration > 1440 ||
          (updatedEvent.students !== null && (!Number.isInteger(updatedEvent.students) || updatedEvent.students < 0))) {
          return setInputError("Enter a valid duration, attendance and sitting count.");
        }
        if (batchMode) {
          if (!excluded && !allowedRooms?.length) return setInputError("Select at least one allowed room.");
          if (!excluded && batchRows.some((row) => (row.slotId || row.room || row.secondRoom || row.thirdRoom) && (!batchDate || !row.slotId || !row.room))) {
            return setInputError("Choose a date, slot and room for each assigned sitting, or clear that sitting.");
          }
          if (!excluded && Object.keys(batchLocks).some((number) => Number(number) > updatedEvent.sittings)) {
            return setInputError("Keep the sittings with fixed dates, slots or rooms.");
          }
          onSave?.(updated);
          return;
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
          <Field label={t("Examiner")}><Input value={examiner} placeholder={t("Unassigned")} onChange={(e) => setExaminer(e.target.value)} /></Field>
          <Field label={t("Additional assigned examiner")}><Input value={secondExaminer} placeholder={t("Optional")} onChange={(e) => setSecondExaminer(e.target.value)} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("Duration (minutes)")}><Input type="number" min="1" max="1440" value={duration} onChange={(e) => setDuration(e.target.value)} /></Field>
            <Field label={`${t("Students")} · ${t(event.countSource)}`}><Input type="number" min="0" value={students} onChange={(e) => setStudents(e.target.value)} /></Field>
          </div>
          <Field label={batchMode ? t("Number of time slots (sittings)") : t("Number of sittings")}><Input type="number" min="1" max="20" value={count} onChange={(e) => setCount(e.target.value)} /></Field>
          {!event.digital && !event.roomBatching && !batchMode && <Button type="button" variant="outline" className="justify-self-start"
            onClick={() => setBatchMode(true)}>{t("Plan multiple rooms and sittings")}</Button>}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={excluded} onChange={(e) => setExcluded(e.target.checked)} /> {t("Exclude from this proposal")}</label>
        </fieldset>
        {batchMode ? <RoomBatchFields proposal={proposal} event={updatedEvent} date={batchDate} rows={batchRows}
          disabled={!editable || excluded} onDate={setBatchDate} onRows={setBatchRows} onRooms={(selected) => {
            setAllowedRooms(selected);
            setBatchRows(batchRows.map((row) => {
              const [room = "", secondRoom = "", thirdRoom = ""] =
                [row.room, row.secondRoom, row.thirdRoom].filter((code) => selected.includes(code));
              return { ...row, room, secondRoom, thirdRoom };
            }));
          }}
          onSuggest={() => {
            const unassigned = { ...updatedEvent, sittingRules: batchLocks };
            const input = {
              ...updated,
              events: updated.events.map((item) => item.code === event.code ? unassigned : item),
              sittings,
            };
            const placements = planExamSittings(input, unassigned, batchDate ? [batchDate] : undefined);
            if (!placements.length) return setInputError("No complete assignment fits. Check the enabled time slots, available rooms and seat count.");
            setInputError("");
            setBatchDate(placements[0].date);
            setCount(String(placements.length));
            setBatchRows(placements.map((item) => ({
              slotId: item.slotId, room: item.room, secondRoom: item.secondRoom ?? "", thirdRoom: item.thirdRoom ?? "",
            })));
          }} />
          : <fieldset disabled={!editable || excluded} className="grid gap-3 border-t pt-3">
          <Field label={t("Time constraint")}><Select value={timeMode} onChange={(e) => {
            setTimeMode(e.target.value as typeof timeMode); setTimeEdited(true);
          }}>
            <option value="">{t("Flexible")}</option><option value="date">{t("Fixed date")}</option><option value="slot">{t("Fixed slot")}</option>
          </Select></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={fixedRoom} onChange={(e) => {
            setFixedRoom(e.target.checked); if (e.target.checked) setSecondRoom("");
          }} /> {t("Fixed room")}</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={manual} onChange={(e) => setManual(e.target.checked)} /> {t("Manually managed")}</label>
          <Field label={t("Exam date")}><Select value={date} onChange={(e) => { setDate(e.target.value); setTimeEdited(true); }}>
            <option value="">{t("Choose a date")}</option>{date && !dates.includes(date) && <option value={date}>{date} {t("(unavailable)")}</option>}{dates.map((item) => <option key={item} value={item}>{formatDisplayDateWithWeekday(item, language)}</option>)}
          </Select></Field>
          <Field label={t("Exam time slot")}><Select value={slotId} onChange={(e) => { setSlotId(e.target.value); setTimeEdited(true); }}>
            <option value="">{t("Choose a slot")}</option>{slotId && !slot && <option value={slotId}>{t("Removed slot")}</option>}{proposal.constraints.slots.map((slot) => <option key={slot.id} value={slot.id}>{slot.start}–{slot.end}</option>)}
          </Select></Field>
          <Field label={t("Room")}><Select value={room} onChange={(e) => setRoom(e.target.value)}>
            <option value="">{t("Choose a room")}</option>{room && !proposal.rooms.some((item) => item.code === room) && <option value={room}>{room} {t("(unavailable)")}</option>}{proposal.rooms.map((item) => <option key={item.code} value={item.code}>{item.name} · {item.capacity} {t("seats")}</option>)}
          </Select></Field>
          {!fixedRoom && <Field label={t("Second room (optional)")}><Select value={secondRoom} onChange={(e) => setSecondRoom(e.target.value)}>
            <option value="">{t("Single room")}</option>{secondRoom && !proposal.rooms.some((item) => item.code === secondRoom) && <option value={secondRoom}>{secondRoom} {t("(unavailable)")}</option>}
            {proposal.rooms.filter((item) => item.code !== room).map((item) =>
              <option key={item.code} value={item.code}>{item.name} · {item.capacity} {t("seats")}</option>)}
          </Select></Field>}
          {sittingRuleLabels(rule, t).map((label) => <p key={String(label)} className="text-xs text-muted-foreground">{label}</p>)}
          {editable && <Button type="button" variant="outline" className="justify-self-start" onClick={() => {
            setDate(""); setSlotId(""); setRoom(""); setSecondRoom(""); setTimeMode(""); setFixedRoom(false); setManual(false);
          }}>{t("Clear placement")}</Button>}
        </fieldset>}
        {problems.length > 0 && <Notice error>{problems.map((problem) => t(problem)).join(" ")}</Notice>}
        {editable && !batchMode && !manual && !excluded && (!target || problems.length > 0 || rebalance) && <>
          <Button type="button" variant="outline" onClick={() => setShowSuggestions(true)}>{rebalance ? t("Suggest less crowded dates") : t("Suggest placements")}</Button>
          {showSuggestions && !suggestions.length && <Notice>{rebalance && !problems.length ? t("No valid single-sitting move reduces the daily load. Check the locks and availability or regenerate to move grouped sittings.") : t("No valid placement within the configured days, slots and locks.")}</Notice>}
          {suggestions.map((candidate) => {
            const option = proposal.constraints.slots.find((item) => item.id === candidate.slotId);
            return <Button key={candidate.date} type="button" variant="outline" className="h-auto whitespace-normal" onClick={() => {
              setDate(candidate.date); setSlotId(candidate.slotId); setRoom(candidate.room); setSecondRoom(candidate.secondRoom ?? "");
              setShowSuggestions(false);
            }}>{candidate.date} · {option?.start} · {sittingRooms(candidate).join(" + ")}</Button>;
          })}
        </>}
        {inputError && <Notice error>{t(inputError)}</Notice>}
        {editable && <SheetFooter className="p-0"><Button type="submit">{t("Save exam changes")}</Button></SheetFooter>}
      </form>
    </SheetContent>
  </Sheet>;
}
