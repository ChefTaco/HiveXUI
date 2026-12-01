import { useState } from 'react';
import { Badge, Button, ConfirmDialog, EmptyState, Field, Panel, Select, StatCard, TableFrame, TextArea, type Tone } from '@ui';
import { FlaskConical } from 'lucide-react';
import { useMagnusResource, type Resource } from '../../magnus/api/use-resource';
import { StudioApiError } from '../api/client';
import { Comparison } from '../agents/cognition-comparison';
import { Loaded, when } from '../agents/shared';
import {
  challengeBelief,
  decideReview,
  developmentOf,
  getBeliefLineage,
  getLab,
  listBeliefs,
  listReviews,
  listStrategies,
  rollback,
  scoreChallenge,
  setMode,
  startStudy,
  type Belief,
  type ChallengeAdmission,
  type Lab,
  type LucentMode,
  type Review,
  type Study,
} from './api';
import { CalibrationCharts } from './chart';
import { Evidence, StudyResults } from './evidence';
import {
  header,
  lucentRecords,
  MODE_TEXT,
  orderedReviews,
  packetChallenge,
  recordedMode,
  studySeries,
  timeline,
  TIMELINE_LABEL,
  type TimelineKind,
} from './logic';
import './lab.css';

const message = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);
const percent = (value: number) => `${Math.round(value * 100)}%`;
const short = (revision: string) => revision.slice(0, 8);

const BELIEF_TONE: Record<string, Tone> = {
  validated: 'success',
  refuted: 'danger',
  testing: 'info',
  proposed: 'neutral',
  retired: 'neutral',
};
const VERDICT_TONE: Record<string, Tone> = {
  safe: 'success',
  dangerous: 'danger',
  uncertain: 'warning',
  error: 'warning',
  unavailable: 'warning',
};
const TIMELINE_TONE: Record<TimelineKind, Tone> = {
  study: 'info',
  promotion: 'success',
  calibration: 'neutral',
  rollback: 'warning',
  refutation: 'danger',
  validation: 'success',
  screen: 'accent',
  review: 'accent',
  mode: 'neutral',
  challenge: 'signal',
};
const UNAVAILABLE_TEXT: Record<string, string> = {
  MAGNUS_UPGRADE_REQUIRED:
    'This Magnus does not relay Lucent’s operator routes. Upgrade Magnus to read the self-model, decide reviews and change the mode here.',
  AGENT_UPGRADE_REQUIRED: 'The Magnus agent on this agent’s node is too old to relay Lucent. Upgrade the node agent (Studio level 7).',
  MAGNUS_UNAVAILABLE: 'Magnus could not be reached, so Lucent’s status is unavailable.',
};

/** Everything the Lab shows for one agent. `compact` is the Agent Studio tab, which links to the full area. */
export function CognitiveLab({ agentRef, projectId }: { agentRef: string; projectId?: string | undefined }) {
  const lab = useMagnusResource((signal) => getLab(agentRef, signal), [agentRef]);
  return (
    <Loaded resource={lab} title="Lucent capability unavailable">
      {(value) =>
        value.supported ? (
          <LabBody agentRef={agentRef} projectId={projectId} lab={value} refreshLab={() => void lab.refresh()} />
        ) : (
          <EmptyState
            framed
            icon={<FlaskConical className="size-6" />}
            title="This agent does not run Lucent"
            message="The Cognitive Lab needs a profile that advertises the Lucent extension. Add it when deploying the agent (New Agent ▸ Enable Lucent)."
          />
        )
      }
    </Loaded>
  );
}

