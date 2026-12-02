//von Larissa für Homescreen
import { create } from "zustand";

type TermStore = { termId: string; setTermId: (id: string) => void };

export const useTerm = create<TermStore>((set) => ({
  termId: "ws2026",
  setTermId: (termId) => set({ termId }),
}));