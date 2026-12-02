//von Larissa erstellt für Homescreen
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

type Props = {
  isLoading: boolean;
  isError: boolean;
  isEmpty?: boolean;
  emptyText?: string;
  rows?: number;
  rowClassName?: string;
  onRetry: () => void;
  children: ReactNode;
};

export function QueryState({
  isLoading,
  isError,
  isEmpty,
  emptyText = "Nothing to show.",
  rows = 3,
  rowClassName = "h-14",
  onRetry,
  children,
}: Props) {
  if (isLoading) {
    return (
      <div className="space-y-3" aria-busy="true">
        {Array.from({ length: rows }, (_, i) => (
          <Skeleton key={i} className={`w-full ${rowClassName}`} />
        ))}
      </div>
    );
  }
  if (isError) {
    return (
      <div className="flex flex-col items-start gap-2 text-sm text-muted-foreground" role="alert">
        Something went wrong while loading this section.
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      </div>
    );
  }
  if (isEmpty) {
    return <p className="py-6 text-center text-sm text-muted-foreground">{emptyText}</p>;
  }
  return <>{children}</>;
}