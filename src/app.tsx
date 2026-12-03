import { clearAccess, endChatSession } from './lib/transport';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { describeApiError } from '@lib/api-error';
const ChatInviteRedemption = lazy(() => import('./modules/chat/invite-redemption'));
const CommandPalette = lazy(() => import('./components/command-palette'));
const InboxBell = lazy(() => import('./modules/inbox/bell'));
import { ProductAccess } from './components/product-access';
import { ViewBoundary } from './components/view-boundary';
import { adminApi, ApiError, SecondFactorRequired } from './lib/api';
import { onSessionEnded, signInServiceUnreachable, takeAccountChangedNote, type SessionEnd } from './lib/session-events';
import { LoginRequired, MfaRequired, PasskeySignInUnavailable, PasswordExpired } from './lib/browser-auth';
import { ConsoleSignInRefused, parsePortalAuthorization, requiresFreshSignIn, type PortalAuthorizationRequest } from './lib/authorization-portal';
import {
  breadcrumbs,
  findActiveNav,
  navProducts,
  paletteScreens,
  missingNotice,
  resolveDeepLink,
  shellLocation,
  showsShellRefresh,
  showsShellStatus,
  titleFor,
  viewAddress,
  viewAvailable,
  visibleNavGroups,
  type ViewKey,
} from './lib/navigation';
import { navigateTo, ROUTES, routeFor, underPrefix } from './lib/routes';
import { type MagnusNavContext } from './modules/magnus/nav';
import { isStudioPath, openStudio } from './modules/studio/paths';
import {
  browserIdentity,
  browserSignInMissing,
  chooseLocalSignIn,
  consoleSignIn,
  localSignIn,
  localSignInOffered,
  productEnabled,
  productInstalled,
} from './lib/runtime';
import { LocalShell } from './components/local-shell';
import { useRegistry } from './lib/registry';
import type { AdminUser } from './lib/types';
import { StoreProvider, useStoreDemand, useStoreStatus } from './lib/store';
import { Icon, HiveSigil } from './components/icons';
import { AuthLimitsStrip } from './components/auth-limits-strip';
import { Breadcrumb } from './components/breadcrumb';
import { SidebarNav } from './components/sidebar-nav';
import { SetupNudge } from './components/setup-nudge';
import { SignOutFailed, useSignOut } from './components/sign-out';
import { ThemeMenu } from './components/theme-menu';
import { initials } from './lib/format';
import { RelativeTime } from './components/relative-time';
import { Button, buttonClass } from '@ui';
import { useToast } from './components/toast';
import { SkipLink } from './components/skip-link';
import { useDocumentTitle } from './lib/document-title';
import { useNavigationDrawer } from './lib/nav-drawer';

type AuthState = 'checking' | 'unauthed' | 'authed';
type StartupState = AuthState | 'unreachable';

export { signInServiceUnreachable };

/** What the sign-in form says after a session ended while the console was open. */
const SESSION_END_NOTICE: Record<SessionEnd, string> = {
  expired: 'Your session ended. Sign in again to continue where you were.',
  'signed-out': 'You signed out in another tab. Sign in again to continue.',
};

export function App() {
  if (location.pathname === '/auth/authorize') return <AuthorizationPortal />;
  // Public: the person redeeming an invite has no identity to sign in with.
  if (location.pathname === '/signup') return <ViewBoundary label="Chat invite redemption"><Suspense fallback={<Background />}><ChatInviteRedemption /></Suspense></ViewBoundary>;
  if (browserSignInMissing()) return <BrowserSignInRequired />;
  return <ConsoleApp />;
}

/** Where configuring Oathweave browser sign-in for HiveXUI is described. */
export const BROWSER_SIGN_IN_DOCS = 'https://github.com/ChefTaco/HiveXUI#runtimejson';

/**
 * No Oathweave browser sign-in is configured. HiveXUI never asks for a password on a product's
 * behalf, so there is no sign-in form to fall back to: this says what to configure instead.
 */
