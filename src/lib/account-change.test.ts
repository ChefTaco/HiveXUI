// The console shows one person and holds tokens for one person. Oathweave's session is the whole
// browser's, so another tab can sign in as someone else. From then on the session read and every
// new ID token name that other account: the console keeps none of it and starts again.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHash, webcrypto } from 'node:crypto';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { AccountChanged, createBrowserAuth } from './browser-auth';
import { takeAccountChangedNote } from './session-events';
import { clearAccess, configureEndpoint, createApiFetch, setAccessProvider } from './transport';

vi.stubGlobal('crypto', webcrypto);
vi.stubGlobal('location', { origin: 'https://console.example.com' });
const config = { issuer: 'https://identity.example.com', apiPrefix: '/api/identity', clients: { emberpath: 'hivexui-emberpath' } };
let keys: Awaited<ReturnType<typeof generateKeyPair>>;
beforeAll(async () => {
  keys = await generateKeyPair('RS256');
});
afterEach(() => {
  clearAccess();
  setAccessProvider(undefined);
});

/** An Oathweave whose browser session belongs to `account.current`. */
function oathweave(account: { current: string }, logout: () => Response = () => Response.json({ ok: true })) {
  const nonces = new Map<string, string>();
  let codes = 0;
  const send = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
    const path = String(input);
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, string>;
    if (path.endsWith('/oauth/jwks')) return Response.json({ keys: [{ ...(await exportJWK(keys.publicKey)), kid: 'fixture' }] });
    if (path.endsWith('/browser/session')) return Response.json({ principal: { sub: account.current, username: account.current, roles: [], permissions: [] } });
    if (path.endsWith('/auth/login')) return Response.json({ success: true });
    if (path.endsWith('/browser/logout')) return logout();
    if (path.endsWith('/oauth/authorize')) {
      const code = `fixture-code-${++codes}`;
      nonces.set(code, body.nonce!);
      return Response.json({ code, state: body.state, iss: config.issuer });
    }
    if (path.endsWith('/oauth/token')) {
      const access = `obviously-fake-token-for-${account.current}`;
      const hash = createHash('sha256').update(access).digest().subarray(0, 16).toString('base64url');
      const id = await new SignJWT({ nonce: nonces.get(body.code!), at_hash: hash })
        .setProtectedHeader({ alg: 'RS256', kid: 'fixture' })
        .setSubject(account.current)
        .setIssuer(config.issuer)
        .setAudience(body.client_id!)
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(keys.privateKey);
      return Response.json({ access_token: access, id_token: id, token_type: 'Bearer', expires_in: 300 });
    }
    if (path.startsWith('/api/emberpath/')) return Response.json({ authorization: new Headers(init?.headers).get('authorization') });
    throw new Error(`Unexpected fixture endpoint ${path}`);
  });
  const reload = vi.fn();
  const auth = createBrowserAuth(config, send, reload);
  configureEndpoint('emberpath', '/api/emberpath');
  /** The bearer a product request would carry now, without asking for a new one. */
  const bearer = async () => ((await (await createApiFetch(send)('/api/emberpath/probe')).json()) as { authorization: string | null }).authorization;
  return { auth, send, reload, bearer };
}

describe('one account per console', () => {
  it('keeps a token issued for the account the console shows', async () => {
    const account = { current: 'alice' };
    const { auth, reload, bearer } = oathweave(account);
    expect((await auth.me()).user.id).toBe('alice');
    await expect(auth.ensure('emberpath')).resolves.toBeUndefined();
    expect(await bearer()).toBe('Bearer obviously-fake-token-for-alice');
    expect(reload).not.toHaveBeenCalled();
  });

  it('reloads when a later session read names another account, and only once', async () => {
    const account = { current: 'alice' };
    const { auth, reload, bearer } = oathweave(account);
    await auth.me();
    await auth.ensure('emberpath');
    account.current = 'bob';
    await expect(auth.me()).rejects.toThrow('Another account signed in to Oathweave in this browser.');
    await expect(auth.me()).rejects.toBeInstanceOf(AccountChanged);
    expect(reload).toHaveBeenCalledOnce();
    // The token issued for the first account went with it.
    expect(await bearer()).toBeNull();
  });

  it('refuses a token issued for another account, keeps nothing and reloads', async () => {
    const account = { current: 'alice' };
    const { auth, reload, bearer } = oathweave(account);
    await auth.me();
    account.current = 'bob';
    await expect(auth.ensure('emberpath')).rejects.toBeInstanceOf(AccountChanged);
    expect(reload).toHaveBeenCalledOnce();
    expect(await bearer()).toBeNull();
  });

  it('follows a sign-in on this page without a reload', async () => {
    const account = { current: 'alice' };
    const { auth, reload, bearer } = oathweave(account);
    await auth.me();
    account.current = 'bob';
    expect((await auth.login('bob', 'obviously-fake-password')).user.id).toBe('bob');
    await auth.ensure('emberpath');
    expect(await bearer()).toBe('Bearer obviously-fake-token-for-bob');
    expect(reload).not.toHaveBeenCalled();
  });

  it('lets a different person sign in after the session ended', async () => {
    const account = { current: 'alice' };
    const { auth, reload } = oathweave(account);
    await auth.me();
    auth.invalidate();
    account.current = 'bob';
    expect((await auth.me()).user.id).toBe('bob');
    expect(reload).not.toHaveBeenCalled();
  });

  it('still holds the console to its account after a sign-out that failed', async () => {
    const account = { current: 'alice' };
    const { auth, reload } = oathweave(account, () => new Response('Bad gateway', { status: 502 }));
    await auth.me();
    await expect(auth.logout()).rejects.toMatchObject({ status: 502 });
    account.current = 'bob';
    await expect(auth.me()).rejects.toBeInstanceOf(AccountChanged);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('reloads the page by default and leaves a note for the page that opens', async () => {
    const stored = new Map<string, string>();
    vi.stubGlobal('sessionStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value), removeItem: (key: string) => void stored.delete(key) });
    const pageReload = vi.fn();
    vi.stubGlobal('location', { origin: 'https://console.example.com', reload: pageReload });
    try {
      const account = { current: 'alice' };
      const { send } = oathweave(account);
      const auth = createBrowserAuth(config, send);
      await auth.me();
      account.current = 'bob';
      await expect(auth.me()).rejects.toBeInstanceOf(AccountChanged);
      expect(pageReload).toHaveBeenCalledOnce();
      // The note holds no name and no credential, and is read once.
      expect([...stored.values()]).toEqual(['1']);
      expect(takeAccountChangedNote()).toBe(true);
      expect(takeAccountChangedNote()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
      vi.stubGlobal('crypto', webcrypto);
      vi.stubGlobal('location', { origin: 'https://console.example.com' });
    }
  });
});
