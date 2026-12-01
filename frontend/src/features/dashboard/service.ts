//von Larissa erstellt für Homescreen
import { mockDb, mockTerms } from "./mock";
import type { DashboardRepository, StepStatus } from "./types";

const wait = (ms = 350) => new Promise((r) => setTimeout(r, ms));
const SEVERITY_ORDER = { critical: 0, warning: 1, info: 2 } as const;

export const mockDashboardRepository: DashboardRepository = {
  async getTerm(termId) {
    await wait();
    const term = mockTerms.find((t) => t.id === termId);
    if (!term) throw new Error(`Unknown term: ${termId}`);
    return term;
  },

  async getSummary() {
    await wait();
    return {
      selectedExams: mockDb.selectedExams,
      scheduledExams: mockDb.scheduledExams,
      totalExams: mockDb.totalExams,
      openConflicts: mockDb.conflicts.length,
      scheduleHealth: mockDb.scheduleHealth,
      healthPotential: mockDb.suggestions.reduce((s, x) => s + x.impact, 0),
    };
  },

  async getWorkflow() {
    await wait();
    const open = mockDb.conflicts.length;
    const status = (done: boolean, current: boolean): StepStatus =>
      done ? "completed" : current ? "current" : "upcoming";
    return {
      title: "From inventory to published schedule",
      steps: [
        { id: "import", label: "Import", status: "completed" },
        { id: "select", label: "Select exams", status: "completed" },
        { id: "draft", label: "Generate draft", status: "completed" },
        { id: "resolve", label: "Resolve conflicts", status: status(open === 0, open > 0) },
        { id: "publish", label: "Publish", status: status(false, open === 0) },
      ],
      action:
        open > 0
          ? { label: `Resolve ${open} conflict${open === 1 ? "" : "s"}`, to: "/conflicts" }
          : { label: "Publish schedule", to: "/schedule" },
    };
  },

  async getConflicts() {
    await wait();
    return [...mockDb.conflicts].sort(
      (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity],
    );
  },

  async getSuggestions() {
    await wait();
    return [...mockDb.suggestions].sort((a, b) => b.impact - a.impact);
  },

  async getActivities() {
    await wait();
    return [...mockDb.activities].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  },

  async applySuggestion(_termId, suggestionId) {
    await wait(500);
    const s = mockDb.suggestions.find((x) => x.id === suggestionId);
    if (!s) throw new Error("Suggestion not found");
    mockDb.suggestions = mockDb.suggestions.filter((x) => x.id !== suggestionId);
    if (s.resolvesConflictId) {
      mockDb.conflicts = mockDb.conflicts.filter((c) => c.id !== s.resolvesConflictId);
    }
    mockDb.scheduleHealth = Math.min(100, mockDb.scheduleHealth + s.impact);
    mockDb.activities.unshift({
      id: `a${Date.now()}`,
      kind: "ai",
      title: "AI change applied",
      description: `Schedule health increased to ${mockDb.scheduleHealth}`,
      timestamp: new Date().toISOString(),
    });
  },

  async optimize() {
    await wait(1200); //Platzhalter, keine echte Logik
  },
};

export const dashboardService: DashboardRepository = mockDashboardRepository;