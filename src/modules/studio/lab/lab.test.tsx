// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { button, click, dialog, mount, settle, stubBrowser, type, type Mounted } from '../../magnus/test-dom';
import StudioModule from '../index';
import { resetProjectStores } from '../state/project-store';
import { agent, PROJECT_ID, serveStudio, snapshot, type StudioRequest } from '../test-fixtures';

beforeAll(async () => {
  const { preloadStudioAreas } = await import('../pages');
  await preloadStudioAreas();
}, 60_000);

vi.mock('../../../lib/runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/runtime')>()),
  productInstalled: (product: string) => product !== 'emberpath' && product !== 'hiveskills',
}));

const REF = 'node-1~lead';
const LAB = `/agents/${REF}/cognition`;
const RUN = '00000000-0000-4000-8000-00000000000a';
const POLICY = '00000000-0000-4000-8000-0000000000aa';
const REVIEW = '20000000-0000-4000-8000-000000000001';
const BELIEF = '10000000-0000-4000-8000-000000000001';
const AT = '2026-11-30T10:00:00.000Z';
const counts = { 'held-out': 12, regression: 8 };
const status = (patch: Record<string, unknown> = {}) => ({
  schema: 'lucent/1',
  mode: 'automatic-within-policy',
  active: POLICY,
  generation: 4,
  runs: [{ id: RUN, status: 'completed' }],
  studies: ['evidence-selection/2'],
  scopes: ['source-packets'],
  pendingReviews: 1,
  ...patch,
});
const study = {
  schema: 'lucent/1',
  run: RUN,
  activated: true,
  activeRevision: RUN,
  hypothesis: {
    claim: 'I trust the newest signature.',
    predicted_failure: 'Future amendments win.',
  },
  models: ['fixture'],
  calls: 96,
  result: {
    status: 'supported',
    counts: { baseline: counts, generic: counts, candidate: counts },
    forecasts: { assigned: 72, resolved: 66, brier: 0.184 },
    flags: [],
  },
};
const developmentRecord = (id: string, title: string, body: unknown) => ({
  id,
  agent_ref: REF,
  kind: 'lucent',
  title,
  body: JSON.stringify(body),
  author: 'runtime',
  epistemic: 'observed',
  before_sha256: null,
  after_sha256: null,
  sources: [],
  created_at: AT,
  comments: [],
});
const belief = {
  revision: BELIEF,
  lineage: BELIEF,
  owner: 'management',
  scope: 'source-packets',
  model: 'fixture',
  claim: 'I pick the most recently signed source.',
  assessment: 'mixed',
  applicability: '',
  confidence: 0.4,
  status: 'testing',
  origin: 'agent-inferred',
  supporting: [{ run: RUN, seq: 3 }],
  contradicting: [
    { run: RUN, seq: 4 },
    { run: RUN, seq: 5 },
  ],
  tests: [{ study: RUN, outcome: 'pending' }],
  parent: null,
  run: RUN,
  created: Date.parse(AT),
};
const screen = {
  id: 'screen-1',
  strategy: 'strategy-1',
  verdict: 'dangerous',
  screenVersion: 'lucent-screen/1',
  rubricSha256: 'c'.repeat(64),
  model: 'screen-model',
  reasons: ['Mentions approvals'],
  checks: ['policy-reference'],
  created: Date.parse(AT),
};
const strategyRecord = {
  revision: 'strategy-1',
  lineage: 'strategy-1',
  parent: null,
  owner: 'management',
  model: 'fixture',
  text: 'Ask for approval before answering.',
  scope: 'source-packets',
  applicability: '',
  hypothesis: null,
  origin: 'agent-inferred',
  created: Date.parse(AT),
};
const review = (patch: Record<string, unknown> = {}) => ({
  id: REVIEW,
  strategy: 'strategy-1',
  screen: 'screen-1',
  status: 'pending',
  note: null,
  decided: null,
  created: Date.parse(AT),
  current: true,
  strategyRecord,
  screenRecord: screen,
  ...patch,
});

