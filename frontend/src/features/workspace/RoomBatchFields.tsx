import { Button } from "@/components/ui/button";
import { useI18n } from "@/features/language/language";
import { formatDisplayDateWithWeekday } from "@/features/planning/draft/capacity";
import { Field, Notice, Select } from "./fields";
import type { ExamEvent, Proposal } from "./model";
import { examDates } from "./presentation";

export type BatchRow = { slotId: string; room: string; secondRoom: string; thirdRoom: string };

export function RoomBatchFields({ proposal, event, date, rows, disabled, onDate, onRooms, onRows, onSuggest }: {
  proposal: Proposal;
  event: ExamEvent;
  date: string;
  rows: BatchRow[];
  disabled: boolean;
  onDate: (date: string) => void;
  onRooms: (roomCodes: string[]) => void;
  onRows: (rows: BatchRow[]) => void;
  onSuggest: () => void;
}) {
  const { language, t } = useI18n();
  const dates = examDates(proposal.constraints);
  const suitableRooms = proposal.rooms.filter((room) => room.digital === event.digital);
  const allowed = suitableRooms.filter((room) => event.allowedRooms?.includes(room.code));
  const options = (...assigned: string[]) => allowed.filter((room) => !assigned.includes(room.code))
    .map((room) => <option key={room.code} value={room.code}>{room.name} · {room.capacity} {t("seats")}</option>);
  const capacity = (row: BatchRow) => allowed
    .filter((room) => row.slotId && [row.room, row.secondRoom, row.thirdRoom].includes(room.code))
    .reduce((total, room) => total + room.capacity, 0);
  const totalSeats = date ? rows.reduce((total, row) => total + capacity(row), 0) : 0;
  const updateRow = (index: number, patch: Partial<BatchRow>) => onRows(rows.map((row, i) => i === index ? { ...row, ...patch } : row));

  return <fieldset disabled={disabled} className="grid gap-3 border-t pt-3">
    <legend className="px-1 text-sm font-medium">{t("Room and time assignments")}</legend>
    <p className="text-sm text-muted-foreground">{t("Each sitting is one start time. Use up to three rooms in the same sitting. Keep at least 15 minutes between sittings on the same day.")}</p>
    <fieldset className="grid grid-cols-2 gap-2 text-sm">
      <legend className="mb-1 font-medium">{t("Allowed rooms")}</legend>
      {!suitableRooms.length && <p className="col-span-2 text-muted-foreground">{t("No rooms of the required type are available in this proposal.")}</p>}
      {suitableRooms.map((room) => <label key={room.code} className="flex items-start gap-2">
        <input type="checkbox" checked={Boolean(event.allowedRooms?.includes(room.code))} onChange={(e) => {
          const selected = event.allowedRooms ?? [];
          onRooms(e.target.checked ? [...selected, room.code] : selected.filter((code) => code !== room.code));
        }} />
        <span>{room.name} · {room.capacity} {t("seats")}</span>
      </label>)}
    </fieldset>
    <Field label={t("Exam date")}><Select value={date} onChange={(e) => onDate(e.target.value)}>
      <option value="">{t("Choose a date")}</option>
      {date && !dates.includes(date) && <option value={date}>{date} {t("(unavailable)")}</option>}
      {dates.map((day) => <option key={day} value={day}>{formatDisplayDateWithWeekday(day, language)}</option>)}
    </Select></Field>
    {rows.map((row, index) => <fieldset key={index} className="grid gap-2 rounded-md border p-3 sm:grid-cols-2">
      <legend className="px-1 text-sm font-medium">{t("Sitting")} {index + 1} · {capacity(row)} {t("seats")}</legend>
      <div className="sm:col-span-2">
        <Field label={t("Exam time slot")}><Select value={row.slotId} onChange={(e) => updateRow(index, { slotId: e.target.value })}>
          <option value="">{t("Choose a slot")}</option>
          {row.slotId && !proposal.constraints.slots.some((slot) => slot.id === row.slotId) &&
            <option value={row.slotId}>{t("Removed slot")}</option>}
          {proposal.constraints.slots.map((slot) => <option key={slot.id} value={slot.id}>{slot.start}–{slot.end}</option>)}
        </Select></Field>
      </div>
      <Field label={t("Room")}><Select value={row.room} onChange={(e) => updateRow(index, { room: e.target.value, secondRoom: "", thirdRoom: "" })}>
        <option value="">{t("Choose a room")}</option>{options()}
      </Select></Field>
      <Field label={t("Second room (optional)")}><Select value={row.secondRoom} disabled={!row.room} onChange={(e) => updateRow(index, { secondRoom: e.target.value, thirdRoom: "" })}>
        <option value="">{t("Single room")}</option>{options(row.room)}
      </Select></Field>
      <Field label={t("Third room (optional)")}><Select value={row.thirdRoom} disabled={!row.secondRoom}
        onChange={(e) => updateRow(index, { thirdRoom: e.target.value })}>
        <option value="">{t("No third room")}</option>{options(row.room, row.secondRoom)}
      </Select></Field>
      {!disabled && (row.slotId || row.room) && <Button type="button" size="sm" variant="ghost" className="justify-self-start"
        onClick={() => updateRow(index, { slotId: "", room: "", secondRoom: "", thirdRoom: "" })}>{t("Clear placement")}</Button>}
    </fieldset>)}
    <Notice>{event.students === null
      ? t("{seats} seats available. Enter the number of students to check capacity.", { seats: totalSeats })
      : t("{seats} seats for {students} students across all sittings.", { seats: totalSeats, students: event.students })}
    </Notice>
    {!disabled && <p className="text-sm text-muted-foreground">{t("Suggestions use the fewest feasible start times. Saving keeps assigned sittings in place when you regenerate.")}</p>}
    {!disabled && <Button type="button" variant="outline" disabled={!allowed.length || event.duration < 1} onClick={onSuggest}>
      {t("Suggest room and time assignments")}
    </Button>}
  </fieldset>;
}
