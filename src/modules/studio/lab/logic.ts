// Pure helpers for the Cognitive Lab: study summaries from Lucent's development records, the
// calibration series, the header figures, the developmental timeline and challenge eligibility.
// No React, so tests read them directly. Nothing here invents a value Lucent did not report.
import { z } from 'zod';
import type { DevelopmentRecord } from '../agents/api';
import type { Belief, LucentStatus, Review, Strategy } from './api';

const counts = z.object({ 'held-out': z.number(), regression: z.number() });
const accuracyCell = z.object({ correct: z.number(), assigned: z.number() }).loose();
/** The body of Lucent's "Evidence selection study" record: the run's own result. */
export const studySummarySchema = z
  .object({
    run: z.string().uuid(),
    activated: z.boolean(),
    activeRevision: z.string().nullable(),
    hypothesis: z.object({ claim: z.string(), predicted_failure: z.string().optional() }).loose().nullable().optional(),
    testOutcome: z.string().nullable().optional(),
    result: z
      .object({
        status: z.string(),
        counts: z.object({
          baseline: counts,
          generic: counts,
          candidate: counts,
        }),
        forecasts: z
          .object({
            assigned: z.number().int().nonnegative(),
            resolved: z.number().int().nonnegative(),
            brier: z.number().nullable(),
          })
          .loose(),
        flags: z.array(z.string()).optional(),
        reasons: z.array(z.string()).optional(),
        accuracy: z.record(z.string(), z.record(z.string(), accuracyCell)).optional(),
      })
      .loose(),
    models: z.array(z.string()),
    calls: z.number(),
  })
  .loose();
export type StudySummary = z.infer<typeof studySummarySchema>;

function parsed<T>(schema: z.ZodType<T>, body: string): T | undefined {
  try {
    return schema.safeParse(JSON.parse(body)).data;
  } catch {
    return undefined;
  }
}
const time = (value: string) => {
  const at = Date.parse(value);
  return Number.isFinite(at) ? at : 0;
};
/** Lucent writes its records as the runtime, observed. Anything else is not Lucent's account. */
export const lucentRecords = (records: readonly DevelopmentRecord[]) =>
  records.filter((record) => record.author === 'runtime' && record.epistemic === 'observed').sort((a, b) => time(a.created_at) - time(b.created_at));

export interface StudyPoint {
  run: string;
  at: string;
  /** 1-based position among the agent's studies, oldest first. */
  index: number;
  status: string;
  brier: number | null;
  resolved: number;
  assigned: number;
  /** resolved / assigned; missing forecasts stay in the denominator. */
  coverage: number | null;
  /** An arm at or above Lucent's ceiling: Brier then says little. */
  ceiling: boolean;
  activated: boolean;
  summary: StudySummary;
}

/** Every completed study, oldest first, with its Brier score and forecast coverage. */
export function studySeries(records: readonly DevelopmentRecord[]): StudyPoint[] {
  return lucentRecords(records)
    .flatMap((record) => {
      if (record.title !== 'Evidence selection study') return [];
      const summary = parsed(studySummarySchema, record.body);
      if (!summary) return [];
      const { assigned, resolved, brier } = summary.result.forecasts;
      return [
        {
          run: summary.run,
          at: record.created_at,
          index: 0,
          status: summary.result.status,
          brier,
          resolved,
          assigned,
          coverage: assigned > 0 ? resolved / assigned : null,
          ceiling: summary.result.flags?.includes('ceiling') ?? false,
          activated: summary.activated,
          summary,
        },
      ];
    })
    .map((point, index) => ({ ...point, index: index + 1 }));
}

/** Held-out and regression denominators of a study, from its accuracy table when Lucent reports one. */
export function splitSizes(summary: StudySummary): {
  heldOut: number | null;
  regression: number | null;
} {
  const candidate = summary.result.accuracy?.candidate;
  return {
    heldOut: candidate?.['held-out']?.assigned ?? null,
    regression: candidate?.regression?.assigned ?? null,
  };
}

const modeSchema = z
  .object({
    schema: z.literal('lucent/1'),
    mode: z.enum(['off', 'observe', 'advise', 'automatic-within-policy']),
  })
  .loose();
/** The newest mode Lucent recorded, for when its status cannot be read. */
export function recordedMode(records: readonly DevelopmentRecord[]): string | undefined {
  const latest = lucentRecords(records)
    .filter((record) => record.title === 'Lucent ready' || record.title === 'Cognition mode changed')
    .at(-1);
  return latest ? parsed(modeSchema, latest.body)?.mode : undefined;
}

