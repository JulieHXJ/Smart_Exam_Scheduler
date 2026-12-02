//von Larissa erstellt für Homescreen
import { useAuth } from "@/features/auth/store";
import { displayName } from "@/features/auth/displayName";
import { Skeleton } from "@/components/ui/skeleton";
import { formatLongDate, greetingFor } from "../format";
import { useDashboardTerm } from "../hooks";
import type { TermStatus } from "../types";

const STATUS_LABEL: Record<TermStatus, string> = {
  planning: "Planning active",
  published: "Published",
  archived: "Archived",
};

export function DashboardHeader() {
  const user = useAuth((s) => s.user);
  const { data: term, isLoading } = useDashboardTerm();
  const firstName = user ? displayName(user.email).split(" ")[0] : "";

  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-primary">
          {formatLongDate()}
        </p>
        <h1 className="mt-2 text-4xl font-semibold tracking-tight">
          {greetingFor()}
          {firstName && `, ${firstName}`}
        </h1>
        {isLoading ? (
          <Skeleton className="mt-2 h-4 w-80 max-w-full" />
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">{term?.description}</p>
        )}
      </div>
      {term && (
        <span className="inline-flex w-fit items-center gap-2 self-start rounded-full border border-primary/30 bg-primary/5 px-3 py-1 text-[11px] font-medium text-primary">
          <span className="size-1.5 rounded-full bg-primary" aria-hidden />
          {STATUS_LABEL[term.status]}
        </span>
      )}
    </header>
  );
}