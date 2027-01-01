import type { AuthUser as User } from '../types/auth';
import {
  AGENT_EXCLUSIVE_WINDOW_MS,
  CatalogItem,
  DEFAULT_AGENT_AUTO_TARGETS,
  Episode,
  inferAgentAutoTargetsFromGenre,
  RETIRED_DEFAULT_CATALOG_IDS,
  type AgentReleaseTarget,
} from '../data/catalog';
import migrationSnapshot from '../data/migrationSnapshot.json';
import {
  DEFAULT_SITE_APPEARANCE,
  sanitizePosterOrderIds,
  sanitizeSiteAppearance,
  type SiteAppearanceSettings,
} from '../data/siteAppearance';
import { doc, getDoc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { getApiAuthHeaders, getCurrentFirebaseUser } from './firebaseAuth';
import {
  createTimestamp,
  hydrateTimestamp,
  readLocalJson,
  subscribeLocalKey,
  toMillis,
  writeLocalJson,
  type TimestampLike,
} from './localDb';

export const BOOTSTRAPPED_ADMIN_EMAILS = ['wanluomovies@gmail.com'] as const;
export const BOOTSTRAPPED_ADMIN_EMAIL = BOOTSTRAPPED_ADMIN_EMAILS[0];

export function isBootstrappedAdminEmail(email?: string | null): boolean {
  return BOOTSTRAPPED_ADMIN_EMAILS.includes(
    (email || '').trim().toLowerCase() as (typeof BOOTSTRAPPED_ADMIN_EMAILS)[number]
  );
}

const KEYS = {
  catalog: 'wanluo-local-catalog',
  users: 'wanluo-local-users',
  admins: 'wanluo-local-admins',
  subscriptions: 'wanluo-local-subscriptions',
  pricing: 'wanluo-local-pricing',
  paymentSettings: 'wanluo-local-payment-settings',
  appearance: 'wanluo-local-appearance',
  storageAssets: 'wanluo-local-storage-assets',
  agentRegistrations: 'wanluo-local-agent-registrations',
} as const;

export type PlanAccessType = 'all-movies' | 'per-movie' | 'timed' | 'music-upload';

export interface PricingPlan {
  id: string;
  label: string;
  priceUgx: number;
  subtitle: string;
  accessType: PlanAccessType;
  durationMinutes?: number;
  tag?: string;
}

export type UgandaPlanId = string;
export type LegacyUgandaPlanId = '30-mins' | 'per-movie' | 'all-movies' | 'music-upload';

export const LEGACY_DEFAULT_PLAN_IDS = new Set<string>([
  '30-mins',
  'per-movie',
  'all-movies',
  'music-upload',
]);

export const PREVIOUS_DEFAULT_PLAN_IDS = new Set<string>([
  '1-day',
  '3-days',
  '1-week',
  '1-month',
  'all-1-week',
]);

export const DEFAULT_AGENT_PLAN: PricingPlan = {
  id: 'agent',
  label: 'Agent Pass',
  priceUgx: 35000,
  subtitle: 'Watch & download all movies & series for 30 days',
  accessType: 'timed',
  durationMinutes: 43200,
};

export const DEFAULT_PRICING_PLANS: PricingPlan[] = [
  {
    id: 'watch-4h',
    label: 'Watch Only (3h)',
    priceUgx: 1000,
    subtitle: 'Watch all movies & series for 3 hours (without downloading)',
    accessType: 'timed',
    durationMinutes: 180,
  },
  {
    id: 'single-movie',
    label: 'Per Movie',
    priceUgx: 2000,
    subtitle: 'Watch & download 1 selected movie for 2 hours',
    accessType: 'per-movie',
    durationMinutes: 120,
  },
  { ...DEFAULT_AGENT_PLAN },
];

export const DEFAULT_UGANDA_PRICES: Record<string, number> = {
  'watch-4h': 1000,
  'single-movie': 2000,
  agent: 35000,
};

export const UGANDA_PLAN_PRICES = DEFAULT_UGANDA_PRICES;

export function isWatchOnlyPlan(
  planOrId?: PricingPlan | string | null,
  planLabel?: string | null
): boolean {
  const id =
    typeof planOrId === 'string'
      ? planOrId.trim().toLowerCase()
      : (planOrId?.id ?? '').trim().toLowerCase();
  if (id === 'agent') return false;
  if (
    id === 'watch-4h' ||
    id === 'watch-1-week' ||
    id === 'watch-only' ||
    id.startsWith('watch-only-')
  ) {
    return true;
  }
  const combinedText = [
    typeof planOrId === 'object' && planOrId ? `${planOrId.label} ${planOrId.subtitle}` : '',
    planLabel ?? '',
  ]
    .join(' ')
    .toLowerCase();
  if (!combinedText) return false;
  return (
    combinedText.includes('no download') ||
    combinedText.includes('without download') ||
    ((combinedText.includes('watch only') ||
      combinedText.includes('stream only') ||
      combinedText.includes('streaming only')) &&
      !combinedText.includes('watch & download'))
  );
}

export function isAgentPlanIdentity(
  planId?: string | null,
  planLabel?: string | null
): boolean {
  const id = (planId || '').trim().toLowerCase();
  const label = (planLabel || '').trim().toLowerCase();
  if (id === 'agent' || /^agent([_-].*)?$/.test(id)) return true;
  if (label.includes('agent')) return true;
  return false;
}

export function sanitizePricingPlanId(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || `plan-${Date.now().toString(36)}`;
}

export function pricingPlansToPriceMap(plans: PricingPlan[]): Record<string, number> {
  const map: Record<string, number> = {};
  for (const plan of plans) map[plan.id] = plan.priceUgx;
  return map;
}

export function inferPlanAccessType(planId: string, accessType?: PlanAccessType): PlanAccessType {
  if (
    accessType === 'all-movies' ||
    accessType === 'per-movie' ||
    accessType === 'timed' ||
    accessType === 'music-upload'
  ) {
    return accessType;
  }
  if (planId === 'single-movie' || planId === 'per-movie') return 'per-movie';
  if (planId === 'music-upload') return 'music-upload';
  return 'timed';
}

export function getDefaultDurationMinutesForPlan(planId: string): number {
  if (planId === 'watch-4h') return 180;
  if (planId === 'single-movie' || planId === 'per-movie') return 120;
  if (planId === 'watch-1-week' || planId === 'all-1-week' || planId === '1-week') return 10080;
  if (planId === '1-day') return 1440;
  if (planId === '3-days') return 4320;
  if (planId === 'agent' || planId === '1-month') return 43200;
  if (planId === '30-mins') return 30;
  return 180;
}

export function calculateTwoMonthExpiryMs(fromMs = Date.now()): number {
  const expiry = new Date(fromMs);
  expiry.setMonth(expiry.getMonth() + 2);
  return expiry.getTime();
}

export function formatUgandaPlanLabel(
  planOrId: string | PricingPlan,
  prices: Record<string, number> = DEFAULT_UGANDA_PRICES,
  movieTitle?: string
): string {
  if (typeof planOrId === 'object' && planOrId !== null) {
    const cleanTitle =
      planOrId.accessType === 'per-movie' && movieTitle?.trim()
        ? `${planOrId.label} (${movieTitle.trim().slice(0, 32)})`
        : planOrId.label;
    return `${cleanTitle} · ${planOrId.priceUgx.toLocaleString()} UGX`.slice(0, 80);
  }
  const titleMap: Record<string, string> = {
    'watch-4h': 'Watch Only (3h)',
    'single-movie': 'Per Movie',
    'per-movie': 'Per Movie',
    agent: 'Agent Pass',
    'watch-1-week': 'Watch Only (1 Week)',
    'all-1-week': '1 Week All Access',
    '1-day': '1 Day',
    '3-days': '3 Days',
    '1-week': '1 Week',
    '1-month': '1 Month',
  };
  const label = titleMap[planOrId] || planOrId;
  const price =
    prices[planOrId] ??
    DEFAULT_UGANDA_PRICES[planOrId] ??
    (planOrId === 'per-movie' ? 2000 : planOrId === 'agent' ? 35000 : 1000);
  const title = movieTitle?.trim() ? `${label} (${movieTitle.trim().slice(0, 32)})` : label;
  return `${title} · ${Number(price).toLocaleString()} UGX`.slice(0, 80);
}

export const DEFAULT_PAYMENT_BACKEND_URL = 'https://pay.pesapal.com/v3';

export function sanitizeHttpsBackendUrl(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return '';
    const host = parsed.hostname.toLowerCase();
    const isPrivateIpv4 =
      /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
    if (
      !host ||
      host === 'localhost' ||
      host === '::1' ||
      host.startsWith('[') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      isPrivateIpv4 ||
      !host.includes('.')
    ) {
      return '';
    }
    return trimmed.replace(/\/+$/, '').slice(0, 500);
  } catch {
    return '';
  }
}

export function sanitizeMediaUrl(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (
    trimmed.startsWith('/uploads/') ||
    trimmed.startsWith('/audio/') ||
    trimmed.startsWith('/images/') ||
    trimmed.startsWith('/assets/') ||
    trimmed.startsWith('/src/assets/') ||
    trimmed.startsWith('/api/media/r2/') ||
    trimmed.startsWith('/api/media/drive-mp4/') ||
    trimmed.startsWith('/api/media/poster-proxy')
  ) {
    return trimmed.slice(0, 1000);
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed.slice(0, 1000);
    }
  } catch {
    return '';
  }
  return '';
}

export function isGoogleDriveFolderUrl(raw?: string | null): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw.trim());
    const host = parsed.hostname.toLowerCase();
    if (host !== 'drive.google.com' && !host.endsWith('.drive.google.com')) return false;
    return /\/folders?\//i.test(parsed.pathname) || parsed.pathname.toLowerCase() === '/folderview';
  } catch {
    return false;
  }
}

export function extractGoogleDriveFileId(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || isGoogleDriveFolderUrl(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    let candidate: string | null = null;
    if (
      host === 'drive.google.com' ||
      host.endsWith('.drive.google.com') ||
      host === 'docs.google.com' ||
      host === 'drive.usercontent.google.com'
    ) {
      const fileMatch = /\/file\/(?:[^/]+\/)*d\/([a-zA-Z0-9_-]+)/.exec(parsed.pathname);
      candidate = fileMatch?.[1] || parsed.searchParams.get('id');
    } else if (/^lh\d+\.googleusercontent\.com$/i.test(host)) {
      const lhMatch = /^\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/.exec(parsed.pathname);
      candidate = lhMatch?.[1] || null;
    }
    if (candidate && /^[a-zA-Z0-9_-]{10,120}$/.test(candidate)) {
      return candidate;
    }
  } catch {
    return null;
  }
  return null;
}

