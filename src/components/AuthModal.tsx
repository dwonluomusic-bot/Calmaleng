import { FormEvent, useEffect, useState } from 'react';
import {
  X,
  Shield,
  LogOut,
  Eye,
  EyeOff,
  Mail,
  User as UserIcon,
  Pencil,
  Check,
  Crown,
  Bookmark,
  Download,
  Film,
  ChevronRight,
} from 'lucide-react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import { auth } from '../firebase';
import { isBootstrappedAdminEmail, updateUserDisplayName } from '../services/firestoreService';
import { GoogleSignInButton } from './GoogleSignInButton';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthModalProps {
  isOpen: boolean;
  user: User | null;
  userDisplayName?: string;
  isAdmin: boolean;
  activePlanLabel?: string | null;
  hasFullCatalogPass?: boolean;
  hasActiveTimedPass?: boolean;
  isWatchOnlyTimedPass?: boolean;
  passExpiresAtMs?: number;
  hasMusicUploadPass?: boolean;
  musicUploadExpiresAtMs?: number;
  unlockedMoviesCount?: number;
  watchlistCount?: number;
  downloadsCount?: number;
  nowMs?: number;
  isGatewaySetupUnlocked?: boolean;
  onOpenGatewaySetup?: () => void;
  onOpenSubscribe?: () => void;
  onOpenWatchlist?: () => void;
  onOpenDownloads?: () => void;
  onProfileNameUpdated?: (nextName: string) => void;
  onVerificationRefreshed?: (user: User) => Promise<void>;
  onOpenAdmin: () => void;
  onClose: () => void;
}