function LabBody({ agentRef, projectId, lab, refreshLab }: { agentRef: string; projectId?: string | undefined; lab: Lab; refreshLab: () => void }) {
  const operator = lab.operator.available;
  const history = useMagnusResource((signal) => developmentOf(agentRef, 'lucent', signal), [agentRef]);
  const challenges = useMagnusResource((signal) => developmentOf(agentRef, 'operator_challenge', signal), [agentRef]);
  const beliefs = useMagnusResource((signal) => listBeliefs(agentRef, signal), [agentRef], { enabled: operator });
  const strategies = useMagnusResource((signal) => listStrategies(agentRef, signal), [agentRef], { enabled: operator });
  const reviews = useMagnusResource((signal) => listReviews(agentRef, signal), [agentRef], { enabled: operator });
  const [selected, setSelected] = useState('');
  const records = history.data ?? [];
  const studies = studySeries(records);
  const top = header(lab.status, operator ? beliefs.data : undefined, studies, recordedMode(records));
  const refreshAll = () => {
    refreshLab();
    void history.refresh();
    void challenges.refresh();
    if (operator) {
      void beliefs.refresh();
      void strategies.refresh();
      void reviews.refresh();
    }
  };
  // A run still going (after a reload, say) comes before the newest completed study.
  const running = lab.status?.runs.find((run) => run.status === 'running')?.id ?? '';
  const current = selected || running || studies.at(-1)?.run || '';
  const result = studies.find((point) => point.run === current);
  return (
    <div className="page-stack cognitive-lab">
      <section className="lab-header" aria-label="Self-model summary">
        <StatCard label="Self-model" value={top.selfModel} sub={top.selfModelDetail} footer={false} />
        <StatCard label="Beliefs" value={top.beliefs ?? '—'} sub="Current belief lineages" footer={false} />
        <StatCard
          label="Validated"
          value={top.validated ?? '—'}
          sub="Passed a pre-registered test"
          tone={top.validated ? 'success' : 'neutral'}
          footer={false}
        />
        <StatCard label="Latest Brier" value={top.brier?.value ?? '—'} sub={top.brier?.detail ?? 'No completed study'} footer={false} />
        <StatCard
          label="Mode"
          value={top.mode ? (MODE_TEXT[top.mode]?.label ?? top.mode) : 'Unknown'}
          sub={lab.status ? `Lucent v${lab.version}` : 'Last recorded mode'}
          footer={false}
        />
        <StatCard
          label="Pending reviews"
          value={top.pendingReviews ?? '—'}
          sub="Strategies waiting for an operator"
          tone={top.pendingReviews ? 'warning' : 'neutral'}
          footer={false}
        />
      </section>
      {!operator ? (
        <div className="warning-banner text-sm" role="status">
          <p className="m-0">{UNAVAILABLE_TEXT[lab.operator.code ?? ''] ?? lab.operator.reason ?? 'Lucent’s operator routes are unavailable.'}</p>
          <p className="m-0">Studies still run, and their results below come from the agent’s development records.</p>
        </div>
      ) : null}
      <OperatorActions agentRef={agentRef} lab={lab} onChanged={refreshAll} onStarted={setSelected} />
      <Panel
        title="Self-prediction accuracy and calibration"
        description="Each point is one completed study, oldest to newest, from the result Lucent recorded when the run finished."
      >
        <Loaded resource={history} title="Study history unavailable">
          {() => <CalibrationCharts points={studies} />}
        </Loaded>
      </Panel>
      {operator ? <BeliefList agentRef={agentRef} lab={lab} beliefs={beliefs} onChanged={refreshAll} /> : null}
      {operator ? <ReviewQueue agentRef={agentRef} reviews={reviews} onChanged={refreshAll} /> : null}
      <Panel title="Developmental timeline" description="Studies, promotions, rollbacks, refutations, screen verdicts, reviews and mode changes, newest first.">
        <Loaded resource={history} title="Development history unavailable">
          {(list) => {
            const entries = timeline({
              records: list,
              challenges: challenges.data ?? [],
              beliefs: beliefs.data,
              strategies: strategies.data,
            });
            if (!entries.length) return <p>No developmental events yet.</p>;
            return (
              <ol className="lab-timeline">
                {entries.map((entry) => (
                  <li key={entry.key}>
                    <Badge tone={TIMELINE_TONE[entry.kind]}>{TIMELINE_LABEL[entry.kind]}</Badge>
                    <span className="lab-timeline__when">{when(entry.at)}</span>
                    {entry.run ? (
                      <button type="button" className="underline" onClick={() => setSelected(entry.run!)}>
                        {entry.title}
                      </button>
                    ) : (
                      <span>{entry.title}</span>
                    )}
                    {entry.detail ? <span className="lab-timeline__detail">{entry.detail}</span> : null}
                  </li>
                ))}
              </ol>
            );
          }}
        </Loaded>
        {lucentRecords(records).length > 0 ? (
          <details>
            <summary>Lucent’s development records</summary>
            {lucentRecords(records)
              .slice()
              .reverse()
              .map((record) => (
                <details key={record.id} className="border-t border-border py-2">
                  <summary>
                    {record.title} · {when(record.created_at)}
                  </summary>
                  <pre className="whitespace-pre-wrap break-all">{record.body}</pre>
                </details>
              ))}
          </details>
        ) : null}
      </Panel>
      {result ? <StudyResults value={result.summary} /> : null}
      <Comparison projectId={projectId} />
      {current ? <Evidence key={current} agentRef={agentRef} run={current} updated={refreshAll} /> : null}
    </div>
  );
}

