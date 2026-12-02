//von LArissa erstellt für Homescreen
import { Save, Sparkles, Upload, type LucideIcon } from "lucide-react";
import { formatActivityTime } from "../format";
import type { Activity, ActivityKind } from "../types";

const ICONS: Record<ActivityKind, LucideIcon> = { import: Upload, draft: Save, ai: Sparkles };

export function ActivityItem({ activity }: { activity: Activity }) {
  const Icon = ICONS[activity.kind];
  return (
    <li className="flex min-w-0 items-center gap-4 rounded-xl border p-4">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <p className="truncate text-xs font-semibold">{activity.title}</p>
          <time
            dateTime={activity.timestamp}
            className="shrink-0 text-[10px] text-muted-foreground"
          >
            {formatActivityTime(activity.timestamp)}
          </time>
        </div>
        <p className="mt-1 truncate text-[11px] text-muted-foreground">{activity.description}</p>
      </div>
    </li>
  );
}