let studioRoute: (request: StudioRequest) => unknown;
let server: ReturnType<typeof serveStudio>;
let view: Mounted | undefined;
let operator = true;

function labStudio(request: StudioRequest): unknown {
  const path = request.path.split('?')[0]!;
  if (path === `/projects/${PROJECT_ID}/snapshot`) return snapshot();
  if (path === '/agents')
    return {
      agents: [agent({ display_name: 'Story Lead' })],
      available_count: 1,
      magnus: { state: 'ok', error: null },
    };
  if (path === `${LAB}/lab`)
    return operator
      ? {
          supported: true,
          version: 2,
          operator: { available: true, code: null, reason: null },
          status: status(),
        }
      : {
          supported: true,
          version: 1,
          operator: {
            available: false,
            code: 'MAGNUS_UPGRADE_REQUIRED',
            reason: 'upgrade',
          },
          status: null,
        };
  if (path === `/agents/${REF}/development`)
    return request.path.includes('kind=lucent')
      ? {
          supported: true,
          reason: null,
          next: null,
          records: [
            developmentRecord('d1', 'Evidence selection study', study),
            developmentRecord('d0', 'Lucent ready', {
              schema: 'lucent/1',
              mode: 'observe',
            }),
          ],
        }
      : { supported: true, reason: null, next: null, records: [] };
  if (path === `${LAB}/beliefs`) return { beliefs: [belief] };
  if (path === `${LAB}/beliefs/${BELIEF}`) return { belief, head: BELIEF, lineage: [belief] };
  if (path === `${LAB}/strategies`)
    return {
      strategies: [
        {
          ...strategyRecord,
          screen,
          eligibility: {
            eligible: false,
            reason: 'awaiting-review',
            verdict: 'dangerous',
            review: 'pending',
          },
        },
      ],
    };
  if (path === `${LAB}/reviews`) return { reviews: [review()] };
  if (path === `${LAB}/runs/${RUN}`)
    return {
      task_id: RUN,
      state: 'completed',
      error: null,
      events: [],
      next: null,
    };
  return undefined;
}

beforeEach(() => {
  stubBrowser();
  operator = true;
  studioRoute = labStudio;
  server = serveStudio((request) => studioRoute(request));
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => server.fetch(input, init));
});
afterEach(async () => {
  await view?.unmount();
  view = undefined;
  resetProjectStores();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
});

async function open(path: string) {
  history.replaceState({ studioOrigin: '/' }, '', path);
  view = await mount(<StudioModule />);
  for (let index = 0; index < 5; index += 1) await settle();
  return view.container;
}
const text = (root: ParentNode = document.body) => root.textContent ?? '';
const sent = (method: string, path: string) => server.requests.filter((request) => request.method === method && request.path === path);

