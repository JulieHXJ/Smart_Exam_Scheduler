import { Link } from "react-router-dom";
import { useAuth } from "@/features/auth/store";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useI18n } from "@/features/language/language";
import { Field, Select } from "./fields";
import { type Cycle, type ExamEvent, type Proposal } from "./model";
import { registrationCatalog } from "./registration-review";
import { useWorkspace } from "./store";

export function RegistrationReview({ cycle, proposal, onInspect }: {
  cycle: Cycle;
  proposal?: Proposal;
  onInspect: (event: ExamEvent, number: number) => void;
}) {
  const { t } = useI18n();
  const reference = useWorkspace((state) => state.reference);
  const canonicalCodes = useWorkspace(s => s.canonicalCodes);
  const canEdit = useAuth(s => s.user?.role === "admin");
  const decide = useWorkspace((state) => state.setRegistrationDecision);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const catalog = registrationCatalog(reference, canonicalCodes);
  const events = new Map(proposal?.events.map((event) => [event.code, event]));
  const placed = new Map<string, number>();
  for (const sitting of proposal?.sittings ?? []) {
    placed.set(sitting.code, (placed.get(sitting.code) ?? 0) + 1);
  }
  const rows = Object.entries(cycle.registrations ?? {}).flatMap(([code, students]) => {
    const match = catalog.get(code);
    const eventCode = match?.eventCode ?? code;
    const event = events.get(eventCode);
    const decision = cycle.registrationDecisions?.[eventCode];
    const exams = match?.exams ?? [];
    const titles = [...new Set(exams.map((exam) => exam.title))].join(" / ");
    const programs = [...new Set(exams.map((exam) => exam.program))].filter(Boolean).join(", ");
    const schedulable = exams.some((exam) => exam.format !== "other");
    const unmatched = !match && !decision?.exam && !event?.manual;
    const imported = cycle.registrationDetails?.[code];
    return [{
      code, eventCode, event, decision, students, schedulable, unmatched,
      title: titles || decision?.exam?.title || event?.title || imported?.titles.join(" / ") || "",
      programs: programs || event?.programs.join(", ") || imported?.programmes.join(", ") || "",
    }];
  }).sort((a, b) => Number(a.unmatched) - Number(b.unmatched) || a.code.localeCompare(b.code, undefined, { numeric: true }));

  const pending = rows.filter((row) => row.unmatched && row.decision?.included !== false).length;
  const needle = query.trim().toLowerCase();
  const visible = rows.filter((row) => {
    const ignored = row.decision?.included === false;
    return (filter === "all" || (filter === "unmatched" && row.unmatched && !ignored) ||
      (filter === "ignored" && ignored)) &&
      [row.code, row.eventCode, row.title, row.programs].some((value) => value.toLowerCase().includes(needle));
  });

  if (!cycle.registrations) return null;
  return <details className="min-w-0 rounded-xl border bg-card p-4">
    <summary className="cursor-pointer font-medium">
      {t("Registration review · {count} exam codes", { count: rows.length })}
      {pending > 0 && <span className="ml-2 text-sm font-normal text-muted-foreground">{t("{count} unmatched codes", { count: pending })}</span>}
    </summary>
    <div className="mt-4 grid min-w-0 gap-3">
      <p className="text-sm text-muted-foreground">{t("Compare the current import with the selected proposal. Generate a new draft to apply registration decisions. For shared exams, a decision applies to all linked codes.")}</p>
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t("Search registrations")}><Input value={query} onChange={(e) => setQuery(e.target.value)} /></Field>
        <Field label={t("Registration filter")}><Select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="all">{t("All registrations")}</option>
          <option value="unmatched">{t("Unmatched exams")}</option>
          <option value="ignored">{t("Ignored registrations")}</option>
        </Select></Field>
      </div>
      <div className="max-h-96 overflow-auto rounded-md border">
        <Table>
          <TableHeader><TableRow>
            <TableHead>{t("Exam number")}</TableHead>
            <TableHead>{t("Exam title")}</TableHead>
            <TableHead>{t("Programme")}</TableHead>
            <TableHead className="text-right">{t("Imported students")}</TableHead>
            <TableHead className="text-right">{t("Proposal students")}</TableHead>
            <TableHead>{t("Proposal status")}</TableHead>
            <TableHead>{t("Actions")}</TableHead>
          </TableRow></TableHeader>
          <TableBody>{visible.map(({ code, eventCode, title, programs, students, event, decision, unmatched, schedulable }) => {
            const count = placed.get(eventCode) ?? 0;
            const ignored = decision?.included === false;
            const status = !event ? t("Not in selected proposal") : event.excluded ? t("Excluded") :
              t("{placed} of {total} sittings placed", { placed: count, total: event.sittings });
            return <TableRow key={code}>
              <TableCell>{code}{eventCode !== code && <span className="block text-xs text-muted-foreground">→ {eventCode}</span>}</TableCell>
              <TableCell className="whitespace-normal">{event ?
                <Button variant="link" className="h-auto whitespace-normal p-0 text-left" onClick={() => onInspect(event, 1)}>{title || event.title}</Button> :
                title || "—"}</TableCell>
              <TableCell>{programs || "—"}</TableCell>
              <TableCell className="text-right tabular-nums">{students}</TableCell>
              <TableCell className="text-right tabular-nums">{event?.students ?? "—"}</TableCell>
              <TableCell>{status}{unmatched && <span className="block text-xs text-muted-foreground">{t("Unmatched exam number")}</span>}{ignored && <span className="block text-xs text-muted-foreground">{t("Ignored for next draft")}</span>}{decision?.included && (schedulable || decision.exam || event?.manual) && (!event || event.excluded) &&
                <span className="block text-xs text-muted-foreground">{t("Include in next draft")}</span>}</TableCell>
              <TableCell><div className="flex gap-2">
                {!ignored && <Button variant="outline" size="sm" disabled={!canEdit || cycle.archived} onClick={() => void decide(cycle, eventCode, { ...decision, included: false }).catch(() => {})}>{t("Ignore")}</Button>}
                {(unmatched || decision?.included !== true) && (unmatched || (!event && schedulable) || event?.excluded || ignored) &&
                  (unmatched || schedulable || event?.manual || decision?.exam) &&
                  (unmatched ? <Button asChild size="sm" variant="outline"><Link to={`/reference-data?view=exams&add=1&code=${encodeURIComponent(code)}&title=${encodeURIComponent(title)}`}>{t("Open reference data")}</Link></Button>
                  : <Button variant="outline" size="sm" disabled={!canEdit || cycle.archived} onClick={() => void decide(cycle, eventCode, { ...decision, included: true }).catch(() => {})}>{t("Include in schedule")}</Button>)}
                {ignored && (unmatched || (!schedulable && !event?.manual && !decision?.exam)) && <Button variant="ghost" size="sm" disabled={!canEdit || cycle.archived} onClick={() => void decide(cycle, eventCode, { included: true }).catch(() => {})}>{t("Undo ignore")}</Button>}
              </div></TableCell>
            </TableRow>;
          })}
          {!visible.length && <TableRow><TableCell colSpan={7}>{t("No registrations match this view.")}</TableCell></TableRow>}
          </TableBody>
        </Table>
      </div>
    </div>

  </details>;
}
