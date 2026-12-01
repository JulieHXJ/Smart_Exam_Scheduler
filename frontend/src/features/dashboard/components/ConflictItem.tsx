//von LArissa erstellt für Homescreen
import { Info, TriangleAlert, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { formatNumber } from "../format";
import type { Conflict, Severity } from "../types";

const SEVERITY: Record<Severity, { icon: LucideIcon; box: string; text: string }> = {
  critical: { icon: TriangleAlert, box: "bg-destructive/10 text-destructive", text: "text-destructive" },
  warning: {
    icon: TriangleAlert,
    box: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
    text: "text-destructive",
  },
  info: { icon: Info, box: "bg-sky-500/10 text-sky-600 dark:text-sky-400", text: "text-muted-foreground" },
};

type Props = { conflict: Conflict; onFix: (conflict: Conflict) => void };

export function ConflictItem({ conflict, onFix }: Props) {
  const s = SEVERITY[conflict.severity];
  const Icon = s.icon;
  return (
    <li className="flex items-center gap-4 border-b py-4 last:border-b-0 last:pb-0">
      <span
        className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", s.box)}
        title={conflict.severity}
      >
        <Icon className="size-4" />
        <span className="sr-only">{conflict.severity}</span>
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{conflict.title}</p>
        <p className="mt-1 text-xs text-muted-foreground">{conflict.description}</p>
        <p className={cn("mt-1.5 text-[11px]", s.text)}>
          {formatNumber(conflict.affectedStudents)} affected students
        </p>
      </div>
      <Button variant="outline" size="sm" className="h-8 px-4" onClick={() => onFix(conflict)}>
        Fix
      </Button>
    </li>
  );
}