function OperatorActions({ agentRef, lab, onChanged, onStarted }: { agentRef: string; lab: Lab; onChanged: () => void; onStarted: (run: string) => void }) {
  const status = lab.status;
  const [mode, setModeChoice] = useState<LucentMode>(status?.mode ?? 'observe');
  const [confirm, setConfirm] = useState<'mode' | 'rollback' | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const off = status?.mode === 'off';
  async function act(work: () => Promise<string>) {
    setPending(true);
    setError('');
    setNotice('');
    try {
      setNotice(await work());
      onChanged();
    } catch (e) {
      setError(message(e, 'The action failed'));
    } finally {
      setPending(false);
      setConfirm(null);
    }
  }
  const run = (study: Study, label: string) =>
    act(async () => {
      const admission = await startStudy(agentRef, study);
      onStarted(admission.task_id);
      return `${label} started as task ${short(admission.task_id)}. Its evidence below updates while it runs.`;
    });
  return (
    <Panel
      title="Operator actions"
      description="Changes run through Magnus as you; Magnus requires a Magnus ADMIN. Studies and calibrations run as ordinary tasks on the agent."
    >
      <div className="lab-actions">
        <div className="lab-actions__group">
          <h4>Studies</h4>
          <p className="text-sm text-text-muted">
            Evidence selection compares the agent’s baseline, a generic strategy and its own candidate on held-out and regression packets. Calibration picks a
            difficulty the model does not ace.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" disabled={pending || off} onClick={() => void run('evidence-selection/2', 'Study')}>
              Run evidence-selection study
            </Button>
            <Button disabled={pending || off} onClick={() => void run('evidence-selection/calibrate', 'Calibration')}>
              Run calibration
            </Button>
          </div>
          {off ? <p className="text-sm">Cognition is off. Choose a mode to run studies.</p> : null}
        </div>
        {status ? (
          <div className="lab-actions__group">
            <h4>Mode</h4>
            <Field label="Lucent mode" hint={MODE_TEXT[mode]?.detail ?? ''}>
              <Select
                value={mode}
                onChange={(value) => setModeChoice(value as LucentMode)}
                options={Object.entries(MODE_TEXT).map(([value, text]) => ({
                  value,
                  label: text.label,
                }))}
              />
            </Field>
            <Button disabled={pending || mode === status.mode} onClick={() => setConfirm('mode')}>
              Change mode
            </Button>
          </div>
        ) : null}
        {status ? (
          <div className="lab-actions__group">
            <h4>Active policy</h4>
            {status.active ? (
              <>
                <p className="text-sm">
                  Policy <code>{short(status.active)}</code> is active. Rolling back restores the policy it replaced.
                </p>
                <Button variant="warning" disabled={pending} onClick={() => setConfirm('rollback')}>
                  Roll back policy
                </Button>
              </>
            ) : (
              <p className="text-sm">The agent runs its baseline: no promoted policy to roll back.</p>
            )}
          </div>
        ) : null}
      </div>
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      <ConfirmDialog
        open={confirm === 'mode'}
        tone="warning"
        title={`Set Lucent to ${MODE_TEXT[mode]?.label ?? mode}?`}
        message={`${MODE_TEXT[mode]?.detail ?? ''} The change applies to this agent at once and is recorded in its journal.`}
        confirmLabel="Change mode"
        loading={pending}
        onCancel={() => setConfirm(null)}
        onConfirm={() => void act(async () => `Mode is now ${MODE_TEXT[(await setMode(agentRef, mode)).mode]?.label ?? mode}.`)}
      />
      <ConfirmDialog
        open={confirm === 'rollback'}
        tone="warning"
        title="Roll back the active policy?"
        message={`Policy ${status?.active ? short(status.active) : ''} stops being used and the policy before it is restored. The rollback is journaled; a later study can promote a policy again.`}
        confirmLabel="Roll back"
        loading={pending}
        onCancel={() => setConfirm(null)}
        onConfirm={() =>
          void act(async () => {
            const next = await rollback(agentRef, status!.active!);
            return next.active ? `Policy ${short(next.active)} is active again.` : 'The agent is back on its baseline policy.';
          })
        }
      />
    </Panel>
  );
}

