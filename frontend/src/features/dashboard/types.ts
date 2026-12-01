//erstellt von Larissa für Homescreen
export type Severity = "critical" | "warning" | "info";
export type StepStatus = "completed" | "current" | "upcoming";
export type TermStatus = "planning" | "published" | "archived";
export type ActivityKind = "import" | "draft" | "ai";

export interface ExaminationTerm {
  id: string;
  label: string;
  description: string;
  status: TermStatus;
}

export interface DashboardSummary {
  selectedExams: number;
  scheduledExams: number;
  totalExams: number;
  openConflicts: number;
  scheduleHealth: number; // 0–100
  healthPotential: number;
}

export interface WorkflowStep {
  id: string;
  label: string;
  status: StepStatus;
}

export interface WorkflowProgress {
  title: string;
  steps: WorkflowStep[];
  action: { label: string; to: string };
}

export interface Conflict {
  id: string;
  title: string;
  description: string;
  affectedStudents: number;
  severity: Severity;
}

export interface AiSuggestion {
  id: string;
  title: string;
  description: string;
  impact: number;
  resolvesConflictId?: string;
}

export interface Activity {
  id: string;
  kind: ActivityKind;
  title: string;
  description: string;
  timestamp: string; // ISO 8601
}

export interface DashboardRepository {
  getTerm(termId: string): Promise<ExaminationTerm>;
  getSummary(termId: string): Promise<DashboardSummary>;
  getWorkflow(termId: string): Promise<WorkflowProgress>;
  getConflicts(termId: string): Promise<Conflict[]>;
  getSuggestions(termId: string): Promise<AiSuggestion[]>;
  getActivities(termId: string): Promise<Activity[]>;
  applySuggestion(termId: string, suggestionId: string): Promise<void>;
  optimize(termId: string): Promise<void>;
}