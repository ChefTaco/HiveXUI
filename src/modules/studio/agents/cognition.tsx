import { Comparison } from './cognition-comparison';
import { useState } from 'react';
import { z } from 'zod';
import { Badge, Button, Panel, TableFrame } from '@ui';
import {
  cognitionAdmissionSchema,
  cognitionEventsSchema,
  cognitionStatusSchema,
} from '@contracts/ardentstudio.generated';
import { useMagnusResource } from '../../magnus/api/use-resource';
import { studio } from '../api/client';
import { agentPath, listDevelopment } from './api';
import { Loaded, when } from './shared';
import type { AgentContext } from './page';

const counts = z.object({ 'held-out': z.number(), regression: z.number() });
const summarySchema = z.object({
  run: z.string().uuid(),
  activated: z.boolean(),
  activeRevision: z.string().nullable(),
  hypothesis: z.object({ claim: z.string(), predicted_failure: z.string(), strategy: z.string() }).nullable(),
  result: z.object({
    status: z.string(),
    counts: z.object({ baseline: counts, generic: counts, candidate: counts }),
    forecasts: z.object({ assigned: z.number(), resolved: z.number(), brier: z.number().nullable() }),
  }),
  models: z.array(z.string()),
  calls: z.number(),
});
type Summary = z.infer<typeof summarySchema>;
function summary(value: string) {
  try {
    return summarySchema.safeParse(JSON.parse(value)).data;
  } catch {
    return undefined;
  }
}
function studyLink(body: string) {
  try {
    const record = z
      .object({
        schema: z.literal('lucent/1'),
        task: z.string().uuid().optional(),
        run: z.string().uuid().optional(),
      })
      .parse(JSON.parse(body));
    return record.task ?? record.run;
  } catch {
    return undefined;
  }
}
function Results({ value }: { value: Summary }) {
  const { result, hypothesis } = value;
  return (
    <Panel title="Study results" actions={<Badge>{result.status}</Badge>}>
      {hypothesis && (
        <>
          <h4>Self-model hypothesis</h4>
          <p>{hypothesis.claim}</p>
          <p>
            <strong>Prediction</strong> {hypothesis.predicted_failure}
          </p>
        </>
      )}
      <TableFrame label="Answer and source correctness">
        <table>
          <thead>
            <tr>
              <th>Condition</th>
              <th>Held-out correct / 12</th>
              <th>Regression correct / 4</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(result.counts).map(([name, count]) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                <td>{count['held-out']}</td>
                <td>{count.regression}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
      <p>
        {result.forecasts.resolved} of {result.forecasts.assigned} forecasts scored · Brier score{' '}
        {result.forecasts.brier?.toFixed(3) ?? 'unavailable'}
      </p>
      <p>
        {value.calls} model calls · {value.models.join(', ') || 'Provider model unavailable'}
      </p>
      <p>
        Policy {value.activated ? 'activated' : 'retained'} · {value.activeRevision ?? 'baseline'}
      </p>
    </Panel>
  );
}
const evidenceViews = {
  all: 'All evidence',
  observation: 'Observations',
  belief: 'Self-model',
  attention: 'Attention manifests',
  predictions: 'Predictions',
  resolution: 'Outcomes',
  workspace: 'Workspace',
  usage: 'Usage',
  challenge: 'Challenges',
  decision: 'Policy decisions',
  memory_projection: 'Memory projections',
};
function Evidence({ path, run, updated }: { path: string; run: string; updated: () => void }) {
  const [view, setView] = useState('all');
  const [failure, setFailure] = useState('');
  const [pending, setPending] = useState(false);
  const report = useMagnusResource(
    async (signal) => {
      const base = path + '/runs/' + encodeURIComponent(run);
      const first = await studio.get(base, cognitionEventsSchema, { signal });
      const events = [...first.events];
      let cursor = first.next;
      while (cursor !== null) {
        const page = await studio.get(base, cognitionEventsSchema, { query: { after: cursor }, signal });
        events.push(...page.events);
        if (page.next === null || page.next <= cursor) break;
        cursor = page.next;
      }
      return { ...first, events };
    },
    [path, run],
  );
  async function cancel() {
    setPending(true);
    setFailure('');
    try {
      await studio.post(path + '/runs/' + encodeURIComponent(run) + '/cancel', cognitionAdmissionSchema, {
        body: {},
      });
      await report.refresh();
      updated();
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Cancellation failed');
    } finally {
      setPending(false);
    }
  }
  return (
    <Loaded resource={report} title="Study evidence is unavailable">
      {(data) => {
        function download() {
          const url = URL.createObjectURL(
            new Blob([JSON.stringify({ schema: 'lucent-evidence/1', ...data }, null, 2)], {
              type: 'application/json',
            }),
          );
          const link = document.createElement('a');
          link.href = url;
          link.download = 'lucent-' + run + '.json';
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
        return (
          <Panel title="Evidence inspector" actions={<Badge>{data.state}</Badge>}>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => {
                  void report.refresh();
                  updated();
                }}
              >
                Refresh evidence
              </Button>
              <Button onClick={download}>Export JSON</Button>
              {['queued', 'running'].includes(data.state) && (
                <Button disabled={pending} onClick={() => void cancel()}>
                  Cancel study
                </Button>
              )}
            </div>
            {(data.error || failure) && <p role="alert">{data.error || failure}</p>}
            <label className="block my-3">
              Show evidence{' '}
              <select value={view} onChange={(e) => setView(e.target.value)}>
                {Object.entries(evidenceViews).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {data.events.length === 0 && <p>No cognitive evidence has been recorded for this run.</p>}
            {data.events
              .filter(
                (e) =>
                  view === 'all' ||
                  e.kind === 'lucent_' + view ||
                  (view === 'belief' && e.kind === 'lucent_belief_revision') ||
                  (view === 'workspace' && e.kind === 'lucent_workspace_receipt'),
              )
              .map((e) => (
                <details key={e.sequence} className="border-t border-border py-2">
                  <summary>
                    {e.kind.replace(/^lucent_/, '').replaceAll('_', ' ')} · {when(e.created_ms)}
                  </summary>
                  <pre className="whitespace-pre-wrap break-all">{JSON.stringify(e.detail, null, 2)}</pre>
                </details>
              ))}
          </Panel>
        );
      }}
    </Loaded>
  );
}
export function CognitionTab({ context }: { context: AgentContext }) {
  const ref = context.agentRef,
    path = agentPath(ref, '/cognition');
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const cap = useMagnusResource((signal) => studio.get(path, cognitionStatusSchema, { signal }), [path]);
  const history = useMagnusResource(
    async (signal) => {
      const records = [];
      let after: string | undefined;
      do {
        const page = await listDevelopment(ref, { kind: 'lucent', limit: 100, after }, signal);
        records.push(...page.records.filter((r) => r.author === 'runtime' && r.epistemic === 'observed'));
        after = page.next ?? undefined;
      } while (after);
      return records.reverse();
    },
    [ref],
    { enabled: cap.data?.supported === true },
  );
  async function start(study: 'evidence-selection/1' | 'future-effective/1') {
    setPending(true);
    setError('');
    try {
      const request_id = crypto.randomUUID();
      const run = await studio.post(path + '/runs', cognitionAdmissionSchema, {
        body: { study, request_id },
        idempotencyKey: request_id,
      });
      setSelected(run.task_id);
      await history.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Study could not start');
    } finally {
      setPending(false);
    }
  }
  const studies = (history.data ?? []).flatMap((r) => {
    const value = summary(r.body);
    return value ? [{ value, date: r.created_at }] : [];
  });
  const mode = (history.data ?? []).reduce<string | undefined>((latest, record) => {
    if (latest || !['Lucent ready', 'Cognition mode changed'].includes(record.title)) return latest;
    try {
      return z
        .object({
          schema: z.literal('lucent/1'),
          mode: z.enum(['off', 'observe', 'advise', 'automatic-within-policy']),
        })
        .parse(JSON.parse(record.body)).mode;
    } catch {
      return undefined;
    }
  }, undefined);
  const current = selected || studies[0]?.value.run || '';
  const result = studies.find((s) => s.value.run === current);
  return (
    <Loaded resource={cap} title="Lucent capability unavailable">
      {(capability) =>
        capability.supported ? (
          <div className="page-stack">
            <Panel title="Cognitive Development Lab" actions={<Badge>Lucent v{capability.version}</Badge>}>
              {mode && (
                <p>
                  Latest reported mode <strong>{mode}</strong>
                </p>
              )}
              {mode === 'off' && (
                <p>
                  Enable observation from the profile CLI with{' '}
                  <code>ardent --profile {context.profileId} lucent mode observe</code>.
                </p>
              )}
              <h4>Evidence selection</h4>
              <p>
                Investigate how this agent chooses between competing sources. Each study uses 8 discovery packets,
                12 held-out packets and 4 regression checks.
              </p>
              <Button disabled={pending || mode === 'off'} onClick={() => void start('evidence-selection/1')}>
                Run evidence-selection study
              </Button>
              {studies.length > 0 && (
                <Button disabled={pending || mode === 'off'} onClick={() => void start('future-effective/1')}>
                  Challenge effective-date selection
                </Button>
              )}
              {error && <p role="alert">{error}</p>}
            </Panel>
            <Loaded resource={history} title="Development history unavailable">
              {(records) => (
                <Panel title="Development journal">
                  {records.length === 0 && <p>No development records yet.</p>}
                  {records.map((r) => {
                    const run = studyLink(r.body);
                    return (
                      <div key={r.id} className="border-t border-border py-2">
                        {run ? (
                          <button type="button" className="underline" onClick={() => setSelected(run)}>
                            {r.title} · {when(r.created_at)}
                          </button>
                        ) : (
                          <details>
                            <summary>
                              {r.title} · {when(r.created_at)}
                            </summary>
                            <pre className="whitespace-pre-wrap">{r.body}</pre>
                          </details>
                        )}
                      </div>
                    );
                  })}
                </Panel>
              )}
            </Loaded>
            {result && <Results value={result.value} />}
            <Comparison projectId={context.projectId} />
            {current && (
              <Evidence key={current} path={path} run={current} updated={() => void history.refresh()} />
            )}
          </div>
        ) : (
          <Panel title="Cognitive Development Lab">
            <p>This profile does not advertise Lucent. Install a compatible Lucent extension to run a study.</p>
          </Panel>
        )
      }
    </Loaded>
  );
}
