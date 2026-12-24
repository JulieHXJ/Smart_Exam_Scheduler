import { useI18n } from "@/features/language/language";
import { useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, CalendarCheck, CalendarCog, Check, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CreateCycleDialog } from "@/features/workspace/CycleDialogs";
import { Notice, Select } from "@/features/workspace/fields";
import { IMPORT_LABELS } from "@/features/workspace/import-data";
import { termLabel, type Cycle } from "@/features/workspace/model";
import { STAGES, cycleOverview, recentActivity, type Activity, type Overview } from "@/features/workspace/overview";
import { useWorkspace } from "@/features/workspace/store";

type Translate = ReturnType<typeof useI18n>["t"];
const LIST_LIMIT = 4;

/** "1 conflict" or "3 conflicts": the translations have no plural rules, so each form is its own message. */
function plural(t: Translate, count: number, one: string, other: string) {
  return count === 1 ? t(one) : t(other, { count });
}

export function HomePage() {
  const { t, language } = useI18n();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const cycles = useWorkspace((state) => state.cycles);
  const reference = useWorkspace((state) => state.reference);
  const referenceRevision = useWorkspace((state) => state.referenceRevision);
  const imports = useWorkspace((state) => state.imports);
  const cycle = cycles.find((entry) => entry.id === params.get("cycle")) ?? cycles.at(-1);
  const overview = cycle && cycleOverview(cycle, reference, referenceRevision);
  const activity = recentActivity(cycles, imports);
  const locale = language === "de" ? "de-DE" : "en-GB";
  const today = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date());
  const term = cycle && termLabel(cycle.term, cycle.year);
  const setupDone = !!overview && overview.stage > 0;

  return <div className="grid gap-6">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="grid gap-1">
        <p className="text-sm text-muted-foreground">{today}</p>
        <h1 className="text-3xl font-medium tracking-tight">{term ?? t("Home")}</h1>
        <p className="text-sm text-muted-foreground">{term
          ? t("Where the exam schedule for {term} stands today.", { term })
          : t("Create a planning cycle to start a schedule.")}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {overview && <span className={cn("inline-flex items-center gap-1.5 text-sm", setupDone ? "text-teal-ink" : "text-amber-ink")}>
          {setupDone ? <Check className="size-4" aria-hidden="true" /> : <span className="size-1.5 rounded-full bg-amber" aria-hidden="true" />}
          {setupDone ? t("Term setup complete") : t("Term setup incomplete")}
        </span>}
        {cycles.length > 1 && cycle && <Select aria-label={t("Planning cycle")} className="w-36" value={cycle.id}
          onChange={(e) => setParams({ cycle: e.target.value })}>
          {[...cycles].reverse().map((item) => <option key={item.id} value={item.id}>{termLabel(item.term, item.year)}</option>)}
        </Select>}
      </div>
    </header>

    <Workflow cycle={cycle} overview={overview} onCreate={() => setCreating(true)} t={t} />

    {cycle && overview?.proposal && <>
      <Stats overview={overview} t={t} />
      <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
        <Conflicts cycle={cycle} overview={overview} t={t} />
        <Pending cycle={cycle} overview={overview} t={t} />
      </div>
    </>}
    {cycle && overview && !overview.proposal && overview.stage === 1 && <Notice>
      {t("No draft yet. Generate a schedule on Planning to see placements and conflicts here.")}
    </Notice>}

    <section className="grid gap-3" aria-labelledby="activity">
      <h2 id="activity" className="text-lg font-medium">{t("Latest changes")}</h2>
      {activity.length ? <ul className="grid gap-x-6 gap-y-4 sm:grid-cols-3">
        {activity.map((entry, index) => <ActivityItem key={index} entry={entry} locale={locale} t={t} />)}
      </ul> : <p className="text-sm text-muted-foreground">{t("Imports and schedule versions will be listed here.")}</p>}
    </section>

    <CreateCycleDialog open={creating} onClose={() => setCreating(false)} />
  </div>;
}

