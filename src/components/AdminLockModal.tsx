import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Loader2, Lock, LogOut, ShieldCheck, X } from 'lucide-react';
import {
  AdminLockError,
  type AdminLockMode,
  fetchAdminLockStatus,
  setupInitialAdminLock,
  verifyAdminLock,
} from '../services/adminLockService';

interface AdminLockModalProps {
  isOpen: boolean;
  adminEmail: string | null;
  currentUnlockToken?: string | null;
  onUnlocked: (unlockToken: string) => void;
  onCancel: () => void;
  onSignOut: () => Promise<void> | void;
}

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function AdminLockModal({
  isOpen,
  adminEmail,
  currentUnlockToken = null,
  onUnlocked,
  onCancel,
  onSignOut,
}: AdminLockModalProps) {
  const [mode, setMode] = useState<AdminLockMode>('configured');
  const [isLoadingStatus, setIsLoadingStatus] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [remainingAttempts, setRemainingAttempts] = useState<number | null>(null);
  const [maxAttempts, setMaxAttempts] = useState(5);
  const [lockedUntilMs, setLockedUntilMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const refreshedAfterUnlockRef = useRef(false);

  const loadStatus = useCallback(async () => {
    setIsLoadingStatus(true);
    setError('');
    try {
      const status = await fetchAdminLockStatus(currentUnlockToken);
      setMode(status.mode);
      setMaxAttempts(status.maxAttempts || 5);
      setRemainingAttempts(status.failedAttempts > 0 ? status.remainingAttempts : null);
      if (status.lockedUntilMs && status.lockedUntilMs > Date.now()) {
        setLockedUntilMs(status.lockedUntilMs);
        refreshedAfterUnlockRef.current = false;
      } else {
        setLockedUntilMs(null);
      }
      if (status.unlocked && currentUnlockToken) {
        onUnlocked(currentUnlockToken);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to verify admin lock status. Please try again.'
      );
    } finally {
      setIsLoadingStatus(false);
    }
  }, [currentUnlockToken, onUnlocked]);

  useEffect(() => {
    if (!isOpen) {
      setPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setShowConfirmPassword(false);
      setError('');
      setIsSubmitting(false);
      refreshedAfterUnlockRef.current = false;
      return;
    }
    setNowMs(Date.now());
    void loadStatus();
  }, [isOpen, loadStatus]);

  useEffect(() => {
    if (!isOpen || isLoadingStatus) return;
    if (lockedUntilMs && lockedUntilMs > Date.now()) return;
    const timer = window.setTimeout(() => {
      passwordInputRef.current?.focus();
    }, 40);
    return () => window.clearTimeout(timer);
  }, [isOpen, isLoadingStatus, mode, lockedUntilMs]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isSubmitting, onCancel]);

  useEffect(() => {
    if (!isOpen || !lockedUntilMs) return;
    const interval = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= lockedUntilMs && !refreshedAfterUnlockRef.current) {
        refreshedAfterUnlockRef.current = true;
        setLockedUntilMs(null);
        setRemainingAttempts(null);
        setError('');
        void loadStatus();
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isOpen, lockedUntilMs, loadStatus]);

  if (!isOpen) return null;

  const remainingLockSeconds =
    lockedUntilMs && lockedUntilMs > nowMs ? Math.ceil((lockedUntilMs - nowMs) / 1000) : 0;
  const isLockedOut = remainingLockSeconds > 0;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting || isLoadingStatus || isLockedOut) return;
    setError('');

    if (mode === 'setup_required') {
      if (!password.trim()) {
        setError('Enter a password to lock the Admin Dashboard.');
        return;
      }
      if (password.length < 4) {
        setError('Password must be at least 4 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      setIsSubmitting(true);
      try {
        const result = await setupInitialAdminLock(password, confirmPassword);
        setPassword('');
        setConfirmPassword('');
        onUnlocked(result.unlockToken);
      } catch (err) {
        if (err instanceof AdminLockError && err.status === 409) {
          void loadStatus();
          return;
        }
        setError(err instanceof Error ? err.message : 'Unable to save admin lock password.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (!password.trim()) {
      setError('Enter the admin lock password to continue.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await verifyAdminLock(password);
      setPassword('');
      setRemainingAttempts(null);
      setLockedUntilMs(null);
      onUnlocked(result.unlockToken);
    } catch (err) {
      setPassword('');
      if (err instanceof AdminLockError) {
        setError(err.message);
        if (typeof err.maxAttempts === 'number') {
          setMaxAttempts(err.maxAttempts);
        }
        if (typeof err.remainingAttempts === 'number') {
          setRemainingAttempts(err.remainingAttempts);
        }
        if (err.lockedUntilMs && err.lockedUntilMs > Date.now()) {
          setNowMs(Date.now());
          setLockedUntilMs(err.lockedUntilMs);
          refreshedAfterUnlockRef.current = false;
        }
      } else {
        setError(err instanceof Error ? err.message : 'Incorrect password.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[105] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => {
        if (!isSubmitting) onCancel();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-lock-title"
    >
      <div
        className="w-full max-w-sm rounded-3xl glass-panel-strong border border-subtle shadow-2xl p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-brand/15 border border-brand/30 flex items-center justify-center shrink-0 text-brand-ink">
              {mode === 'setup_required' ? (
                <ShieldCheck className="w-5 h-5" />
              ) : (
                <Lock className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <h2
                id="admin-lock-title"
                className="font-display text-lg font-extrabold tracking-tight text-foreground"
              >
                {mode === 'setup_required' ? 'Set Up Admin Lock' : 'Admin Lock'}
              </h2>
              <p className="text-xs text-muted truncate">
                {adminEmail || 'Verified admin session'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            aria-label="Close admin lock dialog"
            className="w-8 h-8 rounded-full bg-surface hover:bg-surface-hover border border-subtle flex items-center justify-center text-muted hover:text-foreground transition-colors disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isLoadingStatus ? (
          <div className="py-8 flex flex-col items-center justify-center gap-2 text-muted">
            <Loader2 className="w-5 h-5 animate-spin text-brand-ink" />
            <p className="text-xs font-medium">Checking admin lock status...</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <p className="text-xs leading-relaxed text-muted">
              {mode === 'setup_required'
                ? 'No admin lock password is configured yet. Create one now to protect the Admin Dashboard. Setting ADMIN_DASHBOARD_PASSWORD on the server overrides it at any time.'
                : 'Enter the admin lock password to unlock the Admin Dashboard for this login session.'}
            </p>

            {isLockedOut && (
              <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-3 text-xs text-rose-700 dark:text-rose-300 space-y-1">
                <p className="font-semibold">Too many failed attempts</p>
                <p className="leading-relaxed">
                  Admin unlock is temporarily locked. Try again in{' '}
                  <span className="font-bold tabular-nums">
                    {formatCountdown(remainingLockSeconds)}
                  </span>
                  .
                </p>
              </div>
            )}

            <div className="space-y-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="admin-lock-password"
                  className="block text-[11px] font-semibold uppercase tracking-wide text-muted"
                >
                  {mode === 'setup_required' ? 'New lock password' : 'Lock password'}
                </label>
                <div className="relative">
                  <input
                    ref={passwordInputRef}
                    id="admin-lock-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={isSubmitting || isLockedOut}
                    autoComplete={mode === 'setup_required' ? 'new-password' : 'current-password'}
                    placeholder={
                      mode === 'setup_required'
                        ? 'Choose admin lock password'
                        : 'Enter admin lock password'
                    }
                    className="w-full h-11 rounded-2xl bg-surface border border-subtle px-4 pr-11 text-sm text-foreground placeholder:text-muted/70 focus:outline-none focus:ring-2 focus:ring-brand/50 disabled:opacity-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    disabled={isLockedOut}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-muted hover:text-foreground transition-colors disabled:opacity-40"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {mode === 'setup_required' && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="admin-lock-confirm"
                    className="block text-[11px] font-semibold uppercase tracking-wide text-muted"
                  >
                    Confirm lock password
                  </label>
                  <div className="relative">
                    <input
                      id="admin-lock-confirm"
                      type={showConfirmPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      disabled={isSubmitting}
                      autoComplete="new-password"
                      placeholder="Re-enter lock password"
                      className="w-full h-11 rounded-2xl bg-surface border border-subtle px-4 pr-11 text-sm text-foreground placeholder:text-muted/70 focus:outline-none focus:ring-2 focus:ring-brand/50 disabled:opacity-50"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-muted hover:text-foreground transition-colors"
                    >
                      {showConfirmPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {!isLockedOut && error && (
              <div className="rounded-2xl border border-rose-500/25 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 space-y-0.5">
                <p className="font-medium">{error}</p>
                {remainingAttempts !== null && remainingAttempts > 0 && remainingAttempts < maxAttempts && (
                  <p className="text-[11px] opacity-90">
                    {remainingAttempts} {remainingAttempts === 1 ? 'attempt' : 'attempts'} remaining
                    before a 5-minute lockout.
                  </p>
                )}
              </div>
            )}

            <div className="space-y-2 pt-1">
              <button
                type="submit"
                disabled={isSubmitting || isLockedOut}
                className="w-full h-11 rounded-full bg-brand hover:brightness-110 text-brand-foreground text-sm font-semibold shadow-sm inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{mode === 'setup_required' ? 'Saving...' : 'Verifying...'}</span>
                  </>
                ) : mode === 'setup_required' ? (
                  <>
                    <ShieldCheck className="w-4 h-4" />
                    <span>Save &amp; Unlock Dashboard</span>
                  </>
                ) : isLockedOut ? (
                  <span>Locked ({formatCountdown(remainingLockSeconds)})</span>
                ) : (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>Unlock Dashboard</span>
                  </>
                )}
              </button>

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={onCancel}
                  disabled={isSubmitting}
                  className="text-xs font-semibold text-muted hover:text-foreground px-2 py-1 rounded-full transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void onSignOut();
                  }}
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-foreground px-2 py-1 rounded-full transition-colors disabled:opacity-50"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
