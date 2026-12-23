import { auth } from '../firebase';

export type AdminLockMode = 'configured' | 'setup_required';
export type AdminLockSource = 'env' | 'claimed' | 'none';

export interface AdminLockStatusResponse {
  mode: AdminLockMode;
  source: AdminLockSource;
  unlocked: boolean;
  failedAttempts: number;
  maxAttempts: number;
  remainingAttempts: number;
  lockedUntilMs: number | null;
  retryAfterSeconds: number;
}

export interface AdminLockVerifyResponse {
  unlockToken: string;
  expiresAtMs: number;
  mode: AdminLockMode;
  source: AdminLockSource;
}

export class AdminLockError extends Error {
  status: number;
  remainingAttempts?: number;
  failedAttempts?: number;
  maxAttempts?: number;
  lockedUntilMs?: number | null;
  retryAfterSeconds?: number;

  constructor(
    message: string,
    status: number,
    meta?: {
      remainingAttempts?: number;
      failedAttempts?: number;
      maxAttempts?: number;
      lockedUntilMs?: number | null;
      retryAfterSeconds?: number;
    }
  ) {
    super(message);
    this.name = 'AdminLockError';
    this.status = status;
    this.remainingAttempts = meta?.remainingAttempts;
    this.failedAttempts = meta?.failedAttempts;
    this.maxAttempts = meta?.maxAttempts;
    this.lockedUntilMs = meta?.lockedUntilMs;
    this.retryAfterSeconds = meta?.retryAfterSeconds;
  }
}

async function getBearerHeaders(extraHeaders?: Record<string, string>): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new AdminLockError('Please sign in again to continue.', 401);
  }
  const idToken = await user.getIdToken();
  return {
    Authorization: `Bearer ${idToken}`,
    'Content-Type': 'application/json',
    ...extraHeaders,
  };
}

async function parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
  try {
    const data = await res.json();
    return data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export async function fetchAdminLockStatus(
  unlockToken?: string | null
): Promise<AdminLockStatusResponse> {
  const headers = await getBearerHeaders(
    unlockToken ? { 'X-Admin-Unlock-Token': unlockToken } : undefined
  );
  const res = await fetch('/api/admin/lock/status', {
    method: 'GET',
    headers,
    cache: 'no-store',
  });
  const body = await parseJsonSafe(res);
  if (!res.ok) {
    throw new AdminLockError(
      typeof body.error === 'string' ? body.error : 'Unable to check admin lock status.',
      res.status
    );
  }
  return {
    mode: body.mode === 'setup_required' ? 'setup_required' : 'configured',
    source:
      body.source === 'env' ? 'env' : body.source === 'claimed' ? 'claimed' : 'none',
    unlocked: Boolean(body.unlocked),
    failedAttempts: typeof body.failedAttempts === 'number' ? body.failedAttempts : 0,
    maxAttempts: typeof body.maxAttempts === 'number' ? body.maxAttempts : 5,
    remainingAttempts: typeof body.remainingAttempts === 'number' ? body.remainingAttempts : 5,
    lockedUntilMs: typeof body.lockedUntilMs === 'number' ? body.lockedUntilMs : null,
    retryAfterSeconds: typeof body.retryAfterSeconds === 'number' ? body.retryAfterSeconds : 0,
  };
}

export async function setupInitialAdminLock(
  password: string,
  confirmPassword: string
): Promise<AdminLockVerifyResponse> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/admin/lock/setup', {
    method: 'POST',
    headers,
    cache: 'no-store',
    body: JSON.stringify({ password, confirmPassword }),
  });
  const body = await parseJsonSafe(res);
  if (!res.ok) {
    throw new AdminLockError(
      typeof body.error === 'string' ? body.error : 'Unable to save admin lock password.',
      res.status
    );
  }
  if (typeof body.unlockToken !== 'string' || typeof body.expiresAtMs !== 'number') {
    throw new AdminLockError('Invalid response from admin lock service.', 500);
  }
  return {
    unlockToken: body.unlockToken,
    expiresAtMs: body.expiresAtMs,
    mode: 'configured',
    source: body.source === 'env' ? 'env' : 'claimed',
  };
}

export async function verifyAdminLock(password: string): Promise<AdminLockVerifyResponse> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/admin/lock/verify', {
    method: 'POST',
    headers,
    cache: 'no-store',
    body: JSON.stringify({ password }),
  });
  const body = await parseJsonSafe(res);
  if (!res.ok) {
    throw new AdminLockError(
      typeof body.error === 'string' ? body.error : 'Incorrect admin lock password.',
      res.status,
      {
        remainingAttempts:
          typeof body.remainingAttempts === 'number' ? body.remainingAttempts : undefined,
        failedAttempts:
          typeof body.failedAttempts === 'number' ? body.failedAttempts : undefined,
        maxAttempts: typeof body.maxAttempts === 'number' ? body.maxAttempts : undefined,
        lockedUntilMs: typeof body.lockedUntilMs === 'number' ? body.lockedUntilMs : null,
        retryAfterSeconds:
          typeof body.retryAfterSeconds === 'number' ? body.retryAfterSeconds : undefined,
      }
    );
  }
  if (typeof body.unlockToken !== 'string' || typeof body.expiresAtMs !== 'number') {
    throw new AdminLockError('Invalid response from admin lock service.', 500);
  }
  return {
    unlockToken: body.unlockToken,
    expiresAtMs: body.expiresAtMs,
    mode: 'configured',
    source: body.source === 'env' ? 'env' : 'claimed',
  };
}
