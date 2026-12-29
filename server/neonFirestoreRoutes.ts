import type { Express, Request, Response } from 'express';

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
  bootstrappedAdminEmails: ReadonlySet<string>;
}

/**
 * Lightweight local-mode account endpoints retained for compatibility after removing Firebase.
 * Application catalog/settings/records are stored client-side in browser localStorage.
 */
export function registerNeonFirestoreRoutes(app: Express, deps: NeonFirestoreRoutesDeps) {
  const { verifyCaller, isServerRootOwner } = deps;

  async function requireAuth(req: Request, res: Response): Promise<VerifiedCallerUser | null> {
    const authResult = await verifyCaller(req);
    if (!authResult?.user?.uid || authResult.user.signInProvider === 'anonymous') {
      res.status(401).json({ error: 'Authentication is required.' });
      return null;
    }
    return authResult.user;
  }

  app.get('/api/firestore/me', async (req: Request, res: Response) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    const isAdmin = isServerRootOwner(caller);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      profile: {
        uid: caller.uid,
        email: caller.email,
        displayName: caller.displayName || caller.email.split('@')[0] || 'Member',
        role: isAdmin ? 'admin' : 'user',
        isSubscribed: false,
        activePlanId: 'none',
        activePlanLabel: '',
        watchlist: [],
        downloads: [],
      },
      isAdmin,
      subscriptions: [],
    });
  });

  app.patch('/api/firestore/me/profile', async (req: Request, res: Response) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    const displayName = typeof req.body?.displayName === 'string' ? req.body.displayName.trim().slice(0, 100) : '';
    if (!displayName) {
      res.status(400).json({ error: 'Display name is required.' });
      return;
    }
    res.status(200).json({ ok: true, displayName });
  });

  app.patch('/api/firestore/me/watchlist', async (req: Request, res: Response) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    const watchlist = Array.isArray(req.body?.watchlist) ? req.body.watchlist.slice(0, 200) : [];
    res.status(200).json({ ok: true, watchlist });
  });

  app.patch('/api/firestore/me/downloads', async (req: Request, res: Response) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    const downloads = Array.isArray(req.body?.downloads) ? req.body.downloads.slice(0, 200) : [];
    res.status(200).json({ ok: true, downloads });
  });

  app.get('/api/firestore/admin/overview', async (req: Request, res: Response) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    if (!isServerRootOwner(caller)) {
      res.status(403).json({ error: 'Admin access is required.' });
      return;
    }
    res.status(200).json({
      users: [],
      subscriptions: [],
      storageAssets: [],
      agentRegistrations: [],
    });
  });

  app.all('/api/firestore/*', async (req: Request, res: Response) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    res.status(200).json({ ok: true, localOnly: true });
  });
}
