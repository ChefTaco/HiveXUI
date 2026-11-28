import { proserReadinessSchema } from '@contracts/proser-readiness';
import type { RegistryConnection } from './registry';

/**
 * Proser, the writing studio, is not a console product: it has its own web app and sign-in, and
 * HiveXUI holds no Proser credential. An operator registers it in the Hive Registry as an
 * externally managed, public product, and the overview then shows its card. The card links out to
 * the app and, when the ingress gives Proser a same-origin route, shows its readiness.
 */
export const PROSER_PRODUCT_ID = 'proser';
/** The `nativeApis` key that names Proser's web app in its Registry connection. */
export const PROSER_APP_KEY = 'web';
/** Proser's anonymous readiness check, relative to its `browserPrefix`. */
export const PROSER_READINESS_PATH = '/api/readiness';
const READ_TIMEOUT_MS = 5000;

export type ProserStatus =
  /** No same-origin route: the Registry lists Proser, and only Proser itself can say more. */
  | { state: 'listed' }
  | { state: 'ready'; latencyMs: number }
  /** It answered, and these components are not ready yet. */
  | { state: 'not-ready'; waiting: string[]; latencyMs: number }
  | { state: 'unavailable'; reason: 'unreachable' | 'malformed' };

/** The web app the card links to: an HTTPS URL, since the Registry contract allows no other. */
export const proserAppUrl = (connection: RegistryConnection | null): string | null =>
  connection?.nativeApis[PROSER_APP_KEY] ?? null;

const settled = new Set(['ready', 'healthy', 'disabled']);

/**
 * A `browserPrefix` the card may fetch: a path on this origin. `//host` or `/\\host` would be
 * read as a protocol-relative URL on another origin, so such a prefix counts as no route. Registry
 * contract 5 refuses one too; this check stays so the card never trusts that alone. The page's CSP
 * would block the request as well; this keeps the card from ever trying.
 */
export const sameOriginPrefix = (prefix: string | null | undefined): string | null =>
  prefix && prefix.startsWith('/') && !/^\/[/\\]/.test(prefix) ? prefix : null;

/**
 * Proser's readiness through the ingress. The check is anonymous on purpose: it sends no token and
 * no cookie, because Proser accepts neither from HiveXUI, and the browser never calls Proser's own
 * origin (the page's CSP allows only this origin). A 503 carries the same body as a 200, so it
 * still says which components are waiting. Never rejects.
 */
export async function readProserStatus(connection: RegistryConnection | null, request: typeof fetch = fetch): Promise<ProserStatus> {
  const prefix = sameOriginPrefix(connection?.browserPrefix);
  if (!prefix) return { state: 'listed' };
  const started = performance.now();
  let response: Response;
  try {
    response = await request(prefix.replace(/\/+$/, '') + PROSER_READINESS_PATH, {
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    });
  } catch {
    return { state: 'unavailable', reason: 'unreachable' };
  }
  const latencyMs = Math.round(performance.now() - started);
  if (!response.ok && response.status !== 503) return { state: 'unavailable', reason: 'unreachable' };
  const parsed = proserReadinessSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) return { state: 'unavailable', reason: 'malformed' };
  const waiting = Object.entries(parsed.data.data.components)
    .filter(([, state]) => !settled.has(state))
    .map(([name]) => name)
    .sort();
  if (response.ok && parsed.data.data.ready && waiting.length === 0) return { state: 'ready', latencyMs };
  return { state: 'not-ready', waiting, latencyMs };
}
