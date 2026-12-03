// Captured Hermes skills that wait for an administrator (Magnus docs/HERMES_REGISTRY.md). A skill a Hermes
// agent writes or changes on one host applies there at once; the other hosts get it only after approval.
// Every route here is ADMIN only in Magnus, which stays the gate.
import type { z } from 'zod';
import {
  heldCaptureRejectResponseSchema,
  heldCapturesResponseSchema,
  registryConsentResponseSchema,
  registryRevisionReviewResponseSchema,
  type heldCaptureSchema,
  type registryRevisionFileSchema,
} from '@contracts/magnus/browser';
import { magnus, segment } from '../../../api/client';
import { MagnusApiError, MagnusContractError } from '../../../api/errors';
import { REASON_MAX } from './model';

export type HeldCapture = z.output<typeof heldCaptureSchema>;
export type HeldCaptures = z.output<typeof heldCapturesResponseSchema>['data'];
export type CaptureFile = z.output<typeof registryRevisionFileSchema>;
export type ApprovalResult = z.output<typeof registryConsentResponseSchema>['data'];

const revisionPath = (capture: Pick<HeldCapture, 'slug' | 'revision'>): string => `/hermes-registry/revisions/skill/${segment(capture.slug)}/${capture.revision}`;

/**
 * The captures that wait, oldest first. Null when this Magnus, or the ingress in front of it, does not
 * offer the review to the browser: that answers 404, and the caller says so instead of showing a failure.
 */
export async function listHeldCaptures(signal?: AbortSignal): Promise<HeldCaptures | null> {
  try {
    return (await magnus.get('/hermes-registry/held-captures', heldCapturesResponseSchema, { signal })).data;
  } catch (error) {
    if (error instanceof MagnusApiError && error.notFound) return null;
    throw error;
  }
}

/** Every file of one capture. Text files carry `text`; anything else carries `contentBase64`. */
export const readCaptureFiles = async (capture: Pick<HeldCapture, 'slug' | 'revision'>, signal?: AbortSignal): Promise<CaptureFile[]> =>
  (await magnus.get(revisionPath(capture), registryRevisionReviewResponseSchema, { signal })).data.files;

/** Publish the capture, so the other hosts whose profiles are assigned the skill install it. */
export const approveCapture = async (capture: Pick<HeldCapture, 'slug' | 'revision'>, evidence: string): Promise<ApprovalResult> =>
  (await magnus.post(`${revisionPath(capture)}/consent`, registryConsentResponseSchema, { body: { evidence } })).data;

/** Refuse the capture. It reaches no other host and can no longer be approved. The reason goes to the audit log. */
export async function rejectCapture(capture: Pick<HeldCapture, 'slug' | 'revision'>, reason?: string): Promise<void> {
  const trimmed = reason?.trim().slice(0, REASON_MAX).trim();
  await magnus.post(`${revisionPath(capture)}/reject`, heldCaptureRejectResponseSchema, { body: trimmed ? { reason: trimmed } : {} });
}

/** The administrator's words for a refused approval or rejection, from Magnus's error code. */
export function decisionErrorMessage(error: unknown, kind: 'approve' | 'reject'): string {
  if (error instanceof MagnusContractError) return error.message;
  if (!(error instanceof MagnusApiError)) return error instanceof Error && error.message ? error.message : String(error);
  if (error.code === 'CONSENT_NOT_PENDING') return 'This capture is no longer waiting. Someone approved or rejected it, or a newer revision of the skill was published. The list has been read again.';
  if (error.code === 'CONSENT_SUPERSEDED') return 'A newer revision of this skill is already published, so this capture can no longer be approved. The list has been read again.';
  if (error.notFound) return `This Magnus does not offer ${kind === 'approve' ? 'approving' : 'rejecting'} captured skills in the UI yet.`;
  if (error.forbidden) return `Only a Magnus administrator can ${kind} a captured skill.`;
  return error.message;
}
