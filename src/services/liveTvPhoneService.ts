import type { AuthUser as User } from '../types/auth';
import { getApiAuthHeaders, getCurrentFirebaseUser } from './firebaseAuth';
import {
  createTimestamp,
  hydrateTimestamp,
  readLocalJson,
  subscribeLocalKey,
  writeLocalJson,
  type TimestampLike,
} from './localDb';

export const LIVE_TV_PHONE_STORAGE_KEY = 'calmaleng-live-tv-phone';
const SAVED_PHONE_STORAGE_KEY = 'calmaleng-saved-phone';
const LIVE_TV_RECORDS_STORAGE_KEY = 'wanluo-local-live-tv-phones';
const PHONE_PATTERN = /^[0-9+()\- ]{7,32}$/;

export interface LiveTvPhoneRecord {
  id: string;
  userId: string;
  userEmail: string;
  displayName: string;
  phone: string;
  channelId: string;
  channelTitle: string;
  source?: 'local' | 'server';
  createdAtMs: number;
  createdAt?: TimestampLike | null;
}

export function sanitizeLiveTvPhone(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, 32);
}

export function isValidLiveTvPhone(raw: string): boolean {
  const cleaned = sanitizeLiveTvPhone(raw);
  if (!PHONE_PATTERN.test(cleaned)) return false;
  const digitCount = cleaned.replace(/\D/g, '').length;
  return digitCount >= 7 && digitCount <= 15;
}

