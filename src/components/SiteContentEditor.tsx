import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Image as ImageIcon,
  Layout,
  Megaphone,
  Music,
  Palette,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Star,
  Trash2,
  Upload,
  UserCheck,
} from 'lucide-react';
import type { CatalogItem } from '../data/catalog';
import {
  DEFAULT_AGENT_PAGE_SETTINGS,
  DEFAULT_FOOTER_SETTINGS,
  DEFAULT_HOME_SECTIONS,
  DEFAULT_POST_OPEN_SOUNDTRACK_URL,
  DEFAULT_SITE_BRANDING,
  DEFAULT_SITE_THEME,
  DEFAULT_WELCOME_AD,
  MUTED_SOUNDTRACK_SENTINEL,
  type FooterLinkTarget,
  type SiteAppearanceSettings,
  THEME_COLOR_PRESETS,
} from '../data/siteAppearance';
import {
  type StorageAssetRecord,
  uploadAdminMediaFile,
} from '../services/firestoreService';
import { ResilientPosterImage } from './ResilientPosterImage';

type EditorTab = 'brand' | 'home' | 'welcome' | 'footer' | 'agent';

interface SiteContentEditorProps {
  settings: SiteAppearanceSettings;
  catalog: CatalogItem[];
  storageAssets: StorageAssetRecord[];
  uploadProviderChoice?: 'r2' | 'auto' | 'firebase';
  initialTab?: EditorTab;
  onSave: (settings: SiteAppearanceSettings) => Promise<void>;
}

const FOOTER_LINK_TARGETS: ReadonlyArray<{ value: FooterLinkTarget; label: string }> = [
  { value: 'home', label: 'Home' },
  { value: 'movies', label: 'Movies / Nigerian' },
  { value: 'series', label: 'Series / Action' },
  { value: 'live-tv', label: 'Live TV' },
  { value: 'agent', label: 'Agent Page' },
];

