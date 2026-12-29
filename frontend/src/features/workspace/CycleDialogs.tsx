import { useI18n } from "@/features/language/language";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { createDefaultConfig, createSlot } from "@/features/planning/draft/defaults";
import { formatDisplayDateWithWeekday, toMinutes, toTime } from "@/features/planning/draft/capacity";
import { WEEKDAY_OPTIONS } from "@/features/planning/draft/types";
import { isDemo } from "@/lib/demo";
import { Field, Notice, Select } from "./fields";
import { termLabel, type Constraints, type Cycle, type Period, type Term } from "./model";
import { constraintsError, dailyProgrammeTarget, examDates, periodError } from "./presentation";
import { failureText } from "./feedback";
import { useWorkspace } from "./store";

function PeriodFields({ periods, onChange }: { periods: Period[]; onChange: (periods: Period[]) => void }) {
  const { t } = useI18n();
  return <fieldset className="grid gap-3">
    <legend className="mb-2 text-sm font-medium">{t("Examination dates")}</legend>
    {periods.map((period, index) => (
      <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2" key={index}>
        <Field label={t("Period {number} start", { number: index + 1 })}><Input type="date" value={period.start} onChange={(e) =>
          onChange(periods.map((item, i) => i === index ? { ...item, start: e.target.value } : item))} /></Field>
        <Field label={t("Period {number} end", { number: index + 1 })}><Input type="date" min={period.start} value={period.end} onChange={(e) =>
          onChange(periods.map((item, i) => i === index ? { ...item, end: e.target.value } : item))} /></Field>
        <Button type="button" variant="ghost" size="icon" disabled={periods.length === 1} aria-label={t("Remove period {number}", { number: index + 1 })}
          onClick={() => onChange(periods.filter((_, i) => index !== i))}><X /></Button>
      </div>
    ))}
    <Button type="button" variant="outline" size="sm" className="justify-self-start"
      onClick={() => onChange([...periods, { start: "", end: "" }])}><Plus /> {t("Add period")}</Button>
  </fieldset>;
}

function SlotFields({ slots, onChange }: { slots: Constraints["slots"]; onChange: (slots: Constraints["slots"]) => void }) {
  const { t } = useI18n();
  return <fieldset className="grid gap-3">
    <legend className="mb-2 text-sm font-medium">{t("Default daily slots")}</legend>
    {slots.map((slot, index) => (
      <div key={slot.id} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
        <Field label={t("Slot {number} start", { number: index + 1 })}><Input type="time" value={slot.start} onChange={(e) =>
          onChange(slots.map((item) => item.id === slot.id ? { ...item, start: e.target.value } : item))} /></Field>
        <Field label={t("Slot {number} end", { number: index + 1 })}><Input type="time" value={slot.end} onChange={(e) =>
          onChange(slots.map((item) => item.id === slot.id ? { ...item, end: e.target.value } : item))} /></Field>
        <Button type="button" variant="ghost" size="icon" aria-label={t("Remove slot {number}", { number: index + 1 })}
          onClick={() => onChange(slots.filter((item) => item.id !== slot.id))}><X /></Button>
      </div>
    ))}
    <Button type="button" variant="outline" size="sm" className="justify-self-start" onClick={() => {
      const start = slots.at(-1)?.end || "08:00";
      onChange([...slots, createSlot(start, toTime(toMinutes(start) + 120))]);
    }}><Plus /> {t("Add time slot")}</Button>
  </fieldset>;
}

export function CreateCycleDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <Dialog open={open} onOpenChange={onClose}>{open && <CreateCycleForm onClose={onClose} />}</Dialog>;
}