function BrowserSignInRequired() {
  useDocumentTitle('Configure Oathweave sign-in');
  return <><Background /><main className="login-shell"><section className="login-card" aria-labelledby="browser-sign-in-title">
    <HiveSigil className="login-sigil" />
    <p className="login-eyebrow">Hive:Magnus</p>
    <h1 id="browser-sign-in-title">Configure Oathweave browser sign-in</h1>
    <p className="login-sub">This console has no Oathweave browser sign-in, so nobody can sign in to it yet.</p>
    <div className="error-banner" role="alert">
      <Icon.Alert aria-hidden="true" />
      HiveXUI signs in only through Oathweave. Add the <code>identity</code> block to <code>runtime.json</code> (the
      installation's <code>IAM_BROWSER_ISSUER</code>, the Oathweave API prefix and a public client for each product), then reload.
    </div>
    <p className="muted">
      See <a href={BROWSER_SIGN_IN_DOCS} target="_blank" rel="noreferrer">runtime.json in the HiveXUI documentation</a>. A
      standalone Cindertrace uses <code>{'"mode": "local"'}</code> instead. The Emberpath password sign-in this console used to
      offer is retired.
    </p>
  </section></main></>;
}

function ConsoleApp() {
  const [auth, setAuth] = useState<StartupState>('checking');
  const [user, setUser] = useState<AdminUser | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [startupError, setStartupError] = useState('');
  const [ended, setEnded] = useState<SessionEnd | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const result = await adminApi.me();
        if (active) {
          setUser(result.user);
          setAuth('authed');
        }
      } catch (caught) {
        if (!active) return;
        // An outage is not a signed-out session: a sign-in form would only fail at the gateway.
        if (signInServiceUnreachable(caught)) {
          setStartupError(describeApiError(caught, ''));
          setAuth('unreachable');
        } else setAuth('unauthed');
      }
    })();
    return () => {
      active = false;
    };
  }, [attempt]);

  const handleAuthExpired = useCallback(() => {
    // The chat cookie is the origin's, not this tab's: end it here too, for a session that ended
    // elsewhere (another tab signed out, or Oathweave dropped it). Best effort, never awaited.
    void endChatSession();
    browserIdentity()?.invalidate();
    clearAccess();
    setUser(null);
    setAuth('unauthed');
  }, []);
  // Every page and tab ends here when the session does: the address is kept, so signing in again
  // returns to the same page.
  const authRef = useRef(auth);
  authRef.current = auth;
  useEffect(
    () =>
      onSessionEnded((reason) => {
        if (authRef.current !== 'authed') return;
        setEnded(reason);
        handleAuthExpired();
      }),
    [handleAuthExpired],
  );

  if (auth === 'checking') {
    return (
      <>
        <Background />
        <div className="center-load">
          <span className="spinner spinner--lg" />
        </div>
      </>
    );
  }

  if (auth === 'unreachable')
    return (
      <SignInUnavailable
        detail={startupError}
        onRetry={() => {
          setAuth('checking');
          setAttempt((value) => value + 1);
        }}
        onSignIn={() => setAuth('unauthed')}
      />
    );

  if (auth === 'unauthed') {
    return (
      <>
        <LoginScreen
          initialNotice={ended ? SESSION_END_NOTICE[ended] : ''}
          onSuccess={(loggedIn) => {
            setEnded(null);
            setUser(loggedIn);
            setAuth('authed');
          }}
        />
      </>
    );
  }

  if (localSignIn())
    return (
      <>
        <Background />
        <LocalShell user={user} onLogout={handleAuthExpired} />
      </>
    );
  return <SignedIn user={user} onLogout={handleAuthExpired} />;
}

const subscribeLocation = (listener: () => void) => {
  window.addEventListener('popstate', listener);
  return () => window.removeEventListener('popstate', listener);
};
const currentPath = () => location.pathname;

/**
 * A fullscreen product (Studio, under /studio) replaces the shell rather than rendering inside it,
 * but only while it is installed. Every other address is the shell. Each one reads its state from
 * the address when it mounts, so moving between them needs nothing else.
 */
function SignedIn({ user, onLogout }: { user: AdminUser | null; onLogout: () => void }) {
  const pathname = useSyncExternalStore(subscribeLocation, currentPath);
  // The Registry may answer late and remove Studio; this re-reads the gate when it does.
  useRegistry();
  const fullscreen = ROUTES.find((route) => 'fullscreen' in route && underPrefix(pathname, route.prefix.path) && viewAvailable(route.id, productInstalled));
  if (fullscreen) {
    const Page = fullscreen.component;
    return (
      <ViewBoundary key={fullscreen.id} label={fullscreen.title} resetKey={pathname}>
        <Suspense fallback={<><Background /><div className="center-load"><span className="spinner spinner--lg" /></div></>}>
          <Page view={fullscreen.id} currentUser={user} onNavigate={() => {}} onAuthExpired={onLogout} />
        </Suspense>
      </ViewBoundary>
    );
  }
  return (
    <StoreProvider onAuthExpired={onLogout}>
      <Shell user={user} onLogout={onLogout} />
    </StoreProvider>
  );
}