export function readStoredLiveTvPhone(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(LIVE_TV_PHONE_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function readPrefillPhone(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (
      window.localStorage.getItem(LIVE_TV_PHONE_STORAGE_KEY) ||
      window.localStorage.getItem(SAVED_PHONE_STORAGE_KEY) ||
      ''
    );
  } catch {
    return '';
  }
}

export function saveStoredLiveTvPhone(phone: string): void {
  if (typeof window === 'undefined') return;
  try {
    const cleaned = sanitizeLiveTvPhone(phone);
    if (cleaned) {
      window.localStorage.setItem(LIVE_TV_PHONE_STORAGE_KEY, cleaned);
      if (!window.localStorage.getItem(SAVED_PHONE_STORAGE_KEY)) {
        window.localStorage.setItem(SAVED_PHONE_STORAGE_KEY, cleaned);
      }
    }
  } catch {
    // Ignore storage quota or private mode restrictions
  }
}

function makeEntryId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `ltv-${Date.now().toString(36)}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
}

function sanitizeChannelId(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return cleaned || 'live-tv';
}

function readLocalRecords(): LiveTvPhoneRecord[] {
  const list = readLocalJson<Array<Record<string, unknown>>>(LIVE_TV_RECORDS_STORAGE_KEY, []);
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => {
      const createdAtMs =
        typeof item.createdAtMs === 'number' && Number.isFinite(item.createdAtMs)
          ? item.createdAtMs
          : Date.now();
      return {
        id: typeof item.id === 'string' ? item.id : '',
        userId: typeof item.userId === 'string' ? item.userId : 'guest',
        userEmail: typeof item.userEmail === 'string' ? item.userEmail : '',
        displayName: typeof item.displayName === 'string' ? item.displayName : 'Guest Viewer',
        phone: typeof item.phone === 'string' ? item.phone : '',
        channelId: typeof item.channelId === 'string' ? item.channelId : 'live-tv',
        channelTitle: typeof item.channelTitle === 'string' ? item.channelTitle : 'Live TV',
        source: (item.source === 'server' ? 'server' : 'local') as 'local' | 'server',
        createdAtMs,
        createdAt: hydrateTimestamp(item.createdAt) || createTimestamp(createdAtMs),
      };
    })
    .filter((item) => Boolean(item.id && item.phone))
    .sort((a, b) => b.createdAtMs - a.createdAtMs);
}

function mapServerRecord(raw: Record<string, unknown>): LiveTvPhoneRecord {
  const createdAtMs =
    typeof raw.createdAtMs === 'number' && Number.isFinite(raw.createdAtMs)
      ? raw.createdAtMs
      : Date.now();
  return {
    id: typeof raw.id === 'string' ? raw.id : '',
    userId: typeof raw.userId === 'string' ? raw.userId : 'guest',
    userEmail: typeof raw.userEmail === 'string' ? raw.userEmail : '',
    displayName: typeof raw.displayName === 'string' ? raw.displayName : 'Guest Viewer',
    phone: typeof raw.phone === 'string' ? raw.phone : '',
    channelId: typeof raw.channelId === 'string' ? raw.channelId : 'live-tv',
    channelTitle: typeof raw.channelTitle === 'string' ? raw.channelTitle : 'Live TV',
    source: 'server',
    createdAtMs,
    createdAt: createTimestamp(createdAtMs),
  };
}

export async function submitLiveTvPhone(input: {
  phone: string;
  channelId: string;
  channelTitle: string;
  user?: User | null;
}): Promise<LiveTvPhoneRecord> {
  const phone = sanitizeLiveTvPhone(input.phone);
  if (!isValidLiveTvPhone(phone)) {
    throw new Error('Enter a valid phone number (e.g. 0771 234 567).');
  }

  const id = makeEntryId();
  const channelId = sanitizeChannelId(input.channelId);
  const channelTitle = (input.channelTitle || 'Live TV').trim().slice(0, 120) || 'Live TV';
  const firebaseUser = getCurrentFirebaseUser();
  const isSignedInMember = Boolean((input.user && !input.user.isAnonymous) || firebaseUser);
  const userId = input.user?.uid || firebaseUser?.uid || 'guest';
  const userEmail = isSignedInMember ? (input.user?.email || firebaseUser?.email || '').trim().slice(0, 200) : '';
  const displayName = isSignedInMember
    ? (input.user?.displayName || firebaseUser?.displayName || userEmail.split('@')[0] || 'Member').trim().slice(0, 120)
    : 'Guest Viewer';
  const nowMs = Date.now();

  const localRecord: LiveTvPhoneRecord = {
    id,
    userId,
    userEmail,
    displayName,
    phone,
    channelId,
    channelTitle,
    source: 'local',
    createdAtMs: nowMs,
    createdAt: createTimestamp(nowMs),
  };

  const existing = readLocalRecords();
  writeLocalJson(LIVE_TV_RECORDS_STORAGE_KEY, [localRecord, ...existing].slice(0, 200));
  saveStoredLiveTvPhone(phone);

  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (isSignedInMember) {
      const authHeaders = await getApiAuthHeaders(false).catch(() => ({} as Record<string, string>));
      Object.assign(headers, authHeaders);
    }
    const res = await fetch('/api/live-tv-phones', {
      method: 'POST',
      headers,
      body: JSON.stringify({ id, phone, channelId, channelTitle }),
    });
    const data = (await res.json().catch(() => ({}))) as { entry?: Record<string, unknown> };
    if (res.ok && data.entry) {
      return mapServerRecord(data.entry);
    }
  } catch {
    // Local record is already saved
  }

  return localRecord;
}

export async function fetchServerLiveTvPhones(user?: User | null): Promise<LiveTvPhoneRecord[]> {
  if ((!user || user.isAnonymous) && !getCurrentFirebaseUser()) return [];
  try {
    const authHeaders = await getApiAuthHeaders(false);
    if (!authHeaders.Authorization) return [];
    const res = await fetch('/api/live-tv-phones', { headers: authHeaders });
    if (!res.ok) return [];
    const data = (await res.json().catch(() => ({}))) as {
      entries?: Array<Record<string, unknown>>;
    };
    if (!Array.isArray(data.entries)) return [];
    return data.entries.map(mapServerRecord).filter((item) => Boolean(item.id && item.phone));
  } catch {
    return [];
  }
}

export function subscribeToLiveTvPhones(
  onData: (entries: LiveTvPhoneRecord[]) => void,
  _onError?: (err: unknown) => void
): () => void {
  return subscribeLocalKey(LIVE_TV_RECORDS_STORAGE_KEY, readLocalRecords, onData);
}

export async function adminDeleteLiveTvPhone(entryId: string, _user?: User | null): Promise<void> {
  const remaining = readLocalRecords().filter((item) => item.id !== entryId);
  writeLocalJson(LIVE_TV_RECORDS_STORAGE_KEY, remaining);
  try {
    const authHeaders = await getApiAuthHeaders(false);
    if (authHeaders.Authorization) {
      await fetch(`/api/live-tv-phones/${encodeURIComponent(entryId)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
    }
  } catch {
    // Already removed locally
  }
}
