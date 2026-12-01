import { useEffect, useRef, useState } from 'react';
import { Badge, Button, Panel, TableFrame } from '@ui';
import { cognitionAdmissionSchema, cognitionEventsSchema } from '@contracts/ardentstudio.generated';
import { useMagnusResource } from '../../magnus/api/use-resource';
import { studio } from '../api/client';
import { agentPath } from '../agents/api';
import { Loaded, when } from '../agents/shared';
import { splitSizes, type StudySummary } from './logic';

/** One study's own result, as Lucent recorded it when the run finished. */
export function StudyResults({ value }: { value: StudySummary }) {
  const { result, hypothesis } = value;
  const sizes = splitSizes(value);
  return (
    <Panel title="Study results" actions={<Badge>{result.status}</Badge>}>
      {hypothesis && (
        <>
          <h4>Self-model hypothesis</h4>
          <p>{hypothesis.claim}</p>
          {hypothesis.predicted_failure ? (
            <p>
              <strong>Prediction</strong> {hypothesis.predicted_failure}
            </p>
          ) : null}
        </>
      )}
      <TableFrame label="Answer and source correctness">
        <table>
          <thead>
            <tr>
              <th>Condition</th>
              <th>
                Held-out correct
                {sizes.heldOut === null ? '' : ` / ${sizes.heldOut}`}
              </th>
              <th>
                Regression correct
                {sizes.regression === null ? '' : ` / ${sizes.regression}`}
              </th>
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
        {result.forecasts.resolved} of {result.forecasts.assigned} forecasts scored · Brier score {result.forecasts.brier?.toFixed(3) ?? 'unavailable'}
        {result.flags?.includes('ceiling') ? ' · an arm reached the ceiling, so this Brier score separates little' : ''}
      </p>
      {result.reasons?.length ? <p>Gate: {result.reasons.join(', ')}</p> : null}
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

export const LIVE_POLL_MS = 10_000;
const answered = (events: readonly { kind: string }[]) => events.filter((e) => e.kind === 'lucent_response').length;

/** The `lucent_*` events of one run (a study, calibration or packet challenge), paged in full. */
export function Evidence({ agentRef, run, updated }: { agentRef: string; run: string; updated: () => void }) {
  const path = agentPath(agentRef, '/cognition');
  const [view, setView] = useState('all');
  const [failure, setFailure] = useState('');
  const [pending, setPending] = useState(false);
  const [live, setLive] = useState(true);
  const report = useMagnusResource(
    async (signal) => {
      const base = path + '/runs/' + encodeURIComponent(run);
      const first = await studio.get(base, cognitionEventsSchema, { signal });
      const events = [...first.events];
      let cursor = first.next;
      while (cursor !== null) {
        const page = await studio.get(base, cognitionEventsSchema, {
          query: { after: cursor },
          signal,
        });
        events.push(...page.events);
        if (page.next === null || page.next <= cursor) break;
        cursor = page.next;
      }
      return { ...first, events };
    },
    [path, run],
    // While the run is queued or running, follow it; stop once it settles.
    { pollMs: live ? LIVE_POLL_MS : undefined },
  );
  const state = report.data?.state;
  const watched = useRef(false);
  useEffect(() => {
    if (!state) return;
    const going = state === 'queued' || state === 'running';
    setLive(going);
    if (going) watched.current = true;
    else if (watched.current) {
      // The run finished while this view followed it: refresh the results, beliefs and timeline too.
      watched.current = false;
      updated();
    }
    // `updated` is read at the transition only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  async function cancel() {
    setPending(true);
    setFailure('');
    try {
      await studio.post(path + '/runs/' + encodeURIComponent(run) + '/cancel', cognitionAdmissionSchema, { body: {} });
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
          const url = URL.createObjectURL(new Blob([JSON.stringify({ schema: 'lucent-evidence/1', ...data }, null, 2)], { type: 'application/json' }));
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
            {['queued', 'running'].includes(data.state) && (
              <p role="status" className="text-sm">
                {data.state === 'queued' ? 'Waiting to start.' : `Running: ${answered(data.events)} model calls answered so far.`} This view updates every{' '}
                {LIVE_POLL_MS / 1000} seconds.
              </p>
            )}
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