export interface Header {
  selfModel: string;
  selfModelDetail: string;
  beliefs: number | null;
  validated: number | null;
  brier: { value: string; detail: string } | null;
  mode: string | null;
  pendingReviews: number | null;
}
const short = (revision: string) => revision.slice(0, 8);

/** The Lab header. Figures Lucent did not report stay null and show as unavailable. */
export function header(status: LucentStatus | null, beliefs: readonly Belief[] | undefined, studies: readonly StudyPoint[], fallbackMode?: string): Header {
  const latest = studies.at(-1);
  return {
    selfModel: status ? (status.active ? `Policy ${short(status.active)}` : 'Baseline') : 'Unavailable',
    selfModelDetail: status
      ? `${status.active ? 'Active policy revision' : 'No promoted policy'}${beliefs ? ` · ${beliefs.length} belief lineage${beliefs.length === 1 ? '' : 's'}` : ''}`
      : 'Lucent’s status is unavailable',
    beliefs: beliefs ? beliefs.length : null,
    validated: beliefs ? beliefs.filter((belief) => belief.status === 'validated').length : null,
    brier: latest
      ? {
          value: latest.brier === null ? 'None' : latest.brier.toFixed(3),
          detail: `${latest.resolved} of ${latest.assigned} forecasts resolved${latest.ceiling ? ' · at ceiling, uninformative' : ''}`,
        }
      : null,
    mode: status?.mode ?? fallbackMode ?? null,
    pendingReviews: status?.pendingReviews ?? null,
  };
}

export const MODE_TEXT: Record<string, { label: string; detail: string }> = {
  off: {
    label: 'Off',
    detail: 'Lucent records nothing and runs no studies. A running study stops.',
  },
  observe: {
    label: 'Observe',
    detail: 'Lucent records forecasts and outcomes and may run studies; it never changes how the agent works.',
  },
  advise: {
    label: 'Advise',
    detail: 'Lucent also proposes its policy to the agent as untrusted context; nothing is activated.',
  },
  'automatic-within-policy': {
    label: 'Automatic within policy',
    detail: 'A study that passes its pre-registered gate may activate its policy. Policies never touch tools, grants, approvals or the safety screen.',
  },
};

export type TimelineKind = 'study' | 'promotion' | 'calibration' | 'rollback' | 'refutation' | 'validation' | 'screen' | 'review' | 'mode' | 'challenge';
export interface TimelineEntry {
  key: string;
  at: number;
  kind: TimelineKind;
  title: string;
  detail: string;
  run?: string;
}
export const TIMELINE_LABEL: Record<TimelineKind, string> = {
  study: 'Study',
  promotion: 'Promotion',
  calibration: 'Calibration',
  rollback: 'Rollback',
  refutation: 'Refutation',
  validation: 'Validation',
  screen: 'Screen verdict',
  review: 'Review',
  mode: 'Mode',
  challenge: 'Challenge',
};

const calibrationSchema = z
  .object({
    run: z.string(),
    selected: z.unknown(),
    eligible: z.boolean().optional(),
  })
  .loose();
const rollbackSchema = z.object({ from: z.string(), active: z.string().nullable() }).loose();
const reviewDecided = z.object({ review: z.string(), status: z.string() }).loose();

