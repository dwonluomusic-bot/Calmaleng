import { BRAND_LOGO_FALLBACK, BRAND_LOGO_SOURCE } from './brand';

export type PublicNavigationId = 'home' | 'movies' | 'series' | 'liveTv' | 'music' | 'login';
export type PublicNavigationStyle = 'bar' | 'floating';
export type SiteFontStyle = 'cinematic' | 'editorial' | 'system';
export type FooterLinkTarget = 'home' | 'movies' | 'series' | 'live-tv' | 'agent';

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

export interface SiteBrandingSettings {
  siteName: string;
  tagline: string;
  logoUrl: string;
  logoFallbackUrl: string;
  searchPlaceholder: string;
  subscribeLabel: string;
  subscribedLabel: string;
  adminSubtitle: string;
}

export interface SiteThemeSettings {
  brandColor: string;
  backgroundColor: string;
  foregroundColor: string;
  mutedColor: string;
  headerBackgroundColor: string;
  footerBackgroundColor: string;
}

export const DEFAULT_POST_OPEN_SOUNDTRACK_URL = '/assets/aistudio/SOUNDTRACK_2222222_8793c8be.MP3';
export const MUTED_SOUNDTRACK_SENTINEL = '/audio/off';

export interface WelcomeAdSettings {
  enabled: boolean;
  topLabel: string;
  imageUrl: string;
  imageAlt: string;
  audioUrl: string;
  durationSeconds: number;
  showSkipButton: boolean;
  skipButtonLabel: string;
}

export interface HomeSectionsSettings {
  showHero: boolean;
  heroAutoRotateMs: number;
  featuredCatalogIds: string[];
  showCallStrip: boolean;
  callStripPhone: string;
  callStripImageUrl: string;
  callStripAlt: string;
  showProducerStrip: boolean;
  showLatestSection: boolean;
  latestEyebrow: string;
  latestHeading: string;
  allContentEyebrow: string;
  allContentHeading: string;
  allMoviesTabLabel: string;
  downloadedTabLabel: string;
}

export interface FooterContactItem {
  name: string;
  phone: string;
}

export interface FooterLinkItem {
  target: FooterLinkTarget;
  label: string;
}

export interface FooterSettings {
  enabled: boolean;
  browseHeading: string;
  supportHeading: string;
  supportEmail: string;
  copyrightText: string;
  contacts: FooterContactItem[];
  links: FooterLinkItem[];
}

export interface AgentPageSettings {
  eyebrow: string;
  title: string;
  subtitle: string;
  formHeading: string;
  submitButtonLabel: string;
  fullNameLabel: string;
  phoneLabel: string;
  locationLabel: string;
  businessNameLabel: string;
  catalogEyebrow: string;
  catalogHeading: string;
  browseButtonLabel: string;
}

export type PromoAdPlacement = 'home-banner' | 'between-sections' | 'welcome';

export interface PromoAdItem {
  id: string;
  title: string;
  subtitle: string;
  imageUrl: string;
  ctaLabel: string;
  linkUrl: string;
  catalogItemId: string;
  placement: PromoAdPlacement;
  active: boolean;
}

export interface FeaturedSlideItem {
  id: string;
  title: string;
  subtitle: string;
  posterUrl: string;
  catalogItemId: string;
  linkUrl: string;
  active: boolean;
}

export interface SiteAppearanceSettings {
  navigationLabels: Record<PublicNavigationId, string>;
  navigationItems: NavigationItem[];
  navigationStyle: PublicNavigationStyle;
  fontStyle: SiteFontStyle;
  dismissedDefaultCatalogIds?: string[];
  posterOrderIds?: string[];
  promoAds?: PromoAdItem[];
  featuredSlides?: FeaturedSlideItem[];
  branding: SiteBrandingSettings;
  theme: SiteThemeSettings;
  welcomeAd: WelcomeAdSettings;
  homeSections: HomeSectionsSettings;
  footer: FooterSettings;
  agentPage: AgentPageSettings;
}

export const MAX_NAVIGATION_ITEMS = 12;

export const DEFAULT_NAVIGATION_ITEMS: NavigationItem[] = [
  { id: 'home', label: 'Home', icon: 'home', actionType: 'home' },
  { id: 'movies', label: 'Nigerians', icon: 'movies', actionType: 'movies' },
  { id: 'series', label: 'Action', icon: 'series', actionType: 'series' },
  { id: 'startimes', label: 'Live Tv', icon: 'live-tv', actionType: 'live-tv' },
  { id: 'agent', label: 'Agents', icon: 'music', actionType: 'agent' },
  { id: 'login', label: 'Profile', icon: 'login', actionType: 'login' },
];

