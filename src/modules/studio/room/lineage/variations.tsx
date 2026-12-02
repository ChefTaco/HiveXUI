import { useEffect, useRef, useState } from 'react';
import { Button, Field, TextArea } from '@ui';
import { variationResultSchema, variationSchema, variationsResponseSchema } from '@contracts/ardentstudio.generated';
import { errorMessage } from '../../../magnus/api/errors';
import { useMagnusResource } from '../../../magnus/api/use-resource';
import { idempotencyKey, segment, studio } from '../../api/client';
import type { ArdentAttempt } from '../../api/execution';

function VariationResult({ path }: { path: string }) {
  const run = useMagnusResource(signal => studio.get(path, variationResultSchema, { signal }), [path]);
  const live = run.data?.state === 'queued' || run.data?.state === 'running';
  useEffect(() => {
    if (!live || run.error) return;
    const timer = window.setInterval(() => { if (!document.hidden) void run.refresh(); }, 3000);
    return () => window.clearInterval(timer);
  }, [live, run.refresh, run.error]);
  return (
    <div aria-live="polite">
      {run.error ? <><p>{errorMessage(run.error)}</p><Button size="sm" onClick={() => void run.refresh()}>Retry status</Button></> : null}
      {run.data ? <>
        <p>{run.data.state}</p>
        {run.data.result ? <pre className="whitespace-pre-wrap break-words">{run.data.result}</pre> : null}
        {run.data.error ? <p>{run.data.error}</p> : null}
      </> : null}
    </div>
  );
}

export function Variations({ taskId, attempt, archived }: { taskId: string; attempt: ArdentAttempt; archived: boolean }) {
  const [open, setOpen] = useState(false);
  const [change, setChange] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState('');
  const submission = useRef<{ change: string; key: string } | null>(null);
  const path = `/tasks/${segment(taskId)}/variations`;
  const list = useMagnusResource(signal => studio.get(path, variationsResponseSchema, { signal }), [taskId], { enabled: open });
  const writes = attempt.lineage?.tools.filter(tool => tool.effect && tool.effect !== 'read') ?? [];
  async function submit() {
    if (busy || !change.trim()) return;
    if (submission.current?.change !== change) submission.current = { change, key: idempotencyKey() };
    setBusy(true);
    setError('');
    try {
      const record = await studio.post(path, variationSchema, {
        body: { change: change.trim(), source_attempt: attempt.ardentTaskId }, idempotencyKey: submission.current.key
      });
      setSelected(record.variation_id);
      setChange('');
      submission.current = null;
      await list.refresh();
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }
  return (
    <details onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>Try a variation</summary>
      {open ? <div className="grid gap-2 p-2">
        <p className="m-0">The profile generates one fresh text response from the original objective, supplied sources, and recorded write outcomes. The comparison requests up to 16,000 input tokens, 2,048 output tokens and 120 seconds. The profile can impose a lower ceiling.</p>
        {writes.length ? <ul>{writes.map(write => <li key={write.call_id}>{write.name} · {write.state}</li>)}</ul> : null}
        {archived ? null : <>
          <Field label="What should change?"><TextArea value={change} maxLength={4000} disabled={busy} onChange={setChange} /></Field>
          <Button size="sm" disabled={busy || !change.trim() || Boolean(list.error)} onClick={() => void submit()}>{busy ? 'Submitting…' : 'Run comparison'}</Button>
        </>}
        {error || list.error ? <p role="alert">{error || errorMessage(list.error)}</p> : null}
        {list.data?.variations.filter(item => item.source_attempt === attempt.ardentTaskId).map(item => (
          <button type="button" key={item.variation_id} onClick={() => setSelected(item.variation_id)} className="text-left underline">{item.change_text}</button>
        ))}
        {selected ? <VariationResult key={selected} path={`${path}/${segment(selected)}`} /> : null}
      </div> : null}
    </details>
  );
}