function formatPassRemaining(msRemaining: number): string {
  const totalSeconds = Math.max(0, Math.floor(msRemaining / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  if (days > 0) {
    return `${days}d ${hours}h left`;
  }
  if (hours > 0) {
    return `${hours}h ${mins.toString().padStart(2, '0')}m left`;
  }
  if (mins > 0) {
    return `${mins}m left`;
  }
  return `${totalSeconds}s left`;
}

function mapFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  switch (code) {
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try logging in.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/account-exists-with-different-credential':
      return 'This email already uses another login method. Log in with that method first.';
    case 'auth/popup-closed-by-user':
      return 'The Google login window was closed before completing login.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google login window. Allow popups and try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for Firebase login. Add it under Authentication > Settings in Firebase Console.';
    case 'auth/operation-not-allowed':
      return 'Enable the requested login provider in Firebase Console Authentication settings.';
    default:
      return err instanceof Error ? err.message : 'Unable to complete authentication.';
  }
}

export function AuthModal({
  isOpen,
  user,
  userDisplayName = '',
  isAdmin,
  activePlanLabel = null,
  hasFullCatalogPass = false,
  hasActiveTimedPass = false,
  isWatchOnlyTimedPass = false,
  passExpiresAtMs = 0,
  hasMusicUploadPass = false,
  musicUploadExpiresAtMs = 0,
  unlockedMoviesCount = 0,
  watchlistCount = 0,
  downloadsCount = 0,
  nowMs = Date.now(),
  isGatewaySetupUnlocked,
  onOpenGatewaySetup,
  onOpenSubscribe,
  onOpenWatchlist,
  onOpenDownloads,
  onProfileNameUpdated,
  onVerificationRefreshed,
  onOpenAdmin,
  onClose,
}: AuthModalProps) {
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);
  const [editedName, setEditedName] = useState('');
  const [isSavingName, setIsSavingName] = useState(false);
  const [avatarLoadError, setAvatarLoadError] = useState(false);

  const resolvedProfileName =
    userDisplayName.trim() ||
    user?.displayName?.trim() ||
    (user?.email ? user.email.split('@')[0] : '') ||
    'Member';

  useEffect(() => {
    if (!isOpen) {
      setError('');
      setNotice('');
      setPassword('');
      setIsEditingName(false);
    } else if (user) {
      setEditedName(userDisplayName.trim() || user.displayName?.trim() || '');
      setAvatarLoadError(false);
    }
  }, [isOpen, user, userDisplayName]);

  if (!isOpen) return null;

  const handleSaveProfileName = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const cleanName = editedName.trim().slice(0, 100);
    if (!cleanName) {
      setError('Display name cannot be empty.');
      return;
    }
    setError('');
    setNotice('');
    setIsSavingName(true);
    try {
      await updateProfile(user, { displayName: cleanName });
      await updateUserDisplayName(user.uid, cleanName);
      onProfileNameUpdated?.(cleanName);
      setIsEditingName(false);
      setNotice('Profile name updated.');
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setIsSavingName(false);
    }
  };

  const handleEmailAuth = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setError('Email and password are required.');
      return;
    }
    if (authMode === 'signup' && password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    setIsLoading(true);
    try {
      if (authMode === 'login') {
        await signInWithEmailAndPassword(auth, cleanEmail, password);
        onClose();
      } else {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        const cleanName = displayName.trim();
        if (cleanName) {
          await updateProfile(cred.user, { displayName: cleanName.slice(0, 100) });
          void updateUserDisplayName(cred.user.uid, cleanName).catch(() => undefined);
        }
        void sendEmailVerification(cred.user).catch(() => undefined);
        onClose();
      }
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleAuth = async () => {
    setError('');
    setNotice('');
    setIsLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
      onClose();
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handlePasswordReset = async () => {
    setError('');
    setNotice('');
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError('Enter your email address above to receive a password reset link.');
      return;
    }
    setIsLoading(true);
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      setNotice(`Password reset email sent to ${cleanEmail}.`);
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!user) return;
    setError('');
    setNotice('');
    setIsLoading(true);
    try {
      await sendEmailVerification(user);
      setNotice(`Verification link sent to ${user.email}.`);
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleRefreshVerification = async () => {
    if (!user) return;
    setError('');
    setNotice('');
    setIsLoading(true);
    try {
      await user.reload();
      await user.getIdToken(true);
      const reloaded = auth.currentUser;
      if (reloaded?.emailVerified) {
        if (onVerificationRefreshed) {
          await onVerificationRefreshed(reloaded);
        }
        setNotice('Email verified! Admin and account permissions are now updated.');
      } else {
        setNotice('Email is not verified yet. Open the verification link in your inbox, or log in with Google.');
      }
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignOut = async () => {
    setError('');
    setNotice('');
    try {
      await signOut(auth);
      onClose();
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    }
  };

  const planHeadline = isAdmin
    ? 'Admin · Free Access'
    : hasFullCatalogPass
    ? activePlanLabel || 'Full Catalog Pass'
    : hasActiveTimedPass
    ? activePlanLabel || 'Active Timed Pass'
    : unlockedMoviesCount > 0
    ? `${unlockedMoviesCount} Unlocked ${unlockedMoviesCount === 1 ? 'Movie' : 'Movies'}`
    : 'Free Member';

  const planSubtext = isAdmin
    ? 'Full catalog, agent tools & admin controls enabled'
    : hasFullCatalogPass
    ? 'Unlimited watching & downloads across the catalog'
    : hasActiveTimedPass
    ? `Watch & download access · ${formatPassRemaining(passExpiresAtMs - nowMs)}`
    : unlockedMoviesCount > 0
    ? 'Active single-movie unlocks ready to stream & download'
    : 'Choose a plan to unlock unlimited movies & downloads';

  return (
    <div
      className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-md p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div
        className="w-full max-w-sm sm:max-w-md max-h-[90dvh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-[#f4f5f8] text-slate-900 border border-white/80 p-5 sm:p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="auth-modal-title"
              className="font-display text-xl font-bold text-slate-900"
            >
              {user
                ? 'Profile'
                : authMode === 'login'
                ? 'Profile'
                : 'Create Profile'}
            </h2>
            {!user && (
              <p className="text-xs text-slate-500 mt-1">
                Log in with Google or email to view your profile, watchlist, and active pass.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile modal"
            className="w-10 h-10 rounded-full bg-white hover:bg-slate-50 border border-slate-200/80 text-slate-600 hover:text-slate-900 shadow-sm flex items-center justify-center transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {user ? (
          <div className="space-y-3.5">
            {error && <p className="text-xs text-rose-600 font-medium">{error}</p>}
            {notice && <p className="text-xs text-[#ea580c] font-medium">{notice}</p>}

            {/* Identity Card */}
            <div className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-sm space-y-3">
              <div className="flex items-center gap-3.5">
                {user.photoURL && !avatarLoadError ? (
                  <img
                    src={user.photoURL}
                    alt={resolvedProfileName}
                    onError={() => setAvatarLoadError(true)}
                    className="w-12 h-12 rounded-full object-cover border border-slate-200 shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-orange-50 border border-[#ea580c]/30 text-[#ea580c] flex items-center justify-center font-display text-lg font-bold uppercase shrink-0">
                    {resolvedProfileName.charAt(0) || <UserIcon className="w-5 h-5" />}
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-900 truncate">
                    {resolvedProfileName}
                  </p>
                  {user.email && (
                    <p className="text-xs text-slate-500 truncate">{user.email}</p>
                  )}
                  <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                    {isAdmin
                      ? 'Administrator'
                      : user.emailVerified
                      ? 'Verified profile'
                      : 'Email verification pending'}
                  </p>
                </div>

                {!isEditingName && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditedName(userDisplayName.trim() || user.displayName?.trim() || '');
                      setIsEditingName(true);
                      setError('');
                      setNotice('');
                    }}
                    aria-label="Edit display name"
                    className="h-8 px-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 shrink-0 transition-colors"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>Edit</span>
                  </button>
                )}
              </div>

              {isEditingName && (
                <form onSubmit={handleSaveProfileName} className="flex items-center gap-2 pt-2 border-t border-slate-100">
                  <input
                    type="text"
                    maxLength={100}
                    value={editedName}
                    onChange={(e) => setEditedName(e.target.value)}
                    placeholder="Enter your name"
                    aria-label="Display name"
                    className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#ea580c]"
                  />
                  <button
                    type="submit"
                    disabled={isSavingName}
                    className="h-9 px-3 rounded-lg bg-[#ea580c] hover:bg-[#c2410c] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{isSavingName ? 'Saving' : 'Save'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditingName(false)}
                    className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:text-slate-900 shrink-0"
                  >
                    Cancel
                  </button>
                </form>
              )}
            </div>

            {/* Pass & Plan Card */}
            <div className="p-3.5 rounded-2xl bg-white border border-slate-200/80 shadow-sm space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-orange-50 border border-[#ea580c]/20 text-[#ea580c] flex items-center justify-center shrink-0 mt-0.5">
                    <Crown className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Current Plan
                    </p>
                    <p className="text-sm font-bold text-slate-900 truncate">{planHeadline}</p>
                    <p className="text-xs text-slate-500 mt-0.5 leading-snug">{planSubtext}</p>
                    {hasMusicUploadPass && !isAdmin && musicUploadExpiresAtMs > nowMs && (
                      <p className="text-[11px] font-medium text-[#ea580c] mt-1">
                        Music Upload Pass · {formatPassRemaining(musicUploadExpiresAtMs - nowMs)}
                      </p>
                    )}
                  </div>
                </div>
                {onOpenSubscribe && !isAdmin && (
                  <button
                    type="button"
                    onClick={onOpenSubscribe}
                    className="h-8 px-3 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                  >
                    {hasFullCatalogPass || hasActiveTimedPass ? 'Plans' : 'Upgrade'}
                  </button>
                )}
              </div>
            </div>

            {/* Activity Summary Row */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => onOpenWatchlist?.()}
                disabled={!onOpenWatchlist}
                className="p-3 rounded-2xl bg-white border border-slate-200/80 shadow-sm text-left hover:border-[#ea580c]/40 transition-colors disabled:hover:border-slate-200/80"
              >
                <div className="flex items-center justify-between text-slate-400">
                  <Bookmark className="w-3.5 h-3.5 text-[#ea580c]" />
                  {onOpenWatchlist && <ChevronRight className="w-3.5 h-3.5" />}
                </div>
                <p className="mt-1.5 text-base font-bold tabular-nums text-slate-900">
                  {watchlistCount}
                </p>
                <p className="text-[11px] font-medium text-slate-500">Saved</p>
              </button>

              <div className="p-3 rounded-2xl bg-white border border-slate-200/80 shadow-sm">
                <Film className="w-3.5 h-3.5 text-[#ea580c]" />
                <p className="mt-1.5 text-base font-bold tabular-nums text-slate-900">
                  {unlockedMoviesCount}
                </p>
                <p className="text-[11px] font-medium text-slate-500">Unlocked</p>
              </div>

              <button
                type="button"
                onClick={() => onOpenDownloads?.()}
                disabled={!onOpenDownloads}
                className="p-3 rounded-2xl bg-white border border-slate-200/80 shadow-sm text-left hover:border-[#ea580c]/40 transition-colors disabled:hover:border-slate-200/80"
              >
                <div className="flex items-center justify-between text-slate-400">
                  <Download className="w-3.5 h-3.5 text-[#ea580c]" />
                  {onOpenDownloads && <ChevronRight className="w-3.5 h-3.5" />}
                </div>
                <p className="mt-1.5 text-base font-bold tabular-nums text-slate-900">
                  {downloadsCount}
                </p>
                <p className="text-[11px] font-medium text-slate-500">Downloads</p>
              </button>
            </div>

            {!user.emailVerified && user.email && (
              <div className="p-3.5 rounded-2xl bg-white border border-slate-200/80 shadow-sm space-y-2">
                <p className="text-xs text-slate-600">
                  Verify <span className="text-slate-900 font-semibold">{user.email}</span> via the link in your inbox
                  {isBootstrappedAdminEmail(user.email)
                    ? ' (or log in with Google) to unlock Admin Console access.'
                    : '.'}
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={handleResendVerification}
                    className="text-xs font-semibold text-[#ea580c] hover:text-[#c2410c] inline-flex items-center gap-1.5"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>Resend verification email</span>
                  </button>
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={handleRefreshVerification}
                    className="text-xs font-semibold text-slate-700 hover:text-slate-900 underline underline-offset-2"
                  >
                    I&apos;ve verified — Refresh
                  </button>
                </div>
              </div>
            )}

            {isAdmin && (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAdmin();
                  }}
                  className="w-full h-11 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-sm font-semibold shadow-sm inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
                >
                  <Shield className="w-4 h-4" />
                  <span>Open Admin Dashboard</span>
                </button>
                {onOpenGatewaySetup && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenGatewaySetup();
                    }}
                    className="w-full h-10 rounded-full bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 text-xs font-semibold shadow-sm inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <span>Connect Pesapal / Payment Gateway</span>
                  </button>
                )}
              </div>
            )}

            {!user.emailVerified && isGatewaySetupUnlocked && onOpenGatewaySetup && (
              <div className="p-3.5 rounded-2xl bg-white border border-slate-200/80 shadow-sm flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900">First-time payment setup</p>
                  <p className="text-[11px] text-slate-500">
                    Unlocked until the first gateway key is saved.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenGatewaySetup}
                  className="h-9 px-3 rounded-xl border border-[#ea580c]/30 bg-orange-50 hover:bg-orange-100 text-xs font-semibold text-[#ea580c] whitespace-nowrap shrink-0 transition-colors"
                >
                  Set up gateway
                </button>
              </div>
            )}

            <PWAInstallButton variant="card" />

            <button
              type="button"
              onClick={handleSignOut}
              className="w-full h-11 rounded-full bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 text-sm font-semibold shadow-sm inline-flex items-center justify-center gap-2 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              <span>Log out</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Login / Create Account Mode Switcher */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-200/70 border border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setError('');
                  setNotice('');
                }}
                className={`h-9 rounded-lg text-xs font-semibold transition-colors ${
                  authMode === 'login'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('signup');
                  setError('');
                  setNotice('');
                }}
                className={`h-9 rounded-lg text-xs font-semibold transition-colors ${
                  authMode === 'signup'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Create Account
              </button>
            </div>

            <GoogleSignInButton
              fullWidth
              disabled={isLoading}
              onClick={() => void handleGoogleAuth()}
              label={isLoading ? 'Connecting to Google...' : 'Sign in with Google'}
            />

            <div className="flex items-center gap-3" aria-hidden="true">
              <span className="h-px flex-1 bg-slate-200" />
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                or use email
              </span>
              <span className="h-px flex-1 bg-slate-200" />
            </div>

            <form onSubmit={handleEmailAuth} className="space-y-3">
              {authMode === 'signup' && (
                <div>
                  <label htmlFor="auth-name" className="block text-xs font-medium text-slate-700 mb-1">
                    Full Name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    autoComplete="name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Your name"
                    className="w-full h-11 px-3.5 rounded-xl bg-white border border-slate-200 text-sm text-slate-900 placeholder-slate-400 shadow-sm focus:outline-none focus:border-[#ea580c] focus:ring-2 focus:ring-[#ea580c]/20"
                  />
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Email Address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full h-11 px-3.5 rounded-xl bg-white border border-slate-200 text-sm text-slate-900 placeholder-slate-400 shadow-sm focus:outline-none focus:border-[#ea580c] focus:ring-2 focus:ring-[#ea580c]/20"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="auth-password" className="block text-xs font-medium text-slate-700">
                    Password
                  </label>
                  {authMode === 'login' && (
                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={handlePasswordReset}
                      className="text-[11px] font-semibold text-[#ea580c] hover:text-[#c2410c]"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={authMode === 'signup' ? 'Minimum 6 characters' : 'Enter your password'}
                    className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-white border border-slate-200 text-sm text-slate-900 placeholder-slate-400 shadow-sm focus:outline-none focus:border-[#ea580c] focus:ring-2 focus:ring-[#ea580c]/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg text-slate-400 hover:text-slate-700 flex items-center justify-center"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {error && <p className="text-xs text-rose-600 font-medium">{error}</p>}
              {notice && <p className="text-xs text-[#ea580c] font-medium">{notice}</p>}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full h-11 rounded-full bg-[#ea580c] hover:bg-[#c2410c] disabled:opacity-70 text-white text-sm font-bold shadow-lg shadow-[#ea580c]/20 transition-all active:scale-[0.98]"
              >
                {isLoading
                  ? authMode === 'login'
                    ? 'Logging in...'
                    : 'Creating account...'
                  : authMode === 'login'
                  ? 'Log in with Email'
                  : 'Create Email Account'}
              </button>
            </form>

            {isGatewaySetupUnlocked && onOpenGatewaySetup && (
              <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900">First-time payment setup</p>
                  <p className="text-[11px] text-slate-500">
                    Add your first gateway API key without logging in.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenGatewaySetup}
                  className="h-10 px-3.5 rounded-xl border border-[#ea580c]/30 bg-orange-50 hover:bg-orange-100 text-xs font-semibold text-[#ea580c] whitespace-nowrap shrink-0 transition-colors"
                >
                  Set up payment gateway
                </button>
              </div>
            )}

            <PWAInstallButton variant="card" />
          </div>
        )}
      </div>
    </div>
  );
}
