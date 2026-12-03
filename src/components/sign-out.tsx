// Sign-out for both shells. The sign-in form appears only after the identity service confirmed the
// session is over. A sign-out that failed or got no answer leaves the person signed in, and says so
// with a way to try again: a form shown anyway would look like a sign-out while a reload opened
// the console again.
import { useCallback, useRef, useState } from 'react';
import { adminApi } from '../lib/api';
import { describeApiError } from '../lib/api-error';
import { Button } from './ui';
import { Icon } from './icons';

export const SIGN_OUT_FAILED_TITLE = 'Sign-out failed. You are still signed in on this browser.';

export function useSignOut(onSignedOut: () => void) {
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  /** Answers whether the session ended. */
  const signOut = useCallback(async (): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setFailure(null);
    try {
      await adminApi.logout();
    } catch (error) {
      setFailure(describeApiError(error, 'The identity service did not confirm the sign-out.'));
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
    onSignedOut();
    return true;
  }, [onSignedOut]);
  return { signOut, failure, busy };
}

/** Stays until a sign-out succeeds. It has no close control: the session it warns about is still open. */
export function SignOutFailed({ detail, busy, onRetry }: { detail: string; busy: boolean; onRetry: () => void }) {
  return (
    <div className="sync-warning" role="alert" data-testid="sign-out-failed">
      <Icon.Alert aria-hidden="true" />
      <div>
        <strong>{SIGN_OUT_FAILED_TITLE}</strong>
        <span>{detail} Try again, and close this browser window only after sign-out succeeds.</span>
      </div>
      <Button variant="ghost" size="sm" onClick={onRetry} disabled={busy}>
        {busy ? <span className="spinner" /> : null}
        Try signing out again
      </Button>
    </div>
  );
}