export function normalizeGoogleDrivePosterUrl(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const driveId = extractGoogleDriveFileId(trimmed);
  if (driveId) {
    return `https://drive.google.com/thumbnail?id=${encodeURIComponent(driveId)}&sz=w1600`;
  }
  return trimmed;
}

export function sanitizePosterUrl(raw?: string | null): string {
  return sanitizeMediaUrl(normalizeGoogleDrivePosterUrl(raw));
}

export function isExternalHttpUrl(raw?: string | null): boolean {
  if (!raw) return false;
  return /^https?:\/\//i.test(raw.trim());
}

export function getPosterProxyUrl(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/api/media/poster-proxy')) return trimmed;
  if (isExternalHttpUrl(trimmed)) {
    return `/api/media/poster-proxy?url=${encodeURIComponent(trimmed)}`;
  }
  return trimmed;
}

function loadSingleImageProbe(url: string, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !url.trim()) {
      resolve(false);
      return;
    }
    const img = new Image();
    if (/^https?:\/\//i.test(url) && !url.startsWith(window.location.origin)) {
      img.referrerPolicy = 'no-referrer';
    }
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(false);
    }, timeoutMs);
    img.onload = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(img.naturalWidth > 0 && img.naturalHeight > 0);
    };
    img.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(false);
    };
    img.src = url;
  });
}

export async function verifyImageUrlLoads(url: string, timeoutMs = 14000): Promise<boolean> {
  if (!url.trim()) return false;
  if (await loadSingleImageProbe(url, timeoutMs)) return true;
  if (isExternalHttpUrl(url)) {
    return loadSingleImageProbe(getPosterProxyUrl(url), timeoutMs);
  }
  return false;
}

export async function resolvePosterFromUrl(rawUrl: string): Promise<{
  posterUrl: string;
  sourceType: 'image' | 'webpage';
  pageTitle?: string;
}> {
  const trimmed = rawUrl.trim();
  if (!trimmed) throw new Error('Enter a poster URL.');
  if (isGoogleDriveFolderUrl(trimmed)) {
    throw new Error('Paste a single image file link, not a Google Drive folder link.');
  }
  const normalized = sanitizePosterUrl(trimmed);
  if (!normalized) {
    throw new Error('Enter a valid http(s) image or webpage URL.');
  }
  const directWorks = await verifyImageUrlLoads(normalized, 8000);
  if (directWorks) {
    return { posterUrl: normalized, sourceType: 'image' };
  }
  const res = await fetch('/api/media/resolve-poster', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: trimmed }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    posterUrl?: string;
    sourceType?: 'image' | 'webpage';
    pageTitle?: string;
    error?: string;
  };
  if (!res.ok || !data.posterUrl) {
    throw new Error(data.error || 'Could not resolve a usable poster image from that link.');
  }
  return {
    posterUrl: data.posterUrl,
    sourceType: data.sourceType === 'webpage' ? 'webpage' : 'image',
    ...(data.pageTitle ? { pageTitle: data.pageTitle } : {}),
  };
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: 'user' | 'admin';
  isSubscribed: boolean;
  activePlanId: 'none' | UgandaPlanId | LegacyUgandaPlanId;
  activePlanLabel: string;
  passExpiresAtMs?: number;
  musicUploadExpiresAtMs?: number;
  unlockedMovies?: string[];
  watchlist: string[];
  downloads: string[];
  createdAt?: TimestampLike | null;
  updatedAt?: TimestampLike | null;
}

export interface SubscriptionRecord {
  id: string;
  userId: string;
  userEmail: string;
  planId: UgandaPlanId | LegacyUgandaPlanId;
  planLabel: string;
  amountUgx: number;
  phoneNumber?: string;
  movieId?: string;
  movieTitle?: string;
  expiresAtMs?: number;
  status: 'active' | 'paused' | 'revoked';
  createdAt?: TimestampLike | null;
  updatedAt?: TimestampLike | null;
}

export function sanitizeSubscriptionPhoneNumber(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return undefined;
  const digits = cleaned.replace(/\D/g, '');
  if (/^0(7\d{8}|39\d{7})$/.test(digits)) return `+256${digits.slice(1)}`;
  if (/^256(7\d{8}|39\d{7})$/.test(digits)) return `+${digits}`;
  if (/^(7\d{8}|39\d{7})$/.test(digits)) return `+256${digits}`;
  if (cleaned.length >= 7 && cleaned.length <= 32 && /^[0-9+()\- ]{7,32}$/.test(cleaned)) {
    return cleaned;
  }
  return undefined;
}

export interface StorageAssetRecord {
  id: string;
  name: string;
  path: string;
  url: string;
  kind: 'video' | 'image' | 'audio';
  contentType: string;
  sizeBytes: number;
  provider: 'firebase' | 'r2' | 'server';
  uploadedBy?: string;
  createdAt?: TimestampLike | null;
  createdAtMs?: number;
  isIndexed?: boolean;
}

export interface R2Status {
  configured: boolean;
  bucket: string | null;
  hasPublicUrl: boolean;
  publicUrl: string | null;
}

export interface ActivatedUgandaSubscriptionResult {
  subId: string;
  planId: string;
  planLabel: string;
  accessType: PlanAccessType;
  amountUgx: number;
  expiresAtMs: number;
  movieId?: string;
  movieTitle?: string;
  isSubscribed: boolean;
  activePlanId: string;
  activePlanLabel: string;
  passExpiresAtMs: number;
  musicUploadExpiresAtMs?: number;
  unlockedMovies: string[];
  subscriptionRecord: SubscriptionRecord;
}

export interface AdminUserProfileUpdateInput {
  displayName: string;
  role: 'user' | 'admin';
  isSubscribed: boolean;
  activePlanId: string;
  activePlanLabel: string;
  passExpiresAtMs: number;
  musicUploadExpiresAtMs: number;
  unlockedMovies: string[];
  clearWatchlist?: boolean;
  clearDownloads?: boolean;
}

export interface AdminSubscriptionUpdateInput {
  planId: string;
  planLabel: string;
  amountUgx: number;
  phoneNumber?: string;
  status: 'active' | 'paused' | 'revoked';
  expiresAtMs?: number;
  movieId?: string;
  movieTitle?: string;
}

export interface PesapalCredentialStatus {
  configured: boolean;
  source: 'admin' | 'environment' | 'none';
}

export interface R2CredentialAdminStatus {
  configured: boolean;
  source: 'admin' | 'environment' | 'none';
  hasKeysInEnv?: boolean;
  accountId: string;
  bucket: string;
  publicUrl: string;
}

export type AgentRegistrationStatus = 'pending' | 'approved' | 'rejected';

export interface AgentRegistrationRecord {
  id: string;
  userId: string;
  userEmail: string;
  fullName: string;
  phone: string;
  location: string;
  businessName: string;
  status: AgentRegistrationStatus;
  createdAt?: TimestampLike | null;
  updatedAt?: TimestampLike | null;
}

export interface SubmitAgentRegistrationInput {
  fullName: string;
  phone: string;
  location: string;
  businessName?: string;
}

export interface AdminAgentRegistrationInput {
  fullName: string;
  phone: string;
  location: string;
  businessName?: string;
  userEmail?: string;
  status: AgentRegistrationStatus;
}

export interface MigrationImportResult {
  catalogCreated: number;
  catalogUpdated: number;
  settingsImported: number;
}

export const MIGRATION_SNAPSHOT_META = {
  sourceProjectId: migrationSnapshot.sourceProjectId,
  catalogCount: migrationSnapshot.catalog.length,
  settingsCount: Object.keys(migrationSnapshot.settings || {}).length,
} as const;

function sanitizeId(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
  return cleaned || `item-${Date.now()}`;
}

function hydrateCatalogItem(raw: Record<string, unknown>): CatalogItem {
  const id = typeof raw.id === 'string' && raw.id ? raw.id : sanitizeId(String(raw.title || 'item'));
  const type =
    raw.type === 'series' || raw.type === 'live-tv' || raw.type === 'short' || raw.type === 'music'
      ? raw.type
      : 'movie';
  const episodes: Episode[] | undefined = Array.isArray(raw.episodes)
    ? raw.episodes.map((ep, idx) => {
        const e = ep as Record<string, unknown>;
        return {
          number: typeof e.number === 'number' ? e.number : idx + 1,
          title: typeof e.title === 'string' ? e.title : `Episode ${idx + 1}`,
          duration: typeof e.duration === 'string' ? e.duration : '',
          synopsis: typeof e.synopsis === 'string' ? e.synopsis : '',
          ...(typeof e.streamUrl === 'string' && e.streamUrl ? { streamUrl: e.streamUrl } : {}),
          ...(typeof e.downloadUrl === 'string' && e.downloadUrl ? { downloadUrl: e.downloadUrl } : {}),
        };
      })
    : undefined;
  return {
    id,
    title: typeof raw.title === 'string' ? raw.title : 'Untitled',
    year: typeof raw.year === 'number' && Number.isFinite(raw.year) ? raw.year : 2026,
    type,
    genre: typeof raw.genre === 'string' ? raw.genre : 'Drama',
    duration: typeof raw.duration === 'string' ? raw.duration : 'Full Movie',
    rating: typeof raw.rating === 'string' ? raw.rating : 'PG-13',
    poster: typeof raw.poster === 'string' ? raw.poster : '',
    cast: Array.isArray(raw.cast) ? raw.cast.filter((v): v is string => typeof v === 'string') : [],
    synopsis: typeof raw.synopsis === 'string' ? raw.synopsis : '',
    ...(typeof raw.artist === 'string' && raw.artist ? { artist: raw.artist } : {}),
    ...(typeof raw.uploadedBy === 'string' && raw.uploadedBy ? { uploadedBy: raw.uploadedBy } : {}),
    ...(typeof raw.streamUrl === 'string' && raw.streamUrl ? { streamUrl: raw.streamUrl } : {}),
    ...(typeof raw.downloadUrl === 'string' && raw.downloadUrl ? { downloadUrl: raw.downloadUrl } : {}),
    ...(episodes && episodes.length > 0 ? { episodes } : {}),
    ...(typeof raw.createdAtMs === 'number' ? { createdAtMs: raw.createdAtMs } : {}),
    ...(typeof raw.agentExclusiveUntilMs === 'number'
      ? { agentExclusiveUntilMs: raw.agentExclusiveUntilMs }
      : {}),
    ...(Array.isArray(raw.agentAutoTargets)
      ? { agentAutoTargets: raw.agentAutoTargets as AgentReleaseTarget[] }
      : {}),
    ...(raw.isNew === true ? { isNew: true } : {}),
  };
}