function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cn("rounded-xl border bg-card p-5", className)}>{children}</section>;
}

/** The next action for the current stage; every one of them opens the screen where it is done. */
function nextAction(cycle: Cycle | undefined, overview: Overview | undefined, t: Translate) {
  const planning = cycle && `/planning/${cycle.id}${overview?.proposal ? `?proposal=${overview.proposal.id}` : ""}`;
  if (!cycle || !overview) return null;
  switch (overview.stage) {
    case 0: return overview.setupProblem === "constraints"
      ? { label: t("Edit constraints"), to: planning! } : { label: t("Import data"), to: "/reference-data" };
    case 1: return { label: overview.stale ? t("Generate a new draft") : t("Generate schedule"), to: planning! };
    case 2: return overview.conflicts.length
      ? { label: plural(t, overview.conflicts.length, "Resolve 1 conflict", "Resolve {count} conflicts"), to: planning! }
      : { label: plural(t, overview.pending.length, "Place 1 exam", "Place {count} exams"), to: planning! };
    case 3: return { label: t("Confirm schedule"), to: planning! };
    default: return { label: t("View schedule"), to: `/schedule/${cycle.id}/${overview.proposal!.id}` };
  }
}

function Workflow({ cycle, overview, onCreate, t }: { cycle?: Cycle; overview?: Overview; onCreate: () => void; t: Translate }) {
  const stage = overview?.stage ?? 0;
  const action = nextAction(cycle, overview, t);
  const detail = !cycle ? t("Start with a planning cycle: its term, exam days and time slots.")
    : overview?.setupProblem === "exams" ? t("Import the study plans to fill the exam list.")
      : overview?.setupProblem === "rooms" ? t("Import the room list before generating a schedule.")
        : overview?.setupProblem === "constraints" ? t("Set the exam period, weekdays and time slots for this cycle.")
          : overview?.stale ? t("Planning inputs changed after the last draft.")
            : stage === STAGES.length ? t("Version {version} is confirmed.", { version: overview!.proposal!.version })
              : overview?.proposal ? t("Draft version {version}", { version: overview.proposal.version }) : t("No draft yet");
  return <Card className="grid gap-5 p-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="grid gap-1">
        <h2 className="text-lg font-medium">{t("Schedule preparation")}</h2>
        <p className="text-sm text-muted-foreground">{detail}</p>
      </div>
      {action ? <Button asChild><Link to={action.to}>{action.label} <ArrowRight /></Link></Button>
        : <Button onClick={onCreate}>{t("New planning cycle")} <ArrowRight /></Button>}
    </div>
    <ol className="grid grid-cols-2 gap-x-4 gap-y-5 md:grid-cols-4" aria-label={t("Schedule preparation")}>
      {STAGES.map((label, index) => {
        const done = index < stage;
        const current = index === stage;
        return <li key={label} aria-current={current ? "step" : undefined}
          className={cn("flex items-center gap-3 border-t-2 pt-3", done || current ? "border-brand" : "border-border")}>
          <span className={cn("grid size-6 shrink-0 place-items-center rounded-full border text-xs tabular-nums",
            done ? "border-foreground bg-foreground text-background" : current ? "border-brand text-brand-ink" : "text-muted-foreground")}>
            {done ? <Check className="size-3.5" aria-hidden="true" /> : index + 1}
          </span>
          <span className="grid">
            <span className="text-xs text-muted-foreground">{t("Step {number}", { number: index + 1 })}</span>
            <span className={cn("text-sm font-medium", current && "text-brand-ink", !done && !current && "text-muted-foreground")}>{t(label)}</span>
          </span>
        </li>;
      })}
    </ol>
  </Card>;
}

function Progress({ value, total }: { value: number; total: number }) {
  const percent = total ? Math.round((value / total) * 100) : 0;
  return <div className="flex items-center gap-3">
    <div className="h-1 flex-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-foreground" style={{ width: `${percent}%` }} />
    </div>
    <span className="w-9 text-right text-xs text-muted-foreground tabular-nums">{percent}%</span>
  </div>;
}

