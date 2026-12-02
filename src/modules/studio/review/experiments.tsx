import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { Button, Field, Select, TextInput } from '@ui';
import { blindGradeSavedSchema, blindGradesResponseSchema, evaluationCasesSchema, experimentListSchema, experimentResponseSchema, type experimentRequestSchema } from '@contracts/ardentstudio.generated';
import { errorMessage } from '../../magnus/api/errors';
import { useMagnusResource } from '../../magnus/api/use-resource';
import { saveBlob } from '../../magnus/pages/agents/ardent/api';
import { idempotencyKey, segment, studio } from '../api/client';
import { listTemplates, type Snapshot, type TemplateSummary } from '../api/endpoints';

const metric = z.number().nullable();
const range = z.object({minimum:z.number(),maximum:z.number()}).nullable();
const armSchema = z.object({ defects: metric, elapsed_ms: metric, queue_ms: metric, human_review_ms:metric.optional(), provider_retries:metric.optional(), input_tokens: metric, output_tokens: metric,
  reviewer_findings:z.array(z.object({ field:z.string(),quote:z.string(),source:z.string(),issue:z.string(),assessment:z.string() })).nullish(),
  checks: z.array(z.object({label: z.string(), severity:z.string().optional(), passed: z.boolean().nullable()})), corrected: z.array(z.string()), introduced: z.array(z.string()) });