function getDefaultSnapshotCatalog(): CatalogItem[] {
  return (migrationSnapshot.catalog as Array<Record<string, unknown>>).map((item, idx) =>
    hydrateCatalogItem({ ...item, createdAtMs: Date.now() - idx * 1000 })
  );
}

function readCatalog(): CatalogItem[] {
  const stored = readLocalJson<Array<Record<string, unknown>> | null>(KEYS.catalog, null);
  if (!Array.isArray(stored)) {
    const seeded = getDefaultSnapshotCatalog();
    writeLocalJson(KEYS.catalog, seeded);
    return seeded;
  }
  return stored.map(hydrateCatalogItem);
}

function hydrateUserProfile(raw: Record<string, unknown>): UserProfile {
  return {
    uid: String(raw.uid || ''),
    email: String(raw.email || ''),
    displayName: String(raw.displayName || 'Member'),
    role: raw.role === 'admin' ? 'admin' : 'user',
    isSubscribed: Boolean(raw.isSubscribed),
    activePlanId: typeof raw.activePlanId === 'string' && raw.activePlanId ? raw.activePlanId : 'none',
    activePlanLabel: typeof raw.activePlanLabel === 'string' ? raw.activePlanLabel : '',
    ...(typeof raw.passExpiresAtMs === 'number' ? { passExpiresAtMs: raw.passExpiresAtMs } : {}),
    ...(typeof raw.musicUploadExpiresAtMs === 'number'
      ? { musicUploadExpiresAtMs: raw.musicUploadExpiresAtMs }
      : {}),
    unlockedMovies: Array.isArray(raw.unlockedMovies)
      ? raw.unlockedMovies.filter((x): x is string => typeof x === 'string')
      : [],
    watchlist: Array.isArray(raw.watchlist)
      ? raw.watchlist.filter((x): x is string => typeof x === 'string')
      : [],
    downloads: Array.isArray(raw.downloads)
      ? raw.downloads.filter((x): x is string => typeof x === 'string')
      : [],
    createdAt: hydrateTimestamp(raw.createdAt),
    updatedAt: hydrateTimestamp(raw.updatedAt),
  };
}

function readUsersMap(): Record<string, UserProfile> {
  const raw = readLocalJson<Record<string, Record<string, unknown>>>(KEYS.users, {});
  const out: Record<string, UserProfile> = {};
  for (const [k, v] of Object.entries(raw || {})) {
    if (v && typeof v === 'object') out[k] = hydrateUserProfile({ ...v, uid: v.uid || k });
  }
  return out;
}

function writeUsersMap(map: Record<string, UserProfile>): void {
  writeLocalJson(KEYS.users, map);
}

function readAdminIds(): Set<string> {
  const list = readLocalJson<string[]>(KEYS.admins, []);
  return new Set(Array.isArray(list) ? list : []);
}

function writeAdminIds(set: Set<string>): void {
  writeLocalJson(KEYS.admins, Array.from(set));
}

function hydrateSubscription(raw: Record<string, unknown>): SubscriptionRecord {
  const status = raw.status === 'paused' || raw.status === 'revoked' ? raw.status : 'active';
  return {
    id: String(raw.id || ''),
    userId: String(raw.userId || ''),
    userEmail: String(raw.userEmail || ''),
    planId: String(raw.planId || 'watch-4h'),
    planLabel: String(raw.planLabel || ''),
    amountUgx: typeof raw.amountUgx === 'number' && Number.isFinite(raw.amountUgx) ? raw.amountUgx : 0,
    ...(typeof raw.phoneNumber === 'string' && raw.phoneNumber ? { phoneNumber: raw.phoneNumber } : {}),
    ...(typeof raw.movieId === 'string' && raw.movieId ? { movieId: raw.movieId } : {}),
    ...(typeof raw.movieTitle === 'string' && raw.movieTitle ? { movieTitle: raw.movieTitle } : {}),
    ...(typeof raw.expiresAtMs === 'number' ? { expiresAtMs: raw.expiresAtMs } : {}),
    status,
    createdAt: hydrateTimestamp(raw.createdAt),
    updatedAt: hydrateTimestamp(raw.updatedAt),
  };
}

function readSubscriptions(): SubscriptionRecord[] {
  const list = readLocalJson<Array<Record<string, unknown>>>(KEYS.subscriptions, []);
  if (!Array.isArray(list)) return [];
  return list
    .map(hydrateSubscription)
    .filter((s) => Boolean(s.id))
    .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
}

function readStorageAssets(): StorageAssetRecord[] {
  const list = readLocalJson<Array<Record<string, unknown>>>(KEYS.storageAssets, []);
  if (!Array.isArray(list)) return [];
  return list.map((item) => ({
    id: String(item.id || ''),
    name: String(item.name || ''),
    path: String(item.path || ''),
    url: String(item.url || ''),
    kind: item.kind === 'video' || item.kind === 'audio' ? item.kind : 'image',
    contentType: String(item.contentType || 'application/octet-stream'),
    sizeBytes: typeof item.sizeBytes === 'number' ? item.sizeBytes : 0,
    provider: item.provider === 'r2' || item.provider === 'firebase' ? item.provider : 'server',
    ...(typeof item.uploadedBy === 'string' ? { uploadedBy: item.uploadedBy } : {}),
    createdAt: hydrateTimestamp(item.createdAt),
    createdAtMs: typeof item.createdAtMs === 'number' ? item.createdAtMs : toMillis(item.createdAt),
    isIndexed: item.isIndexed !== false,
  }));
}

function readAgentRegistrations(): AgentRegistrationRecord[] {
  const list = readLocalJson<Array<Record<string, unknown>>>(KEYS.agentRegistrations, []);
  if (!Array.isArray(list)) return [];
  return list
    .map((raw) => ({
      id: String(raw.id || ''),
      userId: String(raw.userId || ''),
      userEmail: String(raw.userEmail || ''),
      fullName: String(raw.fullName || ''),
      phone: String(raw.phone || ''),
      location: String(raw.location || ''),
      businessName: String(raw.businessName || ''),
      status: (raw.status === 'approved' || raw.status === 'rejected'
        ? raw.status
        : 'pending') as AgentRegistrationStatus,
      createdAt: hydrateTimestamp(raw.createdAt),
      updatedAt: hydrateTimestamp(raw.updatedAt),
    }))
    .filter((r) => Boolean(r.id))
    .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
}

function readPricingPlansInternal(): PricingPlan[] {
  const stored = readLocalJson<PricingPlan[] | null>(KEYS.pricing, null);
  if (Array.isArray(stored) && stored.length > 0) return stored;
  return DEFAULT_PRICING_PLANS.map((p) => ({ ...p }));
}

function readAppearanceInternal(): SiteAppearanceSettings {
  const stored = readLocalJson<Partial<SiteAppearanceSettings> | null>(KEYS.appearance, null);
  if (stored && typeof stored === 'object') {
    return sanitizeSiteAppearance(stored);
  }
  const snapAppearance = (migrationSnapshot.settings as Record<string, unknown> | undefined)?.appearance;
  if (snapAppearance && typeof snapAppearance === 'object') {
    return sanitizeSiteAppearance(snapAppearance as Partial<SiteAppearanceSettings>);
  }
  return { ...DEFAULT_SITE_APPEARANCE };
}

function recomputeUserPassFromSubscriptions(
  uid: string,
  pricingPlans: PricingPlan[] = readPricingPlansInternal()
): void {
  const users = readUsersMap();
  const user = users[uid];
  if (!user) return;
  const now = Date.now();
  const activeSubs = readSubscriptions().filter(
    (s) => s.userId === uid && s.status === 'active' && (!s.expiresAtMs || s.expiresAtMs > now)
  );
  const planMap = new Map(pricingPlans.map((p) => [p.id, p]));
  let passExpiresAtMs = 0;
  let musicUploadExpiresAtMs = 0;
  let activePlanId = 'none';
  let activePlanLabel = '';
  const unlockedMovies = new Set<string>();

  for (const sub of activeSubs) {
    const accessType = inferPlanAccessType(sub.planId, planMap.get(sub.planId)?.accessType);
    const exp = sub.expiresAtMs || 0;
    if (accessType === 'per-movie' && sub.movieId) {
      unlockedMovies.add(sub.movieId);
    } else if (accessType === 'music-upload') {
      if (exp > musicUploadExpiresAtMs) musicUploadExpiresAtMs = exp;
    } else if (exp >= passExpiresAtMs) {
      passExpiresAtMs = exp;
      activePlanId = sub.planId;
      activePlanLabel = sub.planLabel;
    }
  }

  users[uid] = {
    ...user,
    isSubscribed: passExpiresAtMs > now,
    activePlanId: passExpiresAtMs > now ? activePlanId : 'none',
    activePlanLabel: passExpiresAtMs > now ? activePlanLabel : '',
    passExpiresAtMs: passExpiresAtMs > now ? passExpiresAtMs : 0,
    musicUploadExpiresAtMs: musicUploadExpiresAtMs > now ? musicUploadExpiresAtMs : 0,
    unlockedMovies: Array.from(unlockedMovies),
    updatedAt: createTimestamp(now),
  };
  writeUsersMap(users);
}

export async function fetchCatalogOnce(): Promise<CatalogItem[] | null> {
  if (typeof fetch !== 'undefined') {
    try {
      const res = await fetch('/api/catalog', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as {
          hasSaved?: boolean;
          items?: Array<Record<string, unknown>>;
          deletedIds?: string[];
        };
        if (data.hasSaved) {
          const deletedSet = new Set(Array.isArray(data.deletedIds) ? data.deletedIds : []);
          const serverItems = Array.isArray(data.items)
            ? data.items.map(hydrateCatalogItem).filter((item) => !deletedSet.has(item.id))
            : [];
          const serverById = new Map(serverItems.map((item) => [item.id, item]));
          const merged: CatalogItem[] = [];
          const seen = new Set<string>();
          for (const item of serverItems) {
            if (!seen.has(item.id)) {
              seen.add(item.id);
              merged.push(item);
            }
          }
          for (const def of getDefaultSnapshotCatalog()) {
            if (!deletedSet.has(def.id) && !seen.has(def.id)) {
              seen.add(def.id);
              merged.push(serverById.get(def.id) ?? def);
            }
          }
          writeLocalJson(KEYS.catalog, merged);
          return merged;
        }
      }
    } catch {
      // Fall back to local cache when offline or unreachable
    }
  }
  return readCatalog();
}

