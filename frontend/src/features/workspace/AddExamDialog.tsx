import { useState } from 'react';
import { useI18n } from '@/features/language/language';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, Notice, Select } from './fields';
import { useWorkspace } from './store';
import { failureText } from './feedback';
import type { ExamDefinition } from './model';
export function AddExamDialog({ initialCode = '', initialTitle = '', onClose }: { initialCode?: string; initialTitle?: string; onClose: () => void }) {
  const { t } = useI18n();
  const [exam, setExam] = useState<ExamDefinition>({ code: initialCode, title: initialTitle, duration: 90, program: '', spo: '', semester: '', requirement: 'Elective', format: 'written', examiner: '' });
  const [error, setError] = useState('');
  const busy = useWorkspace(s => s.busy || s.needsReload);
  const save = useWorkspace(s => s.importData);
  return <Dialog open onOpenChange={onClose}><DialogContent>
    <DialogHeader><DialogTitle>{t('Add exam')}</DialogTitle><DialogDescription>{t('Add an exam to Reference Data. Generate a new draft to include it in planning.')}</DialogDescription></DialogHeader>
    <form className="grid gap-3" onSubmit={async e => {
      e.preventDefault();
      try {
        const row = { ...exam, code: exam.code.trim(), title: exam.title.trim(), program: exam.program.trim(), spo: exam.spo.trim(), origin: 'manual' };
        if (useWorkspace.getState().reference.exams.some(item => item.code && item.code === row.code && item.program === row.program && item.spo === row.spo)) throw new Error('A record with this identifier already exists.');
        await save({ kind: 'exams', rows: [row] }, 'Manual reference exam'); onClose();
      } catch (error) { setError(failureText(error)); }
    }}>
      {(['code', 'title', 'program', 'spo', 'semester', 'examiner'] as const).map(key => <Field key={key} label={t(({ code: 'Exam code', title: 'Exam title', program: 'Programme', spo: 'SPO', semester: 'Recommended semester', examiner: 'Examiner' })[key])}>
        <Input required={['title','program','spo'].includes(key)} value={exam[key]} onChange={e => setExam({ ...exam, [key]: e.target.value })} />
      </Field>)}
      <Field label={t('Format')}><Select value={exam.format} onChange={e => setExam({ ...exam, format: e.target.value as ExamDefinition['format'] })}><option value="written">{t('Written')}</option><option value="digital">{t('Digital')}</option><option value="other">{t('Other')}</option></Select></Field>
      <Field label={t('Duration (minutes)')}><Input required type="number" min="1" max="1440" value={exam.duration} onChange={e => setExam({ ...exam, duration: Number(e.target.value) })} /></Field>
      {error && <Notice error>{t(error)}</Notice>}<DialogFooter><Button type="submit" disabled={busy}>{t('Add exam')}</Button></DialogFooter>
    </form>
  </DialogContent></Dialog>;
}
