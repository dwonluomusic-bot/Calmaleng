import { auth } from '../firebase';
import type { FooterContactItem } from '../data/siteAppearance';

export interface SiteLayoutState {
  hasSaved: boolean;
  posterOrderIds: string[];
  scrollingContacts?: FooterContactItem[];
  showProducerStrip?: boolean;
  welcomeAudioUrl?: string;
  updatedAtMs: number;
}

const SITE_LAYOUT_CACHE_KEY = 'wanluomovies-site-layout-v1';

export function readCachedSiteLayout(): SiteLayoutState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SITE_LAYOUT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SiteLayoutState> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      hasSaved: Boolean(parsed.hasSaved),
      posterOrderIds: Array.isArray(parsed.posterOrderIds)
        ? parsed.posterOrderIds.filter((id): id is string => typeof id === 'string')
        : [],
      scrollingContacts: Array.isArray(parsed.scrollingContacts)
        ? parsed.scrollingContacts.filter(
            (c): c is FooterContactItem =>
              Boolean(c && typeof c.name === 'string' && typeof c.phone === 'string')
          )
        : undefined,
      showProducerStrip:
        typeof parsed.showProducerStrip === 'boolean' ? parsed.showProducerStrip : undefined,
      welcomeAudioUrl:
        typeof parsed.welcomeAudioUrl === 'string' ? parsed.welcomeAudioUrl : undefined,
      updatedAtMs: typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : 0,
    };
  } catch {
    return null;
  }
}

export function writeCachedSiteLayout(state: SiteLayoutState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SITE_LAYOUT_CACHE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchSiteLayout(): Promise<SiteLayoutState> {
  try {
    const res = await fetch('/api/site-layout');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as Partial<SiteLayoutState>;
    const normalized: SiteLayoutState = {
      hasSaved: Boolean(data.hasSaved),
      posterOrderIds: Array.isArray(data.posterOrderIds)
        ? data.posterOrderIds.filter((id): id is string => typeof id === 'string')
        : [],
      scrollingContacts: Array.isArray(data.scrollingContacts)
        ? data.scrollingContacts.filter(
            (c): c is FooterContactItem =>
              Boolean(c && typeof c.name === 'string' && typeof c.phone === 'string')
          )
        : undefined,
      showProducerStrip:
        typeof data.showProducerStrip === 'boolean' ? data.showProducerStrip : undefined,
      welcomeAudioUrl:
        typeof data.welcomeAudioUrl === 'string' ? data.welcomeAudioUrl : undefined,
      updatedAtMs: typeof data.updatedAtMs === 'number' ? data.updatedAtMs : 0,
    };
    if (normalized.hasSaved) {
      writeCachedSiteLayout(normalized);
    }
    return normalized;
  } catch {
    return readCachedSiteLayout() ?? { hasSaved: false, posterOrderIds: [], updatedAtMs: 0 };
  }
}

export async function saveSiteLayout(
  patch: Partial<
    Pick<
      SiteLayoutState,
      'posterOrderIds' | 'scrollingContacts' | 'showProducerStrip' | 'welcomeAudioUrl'
    >
  >
): Promise<SiteLayoutState> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Admin sign-in is required to save layout changes.');
  }
  const idToken = await user.getIdToken();
  const res = await fetch('/api/site-layout', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(patch),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<SiteLayoutState> & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Unable to save site layout (HTTP ${res.status}).`);
  }
  const normalized: SiteLayoutState = {
    hasSaved: true,
    posterOrderIds: Array.isArray(data.posterOrderIds) ? data.posterOrderIds : [],
    scrollingContacts: Array.isArray(data.scrollingContacts) ? data.scrollingContacts : undefined,
    showProducerStrip:
      typeof data.showProducerStrip === 'boolean' ? data.showProducerStrip : undefined,
    welcomeAudioUrl:
      typeof data.welcomeAudioUrl === 'string' ? data.welcomeAudioUrl : undefined,
    updatedAtMs: typeof data.updatedAtMs === 'number' ? data.updatedAtMs : Date.now(),
  };
  writeCachedSiteLayout(normalized);
  return normalized;
}
