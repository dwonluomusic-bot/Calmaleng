import { signOut as firebaseSignOut } from 'firebase/auth';
import { auth } from '../firebase';

const DEFAULT_NEON_AUTH_URL =
  'https://ep-delicate-feather-bnrz1a8a.neonauth.c-10.us-east-2.aws.neon.tech/neondb/auth';

export const NEON_AUTH_URL = (
  (import.meta.env.VITE_NEON_AUTH_URL as string | undefined) || DEFAULT_NEON_AUTH_URL
)
  .trim()
  .replace(/\/+$/, '');

export interface NeonSessionUser {
  id: string;
  email: string;
  name?: string | null;
  image?: string | null;
  emailVerified?: boolean;
}

export interface NeonAuthBridgeResult {
  bridged: boolean;
  message?: string;
}

type NeonAuthListener = (user: NeonSessionUser | null) => void;

// Hold short-lived session and JWT tokens strictly in runtime memory (never localStorage/sessionStorage).
let memorySessionToken: string | null = null;
let memoryJwtToken: string | null = null;
let memoryJwtExpMs = 0;
let memoryUser: NeonSessionUser | null = null;
let lastBridgeResult: NeonAuthBridgeResult = { bridged: false };
const listeners = new Set<NeonAuthListener>();

function emitUser(nextUser: NeonSessionUser | null) {
  memoryUser = nextUser;
  for (const listener of listeners) {
    try {
      listener(nextUser);
    } catch {
      // Ignore individual subscriber errors
    }
  }
}

export function subscribeToNeonAuth(listener: NeonAuthListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getCurrentNeonUser(): NeonSessionUser | null {
  return memoryUser;
}

export function getLastNeonBridgeResult(): NeonAuthBridgeResult {
  return lastBridgeResult;
}

function decodeJwtExpMs(token: string): number {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return 0;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded)) as { exp?: number };
    return typeof payload.exp === 'number' ? payload.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

function captureSessionToken(res: Response) {
  const tokenHeader = res.headers.get('set-auth-token');
  if (tokenHeader && tokenHeader.trim()) {
    memorySessionToken = tokenHeader.trim();
  }
}

async function neonRequest(
  path: string,
  init: Omit<RequestInit, 'headers'> & { headers?: Record<string, string> } = {}
): Promise<Response> {
  const headers: Record<string, string> = {
    ...(init.headers || {}),
  };
  if (init.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (memorySessionToken && !headers.Authorization) {
    headers.Authorization = `Bearer ${memorySessionToken}`;
  }
  const res = await fetch(`${NEON_AUTH_URL}${path}`, {
    ...init,
    credentials: 'include',
    headers,
  });
  captureSessionToken(res);
  return res;
}

function sanitizeAuthBrandText(raw: string): string {
  return raw
    .replace(/https?:\/\/[^\s]*neon[^\s]*/gi, 'Wanluomovies')
    .replace(/\b[a-z0-9-]+\.neonauth\.[a-z0-9.-]+/gi, 'Wanluomovies')
    .replace(/\bneon\s*auth\b/gi, 'Wanluomovies')
    .replace(/\bneondb\b/gi, 'Wanluomovies')
    .replace(/\bneon\.tech\b/gi, 'Wanluomovies')
    .replace(/\bneonauth\b/gi, 'Wanluomovies')
    .replace(/\bneon\b/gi, 'Wanluomovies')
    .replace(/\bbetter\s*auth\b/gi, 'Wanluomovies');
}

async function readNeonError(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { message?: string; error?: string };
    if (typeof data.message === 'string' && data.message.trim()) {
      return sanitizeAuthBrandText(data.message.trim());
    }
    if (typeof data.error === 'string' && data.error.trim()) {
      return sanitizeAuthBrandText(data.error.trim());
    }
  } catch {
    // Ignore JSON parse errors
  }
  return sanitizeAuthBrandText(fallback);
}

function normalizeNeonUser(raw: unknown): NeonSessionUser | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  const email = typeof obj.email === 'string' ? obj.email.trim() : '';
  if (!id || !email) return null;
  return {
    id,
    email,
    name: typeof obj.name === 'string' ? obj.name : null,
    image: typeof obj.image === 'string' ? obj.image : null,
    emailVerified: Boolean(obj.emailVerified ?? obj.email_verified),
  };
}

