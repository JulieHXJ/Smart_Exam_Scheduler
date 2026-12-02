//von Larissa erstellt für Homescreen
import { AISuggestionsCard } from "./components/AISuggestionsCard";
import { ConflictsCard } from "./components/ConflictsCard";
import { DashboardHeader } from "./components/DashboardHeader";
import { DashboardStats } from "./components/DashboardStats";
import { RecentActivity } from "./components/RecentActivity";
import { WorkflowProgress } from "./components/WorkflowProgress";

export function DashboardPage() {
  return (
    <div className="space-y-6">
      <DashboardHeader />
      <WorkflowProgress />
      <DashboardStats />
      <div className="grid gap-6 xl:grid-cols-2">
        <ConflictsCard />
        <AISuggestionsCard />
      </div>
      <RecentActivity />
    </div>
  );
}