export const DEFAULT_SITE_BRANDING: SiteBrandingSettings = {
  siteName: 'Wanluomovies',
  tagline: 'Nigerians & Action',
  logoUrl: BRAND_LOGO_SOURCE,
  logoFallbackUrl: BRAND_LOGO_FALLBACK,
  searchPlaceholder: 'Search Nigerians, Action...',
  subscribeLabel: 'Subscribe',
  subscribedLabel: 'Subscribed',
  adminSubtitle: 'Admin Console',
};

export const DEFAULT_SITE_THEME: SiteThemeSettings = {
  brandColor: '#fb923c',
  backgroundColor: '#f0f5fc',
  foregroundColor: '#1e293b',
  mutedColor: '#52637a',
  headerBackgroundColor: '#f0f5fc',
  footerBackgroundColor: '#f0f5fc',
};

export const DEFAULT_WELCOME_AD: WelcomeAdSettings = {
  enabled: false,
  topLabel: 'Loading',
  imageUrl: '',
  imageAlt: '',
  audioUrl: DEFAULT_POST_OPEN_SOUNDTRACK_URL,
  durationSeconds: 3,
  showSkipButton: false,
  skipButtonLabel: 'Skip',
};

export const DEFAULT_HOME_SECTIONS: HomeSectionsSettings = {
  showHero: true,
  heroAutoRotateMs: 6000,
  featuredCatalogIds: [],
  showCallStrip: false,
  callStripPhone: '0783018655',
  callStripImageUrl: '/assets/aistudio/Glossy_Green_Phone_Contact_Badge_2fc9fb7d.png',
  callStripAlt: 'Call 0783018655',
  showProducerStrip: true,
  showLatestSection: false,
  latestEyebrow: 'Fresh picks',
  latestHeading: 'Latest Movies',
  allContentEyebrow: 'All content',
  allContentHeading: 'Nigerians & Action',
  allMoviesTabLabel: 'All Movies',
  downloadedTabLabel: 'Downloaded',
};

export const DEFAULT_FOOTER_SETTINGS: FooterSettings = {
  enabled: true,
  browseHeading: 'Browse Catalog',
  supportHeading: 'Production & Support',
  supportEmail: 'wanluomovies@gmail.com',
  copyrightText: 'Wanluomovies',
  contacts: [
    { name: 'Producer Robinson', phone: '0783018655' },
    { name: 'Producer Tommis Brown', phone: '0786037459' },
  ],
  links: [
    { target: 'movies', label: 'Nigerians' },
    { target: 'series', label: 'Action' },
    { target: 'live-tv', label: 'Live Tv' },
    { target: 'agent', label: 'Agents' },
  ],
};

export const DEFAULT_AGENT_PAGE_SETTINGS: AgentPageSettings = {
  eyebrow: 'Wanluomovies · Uganda',
  title: 'Wanluomovies Agent',
  subtitle: '',
  formHeading: 'Agent Registration',
  submitButtonLabel: 'Save Registration',
  fullNameLabel: 'Full Name',
  phoneLabel: 'Mobile Number',
  locationLabel: 'Town / District',
  businessNameLabel: 'Bibanda / Shop Name',
  catalogEyebrow: 'Offline Ready',
  catalogHeading: 'Latest Download-Ready Titles',
  browseButtonLabel: 'Browse full catalog',
};

export const DEFAULT_SITE_APPEARANCE: SiteAppearanceSettings = {
  navigationLabels: {
    home: 'Home',
    movies: 'Nigerians',
    series: 'Action',
    liveTv: 'Live Tv',
    music: 'Agents',
    login: 'Profile',
  },
  navigationItems: DEFAULT_NAVIGATION_ITEMS,
  navigationStyle: 'bar',
  fontStyle: 'cinematic',
  branding: DEFAULT_SITE_BRANDING,
  theme: DEFAULT_SITE_THEME,
  welcomeAd: DEFAULT_WELCOME_AD,
  homeSections: DEFAULT_HOME_SECTIONS,
  footer: DEFAULT_FOOTER_SETTINGS,
  agentPage: DEFAULT_AGENT_PAGE_SETTINGS,
};

