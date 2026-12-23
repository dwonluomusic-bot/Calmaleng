import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export const ADMIN_LOCK_MAX_ATTEMPTS = 5;
export const ADMIN_LOCK_DURATION_MS = 5 * 60 * 1000;
export const ADMIN_UNLOCK_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
export const ADMIN_LOCK_MIN_LENGTH = 4;
export const ADMIN_LOCK_MAX_LENGTH = 128;

export type AdminLockMode = 'configured' | 'setup_required';
export type AdminLockSource = 'env' | 'claimed' | 'none';

interface StoredAdminLockHash {
  version: 1;
  algorithm: 'scrypt';
  saltHex: string;
  hashHex: string;
  createdAtMs: number;
}

interface AttemptEntry {
  failedAttempts: number;
  lockedUntilMs: number | null;
  updatedAtMs: number;
}

export interface AdminLockoutState {
  failedAttempts: number;
  maxAttempts: number;
  remainingAttempts: number;
  lockedUntilMs: number | null;
  retryAfterSeconds: number;
}

const VAULT_DIR = process.env.VERCEL
  ? path.join('/tmp', 'calmaleng-data')
  : path.resolve(process.cwd(), '.data');
const ADMIN_LOCK_FILE = path.join(VAULT_DIR, 'admin-lock.hash.json');

const EPHEMERAL_SIGNING_SECRET = crypto.randomBytes(32);
const attemptTracker = new Map<string, AttemptEntry>();
let setupWriteChain: Promise<unknown> = Promise.resolve();

function getSigningSecret(): Buffer {
  const envSecret = (process.env.ADMIN_LOCK_SIGNING_SECRET || '').trim();
  if (envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret, 'utf8').digest();
  }
  return EPHEMERAL_SIGNING_SECRET;
}

function getEnvAdminPassword(): string {
  const raw = process.env.ADMIN_DASHBOARD_PASSWORD;
  if (typeof raw !== 'string') return '';
  return raw.trim().length > 0 ? raw : '';
}