export function subscribeToCatalog(
  onData: (items: CatalogItem[]) => void,
  _onError?: (err: unknown) => void
): () => void {
  return subscribeLocalKey(KEYS.catalog, readCatalog, onData);
}

export async function ensureUserProfile(user: User): Promise<boolean> {
  const users = readUsersMap();
  const isOwner = Boolean(user.emailVerified && isBootstrappedAdminEmail(user.email));
  const admins = readAdminIds();
  const isAdmin = isOwner || admins.has(user.uid);
  const now = createTimestamp();
  const existing = users[user.uid];
  if (!existing) {
    users[user.uid] = {
      uid: user.uid,
      email: (user.email || 'user@wanluomovies.local').trim(),
      displayName: (user.displayName || user.email?.split('@')[0] || 'Member').trim().slice(0, 100),
      role: isAdmin ? 'admin' : 'user',
      isSubscribed: false,
      activePlanId: 'none',
      activePlanLabel: '',
      unlockedMovies: [],
      watchlist: [],
      downloads: [],
      createdAt: now,
      updatedAt: now,
    };
    if (isOwner) {
      admins.add(user.uid);
      writeAdminIds(admins);
    }
    writeUsersMap(users);
  } else if (isAdmin && existing.role !== 'admin') {
    users[user.uid] = { ...existing, role: 'admin', updatedAt: now };
    writeUsersMap(users);
  }
  return isAdmin;
}

export function subscribeToAdminStatus(
  user: User,
  onStatus: (isAdmin: boolean) => void
): () => void {
  const compute = () =>
    Boolean((user.emailVerified && isBootstrappedAdminEmail(user.email)) || readAdminIds().has(user.uid));
  return subscribeLocalKey(KEYS.admins, compute, onStatus);
}

export function subscribeToUserProfile(
  uid: string,
  onData: (profile: UserProfile | null) => void,
  _onError?: (err: unknown) => void
): () => void {
  return subscribeLocalKey(KEYS.users, () => readUsersMap()[uid] || null, onData);
}

export async function updateUserDisplayName(uid: string, displayName: string) {
  const clean = displayName.trim().slice(0, 100);
  if (!clean) throw new Error('Display name cannot be empty.');
  const users = readUsersMap();
  if (!users[uid]) return;
  users[uid] = { ...users[uid], displayName: clean, updatedAt: createTimestamp() };
  writeUsersMap(users);
}

export async function updateUserWatchlist(uid: string, watchlist: string[]) {
  const users = readUsersMap();
  if (!users[uid]) return;
  users[uid] = { ...users[uid], watchlist: Array.from(new Set(watchlist)).slice(0, 200), updatedAt: createTimestamp() };
  writeUsersMap(users);
}

export async function updateUserDownloads(uid: string, downloads: string[]) {
  const users = readUsersMap();
  if (!users[uid]) return;
  users[uid] = { ...users[uid], downloads: Array.from(new Set(downloads)).slice(0, 200), updatedAt: createTimestamp() };
  writeUsersMap(users);
}

export async function activateUgandaSubscription(
  user: User,
  planId: UgandaPlanId,
  planLabel: string,
  amountUgx?: number,
  idempotencyKey?: string,
  options?: {
    movieId?: string;
    movieTitle?: string;
    accessType?: PlanAccessType;
    durationMinutes?: number;
    phoneNumber?: string;
  }
): Promise<ActivatedUgandaSubscriptionResult | undefined> {
  const safePlanId = sanitizePricingPlanId(planId);
  const accessType = inferPlanAccessType(safePlanId, options?.accessType);
  const subId = idempotencyKey
    ? sanitizeId(idempotencyKey)
    : sanitizeId(`sub-${user.uid.slice(0, 8)}-${Date.now()}`);
  const resolvedAmount =
    typeof amountUgx === 'number' && Number.isFinite(amountUgx) && amountUgx > 0
      ? Math.round(amountUgx * 100) / 100
      : DEFAULT_UGANDA_PRICES[safePlanId] ?? (safePlanId === 'per-movie' ? 2000 : safePlanId === 'agent' ? 35000 : 1000);
  const now = Date.now();
  const durationMinutes =
    typeof options?.durationMinutes === 'number' && options.durationMinutes > 0
      ? Math.round(options.durationMinutes)
      : Math.max(1, getDefaultDurationMinutesForPlan(safePlanId));
  const expiresAtMs =
    accessType === 'all-movies' ? calculateTwoMonthExpiryMs(now) : now + durationMinutes * 60_000;
  const record: SubscriptionRecord = {
    id: subId,
    userId: user.uid,
    userEmail: user.email || '',
    planId: safePlanId,
    planLabel: planLabel.slice(0, 80),
    amountUgx: resolvedAmount,
    ...(options?.phoneNumber ? { phoneNumber: sanitizeSubscriptionPhoneNumber(options.phoneNumber) } : {}),
    ...(options?.movieId ? { movieId: options.movieId } : {}),
    ...(options?.movieTitle ? { movieTitle: options.movieTitle.slice(0, 120) } : {}),
    expiresAtMs,
    status: 'active',
    createdAt: createTimestamp(now),
    updatedAt: createTimestamp(now),
  };

  await ensureUserProfile(user);
  const existing = readSubscriptions().filter((s) => s.id !== subId);
  writeLocalJson(KEYS.subscriptions, [record, ...existing]);
  recomputeUserPassFromSubscriptions(user.uid);
  const updated = readUsersMap()[user.uid];
  return {
    subId,
    planId: safePlanId,
    planLabel: record.planLabel,
    accessType,
    amountUgx: resolvedAmount,
    expiresAtMs,
    movieId: record.movieId,
    movieTitle: record.movieTitle,
    isSubscribed: Boolean(updated?.isSubscribed),
    activePlanId: updated?.activePlanId || safePlanId,
    activePlanLabel: updated?.activePlanLabel || record.planLabel,
    passExpiresAtMs: updated?.passExpiresAtMs || expiresAtMs,
    musicUploadExpiresAtMs: updated?.musicUploadExpiresAtMs,
    unlockedMovies: updated?.unlockedMovies || [],
    subscriptionRecord: record,
  };
}

export async function cancelUgandaSubscription(uid: string) {
  const subs = readSubscriptions().map((s) =>
    s.userId === uid && s.status === 'active'
      ? { ...s, status: 'revoked' as const, updatedAt: createTimestamp() }
      : s
  );
  writeLocalJson(KEYS.subscriptions, subs);
  recomputeUserPassFromSubscriptions(uid);
}

export async function seedDefaultCatalog() {
  const existing = readCatalog();
  if (existing.length > 0) return;
  writeLocalJson(KEYS.catalog, getDefaultSnapshotCatalog());
}

async function putFullCatalogToServer(items: CatalogItem[], deletedIds?: string[]): Promise<void> {
  const authHeaders = await getApiAuthHeaders(false);
  if (!authHeaders.Authorization) {
    throw new Error('Admin sign-in is required to update the catalog.');
  }
  const res = await fetch('/api/catalog', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify(deletedIds ? { items, deletedIds } : { items }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Unable to update catalog (HTTP ${res.status}).`);
  }
}

export async function cleanupLegacyDefaultCatalog() {
  const retired = new Set(RETIRED_DEFAULT_CATALOG_IDS);
  const next = readCatalog().filter((item) => !retired.has(item.id));
  await putFullCatalogToServer(next, Array.from(retired));
  writeLocalJson(KEYS.catalog, next);
}

export async function leaveOnlyTheMechanicCatalog() {
  const existing = readCatalog();
  const next = existing.filter((item) => item.id.includes('mechanic'));
  const removed = existing.filter((item) => !item.id.includes('mechanic')).map((i) => i.id);
  await putFullCatalogToServer(next, removed);
  writeLocalJson(KEYS.catalog, next);
}

export async function upsertCatalogItem(
  item: Omit<CatalogItem, 'id'> & { id?: string; clearAgentExclusive?: boolean },
  isEdit: boolean
) {
  const safePoster = sanitizePosterUrl(item.poster);
  if (!safePoster) {
    throw new Error('Upload a poster image or provide a valid poster URL.');
  }
  const list = readCatalog();
  const id =
    isEdit && item.id
      ? sanitizeId(item.id)
      : item.type === 'music'
      ? sanitizeId(`music-${Date.now().toString(36)}-${item.title.slice(0, 40)}`)
      : sanitizeId(item.title);
  const nextItem: CatalogItem = hydrateCatalogItem({
    ...item,
    id,
    poster: safePoster.slice(0, 500),
    streamUrl: sanitizeMediaUrl(item.streamUrl),
    downloadUrl: sanitizeMediaUrl(item.downloadUrl),
    createdAtMs: item.createdAtMs || Date.now(),
    agentExclusiveUntilMs: item.clearAgentExclusive ? undefined : item.agentExclusiveUntilMs,
    agentAutoTargets:
      item.agentAutoTargets && item.agentAutoTargets.length > 0
        ? item.agentAutoTargets
        : inferAgentAutoTargetsFromGenre(item.genre) || DEFAULT_AGENT_AUTO_TARGETS,
  });
  const authHeaders = await getApiAuthHeaders(false);
  if (!authHeaders.Authorization) {
    throw new Error('Admin sign-in is required to save catalog items.');
  }
  const res = await fetch('/api/catalog/item', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify({ item: nextItem }),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Unable to save catalog item (HTTP ${res.status}).`);
  }
  const idx = list.findIndex((entry) => entry.id === id);
  if (idx >= 0) {
    list[idx] = nextItem;
  } else {
    list.unshift(nextItem);
  }
  writeLocalJson(KEYS.catalog, list);
  return id;
}

