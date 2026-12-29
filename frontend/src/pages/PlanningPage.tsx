import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CalendarCheck, CalendarCog, SlidersHorizontal, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/features/language/language';
import { useAuth } from '@/features/auth/store';
import { ConstraintsDialog } from '@/features/workspace/CycleDialogs';
import { ExamDetails } from '@/features/workspace/ExamDetails';
import { ImportDialog } from '@/features/workspace/ImportDialog';
import { RegistrationReview } from '@/features/workspace/RegistrationReview';
import { ProposalCalendar } from '@/features/workspace/ProposalCalendar';
import { Field, Notice, Select } from '@/features/workspace/fields';
import { sittingKey, termLabel, type Cycle, type ExamEvent } from '@/features/workspace/model';
import { issueText, pendingLabels } from '@/features/workspace/feedback';
import type { Generated } from '@/features/workspace/api';
import { useWorkspace } from '@/features/workspace/store';

export function PlanningPage() {
  const { t } = useI18n();
  const { cycleId } = useParams();
  const cycles = useWorkspace(s => s.cycles);
  const cycle = cycles.find(item => item.id === cycleId);
  if (!cycle) {
    const active = cycles.filter(item => !item.archived);
    if (active.length) return <Navigate to={`/planning/${active.at(-1)!.id}`} replace />;
    return <Notice>{t('Create a cycle using “New planning cycle” in the sidebar to open its proposal calendar.')}</Notice>;
  }
  return <PlanningWorkspace key={cycle.id} cycle={cycle} cycles={cycles} />;
}
function PlanningWorkspace({ cycle, cycles }: { cycle: Cycle; cycles: Cycle[] }) {
  const { t } = useI18n(), navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [dialog, setDialog] = useState<'registration' | 'constraints' | null>(null);
  const [detail, setDetail] = useState<{ code: string; number: number }>();
  const [changes, setChanges] = useState<Generated['changes']>();
  const workspace = useWorkspace();
  const admin = useAuth(s => s.user?.role === 'admin');
  const canEdit = admin && !cycle.archived && !workspace.needsReload && !workspace.busy;
  const proposal = cycle.proposals.find(p => p.id === params.get('proposal')) ?? cycle.proposals.at(-1);
  const stale = !!proposal && !proposal.confirmedAt && (proposal.revision !== cycle.revision || proposal.referenceRevision !== workspace.referenceRevision || (proposal.baselineId ?? null) !== (cycle.currentProposalId ?? null));
  const check = proposal ? workspace.checks[proposal.id] : undefined;
  const tried = useRef('');
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => {
    if (!proposal || stale || check || workspace.busy || workspace.needsReload) return;
    const key = `${proposal.id}:${proposal.editRevision}:${cycle.revision}:${workspace.referenceRevision}`;
    if (tried.current === key) return;
    tried.current = key;
    void workspace.validate(proposal.id).catch(() => {});
  }, [proposal, stale, check, workspace, cycle.revision]);
  const edit = admin && !cycle.archived && !!proposal && !proposal.confirmedAt && !stale;
  const selected = proposal?.events.find(event => event.code === detail?.code);
  const pending = check?.pending ?? [];
  const issues = check?.issues.filter(issue => issue.severity !== 'information') ?? [];
  const notices = check?.notices ?? [];
  const conflictKeys = new Set(issues.filter(issue => issue.severity === 'error').flatMap(issue => issue.sittingKeys));
  const inspect = (event: ExamEvent, number: number) => setDetail({ code: event.code, number });
  return <div className="grid min-w-0 gap-5">
    <header className="flex flex-wrap justify-between gap-3"><div><h1 className="text-3xl font-medium">{t('Planning')}</h1><p>{termLabel(cycle.term, cycle.year)}{cycle.archived ? ` · ${t('Archived')}` : ''}</p></div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={!canEdit} onClick={() => setDialog('registration')}><Upload />{t('Import registrations')}</Button>
        <Button variant="outline" disabled={!canEdit} onClick={() => setDialog('constraints')}><SlidersHorizontal />{t('Edit constraints')}</Button>
        <Button disabled={!canEdit} onClick={() => void workspace.generate(cycle, proposal).then(result => { if (!active.current) return; setParams({ proposal: result.proposal.id }); setChanges(result.changes); }).catch(() => {})}><CalendarCog />{t('Generate schedule')}</Button>
      </div>
    </header>
    <div className="flex flex-wrap items-end gap-3 rounded-xl border p-4">
      <Field label={t('Planning cycle')}><Select value={cycle.id} onChange={e => void navigate(`/planning/${e.target.value}`)}>{cycles.map(item => <option key={item.id} value={item.id}>{termLabel(item.term,item.year)}{item.archived ? ` · ${t('Archived')}` : ''}</option>)}</Select></Field>
      <Field label={t('Proposal version')}><Select value={proposal?.id ?? ''} disabled={!proposal} onChange={e => { setChanges(undefined); setParams({ proposal: e.target.value }); }}>{!proposal && <option value="">{t('No proposal yet')}</option>}{[...cycle.proposals].reverse().map(item => <option key={item.id} value={item.id}>v{item.version} · {t(item.confirmedAt ? 'Confirmed' : 'Draft')}</option>)}</Select></Field>
      {proposal && <Button variant="outline" disabled={workspace.busy || workspace.needsReload || stale} onClick={() => void workspace.validate(proposal.id).catch(() => {})}>{t('Validate schedule')}</Button>}
      {proposal?.confirmedAt ? <Button asChild variant="outline"><Link to={`/schedule/${cycle.id}/${proposal.id}`}>{t('View confirmed schedule')}</Link></Button> : proposal && <Button disabled={!canEdit || !edit || !check?.readyForConfirmation || check.editRevision !== proposal.editRevision}
        onClick={() => void workspace.confirm(cycle, proposal).then(saved => { if (active.current) void navigate(`/schedule/${cycle.id}/${saved.id}`); }).catch(() => {})}><CalendarCheck />{t('Confirm schedule')}</Button>}
      {canEdit && <Button variant="ghost" onClick={() => {
        if (window.confirm(t('Archive this planning cycle? Its proposals and confirmed schedules will be retained.'))) void workspace.archiveCycle(cycle.id,cycle.revision).catch(() => {});
      }}>{t('Archive planning cycle')}</Button>}
    </div>
    {stale && <Notice>{t('Planning inputs changed. Generate a new draft before editing or confirming this version.')}</Notice>}
    {cycle.registrationImport && <div className="flex items-center gap-2 text-sm"><span>{cycle.registrationImport.file}</span><Button variant="outline" size="sm" disabled={!canEdit} onClick={() => void workspace.undoRegistrationImport(cycle).catch(() => {})}>{t('Undo registration import')}</Button></div>}
    {proposal?.registrationSource?.historical && <Notice>{t('This schedule uses historical test data · {term}', { term: proposal.registrationSource.term ?? t('Source semester unknown') })}</Notice>}
    <RegistrationReview cycle={cycle} proposal={proposal} onInspect={inspect} />
    {!!(issues.length || notices.length) && <details className="rounded-lg border p-3 text-sm"><summary>{t('Conflicts and warnings')} · {issues.length + notices.length}</summary><ul className="mt-3 grid gap-2">
      {issues.map((issue,index) => <li key={`issue-${index}`} className={issue.severity === 'error' ? 'text-destructive' : ''}>{issueText(issue,t)}{issue.sittingKeys.map(key => {
        const sitting = proposal?.sittings.find(s => sittingKey(s) === key), event = proposal?.events.find(e => e.code === sitting?.code);
        return sitting && event && <Button key={key} size="sm" variant="link" onClick={() => inspect(event,sitting.number)}>{event.title} · {sitting.number}</Button>;
      })}</li>)}
      {notices.map((notice,index) => <li key={`notice-${index}`}>{issueText(notice,t)}</li>)}
    </ul></details>}
    {changes && <details className="rounded-lg border p-3 text-sm" open><summary>{t('New draft saved · Review schedule changes')}</summary><ul>{changes.map(change => <li key={`${change.code}:${change.number}`} className="border-b py-2"><strong>{change.code} · {change.number}</strong><p>{t('Before')} · {change.before ? `${change.before.date} · ${change.before.slotId} · ${[change.before.room,change.before.secondRoom,change.before.thirdRoom].filter(Boolean).join(' + ')}` : t('Unscheduled')}</p><p>{t('After')} · {change.after ? `${change.after.date} · ${change.after.slotId} · ${[change.after.room,change.after.secondRoom,change.after.thirdRoom].filter(Boolean).join(' + ')}` : t('Unscheduled')}</p></li>)}</ul>{!changes.length && <p>{t('No sitting placements changed.')}</p>}</details>}
    {proposal ? <><div className="text-sm text-muted-foreground">{proposal.sittings.length} {t('sittings placed')} · {check ? pending.length : '…'} {t('exams awaiting placement')} · {conflictKeys.size} {t('sittings with conflicts')}</div>
      {!check && !stale && <Notice>{t('Validate this version to load its conflicts and confirmation status.')}</Notice>}
      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_17rem]">
        <ProposalCalendar proposal={proposal} issues={issues} onInspect={inspect} />
        <aside className="grid content-start gap-3 rounded-xl border p-4"><h2>{t('Unscheduled exams')}</h2>{check && !pending.length && <p>{t('All included sittings are placed.')}</p>}
          {pending.map(item => { const event = proposal.events.find(e => e.code === item.code); return event && <Button className="h-auto whitespace-normal text-left" variant="outline" key={item.code} onClick={() => inspect(event,item.missingSittings[0])}>{event.title} · {t(pendingLabels[item.reason] ?? 'Review this scheduling issue.')}</Button>; })}
          {proposal.events.some(e => e.excluded) && <details><summary>{t('Excluded exams')}</summary>{proposal.events.filter(e => e.excluded).map(event => <Button variant="link" key={event.code} onClick={() => inspect(event,1)}>{event.title}</Button>)}</details>}
          <Button asChild variant="outline"><Link to="/reference-data">{t('Open reference data')}</Link></Button>
        </aside>
      </div>
    </> : <Notice>{t('Add the reference exams and rooms, then generate a schedule for this cycle.')}</Notice>}
    {dialog === 'registration' && canEdit && <ImportDialog initialKind="registrations" cycle={cycle} onClose={() => setDialog(null)} />}
    {dialog === 'constraints' && canEdit && <ConstraintsDialog cycle={cycle} onClose={() => setDialog(null)} />}
    {selected && proposal && detail && <ExamDetails key={`${proposal.id}:${selected.code}:${detail.number}`} cycle={cycle} event={selected} sittingNumber={detail.number} proposal={proposal} onClose={() => setDetail(undefined)} onSave={edit ? async updated => { await workspace.saveProposal(cycle.id,updated); setDetail(undefined); } : undefined} />}
  </div>;
}
