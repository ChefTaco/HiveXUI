// The Cognitive Lab's calls to the Studio service. Studies run as ordinary Ardent tasks; everything
// else reaches Lucent's operator routes through Magnus's relay (node agent Studio level 7).
import type { z } from 'zod';
import {
  cognitionAdmissionSchema,
  cognitionBeliefLineageSchema,
  cognitionBeliefsSchema,
  cognitionChallengeResponseSchema,
  cognitionChallengeScoreSchema,
  cognitionLabSchema,
  cognitionReviewsSchema,
  cognitionStrategiesSchema,
  lucentReviewSchema,
  lucentStatusSchema,
  type COGNITION_STUDIES,
  type LUCENT_MODES,
  type lucentBeliefSchema,
  type lucentStrategySchema,
} from '@contracts/ardentstudio.generated';
import { idempotencyKey, segment, studio } from '../api/client';
import { agentPath, listDevelopment, type DevelopmentRecord } from '../agents/api';

export type Lab = z.infer<typeof cognitionLabSchema>;
export type LucentStatus = z.infer<typeof lucentStatusSchema>;
export type Belief = z.infer<typeof lucentBeliefSchema>;
export type Strategy = z.infer<typeof lucentStrategySchema>;
export type Review = z.infer<typeof lucentReviewSchema>;
export type LucentMode = (typeof LUCENT_MODES)[number];
export type Study = (typeof COGNITION_STUDIES)[number];
export type ChallengeAdmission = z.infer<typeof cognitionChallengeResponseSchema>;

type Signal = AbortSignal | undefined;
const lab = (ref: string, rest = '') => agentPath(ref, `/cognition${rest}`);

export const getLab = (ref: string, signal?: Signal) => studio.get(lab(ref, '/lab'), cognitionLabSchema, { signal });
export const listBeliefs = (ref: string, signal?: Signal) =>
  studio
    .get(lab(ref, '/beliefs'), cognitionBeliefsSchema, {
      query: { limit: 500 },
      signal,
    })
    .then((page) => page.beliefs);
export const getBeliefLineage = (ref: string, revision: string, signal?: Signal) =>
  studio.get(lab(ref, `/beliefs/${segment(revision)}`), cognitionBeliefLineageSchema, { signal });
export const listStrategies = (ref: string, signal?: Signal) =>
  studio.get(lab(ref, '/strategies'), cognitionStrategiesSchema, { signal }).then((page) => page.strategies);
export const listReviews = (ref: string, signal?: Signal) => studio.get(lab(ref, '/reviews'), cognitionReviewsSchema, { signal }).then((page) => page.reviews);

export const decideReview = (ref: string, reviewId: string, body: { decision: 'approve' | 'reject'; note: string }) =>
  studio.post(lab(ref, `/reviews/${segment(reviewId)}`), lucentReviewSchema, {
    body,
  });
export const setMode = (ref: string, mode: LucentMode) => studio.put(lab(ref, '/mode'), lucentStatusSchema, { body: { mode } });
export const rollback = (ref: string, revision: string) =>
  studio.post(lab(ref, '/rollback'), lucentStatusSchema, {
    body: { revision },
  });

/** A study or calibration, as an ordinary Ardent task. One key per click: a retried click starts it once. */
export function startStudy(ref: string, study: Study) {
  const request_id = crypto.randomUUID();
  return studio.post(lab(ref, '/runs'), cognitionAdmissionSchema, {
    body: { study, request_id },
    idempotencyKey: request_id,
  });
}

/** Challenge one belief: the scored packet without a prompt, an unscored operator task with one. */
export function challengeBelief(ref: string, revision: string, prompt?: string) {
  const request_id = crypto.randomUUID();
  return studio.post(lab(ref, '/challenges'), cognitionChallengeResponseSchema, {
    body: { revision, request_id, ...(prompt ? { prompt } : {}) },
    idempotencyKey: request_id,
  });
}
export const scoreChallenge = (ref: string, taskId: string, revision: string) =>
  studio.post(lab(ref, `/challenges/${segment(taskId)}/score`), cognitionChallengeScoreSchema, { body: { revision }, idempotencyKey: idempotencyKey() });

/** Every development record of one kind, in the order Ardent pages them; callers sort by time. */
export async function developmentOf(ref: string, kind: string, signal?: Signal): Promise<DevelopmentRecord[]> {
  const records: DevelopmentRecord[] = [];
  let after: string | undefined;
  do {
    const page = await listDevelopment(ref, { kind, limit: 100, after }, signal);
    records.push(...page.records);
    after = page.next ?? undefined;
  } while (after);
  return records;
}