const reportSchema = z.object({
  paired_spread:z.object({defects:range,elapsed_ms:range}).optional(),
  pairs: z.array(z.object({ pair: z.number(), case_sha256: z.string(), baseline: armSchema, candidate: armSchema })),
  turns: z.array(z.object({ seq: z.number(), pair: z.number(), arm: z.string(), role: z.string(), ardent_id: z.string().nullable(),
    result: z.object({ state: z.string(), answer: z.string().nullable(), issue: z.string().nullable() }).nullable() })),
  coverage: z.object({ planned: z.number(), fully_scored: z.number(), candidate_wins: z.number(), candidate_regressions: z.number(), ties: z.number() })
});
type Request = z.infer<typeof experimentRequestSchema>;
type Experiment = z.infer<typeof experimentResponseSchema>;
const shown = (value: number | null) => value === null ? 'Unavailable' : value.toLocaleString();
function Results({ experiment }: { experiment: Experiment }) {
  const report = reportSchema.safeParse(experiment.report);
  if (!report.success) return <p>This report needs a compatible Studio version.</p>;
  const { coverage, pairs, turns } = report.data;
  const arms = ['baseline','candidate'] as const;
  const measures = ['elapsed_ms','queue_ms','input_tokens','output_tokens','defects'] as const;
  const totals = (arm: typeof arms[number], metric: typeof measures[number]) => {
    const observations = pairs.map(p=>p[arm][metric]);
    return observations.length && observations.every((v): v is number=>v!==null) ? observations.reduce((a,b)=>a+b,0) : null;
  };
  const baselineDefects=totals('baseline','defects'), candidateDefects=totals('candidate','defects');
  const net=baselineDefects===null || candidateDefects===null ? null : baselineDefects-candidateDefects;
  const extraPerCorrection=(metric:'elapsed_ms'|'input_tokens'|'output_tokens',divisor=1)=>{
    const a=totals('baseline',metric),b=totals('candidate',metric);
    return net && net>0 && a!==null && b!==null ? ((b-a)/net/divisor).toLocaleString(undefined,{maximumFractionDigits:2}):'Unavailable';
  };
  const uniqueCases = new Set(pairs.map(p=>p.case_sha256)).size;
  return <div className="grid gap-2">
    <p>{coverage.fully_scored} of {coverage.planned} pairs scored · {coverage.candidate_wins} candidate wins · {coverage.candidate_regressions} regressions · {coverage.ties} ties</p>
    <p>{uniqueCases} distinct {uniqueCases===1?'case':'cases'}. Repeats on the same packet share its difficulty. Human grading follows execution.</p>
    {net!==null && (net>0 ? <p>{net} fewer final defects. Per net correction, the candidate used {extraPerCorrection('elapsed_ms',1000)} additional seconds,
      {' '}{extraPerCorrection('input_tokens')} additional input tokens and {extraPerCorrection('output_tokens')} additional output tokens.</p> :
      <p>{net===0?'Both workflows finished with the same defect count.':`The candidate finished with ${-net} additional defects.`} Cost per net correction is undefined.</p>)}
    {report.data.paired_spread?.defects && <p>Observed difference per pair · {report.data.paired_spread.defects.minimum} to {report.data.paired_spread.defects.maximum} final defects.
      {report.data.paired_spread.elapsed_ms && ` Elapsed difference ranged from ${(report.data.paired_spread.elapsed_ms.minimum/1000).toFixed(2)} to ${(report.data.paired_spread.elapsed_ms.maximum/1000).toFixed(2)} seconds.`}</p>}
    <div className="overflow-x-auto"><table><caption>Workflow totals</caption>
      <thead><tr>{['Measure','Baseline','Candidate','Candidate minus baseline'].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{measures.map((key,i)=>{const a=totals('baseline',key),b=totals('candidate',key);
        return <tr key={key}><th scope="row">{['Elapsed (ms)','Queue (ms)','Input tokens','Output tokens','Final defects'][i]}</th>
          <td>{shown(a)}</td><td>{shown(b)}</td><td>{shown(a===null||b===null?null:b-a)}</td></tr>;})}</tbody></table></div>
    <div className="overflow-x-auto"><table><caption>Matched runs</caption>
      <thead><tr>{['Pair','Arm','Elapsed (s)','Input tokens','Output tokens','Defects'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{pairs.flatMap(pair => (['baseline','candidate'] as const).map(arm => {
        const row = pair[arm];
        return <tr key={pair.pair + arm}><td>{pair.pair}</td><td>{arm}</td><td>{row.elapsed_ms === null ? 'Pending' : (row.elapsed_ms/1000).toFixed(2)}</td>
          <td>{shown(row.input_tokens)}</td><td>{shown(row.output_tokens)}</td><td>{shown(row.defects)}</td></tr>;
      }))}</tbody></table></div>
    {pairs.map(pair => <details key={pair.pair}><summary>Inspect pair {pair.pair}</summary>
      <p>Case <code>{pair.case_sha256.slice(0,12)}</code></p>
      {(['baseline','candidate'] as const).map(arm => <div key={arm}><h4>{arm}</h4>
        {pair[arm].reviewer_findings?.map((f,i)=><p key={i}><strong>{f.field}</strong> · {f.source} · {f.issue} <q>{f.quote}</q> · {
          f.assessment==='draft_passed_check'?'Flagged field passed the independent check':f.assessment==='draft_failed_check'?'Flagged field failed the independent check':'Outside the scored rubric'}</p>)}
        {pair[arm].corrected.length>0 && <p>Corrected in revision · {pair[arm].corrected.join(', ')}</p>}
        {pair[arm].introduced.length>0 && <p>Introduced in revision · {pair[arm].introduced.join(', ')}</p>}
        {pair[arm].human_review_ms!==undefined && <p>Human grading time · {pair[arm].human_review_ms===null?'Unmeasured':pair[arm].human_review_ms+' ms'}</p>}
        <p>Provider retries · {shown(pair[arm].provider_retries ?? null)}</p>
        {pair[arm].checks.map((check,i) => <div key={i}>{check.label} · {check.passed === null ? 'Unscored' : check.passed ? 'Pass' : 'Defect'}{check.passed===false && check.severity ? ' · '+check.severity : ''}</div>)}
        {turns.filter(t => t.pair === pair.pair && t.arm === arm).map(t => <details key={t.seq}><summary>{t.role} · {t.result?.state ?? 'Pending'}</summary>
          <code>{t.ardent_id}</code>{t.result?.issue && <p>{t.result.issue}</p>}
          {t.result?.answer && <pre className="whitespace-pre-wrap break-words">{t.result.answer}</pre>}</details>)}
      </div>)}
    </details>)}
    <Button size="sm" onClick={() => saveBlob(new Blob([JSON.stringify(experiment,null,2)], { type: 'application/json' }), 'experiment-' + experiment.id + '.json')}>Export report</Button>
  </div>;
}

function BlindGrades({ base, experimentId, onDone }: { base:string; experimentId:string; onDone:()=>void }) {
  const path = base+'/experiments/'+segment(experimentId)+'/blind-grades';
  const queue=useMagnusResource(signal=>studio.get(path,blindGradesResponseSchema,{signal}),[path]);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const grade=queue.data?.pending[0];
  async function mark(passed:boolean) {
    if(!grade || saving)return;
    setSaving(true);setError('');
    try { await studio.post(path+'/'+segment(grade.id),blindGradeSavedSchema,{body:{passed},idempotencyKey:idempotencyKey()}); await queue.refresh(); }
    catch(e){setError(errorMessage(e));} finally {setSaving(false);}
  }
  return <section className="grid gap-2" aria-label="Blind grading">
    <h3>Blind grading</h3>
    {grade ? <><p>{grade.label} · {grade.criterion}</p><details><summary>Assignment</summary><pre className="whitespace-pre-wrap">{grade.prompt}</pre></details>
      <pre className="whitespace-pre-wrap">{grade.answer}</pre><div><Button disabled={saving} onClick={()=>void mark(true)}>Pass criterion</Button>
      <Button disabled={saving} onClick={()=>void mark(false)}>Fail criterion</Button></div></> : <p>{queue.loading?'Loading answers…':'No completed answer is awaiting a human grade.'}</p>}
    {(error || queue.error) ? <p role="alert">{error || errorMessage(queue.error)}</p> : null}
    <Button onClick={onDone}>Return to experiments</Button>
  </section>;
}

type Target = Request['baseline'];
function RevisionFields({ name, templates, tasks, value, onChange }: { name: string; templates: TemplateSummary[]; tasks: Snapshot['tasks'];
  value: Target; onChange: (value: Target) => void }) {
  const latest = templates.find(t => t.id === value.template_id)?.latest_version ?? 1;
  return <fieldset className="grid gap-2"><legend>{name}</legend>
    <Field label={name + ' template'}><Select value={value.template_id} options={[{value:'',label:'Choose a template'},...templates.map(t => ({value:t.id,label:t.name}))]}
      onChange={id => onChange({ ...value, template_id:id, version:templates.find(t => t.id === id)?.latest_version ?? 1 })} /></Field>
    <Field label={name + ' version'}><TextInput type="number" min={1} max={latest} value={String(value.version)} onChange={v => onChange({...value,version:Number(v)})}/></Field>
    <Field label={name + ' execution profile'}><Select value={value.source_task_id} options={[{value:'',label:'Choose a project agent'},...tasks.map(t => ({value:t.id,label:t.ardent.agent_ref ?? t.title}))]}
      onChange={id => onChange({...value,source_task_id:id})} /></Field>
  </fieldset>;
}

export function Experiments({ projectId, projectTasks, readOnly }: { projectId: string; projectTasks: Snapshot['tasks']; readOnly: boolean }) {
  const base = '/projects/' + segment(projectId);
  const [open,setOpen] = useState(false);
  const [selected,setSelected] = useState<string[]>([]);
  const [purpose,setPurpose] = useState<Request['purpose']>('compare_revisions');
  const blank = {template_id:'',version:1,source_task_id:''};
  const [baseline,setBaseline] = useState<Target>(blank);
  const [candidate,setCandidate] = useState<Target>(blank);
  const [model,setModel] = useState('');
  const [repeats,setRepeats] = useState(2);
  const [grading,setGrading] = useState<string>();
  const [current,setCurrent] = useState<Experiment>();
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const ongoing = useRef<AbortController | null>(null);
  const requestKey = useRef<{ body:string; key:string } | null>(null);
  const index = useMagnusResource(async signal => {
    const [cases, experiments] = await Promise.all([
      studio.get(base+'/evaluation-cases', evaluationCasesSchema,{signal}), studio.get(base+'/experiments',experimentListSchema,{signal})
    ]);
    return {cases:cases.cases, experiments:experiments.experiments};
  },[base],{enabled:open});
  const templates = useMagnusResource(signal => listTemplates({kind:'agent'}, signal),[base],{enabled:open && !readOnly});
  const tasks = projectTasks.filter((t,i,all) => t.ardent.agent_ref && t.ardent.task_id && all.findIndex(a => a.ardent.agent_ref===t.ardent.agent_ref && a.ardent.task_id)===i);
  useEffect(() => () => ongoing.current?.abort(),[projectId]);
  async function advance(experiment: Experiment) {
    const abort = new AbortController();
    ongoing.current = abort;
    let item = experiment;
    while (!abort.signal.aborted && item.state !== 'finished') {
      item = await studio.post(base+'/experiments/'+segment(item.id)+'/advance',experimentResponseSchema,{signal:abort.signal});
      if (abort.signal.aborted) return;
      setCurrent(item);
      if (item.state !== 'finished') await new Promise(resolve => setTimeout(resolve,1000));
    }
    if (!abort.signal.aborted) await index.refresh();
  }
  async function act(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setMessage('');
    try { await action(); }
    catch (err) { if (!(err instanceof DOMException && err.name === 'AbortError')) setMessage(errorMessage(err)); }
    finally { setBusy(false); ongoing.current=null; }
  }
  async function start() {
    const body = { cases:selected, purpose, baseline,candidate,model:model.trim(),repeats,budget:{input_tokens:18000,output_tokens:1536,seconds:180} };
    const text = JSON.stringify(body);
    if (requestKey.current?.body !== text) requestKey.current={body:text,key:idempotencyKey()};
    const created = await studio.post(base+'/experiments',experimentResponseSchema,{body,idempotencyKey:requestKey.current.key});
    requestKey.current=null; setCurrent(created); await index.refresh(); await advance(created);
  }
  return <details className="panel panel--sm" onToggle={e => setOpen(e.currentTarget.open)}><summary>Project evaluations</summary>
    {open ? <div className="grid gap-3">
      {index.error ? <p role="alert">{errorMessage(index.error)}</p> : null}
      {grading ? <BlindGrades key={grading} base={base} experimentId={grading} onDone={()=>setGrading(undefined)}/> : null}
      {index.data?.experiments.map(e => <div key={e.id} className="flex flex-wrap items-center gap-2"><button type="button" disabled={busy} className="text-left underline"
        onClick={() => { setGrading(undefined); void act(async () => setCurrent(await studio.get(base+'/experiments/'+segment(e.id),experimentResponseSchema))); }}>{e.created_at} · {e.state}</button>{!readOnly && e.state==='finished' && <Button size="sm" onClick={()=>{setCurrent(undefined);setGrading(e.id);}}>Grade answers</Button>}</div>)}
      {current ? <><Results experiment={current} />{current.state!=='finished' && !readOnly && !busy ? <Button onClick={() => void act(() => advance(current))}>Resume experiment</Button> : null}</> : null}
      {busy && ongoing.current ? <Button onClick={() => ongoing.current?.abort()}>Pause after submitted work</Button> : null}
      {!readOnly && index.data?.cases.length ? <>
        <Field label="Comparison"><Select value={purpose} onChange={v => setPurpose(v as Request['purpose'])} options={[
          {value:'compare_revisions',label:'Two agent revisions'},{value:'compare_reviewer',label:'Solo producer vs. producer and reviewer'}]} /></Field>
        <fieldset><legend>Held-out cases</legend>{index.data.cases.map(c => <label key={c.sha256} className="block">
          <input type="checkbox" checked={selected.includes(c.sha256)} onChange={e => setSelected(e.target.checked ? [...selected,c.sha256] : selected.filter(s => s!==c.sha256))} /> {c.title} · {c.sha256.slice(0,8)}
        </label>)}</fieldset>
        <RevisionFields name={purpose==='compare_reviewer'?'Producer':'Baseline'} templates={templates.data ?? []} tasks={tasks} value={baseline} onChange={setBaseline}/>
        <RevisionFields name={purpose==='compare_reviewer'?'Reviewer':'Candidate'} templates={templates.data ?? []} tasks={tasks} value={candidate} onChange={setCandidate}/>
        <Field label="Model or Emberpath alias"><TextInput value={model} onChange={setModel}/></Field>
        <Field label="Repeats per case"><Select value={String(repeats)} onChange={v=>setRepeats(Number(v))} options={[1,2,3,4].map(n=>({value:String(n),label:String(n)}))}/></Field>
        <p>Per arm: up to 18,000 input tokens, 1,536 output tokens and 180 seconds of model work. A reviewer arm shares that allowance across three calls. These isolated calls exercise the persona and supplied text. Verify installed skills, extensions and external tool grants in a managed smoke task.</p>
        <Button disabled={busy || !selected.length || !model.trim() || !baseline.template_id || !candidate.template_id || !baseline.source_task_id || !candidate.source_task_id} onClick={()=>void act(start)}>Run matched experiment</Button>
      </> : index.data?.cases.length===0 ? <p>Save a reviewed task as an evaluation to create the first case.</p> : null}
      {templates.error || message ? <p role="alert">{message || errorMessage(templates.error)}</p> : null}
    </div>:null}
  </details>;
}
