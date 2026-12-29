import { getApiAuthHeaders } from './firebaseAuth';
import {
  type LegacyUgandaPlanId,
  sanitizeSubscriptionPhoneNumber,
  type SubscriptionRecord,
  type UgandaPlanId,
} from './firestoreService';

export interface ServerConfirmedSubscription {
  id: string;
  userId: string;
  userEmail: string;
  planId: string;
  planLabel: string;
  amountUgx: number;
  phoneNumber?: string;
  movieId?: string;
  movieTitle?: string;
  expiresAtMs?: number;
  status: 'active' | 'paused' | 'revoked';
  createdAtMs: number;
  updatedAtMs: number;
}

function toTimestampLike(ms: number) {
  return {
    toMillis: () => ms,
    toDate: () => new Date(ms),
    seconds: Math.floor(ms / 1000),
    nanoseconds: (ms % 1000) * 1_000_000,
  };
}

function normalizeServerSubscription(raw: unknown): SubscriptionRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const entry = raw as Partial<ServerConfirmedSubscription>;
  if (typeof entry.id !== 'string' || !entry.id.trim()) return null;
  const createdAtMs =
    typeof entry.createdAtMs === 'number' && Number.isFinite(entry.createdAtMs)
      ? entry.createdAtMs
      : Date.now();
  const updatedAtMs =
    typeof entry.updatedAtMs === 'number' && Number.isFinite(entry.updatedAtMs)
      ? entry.updatedAtMs
      : createdAtMs;
  const status: 'active' | 'paused' | 'revoked' =
    entry.status === 'paused' || entry.status === 'revoked' ? entry.status : 'active';
  const cleanPhone = sanitizeSubscriptionPhoneNumber(entry.phoneNumber);
  return {
    id: entry.id.trim(),
    userId: typeof entry.userId === 'string' ? entry.userId : '',
    userEmail: typeof entry.userEmail === 'string' ? entry.userEmail : '',
    planId: (typeof entry.planId === 'string' ? entry.planId : 'watch-4h') as
      | UgandaPlanId
      | LegacyUgandaPlanId,
    planLabel: typeof entry.planLabel === 'string' ? entry.planLabel : 'Subscription Pass',
    amountUgx:
      typeof entry.amountUgx === 'number' && Number.isFinite(entry.amountUgx)
        ? entry.amountUgx
        : 0,
    ...(cleanPhone ? { phoneNumber: cleanPhone } : {}),
    ...(typeof entry.movieId === 'string' && entry.movieId.trim()
      ? { movieId: entry.movieId.trim() }
      : {}),
    ...(typeof entry.movieTitle === 'string' && entry.movieTitle.trim()
      ? { movieTitle: entry.movieTitle.trim() }
      : {}),
    ...(typeof entry.expiresAtMs === 'number' && Number.isFinite(entry.expiresAtMs)
      ? { expiresAtMs: entry.expiresAtMs }
      : {}),
    status,
    createdAt: toTimestampLike(createdAtMs),
    updatedAt: toTimestampLike(updatedAtMs),
  };
}

export async function fetchAdminServerSubscriptions(): Promise<SubscriptionRecord[]> {
  try {
    const authHeaders = await getApiAuthHeaders(false);
    if (!authHeaders.Authorization) return [];
    const res = await fetch('/api/admin/subscriptions', {
      headers: authHeaders,
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const data = (await res.json().catch(() => ({}))) as { subscriptions?: unknown };
    if (!Array.isArray(data.subscriptions)) return [];
    return data.subscriptions
      .map(normalizeServerSubscription)
      .filter((item): item is SubscriptionRecord => Boolean(item));
  } catch {
    return [];
  }
}

export async function updateAdminServerSubscriptionStatus(
  id: string,
  status: 'active' | 'paused' | 'revoked'
): Promise<boolean> {
  const safeId = id.trim();
  if (!safeId) return false;
  const authHeaders = await getApiAuthHeaders(false);
  if (!authHeaders.Authorization) return false;
  const res = await fetch(`/api/admin/subscriptions/${encodeURIComponent(safeId)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify({ status }),
  });
  if (res.status === 404) return false;
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Unable to update subscription (HTTP ${res.status}).`);
  }
  return true;
}

export async function deleteAdminServerSubscription(id: string): Promise<boolean> {
  const safeId = id.trim();
  if (!safeId) return false;
  const authHeaders = await getApiAuthHeaders(false);
  if (!authHeaders.Authorization) return false;
  const res = await fetch(`/api/admin/subscriptions/${encodeURIComponent(safeId)}`, {
    method: 'DELETE',
    headers: authHeaders,
  });
  if (res.status === 404) return false;
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Unable to delete subscription (HTTP ${res.status}).`);
  }
  return true;
}