export function SiteContentEditor({
  settings,
  catalog,
  storageAssets,
  uploadProviderChoice = 'auto',
  initialTab,
  onSave,
}: SiteContentEditorProps) {
  const [activeTab, setActiveTab] = useState<EditorTab>(initialTab ?? 'brand');
  const [draft, setDraft] = useState<SiteAppearanceSettings>(settings);
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [uploadTarget, setUploadTarget] = useState<{ key: string; percent: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [heroPickerSearch, setHeroPickerSearch] = useState('');

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  useEffect(() => {
    if (!isDirty) {
      setDraft(settings);
    }
  }, [settings, isDirty]);

  const imageAssets = useMemo(
    () => storageAssets.filter((a) => a.kind === 'image').slice(0, 20),
    [storageAssets]
  );

  const audioAssets = useMemo(
    () => storageAssets.filter((a) => a.kind === 'audio').slice(0, 20),
    [storageAssets]
  );

  const heroCandidateCatalog = useMemo(() => {
    const q = heroPickerSearch.trim().toLowerCase();
    return catalog
      .filter((item) => item.type !== 'music')
      .filter(
        (item) =>
          !q ||
          item.title.toLowerCase().includes(q) ||
          item.genre.toLowerCase().includes(q)
      );
  }, [catalog, heroPickerSearch]);

  const pinnedHeroItems = useMemo(() => {
    const byId = new Map(catalog.map((item) => [item.id, item]));
    return draft.homeSections.featuredCatalogIds
      .map((id) => byId.get(id))
      .filter((item): item is CatalogItem => Boolean(item));
  }, [catalog, draft.homeSections.featuredCatalogIds]);

  const updateDraft = (updater: (curr: SiteAppearanceSettings) => SiteAppearanceSettings) => {
    setNotice(null);
    setError(null);
    setIsDirty(true);
    setDraft(updater);
  };

  const handleAssetUpload = async (
    event: ChangeEvent<HTMLInputElement>,
    kind: 'image' | 'audio',
    targetKey: string,
    onSuccess: (url: string) => void
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError(null);
    setNotice(null);
    setUploadTarget({ key: targetKey, percent: 0 });
    try {
      const url = await uploadAdminMediaFile(
        file,
        kind,
        (percent) => setUploadTarget({ key: targetKey, percent }),
        { preferredProvider: uploadProviderChoice }
      );
      onSuccess(url);
      setNotice('File uploaded. Click "Save Site Changes" to publish to all visitors.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setUploadTarget(null);
    }
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (uploadTarget) {
      setError('Wait for the active file upload to finish before saving.');
      return;
    }
    setNotice(null);
    setError(null);
    setIsSaving(true);
    try {
      await onSave({
        ...settings,
        branding: draft.branding,
        theme: draft.theme,
        welcomeAd: draft.welcomeAd,
        homeSections: draft.homeSections,
        footer: draft.footer,
        agentPage: draft.agentPage,
      });
      setIsDirty(false);
      setNotice('Site customization saved and published live to all visitors.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save site settings.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetActiveTab = async () => {
    setNotice(null);
    setError(null);
    const nextDraft: SiteAppearanceSettings = {
      ...settings,
      branding:
        activeTab === 'brand' ? { ...DEFAULT_SITE_BRANDING } : draft.branding,
      theme: activeTab === 'brand' ? { ...DEFAULT_SITE_THEME } : draft.theme,
      homeSections:
        activeTab === 'home' ? { ...DEFAULT_HOME_SECTIONS } : draft.homeSections,
      welcomeAd:
        activeTab === 'welcome' ? { ...DEFAULT_WELCOME_AD } : draft.welcomeAd,
      footer: activeTab === 'footer' ? { ...DEFAULT_FOOTER_SETTINGS } : draft.footer,
      agentPage:
        activeTab === 'agent' ? { ...DEFAULT_AGENT_PAGE_SETTINGS } : draft.agentPage,
    };
    setDraft(nextDraft);
    setIsSaving(true);
    try {
      await onSave(nextDraft);
      setIsDirty(false);
      setNotice('Restored default values for this section.');
    } catch (err) {
      setIsDirty(true);
      setError(err instanceof Error ? err.message : 'Failed to restore section defaults.');
    } finally {
      setIsSaving(false);
    }
  };

  const toggleFeaturedItem = (id: string) => {
    updateDraft((curr) => {
      const existing = curr.homeSections.featuredCatalogIds;
      const nextIds = existing.includes(id)
        ? existing.filter((itemId) => itemId !== id)
        : existing.length < 20
        ? [...existing, id]
        : existing;
      return {
        ...curr,
        homeSections: { ...curr.homeSections, featuredCatalogIds: nextIds },
      };
    });
  };

  const moveFeaturedItem = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    updateDraft((curr) => {
      const list = [...curr.homeSections.featuredCatalogIds];
      if (target < 0 || target >= list.length) return curr;
      const [moved] = list.splice(index, 1);
      list.splice(target, 0, moved);
      return {
        ...curr,
        homeSections: { ...curr.homeSections, featuredCatalogIds: list },
      };
    });
  };

  const tabs: ReadonlyArray<{ id: EditorTab; label: string; icon: typeof Palette }> = [
    { id: 'brand', label: 'Brand & Theme', icon: Palette },
    { id: 'home', label: 'Home & Hero', icon: Layout },
    { id: 'welcome', label: 'Loading & Audio', icon: Megaphone },
    { id: 'footer', label: 'Footer & Contacts', icon: Phone },
    { id: 'agent', label: 'Agent Page', icon: UserCheck },
  ];

  return (
    <form onSubmit={handleSave} className="max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#1f293b] bg-[#131a26] p-1">
          {tabs.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#1f2a3f] text-white border border-[#314160]'
                    : 'text-[#8e98ad] hover:text-white'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#fb954d]' : ''}`} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {isDirty && (
          <span className="text-xs font-medium text-[#fbbf24]">
            Unsaved changes
          </span>
        )}
      </div>

      {notice && (
        <p role="status" className="rounded-xl border border-[#2a5440] bg-[#162721] p-3.5 text-sm text-[#a7f3d0]">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl border border-[#6b2d39] bg-[#2a151b] p-3.5 text-sm text-[#fda4af]">
          {error}
        </p>
      )}

      {/* BRAND & THEME TAB */}
      {activeTab === 'brand' && (
        <div className="space-y-5">
          <section className="rounded-xl border border-[#1f293b] bg-[#131a26] p-4 sm:p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-white">Site Identity & Header Labels</h2>
              <p className="mt-1 text-xs text-[#8e98ad]">
                Edit your site name, browser title tagline, search placeholder, CTA buttons, and logo.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                <span>Site Name</span>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={draft.branding.siteName}
                  onChange={(e) =>
                    updateDraft((curr) => ({
                      ...curr,
                      branding: { ...curr.branding, siteName: e.target.value },
                    }))
                  }
                  className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                <span>Browser Tagline</span>
                <input
                  type="text"
                  maxLength={120}
                  value={draft.branding.tagline}
                  onChange={(e) =>
                    updateDraft((curr) => ({
                      ...curr,
                      branding: { ...curr.branding, tagline: e.target.value },
                    }))
                  }
                  placeholder="Movies & Series"
                  className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white placeholder-[#6d778a] outline-none focus:border-[#fb954d]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                <span>Search Bar Placeholder</span>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={draft.branding.searchPlaceholder}
                  onChange={(e) =>
                    updateDraft((curr) => ({
                      ...curr,
                      branding: { ...curr.branding, searchPlaceholder: e.target.value },
                    }))
                  }
                  className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                <span>Admin Console Subtitle</span>
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={draft.branding.adminSubtitle}
                  onChange={(e) =>
                    updateDraft((curr) => ({
                      ...curr,
                      branding: { ...curr.branding, adminSubtitle: e.target.value },
                    }))
                  }
                  className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                <span>Subscribe Button Label</span>
                <input
                  type="text"
                  required
                  maxLength={32}
                  value={draft.branding.subscribeLabel}
                  onChange={(e) =>
                    updateDraft((curr) => ({
                      ...curr,
                      branding: { ...curr.branding, subscribeLabel: e.target.value },
                    }))
                  }
                  className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                <span>Subscribed Badge Label</span>
                <input
                  type="text"
                  required
                  maxLength={32}
                  value={draft.branding.subscribedLabel}
                  onChange={(e) =>
                    updateDraft((curr) => ({
                      ...curr,
                      branding: { ...curr.branding, subscribedLabel: e.target.value },
                    }))
                  }
                  className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                />
              </label>
            </div>

            <div className="border-t border-[#1f293b] pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">Site Logo</span>
                <label className="h-9 px-3.5 rounded-lg bg-[#1a2436] hover:bg-[#233048] border border-[#2c3a54] text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#fb954d]" />
                  <span>
                    {uploadTarget?.key === 'brand-logo'
                      ? `Uploading ${uploadTarget.percent}%`
                      : 'Upload Logo'}
                  </span>
                  <input
                    type="file"
                    accept="image/*,.png,.jpg,.jpeg,.webp,.svg"
                    className="sr-only"
                    disabled={Boolean(uploadTarget)}
                    onChange={(e) =>
                      void handleAssetUpload(e, 'image', 'brand-logo', (url) =>
                        updateDraft((curr) => ({
                          ...curr,
                          branding: { ...curr.branding, logoUrl: url },
                        }))
                      )
                    }
                  />
                </label>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
                <div className="w-16 h-16 rounded-xl border border-[#2a364d] bg-[#09090b] flex items-center justify-center p-1.5 shrink-0 overflow-hidden">
                  <ResilientPosterImage
                    src={draft.branding.logoUrl}
                    alt="Site logo preview"
                    className="w-full h-full object-contain"
                    fallback={<ImageIcon className="w-6 h-6 text-[#6d778a]" />}
                  />
                </div>
                <div className="flex-1 w-full grid gap-2.5 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-[11px] font-medium text-[#b7c0d1]">
                    <span>Primary Logo URL</span>
                    <input
                      type="text"
                      maxLength={500}
                      value={draft.branding.logoUrl}
                      onChange={(e) =>
                        updateDraft((curr) => ({
                          ...curr,
                          branding: { ...curr.branding, logoUrl: e.target.value },
                        }))
                      }
                      className="h-9 rounded-lg border border-[#2a364d] bg-[#0f1622] px-2.5 text-xs text-white outline-none focus:border-[#fb954d]"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] font-medium text-[#b7c0d1]">
                    <span>Fallback Logo URL</span>
                    <input
                      type="text"
                      maxLength={500}
                      value={draft.branding.logoFallbackUrl}
                      onChange={(e) =>
                        updateDraft((curr) => ({
                          ...curr,
                          branding: { ...curr.branding, logoFallbackUrl: e.target.value },
                        }))
                      }
                      className="h-9 rounded-lg border border-[#2a364d] bg-[#0f1622] px-2.5 text-xs text-white outline-none focus:border-[#fb954d]"
                    />
                  </label>
                </div>
              </div>

              {imageAssets.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[11px] text-[#7c869a]">Pick from uploaded images</p>
                  <div className="flex items-center gap-1.5 overflow-x-auto py-1">
                    {imageAssets.map((asset) => (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() =>
                          updateDraft((curr) => ({
                            ...curr,
                            branding: { ...curr.branding, logoUrl: asset.url },
                          }))
                        }
                        title={asset.name}
                        className={`w-10 h-10 rounded-lg overflow-hidden shrink-0 border-2 bg-[#0f1622] ${
                          draft.branding.logoUrl === asset.url
                            ? 'border-[#fb954d]'
                            : 'border-transparent opacity-80 hover:opacity-100'
                        }`}
                      >
                        <ResilientPosterImage
                          src={asset.url}
                          alt={asset.name}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>

          <section className="rounded-xl border border-[#1f293b] bg-[#131a26] p-4 sm:p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-white">Theme & Color Palette</h2>
              <p className="mt-1 text-xs text-[#8e98ad]">
                Pick a preset or customize individual colors across accents, header, footer, and page surfaces.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {THEME_COLOR_PRESETS.map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() =>
                    updateDraft((curr) => ({
                      ...curr,
                      theme: { ...preset.theme },
                    }))
                  }
                  className="h-9 px-3 rounded-lg border border-[#2a364d] bg-[#0f1622] hover:border-[#fb954d] text-xs font-medium text-white inline-flex items-center gap-2 transition-colors"
                >
                  <span
                    className="w-3.5 h-3.5 rounded-full border border-white/25 shrink-0"
                    style={{ backgroundColor: preset.theme.brandColor }}
                  />
                  <span>{preset.name}</span>
                </button>
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {(
                [
                  { key: 'brandColor', label: 'Brand Accent Color' },
                  { key: 'backgroundColor', label: 'Page Background' },
                  { key: 'foregroundColor', label: 'Primary Text Color' },
                  { key: 'mutedColor', label: 'Muted Text Color' },
                  { key: 'headerBackgroundColor', label: 'Header Background' },
                  { key: 'footerBackgroundColor', label: 'Footer Background' },
                ] as const
              ).map(({ key, label }) => (
                <div
                  key={key}
                  className="rounded-lg border border-[#243047] bg-[#0f1622] p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-white">{label}</p>
                    <input
                      type="text"
                      maxLength={7}
                      aria-label={`${label} hex`}
                      value={draft.theme[key]}
                      onChange={(e) =>
                        updateDraft((curr) => ({
                          ...curr,
                          theme: { ...curr.theme, [key]: e.target.value },
                        }))
                      }
                      className="mt-1 w-24 h-7 rounded border border-[#2a364d] bg-[#131a26] px-2 text-xs font-mono text-[#cbd5e1] outline-none focus:border-[#fb954d]"
                    />
                  </div>
                  <input
                    type="color"
                    aria-label={`${label} picker`}
                    value={/^#[0-9a-fA-F]{6}$/.test(draft.theme[key]) ? draft.theme[key] : '#ea580c'}
                    onChange={(e) =>
                      updateDraft((curr) => ({
                        ...curr,
                        theme: { ...curr.theme, [key]: e.target.value },
                      }))
                    }
                    className="h-10 w-12 rounded-lg border border-[#2a364d] bg-transparent cursor-pointer shrink-0"
                  />
                </div>
              ))}
            </div>

            {/* Live mini theme preview */}
            <div
              className="rounded-xl border border-[#243047] overflow-hidden"
              style={{ backgroundColor: draft.theme.backgroundColor, color: draft.theme.foregroundColor }}
            >
              <div
                className="px-4 py-2.5 flex items-center justify-between text-white border-b border-white/10"
                style={{ backgroundColor: draft.theme.headerBackgroundColor }}
              >
                <span className="font-display text-sm font-bold">{draft.branding.siteName}</span>
                <span
                  className="px-3 py-1 rounded-full text-[11px] font-semibold text-white"
                  style={{ backgroundColor: draft.theme.brandColor }}
                >
                  {draft.branding.subscribeLabel}
                </span>
              </div>
              <div className="px-4 py-3 flex items-center justify-between gap-2">
                <div>
                  <p
                    className="text-[10px] font-bold uppercase tracking-widest"
                    style={{ color: draft.theme.brandColor }}
                  >
                    {draft.homeSections.latestEyebrow}
                  </p>
                  <p className="text-sm font-bold">{draft.homeSections.latestHeading}</p>
                  <p className="text-xs" style={{ color: draft.theme.mutedColor }}>
                    {draft.branding.tagline || 'Movies & Series'}
                  </p>
                </div>
                <span
                  className="px-2.5 py-1 rounded text-[11px] font-semibold text-white"
                  style={{ backgroundColor: draft.theme.brandColor }}
                >
                  Accent Preview
                </span>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* HOME & HERO TAB */}
      {activeTab === 'home' && (
        <div className="space-y-5">
          <section className="rounded-xl border border-[#1f293b] bg-[#131a26] p-4 sm:p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-white">Home Sections & Visibility</h2>
              <p className="mt-1 text-xs text-[#8e98ad]">
                Toggle sections on or off and customize every public home page heading and filter tab label.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  { key: 'showHero', label: 'Show Featured Hero Carousel' },
                  { key: 'showCallStrip', label: 'Show Call Badge Strip on Home' },
                  { key: 'showProducerStrip', label: 'Show Producer Credit Marquee Strip' },
                  { key: 'showLatestSection', label: 'Show Latest Movies Strip' },
                ] as const
              ).map(({ key, label }) => (
                <label
                  key={key}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[#243047] bg-[#0f1622] px-3.5 py-2.5 text-xs font-medium text-white cursor-pointer"
                >
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={draft.homeSections[key]}
                    onChange={(e) =>
                      updateDraft((curr) => ({
                        ...curr,
                        homeSections: { ...curr.homeSections, [key]: e.target.checked },
                      }))
                    }
                    className="h-4 w-4 accent-[#fb954d]"
                  />
                </label>
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                <span>Hero Slide Interval (seconds)</span>
                <input
                  type="number"
                  min={2}
                  max={30}
                  value={Math.round(draft.homeSections.heroAutoRotateMs / 1000)}
                  onChange={(e) => {
                    const sec = Math.min(30, Math.max(2, Number(e.target.value) || 6));
                    updateDraft((curr) => ({
                      ...curr,
                      homeSections: { ...curr.homeSections, heroAutoRotateMs: sec * 1000 },
                    }));
                  }}
                  className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                <span>Latest Section Eyebrow</span>
                <input
                  type="text"
                  maxLength={40}
                  value={draft.homeSections.latestEyebrow}
                  onChange={(e) =>
                    updateDraft((curr) => ({
                      ...curr,
                      homeSections: { ...curr.homeSections, latestEyebrow: e.target.value },
                    }))
                  }
                  className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                <span>Latest Section Heading</span>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={draft.homeSections.latestHeading}
                  onChange={(e) =>
                    updateDraft((curr) => ({
                      ...curr,
                      homeSections: { ...curr.homeSections, latestHeading: e.target.value },
                    }))
                  }
                  className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                <span>Catalog Grid Eyebrow</span>
                <input
                  type="text"
                  maxLength={40}
                  value={draft.homeSections.allContentEyebrow}
                  onChange={(e) =>
                    updateDraft((curr) => ({
                      ...curr,
                      homeSections: { ...curr.homeSections, allContentEyebrow: e.target.value },
                    }))
                  }
                  className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                <span>Catalog Grid Heading</span>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={draft.homeSections.allContentHeading}
                  onChange={(e) =>
                    updateDraft((curr) => ({
                      ...curr,
                      homeSections: { ...curr.homeSections, allContentHeading: e.target.value },
                    }))
                  }
                  className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                  <span>All Tab Label</span>
                  <input
                    type="text"
                    required
                    maxLength={32}
                    value={draft.homeSections.allMoviesTabLabel}
                    onChange={(e) =>
                      updateDraft((curr) => ({
                        ...curr,
                        homeSections: { ...curr.homeSections, allMoviesTabLabel: e.target.value },
                      }))
                    }
                    className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                  <span>Saved Tab Label</span>
                  <input
                    type="text"
                    required
                    maxLength={32}
                    value={draft.homeSections.downloadedTabLabel}
                    onChange={(e) =>
                      updateDraft((curr) => ({
                        ...curr,
                        homeSections: { ...curr.homeSections, downloadedTabLabel: e.target.value },
                      }))
                    }
                    className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                  />
                </label>
              </div>
            </div>
          </section>

          {/* Call Badge Strip Settings */}
          <section className="rounded-xl border border-[#1f293b] bg-[#131a26] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white">Home Call Badge Strip</h3>
                <p className="text-xs text-[#7c869a]">
                  Customize the clickable phone banner displayed right under the Hero slider.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {draft.homeSections.callStripImageUrl &&
                  draft.homeSections.callStripImageUrl !== DEFAULT_HOME_SECTIONS.callStripImageUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft((curr) => ({
                          ...curr,
                          homeSections: {
                            ...curr.homeSections,
                            callStripImageUrl: DEFAULT_HOME_SECTIONS.callStripImageUrl,
                          },
                        }))
                      }
                      className="h-9 px-3 rounded-lg border border-[#2c3a54] bg-[#0f1622] text-xs font-medium text-[#b7c0d1] hover:text-white"
                    >
                      Use Default Call Button
                    </button>
                  )}
                <label className="h-9 px-3.5 rounded-lg bg-[#1a2436] hover:bg-[#233048] border border-[#2c3a54] text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#fb954d]" />
                  <span>
                    {uploadTarget?.key === 'call-badge'
                      ? `Uploading ${uploadTarget.percent}%`
                      : 'Upload Custom Badge'}
                  </span>
                  <input
                    type="file"
                    accept="image/*,.png,.jpg,.jpeg,.webp"
                    className="sr-only"
                    disabled={Boolean(uploadTarget)}
                    onChange={(e) =>
                      void handleAssetUpload(e, 'image', 'call-badge', (url) =>
                        updateDraft((curr) => ({
                          ...curr,
                          homeSections: { ...curr.homeSections, callStripImageUrl: url },
                        }))
                      )
                    }
                  />
                </label>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                <span>Phone Number (tel:)</span>
                <input
                  type="text"
                  maxLength={32}
                  value={draft.homeSections.callStripPhone}
                  onChange={(e) =>
                    updateDraft((curr) => ({
                      ...curr,
                      homeSections: { ...curr.homeSections, callStripPhone: e.target.value },
                    }))
                  }
                  className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                <span>Badge Image URL</span>
                <input
                  type="text"
                  maxLength={500}
                  value={draft.homeSections.callStripImageUrl}
                  onChange={(e) =>
                    updateDraft((curr) => ({
                      ...curr,
                      homeSections: { ...curr.homeSections, callStripImageUrl: e.target.value },
                    }))
                  }
                  className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                <span>Image Alt Text</span>
                <input
                  type="text"
                  maxLength={120}
                  value={draft.homeSections.callStripAlt}
                  onChange={(e) =>
                    updateDraft((curr) => ({
                      ...curr,
                      homeSections: { ...curr.homeSections, callStripAlt: e.target.value },
                    }))
                  }
                  className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                />
              </label>
            </div>

            {draft.homeSections.callStripImageUrl && (
              <div className="rounded-lg bg-[#121216] border border-[#243047] p-3 flex justify-center">
                <img
                  src={draft.homeSections.callStripImageUrl}
                  alt={draft.homeSections.callStripAlt}
                  className="h-12 object-contain"
                />
              </div>
            )}
          </section>

          {/* Featured Hero Carousel Titles Picker */}
          <section className="rounded-xl border border-[#1f293b] bg-[#131a26] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Pinned Featured Hero Titles ({pinnedHeroItems.length}/20)
                </h3>
                <p className="text-xs text-[#7c869a]">
                  {pinnedHeroItems.length === 0
                    ? 'Automatic mode: Hero rotates through your catalog automatically. Pin titles below to curate the Hero.'
                    : 'Only pinned titles appear first in your Home Hero carousel in this order.'}
                </p>
              </div>
              {draft.homeSections.featuredCatalogIds.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    updateDraft((curr) => ({
                      ...curr,
                      homeSections: { ...curr.homeSections, featuredCatalogIds: [] },
                    }))
                  }
                  className="h-8 px-3 rounded-lg border border-[#2a364d] bg-[#0f1622] text-xs text-[#fca5a5] hover:text-white"
                >
                  Clear Pinned
                </button>
              )}
            </div>

            {pinnedHeroItems.length > 0 && (
              <div className="space-y-1.5">
                {pinnedHeroItems.map((item, idx) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#fb954d]/30 bg-[#0f1622] px-3 py-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-xs font-mono text-[#fb954d] w-5 shrink-0">{idx + 1}</span>
                      <span className="text-xs font-semibold text-white truncate">{item.title}</span>
                      <span className="text-[10px] text-[#7c869a] uppercase shrink-0">{item.type}</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveFeaturedItem(idx, -1)}
                        aria-label={`Move ${item.title} up`}
                        className="h-7 w-7 rounded bg-[#182131] text-[#b7c0d1] hover:text-white disabled:opacity-35 flex items-center justify-center"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === pinnedHeroItems.length - 1}
                        onClick={() => moveFeaturedItem(idx, 1)}
                        aria-label={`Move ${item.title} down`}
                        className="h-7 w-7 rounded bg-[#182131] text-[#b7c0d1] hover:text-white disabled:opacity-35 flex items-center justify-center"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleFeaturedItem(item.id)}
                        aria-label={`Unpin ${item.title}`}
                        className="h-7 w-7 rounded bg-[#25171c] text-[#fca5a5] hover:bg-[#3a1f26] flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2 pt-2 border-t border-[#1f293b]">
              <div className="relative max-w-xs">
                <Search className="w-3.5 h-3.5 text-[#6d778a] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={heroPickerSearch}
                  onChange={(e) => setHeroPickerSearch(e.target.value)}
                  placeholder="Search catalog to pin..."
                  className="w-full h-9 pl-8 pr-3 rounded-lg border border-[#2a364d] bg-[#0f1622] text-xs text-white placeholder-[#6d778a] outline-none focus:border-[#fb954d]"
                />
              </div>
              <div className="max-h-56 overflow-y-auto grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3 pr-1">
                {heroCandidateCatalog.slice(0, 60).map((item) => {
                  const pinned = draft.homeSections.featuredCatalogIds.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => toggleFeaturedItem(item.id)}
                      className={`px-3 py-2 rounded-lg border text-left text-xs flex items-center justify-between gap-2 transition-colors ${
                        pinned
                          ? 'border-[#fb954d] bg-[#2a1d14] text-white'
                          : 'border-[#243047] bg-[#0f1622] text-[#b7c0d1] hover:text-white'
                      }`}
                    >
                      <span className="truncate font-medium">{item.title}</span>
                      <Star
                        className={`w-3.5 h-3.5 shrink-0 ${
                          pinned ? 'text-[#fb954d] fill-[#fb954d]' : 'text-[#6d778a]'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        </div>
      )}

      {/* OPENING LOADING SCREEN & SOUNDTRACK TAB */}
      {activeTab === 'welcome' && (() => {
        const isSoundtrackMuted = draft.welcomeAd.audioUrl.trim() === MUTED_SOUNDTRACK_SENTINEL;
        const previewAudioUrl = isSoundtrackMuted
          ? ''
          : draft.welcomeAd.audioUrl.trim() || DEFAULT_POST_OPEN_SOUNDTRACK_URL;

        return (
          <section className="rounded-xl border border-[#1f293b] bg-[#131a26] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-white">Opening Loading Screen &amp; Soundtrack</h2>
                <p className="mt-1 text-xs text-[#8e98ad]">
                  Customize the opening loader duration, label, optional splash banner, and automatic post-open soundtrack.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 rounded-lg border border-[#243047] bg-[#0f1622] px-3 py-2 text-xs font-medium text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.welcomeAd.enabled}
                  onChange={(e) =>
                    updateDraft((curr) => ({
                      ...curr,
                      welcomeAd: { ...curr.welcomeAd, enabled: e.target.checked },
                    }))
                  }
                  className="h-4 w-4 accent-[#fb954d]"
                />
                <span>Show Custom Banner Image on Open</span>
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                <span>Loading / Header Label</span>
                <input
                  type="text"
                  maxLength={60}
                  value={draft.welcomeAd.topLabel}
                  onChange={(e) =>
                    updateDraft((curr) => ({
                      ...curr,
                      welcomeAd: { ...curr.welcomeAd, topLabel: e.target.value },
                    }))
                  }
                  placeholder="Loading"
                  className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                <span>Loading Seconds (3–60s)</span>
                <input
                  type="number"
                  min={3}
                  max={60}
                  value={draft.welcomeAd.durationSeconds}
                  onChange={(e) =>
                    updateDraft((curr) => ({
                      ...curr,
                      welcomeAd: {
                        ...curr.welcomeAd,
                        durationSeconds: Math.min(60, Math.max(3, Number(e.target.value) || 3)),
                      },
                    }))
                  }
                  className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                />
              </label>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-[#b7c0d1]">Skip Button</span>
                <div className="flex items-center gap-2">
                  <label className="h-10 px-3 rounded-lg border border-[#2a364d] bg-[#0f1622] inline-flex items-center gap-2 text-xs text-white cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={draft.welcomeAd.showSkipButton}
                      onChange={(e) =>
                        updateDraft((curr) => ({
                          ...curr,
                          welcomeAd: { ...curr.welcomeAd, showSkipButton: e.target.checked },
                        }))
                      }
                      className="h-4 w-4 accent-[#fb954d]"
                    />
                    <span>Show</span>
                  </label>
                  <input
                    type="text"
                    maxLength={24}
                    value={draft.welcomeAd.skipButtonLabel}
                    onChange={(e) =>
                      updateDraft((curr) => ({
                        ...curr,
                        welcomeAd: { ...curr.welcomeAd, skipButtonLabel: e.target.value },
                      }))
                    }
                    className="flex-1 min-w-0 h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                  />
                </div>
              </div>
            </div>

            {/* Banner Image (Optional) */}
            <div className="border-t border-[#1f293b] pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">Optional Splash Banner Image</span>
                <label className="h-9 px-3.5 rounded-lg bg-[#1a2436] hover:bg-[#233048] border border-[#2c3a54] text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#fb954d]" />
                  <span>
                    {uploadTarget?.key === 'welcome-image'
                      ? `Uploading ${uploadTarget.percent}%`
                      : 'Upload Banner Image'}
                  </span>
                  <input
                    type="file"
                    accept="image/*,.png,.jpg,.jpeg,.webp"
                    className="sr-only"
                    disabled={Boolean(uploadTarget)}
                    onChange={(e) =>
                      void handleAssetUpload(e, 'image', 'welcome-image', (url) =>
                        updateDraft((curr) => ({
                          ...curr,
                          welcomeAd: { ...curr.welcomeAd, imageUrl: url },
                        }))
                      )
                    }
                  />
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                  <span>Banner Image URL</span>
                  <input
                    type="text"
                    maxLength={500}
                    value={draft.welcomeAd.imageUrl}
                    onChange={(e) =>
                      updateDraft((curr) => ({
                        ...curr,
                        welcomeAd: { ...curr.welcomeAd, imageUrl: e.target.value },
                      }))
                    }
                    className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-xs text-white outline-none focus:border-[#fb954d]"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                  <span>Banner Alt Text</span>
                  <input
                    type="text"
                    maxLength={240}
                    value={draft.welcomeAd.imageAlt}
                    onChange={(e) =>
                      updateDraft((curr) => ({
                        ...curr,
                        welcomeAd: { ...curr.welcomeAd, imageAlt: e.target.value },
                      }))
                    }
                    className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-xs text-white outline-none focus:border-[#fb954d]"
                  />
                </label>
              </div>

              {draft.welcomeAd.imageUrl && (
                <div className="rounded-xl border border-[#243047] bg-[#09090b] p-3 flex justify-center">
                  <ResilientPosterImage
                    src={draft.welcomeAd.imageUrl}
                    alt={draft.welcomeAd.imageAlt}
                    className="max-h-48 w-full object-contain rounded-lg"
                  />
                </div>
              )}

              {imageAssets.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto py-1">
                  {imageAssets.map((asset) => (
                    <button
                      key={asset.id}
                      type="button"
                      onClick={() =>
                        updateDraft((curr) => ({
                          ...curr,
                          welcomeAd: { ...curr.welcomeAd, imageUrl: asset.url },
                        }))
                      }
                      title={asset.name}
                      className={`w-12 h-9 rounded overflow-hidden shrink-0 border-2 bg-[#0f1622] ${
                        draft.welcomeAd.imageUrl === asset.url
                          ? 'border-[#fb954d]'
                          : 'border-transparent opacity-75 hover:opacity-100'
                      }`}
                    >
                      <ResilientPosterImage
                        src={asset.url}
                        alt={asset.name}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Post-Open Soundtrack */}
            <div className="border-t border-[#1f293b] pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold text-white">Post-Open Soundtrack</span>
                  <p className="text-[11px] text-[#7c869a] mt-0.5">
                    {isSoundtrackMuted
                      ? 'Soundtrack is muted for visitors.'
                      : 'Plays automatically right after the loading screen finishes.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      updateDraft((curr) => ({
                        ...curr,
                        welcomeAd: {
                          ...curr.welcomeAd,
                          audioUrl: DEFAULT_POST_OPEN_SOUNDTRACK_URL,
                        },
                      }))
                    }
                    className="h-9 px-3 rounded-lg border border-[#2c3a54] bg-[#0f1622] hover:border-[#fb954d] text-xs font-medium text-white"
                  >
                    Use Default Track
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateDraft((curr) => ({
                        ...curr,
                        welcomeAd: {
                          ...curr.welcomeAd,
                          audioUrl: isSoundtrackMuted
                            ? DEFAULT_POST_OPEN_SOUNDTRACK_URL
                            : MUTED_SOUNDTRACK_SENTINEL,
                        },
                      }))
                    }
                    className={`h-9 px-3 rounded-lg border text-xs font-medium ${
                      isSoundtrackMuted
                        ? 'border-[#2a5440] bg-[#162721] text-[#a7f3d0]'
                        : 'border-[#59262f] bg-[#25171c] text-[#fca5a5]'
                    }`}
                  >
                    {isSoundtrackMuted ? 'Unmute Soundtrack' : 'Mute / Turn Off'}
                  </button>
                  <label className="h-9 px-3.5 rounded-lg bg-[#1a2436] hover:bg-[#233048] border border-[#2c3a54] text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer">
                    <Music className="w-3.5 h-3.5 text-[#38bdf8]" />
                    <span>
                      {uploadTarget?.key === 'welcome-audio'
                        ? `Uploading ${uploadTarget.percent}%`
                        : 'Upload Audio'}
                    </span>
                    <input
                      type="file"
                      accept=".mp3,.wav,.aac,.m4a,.ogg,.flac,audio/*"
                      className="sr-only"
                      disabled={Boolean(uploadTarget)}
                      onChange={(e) =>
                        void handleAssetUpload(e, 'audio', 'welcome-audio', (url) =>
                          updateDraft((curr) => ({
                            ...curr,
                            welcomeAd: { ...curr.welcomeAd, audioUrl: url },
                          }))
                        )
                      }
                    />
                  </label>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
                <input
                  type="text"
                  maxLength={500}
                  aria-label="Soundtrack audio URL"
                  value={isSoundtrackMuted ? '' : draft.welcomeAd.audioUrl}
                  onChange={(e) =>
                    updateDraft((curr) => ({
                      ...curr,
                      welcomeAd: { ...curr.welcomeAd, audioUrl: e.target.value },
                    }))
                  }
                  placeholder={
                    isSoundtrackMuted
                      ? 'Muted (paste URL or click Use Default Track to re-enable)'
                      : DEFAULT_POST_OPEN_SOUNDTRACK_URL
                  }
                  className="flex-1 h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-xs text-white placeholder-[#6d778a] outline-none focus:border-[#fb954d]"
                />
                {previewAudioUrl && (
                  <audio controls src={previewAudioUrl} className="h-10 max-w-full sm:w-64" />
                )}
              </div>

              {audioAssets.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {audioAssets.map((asset) => (
                    <button
                      key={asset.id}
                      type="button"
                      onClick={() =>
                        updateDraft((curr) => ({
                          ...curr,
                          welcomeAd: { ...curr.welcomeAd, audioUrl: asset.url },
                        }))
                      }
                      className={`h-8 px-2.5 rounded-lg border text-[11px] inline-flex items-center gap-1.5 ${
                        draft.welcomeAd.audioUrl === asset.url
                          ? 'border-[#fb954d] bg-[#2a1d14] text-white'
                          : 'border-[#243047] bg-[#0f1622] text-[#9aa5ba] hover:text-white'
                      }`}
                    >
                      <Music className="w-3 h-3 text-[#38bdf8]" />
                      <span className="truncate max-w-[160px]">{asset.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>
        );
      })()}

      {/* FOOTER & CONTACTS TAB */}
      {activeTab === 'footer' && (
        <div className="space-y-5">
          <section className="rounded-xl border border-[#1f293b] bg-[#131a26] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-white">Footer Content & Copyright</h2>
                <p className="mt-1 text-xs text-[#8e98ad]">
                  Edit footer headings, support email, copyright text, producer contacts, and browse links.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 rounded-lg border border-[#243047] bg-[#0f1622] px-3 py-2 text-xs font-medium text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.footer.enabled}
                  onChange={(e) =>
                    updateDraft((curr) => ({
                      ...curr,
                      footer: { ...curr.footer, enabled: e.target.checked },
                    }))
                  }
                  className="h-4 w-4 accent-[#fb954d]"
                />
                <span>Show Home Footer</span>
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                <span>Left Column Heading</span>
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={draft.footer.browseHeading}
                  onChange={(e) =>
                    updateDraft((curr) => ({
                      ...curr,
                      footer: { ...curr.footer, browseHeading: e.target.value },
                    }))
                  }
                  className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                <span>Right Column Heading</span>
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={draft.footer.supportHeading}
                  onChange={(e) =>
                    updateDraft((curr) => ({
                      ...curr,
                      footer: { ...curr.footer, supportHeading: e.target.value },
                    }))
                  }
                  className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                <span>Support Email</span>
                <input
                  type="email"
                  maxLength={200}
                  value={draft.footer.supportEmail}
                  onChange={(e) =>
                    updateDraft((curr) => ({
                      ...curr,
                      footer: { ...curr.footer, supportEmail: e.target.value },
                    }))
                  }
                  className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                <span>Copyright Text</span>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={draft.footer.copyrightText}
                  onChange={(e) =>
                    updateDraft((curr) => ({
                      ...curr,
                      footer: { ...curr.footer, copyrightText: e.target.value },
                    }))
                  }
                  className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                />
              </label>
            </div>
          </section>

          <section className="rounded-xl border border-[#1f293b] bg-[#131a26] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Producer & Support Contacts ({draft.footer.contacts.length}/10)
                </h3>
                <p className="text-xs text-[#7c869a]">
                  Displayed in both the Home Footer and the scrolling Producer Credit Strip.
                </p>
              </div>
              {draft.footer.contacts.length < 10 && (
                <button
                  type="button"
                  onClick={() =>
                    updateDraft((curr) => ({
                      ...curr,
                      footer: {
                        ...curr.footer,
                        contacts: [...curr.footer.contacts, { name: '', phone: '' }],
                      },
                    }))
                  }
                  className="h-9 px-3 rounded-lg bg-[#1a2436] hover:bg-[#233048] border border-[#2c3a54] text-xs font-medium text-white inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5 text-[#fb954d]" />
                  <span>Add Contact</span>
                </button>
              )}
            </div>

            <div className="space-y-2">
              {draft.footer.contacts.map((contact, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    type="text"
                    maxLength={60}
                    placeholder="Contact name (e.g. Producer Robinson)"
                    value={contact.name}
                    onChange={(e) =>
                      updateDraft((curr) => ({
                        ...curr,
                        footer: {
                          ...curr.footer,
                          contacts: curr.footer.contacts.map((c, i) =>
                            i === idx ? { ...c, name: e.target.value } : c
                          ),
                        },
                      }))
                    }
                    className="col-span-6 h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-xs text-white outline-none focus:border-[#fb954d]"
                  />
                  <input
                    type="text"
                    maxLength={32}
                    placeholder="Phone (e.g. 0783018655)"
                    value={contact.phone}
                    onChange={(e) =>
                      updateDraft((curr) => ({
                        ...curr,
                        footer: {
                          ...curr.footer,
                          contacts: curr.footer.contacts.map((c, i) =>
                            i === idx ? { ...c, phone: e.target.value } : c
                          ),
                        },
                      }))
                    }
                    className="col-span-5 h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-xs text-white tabular-nums outline-none focus:border-[#fb954d]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateDraft((curr) => ({
                        ...curr,
                        footer: {
                          ...curr.footer,
                          contacts: curr.footer.contacts.filter((_, i) => i !== idx),
                        },
                      }))
                    }
                    aria-label="Remove contact"
                    className="col-span-1 h-10 rounded-lg border border-[#4a232b] bg-[#25171c] text-[#fca5a5] hover:bg-[#3a1f26] flex items-center justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-[#1f293b] bg-[#131a26] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Footer Browse Links ({draft.footer.links.length}/10)
                </h3>
                <p className="text-xs text-[#7c869a]">
                  Customize shortcut links displayed in the footer left column.
                </p>
              </div>
              {draft.footer.links.length < 10 && (
                <button
                  type="button"
                  onClick={() =>
                    updateDraft((curr) => ({
                      ...curr,
                      footer: {
                        ...curr.footer,
                        links: [...curr.footer.links, { target: 'home', label: 'Home' }],
                      },
                    }))
                  }
                  className="h-9 px-3 rounded-lg bg-[#1a2436] hover:bg-[#233048] border border-[#2c3a54] text-xs font-medium text-white inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5 text-[#fb954d]" />
                  <span>Add Link</span>
                </button>
              )}
            </div>

            <div className="space-y-2">
              {draft.footer.links.map((link, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <select
                    value={link.target}
                    aria-label={`Footer link target ${idx + 1}`}
                    onChange={(e) =>
                      updateDraft((curr) => ({
                        ...curr,
                        footer: {
                          ...curr.footer,
                          links: curr.footer.links.map((l, i) =>
                            i === idx
                              ? { ...l, target: e.target.value as FooterLinkTarget }
                              : l
                          ),
                        },
                      }))
                    }
                    className="col-span-5 h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-2.5 text-xs text-white outline-none focus:border-[#fb954d]"
                  >
                    {FOOTER_LINK_TARGETS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    maxLength={32}
                    placeholder="Link label"
                    value={link.label}
                    onChange={(e) =>
                      updateDraft((curr) => ({
                        ...curr,
                        footer: {
                          ...curr.footer,
                          links: curr.footer.links.map((l, i) =>
                            i === idx ? { ...l, label: e.target.value } : l
                          ),
                        },
                      }))
                    }
                    className="col-span-6 h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-xs text-white outline-none focus:border-[#fb954d]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateDraft((curr) => ({
                        ...curr,
                        footer: {
                          ...curr.footer,
                          links: curr.footer.links.filter((_, i) => i !== idx),
                        },
                      }))
                    }
                    aria-label="Remove footer link"
                    className="col-span-1 h-10 rounded-lg border border-[#4a232b] bg-[#25171c] text-[#fca5a5] hover:bg-[#3a1f26] flex items-center justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* AGENT PAGE TAB */}
      {activeTab === 'agent' && (
        <section className="rounded-xl border border-[#1f293b] bg-[#131a26] p-4 sm:p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-white">Agent Portal Copy & Form Labels</h2>
            <p className="mt-1 text-xs text-[#8e98ad]">
              Customize every heading, subtitle, form field label, and button text on the Agent page.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                { key: 'eyebrow', label: 'Page Eyebrow', max: 60, required: false },
                { key: 'title', label: 'Page Title', max: 80, required: true },
                { key: 'subtitle', label: 'Page Subtitle (optional)', max: 240, required: false },
                { key: 'formHeading', label: 'Registration Form Heading', max: 80, required: true },
                { key: 'submitButtonLabel', label: 'Submit Button Label', max: 40, required: true },
                { key: 'fullNameLabel', label: 'Full Name Field Label', max: 40, required: true },
                { key: 'phoneLabel', label: 'Mobile Number Field Label', max: 40, required: true },
                { key: 'locationLabel', label: 'Town / District Field Label', max: 40, required: true },
                { key: 'businessNameLabel', label: 'Bibanda / Shop Field Label', max: 40, required: true },
                { key: 'catalogEyebrow', label: 'Catalog Section Eyebrow', max: 60, required: false },
                { key: 'catalogHeading', label: 'Catalog Section Heading', max: 80, required: true },
                { key: 'browseButtonLabel', label: 'Browse Button Label', max: 40, required: true },
              ] as const
            ).map(({ key, label, max, required }) => (
              <label key={key} className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                <span>{label}</span>
                <input
                  type="text"
                  required={required}
                  maxLength={max}
                  value={draft.agentPage[key]}
                  onChange={(e) =>
                    updateDraft((curr) => ({
                      ...curr,
                      agentPage: { ...curr.agentPage, [key]: e.target.value },
                    }))
                  }
                  className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                />
              </label>
            ))}
          </div>
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <button
          type="button"
          disabled={isSaving || Boolean(uploadTarget)}
          onClick={() => void handleResetActiveTab()}
          className="inline-flex h-10 items-center gap-2 rounded-full border border-[#2a364d] bg-[#182131] px-4 text-sm font-medium text-[#b7c0d1] transition-colors hover:bg-[#212c40] hover:text-white disabled:opacity-60"
        >
          <RotateCcw className="size-4" aria-hidden="true" />
          <span>Reset Section Defaults</span>
        </button>

        <button
          type="submit"
          disabled={isSaving || Boolean(uploadTarget)}
          className="inline-flex h-10 items-center gap-2 rounded-full bg-gradient-to-b from-[#fb954d] to-[#fa8a40] px-5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-60"
        >
          <Check className="size-4" aria-hidden="true" />
          <span>{isSaving ? 'Saving…' : 'Save Site Changes'}</span>
        </button>
      </div>
    </form>
  );
}
