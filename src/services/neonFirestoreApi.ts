import type {
  AgentRegistrationRecord,
  PricingPlan,
  StorageAssetRecord,
  SubscriptionRecord,
  UserProfile,
} from './firestoreService';
import type { SiteAppearanceSettings } from '../data/siteAppearance';
import { getApiAuthHeaders } from './firebaseAuth';

export class FirestoreApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'FirestoreApiError';
    this.status = status;
    this.code = code;
  }
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const authHeaders = await getApiAuthHeaders(false);
  const headers: Record<string, string> = {
    ...authHeaders,
    ...((init.headers as Record<string, string> | undefined) || {}),
  };
  if (init.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(path, {
    ...init,
    headers,
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg =
      typeof data.message === 'string'
        ? data.message
        : typeof data.error === 'string'
          ? data.error
          : `Request failed (${res.status})`;
    const code = typeof data.error === 'string' ? data.error : undefined;
    throw new FirestoreApiError(msg, res.status, code);
  }
  return data as T;
}

export interface NeonMeResponse {
  profile: UserProfile;
  isAdmin: boolean;
  subscriptions: SubscriptionRecord[];
}

export async function apiFetchMe(): Promise<NeonMeResponse> {
  return apiRequest<NeonMeResponse>('/api/firestore/me', { method: 'GET' });
}

export async function apiUpdateMyDisplayName(displayName: string): Promise<void> {
  await apiRequest('/api/firestore/me/profile', {
    method: 'PATCH',
    body: JSON.stringify({ displayName }),
  });
}

export async function apiUpdateMyWatchlist(watchlist: string[]): Promise<void> {
  await apiRequest('/api/firestore/me/watchlist', {
    method: 'PATCH',
    body: JSON.stringify({ watchlist }),
  });
}

export async function apiUpdateMyDownloads(downloads: string[]): Promise<void> {
  await apiRequest('/api/firestore/me/downloads', {
    method: 'PATCH',
    body: JSON.stringify({ downloads }),
  });
}

export interface NeonAdminOverviewResponse {
  users: UserProfile[];
  subscriptions: SubscriptionRecord[];
  storageAssets: StorageAssetRecord[];
  agentRegistrations: AgentRegistrationRecord[];
}

export async function apiFetchAdminOverview(): Promise<NeonAdminOverviewResponse> {
  return apiRequest<NeonAdminOverviewResponse>('/api/firestore/admin/overview', { method: 'GET' });
}

export async function apiSaveSiteAppearance(settings: SiteAppearanceSettings): Promise<void> {
  await apiRequest('/api/firestore/admin/site-appearance', {
    method: 'PATCH',
    body: JSON.stringify({ settings }),
  });
}

export async function apiSavePosterOrder(posterOrderIds: string[]): Promise<string[]> {
  const res = await apiRequest<{ posterOrderIds: string[] }>('/api/firestore/admin/poster-order', {
    method: 'PUT',
    body: JSON.stringify({ posterOrderIds }),
  });
  return Array.isArray(res.posterOrderIds) ? res.posterOrderIds : posterOrderIds;
}

export async function apiSavePricingPlans(plans: PricingPlan[]): Promise<void> {
  await apiRequest('/api/firestore/admin/pricing-plans', {
    method: 'PUT',
    body: JSON.stringify({ plans }),
  });
}