export async function createMusicCatalogItem(input: {
  artist: string;
  title: string;
  audioUrl: string;
  artworkUrl: string;
  year: number;
  uploadedBy: string;
}): Promise<string> {
  const cleanTitle = input.title.trim().slice(0, 120);
  const cleanArtist = input.artist.trim().slice(0, 120);
  if (!cleanArtist) throw new Error('Enter the artist name.');
  if (!cleanTitle) throw new Error('Enter the song title.');
  const safeAudioUrl = validateAudioUrlInput(input.audioUrl);
  const safeArtworkUrl = sanitizePosterUrl(input.artworkUrl);
  if (!safeArtworkUrl) {
    throw new Error('Provide artwork (upload an image or paste an artwork link).');
  }
  const safeYear = Math.min(2100, Math.max(1900, Math.round(Number(input.year) || new Date().getFullYear())));
  const id = sanitizeId(`music-${Date.now().toString(36)}-${cleanTitle.slice(0, 36)}`);
  const entry: CatalogItem = {
    id,
    title: cleanTitle,
    artist: cleanArtist,
    uploadedBy: input.uploadedBy,
    year: safeYear,
    type: 'music',
    genre: 'Music',
    duration: 'Audio',
    rating: 'FREE',
    poster: safeArtworkUrl.slice(0, 500),
    cast: [cleanArtist.slice(0, 80)],
    synopsis: `${cleanTitle} by ${cleanArtist} (${safeYear})`.slice(0, 1000),
    streamUrl: safeAudioUrl,
    downloadUrl: safeAudioUrl,
    createdAtMs: Date.now(),
  };
  writeLocalJson(KEYS.catalog, [entry, ...readCatalog()]);
  return id;
}

export async function fetchServerAgentMovies(): Promise<CatalogItem[]> {
  try {
    const res = await fetch('/api/agent-movies', { cache: 'no-store' });
    if (!res.ok) return [];
    const data = (await res.json().catch(() => ({}))) as { movies?: Array<Record<string, unknown>> };
    return Array.isArray(data.movies) ? data.movies.map(hydrateCatalogItem) : [];
  } catch {
    return [];
  }
}

export async function deleteCatalogItem(id: string, _adminUid?: string) {
  const authHeaders = await getApiAuthHeaders(false);
  if (!authHeaders.Authorization) {
    throw new Error('Admin sign-in is required to delete catalog items.');
  }
  const res = await fetch(`/api/catalog/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders,
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Unable to delete catalog item (HTTP ${res.status}).`);
  }
  writeLocalJson(
    KEYS.catalog,
    readCatalog().filter((item) => item.id !== id)
  );
}

export function subscribeToAllUsers(
  onData: (users: UserProfile[]) => void,
  _onError?: (err: unknown) => void
): () => void {
  return subscribeLocalKey(KEYS.users, () => Object.values(readUsersMap()), onData);
}

export function subscribeToAllSubscriptions(
  onData: (subs: SubscriptionRecord[]) => void,
  _onError?: (err: unknown) => void
): () => void {
  return subscribeLocalKey(KEYS.subscriptions, readSubscriptions, onData);
}

export function subscribeToUserSubscriptions(
  uid: string,
  onData: (subs: SubscriptionRecord[]) => void,
  _onError?: (err: unknown) => void
): () => void {
  return subscribeLocalKey(
    KEYS.subscriptions,
    () => readSubscriptions().filter((s) => s.userId === uid),
    onData
  );
}

export async function adminSetUserRole(
  targetUser: UserProfile,
  newRole: 'user' | 'admin',
  _adminUid: string
) {
  if (isBootstrappedAdminEmail(targetUser.email) && newRole !== 'admin') {
    throw new Error('The owner account cannot be demoted.');
  }
  const users = readUsersMap();
  const admins = readAdminIds();
  if (newRole === 'admin') admins.add(targetUser.uid);
  else admins.delete(targetUser.uid);
  writeAdminIds(admins);
  if (users[targetUser.uid]) {
    users[targetUser.uid] = { ...users[targetUser.uid], role: newRole, updatedAt: createTimestamp() };
    writeUsersMap(users);
  }
}

export async function adminUpdateUserDisplayName(targetUser: UserProfile, displayName: string) {
  await updateUserDisplayName(targetUser.uid, displayName);
}

export async function syncExpiredUnlockedMovies(uid: string, nextUnlockedMovies: string[]): Promise<void> {
  const users = readUsersMap();
  if (!users[uid]) return;
  users[uid] = { ...users[uid], unlockedMovies: nextUnlockedMovies, updatedAt: createTimestamp() };
  writeUsersMap(users);
}

export async function adminClearUserUnlockedMovies(targetUser: UserProfile, pricingPlans?: PricingPlan[]) {
  const subs = readSubscriptions().map((s) =>
    s.userId === targetUser.uid && s.movieId && s.status === 'active'
      ? { ...s, status: 'revoked' as const, updatedAt: createTimestamp() }
      : s
  );
  writeLocalJson(KEYS.subscriptions, subs);
  recomputeUserPassFromSubscriptions(targetUser.uid, pricingPlans);
}

export async function adminGrantUserPass(
  targetUser: UserProfile,
  planId: UgandaPlanId | 'none',
  pricesOrPlan: Record<string, number> | PricingPlan = DEFAULT_UGANDA_PRICES,
  options?: {
    movieId?: string;
    movieTitle?: string;
    durationMinutes?: number;
    plan?: PricingPlan;
    pricingPlans?: PricingPlan[];
  }
) {
  if (planId === 'none') {
    await cancelUgandaSubscription(targetUser.uid);
    return;
  }
  const planObj =
    options?.plan ||
    (typeof pricesOrPlan === 'object' && 'id' in pricesOrPlan ? (pricesOrPlan as PricingPlan) : undefined);
  const priceMap =
    planObj ? { [planObj.id]: planObj.priceUgx } : (pricesOrPlan as Record<string, number>);
  const label = planObj
    ? formatUgandaPlanLabel(planObj, priceMap, options?.movieTitle)
    : formatUgandaPlanLabel(planId, priceMap, options?.movieTitle);
  const amount = planObj?.priceUgx ?? priceMap[planId] ?? DEFAULT_UGANDA_PRICES[planId] ?? 1000;
  const now = Date.now();
  const durationMinutes =
    options?.durationMinutes || planObj?.durationMinutes || getDefaultDurationMinutesForPlan(planId);
  const record: SubscriptionRecord = {
    id: sanitizeId(`sub-${targetUser.uid.slice(0, 8)}-${now}`),
    userId: targetUser.uid,
    userEmail: targetUser.email,
    planId,
    planLabel: label,
    amountUgx: amount,
    ...(options?.movieId ? { movieId: options.movieId } : {}),
    ...(options?.movieTitle ? { movieTitle: options.movieTitle } : {}),
    expiresAtMs: now + durationMinutes * 60_000,
    status: 'active',
    createdAt: createTimestamp(now),
    updatedAt: createTimestamp(now),
  };
  writeLocalJson(KEYS.subscriptions, [record, ...readSubscriptions()]);
  recomputeUserPassFromSubscriptions(targetUser.uid, options?.pricingPlans);
}

export async function adminRevokeUserMusicUploadPass(targetUser: UserProfile) {
  const users = readUsersMap();
  if (!users[targetUser.uid]) return;
  users[targetUser.uid] = { ...users[targetUser.uid], musicUploadExpiresAtMs: 0, updatedAt: createTimestamp() };
  writeUsersMap(users);
}

export async function adminUpdateSubscriptionStatus(
  sub: SubscriptionRecord,
  status: 'active' | 'paused' | 'revoked',
  pricingPlans?: PricingPlan[]
) {
  const list = readSubscriptions().map((s) =>
    s.id === sub.id ? { ...s, status, updatedAt: createTimestamp() } : s
  );
  writeLocalJson(KEYS.subscriptions, list);
  recomputeUserPassFromSubscriptions(sub.userId, pricingPlans);
}

export async function adminDeleteSubscription(
  subOrId: SubscriptionRecord | string,
  pricingPlans?: PricingPlan[]
) {
  const targetId = typeof subOrId === 'string' ? subOrId : subOrId.id;
  const existing = readSubscriptions();
  const target = existing.find((s) => s.id === targetId);
  writeLocalJson(
    KEYS.subscriptions,
    existing.filter((s) => s.id !== targetId)
  );
  if (target) recomputeUserPassFromSubscriptions(target.userId, pricingPlans);
}

export async function adminUpdateUserProfile(
  targetUser: UserProfile,
  updates: AdminUserProfileUpdateInput,
  _adminUid: string
): Promise<void> {
  const cleanName = updates.displayName.trim().slice(0, 100);
  if (!cleanName) throw new Error('Display name cannot be empty.');
  const users = readUsersMap();
  const prev = users[targetUser.uid] || targetUser;
  users[targetUser.uid] = {
    ...prev,
    displayName: cleanName,
    role: updates.role,
    isSubscribed: updates.isSubscribed,
    activePlanId: updates.activePlanId || 'none',
    activePlanLabel: updates.activePlanLabel || '',
    passExpiresAtMs: updates.passExpiresAtMs || 0,
    musicUploadExpiresAtMs: updates.musicUploadExpiresAtMs || 0,
    unlockedMovies: updates.unlockedMovies || [],
    watchlist: updates.clearWatchlist ? [] : prev.watchlist,
    downloads: updates.clearDownloads ? [] : prev.downloads,
    updatedAt: createTimestamp(),
  };
  writeUsersMap(users);
}

export async function adminDeleteUserProfile(targetUser: UserProfile): Promise<void> {
  if (isBootstrappedAdminEmail(targetUser.email)) {
    throw new Error('The owner account cannot be deleted.');
  }
  const users = readUsersMap();
  delete users[targetUser.uid];
  writeUsersMap(users);
  const admins = readAdminIds();
  admins.delete(targetUser.uid);
  writeAdminIds(admins);
}

export async function adminRepairUserPassFromSubscriptions(
  targetUser: UserProfile,
  pricingPlans?: PricingPlan[]
): Promise<void> {
  recomputeUserPassFromSubscriptions(targetUser.uid, pricingPlans);
}

export async function adminUpdateSubscription(
  sub: SubscriptionRecord,
  updates: AdminSubscriptionUpdateInput,
  pricingPlans?: PricingPlan[]
): Promise<void> {
  const list = readSubscriptions().map((s) =>
    s.id === sub.id
      ? {
          ...s,
          planId: sanitizePricingPlanId(updates.planId),
          planLabel: updates.planLabel.trim().slice(0, 80),
          amountUgx: updates.amountUgx,
          phoneNumber: updates.phoneNumber ? sanitizeSubscriptionPhoneNumber(updates.phoneNumber) : undefined,
          status: updates.status,
          expiresAtMs: updates.expiresAtMs,
          movieId: updates.movieId,
          movieTitle: updates.movieTitle,
          updatedAt: createTimestamp(),
        }
      : s
  );
  writeLocalJson(KEYS.subscriptions, list);
  recomputeUserPassFromSubscriptions(sub.userId, pricingPlans);
}