function CreateCycleForm({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const now = new Date();
  const [term, setTerm] = useState<Term>(isDemo || now.getMonth() >= 9 || now.getMonth() <= 2 ? "WS" : "SS");
  const [year, setYear] = useState(String(isDemo ? 2026 : now.getFullYear() - Number(now.getMonth() <= 2)));
  const [step, setStep] = useState(1);
  const [error, setError] = useState("");
  const [constraints, setConstraints] = useState<Constraints>(() => {
    const defaults = createDefaultConfig();
    return {
      periods: isDemo ? [{ start: "2027-01-19", end: "2027-01-22" }, { start: "2027-01-25", end: "2027-02-05" }]
        : [{ start: "", end: "" }],
      slots: defaults.timeSlots,
      weekdays: defaults.weekdays,
      blocks: [],
    };
  });
  const cycles = useWorkspace((state) => state.cycles);
  const busy = useWorkspace(s => s.busy || s.needsReload);
  const create = useWorkspace((state) => state.createCycle);
  const navigate = useNavigate();
  const duplicate = cycles.find((cycle) => cycle.term === term && cycle.year === Number(year));
  const openCycle = (id: string) => {
    onClose();
    void navigate(`/planning/${id}`);
  };
  return <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
    <DialogHeader>
      <DialogTitle>{t("New planning cycle")}</DialogTitle>
      <DialogDescription>{step === 1 ? t("Step 1 of 2 · Semester and examination periods") : t("Step 2 of 2 · Default daily slots")}</DialogDescription>
    </DialogHeader>
    <form className="grid gap-4" onSubmit={async (e) => {
      e.preventDefault();
      if (duplicate) return openCycle(duplicate.id);
      if (step === 1) {
        const issue = !/^\d{4}$/.test(year) ? "Enter a four-digit year." : periodError(constraints.periods);
        setError(issue);
        if (!issue) setStep(2);
      } else {
        const issue = constraintsError(constraints);
        setError(issue);
        if (!issue) { try { openCycle(await create(term, Number(year), constraints)); } catch (error) { setError(failureText(error)); } }
      }
    }}>
      {step === 1 ? <>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("Semester")}><Select value={term} onChange={(e) => setTerm(e.target.value as Term)}>
            <option value="WS">{t("Winter (WS)")}</option><option value="SS">{t("Summer (SS)")}</option>
          </Select></Field>
          <Field label={term === "WS" ? t("Academic year start") : t("Summer semester year")}>
            <Input type="number" min="1900" max="9998" value={year} onChange={(e) => setYear(e.target.value)} />
          </Field>
        </div>
        <PeriodFields periods={constraints.periods} onChange={(periods) => setConstraints({ ...constraints, periods })} />
      </> : <SlotFields slots={constraints.slots} onChange={(slots) => setConstraints({ ...constraints, slots })} />}
      {duplicate && <Notice>{t("A planning cycle already exists for {term}.", { term: termLabel(duplicate.term, duplicate.year) })}</Notice>}
      {error && <Notice error>{t(error)}</Notice>}
      <DialogFooter>
        {step === 2 && <Button type="button" variant="outline" onClick={() => { setError(""); setStep(1); }}>{t("Back")}</Button>}
        <Button type="submit" disabled={busy}>{duplicate ? t("Open existing cycle") : step === 1 ? t("Continue") : t("Create planning cycle")}</Button>
      </DialogFooter>
    </form>
  </DialogContent>;
}

