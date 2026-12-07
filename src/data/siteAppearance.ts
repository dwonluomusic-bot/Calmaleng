export type PublicNavigationId = 'home' | 'movies' | 'series' | 'liveTv' | 'music' | 'login';
export type PublicNavigationStyle = 'bar' | 'floating';
export type SiteFontStyle = 'cinematic' | 'editorial' | 'system';

export interface SiteAppearanceSettings {
  navigationLabels: Record<PublicNavigationId, string>;
  navigationStyle: PublicNavigationStyle;
  fontStyle: SiteFontStyle;
}

export const DEFAULT_SITE_APPEARANCE: SiteAppearanceSettings = {
  navigationLabels: {
    home: 'Home',
    movies: 'Movies',
    series: 'Series',
    liveTv: 'Live TV',
    music: 'Music Video',
    login: 'Login',
  },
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

export function sanitizeSiteAppearance(value: unknown): SiteAppearanceSettings {
  if (!value || typeof value !== 'object') return DEFAULT_SITE_APPEARANCE;
  const input = value as Partial<SiteAppearanceSettings>;
  const labels = input.navigationLabels;
  const navigationLabels = { ...DEFAULT_SITE_APPEARANCE.navigationLabels };

  for (const key of Object.keys(navigationLabels) as PublicNavigationId[]) {
    const candidate = labels?.[key];
    if (typeof candidate === 'string' && candidate.trim()) {
      navigationLabels[key] = candidate.trim().slice(0, 24);
    }
  }

  return {
    navigationLabels,
    navigationStyle: input.navigationStyle === 'floating' ? 'floating' : 'bar',
    fontStyle:
      input.fontStyle === 'editorial' || input.fontStyle === 'system'
        ? input.fontStyle
        : 'cinematic',
  };
}
