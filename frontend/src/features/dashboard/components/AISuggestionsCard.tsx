//von LArissa erstellt für Homescreen
import { Sparkles } from "lucide-react";
import { Card, CardHeader } from "./Card";
import { AISuggestionItem } from "./AISuggestionItem";
import { QueryState } from "./QueryState";
import { useApplySuggestion, useSuggestions } from "../hooks";

export function AISuggestionsCard() {
  const query = useSuggestions();
  const apply = useApplySuggestion();

  return (
    <Card>
      <CardHeader
        title="Top AI suggestions"
        subtitle="Ranked by impact on schedule health"
        action={
          <span className="inline-flex items-center gap-1 rounded-full bg-chart-2/10 px-2.5 py-1 text-[10px] font-semibold text-chart-2">
            <Sparkles className="size-3" /> AI
          </span>
        }
      />
      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        isEmpty={query.data?.length === 0}
        emptyText="No suggestions right now. The schedule is fully optimized."
        onRetry={() => void query.refetch()}
      >
        <ul>
          {query.data?.map((s, i) => (
            <AISuggestionItem
              key={s.id}
              suggestion={s}
              rank={i + 1}
              pending={apply.isPending && apply.variables === s.id}
              disabled={apply.isPending}
              onApply={(x) => apply.mutate(x.id)}
            />
          ))}
        </ul>
      </QueryState>
      {apply.isError && (
        <p role="alert" className="mt-3 text-xs text-destructive">
          The suggestion could not be applied.
        </p>
      )}
    </Card>
  );
}