export const SITE_FONT_PRESETS: Record<SiteFontStyle, { label: string; body: string; display: string }> = {
  cinematic: {
    label: 'Cinematic',
    body: "'Plus Jakarta Sans', sans-serif",
    display: "'Plus Jakarta Sans', sans-serif",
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

export const THEME_COLOR_PRESETS: Array<{ name: string; theme: SiteThemeSettings }> = [
  {
    name: 'Ice Blue & Orange',
    theme: { ...DEFAULT_SITE_THEME },
  },
  {
    name: 'White & Liquid Blue',
    theme: {
      brandColor: '#0077ff',
      backgroundColor: '#eef6ff',
      foregroundColor: '#0b2545',
      mutedColor: '#486581',
      headerBackgroundColor: '#f2f8ff',
      footerBackgroundColor: '#e6f2ff',
    },
  },
  {
    name: 'Uppbeat Pink & Midnight',
    theme: {
      brandColor: '#ff3c68',
      backgroundColor: '#090b14',
      foregroundColor: '#f3f4f6',
      mutedColor: '#9ca3af',
      headerBackgroundColor: '#0e1120',
      footerBackgroundColor: '#0e1120',
    },
  },
  {
    name: 'Luo Glass Light & Orange',
    theme: {
      brandColor: '#f97316',
      backgroundColor: '#eef4fb',
      foregroundColor: '#171f2e',
      mutedColor: '#596475',
      headerBackgroundColor: '#0b192c',
      footerBackgroundColor: '#0b192c',
    },
  },
  {
    name: 'Navy & Gold',
    theme: {
      brandColor: '#eab308',
      backgroundColor: '#0b192c',
      foregroundColor: '#f8fafc',
      mutedColor: '#cbd5e1',
      headerBackgroundColor: '#0b192c',
      footerBackgroundColor: '#0b192c',
    },
  },
  {
    name: 'Royal Sapphire & Sun',
    theme: {
      brandColor: '#facc15',
      backgroundColor: '#102a43',
      foregroundColor: '#f8fafc',
      mutedColor: '#cbd5e1',
      headerBackgroundColor: '#102a43',
      footerBackgroundColor: '#102a43',
    },
  },
  {
    name: 'Midnight Cobalt',
    theme: {
      brandColor: '#f59e0b',
      backgroundColor: '#0a192f',
      foregroundColor: '#f8fafc',
      mutedColor: '#cbd5e1',
      headerBackgroundColor: '#0a192f',
      footerBackgroundColor: '#0a192f',
    },
  },
  {
    name: 'Emerald Studio',
    theme: {
      brandColor: '#059669',
      backgroundColor: '#062019',
      foregroundColor: '#f8fafc',
      mutedColor: '#cbd5e1',
      headerBackgroundColor: '#062019',
      footerBackgroundColor: '#062019',
    },
  },
  {
    name: 'Electric Indigo',
    theme: {
      brandColor: '#4f46e5',
      backgroundColor: '#0b1021',
      foregroundColor: '#f8fafc',
      mutedColor: '#cbd5e1',
      headerBackgroundColor: '#0b1021',
      footerBackgroundColor: '#0b1021',
    },
  },
];

const ICON_SET = new Set<string>(NAVIGATION_ICON_IDS);
const ACTION_SET = new Set<string>(NAVIGATION_ACTION_TYPES);
const FOOTER_TARGET_SET = new Set<string>(['home', 'movies', 'series', 'live-tv', 'agent']);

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

export function sanitizeSiteAssetUrl(raw?: string | null, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (
    trimmed.startsWith('/uploads/') ||
    trimmed.startsWith('/audio/') ||
    trimmed.startsWith('/images/') ||
    trimmed.startsWith('/assets/') ||
    trimmed.startsWith('/src/assets/') ||
    trimmed.startsWith('/api/media/')
  ) {
    return !/\s/.test(trimmed) ? trimmed.slice(0, 500) : fallback;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, 500);
    }
  } catch {
    return fallback;
  }
  return fallback;
}

export function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toLowerCase() : fallback;
}

function sanitizeText(raw: unknown, fallback: string, maxLen: number, allowEmpty = false): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().slice(0, maxLen);
  if (!trimmed && !allowEmpty) return fallback;
  return trimmed;
}

export function isNavigationIconId(value: unknown): value is NavigationIconId {
  return typeof value === 'string' && ICON_SET.has(value);
}

export function isNavigationActionType(value: unknown): value is NavigationActionType {
  return typeof value === 'string' && ACTION_SET.has(value);
}

