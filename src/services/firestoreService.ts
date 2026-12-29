import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import {
  deleteObject,
  getDownloadURL,
  getMetadata,
  listAll,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import {
  type AgentReleaseTarget,
  CATALOG_ITEMS,
  CatalogItem,
  DEFAULT_KAMPALA_SONGS,
  Episode,
  RETIRED_DEFAULT_CATALOG_IDS,
} from '../data/catalog';
import { auth, db, handleFirestoreError, OperationType, storage } from '../firebase';
import firebaseConfig from '../../firebase-applet-config.json';
import migrationSnapshot from '../data/migrationSnapshot.json';
import {
  DEFAULT_SITE_APPEARANCE,
  type FeaturedSlideItem,
  type PromoAdItem,
  sanitizePosterOrderIds,
  sanitizeSiteAppearance,
  SiteAppearanceSettings,
} from '../data/siteAppearance';

export const BOOTSTRAPPED_ADMIN_EMAILS = [
  'wanluomovies@gmail.com',
  'rubangakenerobinson96@gmail.com',
] as const;

export const BOOTSTRAPPED_ADMIN_EMAIL = BOOTSTRAPPED_ADMIN_EMAILS[0];

export function isBootstrappedAdminEmail(email?: string | null): boolean {
  return BOOTSTRAPPED_ADMIN_EMAILS.includes(
    (email || '').trim().toLowerCase() as (typeof BOOTSTRAPPED_ADMIN_EMAILS)[number]
  );
}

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
  priceUgx: 10000,
  subtitle: 'Watch & download all movies & series for 3 days',
  accessType: 'timed',
  durationMinutes: 4320,
};

export const DEFAULT_PRICING_PLANS: PricingPlan[] = [
  {
    id: 'watch-4h',
    label: 'Watch Only (4h)',
    priceUgx: 1000,
    subtitle: 'Watch all movies & series for 4 hours (without downloading)',
    accessType: 'timed',
    durationMinutes: 240,
  },
  {
    id: 'single-movie',
    label: 'Per Movie',
    priceUgx: 3500,
    subtitle: 'Watch & download 1 selected movie for 1 day',
    accessType: 'per-movie',
    durationMinutes: 1440,
  },
  { ...DEFAULT_AGENT_PLAN },
];

export const DEFAULT_UGANDA_PRICES: Record<string, number> = {
  'watch-4h': 1000,
  'single-movie': 3500,
  agent: 10000,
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
  for (const plan of plans) {
    map[plan.id] = plan.priceUgx;
  }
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
  if (
    planId === 'watch-4h' ||
    planId === 'agent' ||
    planId === 'watch-1-week' ||
    planId === 'all-1-week' ||
    planId === '1-week' ||
    planId === '1-month'
  ) {
    return 'timed';
  }
  return 'timed';
}

export function getDefaultDurationMinutesForPlan(planId: string): number {
  if (planId === 'watch-4h') return 240;
  if (planId === 'single-movie' || planId === 'per-movie') return 1440;
  if (planId === 'watch-1-week' || planId === 'all-1-week' || planId === '1-week') return 10080;
  if (planId === '1-day') return 1440;
  if (planId === 'agent' || planId === '3-days') return 4320;
  if (planId === '1-month') return 43200;
  if (planId === '30-mins') return 30;
  return 240;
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
    'watch-4h': 'Watch Only (4h)',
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
    (planOrId === 'per-movie' ? 3500 : planOrId === 'agent' ? 10000 : 0);
  return price > 0 ? `${label} · ${price.toLocaleString()} UGX`.slice(0, 80) : label.slice(0, 80);
}

export const DEFAULT_PAYMENT_BACKEND_URL = 'https://pay.pesapal.com/v3';

export function sanitizeHttpsBackendUrl(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return '';
    }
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
  const normalized = normalizeGoogleDrivePosterUrl(raw);
  return sanitizeMediaUrl(normalized);
}

export function isExternalHttpUrl(raw?: string | null): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  return /^https?:\/\//i.test(trimmed);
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
  if (typeof window === 'undefined' || !url.trim()) {
    return false;
  }
  const firstTry = await loadSingleImageProbe(url, timeoutMs);
  if (firstTry) return true;

  const sep = url.includes('?') ? '&' : '?';
  const retryUrl = `${url}${sep}v=${Date.now()}`;
  return loadSingleImageProbe(retryUrl, Math.min(timeoutMs, 10000));
}

async function verifyUploadedImageAccessible(
  url: string,
  decodedInBrowser: boolean
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (typeof window === 'undefined') {
    return { ok: true };
  }
  const imgLoaded = await verifyImageUrlLoads(url, 14000);
  if (imgLoaded) {
    return { ok: true };
  }

  const isSameOrigin = url.startsWith('/') || url.startsWith(window.location.origin);
  if (!isSameOrigin) {
    return {
      ok: false,
      reason: 'Uploaded image could not be loaded from its external storage URL.',
    };
  }

  try {
    let probe = await fetch(url, { method: 'HEAD', cache: 'no-store' });
    if (probe.status === 405 || probe.status === 501) {
      probe = await fetch(url, {
        method: 'GET',
        headers: { Range: 'bytes=0-63' },
        cache: 'no-store',
      });
    }
    if (!probe.ok) {
      return {
        ok: false,
        reason: `Media storage returned HTTP ${probe.status} for the uploaded image. Please try again.`,
      };
    }
    const ct = (probe.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html')) {
      return {
        ok: false,
        reason: 'Media storage returned an HTML page instead of the uploaded image file.',
      };
    }
    if (ct.startsWith('image/') && decodedInBrowser) {
      return { ok: true };
    }
  } catch {
    // Fall through to generic failure message
  }

  return {
    ok: false,
    reason: 'Uploaded image could not be previewed from media storage. Please try again.',
  };
}

export async function resolvePosterFromUrl(rawUrl: string): Promise<{
  posterUrl: string;
  sourceType: 'image' | 'webpage';
  pageTitle?: string;
}> {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('Enter an image or webpage URL.');
  }
  const response = await fetchAdminApiWithRetry(
    '/api/admin/resolve-poster',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: trimmed }),
    },
    'Log in before resolving external poster links.'
  );
  const data = (await response.json().catch(() => ({}))) as {
    posterUrl?: string;
    sourceType?: 'image' | 'webpage';
    pageTitle?: string;
    error?: string;
  };
  if (!response.ok || !data.posterUrl) {
    throw new Error(data.error || 'Could not extract a poster image from that URL.');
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
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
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
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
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
  createdAt?: Timestamp | null;
  createdAtMs?: number;
  isIndexed?: boolean;
}

export interface R2Status {
  configured: boolean;
  bucket: string | null;
  hasPublicUrl: boolean;
  publicUrl: string | null;
}

function sanitizeId(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
  return cleaned || `item-${Date.now()}`;
}

function parseCatalogTimestampMs(raw: unknown): number | undefined {
  if (!raw) return undefined;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  if (typeof raw === 'object') {
    const ts = raw as { toMillis?: () => number; seconds?: number; _seconds?: number };
    if (typeof ts.toMillis === 'function') {
      const ms = ts.toMillis();
      return Number.isFinite(ms) ? ms : undefined;
    }
    const sec = typeof ts.seconds === 'number' ? ts.seconds : ts._seconds;
    if (typeof sec === 'number' && Number.isFinite(sec)) {
      return sec * 1000;
    }
  }
  return undefined;
}

function sanitizeAgentReleaseTargets(raw: unknown): AgentReleaseTarget[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const filtered = raw.filter(
    (entry): entry is AgentReleaseTarget =>
      entry === 'home' || entry === 'nigerian' || entry === 'action'
  );
  return filtered.length > 0 ? Array.from(new Set(filtered)) : undefined;
}

function mapCatalogData(docId: string, data: Record<string, unknown>): CatalogItem {
  const agentExclusiveUntilMs =
    typeof data.agentExclusiveUntilMs === 'number' &&
    Number.isFinite(data.agentExclusiveUntilMs) &&
    data.agentExclusiveUntilMs >= 0
      ? data.agentExclusiveUntilMs
      : undefined;
  const agentAutoTargets = sanitizeAgentReleaseTargets(data.agentAutoTargets);
  const isNew = typeof data.isNew === 'boolean' ? data.isNew : undefined;
  return {
    id: String(data.id ?? docId),
    title: String(data.title ?? ''),
    year: Number(data.year ?? 2026),
    type:
      data.type === 'series'
        ? 'series'
        : data.type === 'live-tv'
        ? 'live-tv'
        : data.type === 'music'
        ? 'music'
        : data.type === 'short'
        ? 'short'
        : 'movie',
    genre: String(data.genre ?? 'Action'),
    duration: String(data.duration ?? '1h 30m'),
    rating: String(data.rating ?? 'PG-13'),
    poster: String(data.poster ?? ''),
    cast: Array.isArray(data.cast) ? data.cast.map(String) : [],
    synopsis: String(data.synopsis ?? ''),
    artist: typeof data.artist === 'string' ? data.artist : undefined,
    uploadedBy: typeof data.uploadedBy === 'string' ? data.uploadedBy : undefined,
    streamUrl: typeof data.streamUrl === 'string' ? sanitizeMediaUrl(data.streamUrl) : undefined,
    downloadUrl:
      typeof data.downloadUrl === 'string' ? sanitizeMediaUrl(data.downloadUrl) : undefined,
    createdAtMs: parseCatalogTimestampMs(data.createdAt ?? data.createdAtMs),
    ...(typeof agentExclusiveUntilMs === 'number' ? { agentExclusiveUntilMs } : {}),
    ...(agentAutoTargets ? { agentAutoTargets } : {}),
    ...(typeof isNew === 'boolean' ? { isNew } : {}),
    episodes: Array.isArray(data.episodes)
      ? data.episodes.map((ep: Record<string, unknown>, idx: number): Episode => ({
          number: Number(ep.number ?? idx + 1),
          title: String(ep.title ?? `Episode ${idx + 1}`),
          duration: String(ep.duration ?? '45m'),
          synopsis: String(ep.synopsis ?? ''),
          streamUrl:
            typeof ep.streamUrl === 'string' ? sanitizeMediaUrl(ep.streamUrl) : undefined,
          downloadUrl:
            typeof ep.downloadUrl === 'string'
              ? sanitizeMediaUrl(ep.downloadUrl)
              : undefined,
        }))
      : undefined,
  };
}

function mapCatalogDoc(d: QueryDocumentSnapshot): CatalogItem {
  return mapCatalogData(d.id, d.data({ serverTimestamps: 'estimate' }) as Record<string, unknown>);
}

function decodeFirestoreRestValue(val: unknown): unknown {
  if (!val || typeof val !== 'object') return undefined;
  const v = val as Record<string, unknown>;
  if ('stringValue' in v) return String(v.stringValue ?? '');
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return String(v.timestampValue ?? '');
  if ('arrayValue' in v) {
    const values = (v.arrayValue as { values?: unknown[] } | undefined)?.values;
    return Array.isArray(values) ? values.map(decodeFirestoreRestValue) : [];
  }
  if ('mapValue' in v) {
    const fields = (v.mapValue as { fields?: Record<string, unknown> } | undefined)?.fields;
    return decodeFirestoreRestFields(fields);
  }
  return undefined;
}

function decodeFirestoreRestFields(fields?: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields || typeof fields !== 'object') return out;
  for (const [key, raw] of Object.entries(fields)) {
    const decoded = decodeFirestoreRestValue(raw);
    if (decoded !== undefined) {
      out[key] = decoded;
    }
  }
  return out;
}

function firestoreRestBaseUrl(): string {
  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${encodeURIComponent(dbId)}/documents`;
}

function firestoreRestDocUrl(docPath: string): string {
  const encodedPath = docPath
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
  const keyParam = firebaseConfig.apiKey
    ? `?key=${encodeURIComponent(firebaseConfig.apiKey)}`
    : '';
  return `${firestoreRestBaseUrl()}/${encodedPath}${keyParam}`;
}

async function fetchPublicFirestoreDocRest(docPath: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(firestoreRestDocUrl(docPath), {
      signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(6000) : undefined,
    });
    if (res.status === 404) return {};
    if (!res.ok) return null;
    const json = (await res.json()) as { fields?: Record<string, unknown> };
    return decodeFirestoreRestFields(json.fields);
  } catch {
    return null;
  }
}

async function fetchCatalogRest(): Promise<CatalogItem[] | null> {
  try {
    const keyParam = firebaseConfig.apiKey
      ? `?key=${encodeURIComponent(firebaseConfig.apiKey)}`
      : '';
    const res = await fetch(`${firestoreRestBaseUrl()}:runQuery${keyParam}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(6000) : undefined,
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'catalog' }],
          orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
          limit: 200,
        },
      }),
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{
      document?: { name?: string; fields?: Record<string, unknown> };
    }>;
    if (!Array.isArray(rows)) return null;
    return rows
      .map((row) => row.document)
      .filter((docEntry): docEntry is { name?: string; fields?: Record<string, unknown> } =>
        Boolean(docEntry && docEntry.name)
      )
      .map((entry) => {
        const nameParts = String(entry.name || '').split('/');
        const docId = nameParts[nameParts.length - 1] || '';
        return mapCatalogData(docId, decodeFirestoreRestFields(entry.fields));
      });
  } catch {
    return null;
  }
}

export async function fetchCatalogOnce(): Promise<CatalogItem[] | null> {
  const restItems = await fetchCatalogRest();
  if (restItems !== null) {
    return restItems;
  }
  const path = 'catalog';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(200));
    const snapshot = await getDocs(q);
    return snapshot.docs.map(mapCatalogDoc);
  } catch {
    return null;
  }
}

