//von Larissa erstellt für Homescreen
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTerm } from "@/features/terms/store";
import { dashboardService } from "./service";

const key = (termId: string, part?: string) =>
  part ? (["dashboard", termId, part] as const) : (["dashboard", termId] as const);

export function useDashboardTerm() {
  const termId = useTerm((s) => s.termId);
  return useQuery({ queryKey: key(termId, "term"), queryFn: () => dashboardService.getTerm(termId) });
}
export function useSummary() {
  const termId = useTerm((s) => s.termId);
  return useQuery({ queryKey: key(termId, "summary"), queryFn: () => dashboardService.getSummary(termId) });
}
export function useWorkflow() {
  const termId = useTerm((s) => s.termId);
  return useQuery({ queryKey: key(termId, "workflow"), queryFn: () => dashboardService.getWorkflow(termId) });
}
export function useConflicts() {
  const termId = useTerm((s) => s.termId);
  return useQuery({ queryKey: key(termId, "conflicts"), queryFn: () => dashboardService.getConflicts(termId) });
}
export function useSuggestions() {
  const termId = useTerm((s) => s.termId);
  return useQuery({ queryKey: key(termId, "suggestions"), queryFn: () => dashboardService.getSuggestions(termId) });
}
export function useActivities() {
  const termId = useTerm((s) => s.termId);
  return useQuery({ queryKey: key(termId, "activities"), queryFn: () => dashboardService.getActivities(termId) });
}

export function useApplySuggestion() {
  const qc = useQueryClient();
  const termId = useTerm((s) => s.termId);
  return useMutation({
    mutationFn: (id: string) => dashboardService.applySuggestion(termId, id),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(termId) }),
  });
}

export function useOptimize() {
  const qc = useQueryClient();
  const termId = useTerm((s) => s.termId);
  return useMutation({
    mutationFn: () => dashboardService.optimize(termId),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(termId) }),
  });
}