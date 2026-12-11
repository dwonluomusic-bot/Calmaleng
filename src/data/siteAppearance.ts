export type PublicNavigationId = 'home' | 'movies' | 'series' | 'liveTv' | 'music' | 'login';
export type PublicNavigationStyle = 'bar' | 'floating';
export type SiteFontStyle = 'cinematic' | 'editorial' | 'system';

export const NAVIGATION_ICON_IDS = [
  'home',
  'movies',
  'series',
  'live-tv',
  'music',
  'login',
  'flame',
  'star',
  'sparkles',
  'compass',
  'bookmark',
  'heart',
  'globe',
  'clapperboard',
  'folder',
  'cartoon',
  'external-link',
] as const;

export type NavigationIconId = (typeof NAVIGATION_ICON_IDS)[number];

export const NAVIGATION_ACTION_TYPES = [
  'home',
  'movies',
  'series',
  'live-tv',
  'agent',
  'watchlist',
  'genre',
  'login',
  'subscribe',
  'external-url',
] as const;

export type NavigationActionType = (typeof NAVIGATION_ACTION_TYPES)[number];

export interface NavigationItem {
  id: string;
  label: string;
  icon: NavigationIconId;
  actionType: NavigationActionType;
  genreFilter?: string;
  url?: string;
}

export interface SiteAppearanceSettings {
  navigationLabels: Record<PublicNavigationId, string>;
  navigationItems: NavigationItem[];
  navigationStyle: PublicNavigationStyle;
  fontStyle: SiteFontStyle;
  dismissedDefaultCatalogIds?: string[];
}

export const MAX_NAVIGATION_ITEMS = 12;

export const DEFAULT_NAVIGATION_ITEMS: NavigationItem[] = [
  { id: 'home', label: 'Home', icon: 'home', actionType: 'home' },
  { id: 'movies', label: 'Nigerian', icon: 'movies', actionType: 'movies' },
  { id: 'series', label: 'Action', icon: 'series', actionType: 'series' },
  { id: 'agent', label: 'Agent', icon: 'music', actionType: 'agent' },
  { id: 'login', label: 'Profile', icon: 'login', actionType: 'login' },
];

export const DEFAULT_SITE_APPEARANCE: SiteAppearanceSettings = {
  navigationLabels: {
    home: 'Home',
    movies: 'Nigerian',
    series: 'Action',
    liveTv: 'Live TV',
    music: 'Agent',
    login: 'Profile',
  },
  navigationItems: DEFAULT_NAVIGATION_ITEMS,
  navigationStyle: 'bar',
  fontStyle: 'cinematic',
};

export const SITE_FONT_PRESETS: Record<SiteFontStyle, { label: string; body: string; display: string }> = {
  cinematic: {
    label: 'Cinematic',
    body: "'Plus Jakarta Sans', sans-serif",
    display: "'Outfit', sans-serif",
  },
  editorial: {
    label: 'Editorial',
    body: "'Plus Jakarta Sans', sans-serif",
    display: "Georgia, 'Times New Roman', serif",
  },
  system: {
    label: 'System',
    body: "Arial, Helvetica, sans-serif",
    display: "Arial, Helvetica, sans-serif",
  },
};

const ICON_SET = new Set<string>(NAVIGATION_ICON_IDS);
const ACTION_SET = new Set<string>(NAVIGATION_ACTION_TYPES);

export function sanitizeNavigationId(raw: string, fallbackIndex = 0): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || `nav-${fallbackIndex + 1}`;
}

export function sanitizeNavigationHttpsUrl(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return '';
    }
    return parsed.toString().slice(0, 500);
  } catch {
    return '';
  }
}

export function isNavigationIconId(value: unknown): value is NavigationIconId {
  return typeof value === 'string' && ICON_SET.has(value);
}

export function isNavigationActionType(value: unknown): value is NavigationActionType {
  return typeof value === 'string' && ACTION_SET.has(value);
}

function normalizeAgentLabel(rawLabel?: string | null): string {
  const trimmed = (rawLabel || '').trim();
  if (!trimmed || /^music(?:\s+videos?)?$/i.test(trimmed)) {
    return 'Agent';
  }
  return trimmed.slice(0, 24);
}

