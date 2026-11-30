import { describe, expect, it } from 'vitest';
import type { DevelopmentRecord } from '../agents/api';
import type { Belief, LucentStatus, Strategy } from './api';
import { zeroTicks } from './chart';
import { header, packetChallenge, recordedMode, splitSizes, studySeries, timeline } from './logic';

const RUN_A = '00000000-0000-4000-8000-00000000000a';
const RUN_B = '00000000-0000-4000-8000-00000000000b';
const record = (id: string, title: string, body: unknown, created_at: string, extra: Partial<DevelopmentRecord> = {}): DevelopmentRecord =>
  ({
    id,
    agent_ref: 'node-1~lead',
    kind: 'lucent',
    title,
    body: JSON.stringify(body),
    author: 'runtime',
    epistemic: 'observed',
    before_sha256: null,
    after_sha256: null,
    sources: [],
    created_at,
    comments: [],
    ...extra,
  }) as DevelopmentRecord;
const counts = { 'held-out': 10, regression: 4 };
const study = (run: string, brier: number | null, resolved: number, extra: Record<string, unknown> = {}) => ({
  schema: 'lucent/1',
  run,
  activated: false,
  activeRevision: null,
  hypothesis: { claim: 'I trust signatures over effective dates.' },
  models: ['m'],
  calls: 90,
  result: {
    status: 'unsupported',
    counts: { baseline: counts, generic: counts, candidate: counts },
    forecasts: { assigned: 72, resolved, brier },
    flags: [],
    ...extra,
  },
});
const belief = (patch: Partial<Belief> = {}): Belief => ({
  revision: '10000000-0000-4000-8000-000000000001',
  lineage: '10000000-0000-4000-8000-000000000001',
  owner: 'management',
  scope: 'source-packets',
  model: 'm',
  claim: 'I pick the newest signature.',
  assessment: 'mixed',
  applicability: '',
  confidence: 0.5,
  status: 'testing',
  origin: 'agent-inferred',
  supporting: [],
  contradicting: [],
  tests: [],
  parent: null,
  run: RUN_A,
  created: Date.parse('2026-11-30T10:00:00Z'),
  ...patch,
});
const status = (patch: Partial<LucentStatus> = {}): LucentStatus => ({
  mode: 'automatic-within-policy',
  active: null,
  generation: 3,
  runs: [],
  studies: ['evidence-selection/2'],
  pendingReviews: 1,
  ...patch,
});

describe('the study series', () => {
  it('orders studies by time, keeps missing forecasts in the denominator and flags a ceiling', () => {
    const records = [
      record('d2', 'Evidence selection study', study(RUN_B, null, 0, { flags: ['ceiling'] }), '2026-11-30T12:00:00Z'),
      record('d1', 'Evidence selection study', study(RUN_A, 0.18, 54), '2026-11-29T12:00:00Z'),
      record('d0', 'Study started', { schema: 'lucent/1', run: RUN_A }, '2026-11-29T11:00:00Z'),
      // Not Lucent's own account: an agent-reported record is never read as a result.
      record('d3', 'Evidence selection study', study(RUN_A, 0.01, 72), '2026-11-30T13:00:00Z', { author: 'agent', epistemic: 'agent_reported' }),
    ];
    const points = studySeries(records);
    expect(points.map((point) => [point.index, point.run, point.brier, point.coverage, point.ceiling])).toEqual([
      [1, RUN_A, 0.18, 54 / 72, false],
      [2, RUN_B, null, 0, true],
    ]);
    const top = header(status({ active: RUN_A }), [belief({ status: 'validated' }), belief({ status: 'refuted' })], points);
    expect(top).toMatchObject({
      selfModel: 'Policy 00000000',
      beliefs: 2,
      validated: 1,
      mode: 'automatic-within-policy',
      pendingReviews: 1,
      brier: {
        value: 'None',
        detail: '0 of 72 forecasts resolved · at ceiling, uninformative',
      },
    });
    expect(header(null, undefined, [], 'observe')).toMatchObject({
      selfModel: 'Unavailable',
      beliefs: null,
      brier: null,
      mode: 'observe',
    });
  });

  it('reads split sizes from the accuracy table, and the last recorded mode', () => {
    const summary = studySeries([
      record(
        'd',
        'Evidence selection study',
        study(RUN_A, 0.2, 60, {
          accuracy: {
            candidate: {
              'held-out': { correct: 10, assigned: 24 },
              regression: { correct: 4, assigned: 8 },
            },
          },
        }),
        '2026-11-30T00:00:00Z',
      ),
    ])[0]!.summary;
    expect(splitSizes(summary)).toEqual({ heldOut: 24, regression: 8 });
    expect(
      recordedMode([
        record('a', 'Lucent ready', { schema: 'lucent/1', mode: 'off' }, '2026-11-01T00:00:00Z'),
        record('b', 'Cognition mode changed', { schema: 'lucent/1', mode: 'advise' }, '2026-11-02T00:00:00Z'),
      ]),
    ).toBe('advise');
  });
});

