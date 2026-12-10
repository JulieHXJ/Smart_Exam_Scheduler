import { useI18n } from "@/features/language/language";
import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronRight, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { EditReferenceForm } from "./EditReferenceDialog";
import { Select } from "./fields";
import type { useListControls } from "./list-controls";
import type { EditableReference } from "./model";

/** Shared pieces of the reference lists: a search and sort bar, clickable rows and a details panel that switches to an edit form. */

export function ListToolbar<Key extends string>({ controls, sorts, count, placeholder, searchLabel }: {
  controls: ReturnType<typeof useListControls<Key>>; sorts: Record<Key, { label: string }>;
  count: string; placeholder: string; searchLabel: string;
}) {
  const { t } = useI18n();
  const Direction = controls.ascending ? ArrowUp : ArrowDown;
  const directionLabel = t(controls.ascending ? "ascending" : "descending");
  return <div className="flex flex-wrap items-center gap-2">
    <Input className="max-w-sm" value={controls.query} onChange={(event) => controls.setQuery(event.target.value)}
      placeholder={placeholder} aria-label={searchLabel} />
    <div className="ml-auto flex items-center gap-2">
      <span className="text-sm whitespace-nowrap text-muted-foreground tabular-nums">{count}</span>
      <Select className="w-48" value={controls.sortKey} aria-label={t("Sort by")}
        onChange={(event) => controls.setSortKey(event.target.value as Key)}>
        {(Object.entries(sorts) as [Key, { label: string }][]).map(([key, sort]) =>
          <option key={key} value={key}>{t("Sort by {label}", { label: t(sort.label) })}</option>)}
      </Select>
      <Button variant="outline" size="icon" aria-label={directionLabel} title={directionLabel}
        onClick={() => controls.setAscending((current) => !current)}><Direction /></Button>
    </div>
  </div>;
}

export function RecordRow({ onOpen, children, aside }: { onOpen: () => void; children: ReactNode; aside?: ReactNode }) {
  return <li>
    <button type="button" onClick={onOpen}
      className="flex w-full items-center gap-4 px-4 py-3 text-left transition-colors outline-none hover:bg-hover focus-visible:bg-hover active:bg-pressed">
      <span className="grid min-w-0 flex-1 gap-1.5">{children}</span>
      {aside && <span className="hidden shrink-0 gap-0.5 text-right text-xs text-muted-foreground tabular-nums sm:grid">{aside}</span>}
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </button>
  </li>;
}

export function DetailsSheet({ title, description, extra, details, entry, editLabel, canEdit, onSaved, onClose }: {
  title: string; description: string; extra?: ReactNode; details: [string, ReactNode][];
  entry: EditableReference; editLabel: string; canEdit: boolean;
  onSaved: (saved: EditableReference) => void; onClose: () => void;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  return <Sheet open onOpenChange={onClose}>
    <SheetContent className="flex flex-col gap-0 sm:max-w-lg">
      <SheetHeader className="gap-2 border-b p-6">
        <SheetTitle className="pr-8">{editing ? editLabel : title}</SheetTitle>
        <SheetDescription className="tabular-nums">{editing ? title : description}</SheetDescription>
        {!editing && extra}
      </SheetHeader>
      {editing ? <EditReferenceForm panel entry={entry} onCancel={() => setEditing(false)}
        onSaved={(saved) => { setEditing(false); onSaved(saved); }} />
        : <>
          <dl className="grid min-h-0 flex-1 content-start gap-x-6 gap-y-4 overflow-y-auto p-6 sm:grid-cols-[10rem_1fr]">
            {details.map(([label, value]) => <div key={label} className="grid gap-1 sm:col-span-2 sm:grid-cols-subgrid">
              <dt className="text-sm text-muted-foreground">{t(label)}</dt>
              <dd className="text-sm tabular-nums">{value}</dd>
            </div>)}
          </dl>
          {canEdit && <div className="flex justify-end border-t px-6 py-4">
            <Button onClick={() => setEditing(true)}><Pencil /> {editLabel}</Button>
          </div>}
        </>}
    </SheetContent>
  </Sheet>;
}
