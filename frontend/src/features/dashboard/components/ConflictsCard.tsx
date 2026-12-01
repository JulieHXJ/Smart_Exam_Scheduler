//von Karissa erstellt für Homescreen
import { ArrowRight } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { Card, CardHeader } from "./Card";
import { ConflictItem } from "./ConflictItem";
import { QueryState } from "./QueryState";
import { useConflicts } from "../hooks";

export function ConflictsCard() {
  const query = useConflicts();
  const navigate = useNavigate();

  return (
    <Card>
      <CardHeader
        title="Needs attention"
        subtitle="Resolve critical issues before publishing"
        action={
          <Link
            to="/conflicts"
            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
          >
            View all <ArrowRight className="size-3.5" />
          </Link>
        }
      />
      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        isEmpty={query.data?.length === 0}
        emptyText="No open conflicts. You're ready to publish."
        onRetry={() => void query.refetch()}
      >
        <ul>
          {query.data?.map((c) => (
            <ConflictItem key={c.id} conflict={c} onFix={(x) => navigate(`/conflicts?conflict=${x.id}`)} />
          ))}
        </ul>
      </QueryState>
    </Card>
  );
}