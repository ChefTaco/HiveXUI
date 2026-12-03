import {
  AuthorizeConsentRequestSchema,
  BrowserAuthorizationErrorResponseSchema,
  BrowserAuthorizationResponseSchema,
  type AuthorizeConsentRequest,
} from '../../contracts/oathweave-browser.generated';

export type PortalAuthorizationRequest = Readonly<AuthorizeConsentRequest>;
const parameters = {
  client_id: 'clientId', redirect_uri: 'redirectUri', response_type: 'responseType',
  state: 'state', nonce: 'nonce', code_challenge: 'codeChallenge',
  code_challenge_method: 'codeChallengeMethod', scope: 'scope',
  // OpenID Connect re-authentication: prompt=login / select_account / consent / none, max_age.
  prompt: 'prompt', max_age: 'maxAge',
} as const;
const binding = /^[A-Za-z0-9_-]{32,256}$/;
/** Oathweave's login ticket is internal to the portal: it is never taken from the address. */
const requestFields = new Set<string>([...Object.values(parameters), 'loginTicket']);

/** Whether a request asks for a new sign-in, so a live session alone must not answer it. */
export function requiresFreshSignIn(request: PortalAuthorizationRequest): boolean {
  const prompts = (request.prompt ?? '').split(' ');
  return request.maxAge !== undefined || prompts.includes('login') || prompts.includes('select_account');
}

function redirectUri(value: string): void {
  const url = new URL(value);
  if (value.length > 2048 || url.protocol !== 'https:' || url.username || url.password ||
      value.includes('#') || /[\u0000-\u0020\\]/.test(value))
    throw new Error('The application callback must be an HTTPS URL without credentials or a fragment');
  decodeURIComponent(url.pathname);
  decodeURIComponent(url.search);
  const seen = new Set<string>();
  for (const key of url.searchParams.keys()) {
    const normalized = key.toLowerCase();
    if (seen.has(normalized) || ['code', 'state', 'iss', 'error', 'error_description'].includes(normalized))
      throw new Error('The application callback has ambiguous authorization parameters');
    seen.add(normalized);
  }
}

/**
 * The console's own sign-in: its origin and the Oathweave clients it signs in with inside the page.
 * The console gets its codes in memory, from Oathweave's JSON answer. The portal sends a code in
 * an address instead, so a link that named the console as the application would leave a code for
 * the console's own client in the address bar, the browser history and the web server's log.
 */
export interface ConsoleSignIn {
  origin: string;
  clients: readonly string[];
}

/** The request names the console itself as the application. Nothing was asked of Oathweave. */
export class ConsoleSignInRefused extends Error {
  override name = 'ConsoleSignInRefused';
  constructor() {
    super('This sign-in link names the console itself as the application, so it was refused and nothing was authorized. Open the console from its own address instead.');
  }
}

function refuseConsoleSignIn(request: PortalAuthorizationRequest, own: ConsoleSignIn): void {
  if (new URL(request.redirectUri).origin === own.origin || own.clients.includes(request.clientId))
    throw new ConsoleSignInRefused();
}

/**
 * Validate the protocol envelope in addition to the owning product request DTO. With `own`,
 * also refuse a request for the console's own origin or one of its own clients.
 */
export function validatePortalAuthorization(value: unknown, own?: ConsoleSignIn): PortalAuthorizationRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => !requestFields.has(key)))
    throw new Error('Unsupported authorization request');
  const request = AuthorizeConsentRequestSchema.parse(value);
  if (!/^hivexui-[a-z0-9-]{1,192}$/.test(request.clientId) || request.responseType !== 'code' ||
      !binding.test(request.state ?? '') || !binding.test(request.nonce ?? '') ||
      request.codeChallengeMethod !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(request.codeChallenge ?? '') ||
      !request.scope || request.scope.length > 1000 ||
      !/^[A-Za-z0-9:_-]+(?: [A-Za-z0-9:_-]+)*$/.test(request.scope) || !request.scope.split(' ').includes('openid'))
    throw new Error('Authorization requires a public client, Code with S256 PKCE, OpenID scope, state and nonce');
  redirectUri(request.redirectUri);
  if (own) refuseConsoleSignIn(request, own);
  return Object.freeze(request);
}

export function parsePortalAuthorization(search: string, own?: ConsoleSignIn): PortalAuthorizationRequest {
  if (search.length > 8192) throw new Error('Authorization request is too large');
  decodeURIComponent(search); // URLSearchParams otherwise silently replaces malformed UTF-8.
  const query = new URLSearchParams(search);
  const body: Record<string, string | number> = {};
  for (const [key, value] of query) {
    if (!Object.hasOwn(parameters, key) || Object.hasOwn(body, parameters[key as keyof typeof parameters]))
      throw new Error('Unknown or repeated authorization parameter');
    if (key === 'max_age') {
      // An integer number of seconds, as OpenID Connect defines it.
      if (!/^\d{1,10}$/.test(value)) throw new Error('max_age must be a whole number of seconds');
      body.maxAge = Number(value);
    } else body[parameters[key as keyof typeof parameters]] = value;
  }
  return validatePortalAuthorization(body, own);
}

/** Append only a validated response to the exact callback that the API accepted. */
export function authorizationRedirect(request: PortalAuthorizationRequest, value: unknown, issuer: string, own?: ConsoleSignIn): string {
  const input = validatePortalAuthorization(request, own);
  const result = BrowserAuthorizationResponseSchema.parse(value);
  if (result.state !== input.state || result.iss !== issuer || !/^[A-Za-z0-9_-]{1,2048}$/.test(result.code))
    throw new Error('Invalid authorization response');
  const separator = input.redirectUri.includes('?')
    ? /[?&]$/.test(input.redirectUri) ? '' : '&' : '?';
  return input.redirectUri + separator + 'code=' + encodeURIComponent(result.code) +
    '&state=' + encodeURIComponent(result.state) + '&iss=' + encodeURIComponent(result.iss);
}

/**
 * The callback with an OAuth error (`access_denied`, `login_required`, `consent_required`) that
 * Oathweave returns for a cancelled, declined or `prompt=none` request. Only the exact callback
 * the request named, with its state and the configured issuer, is accepted.
 */
export function authorizationErrorRedirect(request: PortalAuthorizationRequest, value: unknown, issuer: string, own?: ConsoleSignIn): string {
  const input = validatePortalAuthorization(request, own);
  const result = BrowserAuthorizationErrorResponseSchema.parse(value);
  if (result.state !== input.state || result.iss !== issuer) throw new Error('Invalid authorization response');
  const target = new URL(result.redirectTo);
  const callback = new URL(input.redirectUri);
  if (target.origin !== callback.origin || target.pathname !== callback.pathname || !result.redirectTo.startsWith(input.redirectUri) ||
      target.searchParams.get('error') !== result.error || target.searchParams.get('state') !== input.state || target.searchParams.get('iss') !== issuer)
    throw new Error('Invalid authorization response');
  return result.redirectTo;
}