function AuthorizationPortal() {
  const [selection] = useState(() => {
    // The portal serves other applications. A request that names the console itself is refused here,
    // before anything is asked of Oathweave.
    try { return { request: parsePortalAuthorization(location.search, consoleSignIn()), error: '' }; }
    catch (caught) { return { request: null, error: caught instanceof ConsoleSignInRefused ? caught.message : 'This authorization request is invalid. Return to the application to start sign-in again.' }; }
  });
  // 'approve' asks Oathweave; 'sign-in' shows the form (no session, or a new sign-in is required).
  const [phase, setPhase] = useState<'checking' | 'sign-in' | 'approve'>('checking');
  // Oathweave's login ticket binds a required new sign-in to this exact request.
  const [ticket, setTicket] = useState<string | undefined>(undefined);
  const [error, setError] = useState(selection.error);
  const [cancelling, setCancelling] = useState(false);
  const identity = browserIdentity();
  useDocumentTitle('Oathweave sign-in');
  useEffect(() => {
    if (!selection.request || !identity) return;
    // prompt=login, select_account or max_age: a live session alone must not answer. Ask Oathweave first.
    if (requiresFreshSignIn(selection.request)) { setPhase('approve'); return; }
    let active = true;
    void identity.me().then(() => { if (active) setPhase('approve'); })
      .catch(() => { if (active) setPhase('sign-in'); });
    return () => { active = false; };
  }, [selection, identity]);
  useEffect(() => {
    if (phase !== 'approve' || !selection.request || !identity || error) return;
    let active = true;
    const request: PortalAuthorizationRequest = ticket ? { ...selection.request, loginTicket: ticket } : selection.request;
    void identity.approveAuthorization(request).then(approval => {
      if (active) approval.redirect(url => location.replace(url));
    }).catch(caught => {
      if (!active) return;
      if (caught instanceof LoginRequired && !ticket) {
        setTicket(caught.ticket);
        setPhase('sign-in');
      } else setError(describeApiError(caught, 'Authorization could not be completed'));
    });
    return () => { active = false; };
  }, [phase, selection, identity, error, ticket]);
  async function cancel() {
    if (!identity || !selection.request) return;
    setCancelling(true);
    try {
      // Oathweave answers access_denied for the application's exact callback.
      const target = await identity.cancelAuthorization(selection.request);
      location.replace(target);
    } catch {
      identity.invalidate();
      setError('Authorization cancelled. Return to the application to start again.');
    } finally {
      setCancelling(false);
    }
  }
  if (!error && identity && selection.request && phase === 'sign-in')
    return <LoginScreen authorization reauthentication={!!ticket} onCancel={() => void cancel()} onSuccess={() => setPhase('approve')} />;
  const message = error || (!identity ? 'Oathweave sign-in is not configured for this console.' : 'Checking your sign-in and application access…');
  return <><Background /><main className="login-shell"><section className="login-card" aria-labelledby="authorization-title">
    <HiveSigil className="login-sigil" />
    <p className="login-eyebrow">Hive:Magnus</p><h1 id="authorization-title">Oathweave sign-in</h1>
    <p className="login-sub">Continue securely to your application.</p>
    <p role={error || !identity ? 'alert' : 'status'} className={error || !identity ? 'error-banner' : 'muted'}>{message}</p>
    {!error && identity && selection.request && <Button disabled={cancelling} onClick={() => void cancel()}>Cancel authorization</Button>}
  </section></main></>;
}

/** The sign-in service did not answer at startup. Retry, or use the Cindertrace recovery sign-in. */
function SignInUnavailable({ detail, onRetry, onSignIn }: { detail: string; onRetry: () => void; onSignIn: () => void }) {
  const local = localSignIn(), offered = localSignInOffered();
  const service = local ? 'Cindertrace' : 'Oathweave';
  useDocumentTitle('Identity service unreachable');
  return (
    <>
      <Background />
      <main className="login-shell">
        <section className="login-card" aria-labelledby="sign-in-unavailable-title">
          <HiveSigil className="login-sigil" />
          <p className="login-eyebrow">Hive:Magnus</p>
          <h1 id="sign-in-unavailable-title">The identity service is unreachable</h1>
          <p className="login-sub">
            {service} did not answer, so the console cannot check your sign-in. Your session may still be valid.
          </p>
          <div className="error-banner" role="alert">
            <Icon.Alert aria-hidden="true" />
            {detail || `${service} could not be reached. Try again in a moment.`}
          </div>
          <Button variant="primary" onClick={onRetry}>
            <Icon.Refresh className="btn-ico" />
            Retry
          </Button>
          {offered && !local ? (
            <Button variant="ghost" type="button" onClick={() => chooseLocalSignIn(true)}>
              Cindertrace recovery sign-in
            </Button>
          ) : null}
          <Button variant="ghost" type="button" onClick={onSignIn}>
            Show the sign-in form
          </Button>
        </section>
      </main>
    </>
  );
}

