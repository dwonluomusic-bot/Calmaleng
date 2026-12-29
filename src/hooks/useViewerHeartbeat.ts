import { useEffect, useRef } from 'react';
import type { AuthUser as User } from '../types/auth';
import type { CatalogItem } from '../data/catalog';
import { getApiAuthHeaders, getCurrentFirebaseUser } from '../services/firebaseAuth';

const VIEWER_SESSION_STORAGE_KEY = 'wanluomovies-viewer-sid-v1';
const HEARTBEAT_INTERVAL_MS = 30_000;

function getOrCreateViewerSessionId(): string {
  if (typeof window === 'undefined') return '';
  try {
    const existing = window.sessionStorage.getItem(VIEWER_SESSION_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '')
        : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 14)}`;
    window.sessionStorage.setItem(VIEWER_SESSION_STORAGE_KEY, generated);
    return generated;
  } catch {
    return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 14)}`;
  }
}

interface UseViewerHeartbeatOptions {
  activeTab: string;
  watchingItem: CatalogItem | null;
  user: User | null;
  disabled?: boolean;
}

export function useViewerHeartbeat({
  activeTab,
  watchingItem,
  user,
  disabled = false,
}: UseViewerHeartbeatOptions): void {
  const sessionIdRef = useRef<string>('');
  const latestRef = useRef({ activeTab, watchingItem, user });
  latestRef.current = { activeTab, watchingItem, user };

  useEffect(() => {
    if (disabled || typeof window === 'undefined') return;
    if (!sessionIdRef.current) {
      sessionIdRef.current = getOrCreateViewerSessionId();
    }
    const sessionId = sessionIdRef.current;
    if (!sessionId) return;

    let cancelled = false;

    const sendHeartbeat = async () => {
      if (cancelled || document.visibilityState === 'hidden') return;
      const { activeTab: tab, watchingItem: item, user: currentUser } = latestRef.current;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if ((currentUser && !currentUser.isAnonymous) || getCurrentFirebaseUser()) {
        try {
          const authHeaders = await getApiAuthHeaders(false);
          Object.assign(headers, authHeaders);
        } catch {
          // Continue as guest heartbeat if token refresh temporarily fails
        }
      }

      const payload = {
        sessionId,
        page: tab,
        ...(item
          ? {
              watchingId: item.id,
              watchingTitle: item.title,
              watchingType: item.type,
            }
          : {}),
      };

      try {
        await fetch('/api/viewers/heartbeat', {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          keepalive: true,
        });
      } catch {
        // Ignore transient network errors for passive viewer telemetry
      }
    };

    const sendLeave = () => {
      const body = JSON.stringify({ sessionId });
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
          const blob = new Blob([body], { type: 'application/json' });
          navigator.sendBeacon('/api/viewers/leave', blob);
          return;
        }
      } catch {
        // Fallback to keepalive fetch below
      }
      void fetch('/api/viewers/leave', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true,
      }).catch(() => undefined);
    };

    void sendHeartbeat();
    const intervalId = window.setInterval(() => {
      void sendHeartbeat();
    }, HEARTBEAT_INTERVAL_MS);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void sendHeartbeat();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', sendLeave);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', sendLeave);
    };
  }, [disabled]);

  useEffect(() => {
    if (disabled || typeof window === 'undefined' || !sessionIdRef.current) return;
    if (document.visibilityState === 'hidden') return;
    const timer = window.setTimeout(() => {
      const sessionId = sessionIdRef.current;
      if (!sessionId) return;
      void (async () => {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if ((user && !user.isAnonymous) || getCurrentFirebaseUser()) {
          try {
            const authHeaders = await getApiAuthHeaders(false);
            Object.assign(headers, authHeaders);
          } catch {
            // Continue as guest
          }
        }
        await fetch('/api/viewers/heartbeat', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            sessionId,
            page: activeTab,
            ...(watchingItem
              ? {
                  watchingId: watchingItem.id,
                  watchingTitle: watchingItem.title,
                  watchingType: watchingItem.type,
                }
              : {}),
          }),
          keepalive: true,
        }).catch(() => undefined);
      })();
    }, 350);

    return () => window.clearTimeout(timer);
  }, [activeTab, watchingItem?.id, watchingItem?.title, watchingItem?.type, user?.uid, disabled]);
}