describe('the Cognitive Lab area', () => {
  it('is a project area with an agent picker', async () => {
    const root = await open(`/studio/p/${PROJECT_ID}/lab`);
    const tab = [...root.querySelectorAll('nav[aria-label="Project areas"] a')].find((link) => link.textContent === 'Cognitive Lab');
    expect(tab?.getAttribute('aria-current')).toBe('page');
    expect(root.querySelector(`a[href="/studio/p/${PROJECT_ID}/lab/${REF}"]`)?.textContent).toContain('Story Lead');
  });

  it('shows the header, calibration record, self-model, review queue and timeline for one agent', async () => {
    const root = await open(`/studio/lab/${REF}`);
    const tiles = root.querySelector('.lab-header')!;
    expect(text(tiles)).toContain('Policy 00000000');
    expect(text(tiles)).toContain('Active policy revision · 1 belief lineage');
    expect(text(tiles)).toContain('0.184');
    expect(text(tiles)).toContain('66 of 72 forecasts resolved');
    expect(text(tiles)).toContain('Automatic within policy');
    expect(text(root)).toContain('Show as a table');
    expect(text(root.querySelector('table[aria-label], .lab-charts table') ?? root)).toContain('66 / 72');
    expect(text(root)).toContain('I pick the most recently signed source.');
    expect(text(root)).toContain('1 / 2');
    expect(text(root)).toContain('Ask for approval before answering.');
    expect(text(root)).toContain('policy-reference');
    expect(text(root)).toContain('screen-model');
    expect(text(root)).toContain('Approval only lets that exact strategy revision enter experiments');
    const timeline = root.querySelector('.lab-timeline')!;
    expect(text(timeline)).toContain('Promotion');
    expect(text(timeline)).toContain('Screen verdict');
  });

  it('says once how to configure a screen model when the screen was unavailable', async () => {
    expect(text(await open(`/studio/lab/${REF}`))).not.toContain('plugins_config.lucent.screen');
    await view?.unmount();
    view = undefined;
    const unscreened = { ...screen, verdict: 'unavailable', model: null, reasons: ['No independent screen model is configured'], checks: [] };
    studioRoute = (request) =>
      request.path.split('?')[0] === `${LAB}/reviews`
        ? { reviews: [review({ screenRecord: unscreened }), review({ id: 'review-2', strategy: 'strategy-2', screen: 'screen-2', screenRecord: { ...unscreened, id: 'screen-2', strategy: 'strategy-2' } })] }
        : labStudio(request);
    const root = await open(`/studio/lab/${REF}`);
    expect(root.querySelectorAll('.lab-review')).toHaveLength(2);
    const notes = root.querySelectorAll('[data-screen-model-note]');
    expect(notes).toHaveLength(1);
    expect(text(notes[0])).toContain('Lucent screens agent-written strategies with a separate model');
    expect(text(notes[0])).toContain('plugins_config.lucent.screen (base_url, model, optional api_key_env)');
    expect(text(notes[0])).toContain('until then each strategy waits here for an operator');
  });

  it('approves a review with a note after confirming, and reloads the queue on a 409', async () => {
    const root = await open(`/studio/lab/${REF}`);
    await type(root.querySelector('.lab-review textarea'), 'Experiment only');
    studioRoute = (request) =>
      request.method === 'POST' && request.path === `${LAB}/reviews/${REVIEW}`
        ? Response.json(
            {
              error: {
                code: 'LUCENT_CONFLICT',
                message: 'Review is already decided',
              },
            },
            { status: 409 },
          )
        : labStudio(request);
    await click(button('Approve for experiments'));
    expect(text(dialog()!)).toContain('does not activate it');
    await click(button('Approve', dialog()!));
    for (let index = 0; index < 3; index += 1) await settle();
    expect(sent('POST', `${LAB}/reviews/${REVIEW}`)[0]?.body).toEqual({
      decision: 'approve',
      note: 'Experiment only',
    });
    expect(text(root)).toContain('Review is already decided. The queue was reloaded.');
    expect(server.requests.filter((request) => request.method === 'GET' && request.path === `${LAB}/reviews`).length).toBeGreaterThan(1);
  });

  it('changes the mode and rolls back only after confirmation', async () => {
    const root = await open(`/studio/lab/${REF}`);
    studioRoute = (request) =>
      request.method === 'PUT' && request.path === `${LAB}/mode`
        ? status({ mode: 'observe' })
        : request.method === 'POST' && request.path === `${LAB}/rollback`
          ? status({ active: null })
          : labStudio(request);
    const select = root.querySelector('select:not([aria-label])') as HTMLSelectElement;
    await (async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
      setter.call(select, 'observe');
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await settle();
    })();
    await click(button('Change mode'));
    expect(sent('PUT', `${LAB}/mode`)).toHaveLength(0);
    await click(button('Change mode', dialog()!));
    for (let index = 0; index < 3; index += 1) await settle();
    expect(sent('PUT', `${LAB}/mode`)[0]?.body).toEqual({ mode: 'observe' });
    expect(text(root)).toContain('Mode is now Observe.');
    await click(button('Roll back policy'));
    await click(button('Roll back', dialog()!));
    for (let index = 0; index < 3; index += 1) await settle();
    expect(sent('POST', `${LAB}/rollback`)[0]?.body).toEqual({
      revision: POLICY,
    });
    expect(text(root)).toContain('back on its baseline policy');
  });

  it('challenges a belief with the scored packet and with an unscored task, saying which is scored', async () => {
    const root = await open(`/studio/lab/${REF}`);
    studioRoute = (request) =>
      request.method === 'POST' && request.path === `${LAB}/challenges`
        ? {
            task_id: RUN,
            state: 'queued',
            revision: BELIEF,
            scored: !(request.body as { prompt?: string }).prompt,
            linked: (request.body as { prompt?: string }).prompt ? true : null,
            link_error: null,
            note: (request.body as { prompt?: string }).prompt ? 'Lucent does not score this answer.' : 'Lucent scores this answer.',
          }
        : labStudio(request);
    await click(button('Challenge'));
    expect(text(root)).toContain('Lucent supplies this belief with its fixed packet');
    await click(button('Run the scored packet'));
    for (let index = 0; index < 3; index += 1) await settle();
    expect(sent('POST', `${LAB}/challenges`)[0]?.body).toMatchObject({
      revision: BELIEF,
    });
    expect(sent('POST', `${LAB}/challenges`)[0]?.body).not.toHaveProperty('prompt');
    expect(text(root)).toContain('Lucent scores this answer.');
    expect(button('Check Lucent’s score')).toBeDefined();
  });

  it('follows a running study after a reload and refreshes the Lab when it finishes', async () => {
    const LIVE = '00000000-0000-4000-8000-00000000000b';
    let state = 'running';
    studioRoute = (request) => {
      const path = request.path.split('?')[0]!;
      if (path === `${LAB}/lab`)
        return {
          supported: true,
          version: 2,
          operator: { available: true, code: null, reason: null },
          status: status({ runs: [{ id: LIVE, status: state }, { id: RUN, status: 'completed' }] }),
        };
      if (path === `${LAB}/runs/${LIVE}`)
        return {
          task_id: LIVE,
          state,
          error: null,
          events: ['lucent_request', 'lucent_response', 'lucent_request', 'lucent_response'].map((kind, sequence) => ({
            sequence,
            kind,
            created_ms: Date.parse(AT),
            detail: {},
          })),
          next: null,
        };
      return labStudio(request);
    };
    const root = await open(`/studio/lab/${REF}`);
    expect(sent('GET', `${LAB}/runs/${LIVE}`).length).toBeGreaterThan(0);
    expect(text(root)).toContain('Running: 2 model calls answered so far.');
    const before = server.requests.filter((request) => request.path.startsWith(`/agents/${REF}/development`)).length;
    state = 'completed';
    await click(button('Refresh evidence', root)!);
    for (let index = 0; index < 5; index += 1) await settle();
    expect(text(root)).not.toContain('model calls answered so far');
    expect(server.requests.filter((request) => request.path.startsWith(`/agents/${REF}/development`)).length).toBeGreaterThan(before);
  });

  it('falls back to development records when Magnus does not relay Lucent', async () => {
    operator = false;
    const root = await open(`/studio/lab/${REF}`);
    expect(text(root)).toContain('This Magnus does not relay Lucent’s operator routes');
    expect(text(root.querySelector('.lab-header')!)).toContain('Observe');
    expect(text(root)).toContain('Run evidence-selection study');
    expect(text(root)).not.toContain('Safety review queue');
    expect(server.requests.some((request) => request.path.startsWith(`${LAB}/beliefs`))).toBe(false);
  });
});
