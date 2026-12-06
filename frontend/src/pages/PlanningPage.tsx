import { useState } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { CalendarCheck, ListChecks, Plus, SlidersHorizontal, Trash2, Upload, WandSparkles } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AddExamDialog } from "@/features/workspace/AddExamDialog";
import { ConstraintsDialog } from "@/features/workspace/CycleDialogs";
import { ExamDetails } from "@/features/workspace/ExamDetails";
import { ImportDialog } from "@/features/workspace/ImportDialog";
import { ProposalCalendar } from "@/features/workspace/ProposalCalendar";
import { Field, Notice, Select } from "@/features/workspace/fields";
import { sittingRuleLabels, termLabel, type Cycle, type ExamEvent, type Proposal } from "@/features/workspace/model";
import { constraintsError, examDates, generateProposal, getPendingEvents, proposalAdvisories, proposalChanges, registrationIssues, sittingProblems } from "@/features/workspace/scheduling";
import { useWorkspace } from "@/features/workspace/store";

export function PlanningPage() {
  const { cycleId } = useParams();
  const cycles = useWorkspace((state) => state.cycles);
  const cycle = cycles.find((entry) => entry.id === cycleId);
  if (!cycle) {
    if (cycles.length) return <Navigate to={`/planning/${cycles.at(-1)!.id}`} replace />;
    return <div className="grid gap-3">
      <h1 className="text-3xl font-semibold tracking-tight">Planning</h1>
      <Notice>Create a cycle using <strong>New Planning Cycle</strong> in the sidebar to open its proposal calendar.</Notice>
    </div>;
  }
  return <PlanningWorkspace key={cycle.id} cycle={cycle} cycles={cycles} />;
}

