import { useI18n } from "@/features/language/language";
import { useId, useRef, useState, type ComponentProps } from "react";
import { Popover } from "radix-ui";
import { Check, ChevronDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { spoLabel, type ExamDefinition } from "./model";
import { referenceKey } from "./store";

const SHOWN = 80;

/**
 * An exam-number field with a list of every exam in the exam list. Exams of the expected programme and SPO
 * come first, then the rest. Typing filters by number or title; a number that isn't in the list can still be typed.
 */
export function ExamPicker({ id, value, onChange, exams, program, spo, suggested = [], disabled, placeholder }: {
  id?: string; value: string; onChange: (code: string) => void; exams: ExamDefinition[];
  program: string; spo: string; suggested?: string[]; disabled?: boolean; placeholder?: string;
} & Pick<ComponentProps<"input">, "aria-label">) {
  const { t } = useI18n();
  const listId = useId();
  const anchor = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const query = value.trim().toLowerCase();
  // An exact number shows the whole list again, so reopening the field lets you pick another exam.
  const exact = exams.some((exam) => exam.code === value.trim());
  const matches = exams.filter((exam) => exact || !query
    || exam.code.toLowerCase().includes(query) || exam.title.toLowerCase().includes(query));
  const inScope = (exam: ExamDefinition) => exam.program.trim().toUpperCase() === program && spoLabel(exam) === spoLabel({ program, spo });
  const byTitle = (a: ExamDefinition, b: ExamDefinition) => a.title.localeCompare(b.title) || a.code.localeCompare(b.code);
  const groups = [
    { label: t("Suggested"), exams: matches.filter((exam) => inScope(exam) && suggested.includes(exam.code)).sort(byTitle) },
    { label: spoLabel({ program, spo }), exams: matches.filter((exam) => inScope(exam) && !suggested.includes(exam.code)).sort(byTitle) },
    { label: t("Other exams"), exams: matches.filter((exam) => !inScope(exam)).sort((a, b) => spoLabel(a).localeCompare(spoLabel(b)) || byTitle(a, b)) },
  ].filter((group) => group.exams.length);
  let budget = SHOWN;
  const shownGroups = groups.map((group) => {
    const shown = group.exams.slice(0, Math.max(0, budget));
    budget -= shown.length;
    return { ...group, exams: shown };
  }).filter((group) => group.exams.length);
  const options = shownGroups.flatMap((group) => group.exams);
  const hidden = matches.length - options.length;
  const current = Math.min(active, Math.max(0, options.length - 1));

  function choose(exam: ExamDefinition) {
    onChange(exam.code);
    setOpen(false);
  }

  return <Popover.Root open={open && !disabled} onOpenChange={setOpen}>
    <Popover.Anchor asChild>
      <div ref={anchor} className="relative">
        <Input id={id} value={value} inputMode="numeric" disabled={disabled} placeholder={placeholder} autoComplete="off"
          role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={open && options.length ? `${listId}-${current}` : undefined}
          className="pr-8"
          onClick={() => setOpen(true)}
          onChange={(event) => { onChange(event.target.value); setActive(0); setOpen(true); }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              if (!open) return setOpen(true);
              const step = event.key === "ArrowDown" ? 1 : -1;
              setActive((current + step + options.length) % Math.max(1, options.length));
            } else if (event.key === "Enter" && open && options[current]) {
              event.preventDefault();
              choose(options[current]);
            }
          }} />
        <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      </div>
    </Popover.Anchor>
    {/* Rendered in place, not in a portal, so scrolling the list works inside the import dialog. */}
    <Popover.Content align="start" sideOffset={4} collisionPadding={8}
      onOpenAutoFocus={(event) => event.preventDefault()}
      onInteractOutside={(event) => { if (anchor.current?.contains(event.target as Node)) event.preventDefault(); }}
      className="z-50 w-[max(var(--radix-popper-anchor-width),20rem)] overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
      <div id={listId} role="listbox" className="max-h-72 overflow-y-auto p-1">
        {exams.length > 0 && !exams.some(inScope) && <p className="border-b px-2 pt-2 pb-2 text-xs text-muted-foreground">
          {t("No {plan} exams in the exam list yet.", { plan: spoLabel({ program, spo }) })}
        </p>}
        {!exams.length ? <p className="px-2 py-3 text-sm text-muted-foreground">{t("The exam list is empty. Import study plans first, or type the number.")}</p>
          : !options.length ? <p className="px-2 py-3 text-sm text-muted-foreground">{t("No exam matches. You can still use the number you typed.")}</p>
            : shownGroups.map((group) => <div key={group.label} role="group" aria-label={group.label}>
              <p className="px-2 pt-2 pb-1 text-xs text-muted-foreground">{group.label}</p>
              {group.exams.map((exam) => {
                const index = options.indexOf(exam);
                const selected = exam.code === value.trim();
                return <div key={referenceKey("exams", exam)} id={`${listId}-${index}`} role="option" aria-selected={selected}
                  onMouseDown={(event) => event.preventDefault()} onClick={() => choose(exam)} onMouseMove={() => setActive(index)}
                  className={cn("flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5", index === current && "bg-hover")}>
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="truncate text-sm">{exam.title}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">{exam.code} · {spoLabel(exam)}</span>
                  </span>
                  {selected && <Check className="mt-0.5 size-4 shrink-0" aria-hidden="true" />}
                </div>;
              })}
            </div>)}
        {hidden > 0 && <p className="px-2 py-2 text-xs text-muted-foreground">{t("{count} more · type to narrow the list", { count: hidden })}</p>}
      </div>
    </Popover.Content>
  </Popover.Root>;
}