function normalizeProfileLabel(rawLabel?: string | null): string {
  const trimmed = (rawLabel || '').trim();
  if (!trimmed || /^(?:log\s*in|user\s*profile)$/i.test(trimmed)) {
    return 'Profile';
  }
  return trimmed.slice(0, 24);
}

export function buildNavigationItemsFromLabels(
  labels: Record<PublicNavigationId, string>
): NavigationItem[] {
  const moviesLabel = !labels.movies || labels.movies === 'Movies' ? 'Nigerian' : labels.movies;
  const seriesLabel = !labels.series || labels.series === 'Series' ? 'Action' : labels.series;
  const agentLabel = normalizeAgentLabel(labels.music);
  const profileLabel = normalizeProfileLabel(labels.login);
  return [
    { id: 'home', label: labels.home || 'Home', icon: 'home', actionType: 'home' },
    { id: 'movies', label: moviesLabel, icon: 'movies', actionType: 'movies' },
    { id: 'series', label: seriesLabel, icon: 'series', actionType: 'series' },
    { id: 'live-tv', label: labels.liveTv || 'Live TV', icon: 'live-tv', actionType: 'live-tv' },
    { id: 'agent', label: agentLabel, icon: 'music', actionType: 'agent' },
    { id: 'login', label: profileLabel, icon: 'login', actionType: 'login' },
  ];
}

export function syncNavigationLabelsFromItems(
  items: NavigationItem[],
  baseLabels: Record<PublicNavigationId, string> = DEFAULT_SITE_APPEARANCE.navigationLabels
): Record<PublicNavigationId, string> {
  const next = { ...baseLabels };
  const byAction: Partial<Record<NavigationActionType, PublicNavigationId>> = {
    home: 'home',
    movies: 'movies',
    series: 'series',
    'live-tv': 'liveTv',
    agent: 'music',
    login: 'login',
  };
  for (const item of items) {
    const key = byAction[item.actionType];
    if (key && item.label.trim()) {
      next[key] = item.label.trim().slice(0, 24);
    }
  }
  return next;
}

export function sanitizeNavigationItems(
  rawItems: unknown,
  fallbackLabels: Record<PublicNavigationId, string> = DEFAULT_SITE_APPEARANCE.navigationLabels
): NavigationItem[] {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return buildNavigationItemsFromLabels(fallbackLabels);
  }

  const sanitized: NavigationItem[] = [];
  const usedIds = new Set<string>();

  for (let i = 0; i < rawItems.length && sanitized.length < MAX_NAVIGATION_ITEMS; i += 1) {
    const candidate = rawItems[i];
    if (!candidate || typeof candidate !== 'object') continue;
    const item = candidate as Omit<Partial<NavigationItem>, 'actionType'> & { actionType?: string };
    const rawLabel = typeof item.label === 'string' ? item.label.trim().slice(0, 24) : '';
    if (!rawLabel) continue;

    const wasLegacyMusic = item.actionType === 'music';
    const actionType: NavigationActionType = wasLegacyMusic
      ? 'agent'
      : isNavigationActionType(item.actionType)
      ? item.actionType
      : 'home';

    const label = wasLegacyMusic
      ? normalizeAgentLabel(rawLabel)
      : actionType === 'login'
      ? normalizeProfileLabel(rawLabel)
      : rawLabel;

    const icon: NavigationIconId = isNavigationIconId(item.icon)
      ? item.icon
      : actionType === 'external-url'
      ? 'external-link'
      : actionType === 'agent'
      ? 'music'
      : actionType === 'movies' ||
        actionType === 'series' ||
        actionType === 'live-tv' ||
        actionType === 'login' ||
        actionType === 'home'
      ? actionType
      : 'compass';

    const rawId =
      wasLegacyMusic && item.id === 'music'
        ? 'agent'
        : typeof item.id === 'string'
        ? item.id
        : label;
    let id = sanitizeNavigationId(rawId, i);
    if (usedIds.has(id)) {
      let suffix = 2;
      while (usedIds.has(`${id.slice(0, 56)}-${suffix}`)) {
        suffix += 1;
      }
      id = `${id.slice(0, 56)}-${suffix}`;
    }
    usedIds.add(id);

    const cleanItem: NavigationItem = {
      id,
      label,
      icon,
      actionType,
    };

    if (
      (actionType === 'genre' ||
        actionType === 'home' ||
        actionType === 'movies' ||
        actionType === 'series' ||
        actionType === 'live-tv') &&
      typeof item.genreFilter === 'string' &&
      item.genreFilter.trim()
    ) {
      cleanItem.genreFilter = item.genreFilter.trim().slice(0, 40);
    }

    if (actionType === 'external-url') {
      const safeUrl = sanitizeNavigationHttpsUrl(item.url);
      if (!safeUrl) continue;
      cleanItem.url = safeUrl;
    }

    sanitized.push(cleanItem);
  }

  return sanitized.length > 0 ? sanitized : buildNavigationItemsFromLabels(fallbackLabels);
}

