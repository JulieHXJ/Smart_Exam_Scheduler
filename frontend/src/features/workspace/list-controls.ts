import { useState } from "react";

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

export type SortOption<Row> = { label: string; value: (row: Row) => string | number };

/** Sorts by the chosen value, empty values last, then by `name` so equal rows keep a stable order. */
export function sortRows<Row>(rows: Row[], sort: SortOption<Row>, ascending: boolean, name: (row: Row) => string) {
  return [...rows].sort((left, right) => {
    const [a, b] = [String(sort.value(left)).trim(), String(sort.value(right)).trim()];
    if (!a || !b) return Number(!a) - Number(!b) || collator.compare(name(left), name(right));
    return collator.compare(a, b) * (ascending ? 1 : -1) || collator.compare(name(left), name(right));
  });
}

export function useListControls<Key extends string>(initial: Key) {
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<Key>(initial);
  const [ascending, setAscending] = useState(true);
  const search = query.trim().toLowerCase();
  const matches = (values: (string | undefined)[]) => values.some((value) => value?.toLowerCase().includes(search));
  return { query, setQuery, sortKey, setSortKey, ascending, setAscending, matches };
}