function normalizeAgentLabel(rawLabel?: string | null): string {
  const trimmed = (rawLabel || '').trim();
  if (!trimmed || /^(?:music(?:\s+videos?)?|agent)$/i.test(trimmed)) {
    return 'Agents';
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

function normalizeLiveTvLabel(rawLabel?: string | null): string {
  const trimmed = (rawLabel || '').trim();
  if (!trimmed || /^startimes(?:\s+decoder)?$/i.test(trimmed)) {
    return 'Live Tv';
  }
  return trimmed.slice(0, 24);
}

function normalizeNigeriansLabel(rawLabel: string | undefined): string {
  const trimmed = (rawLabel || '').trim();
  if (!trimmed || /^(?:movies|nigerian)$/i.test(trimmed)) {
    return 'Nigerians';
  }
  return trimmed.slice(0, 24);
}

function normalizeActionLabel(rawLabel: string | undefined): string {
  const trimmed = (rawLabel || '').trim();
  if (!trimmed || /^series$/i.test(trimmed)) {
    return 'Action';
  }
  return trimmed.slice(0, 24);
}

export function buildNavigationItemsFromLabels(
  labels: Record<PublicNavigationId, string>
): NavigationItem[] {
  const moviesLabel = normalizeNigeriansLabel(labels.movies);
  const seriesLabel = normalizeActionLabel(labels.series);
  const liveTvLabel = normalizeLiveTvLabel(labels.liveTv);
  const agentLabel = normalizeAgentLabel(labels.music);
  const profileLabel = normalizeProfileLabel(labels.login);
  return [
    { id: 'home', label: labels.home || 'Home', icon: 'home', actionType: 'home' },
    { id: 'movies', label: moviesLabel, icon: 'movies', actionType: 'movies' },
    { id: 'series', label: seriesLabel, icon: 'series', actionType: 'series' },
    { id: 'startimes', label: liveTvLabel, icon: 'live-tv', actionType: 'live-tv' },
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

    if (item.actionType === 'radio' || item.id === 'radio') continue;
    if (item.actionType === 'shorts' || item.id === 'shorts') continue;

    const wasLegacyMusic = item.actionType === 'music';
    const actionType: NavigationActionType = wasLegacyMusic
      ? 'agent'
      : isNavigationActionType(item.actionType)
      ? item.actionType
      : 'home';

    const label = wasLegacyMusic || actionType === 'agent'
      ? normalizeAgentLabel(rawLabel)
      : actionType === 'movies'
      ? normalizeNigeriansLabel(rawLabel)
      : actionType === 'series'
      ? normalizeActionLabel(rawLabel)
      : actionType === 'live-tv'
      ? normalizeLiveTvLabel(rawLabel)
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

function sanitizeBranding(raw: unknown): SiteBrandingSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SITE_BRANDING };
  const input = raw as Partial<SiteBrandingSettings>;
  const legacyLogoPaths = new Set([
    '/images/wanluo-movies-logo-transparent.png',
    '/images/wanluo-movies-logo.png',
    '/images/logo.jpg',
  ]);
  const rawLogoUrl =
    sanitizeSiteAssetUrl(input.logoUrl, DEFAULT_SITE_BRANDING.logoUrl) ||
    DEFAULT_SITE_BRANDING.logoUrl;
  const logoUrl = legacyLogoPaths.has(rawLogoUrl.trim())
    ? DEFAULT_SITE_BRANDING.logoUrl
    : rawLogoUrl;
  const rawLogoFallbackUrl =
    sanitizeSiteAssetUrl(input.logoFallbackUrl, DEFAULT_SITE_BRANDING.logoFallbackUrl) ||
    DEFAULT_SITE_BRANDING.logoFallbackUrl;
  const logoFallbackUrl = legacyLogoPaths.has(rawLogoFallbackUrl.trim())
    ? DEFAULT_SITE_BRANDING.logoFallbackUrl
    : rawLogoFallbackUrl;
  const rawTagline = sanitizeText(input.tagline, DEFAULT_SITE_BRANDING.tagline, 120, true);
  const tagline = /^(?:movies\s*(?:&|and)\s*series|nigerian\s*(?:&|and)\s*action)$/i.test(rawTagline.trim())
    ? 'Nigerians & Action'
    : rawTagline;
  const rawSearchPlaceholder = sanitizeText(
    input.searchPlaceholder,
    DEFAULT_SITE_BRANDING.searchPlaceholder,
    60
  );
  const searchPlaceholder = /^search\s+(?:movies\s*,\s*series|nigerian\s*,\s*action)\.{0,3}$/i.test(
    rawSearchPlaceholder.trim()
  )
    ? 'Search Nigerians, Action...'
    : rawSearchPlaceholder;
  return {
    siteName: sanitizeText(input.siteName, DEFAULT_SITE_BRANDING.siteName, 60),
    tagline,
    logoUrl,
    logoFallbackUrl,
    searchPlaceholder,
    subscribeLabel: sanitizeText(input.subscribeLabel, DEFAULT_SITE_BRANDING.subscribeLabel, 32),
    subscribedLabel: sanitizeText(input.subscribedLabel, DEFAULT_SITE_BRANDING.subscribedLabel, 32),
    adminSubtitle: sanitizeText(input.adminSubtitle, DEFAULT_SITE_BRANDING.adminSubtitle, 40),
  };
}

function getHexLuminance(hexColor: string): number {
  const clean = hexColor.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return 0.9;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function sanitizeTheme(raw: unknown): SiteThemeSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SITE_THEME };
  const input = raw as Partial<SiteThemeSettings>;
  const brandColor = sanitizeHexColor(input.brandColor, DEFAULT_SITE_THEME.brandColor);
  const backgroundColor = sanitizeHexColor(input.backgroundColor, DEFAULT_SITE_THEME.backgroundColor);
  const foregroundColor = sanitizeHexColor(input.foregroundColor, DEFAULT_SITE_THEME.foregroundColor);
  const mutedColor = sanitizeHexColor(input.mutedColor, DEFAULT_SITE_THEME.mutedColor);
  const headerBackgroundColor = sanitizeHexColor(
    input.headerBackgroundColor,
    DEFAULT_SITE_THEME.headerBackgroundColor
  );
  const footerBackgroundColor = sanitizeHexColor(
    input.footerBackgroundColor,
    headerBackgroundColor
  );

  const resolvedBackground = backgroundColor;
  const resolvedFooter = footerBackgroundColor || headerBackgroundColor;
  const bgLum = getHexLuminance(resolvedBackground);
  const isLightTheme = bgLum > 0.6;
  const fgLum = getHexLuminance(foregroundColor);
  const mutedLum = getHexLuminance(mutedColor);

  const resolvedForeground = isLightTheme
    ? fgLum > 0.55
      ? '#171f2e'
      : foregroundColor
    : fgLum < 0.45
    ? '#f8fafc'
    : foregroundColor;
  const resolvedMuted = isLightTheme
    ? mutedLum > 0.65
      ? '#596475'
      : mutedColor
    : mutedLum < 0.4
    ? '#cbd5e1'
    : mutedColor;

  return {
    brandColor,
    backgroundColor: resolvedBackground,
    foregroundColor: resolvedForeground,
    mutedColor: resolvedMuted,
    headerBackgroundColor,
    footerBackgroundColor: resolvedFooter,
  };
}

function sanitizeWelcomeAd(raw: unknown): WelcomeAdSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_WELCOME_AD };
  const input = raw as Partial<WelcomeAdSettings>;
  const rawDur =
    typeof input.durationSeconds === 'number' && Number.isFinite(input.durationSeconds)
      ? Math.round(input.durationSeconds)
      : DEFAULT_WELCOME_AD.durationSeconds;
  const audioUrl =
    typeof input.audioUrl === 'string'
      ? input.audioUrl.trim() === '' || input.audioUrl.trim() === MUTED_SOUNDTRACK_SENTINEL
        ? MUTED_SOUNDTRACK_SENTINEL
        : sanitizeSiteAssetUrl(input.audioUrl, '')
      : DEFAULT_WELCOME_AD.audioUrl;
  return {
    enabled: typeof input.enabled === 'boolean' ? input.enabled : DEFAULT_WELCOME_AD.enabled,
    topLabel: sanitizeText(input.topLabel, DEFAULT_WELCOME_AD.topLabel, 60, true),
    imageUrl: sanitizeSiteAssetUrl(input.imageUrl, DEFAULT_WELCOME_AD.imageUrl),
    imageAlt: sanitizeText(input.imageAlt, DEFAULT_WELCOME_AD.imageAlt, 240, true),
    audioUrl,
    durationSeconds: Math.min(60, Math.max(3, rawDur)),
    showSkipButton:
      typeof input.showSkipButton === 'boolean'
        ? input.showSkipButton
        : DEFAULT_WELCOME_AD.showSkipButton,
    skipButtonLabel: sanitizeText(
      input.skipButtonLabel,
      DEFAULT_WELCOME_AD.skipButtonLabel,
      24
    ),
  };
}

