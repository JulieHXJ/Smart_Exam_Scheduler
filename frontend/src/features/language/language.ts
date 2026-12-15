import { create } from "zustand";
import { persist } from "zustand/middleware";
import { german, germanPatterns } from "./de";

export type Language = "en" | "de";
type Values = Record<string, string | number>;

export const useLanguage = create<{
  language: Language;
  setLanguage: (language: Language) => void;
}>()(persist((set) => ({
  language: "en",
  setLanguage: (language) => set({ language }),
}), { name: "smart-exam-language" }));

/**
 * Server messages carry file data (row numbers, titles, terms), so they are matched by pattern.
 * "$1" inserts a group as is; "$t1" translates the group too, for a message nested in another.
 */
function germanFromPattern(message: string): string | undefined {
  for (const [pattern, template] of germanPatterns) {
    const match = pattern.exec(message);
    if (match) return template.replace(/\$(t?)(\d)/g, (_, nested: string, group: string) =>
      nested ? translate("de", match[Number(group)] ?? "") : match[Number(group)] ?? "");
  }
}

export function translate(language: Language, message: string, values?: Values): string {
  const localized = language !== "de" ? message
    : Object.hasOwn(german, message) ? german[message] : germanFromPattern(message) ?? message;
  return values ? localized.replace(/\{(\w+)\}/g, (token, key: string) => String(values[key] ?? token)) : localized;
}

export function useI18n() {
  const language = useLanguage((state) => state.language);
  return { language, t: (message: string, values?: Values) => translate(language, message, values) };
}