export function subscribeToCatalog(
  onData: (items: CatalogItem[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'catalog';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map(mapCatalogDoc));
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function ensureUserProfile(user: User): Promise<boolean> {
  const userPath = `users/${user.uid}`;
  const isAnonymousUser = Boolean(user.isAnonymous);
  const isBootstrapped = Boolean(
    !isAnonymousUser && user.emailVerified && isBootstrappedAdminEmail(user.email)
  );

  let isInAdminCollection = false;
  if (!isAnonymousUser) {
    try {
      const adminSnap = await getDoc(doc(db, 'admins', user.uid));
      isInAdminCollection = Boolean(adminSnap.exists());
    } catch {
      isInAdminCollection = false;
    }
  }

  const isVerifiedAdmin = Boolean(isBootstrapped || isInAdminCollection);
  const safeEmail = (user.email || 'user@calmaleng.net').trim().slice(0, 200);
  const safeDisplayName = (
    (user.displayName || '').trim() ||
    safeEmail.split('@')[0] ||
    'Member'
  ).slice(0, 100);

  try {
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);

    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        email: safeEmail,
        displayName: safeDisplayName,
        role: isVerifiedAdmin ? 'admin' : 'user',
        isSubscribed: false,
        activePlanId: 'none',
        activePlanLabel: '',
        watchlist: [],
        downloads: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return isVerifiedAdmin;
    }

    const existing = snap.data() as UserProfile;
    if (isVerifiedAdmin && existing.role !== 'admin') {
      const promotePatch: Record<string, unknown> = {
        role: 'admin',
        updatedAt: serverTimestamp(),
      };
      if (!Array.isArray(existing.watchlist)) promotePatch.watchlist = [];
      if (!Array.isArray(existing.downloads)) promotePatch.downloads = [];
      await updateDoc(userRef, promotePatch);
    }
    return isVerifiedAdmin;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export function subscribeToAdminStatus(
  user: User,
  onStatus: (isAdmin: boolean) => void
): () => void {
  if (user.isAnonymous) {
    onStatus(false);
    return () => {};
  }

  const isBootstrapped = Boolean(user.emailVerified && isBootstrappedAdminEmail(user.email));
  if (isBootstrapped) {
    onStatus(true);
    return () => {};
  }

  return onSnapshot(
    doc(db, 'admins', user.uid),
    (snap) => {
      onStatus(Boolean(snap.exists()));
    },
    () => {
      onStatus(false);
    }
  );
}

export function subscribeToUserProfile(
  uid: string,
  onData: (profile: UserProfile | null) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(snap.data() as UserProfile);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function updateUserDisplayName(uid: string, displayName: string) {
  const cleanName = displayName.trim().slice(0, 100);
  if (!cleanName) return;
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateUserWatchlist(uid: string, watchlist: string[]) {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      watchlist: watchlist.slice(0, 200),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateUserDownloads(uid: string, downloads: string[]) {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      downloads: downloads.slice(0, 200),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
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
      : DEFAULT_UGANDA_PRICES[safePlanId] ??
        (safePlanId === 'per-movie' ? 3500 : safePlanId === 'agent' ? 10000 : 1000);
  const rawMovieId = options?.movieId?.trim() || '';
  const safeMovieId = /^[a-zA-Z0-9_-]{1,128}$/.test(rawMovieId) ? rawMovieId : '';
  const safeMovieTitle = options?.movieTitle?.trim().slice(0, 120) || '';
  const safePhoneNumber = sanitizeSubscriptionPhoneNumber(options?.phoneNumber);
  const durationMinutes =
    accessType === 'timed'
      ? typeof options?.durationMinutes === 'number' && options.durationMinutes > 0
        ? Math.round(options.durationMinutes)
        : Math.max(1, getDefaultDurationMinutesForPlan(safePlanId))
      : typeof options?.durationMinutes === 'number' && options.durationMinutes >= 0
      ? Math.round(options.durationMinutes)
      : accessType === 'per-movie'
      ? getDefaultDurationMinutesForPlan(safePlanId)
      : 0;
  const rawExpiresAtMs = Math.round(
    accessType === 'timed'
      ? Date.now() + durationMinutes * 60 * 1000
      : accessType === 'per-movie' || accessType === 'all-movies'
      ? durationMinutes > 0
        ? Date.now() + durationMinutes * 60 * 1000
        : 0
      : accessType === 'music-upload'
      ? durationMinutes > 0
        ? Date.now() + durationMinutes * 60 * 1000
        : calculateTwoMonthExpiryMs()
      : 0
  );
  // Keep non-zero expiries safely under firestore.rules' 366-day server-time ceiling
  // even when device clocks run slightly ahead of Firestore server time.
  const maxAllowedExpiryMs = Date.now() + 365 * 24 * 60 * 60 * 1000;
  const expiresAtMs = rawExpiresAtMs > 0 ? Math.min(rawExpiresAtMs, maxAllowedExpiryMs) : 0;

  try {
    const subscriptionRef = doc(db, 'subscriptions', subId);
    const userRef = doc(db, 'users', user.uid);
    let existingUserSnap = await getDoc(userRef);
    if (!existingUserSnap.exists()) {
      await ensureUserProfile(user);
      existingUserSnap = await getDoc(userRef);
    }

    const userEmail = (
      (user.email && user.email.trim()) ||
      (existingUserSnap.exists() && typeof existingUserSnap.data().email === 'string'
        ? existingUserSnap.data().email.trim()
        : '') ||
      'member@calmaleng.net'
    ).slice(0, 200);
    let activationResult: ActivatedUgandaSubscriptionResult | undefined;

    await runTransaction(db, async (transaction) => {
      const existingSubscription = await transaction.get(subscriptionRef);
      const userSnap = await transaction.get(userRef);
      if (!userSnap.exists()) {
        throw new Error('User profile document is not ready yet.');
      }
      const userData = userSnap.data() as Partial<UserProfile>;
      const existingUnlocked = Array.isArray(userData.unlockedMovies)
        ? userData.unlockedMovies.filter(
            (id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 128
          )
        : [];

      const subRecord: SubscriptionRecord = {
        id: subId,
        userId: user.uid,
        userEmail,
        planId: safePlanId,
        planLabel: planLabel.slice(0, 80),
        amountUgx: resolvedAmount,
        status: 'active',
      };
      if (safePhoneNumber) {
        subRecord.phoneNumber = safePhoneNumber;
      }
      if (accessType === 'per-movie' && safeMovieId) {
        subRecord.movieId = safeMovieId;
        if (safeMovieTitle) subRecord.movieTitle = safeMovieTitle;
      }
      if (
        accessType === 'timed' ||
        accessType === 'music-upload' ||
        (accessType === 'per-movie' && expiresAtMs > 0)
      ) {
        subRecord.expiresAtMs = expiresAtMs;
      }

      if (!existingSubscription.exists()) {
        const subDoc: Record<string, unknown> = {
          id: subRecord.id,
          userId: subRecord.userId,
          userEmail: subRecord.userEmail,
          planId: subRecord.planId,
          planLabel: subRecord.planLabel,
          amountUgx: subRecord.amountUgx,
          status: subRecord.status,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (subRecord.phoneNumber) {
          subDoc.phoneNumber = subRecord.phoneNumber;
        }
        if (subRecord.movieId) {
          subDoc.movieId = subRecord.movieId;
          if (subRecord.movieTitle) subDoc.movieTitle = subRecord.movieTitle;
        }
        if (typeof subRecord.expiresAtMs === 'number') {
          subDoc.expiresAtMs = subRecord.expiresAtMs;
        }
        transaction.set(subscriptionRef, subDoc);
      }

      if (accessType === 'music-upload') {
        transaction.update(userRef, {
          musicUploadExpiresAtMs: expiresAtMs,
          updatedAt: serverTimestamp(),
        });
        activationResult = {
          subId,
          planId: safePlanId,
          planLabel: subRecord.planLabel,
          accessType,
          amountUgx: resolvedAmount,
          expiresAtMs,
          isSubscribed: Boolean(userData.isSubscribed),
          activePlanId: userData.activePlanId || 'none',
          activePlanLabel: userData.activePlanLabel || '',
          passExpiresAtMs:
            typeof userData.passExpiresAtMs === 'number' ? userData.passExpiresAtMs : 0,
          musicUploadExpiresAtMs: expiresAtMs,
          unlockedMovies: existingUnlocked,
          subscriptionRecord: subRecord,
        };
        return;
      }

      const nextUnlocked =
        accessType === 'per-movie' && safeMovieId
          ? Array.from(new Set([...existingUnlocked, safeMovieId])).slice(0, 200)
          : existingUnlocked;
      const hasExistingUnlimited =
        Boolean(userData.isSubscribed) &&
        Boolean(userData.activePlanId) &&
        userData.activePlanId !== 'none' &&
        userData.activePlanId !== 'per-movie' &&
        userData.activePlanId !== 'single-movie' &&
        userData.activePlanId !== 'music-upload' &&
        !(typeof userData.passExpiresAtMs === 'number' && userData.passExpiresAtMs > 0);
      const hasActiveTimed =
        Boolean(userData.isSubscribed) &&
        typeof userData.passExpiresAtMs === 'number' &&
        userData.passExpiresAtMs > Date.now();
      const preserveExistingPassMeta =
        accessType === 'per-movie' &&
        (hasExistingUnlimited || hasActiveTimed) &&
        Boolean(userData.activePlanId);
      const nextActivePlanId =
        preserveExistingPassMeta && userData.activePlanId
          ? userData.activePlanId
          : safePlanId;
      const nextPlanLabel =
        preserveExistingPassMeta && userData.activePlanLabel
          ? userData.activePlanLabel
          : planLabel.slice(0, 80);
      const nextExpiresAtMs =
        accessType === 'timed'
          ? expiresAtMs
          : accessType === 'all-movies'
          ? 0
          : typeof userData.passExpiresAtMs === 'number' && userData.passExpiresAtMs >= 0
          ? userData.passExpiresAtMs
          : 0;

      transaction.update(userRef, {
        isSubscribed: true,
        activePlanId: nextActivePlanId,
        activePlanLabel: nextPlanLabel,
        passExpiresAtMs: nextExpiresAtMs,
        unlockedMovies: nextUnlocked,
        updatedAt: serverTimestamp(),
      });

      activationResult = {
        subId,
        planId: safePlanId,
        planLabel: subRecord.planLabel,
        accessType,
        amountUgx: resolvedAmount,
        expiresAtMs,
        movieId: subRecord.movieId,
        movieTitle: subRecord.movieTitle,
        isSubscribed: true,
        activePlanId: nextActivePlanId,
        activePlanLabel: nextPlanLabel,
        passExpiresAtMs: nextExpiresAtMs,
        musicUploadExpiresAtMs:
          typeof userData.musicUploadExpiresAtMs === 'number'
            ? userData.musicUploadExpiresAtMs
            : undefined,
        unlockedMovies: nextUnlocked,
        subscriptionRecord: subRecord,
      };
    });

    return activationResult;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `subscriptions/${subId}`);
  }
}

export async function cancelUgandaSubscription(uid: string) {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      isSubscribed: false,
      activePlanId: 'none',
      activePlanLabel: '',
      passExpiresAtMs: 0,
      downloads: [],
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// --- Admin Management Operations ---

export async function seedDefaultCatalog() {
  const path = 'catalog';
  try {
    const existingSnap = await getDocs(collection(db, path));
    const existingIds = new Set(existingSnap.docs.map((d) => d.id));
    const batch = writeBatch(db);

    for (const item of CATALOG_ITEMS) {
      const docRef = doc(db, 'catalog', item.id);
      const baseFields: Record<string, unknown> = {
        title: item.title.slice(0, 120),
        year: item.year,
        type: item.type,
        genre: item.genre.slice(0, 40),
        duration: item.duration.slice(0, 40),
        rating: item.rating.slice(0, 20),
        poster: item.poster.slice(0, 500),
        cast: item.cast.slice(0, 20),
        synopsis: item.synopsis.slice(0, 1000),
        updatedAt: serverTimestamp(),
      };
      if (item.episodes && item.episodes.length > 0) {
        baseFields.episodes = item.episodes.slice(0, 50);
      }

      if (existingIds.has(item.id)) {
        batch.update(docRef, baseFields);
      } else {
        batch.set(docRef, {
          ...baseFields,
          id: item.id,
          createdAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function cleanupLegacyDefaultCatalog() {
  const path = 'catalog';
  try {
    const existingSnap = await getDocs(collection(db, path));
    const existingIds = new Set(existingSnap.docs.map((d) => d.id));
    const retiredSet = new Set(RETIRED_DEFAULT_CATALOG_IDS);
    const docsToDelete = existingSnap.docs.filter((d) => retiredSet.has(d.id));

    if (docsToDelete.length === 0) return;

    const batch = writeBatch(db);
    for (const d of docsToDelete) {
      batch.delete(d.ref);
    }

    const keeper = CATALOG_ITEMS[0];
    if (keeper && !existingIds.has(keeper.id)) {
      batch.set(doc(db, 'catalog', keeper.id), {
        id: keeper.id,
        title: keeper.title.slice(0, 120),
        year: keeper.year,
        type: keeper.type,
        genre: keeper.genre.slice(0, 40),
        duration: keeper.duration.slice(0, 40),
        rating: keeper.rating.slice(0, 20),
        poster: keeper.poster.slice(0, 500),
        cast: keeper.cast.slice(0, 20),
        synopsis: keeper.synopsis.slice(0, 1000),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function leaveOnlyTheMechanicCatalog() {
  const path = 'catalog';
  try {
    const existingSnap = await getDocs(collection(db, path));
    const existingIds = new Set(existingSnap.docs.map((d) => d.id));
    const keeper = CATALOG_ITEMS[0];
    const batch = writeBatch(db);

    for (const d of existingSnap.docs) {
      if (!keeper || d.id !== keeper.id) {
        batch.delete(d.ref);
      }
    }

    if (keeper && !existingIds.has(keeper.id)) {
      batch.set(doc(db, 'catalog', keeper.id), {
        id: keeper.id,
        title: keeper.title.slice(0, 120),
        year: keeper.year,
        type: keeper.type,
        genre: keeper.genre.slice(0, 40),
        duration: keeper.duration.slice(0, 40),
        rating: keeper.rating.slice(0, 20),
        poster: keeper.poster.slice(0, 500),
        cast: keeper.cast.slice(0, 20),
        synopsis: keeper.synopsis.slice(0, 1000),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function upsertCatalogItem(
  item: Omit<CatalogItem, 'id'> & { id?: string; clearAgentExclusive?: boolean },
  isEdit: boolean
) {
  const isMusic = item.type === 'music';
  const baseId =
    isEdit && item.id
      ? sanitizeId(item.id)
      : isMusic
      ? sanitizeId(`music-${Date.now().toString(36)}-${item.title.slice(0, 40)}`)
      : sanitizeId(item.title);
  let id = baseId;
  let docRef = doc(db, 'catalog', id);

  const safeStreamUrl = sanitizeMediaUrl(item.streamUrl);
  const safeDownloadUrl = sanitizeMediaUrl(item.downloadUrl);
  const safePoster = sanitizePosterUrl(item.poster);
  if (!safePoster) {
    throw new Error('Upload a poster image or provide a valid poster URL.');
  }
  if (safePoster.length > 500) {
    throw new Error('Poster URL must be 500 characters or fewer. Upload the poster file directly instead.');
  }

  const resolvedYear = Math.min(2100, Math.max(1900, Math.round(item.year || 2026)));
  const resolvedType =
    item.type === 'series'
      ? 'series'
      : item.type === 'live-tv'
      ? 'live-tv'
      : item.type === 'short'
      ? 'short'
      : isMusic
      ? 'music'
      : 'movie';
  const cleanTitle = (isMusic ? item.title.trim() : item.title.trim().toUpperCase()).slice(0, 120);
  if (!cleanTitle) {
    throw new Error('Title is required.');
  }
  const cleanGenre = (
    item.genre.trim() || (isMusic ? 'Music' : resolvedType === 'short' ? 'Shorts' : 'Action')
  ).slice(0, 40);
  const cleanDuration = (
    item.duration.trim() ||
    (resolvedType === 'series'
      ? 'Series'
      : resolvedType === 'live-tv'
      ? 'Live Stream'
      : resolvedType === 'short'
      ? 'Short'
      : isMusic
      ? 'Audio'
      : 'Full Movie')
  ).slice(0, 40);
  const cleanRating = (
    isMusic ? 'FREE' : item.rating.trim() || (resolvedType === 'live-tv' ? 'LIVE' : 'PG-13')
  ).slice(0, 20);
  const cleanArtist = (item.artist || item.cast[0] || 'Artist').trim().slice(0, 120);
  const cleanSynopsis = (
    item.synopsis.trim() ||
    (isMusic
      ? `${cleanTitle} by ${cleanArtist} (${resolvedYear})`
      : `${cleanTitle} (${resolvedYear}) · ${cleanGenre}`)
  ).slice(0, 1000);

  const resolvedExclusiveUntilMs =
    !isMusic &&
    !item.clearAgentExclusive &&
    typeof item.agentExclusiveUntilMs === 'number' &&
    Number.isFinite(item.agentExclusiveUntilMs) &&
    item.agentExclusiveUntilMs >= 0
      ? Math.round(item.agentExclusiveUntilMs)
      : undefined;
  const resolvedAutoTargets =
    !isMusic && !item.clearAgentExclusive
      ? sanitizeAgentReleaseTargets(item.agentAutoTargets)
      : undefined;

  const basePayload: Record<string, unknown> = {
    title: cleanTitle,
    year: resolvedYear,
    type: resolvedType,
    genre: cleanGenre,
    duration: cleanDuration,
    rating: cleanRating,
    poster: safePoster,
    cast: item.cast
      .map((c) => c.trim().slice(0, 80))
      .filter(Boolean)
      .slice(0, 20),
    synopsis: cleanSynopsis,
    streamUrl: safeStreamUrl,
    downloadUrl: safeDownloadUrl,
    updatedAt: serverTimestamp(),
  };

  if (isMusic) {
    basePayload.artist = cleanArtist;
    if (item.uploadedBy) {
      basePayload.uploadedBy = item.uploadedBy;
    } else if (auth.currentUser?.uid) {
      basePayload.uploadedBy = auth.currentUser.uid;
    }
  }

  if (resolvedType === 'series' && item.episodes) {
    basePayload.episodes = item.episodes.slice(0, 50).map((ep, idx) => ({
      number: Number(ep.number || idx + 1),
      title: String(ep.title || `Episode ${idx + 1}`).trim().slice(0, 120),
      duration: String(ep.duration || '45m').trim().slice(0, 40),
      synopsis: String(ep.synopsis || '').trim().slice(0, 500),
      streamUrl: sanitizeMediaUrl(ep.streamUrl),
      downloadUrl: sanitizeMediaUrl(ep.downloadUrl),
    }));
  } else if (isEdit) {
    basePayload.episodes = [];
  }

  const payload: Record<string, unknown> = { ...basePayload };
  if (typeof resolvedExclusiveUntilMs === 'number') {
    payload.agentExclusiveUntilMs = resolvedExclusiveUntilMs;
  }
  if (resolvedAutoTargets && resolvedAutoTargets.length > 0) {
    payload.agentAutoTargets = resolvedAutoTargets;
  }
  if (!isMusic && typeof item.isNew === 'boolean') {
    payload.isNew = item.isNew;
  }

  const shouldSyncServerAgentMovie =
    !isMusic &&
    !item.clearAgentExclusive &&
    (typeof resolvedExclusiveUntilMs === 'number' ||
      Boolean(resolvedAutoTargets && resolvedAutoTargets.length > 0));

  const syncToServerAgentMovies = async (resolvedId: string): Promise<boolean> => {
    const user = auth.currentUser;
    if (!user) return false;
    if (!shouldSyncServerAgentMovie) {
      if (isEdit && item.clearAgentExclusive) {
        try {
          const idToken = await user.getIdToken();
          await fetch(`/api/agent-movies/${encodeURIComponent(resolvedId)}`, {
            method: 'DELETE',
            headers: {
              Authorization: `Bearer ${idToken}`,
            },
          });
        } catch {
          // best effort
        }
      }
      return false;
    }
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/agent-movies', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          id: resolvedId,
          title: cleanTitle,
          year: resolvedYear,
          type: resolvedType,
          genre: cleanGenre,
          duration: cleanDuration,
          rating: cleanRating,
          poster: safePoster,
          cast: basePayload.cast,
          synopsis: cleanSynopsis,
          streamUrl: safeStreamUrl,
          downloadUrl: safeDownloadUrl,
          episodes: Array.isArray(basePayload.episodes) ? basePayload.episodes : undefined,
          agentExclusiveUntilMs: resolvedExclusiveUntilMs,
          agentAutoTargets: resolvedAutoTargets,
          ...(typeof item.isNew === 'boolean' ? { isNew: item.isNew } : {}),
        }),
      });
      return res.ok;
    } catch {
      return false;
    }
  };

  let existingSnap: Awaited<ReturnType<typeof getDoc>> | null = null;
  try {
    existingSnap = await getDoc(docRef);
    if (!isEdit && existingSnap.exists()) {
      id = sanitizeId(`${baseId.slice(0, 80)}-${Date.now().toString(36).slice(-4)}`);
      docRef = doc(db, 'catalog', id);
      existingSnap = await getDoc(docRef);
    }
  } catch {
    // Proceed with best-effort write below if initial read fails
  }

  const path = `catalog/${id}`;
  const serverSaved = await syncToServerAgentMovies(id);

  const writeToFirestore = async (fields: Record<string, unknown>) => {
    if (isEdit && existingSnap?.exists()) {
      const existingData = (existingSnap.data() ?? {}) as Record<string, unknown>;
      const repairPayload: Record<string, unknown> = { ...fields };
      if (!isMusic) {
        if ('artist' in existingData) repairPayload.artist = deleteField();
        if ('uploadedBy' in existingData) repairPayload.uploadedBy = deleteField();
      }
      if (item.clearAgentExclusive) {
        if ('agentExclusiveUntilMs' in existingData) {
          repairPayload.agentExclusiveUntilMs = deleteField();
        }
        if ('agentAutoTargets' in existingData) {
          repairPayload.agentAutoTargets = deleteField();
        }
      }
      if (!existingData.id) {
        repairPayload.id = id;
      }
      if (!existingData.createdAt) {
        repairPayload.createdAt = serverTimestamp();
      }
      await updateDoc(docRef, repairPayload);
    } else {
      await setDoc(docRef, {
        ...fields,
        id,
        createdAt: serverTimestamp(),
      });
    }
  };

  try {
    await writeToFirestore(payload);
    return path;
  } catch (error) {
    const errText = error instanceof Error ? error.message : String(error || '');
    const hasAgentFields =
      typeof resolvedExclusiveUntilMs === 'number' ||
      Boolean(resolvedAutoTargets && resolvedAutoTargets.length > 0);
    if (
      hasAgentFields &&
      (errText.includes('Missing or insufficient permissions') || errText.includes('permission-denied'))
    ) {
      try {
        await writeToFirestore(basePayload);
        return path;
      } catch (retryError) {
        if (serverSaved) return path;
        handleFirestoreError(retryError, isEdit ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    }
    if (serverSaved) {
      return path;
    }
    handleFirestoreError(error, isEdit ? OperationType.UPDATE : OperationType.CREATE, path);
  }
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
  const path = `catalog/${id}`;

  try {
    await setDoc(doc(db, 'catalog', id), {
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
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

const BUILTIN_DEFAULT_CATALOG_ID_SET = new Set<string>([
  ...DEFAULT_KAMPALA_SONGS.map((s) => s.id),
]);

export async function fetchServerAgentMovies(): Promise<CatalogItem[]> {
  try {
    const res = await fetch('/api/agent-movies');
    if (!res.ok) return [];
    const data = (await res.json().catch(() => ({}))) as {
      movies?: Array<Record<string, unknown>>;
    };
    if (!Array.isArray(data.movies)) return [];
    return data.movies
      .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
      .map((entry) => mapCatalogData(String(entry.id ?? ''), entry))
      .filter((item) => Boolean(item.id && item.title && item.poster));
  } catch {
    return [];
  }
}

export async function deleteCatalogItem(id: string, adminUid?: string) {
  const path = `catalog/${id}`;
  let serverDeleted = false;
  const user = auth.currentUser;
  if (user) {
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/agent-movies/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      });
      serverDeleted = res.ok;
    } catch {
      serverDeleted = false;
    }
  }

  try {
    await deleteDoc(doc(db, 'catalog', id));
    if (adminUid && BUILTIN_DEFAULT_CATALOG_ID_SET.has(id)) {
      const appearanceRef = doc(db, 'settings', 'appearance');
      const appearanceSnap = await getDoc(appearanceRef);
      const current = appearanceSnap.exists()
        ? sanitizeSiteAppearance(appearanceSnap.data())
        : DEFAULT_SITE_APPEARANCE;
      const nextDismissed = Array.from(
        new Set([...(current.dismissedDefaultCatalogIds ?? []), id])
      ).slice(0, 200);
      await adminUpdateSiteAppearance(
        {
          ...current,
          dismissedDefaultCatalogIds: nextDismissed,
        },
        adminUid
      );
    }
  } catch (error) {
    if (serverDeleted) return;
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeToAllUsers(
  onData: (users: UserProfile[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'users';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map((d) => d.data() as UserProfile));
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeToAllSubscriptions(
  onData: (subs: SubscriptionRecord[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'subscriptions';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(500));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map((d) => d.data() as SubscriptionRecord));
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeToUserSubscriptions(
  uid: string,
  onData: (subs: SubscriptionRecord[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'subscriptions';
  const q = query(collection(db, path), where('userId', '==', uid), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map((d) => d.data() as SubscriptionRecord));
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function adminSetUserRole(
  targetUser: UserProfile,
  newRole: 'user' | 'admin',
  adminUid: string
) {
  const path = `users/${targetUser.uid}`;
  if (isBootstrappedAdminEmail(targetUser.email) && newRole !== 'admin') {
    throw new Error('The owner account cannot be demoted.');
  }
  try {
    const adminRef = doc(db, 'admins', targetUser.uid);
    const adminSnap = await getDoc(adminRef);
    const rawEmail = (targetUser.email || '').trim();
    const safeEmail = rawEmail.length >= 3 ? rawEmail.slice(0, 200) : 'admin@wanluomovies.local';

    const userPatch: Record<string, unknown> = {
      role: newRole,
      updatedAt: serverTimestamp(),
    };
    if (!Array.isArray(targetUser.watchlist)) userPatch.watchlist = [];
    if (!Array.isArray(targetUser.downloads)) userPatch.downloads = [];

    const batch = writeBatch(db);
    batch.update(doc(db, 'users', targetUser.uid), userPatch);
    if (newRole === 'admin') {
      if (!adminSnap.exists()) {
        batch.set(adminRef, {
          uid: targetUser.uid,
          email: safeEmail,
          grantedBy: adminUid,
          createdAt: serverTimestamp(),
        });
      } else {
        batch.update(adminRef, {
          email: safeEmail,
          grantedBy: adminUid,
        });
      }
    } else if (adminSnap.exists()) {
      batch.delete(adminRef);
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminUpdateUserDisplayName(
  targetUser: UserProfile,
  displayName: string
) {
  const cleanName = displayName.trim().slice(0, 100);
  if (!cleanName) {
    throw new Error('Display name cannot be empty.');
  }
  const path = `users/${targetUser.uid}`;
  try {
    const userPatch: Record<string, unknown> = {
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    };
    if (!Array.isArray(targetUser.watchlist)) userPatch.watchlist = [];
    if (!Array.isArray(targetUser.downloads)) userPatch.downloads = [];
    await updateDoc(doc(db, 'users', targetUser.uid), userPatch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncExpiredUnlockedMovies(
  uid: string,
  nextUnlockedMovies: string[]
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const safeUnlocked = Array.from(
      new Set(
        nextUnlockedMovies
          .map((id) => id.trim())
          .filter((id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id))
      )
    ).slice(0, 200);
    await updateDoc(doc(db, 'users', uid), {
      unlockedMovies: safeUnlocked,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminClearUserUnlockedMovies(
  targetUser: UserProfile,
  pricingPlans?: PricingPlan[]
) {
  const path = `users/${targetUser.uid}`;
  const planAccessMap = buildPlanAccessTypeMap(pricingPlans);
  try {
    const userSubsSnap = await getDocs(
      query(collection(db, 'subscriptions'), where('userId', '==', targetUser.uid))
    );
    const batch = writeBatch(db);
    const userPatch: Record<string, unknown> = {
      unlockedMovies: [],
      updatedAt: serverTimestamp(),
    };
    if (!Array.isArray(targetUser.watchlist)) userPatch.watchlist = [];
    if (!Array.isArray(targetUser.downloads)) userPatch.downloads = [];
    if (
      targetUser.activePlanId &&
      inferPlanAccessType(targetUser.activePlanId, planAccessMap.get(targetUser.activePlanId)) ===
        'per-movie'
    ) {
      userPatch.isSubscribed = false;
      userPatch.activePlanId = 'none';
      userPatch.activePlanLabel = '';
      userPatch.passExpiresAtMs = 0;
    }
    batch.update(doc(db, 'users', targetUser.uid), userPatch);
    for (const subDoc of userSubsSnap.docs) {
      const data = subDoc.data();
      const subPlanId = String(data.planId || '');
      if (
        data.status === 'active' &&
        inferPlanAccessType(subPlanId, planAccessMap.get(subPlanId)) === 'per-movie'
      ) {
        batch.update(subDoc.ref, {
          status: 'revoked',
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function buildPlanAccessTypeMap(pricingPlans?: PricingPlan[]): Map<string, PlanAccessType> {
  const map = new Map<string, PlanAccessType>();
  if (!pricingPlans) return map;
  for (const plan of pricingPlans) {
    if (plan?.id && plan?.accessType) {
      map.set(plan.id, plan.accessType);
    }
  }
  return map;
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
  const path = `users/${targetUser.uid}`;
  const planAccessMap = buildPlanAccessTypeMap(options?.pricingPlans);
  try {
    const backfillPatch: Record<string, unknown> = {};
    if (!Array.isArray(targetUser.watchlist)) backfillPatch.watchlist = [];
    if (!Array.isArray(targetUser.downloads)) backfillPatch.downloads = [];

    if (planId === 'none') {
      const userSubsSnap = await getDocs(
        query(collection(db, 'subscriptions'), where('userId', '==', targetUser.uid))
      );
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', targetUser.uid), {
        ...backfillPatch,
        isSubscribed: false,
        activePlanId: 'none',
        activePlanLabel: '',
        passExpiresAtMs: 0,
        unlockedMovies: [],
        downloads: [],
        updatedAt: serverTimestamp(),
      });
      for (const subDoc of userSubsSnap.docs) {
        const data = subDoc.data();
        const subPlanId = String(data.planId || '');
        if (
          data.status === 'active' &&
          inferPlanAccessType(subPlanId, planAccessMap.get(subPlanId)) !== 'music-upload'
        ) {
          batch.update(subDoc.ref, {
            status: 'revoked',
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      return;
    }

    const resolvedPlan =
      options?.plan ??
      (typeof (pricesOrPlan as PricingPlan).accessType === 'string'
        ? (pricesOrPlan as PricingPlan)
        : undefined);
    const priceMap =
      resolvedPlan ? { [resolvedPlan.id]: resolvedPlan.priceUgx } : (pricesOrPlan as Record<string, number>);
    const safePlanId = sanitizePricingPlanId(planId);
    const accessType = inferPlanAccessType(safePlanId, resolvedPlan?.accessType);
    const amountUgx =
      resolvedPlan?.priceUgx ??
      priceMap[safePlanId] ??
      DEFAULT_UGANDA_PRICES[safePlanId] ??
      (safePlanId === 'per-movie' ? 3500 : safePlanId === 'agent' ? 10000 : 1000);
    const safeMovieId =
      options?.movieId && /^[a-zA-Z0-9_-]{1,128}$/.test(options.movieId.trim())
        ? options.movieId.trim()
        : '';
    const safeMovieTitle = options?.movieTitle?.trim().slice(0, 120) || '';
    const planLabel = resolvedPlan
      ? formatUgandaPlanLabel(resolvedPlan, priceMap, safeMovieTitle)
      : formatUgandaPlanLabel(safePlanId, priceMap, safeMovieTitle);
    const subId = sanitizeId(`admin-grant-${targetUser.uid.slice(0, 8)}-${Date.now()}`);
    const durationMinutes =
      typeof options?.durationMinutes === 'number' &&
      Number.isFinite(options.durationMinutes) &&
      options.durationMinutes >= 0
        ? Math.round(options.durationMinutes)
        : resolvedPlan?.durationMinutes !== undefined
        ? Math.max(0, Math.round(resolvedPlan.durationMinutes))
        : accessType === 'timed' || accessType === 'per-movie'
        ? getDefaultDurationMinutesForPlan(safePlanId)
        : 0;
    const rawExpiresAtMs =
      accessType === 'timed'
        ? Date.now() + durationMinutes * 60 * 1000
        : accessType === 'per-movie' || accessType === 'all-movies'
        ? durationMinutes > 0
          ? Date.now() + durationMinutes * 60 * 1000
          : 0
        : accessType === 'music-upload'
        ? durationMinutes > 0
          ? Date.now() + durationMinutes * 60 * 1000
          : calculateTwoMonthExpiryMs()
        : 0;
    const maxAllowedExpiryMs = Date.now() + 365 * 24 * 60 * 60 * 1000;
    const expiresAtMs = rawExpiresAtMs > 0 ? Math.min(rawExpiresAtMs, maxAllowedExpiryMs) : 0;
    const existingUnlocked = Array.isArray(targetUser.unlockedMovies)
      ? targetUser.unlockedMovies.filter(
          (id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 128
        )
      : [];
    const nextUnlocked =
      accessType === 'per-movie' && safeMovieId
        ? Array.from(new Set([...existingUnlocked, safeMovieId])).slice(0, 200)
        : existingUnlocked;

    const subPayload: Record<string, unknown> = {
      id: subId,
      userId: targetUser.uid,
      userEmail: targetUser.email,
      planId: safePlanId,
      planLabel,
      amountUgx,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (accessType === 'per-movie' && safeMovieId) {
      subPayload.movieId = safeMovieId;
      if (safeMovieTitle) subPayload.movieTitle = safeMovieTitle;
    }
    if (
      accessType === 'timed' ||
      accessType === 'music-upload' ||
      (accessType === 'per-movie' && expiresAtMs > 0)
    ) {
      subPayload.expiresAtMs = expiresAtMs;
    }

    const batch = writeBatch(db);
    batch.set(doc(db, 'subscriptions', subId), subPayload);
    if (accessType === 'music-upload') {
      batch.update(doc(db, 'users', targetUser.uid), {
        ...backfillPatch,
        musicUploadExpiresAtMs: expiresAtMs,
        updatedAt: serverTimestamp(),
      });
    } else {
      const hasExistingUnlimited =
        Boolean(targetUser.isSubscribed) &&
        Boolean(targetUser.activePlanId) &&
        targetUser.activePlanId !== 'none' &&
        targetUser.activePlanId !== 'per-movie' &&
        targetUser.activePlanId !== 'single-movie' &&
        targetUser.activePlanId !== 'music-upload' &&
        !(typeof targetUser.passExpiresAtMs === 'number' && targetUser.passExpiresAtMs > 0);
      const hasActiveTimed =
        Boolean(targetUser.isSubscribed) &&
        typeof targetUser.passExpiresAtMs === 'number' &&
        targetUser.passExpiresAtMs > Date.now();
      const preserveExistingPassMeta =
        accessType === 'per-movie' &&
        (hasExistingUnlimited || hasActiveTimed) &&
        Boolean(targetUser.activePlanId);
      const nextActivePlanId =
        preserveExistingPassMeta && targetUser.activePlanId
          ? targetUser.activePlanId
          : safePlanId;
      const nextActivePlanLabel =
        preserveExistingPassMeta && targetUser.activePlanLabel
          ? targetUser.activePlanLabel
          : planLabel;
      const nextPassExpiresAtMs =
        accessType === 'timed'
          ? Math.round(expiresAtMs)
          : accessType === 'all-movies'
          ? 0
          : typeof targetUser.passExpiresAtMs === 'number' &&
            Number.isFinite(targetUser.passExpiresAtMs) &&
            targetUser.passExpiresAtMs >= 0
          ? Math.round(targetUser.passExpiresAtMs)
          : 0;
      batch.update(doc(db, 'users', targetUser.uid), {
        ...backfillPatch,
        isSubscribed: true,
        activePlanId: nextActivePlanId,
        activePlanLabel: nextActivePlanLabel,
        passExpiresAtMs: nextPassExpiresAtMs,
        unlockedMovies: nextUnlocked,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function adminRevokeUserMusicUploadPass(targetUser: UserProfile) {
  const path = `users/${targetUser.uid}`;
  try {
    const userSubsSnap = await getDocs(
      query(collection(db, 'subscriptions'), where('userId', '==', targetUser.uid))
    );
    const backfillPatch: Record<string, unknown> = {};
    if (!Array.isArray(targetUser.watchlist)) backfillPatch.watchlist = [];
    if (!Array.isArray(targetUser.downloads)) backfillPatch.downloads = [];
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', targetUser.uid), {
      ...backfillPatch,
      musicUploadExpiresAtMs: 0,
      updatedAt: serverTimestamp(),
    });
    for (const subDoc of userSubsSnap.docs) {
      const data = subDoc.data();
      if (
        data.status === 'active' &&
        inferPlanAccessType(String(data.planId || '')) === 'music-upload'
      ) {
        batch.update(subDoc.ref, {
          status: 'revoked',
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminUpdateSubscriptionStatus(
  sub: SubscriptionRecord,
  status: 'active' | 'paused' | 'revoked',
  pricingPlans?: PricingPlan[]
) {
  const path = `subscriptions/${sub.id}`;
  const planAccessMap = buildPlanAccessTypeMap(pricingPlans);
  try {
    const userRef = doc(db, 'users', sub.userId);
    const [userSnap, userSubsSnap] = await Promise.all([
      getDoc(userRef),
      getDocs(query(collection(db, 'subscriptions'), where('userId', '==', sub.userId))),
    ]);

    const otherSubs = userSubsSnap.docs
      .filter((d) => d.id !== sub.id)
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          planId: String(data.planId ?? ''),
          planLabel: String(data.planLabel ?? ''),
          movieId: typeof data.movieId === 'string' ? data.movieId : undefined,
          expiresAtMs: typeof data.expiresAtMs === 'number' ? data.expiresAtMs : undefined,
          status:
            data.status === 'active' || data.status === 'paused'
              ? data.status
              : ('revoked' as const),
        };
      });

    const batch = writeBatch(db);
    batch.update(doc(db, 'subscriptions', sub.id), {
      status,
      updatedAt: serverTimestamp(),
    });

    const accessType = inferPlanAccessType(sub.planId, planAccessMap.get(sub.planId));
    if (accessType === 'music-upload') {
      const now = Date.now();
      const activeMusicExpiries = otherSubs
        .filter(
          (item) =>
            item.status === 'active' &&
            inferPlanAccessType(item.planId, planAccessMap.get(item.planId)) === 'music-upload'
        )
        .map((item) => (typeof item.expiresAtMs === 'number' ? item.expiresAtMs : 0))
        .filter((ms) => ms > now);
      const thisExpiry =
        status === 'active'
          ? typeof sub.expiresAtMs === 'number' && sub.expiresAtMs > now
            ? sub.expiresAtMs
            : calculateTwoMonthExpiryMs()
          : 0;
      const nextMusicExpiry = Math.max(0, thisExpiry, ...activeMusicExpiries);
      batch.update(userRef, {
        musicUploadExpiresAtMs: nextMusicExpiry,
        updatedAt: serverTimestamp(),
      });
    } else {
      const userData = userSnap.exists() ? (userSnap.data() as UserProfile) : null;
      const existingUnlocked = Array.isArray(userData?.unlockedMovies)
        ? userData.unlockedMovies.filter(
            (id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 128
          )
        : [];
      const unlockedSet = new Set(existingUnlocked);
      const now = Date.now();
      if (accessType === 'per-movie' && sub.movieId) {
        if (status === 'active') {
          unlockedSet.add(sub.movieId);
        } else {
          const stillCoveredByAnother = otherSubs.some(
            (item) =>
              item.status === 'active' &&
              inferPlanAccessType(item.planId, planAccessMap.get(item.planId)) === 'per-movie' &&
              item.movieId === sub.movieId &&
              (!item.expiresAtMs || item.expiresAtMs > now)
          );
          if (!stillCoveredByAnother) {
            unlockedSet.delete(sub.movieId);
          }
        }
      }
      const nextUnlocked = Array.from(unlockedSet).slice(0, 200);

      const remainingActiveWatchSubs = otherSubs.filter((item) => {
        if (item.status !== 'active') return false;
        const itemType = inferPlanAccessType(item.planId, planAccessMap.get(item.planId));
        if (itemType === 'music-upload') return false;
        if (
          (itemType === 'timed' || itemType === 'per-movie') &&
          typeof item.expiresAtMs === 'number' &&
          item.expiresAtMs > 0 &&
          item.expiresAtMs <= now
        ) {
          return false;
        }
        return true;
      });

      const userPatch: Record<string, unknown> = {
        unlockedMovies: nextUnlocked,
        updatedAt: serverTimestamp(),
      };

      if (status === 'active') {
        userPatch.isSubscribed = true;
        if (accessType === 'timed' || accessType === 'all-movies' || !userData?.isSubscribed || userData.activePlanId === 'none') {
          userPatch.activePlanId = sub.planId;
          userPatch.activePlanLabel = sub.planLabel;
          if (accessType === 'timed') {
            userPatch.passExpiresAtMs =
              typeof sub.expiresAtMs === 'number' && sub.expiresAtMs > now
                ? sub.expiresAtMs
                : now + getDefaultDurationMinutesForPlan(sub.planId) * 60 * 1000;
          } else {
            userPatch.passExpiresAtMs = 0;
          }
        }
      } else {
        const fallbackWatchSub =
          remainingActiveWatchSubs.find(
            (item) => inferPlanAccessType(item.planId, planAccessMap.get(item.planId)) === 'all-movies'
          ) ??
          remainingActiveWatchSubs.find(
            (item) => inferPlanAccessType(item.planId, planAccessMap.get(item.planId)) === 'timed'
          ) ??
          remainingActiveWatchSubs[0];

        if (fallbackWatchSub) {
          userPatch.isSubscribed = true;
          userPatch.activePlanId = fallbackWatchSub.planId;
          userPatch.activePlanLabel = fallbackWatchSub.planLabel;
          userPatch.passExpiresAtMs =
            inferPlanAccessType(fallbackWatchSub.planId, planAccessMap.get(fallbackWatchSub.planId)) === 'timed' &&
            typeof fallbackWatchSub.expiresAtMs === 'number'
              ? fallbackWatchSub.expiresAtMs
              : 0;
        } else if (nextUnlocked.length > 0) {
          userPatch.isSubscribed = true;
          userPatch.activePlanId = 'single-movie';
          userPatch.activePlanLabel = `${nextUnlocked.length} Unlocked Movie${nextUnlocked.length > 1 ? 's' : ''}`;
          userPatch.passExpiresAtMs = 0;
        } else {
          userPatch.isSubscribed = false;
          userPatch.activePlanId = 'none';
          userPatch.activePlanLabel = '';
          userPatch.passExpiresAtMs = 0;
        }
      }

      batch.update(userRef, userPatch);
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminDeleteSubscription(
  subOrId: SubscriptionRecord | string,
  pricingPlans?: PricingPlan[]
) {
  const subId = typeof subOrId === 'string' ? subOrId : subOrId.id;
  const path = `subscriptions/${subId}`;
  const planAccessMap = buildPlanAccessTypeMap(pricingPlans);
  try {
    const subRef = doc(db, 'subscriptions', subId);
    let sub: SubscriptionRecord | null = typeof subOrId === 'string' ? null : subOrId;
    if (!sub) {
      const snap = await getDoc(subRef);
      if (!snap.exists()) return;
      sub = snap.data() as SubscriptionRecord;
    }

    const userRef = doc(db, 'users', sub.userId);
    const [userSnap, userSubsSnap] = await Promise.all([
      getDoc(userRef),
      getDocs(query(collection(db, 'subscriptions'), where('userId', '==', sub.userId))),
    ]);

    const batch = writeBatch(db);
    batch.delete(subRef);

    if (userSnap.exists()) {
      const otherSubs = userSubsSnap.docs
        .filter((d) => d.id !== sub.id)
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            planId: String(data.planId ?? ''),
            planLabel: String(data.planLabel ?? ''),
            movieId: typeof data.movieId === 'string' ? data.movieId : undefined,
            expiresAtMs: typeof data.expiresAtMs === 'number' ? data.expiresAtMs : undefined,
            status:
              data.status === 'active' || data.status === 'paused'
                ? data.status
                : ('revoked' as const),
          };
        });

      const accessType = inferPlanAccessType(sub.planId, planAccessMap.get(sub.planId));
      const now = Date.now();
      if (accessType === 'music-upload') {
        const activeMusicExpiries = otherSubs
          .filter(
            (item) =>
              item.status === 'active' &&
              inferPlanAccessType(item.planId, planAccessMap.get(item.planId)) === 'music-upload'
          )
          .map((item) => (typeof item.expiresAtMs === 'number' ? item.expiresAtMs : 0))
          .filter((ms) => ms > now);
        const nextMusicExpiry = Math.max(0, ...activeMusicExpiries);
        batch.update(userRef, {
          musicUploadExpiresAtMs: nextMusicExpiry,
          updatedAt: serverTimestamp(),
        });
      } else {
        const userData = userSnap.data() as UserProfile;
        const existingUnlocked = Array.isArray(userData.unlockedMovies)
          ? userData.unlockedMovies.filter(
              (id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 128
            )
          : [];
        const unlockedSet = new Set(existingUnlocked);
        if (accessType === 'per-movie' && sub.movieId) {
          const stillCoveredByAnother = otherSubs.some(
            (item) =>
              item.status === 'active' &&
              inferPlanAccessType(item.planId, planAccessMap.get(item.planId)) === 'per-movie' &&
              item.movieId === sub.movieId &&
              (!item.expiresAtMs || item.expiresAtMs > now)
          );
          if (!stillCoveredByAnother) {
            unlockedSet.delete(sub.movieId);
          }
        }
        const nextUnlocked = Array.from(unlockedSet).slice(0, 200);
        const remainingActiveWatchSubs = otherSubs.filter((item) => {
          if (item.status !== 'active') return false;
          const itemType = inferPlanAccessType(item.planId, planAccessMap.get(item.planId));
          if (itemType === 'music-upload') return false;
          if (
            (itemType === 'timed' || itemType === 'per-movie') &&
            typeof item.expiresAtMs === 'number' &&
            item.expiresAtMs > 0 &&
            item.expiresAtMs <= now
          ) {
            return false;
          }
          return true;
        });

        const fallbackWatchSub =
          remainingActiveWatchSubs.find(
            (item) => inferPlanAccessType(item.planId, planAccessMap.get(item.planId)) === 'all-movies'
          ) ??
          remainingActiveWatchSubs.find(
            (item) => inferPlanAccessType(item.planId, planAccessMap.get(item.planId)) === 'timed'
          ) ??
          remainingActiveWatchSubs[0];

        const userPatch: Record<string, unknown> = {
          unlockedMovies: nextUnlocked,
          updatedAt: serverTimestamp(),
        };

        if (fallbackWatchSub) {
          userPatch.isSubscribed = true;
          userPatch.activePlanId = fallbackWatchSub.planId;
          userPatch.activePlanLabel = fallbackWatchSub.planLabel;
          userPatch.passExpiresAtMs =
            inferPlanAccessType(fallbackWatchSub.planId, planAccessMap.get(fallbackWatchSub.planId)) === 'timed' &&
            typeof fallbackWatchSub.expiresAtMs === 'number'
              ? fallbackWatchSub.expiresAtMs
              : 0;
        } else if (nextUnlocked.length > 0) {
          userPatch.isSubscribed = true;
          userPatch.activePlanId = 'single-movie';
          userPatch.activePlanLabel = `${nextUnlocked.length} Unlocked Movie${nextUnlocked.length > 1 ? 's' : ''}`;
          userPatch.passExpiresAtMs = 0;
        } else {
          userPatch.isSubscribed = false;
          userPatch.activePlanId = 'none';
          userPatch.activePlanLabel = '';
          userPatch.passExpiresAtMs = 0;
        }

        batch.update(userRef, userPatch);
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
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

export async function adminUpdateUserProfile(
  targetUser: UserProfile,
  updates: AdminUserProfileUpdateInput,
  adminUid: string
): Promise<void> {
  const path = `users/${targetUser.uid}`;
  const cleanName = updates.displayName.trim().slice(0, 100);
  if (!cleanName) {
    throw new Error('Display name cannot be empty.');
  }
  const safePlanId = updates.isSubscribed
    ? sanitizeId(updates.activePlanId || 'all-movies') || 'all-movies'
    : 'none';
  const safePlanLabel = updates.isSubscribed
    ? updates.activePlanLabel.trim().slice(0, 80) || safePlanId
    : '';
  const safePassExpiry =
    Number.isFinite(updates.passExpiresAtMs) && updates.passExpiresAtMs > 0
      ? Math.round(updates.passExpiresAtMs)
      : 0;
  const safeMusicExpiry =
    Number.isFinite(updates.musicUploadExpiresAtMs) && updates.musicUploadExpiresAtMs > 0
      ? Math.round(updates.musicUploadExpiresAtMs)
      : 0;
  const safeUnlocked = Array.from(
    new Set(
      updates.unlockedMovies
        .map((id) => id.trim())
        .filter((id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id))
    )
  ).slice(0, 200);

  try {
    const adminRef = doc(db, 'admins', targetUser.uid);
    const adminSnap = await getDoc(adminRef);
    const rawEmail = (targetUser.email || '').trim();
    const safeEmail = rawEmail.length >= 3 ? rawEmail.slice(0, 200) : 'admin@wanluomovies.local';

    const safeRole: 'user' | 'admin' = isBootstrappedAdminEmail(targetUser.email)
      ? 'admin'
      : updates.role;
    const roleChanged = safeRole !== targetUser.role;

    const userPatch: Record<string, unknown> = {
      displayName: cleanName,
      isSubscribed: Boolean(updates.isSubscribed),
      activePlanId: safePlanId,
      activePlanLabel: safePlanLabel,
      passExpiresAtMs: safePassExpiry,
      musicUploadExpiresAtMs: safeMusicExpiry,
      unlockedMovies: safeUnlocked,
      watchlist: updates.clearWatchlist
        ? []
        : Array.isArray(targetUser.watchlist)
        ? targetUser.watchlist.slice(0, 200)
        : [],
      downloads: updates.clearDownloads
        ? []
        : Array.isArray(targetUser.downloads)
        ? targetUser.downloads.slice(0, 200)
        : [],
      updatedAt: serverTimestamp(),
    };
    if (roleChanged) {
      userPatch.role = safeRole;
    }

    const batch = writeBatch(db);
    batch.update(doc(db, 'users', targetUser.uid), userPatch);

    if (roleChanged) {
      if (safeRole === 'admin') {
        if (!adminSnap.exists()) {
          batch.set(adminRef, {
            uid: targetUser.uid,
            email: safeEmail,
            grantedBy: adminUid,
            createdAt: serverTimestamp(),
          });
        } else {
          batch.update(adminRef, {
            email: safeEmail,
            grantedBy: adminUid,
          });
        }
      } else if (adminSnap.exists() && !isBootstrappedAdminEmail(targetUser.email)) {
        batch.delete(adminRef);
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminDeleteUserProfile(targetUser: UserProfile): Promise<void> {
  if (isBootstrappedAdminEmail(targetUser.email)) {
    throw new Error('The owner account cannot be deleted.');
  }
  const path = `users/${targetUser.uid}`;
  try {
    const adminRef = doc(db, 'admins', targetUser.uid);
    const adminSnap = await getDoc(adminRef);
    const batch = writeBatch(db);
    batch.delete(doc(db, 'users', targetUser.uid));
    if (adminSnap.exists()) {
      batch.delete(adminRef);
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function adminRepairUserPassFromSubscriptions(
  targetUser: UserProfile,
  pricingPlans?: PricingPlan[]
): Promise<void> {
  const path = `users/${targetUser.uid}`;
  const planAccessMap = buildPlanAccessTypeMap(pricingPlans);
  try {
    const userSubsSnap = await getDocs(
      query(collection(db, 'subscriptions'), where('userId', '==', targetUser.uid))
    );
    const now = Date.now();
    const subs = userSubsSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        planId: String(data.planId ?? ''),
        planLabel: String(data.planLabel ?? ''),
        movieId: typeof data.movieId === 'string' ? data.movieId : undefined,
        expiresAtMs: typeof data.expiresAtMs === 'number' ? data.expiresAtMs : undefined,
        status:
          data.status === 'active' || data.status === 'paused'
            ? data.status
            : ('revoked' as const),
      };
    });

    const activeMusicExpiries = subs
      .filter(
        (item) =>
          item.status === 'active' &&
          inferPlanAccessType(item.planId, planAccessMap.get(item.planId)) === 'music-upload'
      )
      .map((item) => (typeof item.expiresAtMs === 'number' ? item.expiresAtMs : 0))
      .filter((ms) => ms > now);
    const nextMusicExpiry = activeMusicExpiries.length > 0 ? Math.max(...activeMusicExpiries) : 0;

    const unlockedSet = new Set<string>();
    const activeWatchSubs = subs.filter((item) => {
      if (item.status !== 'active') return false;
      const itemType = inferPlanAccessType(item.planId, planAccessMap.get(item.planId));
      if (itemType === 'music-upload') return false;
      if (
        (itemType === 'timed' || itemType === 'per-movie') &&
        typeof item.expiresAtMs === 'number' &&
        item.expiresAtMs > 0 &&
        item.expiresAtMs <= now
      ) {
        return false;
      }
      if (itemType === 'per-movie' && item.movieId && /^[a-zA-Z0-9_-]{1,128}$/.test(item.movieId)) {
        unlockedSet.add(item.movieId);
      }
      return true;
    });

    const nextUnlocked = Array.from(unlockedSet).slice(0, 200);
    const bestWatchSub =
      activeWatchSubs.find(
        (item) => inferPlanAccessType(item.planId, planAccessMap.get(item.planId)) === 'all-movies'
      ) ??
      activeWatchSubs.find(
        (item) => inferPlanAccessType(item.planId, planAccessMap.get(item.planId)) === 'timed'
      ) ??
      activeWatchSubs[0];

    const userPatch: Record<string, unknown> = {
      musicUploadExpiresAtMs: nextMusicExpiry,
      unlockedMovies: nextUnlocked,
      watchlist: Array.isArray(targetUser.watchlist) ? targetUser.watchlist.slice(0, 200) : [],
      downloads: Array.isArray(targetUser.downloads) ? targetUser.downloads.slice(0, 200) : [],
      updatedAt: serverTimestamp(),
    };

    if (bestWatchSub) {
      userPatch.isSubscribed = true;
      userPatch.activePlanId = sanitizeId(bestWatchSub.planId) || 'all-movies';
      userPatch.activePlanLabel = bestWatchSub.planLabel.slice(0, 80);
      userPatch.passExpiresAtMs =
        inferPlanAccessType(bestWatchSub.planId, planAccessMap.get(bestWatchSub.planId)) === 'timed' &&
        typeof bestWatchSub.expiresAtMs === 'number' &&
        bestWatchSub.expiresAtMs > 0
          ? Math.round(bestWatchSub.expiresAtMs)
          : 0;
    } else if (nextUnlocked.length > 0) {
      userPatch.isSubscribed = true;
      userPatch.activePlanId = 'single-movie';
      userPatch.activePlanLabel = `${nextUnlocked.length} Unlocked Movie${nextUnlocked.length > 1 ? 's' : ''}`;
      userPatch.passExpiresAtMs = 0;
    } else {
      userPatch.isSubscribed = false;
      userPatch.activePlanId = 'none';
      userPatch.activePlanLabel = '';
      userPatch.passExpiresAtMs = 0;
    }

    await updateDoc(doc(db, 'users', targetUser.uid), userPatch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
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

export async function adminUpdateSubscription(
  sub: SubscriptionRecord,
  updates: AdminSubscriptionUpdateInput,
  pricingPlans?: PricingPlan[]
): Promise<void> {
  const path = `subscriptions/${sub.id}`;
  const planAccessMap = buildPlanAccessTypeMap(pricingPlans);
  const cleanPlanId = sanitizePricingPlanId(updates.planId);
  if (!cleanPlanId || cleanPlanId === 'none') {
    throw new Error('Select a valid pass plan.');
  }
  const cleanPlanLabel = updates.planLabel.trim().slice(0, 80);
  if (!cleanPlanLabel) {
    throw new Error('Plan label is required.');
  }
  const cleanAmount = Math.round(Number(updates.amountUgx));
  if (!Number.isFinite(cleanAmount) || cleanAmount < 1) {
    throw new Error('Amount must be at least 1 UGX.');
  }
  const cleanMovieId =
    updates.movieId && /^[a-zA-Z0-9_-]{1,128}$/.test(updates.movieId.trim())
      ? updates.movieId.trim()
      : '';
  const cleanMovieTitle = (updates.movieTitle || '').trim().slice(0, 120);
  const rawPhoneInput = typeof updates.phoneNumber === 'string' ? updates.phoneNumber.trim() : '';
  const cleanPhoneNumber = rawPhoneInput ? sanitizeSubscriptionPhoneNumber(rawPhoneInput) : undefined;
  if (rawPhoneInput && !cleanPhoneNumber) {
    throw new Error('Enter a valid mobile money phone number (7 to 32 digits/characters).');
  }
  const cleanExpiresAtMs =
    typeof updates.expiresAtMs === 'number' &&
    Number.isFinite(updates.expiresAtMs) &&
    updates.expiresAtMs > 0
      ? Math.round(updates.expiresAtMs)
      : undefined;

  try {
    const subRef = doc(db, 'subscriptions', sub.id);
    const userRef = doc(db, 'users', sub.userId);
    const [subSnap, userSnap, userSubsSnap] = await Promise.all([
      getDoc(subRef),
      getDoc(userRef),
      getDocs(query(collection(db, 'subscriptions'), where('userId', '==', sub.userId))),
    ]);
    const existingSubData = subSnap.exists() ? (subSnap.data() as Record<string, unknown>) : {};

    const subPatch: Record<string, unknown> = {
      planId: cleanPlanId,
      planLabel: cleanPlanLabel,
      amountUgx: cleanAmount,
      status: updates.status,
      updatedAt: serverTimestamp(),
    };

    if (updates.phoneNumber !== undefined) {
      if (cleanPhoneNumber) {
        subPatch.phoneNumber = cleanPhoneNumber;
      } else if ('phoneNumber' in existingSubData) {
        subPatch.phoneNumber = deleteField();
      }
    }

    if (cleanMovieId) {
      subPatch.movieId = cleanMovieId;
      if (cleanMovieTitle) {
        subPatch.movieTitle = cleanMovieTitle;
      } else if ('movieTitle' in existingSubData) {
        subPatch.movieTitle = deleteField();
      }
    } else {
      if ('movieId' in existingSubData) subPatch.movieId = deleteField();
      if ('movieTitle' in existingSubData) subPatch.movieTitle = deleteField();
    }

    if (typeof cleanExpiresAtMs === 'number') {
      subPatch.expiresAtMs = cleanExpiresAtMs;
    } else if ('expiresAtMs' in existingSubData) {
      subPatch.expiresAtMs = deleteField();
    }

    const batch = writeBatch(db);
    batch.update(subRef, subPatch);

    if (userSnap.exists()) {
      const userData = userSnap.data() as UserProfile;
      const now = Date.now();
      const mergedSubs = [
        ...userSubsSnap.docs
          .filter((d) => d.id !== sub.id)
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              planId: String(data.planId ?? ''),
              planLabel: String(data.planLabel ?? ''),
              movieId: typeof data.movieId === 'string' ? data.movieId : undefined,
              expiresAtMs: typeof data.expiresAtMs === 'number' ? data.expiresAtMs : undefined,
              status:
                data.status === 'active' || data.status === 'paused'
                  ? data.status
                  : ('revoked' as const),
            };
          }),
        {
          id: sub.id,
          planId: cleanPlanId,
          planLabel: cleanPlanLabel,
          movieId: cleanMovieId || undefined,
          expiresAtMs: cleanExpiresAtMs,
          status: updates.status,
        },
      ];

      const activeMusicExpiries = mergedSubs
        .filter(
          (item) =>
            item.status === 'active' &&
            inferPlanAccessType(item.planId, planAccessMap.get(item.planId)) === 'music-upload'
        )
        .map((item) => (typeof item.expiresAtMs === 'number' ? item.expiresAtMs : 0))
        .filter((ms) => ms > now);
      const nextMusicExpiry = activeMusicExpiries.length > 0 ? Math.max(...activeMusicExpiries) : 0;

      const trackedPerMovieIds = new Set<string>();
      for (const item of mergedSubs) {
        if (
          inferPlanAccessType(item.planId, planAccessMap.get(item.planId)) === 'per-movie' &&
          item.movieId
        ) {
          trackedPerMovieIds.add(item.movieId);
        }
      }
      const unlockedSet = new Set<string>(
        Array.isArray(userData.unlockedMovies)
          ? userData.unlockedMovies.filter(
              (id): id is string =>
                typeof id === 'string' &&
                id.length > 0 &&
                id.length <= 128 &&
                !trackedPerMovieIds.has(id)
            )
          : []
      );
      for (const item of mergedSubs) {
        if (
          item.status === 'active' &&
          inferPlanAccessType(item.planId, planAccessMap.get(item.planId)) === 'per-movie' &&
          item.movieId &&
          (!item.expiresAtMs || item.expiresAtMs > now)
        ) {
          unlockedSet.add(item.movieId);
        }
      }
      const nextUnlocked = Array.from(unlockedSet).slice(0, 200);

      const activeWatchSubs = mergedSubs.filter((item) => {
        if (item.status !== 'active') return false;
        const itemType = inferPlanAccessType(item.planId, planAccessMap.get(item.planId));
        if (itemType === 'music-upload') return false;
        if (
          (itemType === 'timed' || itemType === 'per-movie') &&
          typeof item.expiresAtMs === 'number' &&
          item.expiresAtMs > 0 &&
          item.expiresAtMs <= now
        ) {
          return false;
        }
        return true;
      });

      const bestWatchSub =
        activeWatchSubs.find(
          (item) => inferPlanAccessType(item.planId, planAccessMap.get(item.planId)) === 'all-movies'
        ) ??
        activeWatchSubs.find(
          (item) => inferPlanAccessType(item.planId, planAccessMap.get(item.planId)) === 'timed'
        ) ??
        activeWatchSubs[0];

      const userPatch: Record<string, unknown> = {
        musicUploadExpiresAtMs: nextMusicExpiry,
        unlockedMovies: nextUnlocked,
        watchlist: Array.isArray(userData.watchlist) ? userData.watchlist.slice(0, 200) : [],
        downloads: Array.isArray(userData.downloads) ? userData.downloads.slice(0, 200) : [],
        updatedAt: serverTimestamp(),
      };

      if (bestWatchSub) {
        userPatch.isSubscribed = true;
        userPatch.activePlanId = sanitizeId(bestWatchSub.planId) || 'all-movies';
        userPatch.activePlanLabel = bestWatchSub.planLabel.slice(0, 80);
        userPatch.passExpiresAtMs =
          inferPlanAccessType(bestWatchSub.planId, planAccessMap.get(bestWatchSub.planId)) === 'timed' &&
          typeof bestWatchSub.expiresAtMs === 'number' &&
          bestWatchSub.expiresAtMs > 0
            ? Math.round(bestWatchSub.expiresAtMs)
            : 0;
      } else if (nextUnlocked.length > 0) {
        userPatch.isSubscribed = true;
        userPatch.activePlanId = 'single-movie';
        userPatch.activePlanLabel = `${nextUnlocked.length} Unlocked Movie${nextUnlocked.length > 1 ? 's' : ''}`;
        userPatch.passExpiresAtMs = 0;
      } else {
        userPatch.isSubscribed = false;
        userPatch.activePlanId = 'none';
        userPatch.activePlanLabel = '';
        userPatch.passExpiresAtMs = 0;
      }

      batch.update(userRef, userPatch);
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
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
  const cleanPlanId = sanitizePricingPlanId(input.planId);
  if (!cleanPlanId || cleanPlanId === 'none') {
    throw new Error('Select a valid pass plan.');
  }
  const cleanPlanLabel = input.planLabel.trim().slice(0, 80);
  if (!cleanPlanLabel) {
    throw new Error('Plan label is required.');
  }
  const cleanAmount = Math.round(Number(input.amountUgx));
  if (!Number.isFinite(cleanAmount) || cleanAmount < 1) {
    throw new Error('Amount must be at least 1 UGX.');
  }
  const rawPhoneInput = typeof input.phoneNumber === 'string' ? input.phoneNumber.trim() : '';
  const cleanPhoneNumber = rawPhoneInput ? sanitizeSubscriptionPhoneNumber(rawPhoneInput) : undefined;
  if (rawPhoneInput && !cleanPhoneNumber) {
    throw new Error('Enter a valid mobile money phone number (7 to 32 digits/characters).');
  }
  const cleanMovieId =
    input.movieId && /^[a-zA-Z0-9_-]{1,128}$/.test(input.movieId.trim())
      ? input.movieId.trim()
      : '';
  const cleanMovieTitle = (input.movieTitle || '').trim().slice(0, 120);
  const cleanExpiresAtMs =
    typeof input.expiresAtMs === 'number' &&
    Number.isFinite(input.expiresAtMs) &&
    input.expiresAtMs > 0
      ? Math.round(input.expiresAtMs)
      : undefined;

  const subId = sanitizeId(`admin-manual-${input.targetUser.uid.slice(0, 8)}-${Date.now()}`);
  const path = `subscriptions/${subId}`;
  const subPayload: Record<string, unknown> = {
    id: subId,
    userId: input.targetUser.uid,
    userEmail: (input.targetUser.email || '').trim().slice(0, 200) || 'member@wanluomovies.local',
    planId: cleanPlanId,
    planLabel: cleanPlanLabel,
    amountUgx: cleanAmount,
    status: input.status,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (cleanPhoneNumber) {
    subPayload.phoneNumber = cleanPhoneNumber;
  }
  if (cleanMovieId) {
    subPayload.movieId = cleanMovieId;
    if (cleanMovieTitle) subPayload.movieTitle = cleanMovieTitle;
  }
  if (typeof cleanExpiresAtMs === 'number') {
    subPayload.expiresAtMs = cleanExpiresAtMs;
  }

  try {
    await setDoc(doc(db, 'subscriptions', subId), subPayload);
    if (input.status === 'active') {
      await adminRepairUserPassFromSubscriptions(input.targetUser, input.pricingPlans);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

function normalizePricingPlan(raw: unknown): PricingPlan | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? sanitizePricingPlanId(obj.id) : '';
  const label = typeof obj.label === 'string' ? obj.label.trim().slice(0, 60) : '';
  const priceUgx = Math.round(Number(obj.priceUgx));
  const subtitle = typeof obj.subtitle === 'string' ? obj.subtitle.trim().slice(0, 100) : '';
  if (!id || !label || !subtitle || !Number.isInteger(priceUgx) || priceUgx < 1) {
    return null;
  }
  const accessType = inferPlanAccessType(
    id,
    typeof obj.accessType === 'string' ? (obj.accessType as PlanAccessType) : undefined
  );
  const plan: PricingPlan = {
    id,
    label,
    priceUgx,
    subtitle,
    accessType,
  };
  if (obj.durationMinutes !== undefined) {
    const mins = Math.round(Number(obj.durationMinutes));
    if (Number.isInteger(mins) && mins >= 0 && mins <= 5256000) {
      plan.durationMinutes = mins;
    }
  }
  if (typeof obj.tag === 'string' && obj.tag.trim()) {
    plan.tag = obj.tag.trim().slice(0, 24);
  }
  return plan;
}

const LEGACY_PER_MOVIE_CUTOFF_MS = Date.UTC(2026, 11, 11, 1, 0, 0);
const AGENT_PLAN_CUTOFF_MS = Date.UTC(2026, 11, 11, 22, 15, 0);

function getPricingDocUpdatedAtMs(data: Record<string, unknown>): number | null {
  const raw = data.updatedAt;
  if (!raw) return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (raw instanceof Date) return raw.getTime();
  if (typeof raw === 'object' && raw !== null && 'toMillis' in raw && typeof (raw as { toMillis?: unknown }).toMillis === 'function') {
    const ms = (raw as { toMillis: () => number }).toMillis();
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function buildPlansFromLegacyScalars(
  data: Record<string, unknown>,
  isStaleLegacyPerMovie: boolean
): PricingPlan[] | null {
  const scalarDefs: Array<{
    key: string;
    id: string;
    label: string;
    subtitle: string;
    accessType: PlanAccessType;
    durationMinutes?: number;
  }> = [
    {
      key: 'thirtyMinsUgx',
      id: 'watch-4h',
      label: 'Watch Only (4h)',
      subtitle: 'Watch all movies & series for 4 hours (without downloading)',
      accessType: 'timed',
      durationMinutes: 240,
    },
    {
      key: 'perMovieUgx',
      id: 'per-movie',
      label: 'Per Movie',
      subtitle: 'Watch & download 1 selected movie for 1 day',
      accessType: 'per-movie',
      durationMinutes: 1440,
    },
    {
      key: 'allMoviesUgx',
      id: 'agent',
      label: DEFAULT_AGENT_PLAN.label,
      subtitle: DEFAULT_AGENT_PLAN.subtitle,
      accessType: DEFAULT_AGENT_PLAN.accessType,
      durationMinutes: DEFAULT_AGENT_PLAN.durationMinutes,
    },
    {
      key: 'musicUploadUgx',
      id: 'music-upload',
      label: 'Music Upload Pass',
      subtitle: 'Upload Ugandan music videos for 2 months',
      accessType: 'music-upload',
    },
  ];

  const hasAnyScalar = scalarDefs.some((def) => def.key in data);
  if (!hasAnyScalar) return null;

  const built: PricingPlan[] = [];
  for (const def of scalarDefs) {
    let rawVal = Math.round(Number(data[def.key]));
    if (!Number.isInteger(rawVal) || rawVal < 1) continue;
    if (def.id === 'per-movie' && isStaleLegacyPerMovie) {
      rawVal = 3500;
    }
    built.push({
      id: def.id,
      label: def.label,
      priceUgx: rawVal,
      subtitle: def.subtitle,
      accessType: def.accessType,
      ...(def.durationMinutes ? { durationMinutes: def.durationMinutes } : {}),
    });
  }
  return built.length > 0 ? built : null;
}

function parsePricingPlansFromDoc(data: Record<string, unknown>): {
  plans: PricingPlan[];
  requiresMigration: boolean;
} {
  const updatedAtMs = getPricingDocUpdatedAtMs(data);
  const shouldInjectDefaultAgent =
    updatedAtMs === null || updatedAtMs < AGENT_PLAN_CUTOFF_MS;

  if (Array.isArray(data.plans)) {
    const seen = new Set<string>();
    const parsed: PricingPlan[] = [];
    for (const item of data.plans) {
      const plan = normalizePricingPlan(item);
      if (plan && !seen.has(plan.id)) {
        seen.add(plan.id);
        parsed.push(plan);
      }
    }
    let requiresMigration = false;
    if (shouldInjectDefaultAgent) {
      const existingAgentIdx = parsed.findIndex(
        (p) => p.id === 'agent' || p.label.toLowerCase().includes('agent')
      );
      if (existingAgentIdx === -1) {
        if (parsed.length > 0 && parsed.length < 20) {
          parsed.push({ ...DEFAULT_AGENT_PLAN });
          requiresMigration = true;
        }
      } else if (parsed[existingAgentIdx].durationMinutes === 43200) {
        parsed[existingAgentIdx] = {
          ...parsed[existingAgentIdx],
          durationMinutes: 4320,
          subtitle:
            parsed[existingAgentIdx].subtitle ===
            'Watch & download all movies & series for 30 days'
              ? DEFAULT_AGENT_PLAN.subtitle
              : parsed[existingAgentIdx].subtitle,
        };
        requiresMigration = true;
      }
    }
    return { plans: parsed.slice(0, 20), requiresMigration };
  }

  const isStaleLegacyPerMovie =
    updatedAtMs === null || updatedAtMs < LEGACY_PER_MOVIE_CUTOFF_MS;
  const scalarPlans = buildPlansFromLegacyScalars(data, isStaleLegacyPerMovie);
  if (scalarPlans) {
    let requiresMigration = isStaleLegacyPerMovie;
    if (
      shouldInjectDefaultAgent &&
      scalarPlans.length < 20 &&
      !scalarPlans.some((p) => p.id === 'agent' || p.label.toLowerCase().includes('agent'))
    ) {
      scalarPlans.push({ ...DEFAULT_AGENT_PLAN });
      requiresMigration = true;
    }
    return { plans: scalarPlans, requiresMigration };
  }

  return {
    plans: DEFAULT_PRICING_PLANS.map((p) => ({ ...p })),
    requiresMigration: false,
  };
}

export async function fetchPricingPlansOnce(): Promise<{
  plans: PricingPlan[] | null;
  requiresMigration: boolean;
}> {
  const restDoc = await fetchPublicFirestoreDocRest('settings/pricing');
  if (restDoc) {
    if (Object.keys(restDoc).length === 0) {
      return {
        plans: DEFAULT_PRICING_PLANS.map((p) => ({ ...p })),
        requiresMigration: false,
      };
    }
    return parsePricingPlansFromDoc(restDoc);
  }
  try {
    const snap = await getDoc(doc(db, 'settings', 'pricing'));
    if (!snap.exists()) {
      return {
        plans: DEFAULT_PRICING_PLANS.map((p) => ({ ...p })),
        requiresMigration: false,
      };
    }
    return parsePricingPlansFromDoc(snap.data() as Record<string, unknown>);
  } catch {
    return {
      plans: null,
      requiresMigration: false,
    };
  }
}

export function subscribeToPricingPlans(
  onData: (plans: PricingPlan[]) => void,
  onError?: (err: unknown) => void,
  onMigrationNeeded?: (requiresMigration: boolean) => void
): () => void {
  return onSnapshot(
    doc(db, 'settings', 'pricing'),
    (snap) => {
      if (!snap.exists()) {
        onMigrationNeeded?.(false);
        onData(DEFAULT_PRICING_PLANS.map((p) => ({ ...p })));
        return;
      }
      const { plans, requiresMigration } = parsePricingPlansFromDoc(
        snap.data() as Record<string, unknown>
      );
      onMigrationNeeded?.(requiresMigration);
      onData(plans);
    },
    (error) => {
      onMigrationNeeded?.(false);
      onError?.(error);
    }
  );
}

export function subscribeToPricing(
  onData: (prices: Record<string, number>) => void,
  onError?: (err: unknown) => void
): () => void {
  return subscribeToPricingPlans(
    (plans) => onData(pricingPlansToPriceMap(plans)),
    onError
  );
}

export function isFirestorePermissionDenied(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code || '') : '';
  const message =
    error instanceof Error ? error.message : String(error);
  return (
    code === 'permission-denied' ||
    code === 'firestore/permission-denied' ||
    message.toLowerCase().includes('missing or insufficient permissions')
  );
}

export async function adminSavePricingPlans(
  plans: PricingPlan[],
  adminUid: string
) {
  const path = 'settings/pricing';
  if (plans.length > 20) {
    throw new Error('Maximum of 20 pricing plans allowed.');
  }

  const seen = new Set<string>();
  const sanitizedPlans: PricingPlan[] = [];
  for (const raw of plans) {
    const id = sanitizePricingPlanId(raw.id || raw.label);
    const label = raw.label.trim().slice(0, 60);
    const subtitle = raw.subtitle.trim().slice(0, 100);
    const priceUgx = Math.round(Number(raw.priceUgx));
    if (!label) {
      throw new Error('Every price plan must have a name.');
    }
    if (!subtitle) {
      throw new Error(`Enter a short description for "${label}".`);
    }
    if (!Number.isInteger(priceUgx) || priceUgx < 1) {
      throw new Error(`Price for "${label}" must be at least 1 UGX.`);
    }
    if (seen.has(id)) {
      throw new Error(`Duplicate price plan ID "${id}". Choose a distinct name.`);
    }
    seen.add(id);

    const accessType = inferPlanAccessType(id, raw.accessType);
    const nextPlan: PricingPlan = {
      id,
      label,
      priceUgx,
      subtitle,
      accessType,
    };
    if (raw.durationMinutes !== undefined) {
      const mins = Math.round(Number(raw.durationMinutes));
      if (Number.isInteger(mins) && mins >= 0 && mins <= 5256000) {
        nextPlan.durationMinutes = mins;
      }
    }
    const cleanTag = raw.tag?.trim().slice(0, 24);
    if (cleanTag) {
      nextPlan.tag = cleanTag;
    }
    sanitizedPlans.push(nextPlan);
  }

  const payload: Record<string, unknown> = {
    plans: sanitizedPlans,
    updatedBy: adminUid,
    updatedAt: serverTimestamp(),
  };

  const pricingRef = doc(db, 'settings', 'pricing');
  try {
    await setDoc(pricingRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function adminUpdatePricing(
  prices: Record<string, number>,
  adminUid: string
) {
  const pricingRef = doc(db, 'settings', 'pricing');
  const existingSnap = await getDoc(pricingRef);
  const currentPlans = existingSnap.exists()
    ? parsePricingPlansFromDoc(existingSnap.data() as Record<string, unknown>).plans
    : DEFAULT_PRICING_PLANS.map((p) => ({ ...p }));
  const nextPlans = currentPlans.map((plan) => ({
    ...plan,
    priceUgx:
      prices[plan.id] !== undefined
        ? Math.max(1, Math.round(prices[plan.id]))
        : plan.priceUgx,
  }));
  await adminSavePricingPlans(nextPlans, adminUid);
}

export function subscribeToPaymentSettings(
  onData: (paymentBackendUrl: string) => void,
  onError?: (err: unknown) => void
): () => void {
  return onSnapshot(
    doc(db, 'settings', 'payment'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_PAYMENT_BACKEND_URL);
        return;
      }
      const raw = snap.data()?.paymentBackendUrl;
      const clean = typeof raw === 'string' ? sanitizeHttpsBackendUrl(raw) : '';
      onData(clean || DEFAULT_PAYMENT_BACKEND_URL);
    },
    (error) => {
      if (onError) onError(error);
      else onData(DEFAULT_PAYMENT_BACKEND_URL);
    }
  );
}

interface ServerSitePromotionsPayload {
  hasSaved?: boolean;
  promoAds?: PromoAdItem[];
  featuredSlides?: FeaturedSlideItem[];
  updatedAtMs?: number;
}

async function fetchServerSitePromotions(): Promise<ServerSitePromotionsPayload | null> {
  try {
    const res = await fetch('/api/site-promotions');
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as ServerSitePromotionsPayload | null;
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
}

function mergeAppearanceWithServerPromotions(
  rawFirestoreDoc: Record<string, unknown> | null,
  serverPromos: ServerSitePromotionsPayload | null
): SiteAppearanceSettings {
  const base = rawFirestoreDoc && Object.keys(rawFirestoreDoc).length > 0
    ? sanitizeSiteAppearance(rawFirestoreDoc)
    : DEFAULT_SITE_APPEARANCE;
  if (!serverPromos?.hasSaved) {
    return base;
  }
  const hasFirestorePromoAds = Boolean(rawFirestoreDoc && 'promoAds' in rawFirestoreDoc);
  const hasFirestoreFeaturedSlides = Boolean(rawFirestoreDoc && 'featuredSlides' in rawFirestoreDoc);
  if (hasFirestorePromoAds && hasFirestoreFeaturedSlides) {
    return base;
  }
  return sanitizeSiteAppearance({
    ...base,
    ...(!hasFirestorePromoAds ? { promoAds: serverPromos.promoAds ?? [] } : {}),
    ...(!hasFirestoreFeaturedSlides ? { featuredSlides: serverPromos.featuredSlides ?? [] } : {}),
  });
}

export async function fetchSiteAppearanceOnce(): Promise<SiteAppearanceSettings> {
  const [restDoc, serverPromos] = await Promise.all([
    fetchPublicFirestoreDocRest('settings/appearance'),
    fetchServerSitePromotions(),
  ]);
  if (restDoc) {
    return mergeAppearanceWithServerPromotions(restDoc, serverPromos);
  }
  try {
    const snap = await getDoc(doc(db, 'settings', 'appearance'));
    return mergeAppearanceWithServerPromotions(
      snap.exists() ? (snap.data() as Record<string, unknown>) : null,
      serverPromos
    );
  } catch {
    return mergeAppearanceWithServerPromotions(null, serverPromos);
  }
}

export function subscribeToSiteAppearance(
  onData: (settings: SiteAppearanceSettings) => void,
  onError?: (err: unknown) => void
): () => void {
  let latestServerPromos: ServerSitePromotionsPayload | null = null;
  let latestRawDoc: Record<string, unknown> | null = null;
  let hasFirestoreData = false;
  let disposed = false;

  void fetchServerSitePromotions().then((promos) => {
    if (disposed || !promos) return;
    latestServerPromos = promos;
    if (hasFirestoreData) {
      onData(mergeAppearanceWithServerPromotions(latestRawDoc, latestServerPromos));
    }
  });

  return (() => {
    const unsub = onSnapshot(
      doc(db, 'settings', 'appearance'),
      (snap) => {
        hasFirestoreData = true;
        latestRawDoc = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
        onData(mergeAppearanceWithServerPromotions(latestRawDoc, latestServerPromos));
      },
      (error) => {
        if (onError) onError(error);
        else onData(mergeAppearanceWithServerPromotions(null, latestServerPromos));
      }
    );
    return () => {
      disposed = true;
      unsub();
    };
  })();
}

export async function adminUpdateSiteAppearance(
  settings: SiteAppearanceSettings,
  adminUid: string
) {
  const path = 'settings/appearance';
  if (!Array.isArray(settings.navigationItems) || settings.navigationItems.length === 0) {
    throw new Error('At least 1 navigation button is required.');
  }
  if (settings.navigationItems.length > 12) {
    throw new Error('You can configure up to 12 bottom navigation buttons.');
  }

  for (const item of settings.navigationItems) {
    const trimmedLabel = item.label.trim();
    if (!trimmedLabel || trimmedLabel.length > 24) {
      throw new Error('Every navigation button name must be between 1 and 24 characters.');
    }
    if (item.actionType === 'external-url') {
      const trimmedUrl = (item.url || '').trim();
      if (!trimmedUrl || !trimmedUrl.startsWith('https://')) {
        throw new Error(`External link for "${trimmedLabel}" must be a valid https:// URL.`);
      }
    }
  }

  const safeSettings = sanitizeSiteAppearance(settings);
  for (const [key, label] of Object.entries(safeSettings.navigationLabels)) {
    if (!label || label.length > 24) {
      throw new Error(`Navigation label for ${key} must be between 1 and 24 characters.`);
    }
  }

  const serializedItems = safeSettings.navigationItems.map((item) => {
    const entry: Record<string, string> = {
      id: item.id,
      label: item.label,
      icon: item.icon,
      actionType: item.actionType,
    };
    if (item.genreFilter) {
      entry.genreFilter = item.genreFilter;
    }
    if (item.url) {
      entry.url = item.url;
    }
    return entry;
  });

  const basePayload: Record<string, unknown> = {
    navigationLabels: safeSettings.navigationLabels,
    navigationItems: serializedItems,
    navigationStyle: safeSettings.navigationStyle,
    fontStyle: safeSettings.fontStyle,
    branding: safeSettings.branding,
    theme: safeSettings.theme,
    welcomeAd: safeSettings.welcomeAd,
    homeSections: safeSettings.homeSections,
    footer: safeSettings.footer,
    agentPage: safeSettings.agentPage,
    updatedBy: adminUid,
    updatedAt: serverTimestamp(),
  };
  if (safeSettings.dismissedDefaultCatalogIds && safeSettings.dismissedDefaultCatalogIds.length > 0) {
    basePayload.dismissedDefaultCatalogIds = safeSettings.dismissedDefaultCatalogIds;
  } else {
    basePayload.dismissedDefaultCatalogIds = [];
  }
  const legacyBasePayload: Record<string, unknown> = { ...basePayload };
  delete legacyBasePayload.posterOrderIds;
  if (safeSettings.posterOrderIds !== undefined) {
    basePayload.posterOrderIds = safeSettings.posterOrderIds;
  }

  const fullPayload: Record<string, unknown> = {
    ...basePayload,
    promoAds: safeSettings.promoAds ?? [],
    featuredSlides: safeSettings.featuredSlides ?? [],
  };

  let serverPromotionsSaved = false;
  if (auth.currentUser) {
    try {
      const serverRes = await fetchAdminApiWithRetry(
        '/api/site-promotions',
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            promoAds: safeSettings.promoAds ?? [],
            featuredSlides: safeSettings.featuredSlides ?? [],
          }),
        },
        'Log in as an admin to save ads and featured slides.'
      );
      serverPromotionsSaved = serverRes.ok;
    } catch {
      serverPromotionsSaved = false;
    }
  }

  const writeAppearanceDoc = async (docPayload: Record<string, unknown>) => {
    const appearanceRef = doc(db, 'settings', 'appearance');
    const snap = await getDoc(appearanceRef);
    if (snap.exists()) {
      await updateDoc(appearanceRef, docPayload);
    } else {
      await setDoc(appearanceRef, docPayload);
    }
  };

  try {
    await writeAppearanceDoc(fullPayload);
  } catch (error) {
    if (isFirestorePermissionDenied(error)) {
      if (serverPromotionsSaved) {
        try {
          await writeAppearanceDoc(basePayload);
          return;
        } catch (retryError) {
          if (!isFirestorePermissionDenied(retryError)) {
            handleFirestoreError(retryError, OperationType.WRITE, path);
          }
        }
      }
      if (safeSettings.posterOrderIds !== undefined) {
        try {
          await writeAppearanceDoc(legacyBasePayload);
          return;
        } catch (legacyError) {
          handleFirestoreError(legacyError, OperationType.WRITE, path);
        }
      }
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function adminSavePosterOrder(
  posterOrderIds: string[],
  adminUid: string,
  fallbackAppearance: SiteAppearanceSettings
): Promise<string[]> {
  const path = 'settings/appearance';
  const sanitized = sanitizePosterOrderIds(posterOrderIds);
  const appearanceRef = doc(db, 'settings', 'appearance');
  try {
    const snap = await getDoc(appearanceRef);
    if (snap.exists()) {
      await updateDoc(appearanceRef, {
        posterOrderIds: sanitized,
        updatedBy: adminUid,
        updatedAt: serverTimestamp(),
      });
      return sanitized;
    }
    await adminUpdateSiteAppearance(
      {
        ...fallbackAppearance,
        posterOrderIds: sanitized,
      },
      adminUid
    );
    return sanitized;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function adminUpdatePaymentSettings(
  paymentBackendUrl: string,
  adminUid: string
) {
  const path = 'settings/payment';
  const trimmed = paymentBackendUrl.trim();
  const safeUrl = trimmed ? sanitizeHttpsBackendUrl(trimmed) : '';
  if (trimmed && !safeUrl) {
    throw new Error('Payment backend URL must be a valid public https:// link.');
  }

  const payload = {
    paymentBackendUrl: safeUrl,
    updatedBy: adminUid,
    updatedAt: serverTimestamp(),
  };

  try {
    const paymentRef = doc(db, 'settings', 'payment');
    const snap = await getDoc(paymentRef);
    if (snap.exists()) {
      await updateDoc(paymentRef, payload);
    } else {
      await setDoc(paymentRef, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface PesapalCredentialStatus {
  configured: boolean;
  source: 'admin' | 'environment' | 'none';
}

async function getAuthenticatedUser(message: string): Promise<User> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) throw new Error(message);
  return user;
}

async function fetchAdminApiWithRetry(
  url: string,
  init: Omit<RequestInit, 'headers'> & { headers?: Record<string, string> },
  unauthenticatedMessage: string
): Promise<Response> {
  const user = await getAuthenticatedUser(unauthenticatedMessage);
  const send = async (forceRefresh: boolean) => {
    const idToken = await user.getIdToken(forceRefresh);
    return fetch(url, {
      ...init,
      headers: {
        ...(init.headers || {}),
        Authorization: `Bearer ${idToken}`,
        'X-Firebase-Id-Token': idToken,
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
    'Log in as an admin to manage Pesapal credentials.'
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

const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.ogg']);
const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.aac', '.m4a', '.ogg', '.flac']);
const IMAGE_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.jfif',
  '.gif',
  '.avif',
  '.bmp',
  '.ico',
  '.svg',
  '.tif',
  '.tiff',
  '.heic',
  '.heif',
  '.apng',
  '.jp2',
]);
const UNIVERSAL_WEB_IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const DISALLOWED_VIDEO_FOR_MUSIC = ['.mp4', '.webm', '.mov', '.m4v', '.avi', '.mkv', '.wmv', '.flv', '.m3u8'];
const MAX_CLOUD_VIDEO_BYTES = 1024 * 1024 * 1024; // 1 GB
const MAX_SERVER_VIDEO_BYTES = 500 * 1024 * 1024; // 500 MB
const MAX_R2_PROXY_VIDEO_BYTES = 250 * 1024 * 1024; // 250 MB
const MAX_AUDIO_BYTES = 100 * 1024 * 1024; // 100 MB
const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB
const CHUNK_UPLOAD_SIZE_BYTES = 3 * 1024 * 1024; // 3 MB per chunk (below Cloud Run 32 MB and Vercel 4.5 MB proxy limits)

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

function getFileExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx).toLowerCase() : '';
}

function resolveEffectiveExtension(file: File, kind: 'video' | 'image' | 'audio'): string {
  const rawExt = getFileExtension(file.name);
  const allowedExts =
    kind === 'video' ? VIDEO_EXTENSIONS : kind === 'audio' ? AUDIO_EXTENSIONS : IMAGE_EXTENSIONS;
  if (rawExt && allowedExts.has(rawExt)) {
    return rawExt;
  }
  const mime = (file.type || '').toLowerCase().split(';')[0].trim();
  if (kind === 'image') {
    const mimeToExt: Record<string, string> = {
      'image/jpeg': '.jpg',
      'image/jpg': '.jpg',
      'image/pjpeg': '.jpg',
      'image/jfif': '.jfif',
      'image/png': '.png',
      'image/webp': '.webp',
      'image/gif': '.gif',
      'image/avif': '.avif',
      'image/bmp': '.bmp',
      'image/x-ms-bmp': '.bmp',
      'image/x-icon': '.ico',
      'image/vnd.microsoft.icon': '.ico',
      'image/svg+xml': '.svg',
      'image/tiff': '.tiff',
      'image/heic': '.heic',
      'image/heif': '.heif',
      'image/apng': '.apng',
      'image/jp2': '.jp2',
    };
    return mimeToExt[mime] || rawExt || (mime.startsWith('image/') ? '.png' : '');
  }
  if (kind === 'audio') {
    const mimeToExt: Record<string, string> = {
      'audio/mpeg': '.mp3',
      'audio/mp3': '.mp3',
      'audio/wav': '.wav',
      'audio/x-wav': '.wav',
      'audio/aac': '.aac',
      'audio/mp4': '.m4a',
      'audio/x-m4a': '.m4a',
      'audio/ogg': '.ogg',
      'audio/flac': '.flac',
    };
    return mimeToExt[mime] || rawExt;
  }
  const videoMimeToExt: Record<string, string> = {
    'video/mp4': '.mp4',
    'video/webm': '.webm',
    'video/quicktime': '.mov',
    'video/x-m4v': '.m4v',
    'video/ogg': '.ogg',
  };
  return videoMimeToExt[mime] || rawExt;
}

function inferContentType(file: File, kind: 'video' | 'image' | 'audio', ext: string): string {
  const rawType = (file.type || '').toLowerCase().split(';')[0].trim();
  if (rawType && rawType !== 'application/octet-stream' && rawType !== 'image/jfif') {
    return rawType.slice(0, 120);
  }
  if (kind === 'video') {
    const videoMimeMap: Record<string, string> = {
      '.mp4': 'video/mp4',
      '.webm': 'video/webm',
      '.mov': 'video/quicktime',
      '.m4v': 'video/x-m4v',
      '.ogg': 'video/ogg',
    };
    return videoMimeMap[ext] || 'video/mp4';
  }
  if (kind === 'audio') {
    const audioMimeMap: Record<string, string> = {
      '.mp3': 'audio/mpeg',
      '.wav': 'audio/wav',
      '.aac': 'audio/aac',
      '.m4a': 'audio/mp4',
      '.ogg': 'audio/ogg',
      '.flac': 'audio/flac',
    };
    return audioMimeMap[ext] || 'audio/mpeg';
  }
  const imageMimeMap: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.jfif': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.avif': 'image/avif',
    '.bmp': 'image/bmp',
    '.ico': 'image/x-icon',
    '.svg': 'image/svg+xml',
    '.tif': 'image/tiff',
    '.tiff': 'image/tiff',
    '.heic': 'image/heic',
    '.heif': 'image/heif',
    '.apng': 'image/apng',
    '.jp2': 'image/jp2',
  };
  return imageMimeMap[ext] || 'image/jpeg';
}

interface NormalizedImageResult {
  file: File;
  decodedInBrowser: boolean;
  needsServerConversion: boolean;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('DATA_URL_FAILED'));
      }
    };
    reader.onerror = () => reject(new Error('DATA_URL_FAILED'));
    reader.readAsDataURL(file);
  });
}

function loadHtmlImageFromSrc(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('DECODE_FAILED'));
    el.src = src;
  });
}

function canvasHasTransparency(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): boolean {
  try {
    const sampleStepX = Math.max(1, Math.floor(width / 64));
    const sampleStepY = Math.max(1, Math.floor(height / 64));
    const imageData = ctx.getImageData(0, 0, width, height).data;
    for (let y = 0; y < height; y += sampleStepY) {
      for (let x = 0; x < width; x += sampleStepX) {
        const alpha = imageData[(y * width + x) * 4 + 3];
        if (alpha < 250) return true;
      }
    }
  } catch {
    // Ignore getImageData errors
  }
  return false;
}

async function resolveSvgTargetSize(file: File, img: HTMLImageElement): Promise<{ width: number; height: number }> {
  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
    const scale = img.naturalWidth < 800 ? 1200 / img.naturalWidth : 1;
    const width = Math.min(2048, Math.max(1, Math.round(img.naturalWidth * scale)));
    const height = Math.min(2048, Math.max(1, Math.round(img.naturalHeight * scale)));
    return { width, height };
  }
  try {
    const text = await file.slice(0, 8192).text();
    const vbMatch = /viewBox\s*=\s*["']\s*[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)\s*["']/i.exec(text);
    if (vbMatch) {
      const vbW = Number(vbMatch[1]);
      const vbH = Number(vbMatch[2]);
      if (vbW > 0 && vbH > 0) {
        const width = 1200;
        const height = Math.min(2048, Math.max(1, Math.round((1200 * vbH) / vbW)));
        return { width, height };
      }
    }
  } catch {
    // Use poster aspect fallback
  }
  return { width: 1200, height: 1800 };
}

async function normalizeImageFileForUpload(file: File): Promise<NormalizedImageResult> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { file, decodedInBrowser: true, needsServerConversion: false };
  }

  const rawMime = (file.type || '').toLowerCase().split(';')[0].trim();
  if (rawMime && !rawMime.startsWith('image/') && rawMime !== 'application/octet-stream') {
    if (rawMime.startsWith('video/') || rawMime.startsWith('audio/') || rawMime === 'application/pdf') {
      throw new Error('Selected file is not an image. Please pick an image file.');
    }
  }

  const ext = resolveEffectiveExtension(file, 'image');
  const isGif = ext === '.gif' || rawMime === 'image/gif';
  const isSvg = ext === '.svg' || rawMime === 'image/svg+xml';

  if (isGif) {
    const header = new Uint8Array(await file.slice(0, 6).arrayBuffer());
    const sig = String.fromCharCode(...header.slice(0, 4));
    if (sig === 'GIF8' && file.size <= MAX_IMAGE_BYTES) {
      const normalizedGif =
        rawMime === 'image/gif' && getFileExtension(file.name) === '.gif'
          ? file
          : new File([file], (file.name.replace(/\.[^.]+$/, '') || 'poster') + '.gif', {
              type: 'image/gif',
            });
      return { file: normalizedGif, decodedInBrowser: true, needsServerConversion: false };
    }
  }

  let bitmap: ImageBitmap | null = null;
  let imgEl: HTMLImageElement | null = null;
  const objectUrl = URL.createObjectURL(file);

  try {
    if (!isSvg && typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      } catch {
        try {
          bitmap = await createImageBitmap(file);
        } catch {
          bitmap = null;
        }
      }
    }

    if (!bitmap) {
      try {
        imgEl = await loadHtmlImageFromSrc(objectUrl);
      } catch {
        try {
          const dataUrl = await readFileAsDataUrl(file);
          imgEl = await loadHtmlImageFromSrc(dataUrl);
        } catch {
          imgEl = null;
        }
      }
    }

    const srcWidth = bitmap ? bitmap.width : imgEl?.naturalWidth ?? 0;
    const srcHeight = bitmap ? bitmap.height : imgEl?.naturalHeight ?? 0;

    if (!bitmap && !imgEl) {
      // Browser cannot natively decode exotic formats (e.g., HEIC/HEIF/TIFF in Chrome); let server convert it.
      return {
        file,
        decodedInBrowser: false,
        needsServerConversion: true,
      };
    }

    if (!isSvg && (srcWidth <= 0 || srcHeight <= 0)) {
      return {
        file,
        decodedInBrowser: false,
        needsServerConversion: true,
      };
    }

    const isStandardRaster =
      (ext === '.jpg' || ext === '.jpeg' || ext === '.png' || ext === '.webp') &&
      rawMime !== '' &&
      rawMime !== 'application/octet-stream' &&
      rawMime !== 'image/jfif';

    const maxDim = 2048;
    const needsResize = srcWidth > maxDim || srcHeight > maxDim || file.size > 2.5 * 1024 * 1024;

    if (isStandardRaster && !isSvg && !needsResize) {
      return { file, decodedInBrowser: true, needsServerConversion: false };
    }

    let width: number;
    let height: number;
    if (isSvg && imgEl) {
      const svgDims = await resolveSvgTargetSize(file, imgEl);
      width = svgDims.width;
      height = svgDims.height;
    } else {
      const scale = Math.min(1, maxDim / Math.max(srcWidth, srcHeight));
      width = Math.max(1, Math.round(srcWidth * scale));
      height = Math.max(1, Math.round(srcHeight * scale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { file, decodedInBrowser: true, needsServerConversion: !UNIVERSAL_WEB_IMAGE_EXTENSIONS.has(ext) };
    }

    if (bitmap) {
      ctx.drawImage(bitmap, 0, 0, width, height);
    } else if (imgEl) {
      ctx.drawImage(imgEl, 0, 0, width, height);
    }

    const mayHaveAlpha =
      isSvg ||
      ext === '.png' ||
      ext === '.webp' ||
      ext === '.ico' ||
      ext === '.avif' ||
      ext === '.apng' ||
      ext === '.tif' ||
      ext === '.tiff';
    const hasAlpha = mayHaveAlpha && canvasHasTransparency(ctx, width, height);

    let targetMime: 'image/png' | 'image/jpeg' = hasAlpha ? 'image/png' : 'image/jpeg';
    let targetExt = hasAlpha ? '.png' : '.jpg';
    let blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((out) => resolve(out), targetMime, targetMime === 'image/jpeg' ? 0.92 : undefined);
    });

    if (blob && targetMime === 'image/png' && blob.size > 6 * 1024 * 1024) {
      const jpgFallback = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((out) => resolve(out), 'image/jpeg', 0.9);
      });
      if (jpgFallback && jpgFallback.size > 0 && jpgFallback.size < blob.size) {
        blob = jpgFallback;
        targetMime = 'image/jpeg';
        targetExt = '.jpg';
      }
    }

    if (!blob || blob.size === 0) {
      return {
        file,
        decodedInBrowser: true,
        needsServerConversion: !UNIVERSAL_WEB_IMAGE_EXTENSIONS.has(ext),
      };
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'poster';
    return {
      file: new File([blob], `${baseName}${targetExt}`, { type: targetMime }),
      decodedInBrowser: true,
      needsServerConversion: false,
    };
  } finally {
    bitmap?.close();
    URL.revokeObjectURL(objectUrl);
  }
}

async function indexStorageAsset(params: {
  id: string;
  name: string;
  path: string;
  url: string;
  kind: 'video' | 'image' | 'audio';
  contentType: string;
  sizeBytes: number;
  provider: 'firebase' | 'r2' | 'server';
  uploadedBy: string;
}) {
  try {
    await setDoc(doc(db, 'storage_files', params.id), {
      id: params.id,
      name: params.name.slice(0, 240) || 'media-file',
      path: params.path.slice(0, 500),
      url: params.url.slice(0, 1000),
      kind: params.kind,
      contentType: params.contentType.slice(0, 120),
      sizeBytes: Math.max(1, Math.round(params.sizeBytes)),
      provider: params.provider,
      uploadedBy: params.uploadedBy,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Unable to index storage asset in Firestore:', err);
  }
}

export interface R2CredentialAdminStatus {
  configured: boolean;
  source: 'admin' | 'environment' | 'none';
  hasKeysInEnv?: boolean;
  accountId: string;
  bucket: string;
  publicUrl: string;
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
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    return { configured: false, bucket: null, hasPublicUrl: false, publicUrl: null };
  }
  try {
    const res = await fetchAdminApiWithRetry(
      '/api/admin/r2/status',
      {},
      'Log in as admin to check R2 status.'
    );
    if (!res.ok) {
      return { configured: false, bucket: null, hasPublicUrl: false, publicUrl: null };
    }
    return (await res.json()) as R2Status;
  } catch {
    return { configured: false, bucket: null, hasPublicUrl: false, publicUrl: null };
  }
}

function sendUploadXhrOnce(params: {
  endpoint: string;
  body: Blob;
  fileName: string;
  contentType: string;
  kind: 'video' | 'image' | 'audio';
  idToken: string;
  objectKey?: string;
  chunkMeta?: {
    uploadId: string;
    chunkIndex: number;
    totalChunks: number;
    totalSize: number;
  };
  onProgress?: (percent: number) => void;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  const { endpoint, body, fileName, contentType, kind, idToken, objectKey, chunkMeta, onProgress } = params;
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint, true);
    xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);
    xhr.setRequestHeader('X-Firebase-Id-Token', idToken);
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(fileName));
    xhr.setRequestHeader('X-File-Name-Encoded', '1');
    xhr.setRequestHeader('X-Media-Kind', kind);
    if (objectKey) {
      xhr.setRequestHeader('X-R2-Key', objectKey);
    }
    if (chunkMeta) {
      xhr.setRequestHeader('X-Upload-Id', chunkMeta.uploadId);
      xhr.setRequestHeader('X-Chunk-Index', String(chunkMeta.chunkIndex));
      xhr.setRequestHeader('X-Total-Chunks', String(chunkMeta.totalChunks));
      xhr.setRequestHeader('X-Total-Size', String(chunkMeta.totalSize));
    }
    xhr.setRequestHeader('Content-Type', contentType || 'application/octet-stream');

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
      }
    };

    xhr.onload = () => {
      try {
        const resBody = JSON.parse(xhr.responseText || '{}') as Record<string, unknown>;
        resolve({ status: xhr.status, body: resBody });
      } catch {
        resolve({ status: xhr.status, body: {} });
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading media file.'));
    };

    xhr.send(body);
  });
}

async function sendChunkedOrSingleUpload(params: {
  endpoint: string;
  file: File;
  kind: 'video' | 'image' | 'audio';
  user: User;
  objectKey?: string;
  onProgress?: (percent: number) => void;
  chunkSizeBytes?: number;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  const { endpoint, file, kind, user, objectKey, onProgress } = params;
  const chunkSize = params.chunkSizeBytes ?? CHUNK_UPLOAD_SIZE_BYTES;
  const contentType = file.type || 'application/octet-stream';
  let token = await user.getIdToken(false);

  if (file.size <= chunkSize) {
    let res = await sendUploadXhrOnce({
      endpoint,
      body: file,
      fileName: file.name,
      contentType,
      kind,
      idToken: token,
      objectKey,
      onProgress,
    });
    if (res.status === 401) {
      token = await user.getIdToken(true);
      res = await sendUploadXhrOnce({
        endpoint,
        body: file,
        fileName: file.name,
        contentType,
        kind,
        idToken: token,
        objectKey,
        onProgress,
      });
    }
    if (res.status === 413 && !res.body.error && file.size > 1024 * 1024) {
      return sendChunkedOrSingleUpload({
        ...params,
        chunkSizeBytes: 1024 * 1024,
      });
    }
    return res;
  }

  const totalChunks = Math.ceil(file.size / chunkSize);
  const uploadId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  let lastRes: { status: number; body: Record<string, unknown> } = { status: 500, body: {} };

  for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex += 1) {
    const start = chunkIndex * chunkSize;
    const end = Math.min(file.size, start + chunkSize);
    const chunkBlob = file.slice(start, end);
    const reportChunkProgress = (chunkPct: number) => {
      if (!onProgress) return;
      const uploadedBytes = start + (chunkPct / 100) * (end - start);
      onProgress(Math.min(99, Math.round((uploadedBytes / file.size) * 100)));
    };

    lastRes = await sendUploadXhrOnce({
      endpoint,
      body: chunkBlob,
      fileName: file.name,
      contentType,
      kind,
      idToken: token,
      objectKey,
      chunkMeta: {
        uploadId,
        chunkIndex,
        totalChunks,
        totalSize: file.size,
      },
      onProgress: reportChunkProgress,
    });

    if (lastRes.status === 401) {
      token = await user.getIdToken(true);
      lastRes = await sendUploadXhrOnce({
        endpoint,
        body: chunkBlob,
        fileName: file.name,
        contentType,
        kind,
        idToken: token,
        objectKey,
        chunkMeta: {
          uploadId,
          chunkIndex,
          totalChunks,
          totalSize: file.size,
        },
        onProgress: reportChunkProgress,
      });
    }

    if (lastRes.status < 200 || lastRes.status >= 300) {
      if (lastRes.status === 413 && !lastRes.body.error && chunkSize > 1024 * 1024) {
        return sendChunkedOrSingleUpload({
          ...params,
          chunkSizeBytes: 1024 * 1024,
        });
      }
      return lastRes;
    }
  }

  return lastRes;
}

async function uploadViaR2Proxy(
  file: File,
  kind: 'video' | 'image' | 'audio',
  objectKey: string,
  user: User,
  onProgress?: (percent: number) => void,
  endpoint = '/api/admin/r2/upload'
): Promise<{ url: string; key: string; size: number }> {
  const res = await sendChunkedOrSingleUpload({
    endpoint,
    file,
    kind,
    user,
    objectKey,
    onProgress,
  });

  const url = typeof res.body.url === 'string' ? res.body.url : '';
  const key = typeof res.body.key === 'string' ? res.body.key : '';
  const size = typeof res.body.size === 'number' ? res.body.size : file.size;
  const errMsg = typeof res.body.error === 'string' ? res.body.error : '';

  if (res.status >= 200 && res.status < 300 && url && key) {
    onProgress?.(100);
    return { url, key, size };
  }
  throw new Error(errMsg || `R2 upload failed (${res.status})`);
}

async function uploadToR2(
  file: File,
  kind: 'video' | 'image' | 'audio',
  contentType: string,
  user: User,
  onProgress?: (percent: number) => void,
  endpoints: { presign: string; proxy: string } = {
    presign: '/api/admin/r2/presign',
    proxy: '/api/admin/r2/upload',
  }
): Promise<{ url: string; key: string; size: number }> {
  const presignRes = await fetchAdminApiWithRetry(
    endpoints.presign,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: file.name,
        kind,
        contentType,
      }),
    },
    'You must be logged in to upload files.'
  );

  const presignData = (await presignRes.json()) as {
    uploadUrl?: string;
    objectKey?: string;
    publicUrl?: string;
    contentType?: string;
    error?: string;
  };

  if (!presignRes.ok || !presignData.uploadUrl || !presignData.objectKey || !presignData.publicUrl) {
    throw new Error(presignData.error || 'Unable to prepare Cloudflare R2 upload.');
  }

  try {
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', presignData.uploadUrl!, true);
      xhr.setRequestHeader('Content-Type', presignData.contentType || contentType);

      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && onProgress) {
          onProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve();
        } else {
          reject(new Error(`R2 direct PUT failed (${xhr.status})`));
        }
      };

      xhr.onerror = () => {
        reject(new Error('CORS_OR_NETWORK'));
      };

      xhr.send(file);
    });

    onProgress?.(100);
    return {
      url: presignData.publicUrl,
      key: presignData.objectKey,
      size: file.size,
    };
  } catch (directErr) {
    const msg = directErr instanceof Error ? directErr.message : '';
    const maxProxy =
      kind === 'video' ? MAX_R2_PROXY_VIDEO_BYTES : kind === 'audio' ? MAX_AUDIO_BYTES : MAX_IMAGE_BYTES;
    if (msg === 'CORS_OR_NETWORK' && file.size <= maxProxy) {
      return uploadViaR2Proxy(file, kind, presignData.objectKey, user, onProgress, endpoints.proxy);
    }
    if (msg === 'CORS_OR_NETWORK') {
      throw new Error(
        'Direct browser upload to Cloudflare R2 was blocked by bucket CORS policy, and the file exceeds the 250 MB proxy upload limit.'
      );
    }
    throw directErr;
  }
}

async function uploadViaServerEndpoint(
  file: File,
  kind: 'video' | 'image' | 'audio',
  user: User,
  onProgress?: (percent: number) => void,
  endpoint = '/api/admin/upload',
  fileNameOverride?: string
): Promise<{ url: string; filename: string; size: number }> {
  const uploadFile =
    fileNameOverride && fileNameOverride !== file.name
      ? new File([file], fileNameOverride, { type: file.type })
      : file;
  const res = await sendChunkedOrSingleUpload({
    endpoint,
    file: uploadFile,
    kind,
    user,
    onProgress,
  });

  const url = typeof res.body.url === 'string' ? res.body.url : '';
  const filename = typeof res.body.filename === 'string' ? res.body.filename : uploadFile.name;
  const size = typeof res.body.size === 'number' ? res.body.size : uploadFile.size;
  const errMsg = typeof res.body.error === 'string' ? res.body.error : '';

  if (res.status >= 200 && res.status < 300 && url) {
    onProgress?.(100);
    return { url, filename, size };
  }
  throw new Error(errMsg || `Upload failed (${res.status})`);
}

async function uploadToFirebaseStorageWithWatchdog(params: {
  objectPath: string;
  file: File;
  contentType: string;
  onProgress?: (percent: number) => void;
  stallTimeoutMs?: number;
}): Promise<string> {
  const { objectPath, file, contentType, onProgress, stallTimeoutMs = 5000 } = params;
  const storageRef = ref(storage, objectPath);

  return new Promise<string>((resolve, reject) => {
    const task = uploadBytesResumable(storageRef, file, { contentType });
    let settled = false;
    let madeProgress = false;

    const stallTimer = window.setTimeout(() => {
      if (settled || madeProgress) return;
      settled = true;
      try {
        task.cancel();
      } catch {
        // Ignore cancellation error
      }
      reject(new Error('storage/stall-timeout'));
    }, stallTimeoutMs);

    const cleanup = () => {
      window.clearTimeout(stallTimer);
    };

    task.on(
      'state_changed',
      (snapshot) => {
        if (snapshot.bytesTransferred > 0) {
          madeProgress = true;
        }
        if (snapshot.totalBytes > 0 && onProgress && !settled) {
          const pct = Math.min(
            99,
            Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100)
          );
          onProgress(pct);
        }
      },
      (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      },
      async () => {
        if (settled) return;
        cleanup();
        try {
          const downloadUrl = await getDownloadURL(task.snapshot.ref);
          settled = true;
          resolve(downloadUrl);
        } catch (urlErr) {
          settled = true;
          reject(urlErr);
        }
      }
    );
  });
}

export async function uploadAdminMediaFile(
  rawFile: File,
  kind: 'video' | 'image' | 'audio',
  onProgress?: (percent: number) => void,
  options?: {
    preferredProvider?: 'auto' | 'r2' | 'firebase';
    onFallback?: (notice: string) => void;
  }
): Promise<string> {
  const user = await getAuthenticatedUser('You must be logged in as admin to upload files.');
  if (rawFile.size <= 0) {
    throw new Error('Selected file is empty.');
  }

  const normalizedImage = kind === 'image' ? await normalizeImageFileForUpload(rawFile) : null;
  const file = normalizedImage ? normalizedImage.file : rawFile;
  const decodedInBrowser = normalizedImage ? normalizedImage.decodedInBrowser : false;
  const needsServerConversion = normalizedImage ? normalizedImage.needsServerConversion : false;

  let ext = resolveEffectiveExtension(file, kind);
  if (kind === 'image' && !ext) {
    ext = '.img';
  }
  const allowedExts =
    kind === 'video' ? VIDEO_EXTENSIONS : kind === 'audio' ? AUDIO_EXTENSIONS : IMAGE_EXTENSIONS;
  if (kind !== 'image' && (!ext || !allowedExts.has(ext))) {
    throw new Error(
      kind === 'video'
        ? 'Unsupported video format. Use MP4, WebM, MOV, M4V, or OGG.'
        : 'Unsupported audio format. Music is audio-only (MP3, WAV, AAC, M4A, OGG, or FLAC).'
    );
  }

  const maxCloudBytes =
    kind === 'video' ? MAX_CLOUD_VIDEO_BYTES : kind === 'audio' ? MAX_AUDIO_BYTES : MAX_IMAGE_BYTES;
  if (file.size > maxCloudBytes) {
    throw new Error(
      kind === 'video'
        ? 'Video exceeds the 1 GB cloud upload limit.'
        : kind === 'audio'
        ? 'Audio file exceeds the 100 MB upload limit.'
        : 'Poster image exceeds the 15 MB upload limit.'
    );
  }

  const safeBase = sanitizeId(file.name.replace(/\.[^.]+$/, '')).slice(0, 60);
  const normalizedName = getFileExtension(file.name) === ext ? file.name : `${safeBase}${ext}`;
  const timestamp = Date.now();
  const assetId = sanitizeId(`${kind}-${timestamp}-${safeBase}`);
  const folder =
    kind === 'video' ? 'media/videos' : kind === 'audio' ? 'media/audio' : 'media/posters';
  const objectPath = `${folder}/${timestamp}-${safeBase}${ext}`;
  const contentType = inferContentType(file, kind, ext);

  const preferred = options?.preferredProvider ?? 'auto';
  const r2Status = preferred === 'firebase' ? null : await fetchR2Status();
  const shouldUseR2 = preferred === 'r2' || (preferred === 'auto' && Boolean(r2Status?.configured));

  const fallbackToServerImageUpload = async (reasonNotice: string): Promise<string> => {
    const fallbackResult = await uploadViaServerEndpoint(
      file,
      'image',
      user,
      onProgress,
      '/api/admin/upload',
      normalizedName
    );
    const verification = await verifyUploadedImageAccessible(fallbackResult.url, decodedInBrowser);
    if (verification.ok === false) {
      throw new Error(verification.reason);
    }
    await indexStorageAsset({
      id: assetId,
      name: fallbackResult.filename || normalizedName,
      path: fallbackResult.url,
      url: fallbackResult.url,
      kind: 'image',
      contentType: inferContentType(file, 'image', getFileExtension(fallbackResult.url) || ext),
      sizeBytes: fallbackResult.size,
      provider: 'server',
      uploadedBy: user.uid,
    });
    options?.onFallback?.(reasonNotice);
    return fallbackResult.url;
  };

  if (shouldUseR2) {
    if (!r2Status?.configured) {
      throw new Error(
        'Cloudflare R2 is not configured yet. Enter your R2 bucket credentials in Admin -> Settings -> Cloudflare R2 Storage (or switch upload storage to Auto / Firebase).'
      );
    }
    try {
      const r2Uploaded = needsServerConversion
        ? await uploadViaR2Proxy(file, kind, '', user, onProgress, '/api/admin/r2/upload')
        : await uploadToR2(file, kind, contentType, user, onProgress);
      if (kind === 'image') {
        const verification = await verifyUploadedImageAccessible(r2Uploaded.url, decodedInBrowser || needsServerConversion);
        if (verification.ok === false) {
          if (preferred === 'auto') {
            return await fallbackToServerImageUpload(
              'Stored poster on server media storage because the Cloudflare R2 URL could not be previewed directly.'
            );
          }
          throw new Error('Poster uploaded to Cloudflare R2, but its public URL could not load in the browser.');
        }
      }
      await indexStorageAsset({
        id: assetId,
        name: normalizedName,
        path: r2Uploaded.key,
        url: r2Uploaded.url,
        kind,
        contentType,
        sizeBytes: r2Uploaded.size,
        provider: 'r2',
        uploadedBy: user.uid,
      });
      return r2Uploaded.url;
    } catch (r2Err) {
      if (kind === 'image' && preferred === 'auto') {
        return await fallbackToServerImageUpload(
          'Stored poster on server media storage (Cloudflare R2 upload unavailable).'
        );
      }
      throw r2Err;
    }
  }

  if (kind === 'image' && needsServerConversion && preferred === 'auto') {
    return await fallbackToServerImageUpload(
      'Converted and stored image on server media storage for universal browser playback.'
    );
  }

  try {
    const url = await uploadToFirebaseStorageWithWatchdog({
      objectPath,
      file,
      contentType,
      onProgress,
      stallTimeoutMs: preferred === 'auto' ? 4500 : 12000,
    });

    if (kind === 'image') {
      const verification = await verifyUploadedImageAccessible(url, decodedInBrowser);
      if (verification.ok === false) {
        if (preferred === 'auto') {
          return await fallbackToServerImageUpload(
            'Stored poster on server media storage because Firebase Storage image URL could not preview.'
          );
        }
        throw new Error('Poster uploaded to Firebase Storage, but its URL could not preview in the browser.');
      }
    }

    await indexStorageAsset({
      id: assetId,
      name: normalizedName,
      path: objectPath,
      url,
      kind,
      contentType,
      sizeBytes: file.size,
      provider: 'firebase',
      uploadedBy: user.uid,
    });
    onProgress?.(100);
    return url;
  } catch (cloudErr) {
    const message = cloudErr instanceof Error ? cloudErr.message : String(cloudErr);
    const maxFallbackBytes =
      kind === 'video' ? MAX_SERVER_VIDEO_BYTES : kind === 'audio' ? MAX_AUDIO_BYTES : MAX_IMAGE_BYTES;
    if (preferred === 'firebase' || file.size > maxFallbackBytes) {
      if (file.size > maxFallbackBytes) {
        throw new Error(
          'Firebase Cloud Storage rejected the upload (check Storage rules in Firebase Console) and the file exceeds the local fallback limit.'
        );
      }
      throw new Error(message === 'storage/stall-timeout' ? 'Firebase Cloud Storage timed out.' : message || 'Firebase Cloud Storage upload failed.');
    }

    if (kind === 'image') {
      return await fallbackToServerImageUpload(
        'Stored poster on server media storage (Firebase Cloud Storage unavailable).'
      );
    }

    const fallbackResult = await uploadViaServerEndpoint(
      file,
      kind,
      user,
      onProgress,
      '/api/admin/upload',
      normalizedName
    );
    await indexStorageAsset({
      id: assetId,
      name: normalizedName,
      path: fallbackResult.url,
      url: fallbackResult.url,
      kind,
      contentType,
      sizeBytes: fallbackResult.size,
      provider: 'server',
      uploadedBy: user.uid,
    });
    options?.onFallback?.(
      'Stored on server media storage (Firebase Cloud Storage unavailable).'
    );
    return fallbackResult.url;
  }
}

async function fetchMusicR2Status(): Promise<R2Status> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    return { configured: false, bucket: null, hasPublicUrl: false, publicUrl: null };
  }
  try {
    const res = await fetchAdminApiWithRetry(
      '/api/music/r2/status',
      {},
      'Log in before uploading songs.'
    );
    if (!res.ok) {
      return { configured: false, bucket: null, hasPublicUrl: false, publicUrl: null };
    }
    return (await res.json()) as R2Status;
  } catch {
    return { configured: false, bucket: null, hasPublicUrl: false, publicUrl: null };
  }
}

export async function uploadMusicMediaFile(
  rawFile: File,
  kind: 'audio' | 'image',
  onProgress?: (percent: number) => void,
  options?: {
    isAdmin?: boolean;
    onFallback?: (notice: string) => void;
  }
): Promise<string> {
  const user = await getAuthenticatedUser('You must log in before uploading songs.');
  if (rawFile.size <= 0) {
    throw new Error('Selected file is empty.');
  }

  const normalizedImage = kind === 'image' ? await normalizeImageFileForUpload(rawFile) : null;
  const file = normalizedImage ? normalizedImage.file : rawFile;
  const decodedInBrowser = normalizedImage ? normalizedImage.decodedInBrowser : false;
  const needsServerConversion = normalizedImage ? normalizedImage.needsServerConversion : false;

  let ext = resolveEffectiveExtension(file, kind);
  if (kind === 'image' && !ext) {
    ext = '.img';
  }
  if (kind === 'audio' && file.type.startsWith('video/') && !AUDIO_EXTENSIONS.has(ext)) {
    throw new Error('Music is audio-only. Video files are not allowed.');
  }

  const allowedExts = kind === 'audio' ? AUDIO_EXTENSIONS : IMAGE_EXTENSIONS;
  if (kind !== 'image' && (!ext || !allowedExts.has(ext))) {
    throw new Error('Music is audio-only. Upload MP3, WAV, AAC, M4A, OGG, or FLAC.');
  }

  const maxBytes = kind === 'audio' ? MAX_AUDIO_BYTES : MAX_IMAGE_BYTES;
  if (file.size > maxBytes) {
    throw new Error(
      kind === 'audio'
        ? 'Song file exceeds the 100 MB upload limit.'
        : 'Artwork image exceeds the 15 MB upload limit.'
    );
  }

  const safeBase = sanitizeId(file.name.replace(/\.[^.]+$/, '')).slice(0, 60);
  const normalizedName = getFileExtension(file.name) === ext ? file.name : `${safeBase}${ext}`;
  const timestamp = Date.now();
  const assetId = sanitizeId(`music-${kind}-${timestamp}-${safeBase}`);
  const folder = kind === 'audio' ? 'media/audio' : 'media/posters';
  const objectPath = `${folder}/${timestamp}-${safeBase}${ext}`;
  const contentType = inferContentType(file, kind, ext);

  const fallbackToServerMusicUpload = async (notice: string): Promise<string> => {
    const fallbackResult = await uploadViaServerEndpoint(
      file,
      kind,
      user,
      onProgress,
      '/api/music/upload',
      normalizedName
    );
    if (kind === 'image') {
      const verification = await verifyUploadedImageAccessible(fallbackResult.url, decodedInBrowser);
      if (verification.ok === false) {
        throw new Error(verification.reason);
      }
    }
    if (options?.isAdmin) {
      await indexStorageAsset({
        id: assetId,
        name: fallbackResult.filename || normalizedName,
        path: fallbackResult.url,
        url: fallbackResult.url,
        kind,
        contentType:
          kind === 'image'
            ? inferContentType(file, 'image', getFileExtension(fallbackResult.url) || ext)
            : contentType,
        sizeBytes: fallbackResult.size,
        provider: 'server',
        uploadedBy: user.uid,
      });
    }
    options?.onFallback?.(notice);
    return fallbackResult.url;
  };

  const r2Status = await fetchMusicR2Status();
  if (r2Status.configured) {
    try {
      const r2Uploaded = needsServerConversion
        ? await uploadViaR2Proxy(file, kind, '', user, onProgress, '/api/music/r2/upload')
        : await uploadToR2(file, kind, contentType, user, onProgress, {
            presign: '/api/music/r2/presign',
            proxy: '/api/music/r2/upload',
          });
      if (kind === 'image') {
        const verification = await verifyUploadedImageAccessible(r2Uploaded.url, decodedInBrowser || needsServerConversion);
        if (verification.ok === false) {
          return await fallbackToServerMusicUpload('Stored artwork on server media storage.');
        }
      }
      if (options?.isAdmin) {
        await indexStorageAsset({
          id: assetId,
          name: normalizedName,
          path: r2Uploaded.key,
          url: r2Uploaded.url,
          kind,
          contentType,
          sizeBytes: r2Uploaded.size,
          provider: 'r2',
          uploadedBy: user.uid,
        });
      }
      return r2Uploaded.url;
    } catch {
      if (kind === 'image') {
        return await fallbackToServerMusicUpload('Stored artwork on server media storage.');
      }
    }
  }

  if (kind === 'image' && needsServerConversion) {
    return await fallbackToServerMusicUpload('Converted and stored artwork on server media storage.');
  }

  try {
    const url = await uploadToFirebaseStorageWithWatchdog({
      objectPath,
      file,
      contentType,
      onProgress,
      stallTimeoutMs: 4500,
    });

    if (kind === 'image') {
      const verification = await verifyUploadedImageAccessible(url, decodedInBrowser);
      if (verification.ok === false) {
        return await fallbackToServerMusicUpload('Stored artwork on server media storage.');
      }
    }

    if (options?.isAdmin) {
      await indexStorageAsset({
        id: assetId,
        name: normalizedName,
        path: objectPath,
        url,
        kind,
        contentType,
        sizeBytes: file.size,
        provider: 'firebase',
        uploadedBy: user.uid,
      });
    }
    onProgress?.(100);
    return url;
  } catch {
    return await fallbackToServerMusicUpload('Stored on server media storage.');
  }
}

export function subscribeToStorageAssets(
  onData: (assets: StorageAssetRecord[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'storage_files';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: StorageAssetRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        const ts = data.createdAt as Timestamp | undefined;
        const provider =
          data.provider === 'r2'
            ? 'r2'
            : data.provider === 'server'
            ? 'server'
            : 'firebase';
        return {
          id: String(data.id ?? d.id),
          name: String(data.name ?? 'file'),
          path: String(data.path ?? ''),
          url: String(data.url ?? ''),
          kind: data.kind === 'image' ? 'image' : data.kind === 'audio' ? 'audio' : 'video',
          contentType: String(data.contentType ?? 'application/octet-stream'),
          sizeBytes: Number(data.sizeBytes ?? 0),
          provider,
          uploadedBy: typeof data.uploadedBy === 'string' ? data.uploadedBy : undefined,
          createdAt: ts ?? null,
          createdAtMs: ts ? ts.toMillis() : Date.now(),
          isIndexed: true,
        };
      });
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function fetchR2StorageObjects(): Promise<StorageAssetRecord[]> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) return [];
  try {
    const res = await fetchAdminApiWithRetry(
      '/api/admin/r2/objects',
      {},
      'Admin authentication required.'
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      configured?: boolean;
      files?: Array<{
        id: string;
        name: string;
        path: string;
        url: string;
        kind: 'video' | 'image' | 'audio';
        contentType: string;
        sizeBytes: number;
        provider: 'r2';
        createdAtMs?: number;
      }>;
    };
    return (data.files ?? []).map((f) => ({
      ...f,
      isIndexed: false,
    }));
  } catch {
    return [];
  }
}

export async function fetchServerStorageFiles(): Promise<StorageAssetRecord[]> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) return [];
  const res = await fetchAdminApiWithRetry(
    '/api/admin/storage',
    {},
    'Admin authentication required.'
  );
  if (!res.ok) return [];
  const data = (await res.json()) as {
    files?: Array<{
      id: string;
      name: string;
      path: string;
      url: string;
      kind: 'video' | 'image' | 'audio';
      contentType: string;
      sizeBytes: number;
      provider: 'server';
      createdAtMs?: number;
    }>;
  };
  return (data.files ?? []).map((f) => ({
    ...f,
    isIndexed: false,
  }));
}

export async function listFirebaseStorageObjects(): Promise<StorageAssetRecord[]> {
  const folders: Array<{ path: string; kind: 'video' | 'image' | 'audio' }> = [
    { path: 'media/videos', kind: 'video' },
    { path: 'media/audio', kind: 'audio' },
    { path: 'media/posters', kind: 'image' },
  ];

  const collected: StorageAssetRecord[] = [];

  for (const folder of folders) {
    try {
      const res = await listAll(ref(storage, folder.path));
      const itemRecords = await Promise.all(
        res.items.map(async (itemRef): Promise<StorageAssetRecord | null> => {
          try {
            const [meta, url] = await Promise.all([
              getMetadata(itemRef),
              getDownloadURL(itemRef),
            ]);
            const createdMs = meta.timeCreated ? Date.parse(meta.timeCreated) : Date.now();
            return {
              id: sanitizeId(`fb-${itemRef.fullPath}`),
              name: itemRef.name,
              path: itemRef.fullPath,
              url,
              kind: folder.kind,
              contentType:
                meta.contentType ||
                (folder.kind === 'video'
                  ? 'video/mp4'
                  : folder.kind === 'audio'
                  ? 'audio/mpeg'
                  : 'image/jpeg'),
              sizeBytes: Number(meta.size || 0),
              provider: 'firebase',
              createdAtMs: Number.isFinite(createdMs) ? createdMs : Date.now(),
              isIndexed: false,
            };
          } catch {
            return null;
          }
        })
      );
      for (const rec of itemRecords) {
        if (rec) collected.push(rec);
      }
    } catch {
      // Bucket may not be initialized or listed yet
    }
  }

  return collected;
}

export async function deleteStorageAsset(asset: StorageAssetRecord): Promise<void> {
  if (asset.provider === 'r2' && asset.path) {
    const res = await fetchAdminApiWithRetry(
      '/api/admin/r2/object',
      {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: asset.path }),
      },
      'Admin authentication required.'
    );
    if (!res.ok && res.status !== 404) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error || 'Failed to delete Cloudflare R2 object.');
    }
  } else if (asset.provider === 'firebase' && asset.path) {
    try {
      await deleteObject(ref(storage, asset.path));
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (!code.includes('storage/object-not-found')) {
        throw err instanceof Error ? err : new Error('Failed to delete file from Firebase Storage.');
      }
    }
  } else if (asset.provider === 'server') {
    const rawName = asset.path.startsWith('/uploads/')
      ? asset.path.slice('/uploads/'.length)
      : asset.url.startsWith('/uploads/')
      ? asset.url.slice('/uploads/'.length)
      : asset.name;
    const res = await fetchAdminApiWithRetry(
      `/api/admin/storage/${encodeURIComponent(rawName)}`,
      { method: 'DELETE' },
      'Admin authentication required.'
    );
    if (!res.ok && res.status !== 404) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error || 'Failed to delete local server file.');
    }
  }

  if (asset.isIndexed) {
    try {
      await deleteDoc(doc(db, 'storage_files', asset.id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `storage_files/${asset.id}`);
    }
  }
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
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SubmitAgentRegistrationInput {
  fullName: string;
  phone: string;
  location: string;
  businessName?: string;
}

function mapServerAgentRegistration(raw: Record<string, unknown>): AgentRegistrationRecord {
  const createdMs = typeof raw.createdAtMs === 'number' && Number.isFinite(raw.createdAtMs) ? raw.createdAtMs : 0;
  const updatedMs = typeof raw.updatedAtMs === 'number' && Number.isFinite(raw.updatedAtMs) ? raw.updatedAtMs : 0;
  const status =
    raw.status === 'approved' || raw.status === 'rejected' ? raw.status : 'pending';
  return {
    id: typeof raw.id === 'string' ? raw.id : '',
    userId: typeof raw.userId === 'string' ? raw.userId : '',
    userEmail: typeof raw.userEmail === 'string' ? raw.userEmail : '',
    fullName: typeof raw.fullName === 'string' ? raw.fullName : '',
    phone: typeof raw.phone === 'string' ? raw.phone : '',
    location: typeof raw.location === 'string' ? raw.location : '',
    businessName: typeof raw.businessName === 'string' ? raw.businessName : '',
    status,
    createdAt: createdMs > 0 ? Timestamp.fromMillis(createdMs) : null,
    updatedAt: updatedMs > 0 ? Timestamp.fromMillis(updatedMs) : null,
  };
}

export async function submitAgentRegistration(
  user: User,
  input: SubmitAgentRegistrationInput,
  options?: {
    hasActiveAgentSubscription?: boolean;
    isAdmin?: boolean;
  }
): Promise<AgentRegistrationRecord> {
  if (!user || user.isAnonymous) {
    throw new Error('Please sign in with Google or email to save your agent registration.');
  }
  if (options && !options.isAdmin && options.hasActiveAgentSubscription === false) {
    throw new Error('Please subscribe to the Agent Pass first before saving your agent registration.');
  }

  const fullName = input.fullName.trim().slice(0, 120);
  const phone = input.phone.trim().slice(0, 32);
  const location = input.location.trim().slice(0, 120);
  const businessName = (input.businessName || '').trim().slice(0, 120);
  const userEmail = (user.email || '').trim().slice(0, 200);

  if (!fullName) {
    throw new Error('Enter your full name to save your agent registration.');
  }
  if (phone.length < 7) {
    throw new Error('Enter a valid Uganda mobile number (e.g. 0783018655).');
  }
  if (!location) {
    throw new Error('Enter your town or district (e.g. Kampala, Gulu, Lira).');
  }

  const randomSuffix = Math.random().toString(36).slice(2, 8).replace(/[^a-z0-9]/g, '') || 'reg';
  const id = `agent-${Date.now().toString(36)}-${randomSuffix}`;
  const path = `agent_registrations/${id}`;

  const payload = {
    id,
    userId: user.uid,
    userEmail,
    fullName,
    phone,
    location,
    businessName,
    status: 'pending' as AgentRegistrationStatus,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  let firestoreError: unknown = null;
  let serverError: unknown = null;
  let firestoreSaved = false;
  let serverSavedRecord: AgentRegistrationRecord | null = null;

  const firestorePromise = setDoc(doc(db, 'agent_registrations', id), payload)
    .then(() => {
      firestoreSaved = true;
    })
    .catch((err) => {
      firestoreError = err;
    });

  const serverPromise = (async () => {
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/agent-registrations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          id,
          fullName,
          phone,
          location,
          businessName,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        registration?: Record<string, unknown>;
      };
      if (!res.ok || !data.registration) {
        throw new Error(data.error || `Server save failed (${res.status}).`);
      }
      serverSavedRecord = mapServerAgentRegistration(data.registration);
    } catch (err) {
      serverError = err;
    }
  })();

  await Promise.all([firestorePromise, serverPromise]);

  if (serverSavedRecord) {
    return serverSavedRecord;
  }

  if (firestoreSaved) {
    return {
      id,
      userId: user.uid,
      userEmail,
      fullName,
      phone,
      location,
      businessName,
      status: 'pending',
    };
  }

  if (serverError instanceof Error && serverError.message) {
    throw serverError;
  }

  handleFirestoreError(firestoreError, OperationType.CREATE, path);
}

export async function fetchServerAgentRegistrations(user: User): Promise<AgentRegistrationRecord[]> {
  if (!user || user.isAnonymous) return [];
  try {
    const idToken = await user.getIdToken();
    const res = await fetch('/api/agent-registrations', {
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });
    if (!res.ok) return [];
    const data = (await res.json().catch(() => ({}))) as {
      registrations?: Array<Record<string, unknown>>;
    };
    if (!Array.isArray(data.registrations)) return [];
    return data.registrations.map(mapServerAgentRegistration).filter((r) => Boolean(r.id));
  } catch {
    return [];
  }
}

export function subscribeToAgentRegistrations(
  onData: (registrations: AgentRegistrationRecord[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'agent_registrations';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(
        snapshot.docs.map((d) => {
          const data = d.data() as Partial<AgentRegistrationRecord>;
          return {
            id: typeof data.id === 'string' && data.id ? data.id : d.id,
            userId: typeof data.userId === 'string' ? data.userId : '',
            userEmail: typeof data.userEmail === 'string' ? data.userEmail : '',
            fullName: typeof data.fullName === 'string' ? data.fullName : '',
            phone: typeof data.phone === 'string' ? data.phone : '',
            location: typeof data.location === 'string' ? data.location : '',
            businessName: typeof data.businessName === 'string' ? data.businessName : '',
            status:
              data.status === 'approved' || data.status === 'rejected'
                ? data.status
                : 'pending',
            createdAt: data.createdAt ?? null,
            updatedAt: data.updatedAt ?? null,
          };
        })
      );
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function adminUpdateAgentRegistrationStatus(
  registrationId: string,
  status: AgentRegistrationStatus
): Promise<void> {
  const path = `agent_registrations/${registrationId}`;
  let firestoreOk = false;
  let firestoreError: unknown = null;
  let serverOk = false;
  let serverError: unknown = null;

  const fsTask = updateDoc(doc(db, 'agent_registrations', registrationId), {
    status,
    updatedAt: serverTimestamp(),
  })
    .then(() => {
      firestoreOk = true;
    })
    .catch((err) => {
      firestoreError = err;
    });

  const serverTask = (async () => {
    const user = auth.currentUser;
    if (!user) return;
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/agent-registrations/${encodeURIComponent(registrationId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        serverOk = true;
      } else if (res.status !== 404) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        serverError = new Error(data.error || `Unable to update status (${res.status}).`);
      }
    } catch (err) {
      serverError = err;
    }
  })();

  await Promise.all([fsTask, serverTask]);

  if (firestoreOk || serverOk) {
    return;
  }
  if (serverError instanceof Error) {
    throw serverError;
  }
  handleFirestoreError(firestoreError, OperationType.UPDATE, path);
}

export async function adminDeleteAgentRegistration(registrationId: string): Promise<void> {
  const path = `agent_registrations/${registrationId}`;
  let firestoreOk = false;
  let firestoreError: unknown = null;
  let serverOk = false;
  let serverError: unknown = null;

  const fsTask = deleteDoc(doc(db, 'agent_registrations', registrationId))
    .then(() => {
      firestoreOk = true;
    })
    .catch((err) => {
      firestoreError = err;
    });

  const serverTask = (async () => {
    const user = auth.currentUser;
    if (!user) return;
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/agent-registrations/${encodeURIComponent(registrationId)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      });
      if (res.ok) {
        serverOk = true;
      } else {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        serverError = new Error(data.error || `Unable to delete registration (${res.status}).`);
      }
    } catch (err) {
      serverError = err;
    }
  })();

  await Promise.all([fsTask, serverTask]);

  if (firestoreOk || serverOk) {
    return;
  }
  if (serverError instanceof Error) {
    throw serverError;
  }
  handleFirestoreError(firestoreError, OperationType.DELETE, path);
}

export interface AdminAgentRegistrationInput {
  fullName: string;
  phone: string;
  location: string;
  businessName?: string;
  userEmail?: string;
  status: AgentRegistrationStatus;
}

export async function adminUpdateAgentRegistration(
  registrationId: string,
  updates: AdminAgentRegistrationInput
): Promise<void> {
  const fullName = updates.fullName.trim().slice(0, 120);
  const phone = updates.phone.trim().slice(0, 32);
  const location = updates.location.trim().slice(0, 120);
  const businessName = (updates.businessName || '').trim().slice(0, 120);
  const userEmail = (updates.userEmail || '').trim().slice(0, 200);

  if (!fullName) throw new Error('Agent full name cannot be empty.');
  if (phone.length < 7) throw new Error('Enter a valid Uganda mobile number (e.g. 0783018655).');
  if (!location) throw new Error('Town or district cannot be empty.');

  const path = `agent_registrations/${registrationId}`;
  let firestoreOk = false;
  let firestoreError: unknown = null;
  let serverOk = false;
  let serverError: unknown = null;

  const fsTask = updateDoc(doc(db, 'agent_registrations', registrationId), {
    fullName,
    phone,
    location,
    businessName,
    userEmail,
    status: updates.status,
    updatedAt: serverTimestamp(),
  })
    .then(() => {
      firestoreOk = true;
    })
    .catch((err) => {
      firestoreError = err;
    });

  const serverTask = (async () => {
    const user = auth.currentUser;
    if (!user) return;
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/agent-registrations/${encodeURIComponent(registrationId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          fullName,
          phone,
          location,
          businessName,
          userEmail,
          status: updates.status,
        }),
      });
      if (res.ok) {
        serverOk = true;
      } else if (res.status !== 404) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        serverError = new Error(data.error || `Unable to update agent (${res.status}).`);
      }
    } catch (err) {
      serverError = err;
    }
  })();

  await Promise.all([fsTask, serverTask]);

  if (firestoreOk || serverOk) {
    return;
  }
  if (serverError instanceof Error) {
    throw serverError;
  }
  handleFirestoreError(firestoreError, OperationType.UPDATE, path);
}

export async function adminCreateAgentRegistration(
  adminUid: string,
  adminEmail: string,
  input: AdminAgentRegistrationInput
): Promise<void> {
  const fullName = input.fullName.trim().slice(0, 120);
  const phone = input.phone.trim().slice(0, 32);
  const location = input.location.trim().slice(0, 120);
  const businessName = (input.businessName || '').trim().slice(0, 120);
  const userEmail = (input.userEmail || adminEmail || '').trim().slice(0, 200);

  if (!fullName) throw new Error('Agent full name is required.');
  if (phone.length < 7) throw new Error('Enter a valid Uganda mobile number (e.g. 0783018655).');
  if (!location) throw new Error('Town or district is required.');

  const randomSuffix = Math.random().toString(36).slice(2, 8).replace(/[^a-z0-9]/g, '') || 'reg';
  const id = `agent-${Date.now().toString(36)}-${randomSuffix}`;
  const path = `agent_registrations/${id}`;

  let firestoreOk = false;
  let firestoreError: unknown = null;
  let serverOk = false;
  let serverError: unknown = null;

  const fsTask = setDoc(doc(db, 'agent_registrations', id), {
    id,
    userId: adminUid,
    userEmail,
    fullName,
    phone,
    location,
    businessName,
    status: input.status,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })
    .then(() => {
      firestoreOk = true;
    })
    .catch((err) => {
      firestoreError = err;
    });

  const serverTask = (async () => {
    const user = auth.currentUser;
    if (!user) return;
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/agent-registrations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          id,
          fullName,
          phone,
          location,
          businessName,
          userEmail,
          status: input.status,
        }),
      });
      if (res.ok) {
        serverOk = true;
      } else {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        serverError = new Error(data.error || `Unable to create agent (${res.status}).`);
      }
    } catch (err) {
      serverError = err;
    }
  })();

  await Promise.all([fsTask, serverTask]);

  if (firestoreOk || serverOk) {
    return;
  }
  if (serverError instanceof Error) {
    throw serverError;
  }
  handleFirestoreError(firestoreError, OperationType.CREATE, path);
}

export async function adminIndexStorageAssets(
  assets: StorageAssetRecord[],
  adminUid: string
): Promise<number> {
  const unindexed = assets.filter((a) => !a.isIndexed && a.url && a.path);
  if (unindexed.length === 0) return 0;

  let indexed = 0;
  const chunkSize = 40;
  for (let i = 0; i < unindexed.length; i += chunkSize) {
    const slice = unindexed.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const asset of slice) {
      const id = sanitizeId(asset.id || `${asset.provider}-${asset.path}`) || `asset-${Date.now()}`;
      const sizeBytes = Math.max(1, Math.min(5368709120, Math.round(asset.sizeBytes || 1)));
      batch.set(doc(db, 'storage_files', id), {
        id,
        name: (asset.name || id).trim().slice(0, 240),
        path: asset.path.trim().slice(0, 500),
        url: asset.url.trim().slice(0, 1000),
        kind: asset.kind,
        contentType: (asset.contentType || 'application/octet-stream').trim().slice(0, 120),
        sizeBytes,
        provider: asset.provider,
        uploadedBy: adminUid,
        createdAt: serverTimestamp(),
      });
      indexed += 1;
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'storage_files');
    }
  }
  return indexed;
}

export async function adminClearExpiredAgentExclusives(
  items: CatalogItem[]
): Promise<number> {
  const now = Date.now();
  const expired = items.filter(
    (item) =>
      typeof item.agentExclusiveUntilMs === 'number' &&
      item.agentExclusiveUntilMs > 0 &&
      item.agentExclusiveUntilMs <= now
  );
  if (expired.length === 0) return 0;

  let fixed = 0;
  for (const item of expired) {
    await upsertCatalogItem(
      {
        ...item,
        clearAgentExclusive: true,
        agentExclusiveUntilMs: undefined,
        agentAutoTargets: undefined,
      },
      true
    );
    fixed += 1;
  }
  return fixed;
}

export async function adminSyncServerAgentMoviesToFirestore(
  firestoreCatalog: CatalogItem[]
): Promise<number> {
  const serverMovies = await fetchServerAgentMovies();
  if (serverMovies.length === 0) return 0;

  const existingIds = new Set(firestoreCatalog.map((item) => item.id));
  const missing = serverMovies.filter((item) => !existingIds.has(item.id));
  if (missing.length === 0) return 0;

  let synced = 0;
  for (const item of missing) {
    const id = sanitizeId(item.id);
    if (!id) continue;
    const payload: Record<string, unknown> = {
      id,
      title: item.title.trim().slice(0, 120),
      year: Math.min(2100, Math.max(1900, Math.round(item.year || 2026))),
      type: item.type,
      genre: (item.genre || 'Nigerian').trim().slice(0, 40),
      duration: (item.duration || 'Full Movie').trim().slice(0, 40),
      rating: (item.rating || 'PG-13').trim().slice(0, 20),
      poster: sanitizePosterUrl(item.poster).slice(0, 500),
      cast: (item.cast || []).slice(0, 20),
      synopsis: (item.synopsis || `${item.title} (${item.year})`).trim().slice(0, 1000),
      streamUrl: sanitizeMediaUrl(item.streamUrl),
      downloadUrl: sanitizeMediaUrl(item.downloadUrl),
      ...(item.type === 'series' && item.episodes ? { episodes: item.episodes } : {}),
      ...(typeof item.agentExclusiveUntilMs === 'number'
        ? { agentExclusiveUntilMs: Math.round(item.agentExclusiveUntilMs) }
        : {}),
      ...(item.agentAutoTargets && item.agentAutoTargets.length > 0
        ? { agentAutoTargets: item.agentAutoTargets }
        : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'catalog', id), payload);
      synced += 1;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `catalog/${id}`);
    }
  }
  return synced;
}

export const MIGRATION_SNAPSHOT_META = {
  sourceProjectId: migrationSnapshot.sourceProjectId,
  catalogCount: migrationSnapshot.catalog.length,
  settingsCount: Object.keys(migrationSnapshot.settings || {}).length,
} as const;

export interface MigrationImportResult {
  catalogCreated: number;
  catalogUpdated: number;
  settingsImported: number;
}

export async function importMigrationSnapshot(
  adminUid: string
): Promise<MigrationImportResult> {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.emailVerified || !isBootstrappedAdminEmail(currentUser.email)) {
    throw new Error('Only a verified root owner account can import the migration snapshot.');
  }

  let catalogCreated = 0;
  let catalogUpdated = 0;
  let settingsImported = 0;

  for (const rawItem of migrationSnapshot.catalog) {
    const id = String(rawItem.id || '').trim().slice(0, 128);
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) continue;

    const item = rawItem as Record<string, unknown>;
    const yearRaw = Number(item.year);
    const year = Number.isInteger(yearRaw) && yearRaw >= 1900 && yearRaw <= 2100 ? yearRaw : 2026;
    const typeVal = String(item.type || 'movie');
    const safeType: CatalogItem['type'] =
      typeVal === 'series' ||
      typeVal === 'live-tv' ||
      typeVal === 'music' ||
      typeVal === 'short'
        ? typeVal
        : 'movie';
    const castList = Array.isArray(item.cast)
      ? item.cast
          .map((entry) => String(entry || '').trim().slice(0, 80))
          .filter(Boolean)
          .slice(0, 20)
      : [];

    const baseFields: Record<string, unknown> = {
      title: String(item.title || id).trim().slice(0, 120),
      year,
      type: safeType,
      genre: String(item.genre || 'Drama').trim().slice(0, 40),
      duration: String(item.duration || 'Full Movie').trim().slice(0, 40),
      rating: String(item.rating || 'PG').trim().slice(0, 20),
      poster: String(item.poster || '/images/wanluo-movies-logo.png').trim().slice(0, 500),
      cast: castList,
      synopsis: String(item.synopsis || item.title || id).trim().slice(0, 1000),
      updatedAt: serverTimestamp(),
    };

    if (typeof item.streamUrl === 'string' && item.streamUrl.trim()) {
      baseFields.streamUrl = item.streamUrl.trim().slice(0, 1000);
    }
    if (typeof item.downloadUrl === 'string' && item.downloadUrl.trim()) {
      baseFields.downloadUrl = item.downloadUrl.trim().slice(0, 1000);
    }
    if (Array.isArray(item.episodes) && item.episodes.length > 0) {
      baseFields.episodes = item.episodes.slice(0, 50);
    }

    const docRef = doc(db, 'catalog', id);
    try {
      const existingSnap = await getDoc(docRef);
      if (existingSnap.exists()) {
        await updateDoc(docRef, baseFields);
        catalogUpdated += 1;
      } else {
        await setDoc(docRef, {
          id,
          ...baseFields,
          createdAt: serverTimestamp(),
        });
        catalogCreated += 1;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `catalog/${id}`);
    }
  }

  const settingsEntries = (migrationSnapshot.settings || {}) as Record<
    string,
    Record<string, unknown> | undefined
  >;

  if (settingsEntries.appearance) {
    const rawApp = settingsEntries.appearance;
    const allowedAppearance: Record<string, unknown> = {
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    };
    const appearanceKeys = [
      'navigationLabels',
      'navigationItems',
      'navigationStyle',
      'fontStyle',
      'dismissedDefaultCatalogIds',
      'promoAds',
      'featuredSlides',
      'branding',
      'theme',
      'welcomeAd',
      'homeSections',
      'footer',
      'agentPage',
    ];
    for (const k of appearanceKeys) {
      if (k in rawApp && rawApp[k] !== undefined) {
        allowedAppearance[k] = rawApp[k];
      }
    }
    try {
      await setDoc(doc(db, 'settings', 'appearance'), allowedAppearance);
      settingsImported += 1;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'settings/appearance');
    }
  }

  if (settingsEntries.pricing) {
    const rawPricing = settingsEntries.pricing;
    const allowedPricing: Record<string, unknown> = {
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    };
    const pricingKeys = [
      'plans',
      'thirtyMinsUgx',
      'perMovieUgx',
      'allMoviesUgx',
      'musicUploadUgx',
    ];
    for (const k of pricingKeys) {
      if (k in rawPricing && rawPricing[k] !== undefined) {
        allowedPricing[k] = rawPricing[k];
      }
    }
    try {
      await setDoc(doc(db, 'settings', 'pricing'), allowedPricing);
      settingsImported += 1;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'settings/pricing');
    }
  }

  if (settingsEntries.payment) {
    const rawPayment = settingsEntries.payment;
    const allowedPayment: Record<string, unknown> = {
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    };
    const paymentKeys = [
      'paymentBackendUrl',
      'activeGatewayId',
      'activeGatewayName',
      'activeCheckoutMode',
      'activePhoneRequired',
      'activeNetworks',
    ];
    for (const k of paymentKeys) {
      if (k in rawPayment && rawPayment[k] !== undefined) {
        allowedPayment[k] = rawPayment[k];
      }
    }
    try {
      await setDoc(doc(db, 'settings', 'payment'), allowedPayment);
      settingsImported += 1;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'settings/payment');
    }
  }

  return { catalogCreated, catalogUpdated, settingsImported };
}
