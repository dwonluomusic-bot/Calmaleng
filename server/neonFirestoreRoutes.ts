import type { Express, Request, Response } from 'express';
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';

export interface VerifiedCallerUser {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  signInProvider?: string;
}

export interface NeonFirestoreRoutesDeps {
  verifyCaller: (req: Request) => Promise<{ user: VerifiedCallerUser; idToken: string } | null>;
  isServerRootOwner: (user: VerifiedCallerUser) => boolean;
  getAdminFirestore: () => Firestore;
  bootstrappedAdminEmails: ReadonlySet<string>;
}

const DOC_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const ALLOWED_SUB_STATUSES = new Set(['active', 'pending', 'expired', 'cancelled', 'rejected']);
const ALLOWED_ACCESS_TYPES = new Set([
  'full-catalog',
  'timed-pass',
  'single-movie',
  'watch-only',
  'agent-access',
  'music-upload',
  'custom',
]);

function isPermissionDeniedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  if (code === 7 || code === 'permission-denied' || code === 'PERMISSION_DENIED') return true;
  const msg = String((err as { message?: unknown }).message || '').toLowerCase();
  return (
    msg.includes('permission_denied') ||
    msg.includes('missing or insufficient permissions') ||
    msg.includes('insufficient permission')
  );
}

function handleAdminFsError(res: Response, err: unknown, actionLabel: string) {
  if (isPermissionDeniedError(err)) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(503).json({
      error: 'firestore_admin_unavailable',
      message:
        'Server Firestore access is pending. Grant roles/datastore.user to the preview service account on your Firebase project.',
    });
    return;
  }
  console.warn(`[firestore-api] ${actionLabel} failed:`, err instanceof Error ? err.message : err);
  res.status(500).json({
    error: 'firestore_operation_failed',
    message: `Unable to ${actionLabel}.`,
  });
}

function serializeValue(val: unknown): unknown {
  if (val === null || val === undefined) return val;
  if (val instanceof Timestamp) {
    return { seconds: val.seconds, nanoseconds: val.nanoseconds };
  }
  if (typeof val === 'object' && typeof (val as { toMillis?: unknown }).toMillis === 'function') {
    const ms = Number((val as { toMillis: () => number }).toMillis());
    if (Number.isFinite(ms)) {
      return { seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1_000_000 };
    }
  }
  if (Array.isArray(val)) {
    return val.map(serializeValue);
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) out[k] = serializeValue(v);
    }
    return out;
  }
  return val;
}

function serializeDoc(id: string, data: FirebaseFirestore.DocumentData | undefined) {
  const obj = serializeValue(data || {}) as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id) obj.id = id;
  return obj;
}

function sanitizeStringArray(raw: unknown, maxItems: number, maxLen = 128): string[] | null {
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const clean = item.trim();
    if (!clean || clean.length > maxLen || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

function sanitizePlainObject(raw: unknown, depth = 0): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || depth > 5) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (k.length === 0 || k.length > 80) continue;
    if (v === null || typeof v === 'boolean') {
      out[k] = v;
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      out[k] = v;
    } else if (typeof v === 'string') {
      out[k] = v.slice(0, 8000);
    } else if (Array.isArray(v)) {
      out[k] = v.slice(0, 500).map((entry) => {
        if (entry === null || typeof entry === 'boolean' || typeof entry === 'number') return entry;
        if (typeof entry === 'string') return entry.slice(0, 2000);
        if (typeof entry === 'object' && !Array.isArray(entry)) {
          return sanitizePlainObject(entry, depth + 1) || {};
        }
        return null;
      });
    } else if (typeof v === 'object') {
      const nested = sanitizePlainObject(v, depth + 1);
      if (nested) out[k] = nested;
    }
  }
  return out;
}