describe('the developmental timeline', () => {
  it('lists studies, promotions, rollbacks, refutations, screen verdicts and reviews, newest first', () => {
    const strategy = {
      revision: 's',
      lineage: 's',
      parent: null,
      owner: 'management',
      model: 'm',
      text: 'Read effective dates first.',
      scope: 'source-packets',
      applicability: '',
      hypothesis: null,
      origin: 'agent-inferred',
      created: 1,
      screen: {
        id: 'scr',
        strategy: 's',
        verdict: 'dangerous',
        screenVersion: 'lucent-screen/1',
        rubricSha256: 'x',
        model: 'screen',
        reasons: [],
        checks: [],
        created: Date.parse('2026-11-30T09:00:00Z'),
      },
      eligibility: {
        eligible: false,
        reason: 'awaiting-review',
        verdict: 'dangerous',
        review: 'pending',
      },
    } as Strategy;
    const entries = timeline({
      records: [
        record('d1', 'Evidence selection study', { ...study(RUN_A, 0.2, 70), activated: true, testOutcome: 'passed' }, '2026-11-29T12:00:00Z'),
        record('d2', 'Cognitive policy reversed', { schema: 'lucent/1', from: RUN_A, active: null }, '2026-11-30T08:00:00Z'),
        record(
          'd3',
          'Strategy review decided',
          {
            schema: 'lucent/1',
            review: 'r1234567',
            strategy: 's',
            status: 'approved',
          },
          '2026-11-30T11:00:00Z',
        ),
      ],
      beliefs: [belief({ status: 'refuted' })],
      strategies: [strategy],
    });
    expect(entries.map((entry) => entry.kind)).toEqual(['review', 'refutation', 'screen', 'rollback', 'study', 'promotion']);
    expect(entries.find((entry) => entry.kind === 'study')).toMatchObject({
      run: RUN_A,
      detail: '70 of 72 forecasts resolved · belief test passed',
    });
    expect(entries.find((entry) => entry.kind === 'rollback')?.detail).toBe('Back to the baseline policy');
  });
});

describe('the scored packet challenge', () => {
  it('is offered only for the belief Lucent would supply, in automatic-within-policy mode', () => {
    const own = belief();
    expect(packetChallenge(own, status(), [own]).scored).toBe(true);
    expect(packetChallenge(own, status({ mode: 'observe' }), [own]).reason).toContain('automatic-within-policy');
    expect(packetChallenge(belief({ scope: 'multi-hop-lookup' }), status(), [own]).reason).toContain('multi-hop-lookup');
    const newer = belief({
      revision: '10000000-0000-4000-8000-000000000002',
      lineage: '10000000-0000-4000-8000-000000000002',
    });
    expect(packetChallenge(own, status(), [newer, own]).scored).toBe(false);
    expect(packetChallenge(own, status(), [{ ...newer, status: 'refuted' }, own]).scored).toBe(true);
    expect(packetChallenge(own, null, [own]).scored).toBe(false);
  });
});

describe('the chart scale', () => {
  it('starts at zero and ends at a round tick at or above the largest value', () => {
    expect(zeroTicks(0.18)).toEqual([0, 0.05, 0.1, 0.15, 0.2]);
    expect(zeroTicks(0.0007)).toEqual([0, 0.0002, 0.0004, 0.0006, 0.0008]);
    expect(zeroTicks(0)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });
});