export async function neonGetJwtToken(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh && memoryJwtToken && memoryJwtExpMs - 60_000 > Date.now()) {
    return memoryJwtToken;
  }
  try {
    const res = await neonRequest('/token', { method: 'GET', cache: 'no-store' });
    if (!res.ok) {
      if (res.status === 401) {
        memoryJwtToken = null;
        memoryJwtExpMs = 0;
      }
      return null;
    }
    const data = (await res.json().catch(() => ({}))) as { token?: string };
    if (typeof data.token === 'string' && data.token.trim()) {
      memoryJwtToken = data.token.trim();
      memoryJwtExpMs = decodeJwtExpMs(memoryJwtToken) || Date.now() + 10 * 60_000;
      return memoryJwtToken;
    }
    return null;
  } catch {
    return null;
  }
}

export async function neonBridgeToFirebase(): Promise<NeonAuthBridgeResult> {
  const jwt = await neonGetJwtToken(false);
  if (!jwt) {
    lastBridgeResult = { bridged: false, message: 'No active sign-in session available.' };
    return lastBridgeResult;
  }
  try {
    const res = await fetch('/api/firestore/me', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${jwt}`,
      },
      cache: 'no-store',
    });
    const data = (await res.json().catch(() => ({}))) as {
      profile?: unknown;
      message?: string;
      error?: string;
    };
    if (!res.ok) {
      const rawMsg =
        data.message ||
        (data.error
          ? `Signed in, but account sync failed (${res.status}): ${data.error}`
          : 'Signed in, but cloud account sync is temporarily unavailable. Please try again later.');
      lastBridgeResult = {
        bridged: false,
        message: sanitizeAuthBrandText(rawMsg),
      };
      return lastBridgeResult;
    }
    lastBridgeResult = { bridged: true };
    return lastBridgeResult;
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Unable to reach Wanluomovies account sync.';
    lastBridgeResult = {
      bridged: false,
      message: sanitizeAuthBrandText(rawMsg),
    };
    return lastBridgeResult;
  }
}

let pendingVerifierPromise: Promise<NeonSessionUser | null> | null = null;

function readAndStripOAuthVerifier(): string | null {
  if (typeof window === 'undefined') return null;
  const url = new URL(window.location.href);
  const verifier = url.searchParams.get('neon_auth_session_verifier')?.trim() || '';
  if (!verifier) return null;
  url.searchParams.delete('neon_auth_session_verifier');
  const cleanSearch = url.searchParams.toString();
  const nextUrl = `${url.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${url.hash}`;
  window.history.replaceState({}, document.title, nextUrl);
  return verifier;
}

export function isNeonOAuthPopupWindow(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const hasOpener = Boolean(window.opener && window.opener !== window);
    return hasOpener && (params.has('neon_auth_session_verifier') || window.name === 'neon-google-auth');
  } catch {
    return false;
  }
}

async function exchangeOAuthVerifier(verifier: string): Promise<{
  user: NeonSessionUser | null;
  sessionToken: string | null;
  error: string | null;
}> {
  const res = await neonRequest(
    `/get-session?neon_auth_session_verifier=${encodeURIComponent(verifier)}`,
    {
      method: 'GET',
      cache: 'no-store',
    }
  );
  if (!res.ok) {
    const errorMessage = await readNeonError(
      res,
      'Could not finalize Google sign-in. Please try again.'
    );
    return { user: null, sessionToken: null, error: errorMessage };
  }
  const text = await res.text();
  if (!text || text === 'null') {
    return {
      user: null,
      sessionToken: null,
      error: 'Could not finalize Google sign-in. Please try again.',
    };
  }
  let data: { user?: unknown; session?: { token?: string } } | null = null;
  try {
    data = JSON.parse(text) as { user?: unknown; session?: { token?: string } } | null;
  } catch {
    return {
      user: null,
      sessionToken: null,
      error: 'Google sign-in returned an invalid session response. Please try again.',
    };
  }
  const token =
    typeof data?.session?.token === 'string' && data.session.token.trim()
      ? data.session.token.trim()
      : memorySessionToken;
  if (token) {
    memorySessionToken = token;
  }
  const user = normalizeNeonUser(data?.user);
  return {
    user,
    sessionToken: token || null,
    error: user ? null : 'Could not finalize Google sign-in. Please try again.',
  };
}

function notifyOpenerAndClose(payload: {
  ok: boolean;
  sessionToken: string | null;
  verifier?: string | null;
  error: string | null;
}) {
  if (typeof window === 'undefined' || !window.opener || window.opener === window) return;
  try {
    window.opener.postMessage(
      { type: 'neon-auth-complete', ...payload },
      window.location.origin
    );
  } catch {
    // Ignore cross-origin opener postMessage restrictions
  }
  window.setTimeout(() => {
    try {
      window.close();
    } catch {
      // Ignore close restrictions
    }
  }, 120);
}

export async function neonRefreshSession(): Promise<NeonSessionUser | null> {
  if (pendingVerifierPromise) {
    return pendingVerifierPromise;
  }

  const isPopup =
    typeof window !== 'undefined' &&
    Boolean(window.opener && window.opener !== window) &&
    window.name === 'neon-google-auth';

  const verifier = readAndStripOAuthVerifier();
  if (verifier) {
    pendingVerifierPromise = (async () => {
      const hasOpener = Boolean(
        typeof window !== 'undefined' && window.opener && window.opener !== window
      );
      try {
        const { user, sessionToken, error } = await exchangeOAuthVerifier(verifier);
        if (hasOpener) {
          notifyOpenerAndClose({
            ok: Boolean(user),
            sessionToken: sessionToken || null,
            verifier: user ? null : verifier,
            error: user ? null : error,
          });
        }
        memoryJwtToken = null;
        memoryJwtExpMs = 0;
        emitUser(user);
        if (user && !hasOpener) {
          void neonBridgeToFirebase();
        }
        return user;
      } catch (err) {
        const detail =
          err instanceof Error && err.message.trim()
            ? err.message.trim()
            : 'Google sign-in callback failed. Please try again.';
        if (hasOpener) {
          notifyOpenerAndClose({
            ok: false,
            sessionToken: null,
            verifier,
            error: detail,
          });
        }
        return null;
      } finally {
        pendingVerifierPromise = null;
      }
    })();
    return pendingVerifierPromise;
  }

  try {
    const res = await neonRequest('/get-session', { method: 'GET', cache: 'no-store' });
    if (!res.ok) {
      emitUser(null);
      return null;
    }
    const text = await res.text();
    if (!text || text === 'null') {
      emitUser(null);
      return null;
    }
    const data = JSON.parse(text) as { user?: unknown; session?: { token?: string } } | null;
    if (typeof data?.session?.token === 'string' && data.session.token.trim()) {
      memorySessionToken = data.session.token.trim();
    }
    const user = normalizeNeonUser(data?.user);
    if (isPopup && user) {
      notifyOpenerAndClose({
        ok: true,
        sessionToken: memorySessionToken,
        error: null,
      });
    }
    emitUser(user);
    if (user && !isPopup) {
      void neonBridgeToFirebase();
    }
    return user;
  } catch {
    return memoryUser;
  }
}

export async function neonSignInWithEmail(
  email: string,
  password: string
): Promise<{ user: NeonSessionUser; bridge: NeonAuthBridgeResult }> {
  const res = await neonRequest('/sign-in/email', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    throw new Error(await readNeonError(res, 'Incorrect email or password.'));
  }
  const data = (await res.json()) as { token?: string; user?: unknown };
  if (typeof data.token === 'string' && data.token.trim()) {
    memorySessionToken = data.token.trim();
  }
  const user = normalizeNeonUser(data.user) || (await neonRefreshSession());
  if (!user) {
    throw new Error('Sign-in succeeded, but no user profile was returned.');
  }
  memoryJwtToken = null;
  memoryJwtExpMs = 0;
  emitUser(user);
  const bridge = await neonBridgeToFirebase();
  return { user, bridge };
}

export async function neonSignUpWithEmail(
  name: string,
  email: string,
  password: string
): Promise<{ user: NeonSessionUser; bridge: NeonAuthBridgeResult }> {
  const res = await neonRequest('/sign-up/email', {
    method: 'POST',
    body: JSON.stringify({
      email,
      password,
      name: name.trim() || email.split('@')[0] || 'Member',
    }),
  });
  if (!res.ok) {
    throw new Error(await readNeonError(res, 'Unable to create your account.'));
  }
  const data = (await res.json()) as { token?: string; user?: unknown };
  if (typeof data.token === 'string' && data.token.trim()) {
    memorySessionToken = data.token.trim();
  }
  const user = normalizeNeonUser(data.user) || (await neonRefreshSession());
  if (!user) {
    throw new Error('Account created, please log in to continue.');
  }
  memoryJwtToken = null;
  memoryJwtExpMs = 0;
  emitUser(user);
  const bridge = await neonBridgeToFirebase();
  return { user, bridge };
}

export async function neonSignInWithGoogle(): Promise<{
  user: NeonSessionUser;
  bridge: NeonAuthBridgeResult;
}> {
  const callbackURL = typeof window !== 'undefined' ? window.location.origin : '';
  const res = await neonRequest('/sign-in/social', {
    method: 'POST',
    body: JSON.stringify({
      provider: 'google',
      callbackURL,
      disableRedirect: true,
    }),
  });
  if (!res.ok) {
    throw new Error(
      await readNeonError(
        res,
        'Google sign-in is currently unavailable for this site URL. Please try again later or sign in with email.'
      )
    );
  }
  const data = (await res.json()) as { url?: string };
  if (!data.url) {
    throw new Error('Google sign-in did not return an authentication URL.');
  }
  const parsed = new URL(data.url);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Invalid Google sign-in URL returned.');
  }

  const popup = window.open(
    parsed.toString(),
    'neon-google-auth',
    'width=500,height=640,menubar=no,toolbar=no,location=yes,status=no'
  );
  if (!popup) {
    throw new Error(
      'Your browser blocked the Google sign-in popup. Allow popups for this site and try again.'
    );
  }

  const user = await new Promise<NeonSessionUser>((resolve, reject) => {
    const startedAt = Date.now();
    const maxWaitMs = 120_000;
    let settled = false;
    let checking = false;
    let verifyingCallback = false;

    const cleanup = () => {
      window.clearInterval(timer);
      window.removeEventListener('message', handleMessage);
    };

    const finishError = (message: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(message));
    };

    const finishSuccess = (nextUser: NeonSessionUser) => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        if (!popup.closed) popup.close();
      } catch {
        // Ignore cross-origin close restrictions
      }
      resolve(nextUser);
    };

    const handleMessage = (event: MessageEvent) => {
      if (settled) return;
      if (event.origin !== window.location.origin) return;
      if (event.source !== popup) return;
      const payload = event.data as {
        type?: unknown;
        ok?: unknown;
        sessionToken?: unknown;
        verifier?: unknown;
        error?: unknown;
      } | null;
      if (!payload || payload.type !== 'neon-auth-complete') return;
      const fallbackError =
        typeof payload.error === 'string' && payload.error.trim()
          ? payload.error
          : 'Google sign-in could not be completed. Please try again.';

      if (payload.ok && typeof payload.sessionToken === 'string' && payload.sessionToken.trim()) {
        verifyingCallback = true;
        memorySessionToken = payload.sessionToken.trim();
        memoryJwtToken = null;
        memoryJwtExpMs = 0;
        void neonRefreshSession()
          .then((verifiedUser) => {
            if (verifiedUser) finishSuccess(verifiedUser);
            else finishError('Google sign-in completed, but session verification failed.');
          })
          .finally(() => {
            verifyingCallback = false;
          });
      } else if (payload.ok) {
        verifyingCallback = true;
        void neonRefreshSession()
          .then((verifiedUser) => {
            if (verifiedUser) finishSuccess(verifiedUser);
            else finishError('Google sign-in completed, but no session cookie was returned.');
          })
          .finally(() => {
            verifyingCallback = false;
          });
      } else if (typeof payload.verifier === 'string' && payload.verifier.trim()) {
        // Popup may have lacked the partitioned session challenge cookie set in the opener; retry here.
        verifyingCallback = true;
        const retryVerifier = payload.verifier.trim();
        void exchangeOAuthVerifier(retryVerifier)
          .then((result) => {
            if (result.user) finishSuccess(result.user);
            else finishError(result.error || fallbackError);
          })
          .catch(() => {
            finishError(fallbackError);
          })
          .finally(() => {
            verifyingCallback = false;
          });
      } else {
        finishError(fallbackError);
      }
    };

    window.addEventListener('message', handleMessage);

    const checkSession = async () => {
      if (settled || checking || verifyingCallback) return;
      checking = true;
      try {
        // Fallback: if popup is already back on same origin with a verifier, handle it before close.
        try {
          const popupSearch = popup.location?.search || '';
          if (popupSearch.includes('neon_auth_session_verifier=')) {
            return;
          }
        } catch {
          // Cross-origin while still on accounts.google.com or Neon Auth
        }

        const found = await neonRefreshSession();
        if (settled || verifyingCallback) return;
        if (found) {
          finishSuccess(found);
        } else if (popup.closed) {
          const retry = await neonRefreshSession();
          if (settled || verifyingCallback) return;
          if (retry) finishSuccess(retry);
          else finishError('Google sign-in was closed before completing login.');
        } else if (Date.now() - startedAt > maxWaitMs) {
          finishError('Google sign-in timed out. Please try again.');
        }
      } finally {
        checking = false;
      }
    };

    const timer = window.setInterval(() => {
      void checkSession();
    }, 1500);
  });

  memoryJwtToken = null;
  memoryJwtExpMs = 0;
  emitUser(user);
  const bridge = await neonBridgeToFirebase();
  return { user, bridge };
}

export async function neonUpdateProfileName(name: string): Promise<NeonSessionUser | null> {
  const cleanName = name.trim().slice(0, 100);
  const res = await neonRequest('/update-user', {
    method: 'POST',
    body: JSON.stringify({ name: cleanName }),
  });
  if (!res.ok) {
    throw new Error(await readNeonError(res, 'Unable to update display name.'));
  }
  const next = memoryUser ? { ...memoryUser, name: cleanName } : null;
  if (next) emitUser(next);
  return next;
}

export async function neonRequestPasswordReset(email: string): Promise<void> {
  const redirectTo = typeof window !== 'undefined' ? window.location.origin : '';
  const res = await neonRequest('/request-password-reset', {
    method: 'POST',
    body: JSON.stringify({ email, redirectTo }),
  });
  if (!res.ok) {
    throw new Error(await readNeonError(res, 'Unable to send password reset email.'));
  }
}

export async function neonSendVerificationEmail(email: string): Promise<void> {
  const callbackURL = typeof window !== 'undefined' ? window.location.origin : '';
  const res = await neonRequest('/send-verification-email', {
    method: 'POST',
    body: JSON.stringify({ email, callbackURL }),
  });
  if (!res.ok) {
    throw new Error(await readNeonError(res, 'Unable to send verification email.'));
  }
}

export async function neonSignOut(): Promise<void> {
  try {
    await neonRequest('/sign-out', { method: 'POST', body: '{}' });
  } catch {
    // Always clear client session state even if network call fails
  }
  memorySessionToken = null;
  memoryJwtToken = null;
  memoryJwtExpMs = 0;
  lastBridgeResult = { bridged: false };
  emitUser(null);
  try {
    if (auth.currentUser) {
      await firebaseSignOut(auth);
    }
  } catch {
    // Ignore Firebase bridge sign-out issues
  }
}

/**
 * Returns Authorization headers preferring the active Neon Auth Ed25519 JWT
 * (and forwarding the bridged Firebase ID token when available for Firestore REST checks).
 */
export async function getAuthBearerToken(forceRefresh = false): Promise<string> {
  if (memoryUser) {
    const neonJwt = await neonGetJwtToken(forceRefresh);
    if (neonJwt) return neonJwt;
  }
  const fbUser = auth.currentUser;
  if (fbUser) {
    return fbUser.getIdToken(forceRefresh);
  }
  throw new Error('Please sign in first.');
}

export async function getApiAuthHeaders(forceRefresh = false): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (memoryUser) {
    const neonJwt = await neonGetJwtToken(forceRefresh);
    if (neonJwt) {
      headers.Authorization = `Bearer ${neonJwt}`;
    }
  }
  const fbUser = auth.currentUser;
  if (fbUser) {
    const fbToken = await fbUser.getIdToken(forceRefresh);
    if (!headers.Authorization) {
      headers.Authorization = `Bearer ${fbToken}`;
    }
    headers['X-Firebase-Id-Token'] = fbToken;
  }
  return headers;
}
