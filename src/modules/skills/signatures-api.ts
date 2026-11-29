import { z } from 'zod';
import { apiFetch } from '../../lib/transport';
import { hiveApiError, parseAnswer, readJsonAnswer } from '../../lib/api-error';
import {
  AuthMeSchema,
  SignatureOverviewSchema,
  type SignatureOverview,
  type SignatureStatus,
} from '../../../contracts/hiveskills.generated';

// GET /admin/signatures (HiveSkills capability skills.transparency-log.v1): the registry's pinned keys,
// every release's signature status, the current signed revocation list and the transparency log head.
// Validated with the vendored HiveSkills `SignatureOverview` browser contract, which refuses unknown fields.
export type { SignatureOverview, SignatureStatus };

export function createSignaturesApi(send: typeof apiFetch = apiFetch) {
  async function read<T>(path: string, schema: z.ZodType<T>): Promise<T> {
    const response = await send('/api/skills' + path, { method: 'GET' });
    if (!response.ok) throw await hiveApiError(response, { fallback: 'The registry could not complete this request' });
    return parseAnswer(schema, await readJsonAnswer(response, 'HiveSkills'), 'HiveSkills');
  }
  return {
    me: () => read('/auth/me', AuthMeSchema),
    overview: () => read('/admin/signatures', SignatureOverviewSchema),
  };
}
export const signaturesApi = createSignaturesApi();