function Background() {
  return (
    <>
      <div className="console-backdrop" aria-hidden />
      <div className="console-scanlines" aria-hidden />
    </>
  );
}

/* ===================== Login ===================== */

function LoginScreen({ onSuccess, authorization = false, reauthentication = false, onCancel, initialNotice = '' }: { onSuccess: (user: AdminUser) => void; authorization?: boolean; reauthentication?: boolean; onCancel?: () => void; initialNotice?: string }) {
  const local = localSignIn(), offered = localSignInOffered();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState<MfaRequired | null>(null);
  // Cindertrace's local sign-in asks for the code with the password again, so the password is kept.
  const [secondFactor, setSecondFactor] = useState<false | 'mfa' | 'totp'>(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'sign-in' | 'recover' | 'reset'>('sign-in');
  const [email, setEmail] = useState(''),
    [recoveryCode, setRecoveryCode] = useState('');
  const [newPassword, setNewPassword] = useState(''),
    [confirmation, setConfirmation] = useState('');
  const [notice, setNotice] = useState(initialNotice);
  // A passwordless passkey sign-in, offered until Oathweave says it has it turned off.
  const [passkeyOffered, setPasskeyOffered] = useState(() => !local && !!browserIdentity()?.passkeySignInOffered());
  useDocumentTitle(authorization ? 'Oathweave sign-in' : mode === 'sign-in' ? 'Sign in' : 'Password recovery');
  function changeMode(value: typeof mode) {
    setMode(value);
    setChallenge(null);
    setSecondFactor(false);
    setPassword('');
    setCode('');
    setRecoveryCode('');
    setNewPassword('');
    setConfirmation('');
    setError(null);
    setNotice('');
  }

  async function passkey() {
    const identity = browserIdentity();
    if (!identity || !challenge) return;
    setBusy(true);
    setError(null);
    try {
      onSuccess((await identity.completePasskey(challenge.token)).user);
      setChallenge(null);
    } catch (error) {
      setError(
        describeApiError(error, 'Passkey verification failed'),
      );
    } finally {
      setBusy(false);
    }
  }

  async function passkeySignIn() {
    const identity = browserIdentity();
    if (!identity || local) return;
    setBusy(true);
    setError(null);
    setNotice('');
    try {
      const result = await identity.signInWithPasskey();
      setPassword('');
      onSuccess(result.user);
    } catch (caught) {
      if (caught instanceof PasskeySignInUnavailable) setPasskeyOffered(false);
      setError(describeApiError(caught, 'Passkey sign-in failed'));
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const identity = browserIdentity();
      if (mode === 'recover' && identity) {
        setNotice(await identity.recover(email.trim()));
        return;
      }
      if (mode === 'reset' && identity) {
        if (newPassword !== confirmation)
          throw new Error('Passwords do not match');
        await identity.resetPassword(recoveryCode.trim(), newPassword);
        changeMode('sign-in');
        setNotice('Password updated. Sign in with your new password.');
        return;
      }
      const result =
        challenge && identity
          ? await identity.completeMfa(challenge.token, code.trim())
          : await adminApi.login(username.trim(), password, secondFactor ? code : undefined);
      setPassword('');
      setCode('');
      setSecondFactor(false);
      onSuccess(result.user);
    } catch (caught) {
      if (caught instanceof MfaRequired) {
        setChallenge(caught);
        setPassword('');
        return;
      }
      if (caught instanceof SecondFactorRequired && !secondFactor) {
        setSecondFactor(caught.kind);
        return;
      }
      // An expired password is changed through recovery: open it, saying why.
      if (caught instanceof PasswordExpired && browserIdentity()) {
        changeMode('recover');
        setError(caught.message);
        return;
      }
      setPassword('');
      setCode('');
      setSecondFactor(false);
      const message =
        caught instanceof ApiError
          ? caught.message
          : caught instanceof Error
            ? caught.message
            : 'Login failed';
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Background />
      <div className="login-shell">
        <form className="login-card" onSubmit={submit}>
          <HiveSigil className="login-sigil" />
          <p className="login-eyebrow">Hive:Magnus</p>
          <h1>{authorization ? 'Oathweave sign-in' : local ? (offered ? 'Cindertrace recovery sign-in' : 'Cindertrace sign-in') : 'Control Plane Console'}</h1>
          <p className="login-sub">
            {authorization
              ? reauthentication
                ? 'The application asks you to sign in again before it continues.'
                : 'Sign in to continue to your application.'
              : local
                ? offered
                  ? "Use Cindertrace's local administrator while Oathweave is unavailable. Only Cindertrace is reachable this way."
                  : "Sign in with this installation's Cindertrace account."
                : 'Authenticate to manage this installation.'}
          </p>

          {error ? (
            <div className="error-banner" role="alert">
              <Icon.Alert aria-hidden="true" />
              {error}
            </div>
          ) : null}

          {notice && <p role="status">{notice}</p>}
          {mode === 'recover' ? (
            <label className="field">
              <span className="field-label">Account email</span>
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </label>
          ) : mode === 'reset' ? (
            <>
              <label className="field">
                <span className="field-label">Recovery code</span>
                <input
                  type="password"
                  autoComplete="off"
                  value={recoveryCode}
                  onChange={(event) => setRecoveryCode(event.target.value)}
                  required
                />
              </label>
              <label className="field">
                <span className="field-label">New password</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  required
                />
              </label>
              <label className="field">
                <span className="field-label">Confirm new password</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value)}
                  required
                />
              </label>
            </>
          ) : !challenge && !secondFactor ? (
            <>
              <label className="field">
                <span className="field-label">Username</span>
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  required
                />
              </label>
              <label className="field">
                <span className="field-label">Password</span>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                />
              </label>
            </>
          ) : (
            <label className="field">
              <span className="field-label">
                {secondFactor === 'totp' ? 'Authentication code' : 'Authenticator or recovery code'}
              </span>
              {secondFactor === 'totp' ? (
                // Cindertrace takes the six digits an authenticator app shows (RFC 6238).
                <input
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  pattern="[0-9 ]{6,7}"
                  maxLength={7}
                  aria-describedby="totp-hint"
                  required
                />
              ) : (
                <input
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  autoComplete="one-time-code"
                  required
                />
              )}
              {secondFactor === 'totp' ? <span id="totp-hint" className="field-hint">The 6-digit code your authenticator app shows for Cindertrace.</span> : null}
            </label>
          )}

          <Button variant="primary" type="submit" disabled={busy}>
            {busy ? (
              <span className="spinner" />
            ) : (
              <Icon.Key className="btn-ico" />
            )}
            {mode === 'recover'
              ? 'Request recovery'
              : mode === 'reset'
                ? 'Update password'
                : challenge || secondFactor
                  ? 'Verify and sign in'
                  : 'Sign in'}
          </Button>
          {passkeyOffered && !local && mode === 'sign-in' && !challenge && !secondFactor && (
            <>
              <Button
                type="button"
                onClick={() => void passkeySignIn()}
                disabled={busy}
                aria-describedby="passkey-sign-in-hint"
              >
                Sign in with a passkey
              </Button>
              <span id="passkey-sign-in-hint" className="field-hint">
                No password needed: confirm with your device PIN or biometric.
              </span>
            </>
          )}
          {secondFactor && !browserIdentity() && (
            <Button variant="ghost" type="button" onClick={() => changeMode('sign-in')}>
              Back to sign in
            </Button>
          )}
          {mode === 'sign-in' && challenge?.methods.includes('webauthn') && (
            <Button
              type="button"
              onClick={() => void passkey()}
              disabled={busy}
            >
              Use passkey
            </Button>
          )}
          {browserIdentity() && (
            <div className="login-recovery-actions">
              {mode !== 'sign-in' || challenge ? (
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => changeMode('sign-in')}
                >
                  Back to sign in
                </Button>
              ) : (
                <>
                  <Button
                    variant="ghost"
                    type="button"
                    onClick={() => changeMode('recover')}
                  >
                    Forgot password?
                  </Button>
                  <Button
                    variant="ghost"
                    type="button"
                    onClick={() => changeMode('reset')}
                  >
                    Use recovery code
                  </Button>
                </>
              )}
              {mode === 'recover' && (
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => changeMode('reset')}
                >
                  I have a recovery code
                </Button>
              )}
            </div>
          )}
          {onCancel && (
            <Button variant="ghost" type="button" onClick={onCancel}>
              Cancel and return to the application
            </Button>
          )}
          {!authorization && offered && mode === 'sign-in' && !challenge && (
            <Button variant="ghost" type="button" onClick={() => chooseLocalSignIn(!local)}>
              {local ? 'Return to Oathweave sign-in' : 'Oathweave unavailable? Cindertrace recovery sign-in'}
            </Button>
          )}
          {!authorization && productEnabled('chattermost') && mode === 'sign-in' && !challenge && (
            <a className={buttonClass({ variant: 'ghost' })} href="/signup">Have a chat invite?</a>
          )}
        </form>
      </div>
    </>
  );
}