export async function adminCreateManualSubscription(input: {
  targetUser: UserProfile;
  planId: string;
  planLabel: string;
  amountUgx: number;
  phoneNumber?: string;
  status: 'active' | 'paused' | 'revoked';
  expiresAtMs?: number;
  movieId?: string;
  movieTitle?: string;
  pricingPlans?: PricingPlan[];
}): Promise<void> {
  const now = Date.now();
  const record: SubscriptionRecord = {
    id: sanitizeId(`sub-${input.targetUser.uid.slice(0, 8)}-${now}`),
    userId: input.targetUser.uid,
    userEmail: input.targetUser.email,
    planId: sanitizePricingPlanId(input.planId),
    planLabel: input.planLabel.trim().slice(0, 80),
    amountUgx: Math.max(1, Math.round(Number(input.amountUgx) || 1)),
    ...(input.phoneNumber ? { phoneNumber: sanitizeSubscriptionPhoneNumber(input.phoneNumber) } : {}),
    ...(input.movieId ? { movieId: input.movieId } : {}),
    ...(input.movieTitle ? { movieTitle: input.movieTitle } : {}),
    expiresAtMs: input.expiresAtMs,
    status: input.status,
    createdAt: createTimestamp(now),
    updatedAt: createTimestamp(now),
  };
  writeLocalJson(KEYS.subscriptions, [record, ...readSubscriptions()]);
  recomputeUserPassFromSubscriptions(input.targetUser.uid, input.pricingPlans);
}

function normalizeServerPricingPlans(raw: unknown): PricingPlan[] | null {
  if (!Array.isArray(raw)) return null;
  const cleaned: PricingPlan[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Partial<PricingPlan>;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const label = typeof item.label === 'string' ? item.label.trim() : '';
    const priceUgx = Number(item.priceUgx);
    if (!id || !label || !Number.isInteger(priceUgx) || priceUgx < 1) continue;
    const accessType: PlanAccessType =
      item.accessType === 'all-movies' ||
      item.accessType === 'per-movie' ||
      item.accessType === 'timed' ||
      item.accessType === 'music-upload'
        ? item.accessType
        : inferPlanAccessType(id);
    cleaned.push({
      id,
      label,
      priceUgx,
      subtitle: typeof item.subtitle === 'string' ? item.subtitle : '',
      accessType,
      ...(typeof item.durationMinutes === 'number' && Number.isInteger(item.durationMinutes) && item.durationMinutes >= 0
        ? { durationMinutes: item.durationMinutes }
        : {}),
      ...(typeof item.tag === 'string' && item.tag.trim() ? { tag: item.tag.trim() } : {}),
    });
  }
  return cleaned;
}

function parseFirestorePricingPlansDoc(
  rawData: Record<string, unknown> | undefined
): PricingPlan[] | null {
  if (!rawData || typeof rawData !== 'object') return null;
  if (Array.isArray(rawData.plans)) {
    const parsed = normalizeServerPricingPlans(rawData.plans);
    return parsed && parsed.length > 0 ? parsed : null;
  }
  const scalarPlans: PricingPlan[] = [];
  const legacyDefs: Array<{
    key: string;
    plan: Omit<PricingPlan, 'priceUgx'>;
  }> = [
    {
      key: 'thirtyMinsUgx',
      plan: {
        id: 'watch-4h',
        label: 'Watch Only (3h)',
        subtitle: 'Watch all movies & series for 3 hours (without downloading)',
        accessType: 'timed',
        durationMinutes: 180,
      },
    },
    {
      key: 'perMovieUgx',
      plan: {
        id: 'single-movie',
        label: 'Per Movie',
        subtitle: 'Watch & download 1 selected movie for 2 hours',
        accessType: 'per-movie',
        durationMinutes: 120,
      },
    },
    {
      key: 'allMoviesUgx',
      plan: {
        id: 'agent',
        label: DEFAULT_AGENT_PLAN.label,
        subtitle: DEFAULT_AGENT_PLAN.subtitle,
        accessType: DEFAULT_AGENT_PLAN.accessType,
        durationMinutes: DEFAULT_AGENT_PLAN.durationMinutes,
      },
    },
  ];
  for (const { key, plan } of legacyDefs) {
    const val = Number(rawData[key]);
    if (Number.isInteger(val) && val >= 1) {
      scalarPlans.push({ ...plan, priceUgx: val });
    }
  }
  return scalarPlans.length > 0 ? scalarPlans : null;
}

function serializePricingPlansForFirestore(plans: PricingPlan[]): Array<Record<string, unknown>> {
  return plans.map((plan) => {
    const clean: Record<string, unknown> = {
      id: plan.id.trim(),
      label: plan.label.trim().slice(0, 60),
      priceUgx: Math.round(Number(plan.priceUgx)),
      subtitle: (plan.subtitle || '').trim().slice(0, 160),
      accessType: plan.accessType,
    };
    if (
      typeof plan.durationMinutes === 'number' &&
      Number.isInteger(plan.durationMinutes) &&
      plan.durationMinutes >= 0
    ) {
      clean.durationMinutes = plan.durationMinutes;
    }
    if (typeof plan.tag === 'string' && plan.tag.trim()) {
      clean.tag = plan.tag.trim().slice(0, 24);
    }
    return clean;
  });
}

