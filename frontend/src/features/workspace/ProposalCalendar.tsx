import { useI18n } from "@/features/language/language";
import { useState } from "react";
import { format, parseISO, startOfWeek } from "date-fns";
import { de } from "date-fns/locale/de";
import { ChevronLeft, ChevronRight, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Notice } from "./fields";
import { sittingRoomLabel, sittingRuleLabels, sittingKey, type ExamEvent, type Proposal, type Sitting } from "./model";
import { examDates } from "./presentation";
import type { Issue } from "./api";

export function ProposalCalendar({ proposal, onInspect, changed, issues = [] }: {
  issues?: Issue[];
  proposal: Proposal;
  changed?: Set<string>;
  onInspect: (exam: ExamEvent, sitting: number) => void;
}) {
  const { language, t } = useI18n();
  const locale = language === "de" ? de : undefined;
  const [weekIndex, setWeekIndex] = useState(0);
  const days = examDates(proposal.constraints);
  const weeks = new Map<string, string[]>();
  for (const day of days) {
    const monday = format(startOfWeek(parseISO(day), { weekStartsOn: 1 }), "yyyy-MM-dd");
    weeks.set(monday, [...(weeks.get(monday) ?? []), day]);
  }
  const dateGroups = [...weeks.values()];
  const index = Math.min(weekIndex, Math.max(0, dateGroups.length - 1));
  const visibleDays = dateGroups[index] ?? [];
  const slots = [...proposal.constraints.slots].sort((a, b) => a.start.localeCompare(b.start));

  return <section aria-label={t("Proposal calendar")} className="min-w-0 overflow-hidden rounded-xl border bg-card">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b p-4">
      <h2 className="font-medium">{t("Exam calendar")}</h2>
      {visibleDays.length > 0 && <div className="flex items-center gap-2">
        <Button variant="outline" size="icon-sm" aria-label={t("Previous week")} disabled={index === 0} onClick={() => setWeekIndex(index - 1)}><ChevronLeft /></Button>
        <span className="min-w-28 text-center text-sm font-medium">
          {format(parseISO(visibleDays[0]), "dd MMM", { locale })} – {format(parseISO(visibleDays.at(-1)!), "dd MMM", { locale })}
        </span>
        <Button variant="outline" size="icon-sm" aria-label={t("Next week")} disabled={index >= dateGroups.length - 1} onClick={() => setWeekIndex(index + 1)}><ChevronRight /></Button>
      </div>}
    </div>
    {visibleDays.length ? <div className="overflow-x-auto">
      <div className="grid divide-y" style={{ gridTemplateColumns: `5.25rem repeat(${visibleDays.length}, minmax(9rem, 1fr))` }}>
        <div className="px-2 py-3 text-xs text-muted-foreground">{t("Time")}</div>
        {visibleDays.map((date) => <div key={date} className="border-l px-3 py-2.5">
          <p className="text-xs text-muted-foreground">{format(parseISO(date), "EEE", { locale })}</p>
          <p className="text-sm font-medium tabular-nums">{format(parseISO(date), "dd MMM", { locale })}</p>
        </div>)}
        {slots.map((slot) => [
          <div key={slot.id} className="px-2 py-3 text-xs font-medium tabular-nums text-muted-foreground">{slot.start}<br />{slot.end}</div>,
          ...visibleDays.map((date) => {
            const entries = proposal.sittings.filter((item) => item.date === date && item.slotId === slot.id);
            const closed = proposal.constraints.blocks.some((block) => block.date === date && block.kind === "date" && (!block.slotId || block.slotId === slot.id));
            const reservations = proposal.constraints.blocks.filter((block) =>
              block.date === date && block.kind === "room" && (!block.slotId || block.slotId === slot.id),
            );
            return <div key={`${slot.id}-${date}`} className={cn("grid min-h-24 content-start gap-1.5 border-l p-1.5", closed && "bg-muted/60")}>
              {closed && <p className="px-1 py-1 text-xs text-muted-foreground">{t("Unavailable")}</p>}
              {reservations.map((block) => <p key={block.id} className="px-1 text-xs text-muted-foreground">
                {t("{room} reserved", { room: block.target })}{block.reason ? ` · ${block.reason}` : ""}
              </p>)}
              {entries.map((sitting) => <CalendarExam key={`${sitting.code}-${sitting.number}`} proposal={proposal} sitting={sitting} onInspect={onInspect} issues={issues} changed={changed?.has(sittingKey(sitting))} />)}
            </div>;
          }),
        ])}
      </div>
    </div> : <div className="p-4"><Notice>{t("No examination days are available.")}</Notice></div>}
  </section>;
}

function CalendarExam({ proposal, sitting, onInspect, changed, issues }: {
  issues: Issue[]; proposal: Proposal; sitting: Sitting; changed?: boolean; onInspect: (event: ExamEvent, number: number) => void;
}) {
  const { t } = useI18n();
  const event = proposal.events.find((item) => item.code === sitting.code);
  if (!event) return null;
  const hasIssue = issues.some(issue => issue.severity === "error" && issue.sittingKeys.includes(sittingKey(sitting)));
  const labels = sittingRuleLabels(event.sittingRules?.[sitting.number], t);
  return <button type="button" onClick={() => onInspect(event, sitting.number)}
    className={cn("relative grid gap-1 rounded-md border bg-card py-2 pr-2 pl-3 text-left text-xs transition-colors before:absolute before:inset-y-2 before:left-1 before:w-0.5 before:rounded-full before:bg-border hover:bg-hover active:bg-pressed focus-visible:ring-2 focus-visible:ring-ring",
      changed && "ring-2 ring-brand before:bg-brand",
      hasIssue && "border-destructive/40 bg-destructive/5 before:bg-destructive hover:bg-destructive/10",
    )}>
    <span className="flex items-start gap-1 font-medium">
      {hasIssue && <TriangleAlert className="size-3 shrink-0 text-destructive" />}
      {event.title}{event.sittings > 1 ? ` · ${sitting.number}/${event.sittings}` : ""}
    </span>
    <span className="text-muted-foreground">{sittingRoomLabel(proposal, sitting)} · {event.duration} min</span>
    {labels.map((label) => <span key={String(label)} className="font-medium">{label}</span>)}
    {changed && <span className="font-medium">{t("Changed")}</span>}
  </button>;
}
