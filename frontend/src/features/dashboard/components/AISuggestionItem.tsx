//von Larissa erstellt für Homescreen
import { Button } from "@/components/ui/button";
import type { AiSuggestion } from "../types";

type Props = {
  suggestion: AiSuggestion;
  rank: number;
  pending: boolean;
  disabled: boolean;
  onApply: (s: AiSuggestion) => void;
};

export function AISuggestionItem({ suggestion, rank, pending, disabled, onApply }: Props) {
  return (
    <li className="flex items-center gap-4 border-b py-4 last:border-b-0 last:pb-0">
      <span className="w-5 shrink-0 text-[10px] font-semibold text-muted-foreground">
        {String(rank).padStart(2, "0")}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{suggestion.title}</p>
        <p className="mt-1 text-xs text-muted-foreground">{suggestion.description}</p>
      </div>
      <span className="text-xs font-semibold text-chart-4">+{suggestion.impact}</span>
      <Button
        variant="outline"
        size="sm"
        className="h-8 border-primary/30 bg-primary/5 px-4 text-primary hover:bg-primary/10 hover:text-primary"
        disabled={disabled}
        onClick={() => onApply(suggestion)}
      >
        {pending ? "Applying…" : "Apply"}
      </Button>
    </li>
  );
}