async function writePricingPlansToFirestoreClient(
  plans: PricingPlan[]
): Promise<{ ok: boolean; error?: string }> {
  if (!getCurrentFirebaseUser()) {
    return { ok: false, error: 'Sign in with your admin account to update Firestore.' };
  }
  try {
    const sanitized = serializePricingPlansForFirestore(plans);
    await setDoc(
      doc(db, 'settings', 'pricing'),
      {
        plans: sanitized,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to write pricing plans to Firestore.';
    return { ok: false, error: message };
  }
}

export async function fetchPricingPlansOnce(): Promise<{
  plans: PricingPlan[];
  requiresMigration: boolean;
}> {
  let serverPlans: PricingPlan[] | null = null;
  let serverUpdatedAtMs = 0;
  let serverHasSaved = false;

  if (typeof fetch !== 'undefined') {
    try {
      const authHeaders = await getApiAuthHeaders(false);
      const res = await fetch('/api/pricing-plans', {
        cache: 'no-store',
        headers: authHeaders.Authorization ? authHeaders : undefined,
      });
      if (res.ok) {
        const data = (await res.json()) as {
          hasSaved?: boolean;
          plans?: unknown;
          updatedAtMs?: number;
        };
        serverPlans = normalizeServerPricingPlans(data?.plans);
        serverHasSaved = Boolean(data?.hasSaved);
        serverUpdatedAtMs =
          typeof data?.updatedAtMs === 'number' && Number.isFinite(data.updatedAtMs)
            ? data.updatedAtMs
            : 0;
      }
    } catch {
      // Fall back to Firestore / cached local pricing when offline or unreachable
    }
  }

  try {
    const snap = await getDoc(doc(db, 'settings', 'pricing'));
    if (snap.exists()) {
      const raw = snap.data() as Record<string, unknown>;
      const fsPlans = parseFirestorePricingPlansDoc(raw);
      const fsUpdatedAtMs = toMillis(raw.updatedAt);
      if (fsPlans && (!serverHasSaved || fsUpdatedAtMs >= serverUpdatedAtMs)) {
        writeLocalJson(KEYS.pricing, fsPlans);
        return { plans: fsPlans, requiresMigration: !Array.isArray(raw.plans) };
      }
    }
  } catch {
    // Ignore Firestore read errors when unauthenticated or offline; use server/local cache
  }

  if (serverPlans && (serverHasSaved || serverPlans.length > 0)) {
    writeLocalJson(KEYS.pricing, serverPlans);
    return { plans: serverPlans, requiresMigration: false };
  }

  return { plans: readPricingPlansInternal(), requiresMigration: false };
}

export function subscribeToPricingPlans(
  onData: (plans: PricingPlan[]) => void,
  onError?: (err: unknown) => void,
  onMigrationNeeded?: (requiresMigration: boolean) => void
): () => void {
  onMigrationNeeded?.(false);
  const unsubLocal = subscribeLocalKey(KEYS.pricing, readPricingPlansInternal, onData);
  let unsubFirestore: (() => void) | null = null;
  try {
    unsubFirestore = onSnapshot(
      doc(db, 'settings', 'pricing'),
      (snap) => {
        if (!snap.exists()) return;
        const raw = snap.data() as Record<string, unknown>;
        const fsPlans = parseFirestorePricingPlansDoc(raw);
        if (!fsPlans || fsPlans.length === 0) return;
        onMigrationNeeded?.(!Array.isArray(raw.plans));
        writeLocalJson(KEYS.pricing, fsPlans);
        onData(fsPlans);
      },
      (err) => {
        onError?.(err);
      }
    );
  } catch (err) {
    onError?.(err);
  }
  return () => {
    unsubLocal();
    unsubFirestore?.();
  };
}

export function subscribeToPricing(
  onData: (prices: Record<string, number>) => void,
  _onError?: (err: unknown) => void
): () => void {
  return subscribeLocalKey(
    KEYS.pricing,
    () => pricingPlansToPriceMap(readPricingPlansInternal()),
    onData
  );
}

export function isFirestorePermissionDenied(error: unknown): boolean {
  if (!error) return false;
  const code = (error as { code?: unknown }).code;
  if (code === 'permission-denied' || code === 'PERMISSION_DENIED') return true;
  const message = error instanceof Error ? error.message : String(error);
  return /permission[_ -]?denied|missing or insufficient permissions/i.test(message);
}

export interface SavePricingPlansResult {
  plans: PricingPlan[];
  firestoreSynced: boolean;
  firestoreError?: string;
}

export async function adminSavePricingPlans(
  plans: PricingPlan[],
  _adminUid: string
): Promise<SavePricingPlansResult> {
  const authHeaders = await getApiAuthHeaders(false);
  if (!authHeaders.Authorization) {
    throw new Error('Admin sign-in is required to update pricing plans.');
  }
  const res = await fetch('/api/pricing-plans', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify({ plans }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    plans?: unknown;
    error?: string;
    firestoreSynced?: boolean;
    firestoreError?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Unable to save pricing plans (HTTP ${res.status}).`);
  }
  const savedPlans = normalizeServerPricingPlans(data.plans) ?? plans;
  writeLocalJson(KEYS.pricing, savedPlans);

  if (data.firestoreSynced) {
    return { plans: savedPlans, firestoreSynced: true };
  }

  // Fallback: write directly via the signed-in admin's Firebase client SDK session
  const clientSync = await writePricingPlansToFirestoreClient(savedPlans);
  if (clientSync.ok) {
    return { plans: savedPlans, firestoreSynced: true };
  }
  return {
    plans: savedPlans,
    firestoreSynced: false,
    firestoreError: clientSync.error || data.firestoreError || 'Firestore sync failed.',
  };
}

export async function adminUpdatePricing(prices: Record<string, number>, adminUid: string) {
  const next = readPricingPlansInternal().map((p) =>
    typeof prices[p.id] === 'number' && prices[p.id] > 0 ? { ...p, priceUgx: prices[p.id] } : p
  );
  await adminSavePricingPlans(next, adminUid);
}

export function subscribeToPaymentSettings(
  onData: (paymentBackendUrl: string) => void,
  _onError?: (err: unknown) => void
): () => void {
  return subscribeLocalKey(
    KEYS.paymentSettings,
    () => readLocalJson<string>(KEYS.paymentSettings, DEFAULT_PAYMENT_BACKEND_URL),
    onData
  );
}

export async function fetchPaymentSettingsOnce(): Promise<string> {
  if (typeof fetch !== 'undefined') {
    try {
      const res = await fetch('/api/payment-settings', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as { hasSaved?: boolean; paymentBackendUrl?: string };
        if (data.hasSaved) {
          const clean =
            sanitizeHttpsBackendUrl(data.paymentBackendUrl || '') || DEFAULT_PAYMENT_BACKEND_URL;
          writeLocalJson(KEYS.paymentSettings, clean);
          return clean;
        }
      }
    } catch {
      // Fall back to local cache when offline
    }
  }
  return readLocalJson<string>(KEYS.paymentSettings, DEFAULT_PAYMENT_BACKEND_URL);
}

export async function fetchSiteAppearanceOnce(): Promise<SiteAppearanceSettings> {
  if (typeof fetch !== 'undefined') {
    try {
      const res = await fetch('/api/site-appearance', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as {
          hasSaved?: boolean;
          settings?: Partial<SiteAppearanceSettings> | null;
        };
        if (data.hasSaved && data.settings && typeof data.settings === 'object') {
          const sanitized = sanitizeSiteAppearance(data.settings);
          writeLocalJson(KEYS.appearance, sanitized);
          return sanitized;
        }
      }
    } catch {
      // Fall back to local cache when offline
    }
  }
  return readAppearanceInternal();
}

export function subscribeToSiteAppearance(
  onData: (settings: SiteAppearanceSettings) => void,
  _onError?: (err: unknown) => void
): () => void {
  return subscribeLocalKey(KEYS.appearance, readAppearanceInternal, onData);
}

export async function adminUpdateSiteAppearance(
  settings: SiteAppearanceSettings,
  _adminUid: string
) {
  const sanitized = sanitizeSiteAppearance(settings);
  const authHeaders = await getApiAuthHeaders(false);
  if (!authHeaders.Authorization) {
    throw new Error('Admin sign-in is required to update site appearance.');
  }
  const res = await fetch('/api/site-appearance', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify({ settings: sanitized }),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Unable to save site appearance (HTTP ${res.status}).`);
  }
  writeLocalJson(KEYS.appearance, sanitized);
}

export async function adminSavePosterOrder(
  posterOrderIds: string[],
  adminUid: string,
  fallbackAppearance: SiteAppearanceSettings
): Promise<string[]> {
  const clean = sanitizePosterOrderIds(posterOrderIds);
  const current = readAppearanceInternal() || fallbackAppearance;
  await adminUpdateSiteAppearance({ ...current, posterOrderIds: clean }, adminUid);
  return clean;
}

export async function adminUpdatePaymentSettings(paymentBackendUrl: string, _adminUid: string) {
  const clean = sanitizeHttpsBackendUrl(paymentBackendUrl) || DEFAULT_PAYMENT_BACKEND_URL;
  const authHeaders = await getApiAuthHeaders(false);
  if (!authHeaders.Authorization) {
    throw new Error('Admin sign-in is required to update payment settings.');
  }
  const res = await fetch('/api/payment-settings', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify({ paymentBackendUrl: clean }),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Unable to save payment settings (HTTP ${res.status}).`);
  }
  writeLocalJson(KEYS.paymentSettings, clean);
}

async function fetchAdminApiWithRetry(
  url: string,
  init: Omit<RequestInit, 'headers'> & { headers?: Record<string, string> },
  unauthenticatedMessage: string
): Promise<Response> {
  if (!getCurrentFirebaseUser()) throw new Error(unauthenticatedMessage);
  const send = async (forceRefresh: boolean) => {
    const authHeaders = await getApiAuthHeaders(forceRefresh);
    return fetch(url, {
      ...init,
      headers: {
        ...(init.headers || {}),
        ...authHeaders,
      },
    });
  };
  const first = await send(false);
  if (first.status !== 401) return first;
  return send(true);
}

export async function fetchPesapalCredentialStatus(): Promise<PesapalCredentialStatus> {
  const response = await fetchAdminApiWithRetry(
    '/api/admin/pesapal/credentials',
    {},
    'Log in as an admin to manage Pesapal credentials.'
  );
  const data = (await response.json().catch(() => ({}))) as Partial<PesapalCredentialStatus> & {
    error?: string;
  };
  if (!response.ok) throw new Error(data.error || 'Unable to check Pesapal credential status.');
  return {
    configured: Boolean(data.configured),
    source: data.source === 'admin' || data.source === 'environment' ? data.source : 'none',
  };
}

export async function savePesapalCredentials(
  consumerKey: string,
  consumerSecret: string
): Promise<PesapalCredentialStatus> {
  const response = await fetchAdminApiWithRetry(
    '/api/admin/pesapal/credentials',
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ consumerKey, consumerSecret }),
    },
    'Log in as an admin to save Pesapal credentials.'
  );
  const data = (await response.json().catch(() => ({}))) as Partial<PesapalCredentialStatus> & {
    error?: string;
  };
  if (!response.ok) throw new Error(data.error || 'Unable to save Pesapal credentials.');
  return {
    configured: Boolean(data.configured),
    source: data.source === 'admin' || data.source === 'environment' ? data.source : 'none',
  };
}

const DISALLOWED_VIDEO_FOR_MUSIC = ['.mp4', '.mov', '.webm', '.mkv', '.avi', '.m4v', '.flv', '.wmv', '.mpg', '.mpeg', '.3gp'];

export function validateAudioUrlInput(rawUrl: string): string {
  const safe = sanitizeMediaUrl(rawUrl);
  if (!safe) {
    throw new Error('Provide a valid audio link (https://..., /uploads/..., or /api/media/r2/...) or upload a song file.');
  }
  const cleanPath = safe.split('?')[0].split('#')[0].toLowerCase();
  if (DISALLOWED_VIDEO_FOR_MUSIC.some((ext) => cleanPath.endsWith(ext))) {
    throw new Error('Music is audio-only. Video links (.mp4, .mov, .webm, etc.) are not allowed.');
  }
  if (
    cleanPath.includes('youtube.com/') ||
    cleanPath.includes('youtu.be/') ||
    cleanPath.includes('vimeo.com/')
  ) {
    throw new Error('Music is audio-only. Paste a direct audio file link (.mp3, .wav, .m4a, .aac, .ogg, .flac) or upload an audio file.');
  }
  return safe;
}

export async function fetchR2CredentialAdminStatus(): Promise<R2CredentialAdminStatus> {
  const res = await fetchAdminApiWithRetry(
    '/api/admin/r2/credentials',
    {},
    'Log in as admin to check R2 settings.'
  );
  const data = (await res.json().catch(() => ({}))) as R2CredentialAdminStatus & { error?: string };
  if (!res.ok) throw new Error(data.error || 'Unable to check R2 credentials.');
  return data;
}

export async function saveR2AdminCredentials(credentials: {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  publicUrl?: string;
}): Promise<void> {
  const res = await fetchAdminApiWithRetry(
    '/api/admin/r2/credentials',
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(credentials),
    },
    'Log in as admin to save R2 credentials.'
  );
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error || 'Failed to save R2 credentials.');
}

export async function deleteR2AdminCredentials(): Promise<void> {
  const res = await fetchAdminApiWithRetry(
    '/api/admin/r2/credentials',
    { method: 'DELETE' },
    'Log in as admin to remove R2 credentials.'
  );
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error || 'Failed to remove R2 credentials.');
}

export async function fetchR2Status(): Promise<R2Status> {
  if (!getCurrentFirebaseUser()) {
    return { configured: false, bucket: null, hasPublicUrl: false, publicUrl: null };
  }
  try {
    const res = await fetchAdminApiWithRetry(
      '/api/admin/r2/status',
      {},
      'Log in as admin to check R2 status.'
    );
    if (!res.ok) return { configured: false, bucket: null, hasPublicUrl: false, publicUrl: null };
    return (await res.json()) as R2Status;
  } catch {
    return { configured: false, bucket: null, hasPublicUrl: false, publicUrl: null };
  }
}

async function uploadFileToServer(
  file: File,
  kind: 'video' | 'image' | 'audio',
  onProgress?: (percent: number) => void
): Promise<string> {
  const authHeaders = await getApiAuthHeaders(false);
  if (!authHeaders.Authorization) {
    throw new Error('Log in before uploading files.');
  }
  onProgress?.(20);
  const res = await fetch('/api/media/upload', {
    method: 'POST',
    headers: {
      ...authHeaders,
      'Content-Type': file.type || 'application/octet-stream',
      'X-Upload-Filename': encodeURIComponent(file.name),
      'X-Upload-Kind': kind,
    },
    body: file,
  });
  const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !data.url) {
    throw new Error(data.error || 'Upload failed. Configure Cloudflare R2 or paste a direct media URL.');
  }
  onProgress?.(100);
  return data.url;
}

export async function uploadAdminMediaFile(
  rawFile: File,
  kind: 'video' | 'image' | 'audio',
  onProgress?: (percent: number) => void,
  _options?: {
    preferredProvider?: 'auto' | 'r2' | 'firebase';
    onFallback?: (notice: string) => void;
  }
): Promise<string> {
  return uploadFileToServer(rawFile, kind, onProgress);
}

export async function uploadMusicMediaFile(
  rawFile: File,
  kind: 'audio' | 'image',
  onProgress?: (percent: number) => void,
  _options?: {
    isAdmin?: boolean;
    onFallback?: (notice: string) => void;
  }
): Promise<string> {
  return uploadFileToServer(rawFile, kind, onProgress);
}

export function subscribeToStorageAssets(
  onData: (assets: StorageAssetRecord[]) => void,
  _onError?: (err: unknown) => void
): () => void {
  return subscribeLocalKey(KEYS.storageAssets, readStorageAssets, onData);
}

export async function fetchR2StorageObjects(): Promise<StorageAssetRecord[]> {
  try {
    const res = await fetchAdminApiWithRetry(
      '/api/admin/r2/objects',
      {},
      'Log in as admin to view R2 objects.'
    );
    if (!res.ok) return [];
    const data = (await res.json().catch(() => ({}))) as { objects?: StorageAssetRecord[] };
    return Array.isArray(data.objects) ? data.objects : [];
  } catch {
    return [];
  }
}

export async function fetchServerStorageFiles(): Promise<StorageAssetRecord[]> {
  try {
    const res = await fetchAdminApiWithRetry(
      '/api/admin/storage/files',
      {},
      'Log in as admin to view uploaded files.'
    );
    if (!res.ok) return [];
    const data = (await res.json().catch(() => ({}))) as { files?: StorageAssetRecord[] };
    return Array.isArray(data.files) ? data.files : [];
  } catch {
    return [];
  }
}

export async function listFirebaseStorageObjects(): Promise<StorageAssetRecord[]> {
  return [];
}

export async function deleteStorageAsset(asset: StorageAssetRecord): Promise<void> {
  writeLocalJson(
    KEYS.storageAssets,
    readStorageAssets().filter((a) => a.id !== asset.id)
  );
  if (asset.provider === 'r2') {
    const res = await fetchAdminApiWithRetry(
      '/api/admin/r2/objects',
      {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: asset.path }),
      },
      'Log in as admin to delete R2 objects.'
    );
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error || 'Failed to delete R2 object.');
    }
  }
}

export async function submitAgentRegistration(
  user: User,
  input: SubmitAgentRegistrationInput,
  _options?: { hasActiveAgentSubscription?: boolean; isAdmin?: boolean }
): Promise<AgentRegistrationRecord> {
  const fullName = input.fullName.trim().slice(0, 120);
  const phone = input.phone.trim().slice(0, 32);
  const location = input.location.trim().slice(0, 160);
  if (!fullName || !phone || !location) {
    throw new Error('Full name, phone number, and location are required.');
  }
  const now = createTimestamp();
  const record: AgentRegistrationRecord = {
    id: sanitizeId(`agent-${user.uid.slice(0, 8)}-${Date.now()}`),
    userId: user.uid,
    userEmail: user.email || '',
    fullName,
    phone,
    location,
    businessName: (input.businessName || '').trim().slice(0, 120),
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };
  writeLocalJson(KEYS.agentRegistrations, [record, ...readAgentRegistrations()]);
  return record;
}

function hydrateServerAgentRegistration(raw: Record<string, unknown>): AgentRegistrationRecord {
  const createdMs = typeof raw.createdAtMs === 'number' ? raw.createdAtMs : toMillis(raw.createdAt);
  const updatedMs = typeof raw.updatedAtMs === 'number' ? raw.updatedAtMs : toMillis(raw.updatedAt);
  return {
    id: String(raw.id || ''),
    userId: String(raw.userId || ''),
    userEmail: String(raw.userEmail || ''),
    fullName: String(raw.fullName || ''),
    phone: String(raw.phone || ''),
    location: String(raw.location || ''),
    businessName: String(raw.businessName || ''),
    status: (raw.status === 'approved' || raw.status === 'rejected'
      ? raw.status
      : 'pending') as AgentRegistrationStatus,
    createdAt: hydrateTimestamp(createdMs || Date.now()),
    updatedAt: hydrateTimestamp(updatedMs || createdMs || Date.now()),
  };
}

export async function fetchServerAgentRegistrations(_user: User): Promise<AgentRegistrationRecord[]> {
  try {
    const authHeaders = await getApiAuthHeaders(false);
    if (!authHeaders.Authorization) return [];
    const res = await fetch('/api/agent-registrations', {
      method: 'GET',
      headers: authHeaders,
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const data = (await res.json().catch(() => ({}))) as {
      registrations?: Array<Record<string, unknown>>;
    };
    const list = Array.isArray(data.registrations)
      ? data.registrations.map(hydrateServerAgentRegistration).filter((r) => Boolean(r.id))
      : [];
    writeLocalJson(KEYS.agentRegistrations, list);
    return list;
  } catch {
    return readAgentRegistrations();
  }
}

export function subscribeToAgentRegistrations(
  onData: (registrations: AgentRegistrationRecord[]) => void,
  _onError?: (err: unknown) => void
): () => void {
  return subscribeLocalKey(KEYS.agentRegistrations, readAgentRegistrations, onData);
}

export async function adminUpdateAgentRegistrationStatus(
  registrationId: string,
  status: AgentRegistrationStatus
): Promise<void> {
  const res = await fetchAdminApiWithRetry(
    `/api/agent-registrations/${encodeURIComponent(registrationId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    },
    'Admin sign-in is required to update agent registrations.'
  );
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Unable to update registration (HTTP ${res.status}).`);
  }
  const next = readAgentRegistrations().map((r) =>
    r.id === registrationId ? { ...r, status, updatedAt: createTimestamp() } : r
  );
  writeLocalJson(KEYS.agentRegistrations, next);
}

export async function adminDeleteAgentRegistration(registrationId: string): Promise<void> {
  const res = await fetchAdminApiWithRetry(
    `/api/agent-registrations/${encodeURIComponent(registrationId)}`,
    { method: 'DELETE' },
    'Admin sign-in is required to delete agent registrations.'
  );
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Unable to delete registration (HTTP ${res.status}).`);
  }
  writeLocalJson(
    KEYS.agentRegistrations,
    readAgentRegistrations().filter((r) => r.id !== registrationId)
  );
}

export async function adminUpdateAgentRegistration(
  registrationId: string,
  updates: AdminAgentRegistrationInput
): Promise<void> {
  const payload = {
    fullName: updates.fullName.trim().slice(0, 120),
    phone: updates.phone.trim().slice(0, 32),
    location: updates.location.trim().slice(0, 160),
    businessName: (updates.businessName || '').trim().slice(0, 120),
    ...(updates.userEmail ? { userEmail: updates.userEmail.trim() } : {}),
    status: updates.status,
  };
  const res = await fetchAdminApiWithRetry(
    `/api/agent-registrations/${encodeURIComponent(registrationId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    'Admin sign-in is required to update agent registrations.'
  );
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Unable to update registration (HTTP ${res.status}).`);
  }
  const next = readAgentRegistrations().map((r) =>
    r.id === registrationId
      ? {
          ...r,
          ...payload,
          userEmail: payload.userEmail ?? r.userEmail,
          updatedAt: createTimestamp(),
        }
      : r
  );
  writeLocalJson(KEYS.agentRegistrations, next);
}