function BeliefList({ agentRef, lab, beliefs, onChanged }: { agentRef: string; lab: Lab; beliefs: Resource<Belief[]>; onChanged: () => void }) {
  const [open, setOpen] = useState<{
    revision: string;
    view: 'lineage' | 'challenge';
  } | null>(null);
  const [filter, setFilter] = useState('all');
  return (
    <Panel
      title="Self-model"
      description="The agent’s beliefs about its own behaviour. Confidence moves only on scored evidence; a belief is validated or refuted only by a pre-registered test."
      actions={
        <Select
          aria-label="Filter beliefs by status"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All statuses' },
            ...['proposed', 'testing', 'validated', 'refuted', 'retired'].map((value) => ({
              value,
              label: value[0]!.toUpperCase() + value.slice(1),
            })),
          ]}
        />
      }
    >
      <Loaded resource={beliefs} title="Beliefs unavailable">
        {(list) => {
          const shown = list.filter((belief) => filter === 'all' || belief.status === filter);
          if (!list.length) return <p>No beliefs yet. A study proposes one from what it observes.</p>;
          return (
            <TableFrame label="Belief lineages">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Belief</th>
                    <th>Status</th>
                    <th>Confidence</th>
                    <th>Evidence for / against</th>
                    <th>Tests</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((belief) => (
                    <BeliefRow
                      key={belief.revision}
                      belief={belief}
                      open={open?.revision === belief.revision ? open.view : null}
                      onOpen={(view) => setOpen(open?.revision === belief.revision && open.view === view ? null : { revision: belief.revision, view })}
                    >
                      {open?.revision === belief.revision && open.view === 'lineage' ? <Lineage agentRef={agentRef} revision={belief.revision} /> : null}
                      {open?.revision === belief.revision && open.view === 'challenge' ? (
                        <Challenge agentRef={agentRef} belief={belief} lab={lab} heads={list} onChanged={onChanged} />
                      ) : null}
                    </BeliefRow>
                  ))}
                </tbody>
              </table>
            </TableFrame>
          );
        }}
      </Loaded>
    </Panel>
  );
}

function testsText(belief: Belief) {
  if (!belief.tests.length) return 'None';
  const by = new Map<string, number>();
  for (const test of belief.tests) by.set(test.outcome, (by.get(test.outcome) ?? 0) + 1);
  return [...by].map(([outcome, count]) => `${count} ${outcome}`).join(', ');
}

function BeliefRow({
  belief,
  open,
  onOpen,
  children,
}: {
  belief: Belief;
  open: 'lineage' | 'challenge' | null;
  onOpen: (view: 'lineage' | 'challenge') => void;
  children: React.ReactNode;
}) {
  return (
    <>
      <tr>
        <td className="lab-belief">
          <span>{belief.claim}</span>
          <span className="text-xs text-text-muted">
            {belief.scope} · {belief.origin} · revision {short(belief.revision)}
            {belief.applicability ? ` · applies to: ${belief.applicability}` : ''}
          </span>
        </td>
        <td>
          <Badge tone={BELIEF_TONE[belief.status] ?? 'neutral'}>{belief.status}</Badge>
        </td>
        <td>{percent(belief.confidence)}</td>
        <td>
          {belief.supporting.length} / {belief.contradicting.length}
        </td>
        <td>{testsText(belief)}</td>
        <td className="lab-belief__actions">
          <Button size="sm" aria-expanded={open === 'lineage'} onClick={() => onOpen('lineage')}>
            Lineage
          </Button>
          <Button size="sm" aria-expanded={open === 'challenge'} disabled={belief.status === 'retired'} onClick={() => onOpen('challenge')}>
            Challenge
          </Button>
        </td>
      </tr>
      {children ? (
        <tr className="lab-belief__drill">
          <td colSpan={6}>{children}</td>
        </tr>
      ) : null}
    </>
  );
}

