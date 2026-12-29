import { auth } from '../firebase';
import { getApiAuthHeaders, getCurrentNeonUser } from './neonAuth';

export type FailedPaymentStage = 'start' | 'split' | 'verify';

export interface FailedPaymentRecord {
  id: string;
  userId: string;
  userEmail: string;
  displayName: string;
  phone: string;
  planId: string;
  planLabel: string;
  amount: number;
  currency: string;
  stage: FailedPaymentStage;
  status: string;
  reason: string;
  movieId?: string;
  movieTitle?: string;
  reference?: string;
  createdAtMs: number;
}

export interface ReportFailedPaymentInput {
  phone?: string;
  planId?: string;
  planLabel?: string;
  amount?: number;
  currency?: string;
  stage: FailedPaymentStage;
  status?: string;
  reason?: string;
  movieId?: string;
  movieTitle?: string;
  reference?: string;
}

function mapFailedPaymentRecord(raw: Record<string, unknown>): FailedPaymentRecord {
  const createdAtMs =
    typeof raw.createdAtMs === 'number' && Number.isFinite(raw.createdAtMs)
      ? raw.createdAtMs
      : Date.now();
  const stage: FailedPaymentStage =
    raw.stage === 'split' || raw.stage === 'verify' ? raw.stage : 'start';
  const amount =
    typeof raw.amount === 'number' && Number.isFinite(raw.amount) && raw.amount >= 0
      ? raw.amount
      : 0;
  return {
    id: typeof raw.id === 'string' ? raw.id : '',
    userId: typeof raw.userId === 'string' ? raw.userId : '',
    userEmail: typeof raw.userEmail === 'string' ? raw.userEmail : '',
    displayName: typeof raw.displayName === 'string' ? raw.displayName : 'Member',
    phone: typeof raw.phone === 'string' ? raw.phone : '',
    planId: typeof raw.planId === 'string' ? raw.planId : 'unknown',
    planLabel: typeof raw.planLabel === 'string' ? raw.planLabel : 'Subscription Pass',
    amount,
    currency: typeof raw.currency === 'string' && raw.currency ? raw.currency : 'UGX',
    stage,
    status: typeof raw.status === 'string' && raw.status ? raw.status : 'FAILED',
    reason: typeof raw.reason === 'string' ? raw.reason : '',
    movieId: typeof raw.movieId === 'string' && raw.movieId ? raw.movieId : undefined,
    movieTitle: typeof raw.movieTitle === 'string' && raw.movieTitle ? raw.movieTitle : undefined,
    reference: typeof raw.reference === 'string' && raw.reference ? raw.reference : undefined,
    createdAtMs,
  };
}

async function getAuthHeaders(forceRefresh = false): Promise<Record<string, string> | null> {
  if (!getCurrentNeonUser()) {
    await auth.authStateReady();
  }
  const headers = await getApiAuthHeaders(forceRefresh);
  if (!headers.Authorization) return null;
  if (!getCurrentNeonUser() && auth.currentUser?.isAnonymous) return null;
  return headers;
}

export async function reportFailedPayment(input: ReportFailedPaymentInput): Promise<void> {
  try {
    const authHeaders = await getAuthHeaders(false);
    if (!authHeaders) return;
    await fetch('/api/failed-payments', {
      method: 'POST',
      headers: {
        ...authHeaders,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        phone: (input.phone || '').trim().slice(0, 32),
        planId: (input.planId || 'unknown').trim().slice(0, 80),
        planLabel: (input.planLabel || 'Subscription Pass').trim().slice(0, 120),
        amount:
          typeof input.amount === 'number' && Number.isFinite(input.amount) && input.amount >= 0
            ? input.amount
            : 0,
        currency: (input.currency || 'UGX').trim().toUpperCase().slice(0, 6),
        stage: input.stage,
        status: (input.status || 'FAILED').trim().toUpperCase().slice(0, 32),
        reason: (input.reason || '').trim().slice(0, 280),
        movieId: input.movieId ? input.movieId.trim().slice(0, 128) : undefined,
        movieTitle: input.movieTitle ? input.movieTitle.trim().slice(0, 160) : undefined,
        reference: input.reference ? input.reference.trim().slice(0, 128) : undefined,
      }),
    });
  } catch {
    // Non-blocking telemetry helper: never disrupt the checkout error message shown to the user.
  }
}

export async function fetchFailedPayments(): Promise<FailedPaymentRecord[]> {
  let authHeaders = await getAuthHeaders(false);
  if (!authHeaders) {
    throw new Error('Admin sign-in is required to view failed payment attempts.');
  }

  let res = await fetch('/api/failed-payments', { headers: authHeaders });
  if (res.status === 401) {
    authHeaders = await getAuthHeaders(true);
    if (!authHeaders) {
      throw new Error('Admin sign-in expired. Please sign in again.');
    }
    res = await fetch('/api/failed-payments', { headers: authHeaders });
  }

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    entries?: Array<Record<string, unknown>>;
  };
  if (!res.ok) {
    throw new Error(data.error || `Unable to load failed payments (${res.status}).`);
  }
  if (!Array.isArray(data.entries)) return [];
  return data.entries.map(mapFailedPaymentRecord).filter((item) => Boolean(item.id));
}

export async function deleteFailedPayment(entryId: string): Promise<void> {
  const safeId = entryId.trim();
  if (!safeId) throw new Error('Invalid entry ID.');

  let authHeaders = await getAuthHeaders(false);
  if (!authHeaders) {
    throw new Error('Admin sign-in is required to delete failed payment attempts.');
  }

  let res = await fetch(`/api/failed-payments/${encodeURIComponent(safeId)}`, {
    method: 'DELETE',
    headers: authHeaders,
  });
  if (res.status === 401) {
    authHeaders = await getAuthHeaders(true);
    if (!authHeaders) {
      throw new Error('Admin sign-in expired. Please sign in again.');
    }
    res = await fetch(`/api/failed-payments/${encodeURIComponent(safeId)}`, {
      method: 'DELETE',
      headers: authHeaders,
    });
  }

  if (!res.ok && res.status !== 404) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Unable to delete failed payment (${res.status}).`);
  }
}
