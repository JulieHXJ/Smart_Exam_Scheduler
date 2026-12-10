import logoUrl from "@/assets/logo.svg";

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <img src={logoUrl} alt="" className={compact ? "size-8 shrink-0" : "size-9 shrink-0"} />
      {!compact && (
        <div className="leading-tight">
          <p className="text-base font-semibold">PrufPlan</p>
          <p className="text-xs text-muted-foreground in-data-[sidebar=sidebar]:text-sidebar-muted">Faculty of Computer Science</p>
        </div>
      )}
    </div>
  );
}
