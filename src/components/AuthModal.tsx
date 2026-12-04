import { FormEvent, useEffect, useState } from 'react';
import { X, Shield, LogOut, Eye, EyeOff, Mail } from 'lucide-react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import { auth, googleProvider } from '../firebase';
import { updateUserDisplayName } from '../services/firestoreService';

interface AuthModalProps {
  isOpen: boolean;
  user: User | null;
  isAdmin: boolean;
  onOpenAdmin: () => void;
  onClose: () => void;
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
      return 'An account with this email already exists. Try signing in.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/operation-not-allowed':
      return 'This sign-in method is disabled. Enable it in Firebase Console under Authentication > Sign-in method.';
    case 'auth/unauthorized-domain':
      return 'This site is not authorized for Firebase sign-in. Add its hostname in Firebase Console under Authentication > Settings > Authorized domains.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in popup. Allow popups for this site and try again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in was cancelled. Try again when you are ready.';
    case 'auth/network-request-failed':
      return 'A network error interrupted sign-in. Check your connection and try again.';
    default:
      return err instanceof Error ? err.message : 'Unable to complete authentication.';
  }
}

export function AuthModal({
  isOpen,
  user,
  isAdmin,
  onOpenAdmin,
  onClose,
}: AuthModalProps) {
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setError('');
      setNotice('');
      setPassword('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleGoogleSignIn = async () => {
    setError('');
    setNotice('');
    setIsLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
      onClose();
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setError(mapFirebaseAuthError(err));
      }
    } finally {
      setIsLoading(false);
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
      if (authMode === 'signin') {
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

  return (
    <div
      className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div
        className="w-full max-w-sm sm:max-w-md max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-[#131a26] border border-[#242e42] p-5 sm:p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="auth-modal-title"
              className="font-display text-xl font-bold text-white"
            >
              {user ? 'Account' : authMode === 'signin' ? 'Sign in to CALMALENG.NET' : 'Create Account'}
            </h2>
            {!user && (
              <p className="text-xs text-[#8e98ad] mt-1">
                Sign in with Google or email and password to access your watchlist and pass.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account modal"
            className="w-10 h-10 rounded-full bg-[#1b2333] hover:bg-[#242f45] text-[#94a3b8] hover:text-white flex items-center justify-center transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {user ? (
          <div className="space-y-3.5">
            {error && <p className="text-xs text-[#fb7185]">{error}</p>}
            {notice && <p className="text-xs text-[#6ee7b7]">{notice}</p>}

            {!user.emailVerified && user.email && (
              <div className="p-3.5 rounded-xl bg-[#1a2232] border border-[#2f3a52] space-y-2">
                <p className="text-xs text-[#b7c0d1]">
                  Verify <span className="text-white font-medium">{user.email}</span> via the link in your inbox.
                </p>
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={handleResendVerification}
                  className="text-xs font-semibold text-[#fb954d] hover:text-[#fca86b] inline-flex items-center gap-1.5"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Resend verification email</span>
                </button>
              </div>
            )}

            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAdmin();
                }}
                className="w-full h-11 rounded-full bg-gradient-to-b from-[#fb954d] to-[#fa8a40] hover:from-[#fca161] hover:to-[#fb954d] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
              >
                <Shield className="w-4 h-4" />
                <span>Open Admin Dashboard</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleSignOut}
              className="w-full h-11 rounded-full bg-[#1b2333] hover:bg-[#253045] border border-[#2f3541] text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              <span>Log out</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Google Sign-In */}
            <button
              type="button"
              disabled={isLoading}
              onClick={handleGoogleSignIn}
              className="w-full h-11 rounded-full bg-white hover:bg-slate-100 disabled:opacity-70 text-[#101721] text-sm font-semibold inline-flex items-center justify-center gap-2.5 transition-colors active:scale-[0.98]"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              <span>Continue with Google</span>
            </button>

            <div className="flex items-center gap-3">
              <div className="h-px flex-1 bg-[#222c3f]" />
              <span className="text-[11px] font-medium text-[#6d778a]">or with email</span>
              <div className="h-px flex-1 bg-[#222c3f]" />
            </div>

            {/* Sign In / Create Account Mode Switcher */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#0e151f] border border-[#20293b]">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('signin');
                  setError('');
                  setNotice('');
                }}
                className={`h-9 rounded-lg text-xs font-semibold transition-colors ${
                  authMode === 'signin'
                    ? 'bg-[#1c2538] text-white'
                    : 'text-[#7c869a] hover:text-white'
                }`}
              >
                Sign In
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
                    ? 'bg-[#1c2538] text-white'
                    : 'text-[#7c869a] hover:text-white'
                }`}
              >
                Create Account
              </button>
            </div>

            <form onSubmit={handleEmailAuth} className="space-y-3">
              {authMode === 'signup' && (
                <div>
                  <label htmlFor="auth-name" className="block text-xs text-[#9aa5ba] mb-1">
                    Full Name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    autoComplete="name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Your name"
                    className="w-full h-11 px-3.5 rounded-xl bg-[#0e151f] border border-[#242d3e] text-sm text-white placeholder-[#5f6b82] focus:outline-none focus:border-[#fb954d]"
                  />
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-xs text-[#9aa5ba] mb-1">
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
                  className="w-full h-11 px-3.5 rounded-xl bg-[#0e151f] border border-[#242d3e] text-sm text-white placeholder-[#5f6b82] focus:outline-none focus:border-[#fb954d]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="auth-password" className="block text-xs text-[#9aa5ba]">
                    Password
                  </label>
                  {authMode === 'signin' && (
                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={handlePasswordReset}
                      className="text-[11px] font-medium text-[#fb954d] hover:text-[#fca86b]"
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
                    autoComplete={authMode === 'signin' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={authMode === 'signup' ? 'Minimum 6 characters' : 'Enter your password'}
                    className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-[#0e151f] border border-[#242d3e] text-sm text-white placeholder-[#5f6b82] focus:outline-none focus:border-[#fb954d]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg text-[#7c869a] hover:text-white flex items-center justify-center"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {error && <p className="text-xs text-[#fb7185]">{error}</p>}
              {notice && <p className="text-xs text-[#6ee7b7]">{notice}</p>}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full h-11 rounded-full bg-gradient-to-b from-[#fb954d] to-[#fa8a40] hover:from-[#fca161] hover:to-[#fb954d] disabled:opacity-70 text-white text-sm font-semibold transition-all active:scale-[0.98]"
              >
                {isLoading
                  ? authMode === 'signin'
                    ? 'Signing in...'
                    : 'Creating account...'
                  : authMode === 'signin'
                  ? 'Sign in with Email'
                  : 'Create Email Account'}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
