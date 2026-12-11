import { Children, cloneElement, isValidElement, useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Field({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  return <div className="grid gap-1.5 text-sm font-medium">
    <label htmlFor={id}>{label}</label>
    {Children.map(children, (child) => isValidElement<{ id?: string }>(child) && child.type !== "datalist"
      ? cloneElement(child, { id })
      : child)}
  </div>;
}

export function Select({ className, ...props }: ComponentProps<"select">) {
  return <select className={cn("h-9 w-full rounded-md border bg-background px-2.5 text-sm disabled:opacity-50", className)} {...props} />;
}

export function Notice({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return <p role={error ? "alert" : undefined} className={cn(
    "rounded-md border px-3 py-2 text-sm",
    error ? "border-destructive/30 bg-destructive/5 text-destructive" : "bg-muted/60 text-muted-foreground",
  )}>{children}</p>;
}

export function Labels({ labels }: { labels?: string[] }) {
  if (!labels?.length) return null;
  return <ul className="flex flex-wrap gap-1">
    {labels.map((label) => <li key={label} className="rounded-md border px-1.5 py-0.5 text-xs font-normal text-muted-foreground">{label}</li>)}
  </ul>;
}
