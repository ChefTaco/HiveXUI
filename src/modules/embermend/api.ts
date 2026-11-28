// Embermend's browser API, over the shared transport. Embermend answers a refusal with a bare code
// ({error:"CODE"}), so the operator sees the message for its status and the code stays on the error.
import { z } from 'zod';
import { accessSchema } from '@contracts/embermend.generated';
import { describeApiError, HiveApiError, hiveApiError, readJsonAnswer, requestIdOf } from '../../lib/api-error';
import { apiFetch } from '../../lib/transport';

export const EMBERMEND_API = '/api/embermend/api/v1/';

/** What the operator is told for a refusal with this status. */
export function embermendMessage(status: number): string {
  if (status === 403) return 'Your current access does not allow this action.';
  if (status === 409) return 'The recommendation or its execution conditions changed. Refresh and review the current revision.';
  return 'Embermend could not complete the request. Refresh to inspect the retained outcome before trying another action.';
}

export function embermendFailure(response: Response): Promise<HiveApiError> {
  return hiveApiError(response, { trustMessage: false, fallback: embermendMessage });
}

/** A GET without a body, a POST with one. Answers the parsed JSON; the caller validates it. */
export async function embermendRequest(path: string, body?: unknown, signal?: AbortSignal): Promise<unknown> {
  const response = await apiFetch(EMBERMEND_API + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) throw await embermendFailure(response);
  return readJsonAnswer(response, 'Embermend', body !== undefined);
}

/**
 * What the caller may do, as `GET /access` answers. Permissions are read as names, so a newer
 * Embermend that grants one this contract does not list yet still shows the ones it does.
 */
export const accessAnswerSchema = accessSchema.extend({ permissions: z.array(z.string().min(1).max(200)).max(200) });
export type EmbermendAccess = z.infer<typeof accessAnswerSchema>;
/** Whether the caller holds `permission`; `operator` also requires the operator kind (Embermend's operator-only permissions). */
export function holds(access: EmbermendAccess | null, permission: string, operator = false): boolean {
  return access !== null && access.permissions.includes(permission) && (!operator || access.kind === 'operator');
}

/** Embermend's refusal codes for configuration and scans, in words an operator acts on. */
const CODES: Record<string, string> = {
  SCHEMA_VALIDATION_FAILED: 'Embermend refused the request as malformed. Check the fields and try again.',
  OPERATOR_AUTHORITY_REQUIRED: 'Only an operator may do this; your access is a service grant.',
  POLICY_REVISION_CONFLICT: 'This policy was revised in the meantime. Refresh and revise the current revision.',
  PROFILE_VERSION_IMMUTABLE: 'This profile version is already published with different rules. Publish it under a new version.',
  PROFILE_VERSION_UNAVAILABLE: 'That profile version is not published. Publish it first, then assign it.',
  PROFILE_TARGET_SCOPE: 'Every target must be inside the assignment scope.',
  PROFILE_SUPERSESSION_SCOPE: 'The assignment it replaces must exist and be inside the new assignment scope.',
  SCHEDULE_PAYLOAD_SCOPE: 'The scheduled work reaches beyond the schedule scope.',
  SCHEDULE_OUTSIDE_SCOPE: 'A schedule with this ID belongs to a scope outside your access. Choose another ID.',
  SCAN_SCOPE_MISMATCH: 'The worker target and the application must both be in the scan scope.',
  REPOSITORY_NOT_AUTHORIZED: 'Embermend does not know this repository for your installation.',
  UNIQUE_APPLICATION_SOURCE_BINDING_REQUIRED: 'The repository needs exactly one source binding to this application, inside your scope.',
  SCAN_PATHS_OUTSIDE_APPLICATION_SCOPE: 'Every path to scan must lie under a path the source binding includes.',
  SOURCE_DISCLOSURE_OR_EXECUTION_POLICY_DENIED: 'The source binding does not allow this model provider, remote model use or repository execution.',
  RECORD_ENTITY_OUTSIDE_SCOPE: 'A target is unknown to Embermend or outside your scope.',
};
/** A refusal in words: a known code's own message, or the status message. */
export function embermendError(error: unknown, fallback: string): string {
  const known = error instanceof HiveApiError && error.code ? CODES[error.code] : undefined;
  if (!known) return describeApiError(error, fallback);
  const requestId = requestIdOf(error);
  return requestId ? `${known} (request ${requestId})` : known;
}
