import { api } from '@/lib/api';
import type { Cycle, ImportRecord, Proposal, ReferenceData, Sitting } from './model';

export type Issue = { code: string; reason: string; severity: 'error' | 'warning' | 'information'; sittingKeys: string[]; params: Record<string, string | number | boolean | string[]> };
export type Notice = { code: string; severity: 'error' | 'warning'; params: Record<string, string | number> };
export type Pending = { code: string; missingSittings: number[]; reason: string };
export type Check = { valid: boolean; issues: Issue[]; pending: Pending[]; notices: Notice[]; readyForConfirmation: boolean; editRevision?: number };
export type CycleInputs = Omit<Cycle, 'id' | 'term' | 'year' | 'revision' | 'proposals' | 'nextProposalVersion' | 'archived' | 'currentProposalId'>;
export type StoredCycle = Pick<Cycle, 'id' | 'term' | 'year' | 'revision' | 'nextProposalVersion' | 'archived' | 'currentProposalId'> & { inputs: CycleInputs; proposals?: StoredProposal[] };
export type Snapshot = Pick<Proposal, 'constraints' | 'rooms' | 'events' | 'sittings' | 'registrationConflicts' | 'registrationSource'>;
export type StoredProposal = Omit<Proposal, keyof Snapshot> & { snapshot: Snapshot };
export type Generated = StoredProposal & Omit<Check, 'valid' | 'issues'> & { validation: Pick<Check, 'valid' | 'issues'>; changes: { code: string; number: number; before: Sitting | null; after: Sitting | null }[] };
export type Guards = { expectedCycleRevision: number; expectedReferenceRevision: number; expectedEditRevision?: number };
export type ReferenceDocument = { revision: number; reference: ReferenceData; imports: ImportRecord[]; referenceImportUndo?: { id: string; reference: ReferenceData } };
export type Resolution = { canonicalCodes: Record<string, string> };
export type LegacyImport = { expectedReferenceRevision: number; reference: ReferenceData; imports: ImportRecord[]; cycles: { term: Cycle['term']; year: number; inputs: CycleInputs; drafts: Pick<Proposal, 'events' | 'sittings'>[] }[] };
export type BatchSuggestion = { code: string; preferredDate?: string; releaseManual: boolean; draft: Pick<Proposal, 'events' | 'sittings'> };
const root = '/planning';
const post = <T>(path: string, body?: unknown) => api<T>(root + path, { method: 'POST', body: JSON.stringify(body) });
const put = <T>(path: string, body: unknown) => api<T>(root + path, { method: 'PUT', body: JSON.stringify(body) });
const id = encodeURIComponent;
export const planningApi = {
  reference: () => api<ReferenceDocument>(root + '/reference'),
  cycles: () => api<StoredCycle[]>(root + '/cycles'),
  cycle: (cycleId: string) => api<StoredCycle>(root + '/cycles/' + id(cycleId)),
  saveReference: (body: Omit<ReferenceDocument, 'revision'> & { expectedRevision: number }) => put<ReferenceDocument>('/reference', body),
  createCycle: (body: { term: Cycle['term']; year: number; inputs: CycleInputs }) => post<StoredCycle>('/cycles', body),
  saveCycle: (cycleId: string, body: { expectedRevision: number; inputs: CycleInputs }) => put<StoredCycle>('/cycles/' + id(cycleId), body),
  archive: (cycleId: string, revision: number) => post<StoredCycle>('/cycles/' + id(cycleId) + '/archive', { expectedRevision: revision }),
  generate: (cycleId: string, body: Guards & { previousProposalId?: string; expectedPreviousEditRevision?: number }) => post<Generated>('/cycles/' + id(cycleId) + '/proposals/generate', body),
  saveProposal: (proposalId: string, body: Guards & { draft: Pick<Proposal, 'events' | 'sittings'> }) => put<StoredProposal>('/proposals/' + id(proposalId), body),
  validate: (proposalId: string) => post<Check>('/proposals/' + id(proposalId) + '/validate'),
  confirm: (proposalId: string, body: Guards) => post<StoredProposal>('/proposals/' + id(proposalId) + '/confirm', body),
  suggestions: (proposalId: string, body: Guards & { code: string; number: number; preferredDate?: string; preferredSlot?: string; preferredRoom?: string; rebalance?: boolean; draft?: Pick<Proposal, 'events' | 'sittings'> }) => post<{ suggestions: Sitting[] }>('/proposals/' + id(proposalId) + '/suggestions', body),
  preview: (proposalId: string, body: Guards & { draft: Pick<Proposal, 'events' | 'sittings'> }) => post<{ validation: Pick<Check, 'valid' | 'issues'> } & Omit<Check, 'valid' | 'issues'>>('/proposals/' + id(proposalId) + '/preview', body),
  batches: (proposalId: string, body: Guards & BatchSuggestion) => post<{ suggestions: Sitting[] }>('/proposals/' + id(proposalId) + '/batch-suggestions', body),
  resolve: (reference: ReferenceData) => api<Resolution>('/scheduling/resolve-shared-exams', { method: 'POST', body: JSON.stringify({ reference, codes: [...new Set([...reference.exams.map(exam => exam.code), ...reference.mappings.flatMap(mapping => [mapping.code,mapping.sharedCode])])] }) }),
  importLegacy: (body: LegacyImport) => post<{ importedCycles: number; importedDrafts: number }>('/import-browser-workspace', body),
};
export type PlanningApi = typeof planningApi;
export function fromProposal(row: StoredProposal): Proposal {
  const { snapshot, ...metadata } = row;
  // Wire null optionals must not masquerade as empty strings in React controls.
  const clean = JSON.parse(JSON.stringify({ ...snapshot, ...metadata }), (_key, value) => value === null ? undefined : value) as Proposal;
  clean.events = snapshot.events.map(event => ({ ...JSON.parse(JSON.stringify(event), (_key, value) => value === null ? undefined : value), students: event.students ?? null }));
  return clean;
}
export function fromCycle(row: StoredCycle): Cycle {
  const { inputs, proposals, ...metadata } = row;
  return { ...inputs, ...metadata, proposals: (proposals || []).map(fromProposal) };
}
export function cycleInputs(cycle: Cycle): CycleInputs {
  const { id: _id, term: _term, year: _year, revision: _revision, proposals: _proposals, nextProposalVersion: _next, currentProposalId: _current, archived: _archived, ...inputs } = cycle;
  // Explicit destructuring prevents envelope fields from leaking into JSONB inputs.
  void [_id, _term, _year, _revision, _proposals, _next, _current, _archived];
  return inputs;
}
