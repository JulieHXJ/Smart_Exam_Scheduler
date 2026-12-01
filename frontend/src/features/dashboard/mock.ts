//von Larissa erstellt für Homescreen
import { setHours, setMinutes, subDays } from "date-fns";
import type { Activity, AiSuggestion, Conflict, ExaminationTerm } from "./types";

const at = (daysAgo: number, h: number, m: number) =>
  setMinutes(setHours(subDays(new Date(), daysAgo), h), m).toISOString();

export const mockTerms: ExaminationTerm[] = [
  {
    id: "ws2026",
    label: "Winter semester 2026/27",
    description:
      "Winter semester 2026/27 is in progress. You're close to a publish-ready schedule.",
    status: "planning",
  },
  {
    id: "ss2026",
    label: "Summer semester 2026",
    description: "Summer semester 2026 has been published.",
    status: "published",
  },
];

export const mockDb = {
  selectedExams: 142,
  scheduledExams: 159,
  totalExams: 184,
  scheduleHealth: 92,
  conflicts: [
    {
      id: "c1",
      title: "IN2 students have two exams on the same day",
      description:
        "Algorithms & Data Structures and Discrete Mathematics are both scheduled on 27 Jan.",
      affectedStudents: 43,
      severity: "critical",
    },
    {
      id: "c2",
      title: "M1.01 is assigned twice",
      description: "Two written exams partially overlap between 10:30 and 12:00.",
      affectedStudents: 191,
      severity: "critical",
    },
    {
      id: "c3",
      title: "Prof. Lang exceeds correction workload",
      description:
        "Three large exams with 238 submissions are scheduled within four days.",
      affectedStudents: 238,
      severity: "warning",
    },
  ] as Conflict[],
  suggestions: [
    {
      id: "s1",
      title: "Move Discrete Mathematics",
      description: "Resolve same-day conflict for IN2",
      impact: 4,
      resolvesConflictId: "c1",
    },
    {
      id: "s2",
      title: "Move UX Engineering to morning",
      description: "Avoid afternoon heat in J3.19",
      impact: 2,
    },
    {
      id: "s3",
      title: "Balance Prof. Lang's workload",
      description: "Move exam one day earlier",
      impact: 1,
      resolvesConflictId: "c3",
    },
  ] as AiSuggestion[],
  activities: [
    {
      id: "a1",
      kind: "import",
      title: "Modulhandbuch imported",
      description: "18 exams updated · 4 new",
      timestamp: at(0, 9, 42),
    },
    {
      id: "a2",
      kind: "draft",
      title: "Draft v3 saved",
      description: "By Maria Keller",
      timestamp: at(1, 16, 18),
    },
    {
      id: "a3",
      kind: "ai",
      title: "2 AI changes applied",
      description: "Schedule health increased to 92",
      timestamp: at(1, 14, 5),
    },
  ] as Activity[],
};