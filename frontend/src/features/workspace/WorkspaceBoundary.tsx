import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useI18n } from '@/features/language/language';
import { useAuth } from '@/features/auth/store';
import { isDemo } from '@/lib/demo';
import { Notice } from './fields';
import { browserBackup, legacyKey } from './browser-migration';
import { useWorkspace } from './store';

export function WorkspaceBoundary({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const status = useWorkspace(s => s.status), busy = useWorkspace(s => s.busy), error = useWorkspace(s => s.error);
  const load = useWorkspace(s => s.load), clear = useWorkspace(s => s.clear);
  const owner = useAuth(s => s.user?.email);
  useEffect(() => { void load().catch(() => {}); return clear; }, [load, clear, owner]);
  return <>
    {isDemo && <Notice>{t('Read-only demo · Sample reference data only. Sign in to the deployed application to plan exams.')}</Notice>}
    {error && <Notice error>{t(error)}</Notice>}
    <div className="mb-4 flex flex-wrap items-center gap-3 text-sm text-muted-foreground" aria-live="polite">
      <span>{busy ? t('Loading…') : isDemo ? t('Reference data') : t('Planning data is saved on the server.')}</span>
      {!isDemo && <Button size="sm" variant="outline" disabled={busy} onClick={() => void load().catch(() => {})}>{t('Reload workspace')}</Button>}
    </div>
    {!isDemo && status === 'ready' && <BrowserMigration />}
    {status === 'ready' ? <fieldset disabled={busy} className="min-w-0">{children}</fieldset> : <Notice>{status === 'error' ? t('The workspace could not be loaded. Retry before making changes.') : t('Loading…')}</Notice>}
  </>;
}
function BrowserMigration() {
  const { t } = useI18n();
  const admin = useAuth(s => s.user?.role === 'admin');
  const [local] = useState(() => {
    try { const raw = window.localStorage.getItem(legacyKey); let backup; try { backup = browserBackup(window.localStorage); } catch { /* Raw backup is still downloadable. */ } return { raw, backup }; } catch { return { raw: null, backup: undefined }; }
  });
  const backup = local.backup;
  const [open, setOpen] = useState(false), [copied, setCopied] = useState(false);
  const [includeDrafts, setIncludeDrafts] = useState(true);
  const busy = useWorkspace(s => s.busy);
  const migrate = useWorkspace(s => s.importLegacy), load = useWorkspace(s => s.load);
  if (!admin || copied || !local.raw) return null;
  function download() {
    const raw = local.raw;
    if (!raw) return;
    const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'smart-exam-browser-backup.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <section className="mb-4 grid gap-2 rounded-lg border p-3 text-sm">
    <p>{t('An older workspace is stored in this browser. It has not been uploaded or deleted.')}</p>
    <div className="flex gap-2"><Button size="sm" variant="outline" onClick={download}>{t('Download browser backup')}</Button>
      {backup && <Button size="sm" variant="outline" disabled={busy} onClick={() => setOpen(true)}>{t('Copy browser workspace to server')}</Button>}</div>
    {open && <Dialog open onOpenChange={setOpen}><DialogContent>
      <DialogHeader><DialogTitle>{t('Copy browser workspace to server?')}</DialogTitle><DialogDescription>
        {t('This only works when the server workspace is empty. All historical proposals become review drafts using the current cycle inputs. Confirmed status is not imported. The browser backup is retained.')}
      </DialogDescription></DialogHeader>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={includeDrafts} onChange={event => setIncludeDrafts(event.target.checked)} />{t('Include historical proposals as review drafts')}</label>
      <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>{t('Cancel')}</Button><Button disabled={busy} onClick={() => {
        if (!backup) return;
        void migrate({ ...backup.content, cycles: backup.content.cycles.map(cycle => ({ ...cycle, drafts: includeDrafts ? cycle.drafts : [] })) }).then(async () => { await load(); setCopied(true); setOpen(false); }).catch(() => {});
      }}>{t('Copy as review drafts')}</Button></DialogFooter>
    </DialogContent></Dialog>}
  </section>;
}