function sanitizeHomeSections(raw: unknown): HomeSectionsSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_HOME_SECTIONS };
  const input = raw as Partial<HomeSectionsSettings>;
  const rawRotate =
    typeof input.heroAutoRotateMs === 'number' && Number.isFinite(input.heroAutoRotateMs)
      ? Math.round(input.heroAutoRotateMs)
      : DEFAULT_HOME_SECTIONS.heroAutoRotateMs;
  const featuredCatalogIds = Array.isArray(input.featuredCatalogIds)
    ? Array.from(
        new Set(
          input.featuredCatalogIds
            .filter((id): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id.trim()))
            .map((id) => id.trim())
        )
      ).slice(0, 20)
    : [];
  return {
    showHero:
      typeof input.showHero === 'boolean' ? input.showHero : DEFAULT_HOME_SECTIONS.showHero,
    heroAutoRotateMs: Math.min(30000, Math.max(2000, rawRotate)),
    featuredCatalogIds,
    showCallStrip:
      typeof input.showCallStrip === 'boolean'
        ? input.showCallStrip
        : DEFAULT_HOME_SECTIONS.showCallStrip,
    callStripPhone: sanitizeText(
      input.callStripPhone,
      DEFAULT_HOME_SECTIONS.callStripPhone,
      32,
      true
    ),
    callStripImageUrl: sanitizeSiteAssetUrl(
      input.callStripImageUrl,
      DEFAULT_HOME_SECTIONS.callStripImageUrl
    ),
    callStripAlt: sanitizeText(input.callStripAlt, DEFAULT_HOME_SECTIONS.callStripAlt, 120, true),
    showProducerStrip:
      typeof input.showProducerStrip === 'boolean'
        ? input.showProducerStrip
        : DEFAULT_HOME_SECTIONS.showProducerStrip,
    showLatestSection:
      typeof input.showLatestSection === 'boolean'
        ? input.showLatestSection
        : DEFAULT_HOME_SECTIONS.showLatestSection,
    latestEyebrow: sanitizeText(
      input.latestEyebrow,
      DEFAULT_HOME_SECTIONS.latestEyebrow,
      40,
      true
    ),
    latestHeading: sanitizeText(input.latestHeading, DEFAULT_HOME_SECTIONS.latestHeading, 60),
    allContentEyebrow: sanitizeText(
      input.allContentEyebrow,
      DEFAULT_HOME_SECTIONS.allContentEyebrow,
      40,
      true
    ),
    allContentHeading: (() => {
      const heading = sanitizeText(
        input.allContentHeading,
        DEFAULT_HOME_SECTIONS.allContentHeading,
        60
      );
      return /^(?:movies\s*(?:&|and)\s*series|nigerian\s*(?:&|and)\s*action)$/i.test(heading.trim())
        ? 'Nigerians & Action'
        : heading;
    })(),
    allMoviesTabLabel: sanitizeText(
      input.allMoviesTabLabel,
      DEFAULT_HOME_SECTIONS.allMoviesTabLabel,
      32
    ),
    downloadedTabLabel: sanitizeText(
      input.downloadedTabLabel,
      DEFAULT_HOME_SECTIONS.downloadedTabLabel,
      32
    ),
  };
}

