import { Link } from "react-router-dom";
import { ArrowUpRight, CalendarCheck, CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { termLabel } from "@/features/workspace/model";
import { useWorkspace } from "@/features/workspace/store";

export function HomePage() {
  const cycles = useWorkspace((state) => state.cycles);
  const confirmed = cycles.flatMap((cycle) => cycle.proposals.filter((proposal) => proposal.confirmedAt)
    .map((proposal) => ({ cycle, proposal })))
    .sort((a, b) => b.proposal.confirmedAt!.localeCompare(a.proposal.confirmedAt!))[0];

  return <div className="grid gap-6">
    <header><h1 className="text-3xl font-semibold tracking-tight">Home</h1>
      <p className="mt-1 text-sm text-muted-foreground">Open an examination planning cycle or the latest confirmed schedule.</p></header>
    <div className="grid items-start gap-4 md:grid-cols-2">
      <section className="grid gap-4 rounded-xl border bg-card p-5">
        <h2 className="flex items-center gap-2 font-semibold"><CalendarDays className="size-4 text-primary" /> Planning cycles</h2>
        {cycles.length === 0 && <p className="text-sm text-muted-foreground">Use New Planning Cycle in the sidebar to create a cycle.</p>}
        {[...cycles].reverse().map((cycle) => <Link className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm hover:bg-muted"
          to={`/planning/${cycle.id}`} key={cycle.id}>{termLabel(cycle.term, cycle.year)}<ArrowUpRight className="size-4" /></Link>)}
      </section>
      <section className="grid gap-4 rounded-xl border bg-card p-5">
        <h2 className="flex items-center gap-2 font-semibold"><CalendarCheck className="size-4 text-primary" /> Latest confirmed schedule</h2>
        {confirmed ? <>
          <p className="text-sm">{termLabel(confirmed.cycle.term, confirmed.cycle.year)} · v{confirmed.proposal.version}</p>
          <Button asChild variant="outline" className="justify-self-start"><Link to={`/schedule/${confirmed.cycle.id}/${confirmed.proposal.id}`}>View schedule <ArrowUpRight /></Link></Button>
        </> : <p className="text-sm text-muted-foreground">No schedule has been confirmed yet.</p>}
      </section>
    </div>
  </div>;
}