export function ConstraintsDialog({ cycle, onClose }: { cycle: Cycle; onClose: () => void }) {
  const { language, t } = useI18n();
  const [config, setConfig] = useState(cycle.constraints);
  const [sourceCycle] = useState(cycle);
  const busy = useWorkspace(s => s.busy || s.needsReload);
  const update = useWorkspace((state) => state.updateConstraints);
  const reference = useWorkspace((state) => state.reference);
  const dates = periodError(config.periods) ? [] : examDates(config);
  const examinerNames = [...new Set([
    ...reference.exams.flatMap((exam) => [exam.examiner, exam.secondExaminer ?? ""]),
    ...(cycle.proposals.at(-1)?.events.flatMap((exam) => [exam.examiner, exam.secondExaminer ?? ""]) ?? []),
  ].filter(Boolean))].sort();
  const issue = constraintsError(config);
  const invalidBlocks = config.blocks.some((block) => !dates.includes(block.date) ||
    (!!block.slotId && !config.slots.some((slot) => slot.id === block.slotId)) || (block.kind !== "date" && !block.target));

  return <Dialog open onOpenChange={onClose}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader><DialogTitle>{t("Edit constraints")}</DialogTitle>
        <DialogDescription>{termLabel(cycle.term, cycle.year)} · {t("Changes take effect in the next proposal.")}</DialogDescription></DialogHeader>
      <form className="grid gap-4" onSubmit={async (e) => {
        e.preventDefault();
        if (!issue && !invalidBlocks) { try { await update(sourceCycle, config); onClose(); } catch { /* Global error retains the form. */ } }
      }}>
        <PeriodFields periods={config.periods} onChange={(periods) => setConfig({ ...config, periods })} />
        <fieldset className="flex flex-wrap gap-2">
          <legend className="mb-2 text-sm font-medium">{t("Available weekdays")}</legend>
          {WEEKDAY_OPTIONS.map(({ value, label }) => <label key={value} className="flex gap-1 rounded-md border px-2 py-1 text-sm">
            <input type="checkbox" checked={config.weekdays.includes(value)} onChange={(e) => setConfig({
              ...config, weekdays: e.target.checked ? [...config.weekdays, value] : config.weekdays.filter((day) => day !== value),
            })} />{t(label)}
          </label>)}
        </fieldset>
        <SlotFields slots={config.slots} onChange={(slots) => setConfig({ ...config, slots })} />
        <fieldset className="grid gap-1">
          <Field label={t("Daily exam target per programme (S05)")}>
            <Input className="max-w-28" type="number" min="1" step="1" value={dailyProgrammeTarget(config) || ""}
              onChange={(e) => setConfig({ ...config, dailyProgrammeTarget: Number(e.target.value) })} />
          </Field>
          <p className="text-sm text-muted-foreground">{t("Generation tries to stay at or below this target. Exceeding it raises a warning.")}</p>
        </fieldset>
        <fieldset className="grid gap-3">
          <legend className="mb-2 text-sm font-medium">{t("Holidays, reservations and availability exceptions")}</legend>
          {config.blocks.map((block, index) => {
            const edit = (patch: Partial<typeof block>) => setConfig({
              ...config, blocks: config.blocks.map((item) => block.id === item.id ? { ...item, ...patch } : item),
            });
            return <div key={block.id} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-2">
              <Field label={t("Applies to")}><Select value={block.kind} onChange={(e) => edit({ kind: e.target.value as typeof block.kind, target: "" })}>
                <option value="date">{t("All resources")}</option><option value="room">{t("Room reservation / unavailability")}</option><option value="examiner">{t("An examiner")}</option>
              </Select></Field>
              <Field label={t("Date")}><Input type="date" value={block.date} onChange={(e) => edit({ date: e.target.value })} /></Field>
              <Field label={t("Time slot")}><Select value={block.slotId} onChange={(e) => edit({ slotId: e.target.value })}>
                <option value="">{t("All day")}</option>{config.slots.map((slot) => <option value={slot.id} key={slot.id}>{slot.start}–{slot.end}</option>)}
              </Select></Field>
              {block.kind === "room" && <Field label={t("Reserved or unavailable room")}><Select value={block.target} onChange={(e) => edit({ target: e.target.value })}>
                <option value="">{t("Choose room")}</option>{reference.rooms.map((room) => <option key={room.code} value={room.code}>{room.name}</option>)}
              </Select></Field>}
              {block.kind === "room" && <Field label={t("Reservation reason (optional)")}>
                <Input value={block.reason ?? ""} placeholder={t("External exam or event")} onChange={(e) => edit({ reason: e.target.value })} />
              </Field>}
              {block.kind === "examiner" && <Field label={t("Unavailable examiner")}><Input list={`examiners-${block.id}`} value={block.target} onChange={(e) => edit({ target: e.target.value })} />
                <datalist id={`examiners-${block.id}`}>{examinerNames.map((name) => <option key={name} value={name} />)}</datalist>
              </Field>}
              <Button type="button" variant="ghost" className="justify-self-start" onClick={() => setConfig({
                ...config, blocks: config.blocks.filter((item) => item.id !== block.id),
              })}>{t("Remove exception")} {index + 1}</Button>
            </div>;
          })}
          <Button type="button" variant="outline" size="sm" className="justify-self-start" disabled={!dates.length}
            onClick={() => setConfig({ ...config, blocks: [...config.blocks, {
              id: crypto.randomUUID(), date: dates[0], kind: "date", slotId: "", target: "",
            }] })}><Plus /> {t("Add exception")}</Button>
        </fieldset>
        <details className="rounded-md border p-3 text-sm">
          <summary className="cursor-pointer font-medium">{t("Preview examination dates and slots")}</summary>
          <ul className="mt-2 grid max-h-40 gap-1 overflow-y-auto text-muted-foreground">
            {dates.map((date) => {
              const available = config.slots.filter((slot) => !config.blocks.some((block) =>
                block.date === date && block.kind === "date" && (!block.slotId || block.slotId === slot.id),
              ));
              return <li key={date}>{formatDisplayDateWithWeekday(date, language)} · {
                available.map((slot) => `${slot.start}–${slot.end}`).join(", ") || t("Unavailable")
              }</li>;
            })}
          </ul>
        </details>
        {issue && <Notice error>{t(issue)}</Notice>}
        {invalidBlocks && <Notice error>{t("Each exception needs a valid date, slot and target.")}</Notice>}
        <DialogFooter><Button type="submit" disabled={busy || !!issue || invalidBlocks}>{t("Save constraints")}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