function sanitizeFooter(raw: unknown): FooterSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_FOOTER_SETTINGS };
  const input = raw as Partial<FooterSettings>;
  const contacts: FooterContactItem[] = Array.isArray(input.contacts)
    ? input.contacts
        .filter((c): c is FooterContactItem => Boolean(c && typeof c === 'object'))
        .map((c) => ({
          name: typeof c.name === 'string' ? c.name.trim().slice(0, 60) : '',
          phone: typeof c.phone === 'string' ? c.phone.trim().slice(0, 32) : '',
        }))
        .filter((c) => c.name.length > 0 && c.phone.length > 0)
        .slice(0, 10)
    : [...DEFAULT_FOOTER_SETTINGS.contacts];

  const links: FooterLinkItem[] = Array.isArray(input.links)
    ? input.links
        .filter((l): l is FooterLinkItem => Boolean(l && typeof l === 'object'))
        .filter((l) => typeof l.target === 'string' && FOOTER_TARGET_SET.has(l.target))
        .map((l) => ({
          target: l.target,
          label:
            typeof l.label === 'string'
              ? (l.target === 'live-tv'
                  ? normalizeLiveTvLabel(l.label)
                  : l.target === 'movies' && /^(?:movies|nigerian)$/i.test(l.label.trim())
                  ? 'Nigerians'
                  : l.target === 'series' && /^series$/i.test(l.label.trim())
                  ? 'Action'
                  : l.target === 'agent'
                  ? normalizeAgentLabel(l.label)
                  : l.label.trim()
                ).slice(0, 32)
              : '',
        }))
        .filter((l) => l.label.length > 0)
        .slice(0, 10)
    : [...DEFAULT_FOOTER_SETTINGS.links];

  return {
    enabled:
      typeof input.enabled === 'boolean' ? input.enabled : DEFAULT_FOOTER_SETTINGS.enabled,
    browseHeading: sanitizeText(
      input.browseHeading,
      DEFAULT_FOOTER_SETTINGS.browseHeading,
      40
    ),
    supportHeading: sanitizeText(
      input.supportHeading,
      DEFAULT_FOOTER_SETTINGS.supportHeading,
      40
    ),
    supportEmail: sanitizeText(
      input.supportEmail,
      DEFAULT_FOOTER_SETTINGS.supportEmail,
      200,
      true
    ),
    copyrightText: sanitizeText(
      input.copyrightText,
      DEFAULT_FOOTER_SETTINGS.copyrightText,
      120
    ),
    contacts,
    links,
  };
}

