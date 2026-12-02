//von Larissa erstellt für Homescreen
import type { LucideIcon } from "lucide-react";
import { cn } from "cn";
import { Card } from "./Card";

type Props = {
  label: string;
  value: string;
  suffix?: string;
  footer?: string;
  icon: LucideIcon;
  tone?: "default" | "warning";
};

export function StatCard({ label, value, suffix, footer, icon: Icon, tone = "default" }: Props) {
  const warning = tone === "warning";
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between">
        <p className="text-xs text-muted-foreground">{label}</p>
        <span
          className={cn(
            "flex size-8 items-center justify-center rounded-lg",
            warning ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary",
          )}
        >
          <Icon className="size-4" />
        </span>
      </div>
      <p className="mt-4 flex items-baseline gap-1.5">
        <span className="text-3xl font-semibold tracking-tight">{value}</span>
        {suffix && <span className="text-xs text-muted-foreground">{suffix}</span>}
      </p>
      {footer && (
        <p className={cn("mt-4 text-[11px]", warning ? "text-destructive" : "text-muted-foreground")}>
          {footer}
        </p>
      )}
    </Card>
  );
}