export async function adminCreateAgentRegistration(
  adminUid: string,
  adminEmail: string,
  input: AdminAgentRegistrationInput
): Promise<void> {
  const id = sanitizeId(`agent-${Date.now()}`);
  const payload = {
    userEmail: (input.userEmail || adminEmail).trim(),
    fullName: input.fullName.trim().slice(0, 120),
    phone: input.phone.trim().slice(0, 32),
    location: input.location.trim().slice(0, 160),
    businessName: (input.businessName || '').trim().slice(0, 120),
    status: input.status,
  };
  const res = await fetchAdminApiWithRetry(
    `/api/agent-registrations/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    'Admin sign-in is required to add agent registrations.'
  );
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Unable to add registration (HTTP ${res.status}).`);
  }
  const now = createTimestamp();
  const record: AgentRegistrationRecord = {
    id,
    userId: adminUid,
    ...payload,
    createdAt: now,
    updatedAt: now,
  };
  writeLocalJson(KEYS.agentRegistrations, [record, ...readAgentRegistrations()]);
}

export async function adminIndexStorageAssets(
  assets: StorageAssetRecord[],
  adminUid: string
): Promise<number> {
  const existing = readStorageAssets();
  const byId = new Map(existing.map((a) => [a.id, a]));
  let added = 0;
  for (const asset of assets) {
    if (!byId.has(asset.id)) {
      byId.set(asset.id, { ...asset, uploadedBy: adminUid, isIndexed: true, createdAt: createTimestamp() });
      added += 1;
    }
  }
  writeLocalJson(KEYS.storageAssets, Array.from(byId.values()));
  return added;
}

export async function adminClearExpiredAgentExclusives(items: CatalogItem[]): Promise<number> {
  const now = Date.now();
  let cleared = 0;
  const next = items.map((item) => {
    if (item.agentExclusiveUntilMs && item.agentExclusiveUntilMs <= now) {
      cleared += 1;
      const copy = { ...item };
      delete copy.agentExclusiveUntilMs;
      return copy;
    }
    return item;
  });
  if (cleared > 0) {
    await putFullCatalogToServer(next);
    writeLocalJson(KEYS.catalog, next);
  }
  return cleared;
}

export async function adminSyncServerAgentMoviesToFirestore(
  localCatalog: CatalogItem[]
): Promise<number> {
  const serverMovies = await fetchServerAgentMovies();
  if (!serverMovies.length) return 0;
  const byId = new Map(localCatalog.map((item) => [item.id, item]));
  let added = 0;
  for (const movie of serverMovies) {
    if (!byId.has(movie.id)) {
      byId.set(movie.id, {
        ...movie,
        agentExclusiveUntilMs: movie.agentExclusiveUntilMs || Date.now() + AGENT_EXCLUSIVE_WINDOW_MS,
      });
      added += 1;
    }
  }
  if (added > 0) {
    const next = Array.from(byId.values());
    await putFullCatalogToServer(next);
    writeLocalJson(KEYS.catalog, next);
  }
  return added;
}

export async function importMigrationSnapshot(_adminUid: string): Promise<MigrationImportResult> {
  const existing = readCatalog();
  const byId = new Map(existing.map((c) => [c.id, c]));
  let catalogCreated = 0;
  let catalogUpdated = 0;
  for (const raw of migrationSnapshot.catalog as Array<Record<string, unknown>>) {
    const item = hydrateCatalogItem(raw);
    if (byId.has(item.id)) catalogUpdated += 1;
    else catalogCreated += 1;
    byId.set(item.id, item);
  }
  writeLocalJson(KEYS.catalog, Array.from(byId.values()));
  let settingsImported = 0;
  const snapSettings = migrationSnapshot.settings as Record<string, unknown> | undefined;
  if (snapSettings?.appearance && typeof snapSettings.appearance === 'object') {
    writeLocalJson(KEYS.appearance, sanitizeSiteAppearance(snapSettings.appearance as Partial<SiteAppearanceSettings>));
    settingsImported += 1;
  }
  return { catalogCreated, catalogUpdated, settingsImported };
}