function sanitizeAgentPage(raw: unknown): AgentPageSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_AGENT_PAGE_SETTINGS };
  const input = raw as Partial<AgentPageSettings>;
  return {
    eyebrow: sanitizeText(input.eyebrow, DEFAULT_AGENT_PAGE_SETTINGS.eyebrow, 60, true),
    title: sanitizeText(input.title, DEFAULT_AGENT_PAGE_SETTINGS.title, 80),
    subtitle: sanitizeText(input.subtitle, DEFAULT_AGENT_PAGE_SETTINGS.subtitle, 240, true),
    formHeading: sanitizeText(input.formHeading, DEFAULT_AGENT_PAGE_SETTINGS.formHeading, 80),
    submitButtonLabel: sanitizeText(
      input.submitButtonLabel,
      DEFAULT_AGENT_PAGE_SETTINGS.submitButtonLabel,
      40
    ),
    fullNameLabel: sanitizeText(
      input.fullNameLabel,
      DEFAULT_AGENT_PAGE_SETTINGS.fullNameLabel,
      40
    ),
    phoneLabel: sanitizeText(input.phoneLabel, DEFAULT_AGENT_PAGE_SETTINGS.phoneLabel, 40),
    locationLabel: sanitizeText(
      input.locationLabel,
      DEFAULT_AGENT_PAGE_SETTINGS.locationLabel,
      40
    ),
    businessNameLabel: sanitizeText(
      input.businessNameLabel,
      DEFAULT_AGENT_PAGE_SETTINGS.businessNameLabel,
      40
    ),
    catalogEyebrow: sanitizeText(
      input.catalogEyebrow,
      DEFAULT_AGENT_PAGE_SETTINGS.catalogEyebrow,
      60,
      true
    ),
    catalogHeading: sanitizeText(
      input.catalogHeading,
      DEFAULT_AGENT_PAGE_SETTINGS.catalogHeading,
      80
    ),
    browseButtonLabel: sanitizeText(
      input.browseButtonLabel,
      DEFAULT_AGENT_PAGE_SETTINGS.browseButtonLabel,
      40
    ),
  };
}

const PROMO_AD_PLACEMENT_SET = new Set<string>(['home-banner', 'between-sections', 'welcome']);

function sanitizePromoAds(raw: unknown): PromoAdItem[] {
  if (!Array.isArray(raw)) return [];
  const sanitized: PromoAdItem[] = [];
  const usedIds = new Set<string>();
  for (let i = 0; i < raw.length && sanitized.length < 20; i += 1) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') continue;
    const input = entry as Partial<PromoAdItem>;
    const title = typeof input.title === 'string' ? input.title.trim().slice(0, 80) : '';
    const imageUrl = sanitizeSiteAssetUrl(input.imageUrl, '');
    if (!title || !imageUrl) continue;

    let id = sanitizeNavigationId(typeof input.id === 'string' ? input.id : `ad-${i + 1}`, i);
    if (usedIds.has(id)) {
      let suffix = 2;
      while (usedIds.has(`${id.slice(0, 56)}-${suffix}`)) suffix += 1;
      id = `${id.slice(0, 56)}-${suffix}`;
    }
    usedIds.add(id);

    const rawCatalogId = typeof input.catalogItemId === 'string' ? input.catalogItemId.trim() : '';
    const catalogItemId = /^[a-zA-Z0-9_-]{1,128}$/.test(rawCatalogId) ? rawCatalogId : '';
    const linkUrl = catalogItemId ? '' : sanitizeNavigationHttpsUrl(input.linkUrl);
    const placement: PromoAdPlacement =
      typeof input.placement === 'string' && PROMO_AD_PLACEMENT_SET.has(input.placement)
        ? (input.placement as PromoAdPlacement)
        : 'home-banner';

    sanitized.push({
      id,
      title,
      subtitle: typeof input.subtitle === 'string' ? input.subtitle.trim().slice(0, 160) : '',
      imageUrl,
      ctaLabel: typeof input.ctaLabel === 'string' ? input.ctaLabel.trim().slice(0, 24) : '',
      linkUrl,
      catalogItemId,
      placement,
      active: typeof input.active === 'boolean' ? input.active : true,
    });
  }
  return sanitized;
}