export function sanitizeSiteAppearance(value: unknown): SiteAppearanceSettings {
  if (!value || typeof value !== 'object') return DEFAULT_SITE_APPEARANCE;
  const input = value as Partial<SiteAppearanceSettings>;
  const labels = input.navigationLabels;
  const navigationLabels = { ...DEFAULT_SITE_APPEARANCE.navigationLabels };

  for (const key of Object.keys(navigationLabels) as PublicNavigationId[]) {
    const candidate = labels?.[key];
    if (typeof candidate === 'string' && candidate.trim()) {
      navigationLabels[key] =
        key === 'music'
          ? normalizeAgentLabel(candidate)
          : key === 'login'
          ? normalizeProfileLabel(candidate)
          : candidate.trim().slice(0, 24);
    }
  }

  let navigationItems = sanitizeNavigationItems(input.navigationItems, navigationLabels);

  const isLegacySixDefaults =
    navigationItems.length === 6 &&
    navigationItems[0]?.id === 'home' &&
    navigationItems[1]?.id === 'movies' &&
    navigationItems[1]?.label === 'Movies' &&
    navigationItems[2]?.id === 'series' &&
    navigationItems[2]?.label === 'Series' &&
    navigationItems[3]?.id === 'live-tv' &&
    (navigationItems[4]?.id === 'music' || navigationItems[4]?.id === 'agent') &&
    navigationItems[5]?.id === 'login';

  if (isLegacySixDefaults) {
    navigationItems = [
      navigationItems[0],
      { ...navigationItems[1], label: 'Nigerian' },
      { ...navigationItems[2], label: 'Action' },
      navigationItems[3],
      { ...navigationItems[4], id: 'agent', label: 'Agent', actionType: 'agent' },
      { ...navigationItems[5], label: normalizeProfileLabel(navigationItems[5]?.label) },
    ];
  }

  const syncedLabels = Array.isArray(input.navigationItems) && input.navigationItems.length > 0
    ? syncNavigationLabelsFromItems(navigationItems, navigationLabels)
    : syncNavigationLabelsFromItems(navigationItems, {
        ...navigationLabels,
        movies: navigationItems.find((i) => i.actionType === 'movies')?.label || 'Nigerian',
        series: navigationItems.find((i) => i.actionType === 'series')?.label || 'Action',
        login: navigationItems.find((i) => i.actionType === 'login')?.label || 'Profile',
      });

  const dismissedDefaultCatalogIds = Array.isArray(input.dismissedDefaultCatalogIds)
    ? Array.from(
        new Set(
          input.dismissedDefaultCatalogIds
            .filter((id): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id.trim()))
            .map((id) => id.trim())
        )
      ).slice(0, 200)
    : [];

  return {
    navigationLabels: syncedLabels,
    navigationItems,
    navigationStyle: input.navigationStyle === 'floating' ? 'floating' : 'bar',
    fontStyle:
      input.fontStyle === 'editorial' || input.fontStyle === 'system'
        ? input.fontStyle
        : 'cinematic',
    ...(dismissedDefaultCatalogIds.length > 0 ? { dismissedDefaultCatalogIds } : {}),
  };
}
