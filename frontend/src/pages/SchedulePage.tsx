import { useI18n } from "@/features/language/language";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { ExamDetails } from "@/features/workspace/ExamDetails";
import { ProposalCalendar } from "@/features/workspace/ProposalCalendar";
import { Field, Notice, Select } from "@/features/workspace/fields";
import { termLabel } from "@/features/workspace/model";
import { useWorkspace } from "@/features/workspace/store";

export function SchedulePage() {
  const { language, t } = useI18n();
  const { cycleId, proposalId } = useParams();
  const navigate = useNavigate();
  const [detail, setDetail] = useState<{ proposalId: string; code: string; number: number }>();
  const cycles = useWorkspace((state) => state.cycles);
  const confirmed = cycles.filter((cycle) => cycle.proposals.some((proposal) => proposal.confirmedAt));
  const recent = confirmed.flatMap((cycle) => cycle.proposals.filter((proposal) => proposal.confirmedAt)
    .map((proposal) => ({ cycle, proposal }))).sort((a, b) => b.proposal.confirmedAt!.localeCompare(a.proposal.confirmedAt!));
  const cycle = confirmed.find((entry) => entry.id === cycleId) ?? recent[0]?.cycle;
  const versions = recent.filter((entry) => entry.cycle.id === cycle?.id).map((entry) => entry.proposal);
  const proposal = versions.find((entry) => entry.id === proposalId) ?? versions[0];
  const event = proposal?.id === detail?.proposalId ? proposal?.events.find((entry) => entry.code === detail?.code) : undefined;

  return <div className="grid min-w-0 gap-5">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div><h1 className="text-3xl font-medium tracking-tight">{t("Schedule")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("Confirmed examination schedules by semester.")}</p></div>
      {cycle && proposal && <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline"><Link to={`/planning/${cycle.id}?proposal=${proposal.id}`}>{t("Open in Planning")}</Link></Button>

      </div>}
    </header>
    {cycle && proposal ? <>
      <div className="flex flex-wrap gap-3 rounded-xl border bg-card p-4">
        <div className="min-w-36"><Field label={t("Semester")}><Select value={cycle.id} onChange={(e) => {
          const next = recent.find((entry) => entry.cycle.id === e.target.value);
          if (next) void navigate(`/schedule/${next.cycle.id}/${next.proposal.id}`);
        }}>{confirmed.map((entry) => <option key={entry.id} value={entry.id}>{termLabel(entry.term, entry.year)}</option>)}</Select></Field></div>
        <div className="min-w-48"><Field label={t("Confirmed version")}><Select value={proposal.id}
          onChange={(e) => void navigate(`/schedule/${cycle.id}/${e.target.value}`)}>
          {versions.map((entry) => <option key={entry.id} value={entry.id}>v{entry.version} · {new Date(entry.confirmedAt!).toLocaleDateString(language)}</option>)}
        </Select></Field></div>
      </div>
      {proposal.registrationSource?.historical && <Notice>
        {t("This schedule uses historical test data · {term}", { term: proposal.registrationSource.term ?? t("Source semester unknown") })}
      </Notice>}
      <ProposalCalendar key={proposal.id} proposal={proposal} onInspect={(entry, number) => setDetail({ proposalId: proposal.id, code: entry.code, number })} />
      {detail && event && <ExamDetails key={`${detail.code}-${detail.number}`} event={event} sittingNumber={detail.number}
        cycle={cycle} proposal={proposal} onClose={() => setDetail(undefined)} />}
    </> : <Notice>{t("Confirmed schedules will appear here after you confirm a proposal in Planning.")}</Notice>}

  </div>;
}