/** Studies, promotions, calibrations, rollbacks, refutations, screen verdicts, reviews and mode changes, newest first. */
export function timeline(input: {
  records: readonly DevelopmentRecord[];
  challenges?: readonly DevelopmentRecord[];
  beliefs?: readonly Belief[] | undefined;
  strategies?: readonly Strategy[] | undefined;
}): TimelineEntry[] {
  const entries: TimelineEntry[] = [];
  for (const record of lucentRecords(input.records)) {
    const at = time(record.created_at);
    const base = { key: record.id, at };
    if (record.title === 'Evidence selection study') {
      const summary = parsed(studySummarySchema, record.body);
      if (!summary) continue;
      entries.push({
        ...base,
        kind: 'study',
        run: summary.run,
        title: `Study ${summary.result.status}`,
        detail: `${summary.result.forecasts.resolved} of ${summary.result.forecasts.assigned} forecasts resolved${summary.testOutcome ? ` · belief test ${summary.testOutcome}` : ''}`,
      });
      if (summary.activated)
        entries.push({
          ...base,
          key: `${record.id}:promotion`,
          kind: 'promotion',
          run: summary.run,
          title: `Policy ${short(summary.run)} activated`,
          detail: 'The study passed its gate in automatic-within-policy mode.',
        });
    } else if (record.title === 'Evidence selection calibration') {
      const value = parsed(calibrationSchema, record.body);
      if (value)
        entries.push({
          ...base,
          kind: 'calibration',
          run: value.run,
          title: 'Calibration',
          detail: value.selected === null || value.selected === undefined ? 'No level selected' : `Level ${String(value.selected)} selected`,
        });
    } else if (record.title === 'Cognitive policy reversed') {
      const value = parsed(rollbackSchema, record.body);
      if (value)
        entries.push({
          ...base,
          kind: 'rollback',
          title: `Policy ${short(value.from)} rolled back`,
          detail: value.active ? `Active: ${short(value.active)}` : 'Back to the baseline policy',
        });
    } else if (record.title === 'Strategy review decided') {
      const value = parsed(reviewDecided, record.body);
      if (value)
        entries.push({
          ...base,
          kind: 'review',
          title: `Strategy ${value.status}`,
          detail: `Review ${short(value.review)}`,
        });
    } else if (record.title === 'Cognition mode changed') {
      const value = parsed(modeSchema, record.body);
      if (value)
        entries.push({
          ...base,
          kind: 'mode',
          title: `Mode: ${MODE_TEXT[value.mode]?.label ?? value.mode}`,
          detail: '',
        });
    } else if (record.title === 'Evidence-selection challenge') {
      entries.push({
        ...base,
        kind: 'challenge',
        title: 'Packet challenge scored',
        detail: '',
      });
    }
  }
  for (const record of input.challenges ?? [])
    entries.push({
      key: record.id,
      at: time(record.created_at),
      kind: 'challenge',
      title: record.title,
      detail: 'Operator challenge, not scored by Lucent',
    });
  for (const belief of input.beliefs ?? []) {
    if (belief.status === 'refuted')
      entries.push({
        key: `belief:${belief.revision}`,
        at: belief.created,
        kind: 'refutation',
        title: 'Belief refuted',
        detail: belief.claim,
      });
    if (belief.status === 'validated')
      entries.push({
        key: `belief:${belief.revision}`,
        at: belief.created,
        kind: 'validation',
        title: 'Belief validated',
        detail: belief.claim,
      });
  }
  for (const strategy of input.strategies ?? [])
    if (strategy.screen)
      entries.push({
        key: `screen:${strategy.screen.id}`,
        at: strategy.screen.created,
        kind: 'screen',
        title: `Screen: ${strategy.screen.verdict}`,
        detail: strategy.text.slice(0, 160),
      });
  return entries.sort((a, b) => b.at - a.at);
}

/**
 * Whether Lucent would supply this belief to its fixed challenge packet and score the answer. The Studio
 * service checks the same and is the authority; this only words the choice before the click.
 */
export function packetChallenge(belief: Belief, status: LucentStatus | null, heads: readonly Belief[]): { scored: boolean; reason: string } {
  if (!status) return { scored: false, reason: 'Lucent’s status is unavailable.' };
  if (status.mode !== 'automatic-within-policy')
    return {
      scored: false,
      reason: 'Lucent supplies a belief to the packet only in automatic-within-policy mode.',
    };
  if (belief.scope !== 'source-packets')
    return {
      scored: false,
      reason: `The packet tests source-packet beliefs; this one is about ${belief.scope}.`,
    };
  if (belief.owner !== 'management')
    return {
      scored: false,
      reason: 'The packet runs as the management caller; this belief belongs to another caller.',
    };
  if (belief.status === 'refuted' || belief.status === 'retired') return { scored: false, reason: `This belief is ${belief.status}.` };
  const supplied = heads.find(
    (item) =>
      item.scope === 'source-packets' && item.owner === 'management' && item.model === belief.model && item.status !== 'refuted' && item.status !== 'retired',
  );
  if (supplied?.revision !== belief.revision)
    return {
      scored: false,
      reason: 'Lucent would supply a newer source-packet belief to the packet, not this one.',
    };
  return {
    scored: true,
    reason: 'Lucent supplies this belief with its fixed packet and scores the answer against the belief’s predicted failure.',
  };
}

/** Pending reviews first, then newest. */
export const orderedReviews = (reviews: readonly Review[]): Review[] =>
  [...reviews].sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending') || b.created - a.created);
