import { Check } from "lucide-react";

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <div
        className={`flex shrink-0 items-center justify-center bg-brand text-brand-foreground ${
          compact ? "size-8 rounded-lg" : "size-9 rounded-lg"
        }`}
      >
        <Check className={compact ? "size-4" : "size-5"} style={{ strokeWidth: 2.5 }} />
      </div>
      {!compact && (
        <div className="leading-tight">
          <p className="text-base font-semibold">SmartExam</p>
          <p className="text-xs text-muted-foreground in-data-[sidebar=sidebar]:text-sidebar-muted">Faculty of Computer Science</p>
        </div>
      )}
    </div>
  );
}
