//von Larissa erstellt für Homescreen
import { CalendarDays, FileText, Sparkles, TriangleAlert } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { formatNumber, formatPercent } from "../format";
import { useSummary } from "../hooks";
import { StatCard } from "./StatCard";

export function DashboardStats() {
  const { data, isLoading, isError, refetch } = useSummary();

  if (isLoading) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[120px]" />
        ))}
      </div>
    );
  }
  if (isError || !data) {
    return (
      <p role="alert" className="text-sm text-muted-foreground">
        KPIs could not be loaded.{" "}
        <button className="text-primary underline" onClick={() => void refetch()}>
          Retry
        </button>
      </p>
    );
  }

  const total = formatNumber(data.totalExams);
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard
        label="Exams selected"
        value={formatNumber(data.selectedExams)}
        suffix={`/ ${total}`}
        footer={formatPercent(data.selectedExams, data.totalExams)}
        icon={FileText}
      />
      <StatCard
        label="Scheduled"
        value={formatNumber(data.scheduledExams)}
        suffix={`/ ${total}`}
        footer={formatPercent(data.scheduledExams, data.totalExams)}
        icon={CalendarDays}
      />
      <StatCard
        label="Open conflicts"
        value={formatNumber(data.openConflicts)}
        suffix="need attention"
        footer={data.openConflicts > 0 ? "Resolve before publishing" : "Ready to publish"}
        icon={TriangleAlert}
        tone={data.openConflicts > 0 ? "warning" : "default"}
      />
      <StatCard
        label="Schedule health"
        value={String(data.scheduleHealth)}
        suffix="/ 100"
        footer={data.healthPotential > 0 ? `+${data.healthPotential} possible` : "Fully optimized"}
        icon={Sparkles}
      />
    </div>
  );
}