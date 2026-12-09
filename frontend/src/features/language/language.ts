import { create } from "zustand";
import { persist } from "zustand/middleware";
import { german } from "./de";

export type Language = "en" | "de";
type Values = Record<string, string | number>;

export const useLanguage = create<{
  language: Language;
  setLanguage: (language: Language) => void;
}>()(persist((set) => ({
  language: "en",
  setLanguage: (language) => set({ language }),
}), { name: "smart-exam-language" }));

export function translate(language: Language, message: string, values?: Values) {
  const localized = language === "de" && Object.hasOwn(german, message) ? german[message] : message;
  return values ? localized.replace(/\{(\w+)\}/g, (token, key: string) => String(values[key] ?? token)) : localized;
}

export function useI18n() {
  const language = useLanguage((state) => state.language);
  return { language, t: (message: string, values?: Values) => translate(language, message, values) };
}