function readStoredHashRecord(): StoredAdminLockHash | null {
  try {
    if (!fs.existsSync(ADMIN_LOCK_FILE)) return null;
    const raw = fs.readFileSync(ADMIN_LOCK_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredAdminLockHash> | null;
    if (
      !parsed ||
      parsed.version !== 1 ||
      parsed.algorithm !== 'scrypt' ||
      typeof parsed.saltHex !== 'string' ||
      typeof parsed.hashHex !== 'string' ||
      !/^[a-f0-9]{32}$/i.test(parsed.saltHex) ||
      !/^[a-f0-9]{128}$/i.test(parsed.hashHex)
    ) {
      return null;
    }
    return {
      version: 1,
      algorithm: 'scrypt',
      saltHex: parsed.saltHex,
      hashHex: parsed.hashHex,
      createdAtMs: typeof parsed.createdAtMs === 'number' ? parsed.createdAtMs : 0,
    };
  } catch {
    return null;
  }
}

export function getAdminLockConfigStatus(): { mode: AdminLockMode; source: AdminLockSource } {
  if (getEnvAdminPassword().length > 0) {
    return { mode: 'configured', source: 'env' };
  }
  if (readStoredHashRecord()) {
    return { mode: 'configured', source: 'claimed' };
  }
  return { mode: 'setup_required', source: 'none' };
}

export function validateAdminLockPasswordInput(password: unknown): {
  valid: boolean;
  error?: string;
  value?: string;
} {
  if (typeof password !== 'string') {
    return { valid: false, error: 'Password is required.' };
  }
  if (password.trim().length === 0) {
    return { valid: false, error: 'Password cannot be empty.' };
  }
  if (password.length < ADMIN_LOCK_MIN_LENGTH) {
    return {
      valid: false,
      error: `Password must be at least ${ADMIN_LOCK_MIN_LENGTH} characters.`,
    };
  }
  if (password.length > ADMIN_LOCK_MAX_LENGTH) {
    return {
      valid: false,
      error: `Password must be ${ADMIN_LOCK_MAX_LENGTH} characters or fewer.`,
    };
  }
  return { valid: true, value: password };
}

export async function claimInitialAdminLockPassword(password: string): Promise<
  | { ok: true; source: 'claimed' }
  | { ok: false; status: number; error: string }
> {
  const run = async (): Promise<
    { ok: true; source: 'claimed' } | { ok: false; status: number; error: string }
  > => {
    const validated = validateAdminLockPasswordInput(password);
    if (!validated.valid || !validated.value) {
      return { ok: false, status: 400, error: validated.error || 'Invalid password.' };
    }
    const status = getAdminLockConfigStatus();
    if (status.mode === 'configured') {
      return {
        ok: false,
        status: 409,
        error: 'The admin lock password has already been configured.',
      };
    }
    const salt = crypto.randomBytes(16);
    const derived = crypto.scryptSync(validated.value, salt, 64);
    const record: StoredAdminLockHash = {
      version: 1,
      algorithm: 'scrypt',
      saltHex: salt.toString('hex'),
      hashHex: derived.toString('hex'),
      createdAtMs: Date.now(),
    };
    fs.mkdirSync(VAULT_DIR, { recursive: true });
    const tempFile = path.join(
      VAULT_DIR,
      `admin-lock.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`
    );
    fs.writeFileSync(tempFile, JSON.stringify(record), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tempFile, ADMIN_LOCK_FILE);
    try {
      fs.chmodSync(ADMIN_LOCK_FILE, 0o600);
    } catch {
      // Ignore chmod failures on filesystems that don't support POSIX modes.
    }
    return { ok: true, source: 'claimed' };
  };

  const next = setupWriteChain.then(run, run);
  setupWriteChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export function verifyAdminLockPassword(candidate: string): {
  matched: boolean;
  source: AdminLockSource;
} {
  const envPassword = getEnvAdminPassword();
  if (envPassword.length > 0) {
    const candidateDigest = crypto.createHash('sha256').update(candidate, 'utf8').digest();
    const expectedDigest = crypto.createHash('sha256').update(envPassword, 'utf8').digest();
    return {
      matched: crypto.timingSafeEqual(candidateDigest, expectedDigest),
      source: 'env',
    };
  }
  const stored = readStoredHashRecord();
  if (!stored) {
    return { matched: false, source: 'none' };
  }
  try {
    const salt = Buffer.from(stored.saltHex, 'hex');
    const expected = Buffer.from(stored.hashHex, 'hex');
    const actual = crypto.scryptSync(candidate, salt, expected.length);
    return {
      matched:
        actual.length === expected.length && crypto.timingSafeEqual(actual, expected),
      source: 'claimed',
    };
  } catch {
    return { matched: false, source: 'claimed' };
  }
}

function getAttemptKey(uid: string, _ip: string): string {
  // Key strictly by verified admin UID so rotating IPs cannot bypass the 5-attempt lockout
  // and another admin on a shared Wi-Fi/NAT cannot be locked out by someone else's mistakes.
  return `uid:${uid.trim().slice(0, 128)}`;
}

function pruneExpiredAttempts(nowMs: number): void {
  if (attemptTracker.size < 200) return;
  for (const [key, entry] of attemptTracker.entries()) {
    const expiredLock = entry.lockedUntilMs !== null && entry.lockedUntilMs <= nowMs;
    const staleEntry = entry.lockedUntilMs === null && nowMs - entry.updatedAtMs > ADMIN_LOCK_DURATION_MS;
    if (expiredLock || staleEntry) {
      attemptTracker.delete(key);
    }
  }
}

export function getAdminLockoutState(uid: string, ip: string, nowMs = Date.now()): AdminLockoutState {
  pruneExpiredAttempts(nowMs);
  const key = getAttemptKey(uid, ip);
  const entry = attemptTracker.get(key);
  if (!entry) {
    return {
      failedAttempts: 0,
      maxAttempts: ADMIN_LOCK_MAX_ATTEMPTS,
      remainingAttempts: ADMIN_LOCK_MAX_ATTEMPTS,
      lockedUntilMs: null,
      retryAfterSeconds: 0,
    };
  }
  if (entry.lockedUntilMs !== null && entry.lockedUntilMs <= nowMs) {
    attemptTracker.delete(key);
    return {
      failedAttempts: 0,
      maxAttempts: ADMIN_LOCK_MAX_ATTEMPTS,
      remainingAttempts: ADMIN_LOCK_MAX_ATTEMPTS,
      lockedUntilMs: null,
      retryAfterSeconds: 0,
    };
  }
  if (entry.lockedUntilMs === null && nowMs - entry.updatedAtMs > ADMIN_LOCK_DURATION_MS) {
    attemptTracker.delete(key);
    return {
      failedAttempts: 0,
      maxAttempts: ADMIN_LOCK_MAX_ATTEMPTS,
      remainingAttempts: ADMIN_LOCK_MAX_ATTEMPTS,
      lockedUntilMs: null,
      retryAfterSeconds: 0,
    };
  }
  const lockedUntilMs = entry.lockedUntilMs;
  const retryAfterSeconds =
    lockedUntilMs !== null ? Math.max(1, Math.ceil((lockedUntilMs - nowMs) / 1000)) : 0;
  return {
    failedAttempts: entry.failedAttempts,
    maxAttempts: ADMIN_LOCK_MAX_ATTEMPTS,
    remainingAttempts: Math.max(0, ADMIN_LOCK_MAX_ATTEMPTS - entry.failedAttempts),
    lockedUntilMs,
    retryAfterSeconds,
  };
}

export function recordAdminLockFailure(uid: string, ip: string, nowMs = Date.now()): AdminLockoutState {
  const current = getAdminLockoutState(uid, ip, nowMs);
  const key = getAttemptKey(uid, ip);
  const failedAttempts = Math.min(ADMIN_LOCK_MAX_ATTEMPTS, current.failedAttempts + 1);
  const lockedUntilMs =
    failedAttempts >= ADMIN_LOCK_MAX_ATTEMPTS ? nowMs + ADMIN_LOCK_DURATION_MS : null;
  attemptTracker.set(key, {
    failedAttempts,
    lockedUntilMs,
    updatedAtMs: nowMs,
  });
  return {
    failedAttempts,
    maxAttempts: ADMIN_LOCK_MAX_ATTEMPTS,
    remainingAttempts: Math.max(0, ADMIN_LOCK_MAX_ATTEMPTS - failedAttempts),
    lockedUntilMs,
    retryAfterSeconds:
      lockedUntilMs !== null ? Math.max(1, Math.ceil((lockedUntilMs - nowMs) / 1000)) : 0,
  };
}

export function clearAdminLockFailures(uid: string, ip: string): void {
  attemptTracker.delete(getAttemptKey(uid, ip));
}

export function issueAdminUnlockToken(uid: string, nowMs = Date.now()): {
  unlockToken: string;
  expiresAtMs: number;
} {
  const expiresAtMs = nowMs + ADMIN_UNLOCK_TOKEN_TTL_MS;
  const payload = Buffer.from(
    JSON.stringify({
      uid,
      iat: nowMs,
      exp: expiresAtMs,
      nonce: crypto.randomBytes(12).toString('base64url'),
    }),
    'utf8'
  ).toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload, 'utf8')
    .digest('base64url');
  return { unlockToken: `${payload}.${signature}`, expiresAtMs };
}

export function verifyAdminUnlockToken(
  token: string | null | undefined,
  expectedUid: string,
  nowMs = Date.now()
): boolean {
  if (!token || typeof token !== 'string' || token.length > 512) return false;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx !== token.lastIndexOf('.')) return false;
  const payload = token.slice(0, dotIdx);
  const signature = token.slice(dotIdx + 1);
  if (!payload || !signature) return false;
  try {
    const expectedSig = crypto
      .createHmac('sha256', getSigningSecret())
      .update(payload, 'utf8')
      .digest();
    const actualSig = Buffer.from(signature, 'base64url');
    if (actualSig.length !== expectedSig.length) return false;
    if (!crypto.timingSafeEqual(actualSig, expectedSig)) return false;
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: unknown;
      exp?: unknown;
    } | null;
    if (!parsed || typeof parsed.uid !== 'string' || typeof parsed.exp !== 'number') {
      return false;
    }
    return parsed.uid === expectedUid && parsed.exp > nowMs;
  } catch {
    return false;
  }
}

export function resetAdminLockAttemptsForTest(): void {
  attemptTracker.clear();
}