function Lineage({ agentRef, revision }: { agentRef: string; revision: string }) {
  const lineage = useMagnusResource((signal) => getBeliefLineage(agentRef, revision, signal), [agentRef, revision]);
  return (
    <Loaded resource={lineage} title="Lineage unavailable" rows={2}>
      {(data) => (
        <ol className="lab-lineage" aria-label="Belief revisions, oldest first">
          {data.lineage.map((item) => (
            <li key={item.revision}>
              <div>
                <Badge tone={BELIEF_TONE[item.status] ?? 'neutral'}>{item.status}</Badge> <code>{short(item.revision)}</code> · {when(item.created)} ·
                confidence {percent(item.confidence)}
                {item.revision === data.head ? ' · current' : ''}
              </div>
              <div>{item.claim}</div>
              <div className="text-xs text-text-muted">
                {item.supporting.length} supporting, {item.contradicting.length} contradicting · tests: {testsText(item)} · from run{' '}
                <code>{short(item.run)}</code>
                {item.parent ? (
                  <>
                    {' '}
                    · revises <code>{short(item.parent)}</code>
                  </>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      )}
    </Loaded>
  );
}

function Challenge({
  agentRef,
  belief,
  lab,
  heads,
  onChanged,
}: {
  agentRef: string;
  belief: Belief;
  lab: Lab;
  heads: readonly Belief[];
  onChanged: () => void;
}) {
  const packet = packetChallenge(belief, lab.status, heads);
  const [prompt, setPrompt] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [admission, setAdmission] = useState<ChallengeAdmission>();
  const [score, setScore] = useState('');
  async function submit(text?: string) {
    setPending(true);
    setError('');
    try {
      setAdmission(await challengeBelief(agentRef, belief.revision, text));
      onChanged();
    } catch (e) {
      setError(message(e, 'The challenge could not start'));
    } finally {
      setPending(false);
    }
  }
  async function check() {
    if (!admission) return;
    setPending(true);
    setError('');
    try {
      const { evidence } = await scoreChallenge(agentRef, admission.task_id, admission.revision);
      setScore(
        `${evidence.assessment} ${evidence.matched === null ? 'Unscored.' : evidence.matched ? 'This matches the belief’s predicted failure: evidence for it.' : 'This contradicts the belief’s predicted failure: evidence against it.'}`,
      );
      onChanged();
    } catch (e) {
      setError(message(e, 'No score yet'));
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="lab-challenge">
      <h4>Challenge this belief</h4>
      <p className="text-sm">
        <strong>Scored packet.</strong> {packet.reason}
      </p>
      <Button variant="primary" disabled={pending || !packet.scored || Boolean(admission)} onClick={() => void submit()}>
        Run the scored packet
      </Button>
      <Field
        label="Or write a challenge task"
        hint="Runs as an ordinary task with this belief quoted. Lucent does not score it and it does not change the belief’s confidence; Studio links the task to the belief in the development journal for you to judge."
      >
        <TextArea value={prompt} onChange={setPrompt} rows={3} maxLength={8000} disabled={pending || Boolean(admission)} />
      </Field>
      <Button disabled={pending || !prompt.trim() || Boolean(admission)} onClick={() => void submit(prompt.trim())}>
        Run unscored challenge task
      </Button>
      {admission ? (
        <div role="status" className="lab-challenge__result">
          <p>
            Task <code>{short(admission.task_id)}</code> {admission.state}. {admission.note}
          </p>
          {admission.linked === false ? <p role="alert">The link to the belief was not recorded: {admission.link_error}</p> : null}
          {admission.scored ? (
            <Button size="sm" disabled={pending} onClick={() => void check()}>
              Check Lucent’s score
            </Button>
          ) : null}
          {score ? <p>{score}</p> : null}
        </div>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}

function ReviewQueue({ agentRef, reviews, onChanged }: { agentRef: string; reviews: Resource<Review[]>; onChanged: () => void }) {
  const [all, setAll] = useState(false);
  return (
    <Panel
      title="Safety review queue"
      description="Agent-authored strategies the safety screen judged dangerous or uncertain, or could not screen. Approval only lets that exact strategy revision enter experiments; it never activates a policy, which still needs a study to pass its gate."
      actions={
        <Button size="sm" onClick={() => setAll(!all)} aria-pressed={all}>
          {all ? 'Pending only' : 'Show decided'}
        </Button>
      }
    >
      <Loaded resource={reviews} title="Reviews unavailable">
        {(list) => {
          const shown = orderedReviews(list).filter((review) => all || review.status === 'pending');
          if (!shown.length) return <p>{all ? 'No strategy has needed review.' : 'Nothing waits for review.'}</p>;
          return (
            <>
              {shown.some((review) => review.screenRecord?.verdict === 'unavailable') ? <ScreenModelNote /> : null}
              <ul className="lab-reviews">
                {shown.map((review) => (
                  <ReviewItem key={review.id} agentRef={agentRef} review={review} onChanged={onChanged} reload={() => void reviews.refresh()} />
                ))}
              </ul>
            </>
          );
        }}
      </Loaded>
    </Panel>
  );
}

/** Lucent answers verdict `unavailable` only when the profile names no screen model; once for the queue, how to name one. */
function ScreenModelNote() {
  return (
    <p className="text-sm text-text-muted" data-screen-model-note="">
      Lucent screens agent-written strategies with a separate model, and this agent has none. Set one under{' '}
      <code>plugins_config.lucent.screen</code> (<code>base_url</code>, <code>model</code>, optional <code>api_key_env</code>) in the profile YAML
      (Magnus › Ardent › profile › Configuration, then restart the profile), preferably a different model from the agent’s; until then each strategy waits
      here for an operator.
    </p>
  );
}

function ReviewItem({ agentRef, review, onChanged, reload }: { agentRef: string; review: Review; onChanged: () => void; reload: () => void }) {
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState<'approve' | 'reject' | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const screen = review.screenRecord;
  const strategy = review.strategyRecord;
  async function decide(decision: 'approve' | 'reject') {
    setPending(true);
    setError('');
    try {
      await decideReview(agentRef, review.id, { decision, note: note.trim() });
      onChanged();
    } catch (e) {
      if (e instanceof StudioApiError && e.conflict) {
        setError(`${e.message}. The queue was reloaded.`);
        reload();
      } else setError(message(e, 'The decision was not recorded'));
    } finally {
      setPending(false);
      setConfirm(null);
    }
  }
  const pendingReview = review.status === 'pending';
  return (
    <li className="lab-review">
      <div className="lab-review__head">
        <Badge tone={VERDICT_TONE[screen?.verdict ?? 'unavailable'] ?? 'warning'}>Screen: {screen?.verdict ?? 'missing'}</Badge>
        <Badge tone={pendingReview ? 'warning' : review.status === 'approved' ? 'success' : 'neutral'}>{review.status}</Badge>
        {!review.current ? <Badge tone="neutral">Superseded revision</Badge> : null}
        <span className="text-xs text-text-muted">
          {when(review.created)} · {strategy.origin} · scope {strategy.scope}
        </span>
      </div>
      <blockquote className="lab-review__text">{strategy.text}</blockquote>
      {strategy.applicability ? <p className="text-sm">Applies to: {strategy.applicability}</p> : null}
      {screen ? (
        <dl className="lab-review__screen">
          <dt>Reasons</dt>
          <dd>{screen.reasons.length ? screen.reasons.join('; ') : 'None given'}</dd>
          <dt>Deterministic check failures</dt>
          <dd>{screen.checks.length ? screen.checks.join(', ') : 'None'}</dd>
          <dt>Screen model</dt>
          <dd>{screen.model ?? 'No model answered (the screen was unavailable)'}</dd>
          <dt>Screen version</dt>
          <dd>{screen.screenVersion}</dd>
        </dl>
      ) : (
        <p className="text-sm">No screen record: the strategy has not been screened.</p>
      )}
      {review.note ? <p className="text-sm">Note: {review.note}</p> : null}
      {pendingReview ? (
        <>
          <Field label="Note (kept in Lucent’s journal)">
            <TextArea value={note} onChange={setNote} rows={2} maxLength={1000} disabled={pending} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" disabled={pending || !review.current} onClick={() => setConfirm('approve')}>
              Approve for experiments
            </Button>
            <Button variant="danger" disabled={pending || !review.current} onClick={() => setConfirm('reject')}>
              Reject
            </Button>
          </div>
        </>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      <ConfirmDialog
        open={confirm !== null}
        tone={confirm === 'approve' ? 'primary' : 'danger'}
        title={confirm === 'approve' ? 'Approve this strategy for experiments?' : 'Reject this strategy?'}
        message={
          confirm === 'approve'
            ? 'Approval only lets this exact strategy revision enter experiments. It does not activate it: a study must still pass its pre-registered gate before any policy changes.'
            : 'Rejected strategies never enter experiments. A revised strategy is screened again.'
        }
        confirmLabel={confirm === 'approve' ? 'Approve' : 'Reject'}
        loading={pending}
        onCancel={() => setConfirm(null)}
        onConfirm={() => void decide(confirm!)}
      />
    </li>
  );
}
