import { z } from 'zod';
import { apiFetch } from '../../lib/transport';
import { hiveApiError, parseAnswer, readJsonAnswer } from '../../lib/api-error';
import { AuthMeSchema } from '../../../contracts/hiveskills.generated';

/*
 * GET /admin/signatures (HiveSkills capability skills.transparency-log.v1): the registry's pinned keys,
 * every release's signature status, the current signed revocation list and the transparency log head.
 * The vendored HiveSkills contract predates it, so the schemas follow HiveSkills' `SignatureOverview`
 * browser export here until the contract is refreshed. Unknown fields are refused, as there.
 */
const keyId = z.string().regex(/^[A-Za-z0-9._-]{1,64}$/);
const rawEd25519Key = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const SignatureStatusSchema = z.enum(['verified', 'unsigned', 'unknown_key', 'invalid', 'revoked_key', 'revoked']);
export type SignatureStatus = z.infer<typeof SignatureStatusSchema>;
const RevokedKeySchema = z.object({ keyId, publicKey: rawEd25519Key, reason: z.string().max(500), revokedAt: z.string() }).strict();
const RevokedReleaseSchema = z.object({ slug: z.string(), version: z.string(), sha256: digest, reason: z.string().max(500), revokedAt: z.string() }).strict();
export const TransparencyHeadSchema = z.object({
  size: z.number().int().nonnegative(),
  headHash: digest,
  signedAt: z.string(),
  logKey: z.object({ keyId: z.string().regex(/^log-[a-f0-9]{16}$/), publicKey: rawEd25519Key }).strict(),
  signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/),
}).strict();
export const SignatureOverviewSchema = z.object({
  requireSignedReleases: z.boolean(),
  publisherKeys: z.array(z.object({ keyId, publicKey: rawEd25519Key, revocation: z.object({ reason: z.string(), revokedAt: z.string() }).strict().nullable() }).strict()),
  revocationKeys: z.array(z.object({ keyId, publicKey: rawEd25519Key }).strict()),
  revocations: z.object({
    sequence: z.number().int().positive(), issuedAt: z.string(), expiresAt: z.string().nullable(), expired: z.boolean(),
    signatureKeyId: keyId, payloadSha256: digest, publishedAt: z.string(),
    keys: z.array(RevokedKeySchema), releases: z.array(RevokedReleaseSchema),
  }).strict().nullable(),
  releases: z.array(z.object({
    slug: z.string(), version: z.string(), sha256: digest, createdAt: z.string(),
    channels: z.array(z.enum(['stable', 'canary'])), signatureKeyId: keyId.nullable(), status: SignatureStatusSchema,
  }).strict()),
  releasesTruncated: z.boolean(),
  log: TransparencyHeadSchema,
}).strict();
export type SignatureOverview = z.infer<typeof SignatureOverviewSchema>;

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