function Stat({ label, value, total, children }: { label: string; value: number; total?: number; children: ReactNode }) {
  return <Card className="grid content-start gap-3">
    <h3 className="text-sm text-muted-foreground">{label}</h3>
    <p className="flex items-baseline gap-1.5 tabular-nums">
      <span className="text-3xl font-medium tracking-tight">{value}</span>
      {total !== undefined && <span className="text-sm text-muted-foreground">/ {total}</span>}
    </p>
    {children}
  </Card>;
}

function Stats({ overview, t }: { overview: Overview; t: Translate }) {
  const { conflicts, dailyLoad, pending, unverified } = overview;
  const awaiting = pending.length ? plural(t, pending.length, "1 awaiting placement", "{count} awaiting placement") : "";
  return <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
    <Stat label={t("Exams in scope")} value={overview.examsInScope} total={overview.examsTotal}>
      <Progress value={overview.examsInScope} total={overview.examsTotal} />
    </Stat>
    <Stat label={t("Sittings placed")} value={overview.sittingsPlaced} total={overview.sittingsNeeded}>
      <Progress value={overview.sittingsPlaced} total={overview.sittingsNeeded} />
      {awaiting && <p className="text-sm text-muted-foreground">{awaiting}</p>}
    </Stat>
    <Stat label={t("Open conflicts")} value={conflicts.length}>
      <p className={cn("text-sm", conflicts.length ? "text-destructive" : "text-muted-foreground")}>
        {[conflicts.length ? t("Action needed") : t("None"), dailyLoad.length > 0 && plural(t, dailyLoad.length, "1 warning", "{count} warnings")]
          .filter(Boolean).join(" · ")}
      </p>
    </Stat>
    <Stat label={t("Data to verify")} value={unverified.length}>
      <p className="text-sm text-muted-foreground">{unverified.length
        ? t("Exams missing attendance or examiner")
        : t("Attendance and examiners complete")}</p>
    </Stat>
  </div>;
}

function Severity({ tone, children }: { tone: "conflict" | "warning"; children: ReactNode }) {
  return <span className={cn("w-fit rounded-md px-1.5 py-0.5 text-xs font-medium",
    tone === "conflict" ? "bg-destructive/10 text-destructive" : "bg-amber-soft text-amber-ink")}>{children}</span>;
}

function AttentionRow({ tone, label, title, meta, to, action }: {
  tone: "conflict" | "warning"; label: string; title: string; meta: string; to: string; action: string;
}) {
  return <li className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
    <div className="grid min-w-0 gap-1">
      <Severity tone={tone}>{label}</Severity>
      <p className="text-sm font-medium">{title}</p>
      <p className="truncate text-xs text-muted-foreground">{meta}</p>
    </div>
    <Button asChild size="sm" variant="outline"><Link to={to}>{action}</Link></Button>
  </li>;
}

function PanelHeader({ id, title, count, to, t }: { id: string; title: string; count: number; to: string; t: Translate }) {
  return <div className="flex items-baseline justify-between gap-3">
    <h2 id={id} className="text-lg font-medium">{title} <span className="text-sm font-normal text-muted-foreground tabular-nums">{count}</span></h2>
    {count > LIST_LIMIT && <Link to={to} className="inline-flex items-center gap-1 text-sm font-medium underline-offset-4 hover:underline">
      {t("View all")} <ArrowRight className="size-3.5" aria-hidden="true" />
    </Link>}
  </div>;
}