function PlanningWorkspace({ cycle, cycles }: { cycle: Cycle; cycles: Cycle[] }) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<"registration" | "constraints" | "add" | "delete" | null>(null);
  const [detail, setDetail] = useState<{ code: string; number: number; rebalance?: boolean }>();
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState<{ base: Proposal; next: Proposal }>();
  const [highlight, setHighlight] = useState<{ id: string; keys: Set<string> }>();
  const deleteCycle = useWorkspace((state) => state.deleteCycle);
  const accept = useWorkspace((state) => state.acceptProposal);
  const undoRegistration = useWorkspace((state) => state.undoRegistrationImport);
  const save = useWorkspace((state) => state.saveProposal);
  const confirm = useWorkspace((state) => state.confirm);
  const reference = useWorkspace((state) => state.reference);
  const referenceRevision = useWorkspace((state) => state.referenceRevision);
  const proposal = cycle.proposals.find((entry) => entry.id === params.get("proposal")) ?? cycle.proposals.at(-1);
  const stale = proposal && (proposal.revision !== cycle.revision || proposal.referenceRevision !== referenceRevision);
  const unscheduled = proposal ? getPendingEvents(proposal) : [];
  const conflicting = proposal?.sittings.filter((sitting) => sittingProblems(proposal, sitting).length) ?? [];
  const advisories = proposal ? proposalAdvisories(proposal) : null;
  const unverified = proposal?.events.filter((event) => !event.excluded && (event.students === null || !event.examiner)) ?? [];
  const unmatched = cycle.registrations ? registrationIssues(reference, Object.keys(cycle.registrations)) : [];
  const selectedEvent = proposal?.events.find((event) => event.code === detail?.code);
  const inspect = (event: ExamEvent, number: number) => setDetail({ code: event.code, number });
  const edit = !!proposal && !proposal.confirmedAt;
  const term = termLabel(cycle.term, cycle.year);
  const changes = preview ? proposalChanges(preview.base, preview.next) : [];
  const previewLoad = preview ? proposalAdvisories(preview.next).dailyLoad.length : 0;
  const enabledDays = examDates(cycle.constraints).length;
  function apply(next: Proposal, base?: Proposal) {
    if (!accept(cycle.id, next, base)) {
      setMessage("Planning inputs or the selected proposal changed. Generate a new preview.");
      setPreview(undefined);
      return;
    }
    setHighlight({ id: next.id, keys: new Set(base ? proposalChanges(base, next).map(({ key }) => key) : []) });
    setParams({ proposal: next.id });
    setPreview(undefined);
  }

  return <div className="grid min-w-0 gap-5">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Planning</h1>
        <p className="mt-1 text-sm text-muted-foreground">Review and adjust the examination schedule for {term}.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => setDialog("registration")}><Upload /> Import Registrations</Button>
        <Button variant="outline" onClick={() => setDialog("constraints")}><SlidersHorizontal /> Edit Constraints</Button>
        <Button onClick={() => {
          setMessage("");
          const next = generateProposal(cycle, reference, referenceRevision, proposal);
          if (!next) setMessage(constraintsError(cycle.constraints) || (!reference.rooms.length
            ? "Import examination rooms before generating a schedule." : "Add eligible exam definitions before generating a schedule."));
          else if (proposal) setPreview({ base: proposal, next });
          else apply(next);
        }}><WandSparkles /> Generate Schedule</Button>
      </div>
    </header>
    {cycle.registrationImport && <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      <span>{cycle.registrationImport.file}</span>
      <Button size="sm" variant="outline" onClick={() => undoRegistration(cycle.id)}>Undo registration import</Button>
    </div>}
    <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
      <div className="w-40"><Field label="Planning cycle"><Select value={cycle.id} onChange={(e) => void navigate(`/planning/${e.target.value}`)}>
        {cycles.map((item) => <option key={item.id} value={item.id}>{termLabel(item.term, item.year)}</option>)}
      </Select></Field></div>
      <div className="w-44"><Field label="Proposal version"><Select value={proposal?.id ?? ""} disabled={!proposal} onChange={(e) => {
        setMessage(""); setParams({ proposal: e.target.value });
      }}>
        {!proposal && <option value="">No proposal yet</option>}
        {[...cycle.proposals].reverse().map((item) => <option key={item.id} value={item.id}>
          v{item.version} · {item.confirmedAt ? "Confirmed" : "Draft"}{item.registrationSource?.historical ? " · Test data" : ""}
        </option>)}
      </Select></Field></div>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <Button variant="outline" className="text-destructive" onClick={() => setDialog("delete")}><Trash2 /> Delete planning cycle</Button>
        {proposal?.confirmedAt ? <Button asChild variant="outline"><Link to={`/schedule/${cycle.id}/${proposal.id}`}>View confirmed schedule</Link></Button>
          : proposal && <Button disabled={!!stale || !!unscheduled.length || !!conflicting.length || !proposal.sittings.length}
            onClick={() => {
              if (confirm(cycle.id, proposal.id)) void navigate(`/schedule/${cycle.id}/${proposal.id}`);
              else setMessage("Resolve placement problems and regenerate if the cycle inputs have changed.");
            }}><CalendarCheck /> Confirm Schedule</Button>}
      </div>
    </div>
    {message && <Notice error>{message}</Notice>}
    {stale && <Notice>Planning inputs changed after this version was generated. Generate and apply a new draft to use the current settings ({enabledDays} enabled examination days).</Notice>}
    {cycle.registrationSource?.historical && (!proposal?.registrationSource?.historical
      || proposal.registrationSource.term !== cycle.registrationSource.term) && <Notice>
      Active registration input · Historical test data · {cycle.registrationSource.term ?? "Source semester unknown"}
    </Notice>}
    {proposal?.registrationSource?.historical && <Notice>
      Version {proposal.version} uses historical test data · {proposal.registrationSource.term ?? "Source semester unknown"}
    </Notice>}
    {unmatched.length > 0 && <Notice>Registration codes awaiting a match: {unmatched.join(", ")}.</Notice>}
    {proposal ? <>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
        <span><strong className="text-foreground">{proposal.sittings.length}</strong> sittings placed</span>
        <span><strong className="text-foreground">{unscheduled.length}</strong> exams awaiting placement</span>
        <span className={conflicting.length ? "text-destructive" : ""}><strong>{conflicting.length}</strong> sittings with conflicts</span>
        {unverified.length > 0 && <span><strong className="text-foreground">{unverified.length}</strong> exams with attendance or examiner to verify</span>}
        {!cycle.registrations && <span>No registration file imported</span>}
      </div>
      {advisories && <details className="rounded-lg border p-3 text-sm">
        <summary className="cursor-pointer">Validation report · {conflicting.length} conflicted sittings · {advisories.warnings.length} warnings</summary>
        <ul className="mt-2 grid gap-1">
          {advisories.dailyLoad.length > 0 && <li className="pb-2 text-muted-foreground">
            S05 tracks the number of distinct exams per programme and day. Open an exam to review a move, or generate a new schedule to spread the load.
          </li>}
          {advisories.dailyLoad.map(({ date, program, codes }) => <li key={`${date}-${program}`} className="grid gap-1 border-b py-2">
            <strong>WARNING · S05 · {date} · {program} has {codes.length} exams</strong>
            <div className="flex flex-wrap gap-1">
              {codes.map((code) => {
                const event = proposal.events.find((item) => item.code === code);
                const sitting = proposal.sittings.find((item) => item.date === date && item.code === code);
                return event && sitting && <Button key={code} type="button" variant="outline" size="sm"
                  className="h-auto whitespace-normal text-left" onClick={() => setDetail({ code, number: sitting.number, rebalance: true })}>
                  {event.title}
                </Button>;
              })}
            </div>
          </li>)}
          {advisories.information.map((item) => <li key={item}>INFO · {item}</li>)}
        </ul>
      </details>}
      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_17rem]">
        <ProposalCalendar key={proposal.id} proposal={proposal} onInspect={inspect}
          changed={highlight?.id === proposal.id ? highlight.keys : undefined} />
        <aside className="grid content-start gap-3 rounded-xl border bg-card p-4">
          <div className="flex items-center gap-2"><ListChecks className="size-4 text-primary" /><h2 className="font-semibold">Unscheduled Exams</h2></div>
          {edit && <Button variant="outline" size="sm" className="justify-self-start" onClick={() => setDialog("add")}><Plus /> Add exam</Button>}
          {unscheduled.length === 0 && <p className="text-sm text-muted-foreground">All included sittings are placed.</p>}
          {unscheduled.map((event) => {
            const missing = Array.from({ length: event.sittings }, (_, index) => index + 1).find((number) =>
              !proposal.sittings.some((item) => item.code === event.code && item.number === number),
            ) ?? 1;
            return <button key={event.code} type="button" className="grid gap-1 rounded-md border px-3 py-2 text-left text-sm hover:bg-muted" onClick={() => inspect(event, missing)}>
              <span className="font-medium">{event.title}</span>
              <span className="text-xs text-muted-foreground">{event.code} · {event.duration ? `Sitting ${missing} needs a valid placement` : "Duration missing"}</span>
              {sittingRuleLabels(event.sittingRules?.[missing]).map((label) => <span key={String(label)} className="text-xs">{label}</span>)}
            </button>;
          })}
          {conflicting.length > 0 && <section className="grid gap-2 border-t pt-3" aria-label="Sitting conflicts">
            <h3 className="text-sm font-semibold text-destructive">Sitting conflicts</h3>
            {conflicting.map((sitting) => {
              const event = proposal.events.find((item) => item.code === sitting.code);
              if (!event) return null;
              return <button key={`${sitting.code}-${sitting.number}`} type="button"
                className="grid gap-1 rounded-md border border-destructive/25 px-3 py-2 text-left text-sm hover:bg-destructive/5"
                onClick={() => inspect(event, sitting.number)}>
                <span className="font-medium">{event.title} · Sitting {sitting.number}</span>
                <span className="text-xs text-destructive">{sittingProblems(proposal, sitting).join(" ")}</span>
              </button>;
            })}
          </section>}
          {proposal.events.some((event) => event.excluded) && <details className="text-sm">
            <summary className="cursor-pointer font-medium">Excluded exams</summary>
            {proposal.events.filter((event) => event.excluded).map((event) =>
              <button key={event.code} className="block py-1 text-left text-primary" onClick={() => inspect(event, 1)}>{event.title}</button>,
            )}
          </details>}
        </aside>
      </div>
    </> : <div className="rounded-xl border bg-card p-5">
      <h2 className="font-semibold">No proposal yet</h2>
      <p className="mt-1 text-sm text-muted-foreground">Add the reference exams and rooms, then generate a schedule for this cycle.</p>
      <Button asChild variant="outline" className="mt-3"><Link to="/reference-data">Open Reference Data</Link></Button>
    </div>}
    {preview && <Dialog open onOpenChange={() => setPreview(undefined)}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>Review schedule changes</DialogTitle>
          <DialogDescription>Review the proposed placements before creating a new draft.</DialogDescription>
        </DialogHeader>
        <Notice>
          Enabled examination days · {examDates(preview.base.constraints).length} → {examDates(preview.next.constraints).length}<br />
          Programme-days over the daily target · {advisories?.dailyLoad.length ?? 0} → {previewLoad}
        </Notice>
        {changes.length ? <ul className="grid gap-3 text-sm">
          {changes.map(({ key, title, from, to }) => <li key={key} className="grid gap-1 border-b pb-2">
            <strong>{title}</strong><span>Before · {from}</span><span>After · {to}</span>
          </li>)}
        </ul> : <p className="text-sm">No sitting placements changed. Applying the draft will still save the current constraints.</p>}
        {getPendingEvents(preview.next).length > 0 && <Notice>Some exams still need a placement.</Notice>}
        {preview.next.sittings.some((item) => sittingProblems(preview.next, item).length) && <Notice error>Some assignments still have conflicts. Review them before confirming the schedule.</Notice>}
        <DialogFooter>
          <Button variant="outline" onClick={() => setPreview(undefined)}>Cancel</Button>
          <Button onClick={() => apply(preview.next, preview.base)}>Apply to new draft</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>}
    {dialog === "delete" && <Dialog open onOpenChange={() => setDialog(null)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete planning cycle for {term}?</DialogTitle>
          <DialogDescription>
            This permanently deletes the cycle, its registrations, and all its draft and confirmed schedules.
            Exams and rooms remain available in Reference Data.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button autoFocus variant="outline" onClick={() => setDialog(null)}>Cancel</Button>
          <Button variant="destructive" onClick={() => {
            deleteCycle(cycle.id);
            void navigate("/planning", { replace: true });
          }}>Delete planning cycle</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>}
    {dialog === "registration" && <ImportDialog initialKind="registrations" cycle={cycle} onClose={() => setDialog(null)} />}
    {dialog === "constraints" && <ConstraintsDialog cycle={cycle} onClose={() => setDialog(null)} />}
    {dialog === "add" && edit && <AddExamDialog proposal={proposal} onClose={() => setDialog(null)} onAdd={(event) => {
      save(cycle.id, { ...proposal, events: [...proposal.events, event] });
      setDialog(null);
      inspect(event, 1);
    }} />}
    {detail && selectedEvent && proposal && <ExamDetails key={`${detail.code}-${detail.number}`} event={selectedEvent}
      sittingNumber={detail.number} rebalance={detail.rebalance} proposal={proposal} onClose={() => setDetail(undefined)} onSave={edit ? (updated) => {
        save(cycle.id, updated);
        const changed = proposalChanges(proposal, updated).map(({ key }) => key);
        setHighlight({ id: proposal.id, keys: new Set([...(highlight?.id === proposal.id ? highlight.keys : []), ...changed]) });
        setDetail(undefined);
      } : undefined} />}
  </div>;
}