/* ===================== Authenticated shell ===================== */

function Shell({
  user,
  onLogout,
}: {
  user: AdminUser | null;
  onLogout: () => void;
}) {
  const [deepLink] = useState(() => resolveDeepLink(location, productInstalled));
  const [view, setView] = useState<ViewKey>(deepLink.view);
  const [magnusNav, setMagnusNav] = useState<MagnusNavContext>({});
  // The sections follow the Registry, which may answer after the first paint when it is slow.
  const registry = useRegistry();
  const products = useMemo(() => navProducts(visibleNavGroups(productInstalled, magnusNav)), [magnusNav, registry]);
  const screens = useMemo(() => paletteScreens(products), [products]);
  const [pathname, setPathname] = useState(location.pathname);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const toast = useToast();
  // A dead bookmark lands on the overview; say why rather than change pages silently.
  const toastRef = useRef(toast);
  toastRef.current = toast;
  useEffect(() => {
    if (deepLink.url) history.replaceState(null, '', deepLink.url);
    if (deepLink.missing) toastRef.current.info(deepLink.missing, 'Showing the installation overview instead.');
  }, [deepLink]);
  // The page reloaded because another account took over Oathweave's session in this browser.
  useEffect(() => {
    if (takeAccountChangedNote())
      toastRef.current.info(`The console reloaded for ${user?.username ?? 'another account'}`, 'Another account signed in to Oathweave in this browser, so the console started again as that account.');
  }, [user]);
  // Role and capabilities decide which Magnus entries show. The session and its contract stay in
  // the module's chunks, so this adds one dynamic import to the main chunk.
  useEffect(() => {
    if (!browserIdentity() || !productEnabled('magnus')) return;
    let active = true;
    let unsubscribe: (() => void) | undefined;
    void import('./modules/magnus/session-store').then(({ sessionStore }) => {
      if (!active) return;
      const update = () => {
        const state = sessionStore.get();
        setMagnusNav(state.status === 'ready' ? { role: state.session.role, hermes: state.session.capabilities.hermes } : {});
      };
      unsubscribe = sessionStore.subscribe(update);
      update();
      void sessionStore.load();
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);
  // Links inside modules, linkTo addresses and browser history all end here: the address decides
  // the view. Pages that keep their own state in the query replace the entry, so this sees only
  // real moves.
  useEffect(() => {
    const sync = () => {
      setPathname(location.pathname);
      const next = resolveDeepLink(location, productInstalled);
      if (next.url) history.replaceState(null, '', next.url);
      if (next.missing) toastRef.current.info(next.missing, 'Showing the installation overview instead.');
      setView(next.view);
    };
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  useEffect(() => {
    const open = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((value) => !value);
      }
    };
    window.addEventListener('keydown', open);
    return () => window.removeEventListener('keydown', open);
  }, []);
  // A late answer can remove the page on screen. Leave it the way a dead bookmark does.
  const viewRef = useRef(view);
  viewRef.current = view;
  useEffect(() => {
    if (viewAvailable(viewRef.current, productInstalled)) return;
    toastRef.current.info(missingNotice(routeFor(viewRef.current)), 'Showing the installation overview instead.');
    history.replaceState(null, '', '/');
    setPathname('/');
    setView('hive');
  }, [registry]);
  const [navOpen, setNavOpen] = useState(false);
  const navigationRef = useRef<HTMLElement>(null);
  const navigationToggleRef = useRef<HTMLButtonElement>(null);
  const closeNav = useCallback(() => setNavOpen(false), []);
  useNavigationDrawer(navOpen, closeNav, navigationRef, navigationToggleRef);
  const {
    data,
    loading,
    refreshing,
    error,
    loadIssues,
    lastSync,
    refresh,
    resourceFreshness,
  } = useStoreStatus();
  // Only the pages that show the shared Emberpath store wait for it; every other page renders at once.
  const storePage = showsShellStatus(view);
  useStoreDemand(storePage);

  const counts: Partial<Record<ViewKey, number>> = {
    providers: data.providers.length,
    traces: data.traces.length,
    audit: data.audit.length,
    actors: data.actors.length,
    incidents: data.incidents.length,
    keys: data.clientKeys.length,
  };

  // The sign-in form follows only a confirmed sign-out; a failed one stays here and says so.
  const { signOut, failure: signOutFailure, busy: signingOut } = useSignOut(onLogout);

  /** Follows an address from the route table, such as a search result. */
  function openAddress(href: string) {
    setNavOpen(false);
    browserIdentity()?.retryConsent();
    if (isStudioPath(href.split(/[?#]/, 1)[0]!)) {
      setPaletteOpen(false);
      openStudio(href);
      return;
    }
    navigateTo(href);
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.topbar .title')?.focus());
  }

  function navigate(requested: string, path?: string) {
    const target = viewAvailable(requested, productInstalled) ? routeFor(requested)! : routeFor('hive')!;
    setNavOpen(false);
    // Opening a page is a fresh request for its product: a declined consent prompt may be reviewed again.
    browserIdentity()?.retryConsent();
    // Studio opens over the shell and returns here when it closes.
    if (target.fullscreen) {
      setPaletteOpen(false);
      openStudio(path);
      return;
    }
    const next = target.id as ViewKey;
    setView(next);
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>('.topbar .title')?.focus(),
    );
    // A product with its own addresses is a real move in history.
    if (target.prefix) {
      history.pushState(null, '', viewAddress(next, path));
      window.dispatchEvent(new PopStateEvent('popstate'));
      return;
    }
    const url = new URL(location.href);
    // Leaving a product's addresses is a real move too: Back returns to its page.
    const leaving = ROUTES.some((route) => 'prefix' in route && underPrefix(url.pathname, route.prefix.path));
    if (leaving) {
      url.pathname = '/';
      url.search = '';
      url.hash = '';
    }
    url.searchParams.set('page', next);
    if (leaving) {
      history.pushState(null, '', url);
      setPathname('/');
    } else history.replaceState(null, '', url);
  }

  const failures = data.telemetry?.totals.failures ?? 0;
  const displayName = user?.displayName ?? user?.username ?? 'Operator';
  const where = shellLocation(view, pathname);
  const activeNav = findActiveNav(products, view, where.navPath);
  const crumbs = breadcrumbs(activeNav, titleFor(view), where.path ? titleFor(view, where.path) : undefined, where.path);
  useDocumentTitle(crumbs.at(-1)?.label ?? titleFor(view));

  return (
    <>
      <SkipLink />
      <Background />
      <div className="app-shell">
        <aside
          id="product-navigation"
          ref={navigationRef}
          className={navOpen ? 'sidebar sidebar--open' : 'sidebar'}
        >
          <div className="brand">
            <HiveSigil className="brand-sigil" />
            <div>
              <strong>HiveXUI</strong>
              <span>Unified Control</span>
            </div>
          </div>

          <SidebarNav products={products} active={activeNav} counts={counts} onNavigate={navigate} />

          <div className="sidebar-footer">
            <div className="sidebar-user">
              <span className="user-avatar">{initials(displayName)}</span>
              <div>
                <strong>{displayName}</strong>
                <span>{user?.roles?.join(', ') || 'Signed in'}</span>
              </div>
            </div>
            <button type="button" className="topbar-icon" aria-label="Sign out" title="Sign out" disabled={signingOut} onClick={() => void signOut()}>
              <Icon.Logout aria-hidden="true" />
            </button>
          </div>
        </aside>

        <main className="main" id="main-content" tabIndex={-1}>
          {/* Only here, after sign-in: the sign-in screens tell a visitor nothing about the limits. */}
          <AuthLimitsStrip />
          <header className="topbar">
            <button
              ref={navigationToggleRef}
              aria-expanded={navOpen}
              aria-controls="product-navigation"
              className="menu-toggle"
              onClick={() => setNavOpen((open) => !open)}
              aria-label="Toggle navigation"
            >
              <Icon.Menu />
            </button>
            <Breadcrumb crumbs={crumbs} onNavigate={navigate} />
            <div className="topbar-meta">
              {showsShellStatus(view) ? (
                <span className={statusPipClass(error, failures)}>
                  <span className="pip-dot" />
                  {error ? 'Sync error' : failures > 0 ? `${failures} failures` : 'Healthy'}
                  <span aria-hidden="true">·</span>
                  {lastSync ? <RelativeTime prefix="Synced " value={lastSync} /> : 'Syncing…'}
                  <details>
                    <summary>Panels<span className="sr-only"> freshness</span></summary>
                    <div className="status-pip__panel">
                      {Object.entries(resourceFreshness).map(([key, value]) => (
                        <p key={key}>
                          {key}:{' '}
                          {value?.lastSuccess ? <RelativeTime value={value.lastSuccess} /> : 'Never loaded'}
                          {value?.error ? ' · ' + value.error : ''}
                        </p>
                      ))}
                    </div>
                  </details>
                </span>
              ) : null}
              <button type="button" className="topbar-search" onClick={() => setPaletteOpen(true)} aria-keyshortcuts="Control+K Meta+K" title="Search every screen">
                <Icon.Search aria-hidden="true" />
                <span>Search<span className="sr-only"> screens</span></span>
                <kbd className="key" aria-hidden="true">{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl+K'}</kbd>
              </button>
              {showsShellRefresh(view) ? (
                <button
                  type="button"
                  className="topbar-icon"
                  aria-label="Refresh"
                  title="Refresh"
                  onClick={() => {
                    browserIdentity()?.retryConsent();
                    void refresh();
                  }}
                  disabled={refreshing}
                >
                  {refreshing ? <span className="spinner" /> : <Icon.Refresh aria-hidden="true" />}
                </button>
              ) : null}
              <ThemeMenu />
              <SetupNudge user={user} onOpen={() => navigate('setup')} />
              <ViewBoundary quiet label="Inbox bell">
                <Suspense fallback={null}>
                  <InboxBell subject={user?.id || 'operator'} onOpenInbox={() => navigate('inbox')} />
                </Suspense>
              </ViewBoundary>
            </div>
          </header>

          <div className="content">
            {signOutFailure ? <SignOutFailed detail={signOutFailure} busy={signingOut} onRetry={() => void signOut()} /> : null}
            {loading && storePage ? (
              <div className="center-load">
                <span className="spinner spinner--lg" />
              </div>
            ) : (
              <>
                {error && storePage ? (
                  <div className="sync-warning">
                    <Icon.Alert />
                    <div>
                      <strong>{error}</strong>
                      {loadIssues.length > 0 ? (
                        <span>{loadIssues.slice(0, 3).join(' · ')}</span>
                      ) : null}
                    </div>
                    <Button
                      variant="ghost" size="sm"
                      onClick={() => {
                        browserIdentity()?.retryConsent();
                        void refresh();
                      }}
                      disabled={refreshing}
                    >
                      {refreshing ? (
                        <span className="spinner" />
                      ) : (
                        <Icon.Refresh className="btn-ico" />
                      )}
                      Retry
                    </Button>
                  </div>
                ) : null}
                {/* One failing page, or a chunk gone after an upgrade, leaves the shell working. */}
                {/* Not keyed: IAM's sections share one page that keeps its forms between them. */}
                <ViewBoundary label={titleFor(view)} resetKey={`${view} ${pathname}`}>
                  <ViewContent
                    view={view}
                    onNavigate={navigate}
                    user={user}
                    onAuthExpired={onLogout}
                  />
                </ViewBoundary>
              </>
            )}
          </div>
        </main>
        {navOpen ? (
          <div className="scrim scrim--nav" onClick={() => setNavOpen(false)} />
        ) : null}
      </div>
      {paletteOpen ? (
        <ViewBoundary quiet label="Search palette">
          <Suspense fallback={null}>
            <CommandPalette screens={screens} user={user} onNavigate={navigate} onOpen={openAddress} onClose={() => setPaletteOpen(false)} />
          </Suspense>
        </ViewBoundary>
      ) : null}
    </>
  );
}

function statusPipClass(error: string | null, failures: number): string {
  if (error) return 'status-pip status-pip--err';
  if (failures > 0) return 'status-pip status-pip--warn';
  return 'status-pip status-pip--ok';
}

/** The page for a view, behind the product access check its route names. */
function ViewContent({
  view,
  onNavigate,
  user,
  onAuthExpired,
}: {
  view: ViewKey;
  onNavigate: (next: string, path?: string) => void;
  user: AdminUser | null;
  onAuthExpired: () => void;
}) {
  const route = routeFor(view)!;
  const Page = route.component;
  const page = (principal: AdminUser | null) => (
    <Suspense fallback={<p role="status">{route.loading ?? `Loading ${route.title}…`}</p>}>
      <Page view={view} currentUser={principal} onNavigate={onNavigate} onAuthExpired={onAuthExpired} />
    </Suspense>
  );
  // Emberpath's check applies only where Emberpath is installed, and there a denial is a real
  // error: Incidents, API Docs and Settings also work without it.
  if (route.access?.product === 'emberpath' && productInstalled('emberpath'))
    return (
      <ProductAccess product="emberpath" permission={route.access.permission} fallback={user}>
        {page}
      </ProductAccess>
    );
  if (route.access?.product === 'oathweave')
    return (
      <ProductAccess product="oathweave" fallback={user}>
        {page}
      </ProductAccess>
    );
  return page(user);
}
