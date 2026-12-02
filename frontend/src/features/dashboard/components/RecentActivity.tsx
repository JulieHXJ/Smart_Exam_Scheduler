//von Larissa erstellt für Homescreen
import { Card, CardHeader } from "./Card";
import { ActivityItem } from "./ActivityItem";
import { QueryState } from "./QueryState";
import { useActivities } from "../hooks";

export function RecentActivity() {
  const query = useActivities();
  return (
    <Card>
      <CardHeader title="Recent activity" subtitle="Latest updates to this term" />
      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        isEmpty={query.data?.length === 0}
        emptyText="No activity yet in this term."
        onRetry={() => void query.refetch()}
        rows={1}
        rowClassName="h-[68px]"
      >
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {query.data?.map((a) => (
            <ActivityItem key={a.id} activity={a} />
          ))}
        </ul>
      </QueryState>
    </Card>
  );
}
