//von Larissa erstellt für Homescreen
import { format, isToday, isYesterday } from "date-fns";

export const formatNumber = (n: number) => new Intl.NumberFormat("en").format(n);

export const formatPercent = (part: number, total: number) =>
  total > 0 ? `${Math.round((part / total) * 100)}%` : "–";

export const formatLongDate = (d = new Date()) => format(d, "EEEE, d MMMM").toUpperCase();

export function greetingFor(d = new Date()) {
  const h = d.getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export function formatActivityTime(iso: string) {
  const d = new Date(iso);
  const time = format(d, "HH:mm");
  if (isToday(d)) return `Today, ${time}`;
  if (isYesterday(d)) return `Yesterday, ${time}`;
  return `${format(d, "d MMM")}, ${time}`;
}