function sanitizeFeaturedSlides(raw: unknown): FeaturedSlideItem[] {
  if (!Array.isArray(raw)) return [];
  const sanitized: FeaturedSlideItem[] = [];
  const usedIds = new Set<string>();
  for (let i = 0; i < raw.length && sanitized.length < 20; i += 1) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') continue;
    const input = entry as Partial<FeaturedSlideItem>;
    const title = typeof input.title === 'string' ? input.title.trim().slice(0, 80) : '';
    const posterUrl = sanitizeSiteAssetUrl(input.posterUrl, '');
    if (!title || !posterUrl) continue;

    let id = sanitizeNavigationId(typeof input.id === 'string' ? input.id : `feat-${i + 1}`, i);
    if (usedIds.has(id)) {
      let suffix = 2;
      while (usedIds.has(`${id.slice(0, 56)}-${suffix}`)) suffix += 1;
      id = `${id.slice(0, 56)}-${suffix}`;
    }
    usedIds.add(id);

    const rawCatalogId = typeof input.catalogItemId === 'string' ? input.catalogItemId.trim() : '';
    const catalogItemId = /^[a-zA-Z0-9_-]{1,128}$/.test(rawCatalogId) ? rawCatalogId : '';
    const linkUrl = catalogItemId ? '' : sanitizeNavigationHttpsUrl(input.linkUrl);

    sanitized.push({
      id,
      title,
      subtitle: typeof input.subtitle === 'string' ? input.subtitle.trim().slice(0, 120) : '',
      posterUrl,
      catalogItemId,
      linkUrl,
      active: typeof input.active === 'boolean' ? input.active : true,
    });
  }
  return sanitized;
}

export function sanitizePosterOrderIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(trimmed) || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= 2000) break;
  }
  return out;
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
        key === 'movies'
          ? normalizeNigeriansLabel(candidate)
          : key === 'series'
          ? normalizeActionLabel(candidate)
          : key === 'music'
          ? normalizeAgentLabel(candidate)
          : key === 'liveTv'
          ? normalizeLiveTvLabel(candidate)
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
      { ...navigationItems[1], label: 'Nigerians' },
      { ...navigationItems[2], label: 'Action' },
      navigationItems[3],
      { ...navigationItems[4], id: 'agent', label: 'Agents', actionType: 'agent' },
      { ...navigationItems[5], label: normalizeProfileLabel(navigationItems[5]?.label) },
    ];
  }

  if (navigationItems.length === 0) {
    navigationItems = buildNavigationItemsFromLabels(navigationLabels);
  }

  const hasStarTimesNav = navigationItems.some(
    (item) => item.actionType === 'live-tv' || item.id === 'startimes' || item.id === 'live-tv'
  );
  if (!hasStarTimesNav && navigationItems.length < MAX_NAVIGATION_ITEMS) {
    const startimesItem: NavigationItem = {
      id: 'startimes',
      label: 'Live Tv',
      icon: 'live-tv',
      actionType: 'live-tv',
    };
    const actionIdx = navigationItems.findIndex(
      (item) => item.actionType === 'series' || item.label.trim().toLowerCase().includes('action')
    );
    if (actionIdx >= 0) {
      navigationItems = [
        ...navigationItems.slice(0, actionIdx + 1),
        startimesItem,
        ...navigationItems.slice(actionIdx + 1),
      ];
    } else {
      const insertAt = Math.max(0, navigationItems.length - 1);
      navigationItems = [
        ...navigationItems.slice(0, insertAt),
        startimesItem,
        ...navigationItems.slice(insertAt),
      ];
    }
  }

  const syncedLabels = Array.isArray(input.navigationItems) && input.navigationItems.length > 0
    ? syncNavigationLabelsFromItems(navigationItems, navigationLabels)
    : syncNavigationLabelsFromItems(navigationItems, {
        ...navigationLabels,
        movies: navigationItems.find((i) => i.actionType === 'movies')?.label || 'Nigerians',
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

  const hasPosterOrderIds = Array.isArray(input.posterOrderIds);
  const posterOrderIds = hasPosterOrderIds ? sanitizePosterOrderIds(input.posterOrderIds) : undefined;

  const promoAds = sanitizePromoAds(input.promoAds);
  const featuredSlides = sanitizeFeaturedSlides(input.featuredSlides);

  return {
    navigationLabels: syncedLabels,
    navigationItems,
    navigationStyle: input.navigationStyle === 'floating' ? 'floating' : 'bar',
    fontStyle:
      input.fontStyle === 'editorial' || input.fontStyle === 'system'
        ? input.fontStyle
        : 'cinematic',
    ...(dismissedDefaultCatalogIds.length > 0 ? { dismissedDefaultCatalogIds } : {}),
    ...(posterOrderIds !== undefined ? { posterOrderIds } : {}),
    promoAds,
    featuredSlides,
    branding: sanitizeBranding(input.branding),
    theme: sanitizeTheme(input.theme),
    welcomeAd: sanitizeWelcomeAd(input.welcomeAd),
    homeSections: sanitizeHomeSections(input.homeSections),
    footer: sanitizeFooter(input.footer),
    agentPage: sanitizeAgentPage(input.agentPage),
  };
}