function Conflicts({ cycle, overview, t }: { cycle: Cycle; overview: Overview; t: Translate }) {
  const proposal = overview.proposal!;
  const planning = `/planning/${cycle.id}?proposal=${proposal.id}`;
  const slot = (id: string) => proposal.constraints.slots.find((entry) => entry.id === id);
  const rows = [
    ...overview.conflicts.map(({ sitting, event, problems }) => {
      const time = slot(sitting.slotId);
      return <AttentionRow key={`c-${sitting.code}-${sitting.number}`} tone="conflict" label={t("Conflict")}
        title={t(problems[0]) + (problems.length > 1 ? ` · ${t("{count} more", { count: problems.length - 1 })}` : "")}
        meta={[event?.title ?? sitting.code, sitting.date, time && `${time.start}–${time.end}`, sitting.room].filter(Boolean).join(" · ")}
        to={`${planning}&exam=${encodeURIComponent(sitting.code)}&sitting=${sitting.number}`} action={t("Fix")} />;
    }),
    ...overview.dailyLoad.map(({ date, program, codes }) => <AttentionRow key={`w-${date}-${program}`} tone="warning" label={t("Warning")}
      title={t("{program} has {count} exams on {date}", { program, count: codes.length, date })}
      meta={codes.map((code) => proposal.events.find((event) => event.code === code)?.title ?? code).join(" · ")}
      to={planning} action={t("Review")} />),
  ];
  return <Card className="grid gap-4" >
    <PanelHeader id="conflicts" title={t("Open conflicts")} count={rows.length} to={planning} t={t} />
    {rows.length ? <ul className="divide-y">{rows.slice(0, LIST_LIMIT)}</ul>
      : <p className="text-sm text-muted-foreground">{t("No conflicts or warnings in version {version}.", { version: proposal.version })}</p>}
  </Card>;
}

function Pending({ cycle, overview, t }: { cycle: Cycle; overview: Overview; t: Translate }) {
  const planning = `/planning/${cycle.id}?proposal=${overview.proposal!.id}`;
  return <Card className="grid gap-4">
    <PanelHeader id="pending" title={t("Awaiting placement")} count={overview.pending.length} to={planning} t={t} />
    {overview.pending.length ? <ul className="divide-y">
      {overview.pending.slice(0, LIST_LIMIT).map(({ event, next, reason }) => <li key={event.code}
        className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
        <div className="grid min-w-0 gap-1">
          <p className="text-sm font-medium">{event.title}</p>
          <p className="truncate text-xs text-muted-foreground">{[t(reason),
            event.students !== null && t("{count} students", { count: event.students })].filter(Boolean).join(" · ")}</p>
        </div>
        <Button asChild size="sm" variant="outline">
          <Link to={`${planning}&exam=${encodeURIComponent(event.code)}&sitting=${next}`}>{t("Place")}</Link>
        </Button>
      </li>)}
    </ul> : <p className="text-sm text-muted-foreground">{t("Every exam in scope has a place.")}</p>}
  </Card>;
}

function ActivityItem({ entry, locale, t }: { entry: Activity; locale: string; t: Translate }) {
  const Icon = entry.kind === "import" ? Upload : entry.kind === "draft" ? CalendarCog : CalendarCheck;
  const title = entry.kind === "import" ? entry.record.file
    : entry.kind === "draft" ? t("Draft v{version} generated", { version: entry.proposal.version })
      : t("Schedule v{version} confirmed", { version: entry.proposal.version });
  const detail = entry.kind === "import"
    ? [t(IMPORT_LABELS[entry.record.kind]), t("{count} rows", { count: entry.record.count }), entry.record.undone && t("Undone")]
    : [termLabel(entry.cycle.term, entry.cycle.year)];
  return <li className="flex min-w-0 gap-3">
    <span className="grid size-8 shrink-0 place-items-center rounded-full border text-muted-foreground"><Icon className="size-4" aria-hidden="true" /></span>
    <div className="grid min-w-0 gap-0.5">
      <p className="truncate text-sm font-medium">{title}</p>
      <p className="truncate text-xs text-muted-foreground">{[...detail, when(entry.date, locale)].filter(Boolean).join(" · ")}</p>
    </div>
  </li>;
}

/** "24 min ago" within the last day, otherwise the date and time. */
function when(date: string, locale: string) {
  const minutes = Math.round((Date.now() - new Date(date).getTime()) / 60000);
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (minutes < 60) return relative.format(-Math.max(minutes, 0), "minute");
  if (minutes < 24 * 60) return relative.format(-Math.round(minutes / 60), "hour");
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(date));
}