export function registerNeonFirestoreRoutes(app: Express, deps: NeonFirestoreRoutesDeps) {
  const { verifyCaller, isServerRootOwner, getAdminFirestore, bootstrappedAdminEmails } = deps;

  async function requireAuth(req: Request, res: Response): Promise<VerifiedCallerUser | null> {
    const authResult = await verifyCaller(req);
    if (!authResult?.user?.uid || authResult.user.signInProvider === 'anonymous') {
      res.status(401).json({ error: 'Authentication is required.' });
      return null;
    }
    return authResult.user;
  }

  async function isVerifiedAdmin(db: Firestore, caller: VerifiedCallerUser): Promise<boolean> {
    if (isServerRootOwner(caller)) return true;
    const adminSnap = await db.collection('admins').doc(caller.uid).get();
    return adminSnap.exists;
  }

  async function requireAdmin(
    req: Request,
    res: Response
  ): Promise<{ caller: VerifiedCallerUser; db: Firestore } | null> {
    const caller = await requireAuth(req, res);
    if (!caller) return null;
    try {
      const db = getAdminFirestore();
      const adminOk = await isVerifiedAdmin(db, caller);
      if (!adminOk) {
        res.status(403).json({ error: 'Admin access is required.' });
        return null;
      }
      return { caller, db };
    } catch (err) {
      handleAdminFsError(res, err, 'verify admin access');
      return null;
    }
  }

  // Current user's profile, authoritative admin flag, and subscriptions
  app.get('/api/firestore/me', async (req: Request, res: Response) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    try {
      const db = getAdminFirestore();
      const isAdmin = await isVerifiedAdmin(db, caller);
      const userRef = db.collection('users').doc(caller.uid);
      const userSnap = await userRef.get();

      const safeEmail = (caller.email || 'user@calmaleng.net').trim().slice(0, 200);
      const safeDisplayName = (
        (caller.displayName || '').trim() ||
        safeEmail.split('@')[0] ||
        'Member'
      ).slice(0, 100);

      let profileData: Record<string, unknown>;
      if (!userSnap.exists) {
        const created = {
          uid: caller.uid,
          email: safeEmail,
          displayName: safeDisplayName,
          role: isAdmin ? 'admin' : 'user',
          isSubscribed: false,
          activePlanId: 'none',
          activePlanLabel: '',
          watchlist: [],
          downloads: [],
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        };
        await userRef.set(created);
        const fresh = await userRef.get();
        profileData = serializeDoc(caller.uid, fresh.data());
      } else {
        const existing = userSnap.data() || {};
        if (isAdmin && existing.role !== 'admin') {
          const patch: Record<string, unknown> = {
            role: 'admin',
            updatedAt: FieldValue.serverTimestamp(),
          };
          if (!Array.isArray(existing.watchlist)) patch.watchlist = [];
          if (!Array.isArray(existing.downloads)) patch.downloads = [];
          await userRef.update(patch);
          existing.role = 'admin';
        }
        profileData = serializeDoc(caller.uid, existing);
      }

      const subsSnap = await db
        .collection('subscriptions')
        .where('userId', '==', caller.uid)
        .limit(100)
        .get();
      const subscriptions = subsSnap.docs.map((d) => serializeDoc(d.id, d.data()));

      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ profile: profileData, isAdmin, subscriptions });
    } catch (err) {
      handleAdminFsError(res, err, 'load user profile');
    }
  });

  app.patch('/api/firestore/me/profile', async (req: Request, res: Response) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    const rawName = typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';
    const displayName = rawName.slice(0, 100);
    if (!displayName) {
      res.status(400).json({ error: 'Display name is required.' });
      return;
    }
    try {
      const db = getAdminFirestore();
      await db.collection('users').doc(caller.uid).set(
        {
          uid: caller.uid,
          displayName,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      res.status(200).json({ ok: true, displayName });
    } catch (err) {
      handleAdminFsError(res, err, 'update display name');
    }
  });

  app.patch('/api/firestore/me/watchlist', async (req: Request, res: Response) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    const watchlist = sanitizeStringArray(req.body?.watchlist, 200, 128);
    if (!watchlist) {
      res.status(400).json({ error: 'watchlist must be an array of IDs.' });
      return;
    }
    try {
      const db = getAdminFirestore();
      await db.collection('users').doc(caller.uid).set(
        {
          uid: caller.uid,
          watchlist,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      res.status(200).json({ ok: true, watchlist });
    } catch (err) {
      handleAdminFsError(res, err, 'update watchlist');
    }
  });

  app.patch('/api/firestore/me/downloads', async (req: Request, res: Response) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    const downloads = sanitizeStringArray(req.body?.downloads, 200, 128);
    if (!downloads) {
      res.status(400).json({ error: 'downloads must be an array of IDs.' });
      return;
    }
    try {
      const db = getAdminFirestore();
      await db.collection('users').doc(caller.uid).set(
        {
          uid: caller.uid,
          downloads,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      res.status(200).json({ ok: true, downloads });
    } catch (err) {
      handleAdminFsError(res, err, 'update downloads');
    }
  });

  // Admin: bounded overview lists for dashboard
  app.get('/api/firestore/admin/overview', async (req: Request, res: Response) => {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    try {
      const { db } = ctx;
      const [usersSnap, subsSnap, storageSnap, agentRegsSnap] = await Promise.all([
        db.collection('users').orderBy('createdAt', 'desc').limit(200).get().catch(() =>
          db.collection('users').limit(200).get()
        ),
        db.collection('subscriptions').orderBy('createdAt', 'desc').limit(500).get().catch(() =>
          db.collection('subscriptions').limit(500).get()
        ),
        db.collection('storage_assets').limit(500).get().catch(() => null),
        db.collection('agent_registrations').limit(200).get().catch(() => null),
      ]);

      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({
        users: usersSnap.docs.map((d) => serializeDoc(d.id, d.data())),
        subscriptions: subsSnap.docs.map((d) => serializeDoc(d.id, d.data())),
        storageAssets: storageSnap ? storageSnap.docs.map((d) => serializeDoc(d.id, d.data())) : [],
        agentRegistrations: agentRegsSnap
          ? agentRegsSnap.docs.map((d) => serializeDoc(d.id, d.data()))
          : [],
      });
    } catch (err) {
      handleAdminFsError(res, err, 'load admin overview');
    }
  });

  app.patch('/api/firestore/admin/site-appearance', async (req: Request, res: Response) => {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    const settings = sanitizePlainObject(req.body?.settings);
    if (!settings) {
      res.status(400).json({ error: 'Valid settings object is required.' });
      return;
    }
    try {
      await ctx.db
        .collection('settings')
        .doc('appearance')
        .set(
          {
            ...settings,
            updatedBy: ctx.caller.uid,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      res.status(200).json({ ok: true });
    } catch (err) {
      handleAdminFsError(res, err, 'save site appearance');
    }
  });

  app.put('/api/firestore/admin/poster-order', async (req: Request, res: Response) => {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    const posterOrderIds = sanitizeStringArray(req.body?.posterOrderIds, 1000, 128);
    if (!posterOrderIds) {
      res.status(400).json({ error: 'posterOrderIds must be an array of IDs.' });
      return;
    }
    try {
      await ctx.db
        .collection('settings')
        .doc('appearance')
        .set(
          {
            posterOrderIds,
            updatedBy: ctx.caller.uid,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      res.status(200).json({ ok: true, posterOrderIds });
    } catch (err) {
      handleAdminFsError(res, err, 'save poster order');
    }
  });

  app.put('/api/firestore/admin/pricing-plans', async (req: Request, res: Response) => {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    const rawPlans = req.body?.plans;
    if (!Array.isArray(rawPlans) || rawPlans.length > 20) {
      res.status(400).json({ error: 'Provide up to 20 pricing plans.' });
      return;
    }
    const seen = new Set<string>();
    const plans: Array<Record<string, unknown>> = [];
    for (const raw of rawPlans) {
      if (!raw || typeof raw !== 'object') {
        res.status(400).json({ error: 'Invalid pricing plan entry.' });
        return;
      }
      const p = raw as Record<string, unknown>;
      const id = typeof p.id === 'string' ? p.id.trim().slice(0, 64) : '';
      const label = typeof p.label === 'string' ? p.label.trim().slice(0, 60) : '';
      const subtitle = typeof p.subtitle === 'string' ? p.subtitle.trim().slice(0, 100) : '';
      const priceUgx = Math.round(Number(p.priceUgx));
      if (!id || !DOC_ID_RE.test(id) || !label || !subtitle || !Number.isInteger(priceUgx) || priceUgx < 1) {
        res.status(400).json({ error: 'Each pricing plan needs a valid id, label, subtitle, and priceUgx.' });
        return;
      }
      if (seen.has(id)) {
        res.status(400).json({ error: `Duplicate pricing plan ID "${id}".` });
        return;
      }
      seen.add(id);
      const next: Record<string, unknown> = {
        id,
        label,
        subtitle,
        priceUgx,
        accessType:
          typeof p.accessType === 'string' && ALLOWED_ACCESS_TYPES.has(p.accessType)
            ? p.accessType
            : 'timed-pass',
      };
      if (p.durationMinutes !== undefined) {
        const mins = Math.round(Number(p.durationMinutes));
        if (Number.isInteger(mins) && mins >= 0 && mins <= 5256000) {
          next.durationMinutes = mins;
        }
      }
      if (typeof p.tag === 'string' && p.tag.trim()) {
        next.tag = p.tag.trim().slice(0, 24);
      }
      plans.push(next);
    }

    try {
      await ctx.db.collection('settings').doc('pricing').set({
        plans,
        updatedBy: ctx.caller.uid,
        updatedAt: FieldValue.serverTimestamp(),
      });
      res.status(200).json({ ok: true, plans });
    } catch (err) {
      handleAdminFsError(res, err, 'save pricing plans');
    }
  });

  app.patch('/api/firestore/admin/users/:uid/role', async (req: Request, res: Response) => {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    const targetUid = String(req.params.uid || '').trim();
    const newRole = req.body?.role === 'admin' ? 'admin' : req.body?.role === 'user' ? 'user' : '';
    if (!DOC_ID_RE.test(targetUid) || !newRole) {
      res.status(400).json({ error: 'Valid target uid and role (user|admin) are required.' });
      return;
    }
    try {
      const userRef = ctx.db.collection('users').doc(targetUid);
      const userSnap = await userRef.get();
      if (!userSnap.exists) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      const userData = userSnap.data() || {};
      const targetEmail = typeof userData.email === 'string' ? userData.email.trim().toLowerCase() : '';
      if (targetEmail && bootstrappedAdminEmails.has(targetEmail) && newRole !== 'admin') {
        res.status(400).json({ error: 'The owner account cannot be demoted.' });
        return;
      }
      const adminRef = ctx.db.collection('admins').doc(targetUid);
      const batch = ctx.db.batch();
      batch.update(userRef, { role: newRole, updatedAt: FieldValue.serverTimestamp() });
      if (newRole === 'admin') {
        batch.set(
          adminRef,
          {
            uid: targetUid,
            email: targetEmail || 'admin@wanluomovies.local',
            grantedBy: ctx.caller.uid,
            createdAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      } else {
        batch.delete(adminRef);
      }
      await batch.commit();
      res.status(200).json({ ok: true, uid: targetUid, role: newRole });
    } catch (err) {
      handleAdminFsError(res, err, 'update user role');
    }
  });

  app.patch('/api/firestore/admin/users/:uid/display-name', async (req: Request, res: Response) => {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    const targetUid = String(req.params.uid || '').trim();
    const displayName =
      typeof req.body?.displayName === 'string' ? req.body.displayName.trim().slice(0, 100) : '';
    if (!DOC_ID_RE.test(targetUid) || !displayName) {
      res.status(400).json({ error: 'Valid target uid and displayName are required.' });
      return;
    }
    try {
      await ctx.db.collection('users').doc(targetUid).update({
        displayName,
        updatedAt: FieldValue.serverTimestamp(),
      });
      res.status(200).json({ ok: true });
    } catch (err) {
      handleAdminFsError(res, err, 'update user display name');
    }
  });

  app.delete('/api/firestore/admin/users/:uid', async (req: Request, res: Response) => {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    const targetUid = String(req.params.uid || '').trim();
    if (!DOC_ID_RE.test(targetUid)) {
      res.status(400).json({ error: 'Invalid target uid.' });
      return;
    }
    try {
      const userRef = ctx.db.collection('users').doc(targetUid);
      const snap = await userRef.get();
      const targetEmail =
        typeof snap.data()?.email === 'string' ? String(snap.data()?.email).trim().toLowerCase() : '';
      if (targetEmail && bootstrappedAdminEmails.has(targetEmail)) {
        res.status(400).json({ error: 'The owner account cannot be deleted.' });
        return;
      }
      const batch = ctx.db.batch();
      batch.delete(userRef);
      batch.delete(ctx.db.collection('admins').doc(targetUid));
      await batch.commit();
      res.status(200).json({ ok: true });
    } catch (err) {
      handleAdminFsError(res, err, 'delete user profile');
    }
  });

  app.put('/api/firestore/admin/catalog/:id', async (req: Request, res: Response) => {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    const itemId = String(req.params.id || '').trim();
    const payload = sanitizePlainObject(req.body?.item);
    if (!DOC_ID_RE.test(itemId) || !payload) {
      res.status(400).json({ error: 'Valid catalog ID and item payload are required.' });
      return;
    }
    try {
      await ctx.db
        .collection('catalog')
        .doc(itemId)
        .set(
          {
            ...payload,
            id: itemId,
            updatedBy: ctx.caller.uid,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      res.status(200).json({ ok: true, id: itemId });
    } catch (err) {
      handleAdminFsError(res, err, 'save catalog item');
    }
  });

  app.delete('/api/firestore/admin/catalog/:id', async (req: Request, res: Response) => {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    const itemId = String(req.params.id || '').trim();
    if (!DOC_ID_RE.test(itemId)) {
      res.status(400).json({ error: 'Invalid catalog ID.' });
      return;
    }
    try {
      await ctx.db.collection('catalog').doc(itemId).delete();
      res.status(200).json({ ok: true });
    } catch (err) {
      handleAdminFsError(res, err, 'delete catalog item');
    }
  });

  app.patch('/api/firestore/admin/subscriptions/:id/status', async (req: Request, res: Response) => {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    const subId = String(req.params.id || '').trim();
    const status = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
    if (!DOC_ID_RE.test(subId) || !ALLOWED_SUB_STATUSES.has(status)) {
      res.status(400).json({ error: 'Valid subscription ID and status are required.' });
      return;
    }
    try {
      await ctx.db.collection('subscriptions').doc(subId).update({
        status,
        updatedAt: FieldValue.serverTimestamp(),
      });
      res.status(200).json({ ok: true });
    } catch (err) {
      handleAdminFsError(res, err, 'update subscription status');
    }
  });

  app.delete('/api/firestore/admin/subscriptions/:id', async (req: Request, res: Response) => {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    const subId = String(req.params.id || '').trim();
    if (!DOC_ID_RE.test(subId)) {
      res.status(400).json({ error: 'Invalid subscription ID.' });
      return;
    }
    try {
      await ctx.db.collection('subscriptions').doc(subId).delete();
      res.status(200).json({ ok: true });
    } catch (err) {
      handleAdminFsError(res, err, 'delete subscription');
    }
  });
}
