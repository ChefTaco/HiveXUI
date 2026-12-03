// The Magnus routes of the captured-skill review. The vendored contract (contracts/magnus) does not hold
// them yet: these shapes follow `packages/contracts/src/browser.ts` in Magnus, where the four routes are
// published. Once contracts/magnus is imported from a Magnus revision that has them, import the schemas from
// `@contracts/magnus/browser` and delete this file. See PORTING.md, "A route with no contract".
import { z } from 'zod';

const ok = <T extends z.ZodType>(data: T) => z.object({ success: z.literal(true), data });
const isoDate = z.iso.datetime();

/** 420 is a plain file (0644), 493 an executable one (0755). Magnus stores no other mode. */
export const registryFileModeSchema = z.union([z.literal(420), z.literal(493)]);

// GET /hermes-registry/held-captures (ADMIN)
export const heldCaptureFileSchema = z.object({ path: z.string(), mode: registryFileModeSchema, size: z.number().int().nonnegative(), sha256: z.string() });
export const heldCaptureSchema = z.object({
  slug: z.string(),
  revision: z.number().int().positive(),
  sha256: z.string(),
  /** The short name of the host that sent the capture. */
  sourceHost: z.string().nullable(),
  createdAt: isoDate,
  capturedByInstallationId: z.string().nullable(),
  /** Empty for the installation's default home. */
  authorProfileId: z.string(),
  /** Null for the default home, and for a profile that no longer exists. */
  authorProfileName: z.string().nullable(),
  tags: z.array(z.string()),
  /** Null, with no files, when the stored artifact no longer parses. */
  installPath: z.string().nullable(),
  files: z.array(heldCaptureFileSchema),
});
export const heldCapturesResponseSchema = ok(z.object({ total: z.number().int().nonnegative(), captures: z.array(heldCaptureSchema) }));

// GET /hermes-registry/revisions/{kind}/{slug}/{revision} (ADMIN)
/** A file of a revision: `text` when its bytes are UTF-8 text, otherwise `contentBase64`. */
export const registryRevisionFileSchema = z.object({
  path: z.string(),
  mode: registryFileModeSchema,
  sha256: z.string(),
  size: z.number().int().nonnegative(),
  text: z.string().optional(),
  contentBase64: z.string().optional(),
});
export const registryRevisionReviewResponseSchema = ok(z.object({
  kind: z.enum(['skill', 'plugin', 'mcp']),
  slug: z.string(),
  revision: z.number().int().positive(),
  sha256: z.string(),
  status: z.string(),
  files: z.array(registryRevisionFileSchema),
}));

// POST /hermes-registry/revisions/{kind}/{slug}/{revision}/consent (ADMIN)
export const EVIDENCE_MIN = 20;
export const EVIDENCE_MAX = 2000;
export const registryConsentResponseSchema = ok(z.object({
  kind: z.enum(['skill', 'plugin', 'mcp']),
  slug: z.string(),
  revision: z.number().int().positive(),
  status: z.literal('published'),
  /** Profiles the skill's tags assigned it to. */
  assignedTargets: z.number().int().nonnegative().optional(),
}));

// POST /hermes-registry/revisions/skill/{slug}/{revision}/reject (ADMIN)
export const REASON_MAX = 500;
export const heldCaptureRejectResponseSchema = ok(z.object({
  kind: z.literal('skill'),
  slug: z.string(),
  revision: z.number().int().positive(),
  status: z.literal('rejected'),
}));
