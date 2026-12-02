import { useRef, useState } from 'react';
import { Button, Field, Select, TextArea, TextInput } from '@ui';
import { evaluationCaseInputSchema, evaluationCaseSchema } from '@contracts/ardentstudio.generated';
import { errorMessage } from '../../magnus/api/errors';
import { idempotencyKey, segment, studio } from '../api/client';
import type { z } from 'zod';

type Check = z.infer<typeof evaluationCaseInputSchema>['checks'][number];
export function SaveEvaluation({ projectId, task, revision, passage }: { projectId: string; task: { id: string; instructions_md: string }; revision: string; passage?: string | undefined }) {
  const [title, setTitle] = useState('');
  const [input, setInput] = useState('');
  const [kind, setKind] = useState<Check['kind']>('contains');
  const [label, setLabel] = useState('');
  const [severity,setSeverity]=useState<'major'|'minor'|'critical'>('major');
  const [field, setField] = useState('');
  const [expected, setExpected] = useState('');
  const [checks, setChecks] = useState<Check[]>([]);
  const [preview, setPreview] = useState<z.infer<typeof evaluationCaseInputSchema>>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const key = useRef('');
  function add() {
    try {
      const next = kind === 'human' ? { kind, label, criterion: expected } : kind === 'contains' ? { kind, label, expected }
        : { kind, label, field, expected: expected.trim().startsWith('[') ? JSON.parse(expected) as unknown : expected };
      const valid = evaluationCaseInputSchema.shape.checks.parse([...checks, { ...next, severity }]);
      setChecks(valid); setLabel(''); setExpected(''); setField(''); setMessage('');
    } catch { setMessage('Enter a check name and expected value. A JSON field needs a field name and a string or array of strings.'); }
  }
  function review() {
    const data = evaluationCaseInputSchema.safeParse({ title, input, checks, source_task_id: task.id, source_revision_id: revision });
    if (!data.success) { setMessage('Give the case a name, redacted input and at least one check.'); return; }
    setPreview(data.data); key.current = idempotencyKey(); setMessage('');
  }
  async function save() {
    if (!preview || busy) return;
    setBusy(true);
    try {
      const item = await studio.post(`/projects/${segment(projectId)}/evaluation-cases`, evaluationCaseSchema, { body: preview, idempotencyKey: key.current });
      setMessage('Saved case ' + item.sha256.slice(0,12) + '.'); setPreview(undefined);
    } catch (err) { setMessage(errorMessage(err)); }
    finally { setBusy(false); }
  }
  return <details className="panel panel--sm"><summary>Save as evaluation</summary>
    {preview ? <div className="grid gap-2">
      <p>These fields will be saved to this project. Only the input goes to the agent.</p>
      <pre className="whitespace-pre-wrap break-words">{JSON.stringify(preview,null,2)}</pre>
      <div><Button disabled={busy} onClick={() => setPreview(undefined)}>Edit</Button> <Button disabled={busy} onClick={() => void save()}>Save case</Button></div>
    </div> : <div className="grid gap-2">
      <Field label="Case name"><TextInput value={title} maxLength={200} onChange={setTitle} /></Field>
      <div className="flex flex-wrap gap-2">
        {task.instructions_md ? <Button size="sm" onClick={() => setInput(v => [v,task.instructions_md].filter(Boolean).join('\n'))}>Include task instructions</Button> : null}
        {passage ? <Button size="sm" onClick={() => setInput(v => [v,passage].filter(Boolean).join('\n'))}>Include selected passage</Button> : null}
      </div>
      <Field label="Input for the agent" hint="Remove private text before saving."><TextArea value={input} maxLength={12000} onChange={setInput} /></Field>
      <Field label="Check type"><Select value={kind} onChange={v => setKind(v as Check['kind'])} options={[{value:'contains',label:'Contains text'},{value:'json_field',label:'JSON field matches'},{value:'human',label:'Human review'}]} /></Field>
      <Field label="Defect severity"><Select value={severity} onChange={v=>setSeverity(v as typeof severity)} options={['minor','major','critical'].map(v=>({value:v,label:v}))}/></Field>
      <Field label="Check name"><TextInput value={label} onChange={setLabel} /></Field>
      {kind === 'json_field' ? <Field label="JSON field"><TextInput value={field} onChange={setField} /></Field> : null}
      <Field label={kind === 'human' ? 'Review criterion' : 'Expected value'}><TextInput value={expected} onChange={setExpected} /></Field>
      <Button size="sm" onClick={add}>Add check</Button>
      {checks.map((check,i) => <div key={i}>{check.label} <Button size="sm" onClick={() => setChecks(checks.filter((_,j) => j !== i))}>Remove</Button></div>)}
      <Button size="sm" onClick={review}>Preview saved case</Button>
    </div>}
    {message ? <p role="status">{message}</p> : null}
  </details>;
}
