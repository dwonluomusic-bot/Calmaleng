import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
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
  CATALOG_ITEMS,
  CatalogItem,
  Episode,
  RETIRED_DEFAULT_CATALOG_IDS,
} from '../data/catalog';
import { auth, db, handleFirestoreError, OperationType, storage } from '../firebase';
import {
  DEFAULT_SITE_APPEARANCE,
  sanitizeSiteAppearance,
  SiteAppearanceSettings,
} from '../data/siteAppearance';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'dwonluomusic@gmail.com';

export type UgandaPlanId = '1-day' | '3-days' | '1-week' | '1-month';

export const DEFAULT_UGANDA_PRICES: Record<UgandaPlanId, number> = {
  '1-day': 4000,
  '3-days': 6000,
  '1-week': 20000,
  '1-month': 50000,
};

export const UGANDA_PLAN_PRICES = DEFAULT_UGANDA_PRICES;

export function formatUgandaPlanLabel(
  planId: UgandaPlanId,
  prices: Record<UgandaPlanId, number> = DEFAULT_UGANDA_PRICES
): string {
  const titleMap: Record<UgandaPlanId, string> = {
    '1-day': '1 Day',
    '3-days': '3 Days',
    '1-week': '1 Week',
    '1-month': '1 Month',
  };
  return `${titleMap[planId]} · ${prices[planId].toLocaleString()} UGX`;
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
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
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
    trimmed.startsWith('/images/') ||
    trimmed.startsWith('/api/media/r2/')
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

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: 'user' | 'admin';
  isSubscribed: boolean;
  activePlanId: 'none' | UgandaPlanId;
  activePlanLabel: string;
  watchlist: string[];
  downloads: string[];
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SubscriptionRecord {
  id: string;
  userId: string;
  userEmail: string;
  planId: UgandaPlanId;
  planLabel: string;
  amountUgx: number;
  status: 'active' | 'paused' | 'revoked';
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface StorageAssetRecord {
  id: string;
  name: string;
  path: string;
  url: string;
  kind: 'video' | 'image';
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
  source: 'admin' | 'environment' | 'none';
}

export interface R2CredentialInput {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  publicUrl: string;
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

export function subscribeToCatalog(
  onData: (items: CatalogItem[], fromCache: boolean) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'catalog';
  const q = query(collection(db, path), orderBy('createdAt', 'asc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: CatalogItem[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id ?? d.id),
          title: String(data.title ?? ''),
          year: Number(data.year ?? 2026),
          type: data.type === 'series' ? 'series' : 'movie',
          genre: String(data.genre ?? 'Action'),
          duration: String(data.duration ?? '1h 30m'),
          rating: String(data.rating ?? 'PG-13'),
          poster: String(data.poster ?? ''),
          cast: Array.isArray(data.cast) ? data.cast.map(String) : [],
          synopsis: String(data.synopsis ?? ''),
          streamUrl: typeof data.streamUrl === 'string' ? sanitizeMediaUrl(data.streamUrl) : undefined,
          downloadUrl:
            typeof data.downloadUrl === 'string' ? sanitizeMediaUrl(data.downloadUrl) : undefined,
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
      });
      onData(items, snapshot.metadata.fromCache);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function ensureUserProfile(user: User): Promise<boolean> {
  const userPath = `users/${user.uid}`;
  const isBootstrapped = Boolean(
    user.emailVerified && user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL
  );

  let isInAdminCollection = false;
  try {
    const adminSnap = await getDoc(doc(db, 'admins', user.uid));
    isInAdminCollection = Boolean(user.emailVerified && adminSnap.exists());
  } catch {
    isInAdminCollection = false;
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
      await updateDoc(userRef, {
        role: 'admin',
        updatedAt: serverTimestamp(),
      });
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
  const isBootstrapped = Boolean(
    user.emailVerified && user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL
  );
  if (isBootstrapped) {
    onStatus(true);
    return () => {};
  }

  return onSnapshot(
    doc(db, 'admins', user.uid),
    (snap) => {
      onStatus(Boolean(user.emailVerified && snap.exists()));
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

export async function activateUgandaSubscription(
  user: User,
  planId: UgandaPlanId,
  planLabel: string,
  amountUgx?: number
) {
  const subId = sanitizeId(`sub-${user.uid.slice(0, 8)}-${Date.now()}`);
  const resolvedAmount =
    typeof amountUgx === 'number' && Number.isInteger(amountUgx) && amountUgx >= 100
      ? amountUgx
      : DEFAULT_UGANDA_PRICES[planId];

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'subscriptions', subId), {
      id: subId,
      userId: user.uid,
      userEmail: (user.email || 'member@calmaleng.net').slice(0, 200),
      planId,
      planLabel: planLabel.slice(0, 80),
      amountUgx: resolvedAmount,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'users', user.uid), {
      isSubscribed: true,
      activePlanId: planId,
      activePlanLabel: planLabel.slice(0, 80),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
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
  item: Omit<CatalogItem, 'id'> & { id?: string },
  isEdit: boolean
) {
  const id = isEdit && item.id ? sanitizeId(item.id) : sanitizeId(item.title);
  const path = `catalog/${id}`;
  const docRef = doc(db, 'catalog', id);

  const safeStreamUrl = sanitizeMediaUrl(item.streamUrl);
  const safeDownloadUrl = sanitizeMediaUrl(item.downloadUrl);

  const payload: Record<string, unknown> = {
    title: item.title.trim().toUpperCase().slice(0, 120),
    year: Math.min(2100, Math.max(1900, Math.round(item.year))),
    type: item.type === 'series' ? 'series' : 'movie',
    genre: item.genre.trim().slice(0, 40),
    duration: item.duration.trim().slice(0, 40),
    rating: item.rating.trim().slice(0, 20),
    poster: sanitizeMediaUrl(item.poster).slice(0, 500),
    cast: item.cast
      .map((c) => c.trim().slice(0, 80))
      .filter(Boolean)
      .slice(0, 20),
    synopsis: item.synopsis.trim().slice(0, 1000),
    streamUrl: safeStreamUrl,
    downloadUrl: safeDownloadUrl,
    updatedAt: serverTimestamp(),
  };

  if (item.type === 'series' && item.episodes) {
    payload.episodes = item.episodes.slice(0, 50).map((ep, idx) => ({
      number: Number(ep.number || idx + 1),
      title: String(ep.title || `Episode ${idx + 1}`).trim().slice(0, 120),
      duration: String(ep.duration || '45m').trim().slice(0, 40),
      synopsis: String(ep.synopsis || '').trim().slice(0, 500),
      streamUrl: sanitizeMediaUrl(ep.streamUrl),
      downloadUrl: sanitizeMediaUrl(ep.downloadUrl),
    }));
  }

  try {
    const existingSnap = await getDoc(docRef);
    if (isEdit && existingSnap.exists()) {
      await updateDoc(docRef, payload);
    } else {
      await setDoc(docRef, {
        ...payload,
        id,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isEdit ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteCatalogItem(id: string) {
  const path = `catalog/${id}`;
  try {
    await deleteDoc(doc(db, 'catalog', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeToAllUsers(
  onData: (users: UserProfile[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'users';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'));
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
  const q = query(collection(db, path), orderBy('createdAt', 'desc'));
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
  try {
    const adminRef = doc(db, 'admins', targetUser.uid);
    const adminSnap = await getDoc(adminRef);

    const batch = writeBatch(db);
    batch.update(doc(db, 'users', targetUser.uid), {
      role: newRole,
      updatedAt: serverTimestamp(),
    });
    if (newRole === 'admin') {
      if (!adminSnap.exists()) {
        batch.set(adminRef, {
          uid: targetUser.uid,
          email: targetUser.email,
          grantedBy: adminUid,
          createdAt: serverTimestamp(),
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

export async function adminGrantUserPass(
  targetUser: UserProfile,
  planId: UgandaPlanId | 'none',
  prices: Record<UgandaPlanId, number> = DEFAULT_UGANDA_PRICES
) {
  const path = `users/${targetUser.uid}`;
  try {
    if (planId === 'none') {
      await updateDoc(doc(db, 'users', targetUser.uid), {
        isSubscribed: false,
        activePlanId: 'none',
        activePlanLabel: '',
        downloads: [],
        updatedAt: serverTimestamp(),
      });
      return;
    }

    const amountUgx = prices[planId];
    const planLabel = formatUgandaPlanLabel(planId, prices);
    const subId = sanitizeId(`admin-grant-${targetUser.uid.slice(0, 8)}-${Date.now()}`);

    const batch = writeBatch(db);
    batch.set(doc(db, 'subscriptions', subId), {
      id: subId,
      userId: targetUser.uid,
      userEmail: targetUser.email,
      planId,
      planLabel,
      amountUgx,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', targetUser.uid), {
      isSubscribed: true,
      activePlanId: planId,
      activePlanLabel: planLabel,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

async function findOtherActiveSubscription(
  userId: string,
  excludedSubscriptionId: string
): Promise<SubscriptionRecord | null> {
  const snapshot = await getDocs(
    query(collection(db, 'subscriptions'), where('userId', '==', userId))
  );
  const active = snapshot.docs
    .map((entry) => entry.data() as SubscriptionRecord)
    .find((entry) => entry.id !== excludedSubscriptionId && entry.status === 'active');
  return active ?? null;
}

export async function adminUpdateSubscriptionStatus(
  sub: SubscriptionRecord,
  status: 'active' | 'paused' | 'revoked'
) {
  const path = `subscriptions/${sub.id}`;
  try {
    const otherActive = await findOtherActiveSubscription(sub.userId, sub.id);
    const effectivePlan = status === 'active' ? sub : otherActive;
    const batch = writeBatch(db);
    batch.update(doc(db, 'subscriptions', sub.id), {
      status,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', sub.userId), {
      isSubscribed: Boolean(effectivePlan),
      activePlanId: effectivePlan?.planId ?? 'none',
      activePlanLabel: effectivePlan?.planLabel ?? '',
      ...(effectivePlan ? {} : { downloads: [] }),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminDeleteSubscription(sub: SubscriptionRecord) {
  const path = `subscriptions/${sub.id}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'subscriptions', sub.id));

    if (sub.status === 'active') {
      const otherActive = await findOtherActiveSubscription(sub.userId, sub.id);
      batch.update(doc(db, 'users', sub.userId), {
        isSubscribed: Boolean(otherActive),
        activePlanId: otherActive?.planId ?? 'none',
        activePlanLabel: otherActive?.planLabel ?? '',
        ...(otherActive ? {} : { downloads: [] }),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeToPricing(
  onData: (prices: Record<UgandaPlanId, number>) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'settings/pricing';
  const parsePrice = (val: unknown, fallback: number): number => {
    const n = Number(val);
    return Number.isInteger(n) && n >= 100 && n <= 100000000 ? n : fallback;
  };

  return onSnapshot(
    doc(db, 'settings', 'pricing'),
    (snap) => {
      if (!snap.exists()) {
        onData({ ...DEFAULT_UGANDA_PRICES });
        return;
      }
      const data = snap.data();
      onData({
        '1-day': parsePrice(data.oneDayUgx, DEFAULT_UGANDA_PRICES['1-day']),
        '3-days': parsePrice(data.threeDaysUgx, DEFAULT_UGANDA_PRICES['3-days']),
        '1-week': parsePrice(data.oneWeekUgx, DEFAULT_UGANDA_PRICES['1-week']),
        '1-month': parsePrice(data.oneMonthUgx, DEFAULT_UGANDA_PRICES['1-month']),
      });
    },
    (error) => {
      if (onError) onError(error);
      else onData({ ...DEFAULT_UGANDA_PRICES });
    }
  );
}

export async function adminUpdatePricing(
  prices: Record<UgandaPlanId, number>,
  adminUid: string
) {
  const path = 'settings/pricing';
  const validate = (n: number) => Math.min(100000000, Math.max(100, Math.round(n)));

  const payload = {
    oneDayUgx: validate(prices['1-day']),
    threeDaysUgx: validate(prices['3-days']),
    oneWeekUgx: validate(prices['1-week']),
    oneMonthUgx: validate(prices['1-month']),
    updatedBy: adminUid,
    updatedAt: serverTimestamp(),
  };

  try {
    const pricingRef = doc(db, 'settings', 'pricing');
    const snap = await getDoc(pricingRef);
    if (snap.exists()) {
      await updateDoc(pricingRef, payload);
    } else {
      await setDoc(pricingRef, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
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

export function subscribeToSiteAppearance(
  onData: (settings: SiteAppearanceSettings) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'settings/appearance';
  return onSnapshot(
    doc(db, 'settings', 'appearance'),
    (snap) => {
      onData(snap.exists() ? sanitizeSiteAppearance(snap.data()) : DEFAULT_SITE_APPEARANCE);
    },
    (error) => {
      if (onError) onError(error);
      else onData(DEFAULT_SITE_APPEARANCE);
    }
  );
}

export async function adminUpdateSiteAppearance(
  settings: SiteAppearanceSettings,
  adminUid: string
) {
  const path = 'settings/appearance';
  const safeSettings = sanitizeSiteAppearance(settings);
  for (const [key, label] of Object.entries(safeSettings.navigationLabels)) {
    if (!label || label.length > 24) {
      throw new Error(`Navigation label for ${key} must be between 1 and 24 characters.`);
    }
  }

  const payload = {
    ...safeSettings,
    updatedBy: adminUid,
    updatedAt: serverTimestamp(),
  };

  try {
    const appearanceRef = doc(db, 'settings', 'appearance');
    const snap = await getDoc(appearanceRef);
    if (snap.exists()) {
      await updateDoc(appearanceRef, payload);
    } else {
      await setDoc(appearanceRef, payload);
    }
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

async function getAdminApiHeaders(): Promise<HeadersInit> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in as an admin to manage provider credentials.');
  return { Authorization: `Bearer ${await user.getIdToken()}` };
}

export async function fetchPesapalCredentialStatus(): Promise<PesapalCredentialStatus> {
  const response = await fetch('/api/admin/pesapal/credentials', {
    headers: await getAdminApiHeaders(),
  });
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
  const response = await fetch('/api/admin/pesapal/credentials', {
    method: 'PUT',
    headers: {
      ...(await getAdminApiHeaders()),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ consumerKey, consumerSecret }),
  });
  const data = (await response.json().catch(() => ({}))) as Partial<PesapalCredentialStatus> & {
    error?: string;
  };
  if (!response.ok) throw new Error(data.error || 'Unable to save Pesapal credentials.');
  return {
    configured: Boolean(data.configured),
    source: data.source === 'admin' || data.source === 'environment' ? data.source : 'none',
  };
}

export async function saveR2Credentials(credentials: R2CredentialInput): Promise<R2Status> {
  const response = await fetch('/api/admin/r2/credentials', {
    method: 'PUT',
    headers: {
      ...(await getAdminApiHeaders()),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(credentials),
  });
  const data = (await response.json().catch(() => ({}))) as Partial<R2Status> & {
    error?: string;
  };
  if (!response.ok) throw new Error(data.error || 'Unable to save Cloudflare R2 credentials.');
  return {
    configured: Boolean(data.configured),
    bucket: typeof data.bucket === 'string' ? data.bucket : null,
    hasPublicUrl: Boolean(data.hasPublicUrl),
    publicUrl: typeof data.publicUrl === 'string' ? data.publicUrl : null,
    source: data.source === 'admin' || data.source === 'environment' ? data.source : 'none',
  };
}

export async function disconnectR2Credentials(): Promise<R2Status> {
  const response = await fetch('/api/admin/r2/credentials', {
    method: 'DELETE',
    headers: await getAdminApiHeaders(),
  });
  const data = (await response.json().catch(() => ({}))) as Partial<R2Status> & {
    error?: string;
  };
  if (!response.ok) throw new Error(data.error || 'Unable to disconnect Cloudflare R2.');
  return {
    configured: Boolean(data.configured),
    bucket: typeof data.bucket === 'string' ? data.bucket : null,
    hasPublicUrl: Boolean(data.hasPublicUrl),
    publicUrl: typeof data.publicUrl === 'string' ? data.publicUrl : null,
    source: data.source === 'admin' || data.source === 'environment' ? data.source : 'none',
  };
}

const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.ogg']);
const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const MAX_CLOUD_VIDEO_BYTES = 1024 * 1024 * 1024; // 1 GB
const MAX_SERVER_VIDEO_BYTES = 250 * 1024 * 1024; // 250 MB
const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB

function getFileExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx).toLowerCase() : '';
}

function inferContentType(file: File, kind: 'video' | 'image', ext: string): string {
  if (file.type) return file.type.slice(0, 120);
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
  const imageMimeMap: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
  };
  return imageMimeMap[ext] || 'image/jpeg';
}

async function indexStorageAsset(params: {
  id: string;
  name: string;
  path: string;
  url: string;
  kind: 'video' | 'image';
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

export async function fetchR2Status(): Promise<R2Status> {
  const unavailable: R2Status = {
    configured: false,
    bucket: null,
    hasPublicUrl: false,
    publicUrl: null,
    source: 'none',
  };
  const user = auth.currentUser;
  if (!user) return unavailable;

  try {
    const idToken = await user.getIdToken();
    const res = await fetch('/api/admin/r2/status', {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!res.ok) return unavailable;
    const data = (await res.json()) as Partial<R2Status>;
    return {
      configured: Boolean(data.configured),
      bucket: typeof data.bucket === 'string' ? data.bucket : null,
      hasPublicUrl: Boolean(data.hasPublicUrl),
      publicUrl: typeof data.publicUrl === 'string' ? data.publicUrl : null,
      source: data.source === 'admin' || data.source === 'environment' ? data.source : 'none',
    };
  } catch {
    return unavailable;
  }
}

function uploadViaR2Proxy(
  file: File,
  kind: 'video' | 'image',
  objectKey: string,
  idToken: string,
  onProgress?: (percent: number) => void
): Promise<{ url: string; key: string; size: number }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/admin/r2/upload', true);
    xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);
    xhr.setRequestHeader('X-File-Name', file.name);
    xhr.setRequestHeader('X-Media-Kind', kind);
    xhr.setRequestHeader('X-R2-Key', objectKey);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
      }
    };

    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || '{}') as {
          url?: string;
          key?: string;
          size?: number;
          error?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300 && data.url && data.key) {
          onProgress?.(100);
          resolve({
            url: data.url,
            key: data.key,
            size: typeof data.size === 'number' ? data.size : file.size,
          });
          return;
        }
        reject(new Error(data.error || `R2 upload failed (${xhr.status})`));
      } catch {
        reject(new Error(`R2 upload failed (${xhr.status})`));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading media to Cloudflare R2.'));
    };

    xhr.send(file);
  });
}

async function uploadToR2(
  file: File,
  kind: 'video' | 'image',
  contentType: string,
  idToken: string,
  onProgress?: (percent: number) => void
): Promise<{ url: string; key: string; size: number }> {
  const presignRes = await fetch('/api/admin/r2/presign', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      filename: file.name,
      kind,
      contentType,
    }),
  });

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
    const maxProxy = kind === 'video' ? MAX_SERVER_VIDEO_BYTES : MAX_IMAGE_BYTES;
    if (msg === 'CORS_OR_NETWORK' && file.size <= maxProxy) {
      return uploadViaR2Proxy(file, kind, presignData.objectKey, idToken, onProgress);
    }
    if (msg === 'CORS_OR_NETWORK') {
      throw new Error(
        'Direct browser upload to Cloudflare R2 was blocked by bucket CORS policy, and the file exceeds the 250 MB proxy limit. Add this app origin to your R2 bucket CORS settings.'
      );
    }
    throw directErr;
  }
}

function uploadViaServerEndpoint(
  file: File,
  kind: 'video' | 'image',
  idToken: string,
  onProgress?: (percent: number) => void
): Promise<{ url: string; filename: string; size: number }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/admin/upload', true);
    xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);
    xhr.setRequestHeader('X-File-Name', file.name);
    xhr.setRequestHeader('X-Media-Kind', kind);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
      }
    };

    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || '{}') as {
          url?: string;
          filename?: string;
          size?: number;
          error?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300 && data.url) {
          onProgress?.(100);
          resolve({
            url: data.url,
            filename: data.filename || file.name,
            size: typeof data.size === 'number' ? data.size : file.size,
          });
          return;
        }
        reject(new Error(data.error || `Upload failed (${xhr.status})`));
      } catch {
        reject(new Error(`Upload failed (${xhr.status})`));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading media file.'));
    };

    xhr.send(file);
  });
}

export async function uploadAdminMediaFile(
  file: File,
  kind: 'video' | 'image',
  onProgress?: (percent: number) => void,
  options?: {
    preferredProvider?: 'auto' | 'r2' | 'firebase';
    onFallback?: (notice: string) => void;
  }
): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('You must be signed in as admin to upload files.');
  }

  const ext = getFileExtension(file.name);
  const allowedExts = kind === 'video' ? VIDEO_EXTENSIONS : IMAGE_EXTENSIONS;
  if (!allowedExts.has(ext)) {
    throw new Error(
      kind === 'video'
        ? 'Unsupported video format. Use MP4, WebM, MOV, M4V, or OGG.'
        : 'Unsupported image format. Use JPG, PNG, or WebP.'
    );
  }

  const maxCloudBytes = kind === 'video' ? MAX_CLOUD_VIDEO_BYTES : MAX_IMAGE_BYTES;
  if (file.size <= 0) {
    throw new Error('Selected file is empty.');
  }
  if (file.size > maxCloudBytes) {
    throw new Error(
      kind === 'video'
        ? 'Video exceeds the 1 GB cloud upload limit.'
        : 'Poster image exceeds the 15 MB upload limit.'
    );
  }

  const safeBase = sanitizeId(file.name.replace(/\.[^.]+$/, '')).slice(0, 60);
  const timestamp = Date.now();
  const assetId = sanitizeId(`${kind}-${timestamp}-${safeBase}`);
  const folder = kind === 'video' ? 'media/videos' : 'media/posters';
  const objectPath = `${folder}/${timestamp}-${safeBase}${ext}`;
  const contentType = inferContentType(file, kind, ext);

  const preferred = options?.preferredProvider ?? 'auto';
  const r2Status = preferred === 'firebase' ? null : await fetchR2Status();
  const shouldUseR2 = preferred === 'r2' || (preferred === 'auto' && Boolean(r2Status?.configured));

  if (shouldUseR2) {
    if (!r2Status?.configured) {
      throw new Error(
        'Connect Cloudflare R2 in Admin Dashboard > Storage before selecting it as the upload destination.'
      );
    }
    const idToken = await user.getIdToken();
    const r2Uploaded = await uploadToR2(file, kind, contentType, idToken, onProgress);
    await indexStorageAsset({
      id: assetId,
      name: file.name,
      path: r2Uploaded.key,
      url: r2Uploaded.url,
      kind,
      contentType,
      sizeBytes: r2Uploaded.size,
      provider: 'r2',
      uploadedBy: user.uid,
    });
    return r2Uploaded.url;
  }

  try {
    const storageRef = ref(storage, objectPath);
    const url = await new Promise<string>((resolve, reject) => {
      const task = uploadBytesResumable(storageRef, file, { contentType });
      task.on(
        'state_changed',
        (snapshot) => {
          if (snapshot.totalBytes > 0 && onProgress) {
            const pct = Math.min(
              99,
              Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100)
            );
            onProgress(pct);
          }
        },
        (err) => reject(err),
        async () => {
          try {
            const downloadUrl = await getDownloadURL(task.snapshot.ref);
            resolve(downloadUrl);
          } catch (urlErr) {
            reject(urlErr);
          }
        }
      );
    });

    await indexStorageAsset({
      id: assetId,
      name: file.name,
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
    const code =
      typeof cloudErr === 'object' && cloudErr !== null && 'code' in cloudErr
        ? String((cloudErr as { code?: unknown }).code || '')
        : '';
    const message = cloudErr instanceof Error ? cloudErr.message : String(cloudErr);
    const isBucketOrPermError =
      code.includes('storage/unauthorized') ||
      code.includes('storage/bucket-not-found') ||
      code.includes('storage/unauthenticated') ||
      code.includes('storage/unknown') ||
      code.includes('storage/retry-limit-exceeded') ||
      message.toLowerCase().includes('permission') ||
      message.toLowerCase().includes('cors') ||
      message.toLowerCase().includes('network');

    const maxFallbackBytes = kind === 'video' ? MAX_SERVER_VIDEO_BYTES : MAX_IMAGE_BYTES;
    if (!isBucketOrPermError || file.size > maxFallbackBytes) {
      if (file.size > maxFallbackBytes) {
        throw new Error(
          'Firebase Cloud Storage rejected the upload (check Storage rules in Firebase Console) and the file exceeds the 250 MB local fallback limit.'
        );
      }
      throw new Error(message || 'Firebase Cloud Storage upload failed.');
    }

    const idToken = await user.getIdToken();
    const fallbackResult = await uploadViaServerEndpoint(file, kind, idToken, onProgress);
    await indexStorageAsset({
      id: assetId,
      name: file.name,
      path: fallbackResult.url,
      url: fallbackResult.url,
      kind,
      contentType,
      sizeBytes: fallbackResult.size,
      provider: 'server',
      uploadedBy: user.uid,
    });
    options?.onFallback?.(
      'Firebase Storage bucket rules are not enabled yet in Firebase Console; stored on local server storage as fallback.'
    );
    return fallbackResult.url;
  }
}

export function subscribeToStorageAssets(
  onData: (assets: StorageAssetRecord[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'storage_files';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'));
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
          kind: data.kind === 'image' ? 'image' : 'video',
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
  const user = auth.currentUser;
  if (!user) return [];
  try {
    const idToken = await user.getIdToken();
    const res = await fetch('/api/admin/r2/objects', {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      configured?: boolean;
      files?: Array<{
        id: string;
        name: string;
        path: string;
        url: string;
        kind: 'video' | 'image';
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
  const user = auth.currentUser;
  if (!user) return [];
  const idToken = await user.getIdToken();
  const res = await fetch('/api/admin/storage', {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    files?: Array<{
      id: string;
      name: string;
      path: string;
      url: string;
      kind: 'video' | 'image';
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
  const folders: Array<{ path: string; kind: 'video' | 'image' }> = [
    { path: 'media/videos', kind: 'video' },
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
                (folder.kind === 'video' ? 'video/mp4' : 'image/jpeg'),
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
    const user = auth.currentUser;
    if (!user) throw new Error('Admin authentication required.');
    const idToken = await user.getIdToken();
    const res = await fetch('/api/admin/r2/object', {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ key: asset.path }),
    });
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
    const user = auth.currentUser;
    if (!user) throw new Error('Admin authentication required.');
    const idToken = await user.getIdToken();
    const res = await fetch(`/api/admin/storage/${encodeURIComponent(rawName)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${idToken}` },
    });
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
