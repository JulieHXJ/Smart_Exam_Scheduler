import { cycleInputs, type LegacyImport } from './api';
import type { Cycle, ImportRecord, ReferenceData } from './model';
export const legacyKey = 'smart-exam-local-workspace-v1';
export function browserBackup(storage: Pick<Storage, 'getItem'>) {
  const raw = storage.getItem(legacyKey);
  if (!raw) return undefined;
  const parsed = JSON.parse(raw) as { state?: { reference?: ReferenceData; imports?: ImportRecord[]; cycles?: Cycle[] } };
  if (!parsed.state?.reference || !Array.isArray(parsed.state.cycles)) throw new Error('The browser workspace is incomplete. Download its backup before making changes.');
  const state = parsed.state;
  const content: Omit<LegacyImport, 'expectedReferenceRevision'> = {
    reference: state.reference!, imports: state.imports ?? [],
    cycles: state.cycles!.map(cycle => ({ term: cycle.term, year: cycle.year, inputs: cycleInputs(cycle), drafts: [...cycle.proposals].sort((a,b) => a.version-b.version).map(proposal => ({ events: proposal.events, sittings: proposal.sittings })) })),
  };
  return { raw, content };
}
