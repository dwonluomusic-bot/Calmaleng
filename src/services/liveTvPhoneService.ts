import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  type Timestamp,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { getApiAuthHeaders, getCurrentNeonUser } from './neonAuth';

export const LIVE_TV_PHONE_STORAGE_KEY = 'calmaleng-live-tv-phone';
const SAVED_PHONE_STORAGE_KEY = 'calmaleng-saved-phone';
const PHONE_PATTERN = /^[0-9+()\- ]{7,32}$/;

export interface LiveTvPhoneRecord {
  id: string;
  userId: string;
  userEmail: string;
  displayName: string;
  phone: string;
  channelId: string;
  channelTitle: string;
  source?: 'firestore' | 'server';
  createdAtMs: number;
  createdAt?: Timestamp | null;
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
  const currentUser = input.user ?? auth.currentUser;
  const isSignedInMember = Boolean(currentUser && !currentUser.isAnonymous);
  const userEmail = isSignedInMember ? (currentUser?.email || '').trim().slice(0, 200) : '';
  const displayName = isSignedInMember
    ? (currentUser?.displayName || currentUser?.email?.split('@')[0] || 'Member').trim().slice(0, 120)
    : 'Guest Viewer';
  const nowMs = Date.now();

  let serverSaved: LiveTvPhoneRecord | null = null;
  let serverErr: unknown = null;
  let firestoreSaved = false;
  let firestoreErr: unknown = null;

  const serverPromise = (async () => {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (isSignedInMember || getCurrentNeonUser()) {
        const authHeaders = await getApiAuthHeaders(false).catch(() => ({} as Record<string, string>));
        Object.assign(headers, authHeaders);
      }
      const res = await fetch('/api/live-tv-phones', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          id,
          phone,
          channelId,
          channelTitle,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        entry?: Record<string, unknown>;
      };
      if (!res.ok || !data.entry) {
        throw new Error(data.error || `Unable to save phone number (${res.status}).`);
      }
      serverSaved = mapServerRecord(data.entry);
    } catch (err) {
      serverErr = err;
    }
  })();

  const firestorePromise = isSignedInMember && currentUser
    ? (async () => {
        const path = `live_tv_phones/${id}`;
        try {
          await setDoc(doc(db, 'live_tv_phones', id), {
            id,
            userId: currentUser.uid,
            userEmail,
            displayName,
            phone,
            channelId,
            channelTitle,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          firestoreSaved = true;
        } catch (err) {
          firestoreErr = err;
          if (!serverSaved) {
            console.warn('Firestore live_tv_phones write warning:', path, err);
          }
        }
      })()
    : Promise.resolve();

  await Promise.all([serverPromise, firestorePromise]);

  if (serverSaved || firestoreSaved) {
    saveStoredLiveTvPhone(phone);
    return (
      serverSaved ?? {
        id,
        userId: currentUser?.uid || 'guest',
        userEmail,
        displayName,
        phone,
        channelId,
        channelTitle,
        source: 'firestore',
        createdAtMs: nowMs,
      }
    );
  }

  if (serverErr instanceof Error && serverErr.message) {
    throw serverErr;
  }
  if (firestoreErr) {
    handleFirestoreError(firestoreErr, OperationType.CREATE, `live_tv_phones/${id}`);
  }
  throw new Error('Unable to save your phone number. Please try again.');
}

export async function fetchServerLiveTvPhones(user?: User | null): Promise<LiveTvPhoneRecord[]> {
  if ((!user || user.isAnonymous) && !getCurrentNeonUser()) return [];
  try {
    const authHeaders = await getApiAuthHeaders(false);
    if (!authHeaders.Authorization) return [];
    const res = await fetch('/api/live-tv-phones', {
      headers: authHeaders,
    });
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
  onError?: (err: unknown) => void
): () => void {
  const path = 'live_tv_phones';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(
        snapshot.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const createdTs = data.createdAt as Timestamp | null | undefined;
          const createdAtMs =
            createdTs && typeof createdTs.toMillis === 'function'
              ? createdTs.toMillis()
              : Date.now();
          return {
            id: typeof data.id === 'string' && data.id ? data.id : d.id,
            userId: typeof data.userId === 'string' ? data.userId : 'guest',
            userEmail: typeof data.userEmail === 'string' ? data.userEmail : '',
            displayName: typeof data.displayName === 'string' ? data.displayName : 'Member',
            phone: typeof data.phone === 'string' ? data.phone : '',
            channelId: typeof data.channelId === 'string' ? data.channelId : 'live-tv',
            channelTitle: typeof data.channelTitle === 'string' ? data.channelTitle : 'Live TV',
            source: 'firestore',
            createdAtMs,
            createdAt: createdTs ?? null,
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

export async function adminDeleteLiveTvPhone(entryId: string, user?: User | null): Promise<void> {
  const path = `live_tv_phones/${entryId}`;
  let fsOk = false;
  let serverOk = false;
  let fsErr: unknown = null;
  let serverErr: unknown = null;

  const fsTask = deleteDoc(doc(db, 'live_tv_phones', entryId))
    .then(() => {
      fsOk = true;
    })
    .catch((err) => {
      fsErr = err;
    });

  const activeUser = user ?? auth.currentUser;
  const serverTask = activeUser || getCurrentNeonUser()
    ? (async () => {
        try {
          const authHeaders = await getApiAuthHeaders(false);
          if (!authHeaders.Authorization) return;
          const res = await fetch(`/api/live-tv-phones/${encodeURIComponent(entryId)}`, {
            method: 'DELETE',
            headers: authHeaders,
          });
          if (res.ok || res.status === 404) {
            serverOk = true;
          } else {
            const data = (await res.json().catch(() => ({}))) as { error?: string };
            serverErr = new Error(data.error || `Unable to delete entry (${res.status}).`);
          }
        } catch (err) {
          serverErr = err;
        }
      })()
    : Promise.resolve();

  await Promise.all([fsTask, serverTask]);

  if (fsOk || serverOk) return;
  if (serverErr instanceof Error) throw serverErr;
  if (fsErr) handleFirestoreError(fsErr, OperationType.DELETE, path);
}
