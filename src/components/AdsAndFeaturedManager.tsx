import { ChangeEvent, FormEvent, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  Image as ImageIcon,
  Link2,
  Megaphone,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { CatalogItem } from '../data/catalog';
import {
  DEFAULT_POST_OPEN_SOUNDTRACK_URL,
  type FeaturedSlideItem,
  MUTED_SOUNDTRACK_SENTINEL,
  type PromoAdItem,
  type PromoAdPlacement,
  type SiteAppearanceSettings,
  sanitizeNavigationHttpsUrl,
  sanitizeNavigationId,
  sanitizeSiteAssetUrl,
} from '../data/siteAppearance';
import {
  type StorageAssetRecord,
  uploadAdminMediaFile,
} from '../services/firestoreService';
import { ResilientPosterImage } from './ResilientPosterImage';

interface AdsAndFeaturedManagerProps {
  settings: SiteAppearanceSettings;
  catalog: CatalogItem[];
  storageAssets: StorageAssetRecord[];
  uploadProviderChoice?: 'r2' | 'auto' | 'firebase';
  onSave: (settings: SiteAppearanceSettings) => Promise<void>;
  onOpenWelcomeEditor: () => void;
}

type ManagerSubTab = 'ads' | 'featured';
type LinkMode = 'none' | 'catalog' | 'external';

const PLACEMENT_LABELS: Record<PromoAdPlacement, string> = {
  'home-banner': 'Home Top Banner',
  'between-sections': 'Between Sections',
  welcome: 'Welcome Splash',
};

export function AdsAndFeaturedManager({
  settings,
  catalog,
  storageAssets,
  uploadProviderChoice = 'auto',
  onSave,
  onOpenWelcomeEditor,
}: AdsAndFeaturedManagerProps) {
  const [subTab, setSubTab] = useState<ManagerSubTab>('ads');
  const [isSaving, setIsSaving] = useState(false);
  const [uploadTarget, setUploadTarget] = useState<{ key: string; percent: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Promo Ad form state
  const [isAdFormOpen, setIsAdFormOpen] = useState(false);
  const [editingAdId, setEditingAdId] = useState<string | null>(null);
  const [adTitle, setAdTitle] = useState('');
  const [adSubtitle, setAdSubtitle] = useState('');
  const [adImageUrl, setAdImageUrl] = useState('');
  const [adCtaLabel, setAdCtaLabel] = useState('');
  const [adPlacement, setAdPlacement] = useState<PromoAdPlacement>('home-banner');
  const [adLinkMode, setAdLinkMode] = useState<LinkMode>('none');
  const [adCatalogItemId, setAdCatalogItemId] = useState('');
  const [adLinkUrl, setAdLinkUrl] = useState('');
  const [adActive, setAdActive] = useState(true);

  // Custom Featured Slide form state
  const [isFeaturedFormOpen, setIsFeaturedFormOpen] = useState(false);
  const [editingFeaturedId, setEditingFeaturedId] = useState<string | null>(null);
  const [featTitle, setFeatTitle] = useState('');
  const [featSubtitle, setFeatSubtitle] = useState('');
  const [featPosterUrl, setFeatPosterUrl] = useState('');
  const [featLinkMode, setFeatLinkMode] = useState<LinkMode>('none');
  const [featCatalogItemId, setFeatCatalogItemId] = useState('');
  const [featLinkUrl, setFeatLinkUrl] = useState('');
  const [featActive, setFeatActive] = useState(true);

  // Catalog picker filter for Featured Hero
  const [heroCatalogSearch, setHeroCatalogSearch] = useState('');

  const promoAds = settings.promoAds ?? [];
  const featuredSlides = settings.featuredSlides ?? [];
  const featuredCatalogIds = settings.homeSections?.featuredCatalogIds ?? [];

  const imageAssets = useMemo(
    () => storageAssets.filter((a) => a.kind === 'image').slice(0, 20),
    [storageAssets]
  );

  const catalogById = useMemo(
    () => new Map(catalog.map((item) => [item.id, item])),
    [catalog]
  );

  const linkableCatalog = useMemo(
    () => catalog.filter((item) => item.type !== 'music'),
    [catalog]
  );

  const pinnedCatalogItems = useMemo(
    () =>
      featuredCatalogIds
        .map((id) => catalogById.get(id))
        .filter((item): item is CatalogItem => Boolean(item)),
    [featuredCatalogIds, catalogById]
  );

  const heroCandidateCatalog = useMemo(() => {
    const q = heroCatalogSearch.trim().toLowerCase();
    return linkableCatalog.filter(
      (item) =>
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.genre.toLowerCase().includes(q)
    );
  }, [linkableCatalog, heroCatalogSearch]);

  const persistAppearance = async (
    nextSettings: SiteAppearanceSettings,
    successMessage: string
  ) => {
    setError(null);
    setNotice(null);
    setIsSaving(true);
    try {
      await onSave(nextSettings);
      setNotice(successMessage);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save changes.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleImageUpload = async (
    event: ChangeEvent<HTMLInputElement>,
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
        'image',
        (percent) => setUploadTarget({ key: targetKey, percent }),
        { preferredProvider: uploadProviderChoice }
      );
      onSuccess(url);
      setNotice('Image uploaded and ready to save.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploadTarget(null);
    }
  };

  // --- Promo Ads Actions ---
  const openCreateAdForm = () => {
    setError(null);
    setEditingAdId(null);
    setAdTitle('');
    setAdSubtitle('');
    setAdImageUrl('');
    setAdCtaLabel('');
    setAdPlacement('home-banner');
    setAdLinkMode('none');
    setAdCatalogItemId(linkableCatalog[0]?.id ?? '');
    setAdLinkUrl('');
    setAdActive(true);
    setIsAdFormOpen(true);
  };

  const openEditAdForm = (ad: PromoAdItem) => {
    setError(null);
    setEditingAdId(ad.id);
    setAdTitle(ad.title);
    setAdSubtitle(ad.subtitle);
    setAdImageUrl(ad.imageUrl);
    setAdCtaLabel(ad.ctaLabel);
    setAdPlacement(ad.placement);
    if (ad.catalogItemId) {
      setAdLinkMode('catalog');
      setAdCatalogItemId(ad.catalogItemId);
      setAdLinkUrl('');
    } else if (ad.linkUrl) {
      setAdLinkMode('external');
      setAdLinkUrl(ad.linkUrl);
      setAdCatalogItemId(linkableCatalog[0]?.id ?? '');
    } else {
      setAdLinkMode('none');
      setAdCatalogItemId(linkableCatalog[0]?.id ?? '');
      setAdLinkUrl('');
    }
    setAdActive(ad.active);
    setIsAdFormOpen(true);
  };

  const handleSaveAdForm = async (e: FormEvent) => {
    e.preventDefault();
    if (uploadTarget) {
      setError('Wait for the image upload to finish before saving.');
      return;
    }
    const cleanTitle = adTitle.trim().slice(0, 80);
    if (!cleanTitle) {
      setError('Enter an ad title.');
      return;
    }
    const cleanImageUrl = sanitizeSiteAssetUrl(adImageUrl, '');
    if (!cleanImageUrl) {
      setError('Upload an ad banner image or enter a valid image URL.');
      return;
    }
    let cleanCatalogId = '';
    let cleanLinkUrl = '';
    if (adLinkMode === 'catalog') {
      cleanCatalogId = adCatalogItemId.trim();
      if (!cleanCatalogId) {
        setError('Select a catalog title or switch link action.');
        return;
      }
    } else if (adLinkMode === 'external') {
      cleanLinkUrl = sanitizeNavigationHttpsUrl(adLinkUrl);
      if (!cleanLinkUrl) {
        setError('External ad link must start with https://');
        return;
      }
    }

    const usedIds = new Set(promoAds.filter((a) => a.id !== editingAdId).map((a) => a.id));
    let id = editingAdId || sanitizeNavigationId(`ad-${Date.now().toString(36)}-${cleanTitle}`, promoAds.length);
    if (!editingAdId && usedIds.has(id)) {
      let suffix = 2;
      while (usedIds.has(`${id.slice(0, 56)}-${suffix}`)) suffix += 1;
      id = `${id.slice(0, 56)}-${suffix}`;
    }

    const nextAd: PromoAdItem = {
      id,
      title: cleanTitle,
      subtitle: adSubtitle.trim().slice(0, 160),
      imageUrl: cleanImageUrl,
      ctaLabel: adCtaLabel.trim().slice(0, 24),
      linkUrl: cleanLinkUrl,
      catalogItemId: cleanCatalogId,
      placement: adPlacement,
      active: adActive,
    };

    const nextAds = editingAdId
      ? promoAds.map((a) => (a.id === editingAdId ? nextAd : a))
      : [nextAd, ...promoAds].slice(0, 20);

    await persistAppearance(
      { ...settings, promoAds: nextAds },
      editingAdId ? `Updated "${cleanTitle}".` : `Added ad "${cleanTitle}".`
    );
    setIsAdFormOpen(false);
    setEditingAdId(null);
  };

  const handleToggleAdActive = async (ad: PromoAdItem) => {
    const nextAds = promoAds.map((item) =>
      item.id === ad.id ? { ...item, active: !item.active } : item
    );
    await persistAppearance(
      { ...settings, promoAds: nextAds },
      ad.active ? `Paused "${ad.title}".` : `Activated "${ad.title}".`
    );
  };

  const handleMoveAd = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= promoAds.length) return;
    const nextAds = [...promoAds];
    const [moved] = nextAds.splice(index, 1);
    nextAds.splice(target, 0, moved);
    await persistAppearance({ ...settings, promoAds: nextAds }, 'Updated ad order.');
  };

  const handleDeleteAd = async (ad: PromoAdItem) => {
    const nextAds = promoAds.filter((item) => item.id !== ad.id);
    await persistAppearance({ ...settings, promoAds: nextAds }, `Deleted ad "${ad.title}".`);
  };

  // --- Custom Featured Slides Actions ---
  const openCreateFeaturedForm = () => {
    setError(null);
    setEditingFeaturedId(null);
    setFeatTitle('');
    setFeatSubtitle('');
    setFeatPosterUrl('');
    setFeatLinkMode('none');
    setFeatCatalogItemId(linkableCatalog[0]?.id ?? '');
    setFeatLinkUrl('');
    setFeatActive(true);
    setIsFeaturedFormOpen(true);
  };

  const openEditFeaturedForm = (slide: FeaturedSlideItem) => {
    setError(null);
    setEditingFeaturedId(slide.id);
    setFeatTitle(slide.title);
    setFeatSubtitle(slide.subtitle);
    setFeatPosterUrl(slide.posterUrl);
    if (slide.catalogItemId) {
      setFeatLinkMode('catalog');
      setFeatCatalogItemId(slide.catalogItemId);
      setFeatLinkUrl('');
    } else if (slide.linkUrl) {
      setFeatLinkMode('external');
      setFeatLinkUrl(slide.linkUrl);
      setFeatCatalogItemId(linkableCatalog[0]?.id ?? '');
    } else {
      setFeatLinkMode('none');
      setFeatCatalogItemId(linkableCatalog[0]?.id ?? '');
      setFeatLinkUrl('');
    }
    setFeatActive(slide.active);
    setIsFeaturedFormOpen(true);
  };

  const handleSaveFeaturedForm = async (e: FormEvent) => {
    e.preventDefault();
    if (uploadTarget) {
      setError('Wait for the image upload to finish before saving.');
      return;
    }
    const cleanTitle = featTitle.trim().slice(0, 80);
    if (!cleanTitle) {
      setError('Enter a featured slide title.');
      return;
    }
    const cleanPosterUrl = sanitizeSiteAssetUrl(featPosterUrl, '');
    if (!cleanPosterUrl) {
      setError('Upload a featured poster/banner or enter a valid image URL.');
      return;
    }
    let cleanCatalogId = '';
    let cleanLinkUrl = '';
    if (featLinkMode === 'catalog') {
      cleanCatalogId = featCatalogItemId.trim();
      if (!cleanCatalogId) {
        setError('Select a catalog title or switch link action.');
        return;
      }
    } else if (featLinkMode === 'external') {
      cleanLinkUrl = sanitizeNavigationHttpsUrl(featLinkUrl);
      if (!cleanLinkUrl) {
        setError('External featured link must start with https://');
        return;
      }
    }

    const usedIds = new Set(
      featuredSlides.filter((s) => s.id !== editingFeaturedId).map((s) => s.id)
    );
    let id =
      editingFeaturedId ||
      sanitizeNavigationId(`feat-${Date.now().toString(36)}-${cleanTitle}`, featuredSlides.length);
    if (!editingFeaturedId && usedIds.has(id)) {
      let suffix = 2;
      while (usedIds.has(`${id.slice(0, 56)}-${suffix}`)) suffix += 1;
      id = `${id.slice(0, 56)}-${suffix}`;
    }

    const nextSlide: FeaturedSlideItem = {
      id,
      title: cleanTitle,
      subtitle: featSubtitle.trim().slice(0, 120),
      posterUrl: cleanPosterUrl,
      catalogItemId: cleanCatalogId,
      linkUrl: cleanLinkUrl,
      active: featActive,
    };

    const nextSlides = editingFeaturedId
      ? featuredSlides.map((s) => (s.id === editingFeaturedId ? nextSlide : s))
      : [nextSlide, ...featuredSlides].slice(0, 20);

    await persistAppearance(
      { ...settings, featuredSlides: nextSlides },
      editingFeaturedId
        ? `Updated featured slide "${cleanTitle}".`
        : `Added featured slide "${cleanTitle}".`
    );
    setIsFeaturedFormOpen(false);
    setEditingFeaturedId(null);
  };

  const handleToggleFeaturedActive = async (slide: FeaturedSlideItem) => {
    const nextSlides = featuredSlides.map((s) =>
      s.id === slide.id ? { ...s, active: !s.active } : s
    );
    await persistAppearance(
      { ...settings, featuredSlides: nextSlides },
      slide.active ? `Paused "${slide.title}".` : `Activated "${slide.title}".`
    );
  };

  const handleMoveFeaturedSlide = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= featuredSlides.length) return;
    const nextSlides = [...featuredSlides];
    const [moved] = nextSlides.splice(index, 1);
    nextSlides.splice(target, 0, moved);
    await persistAppearance({ ...settings, featuredSlides: nextSlides }, 'Updated featured slide order.');
  };

  const handleDeleteFeaturedSlide = async (slide: FeaturedSlideItem) => {
    const nextSlides = featuredSlides.filter((s) => s.id !== slide.id);
    await persistAppearance(
      { ...settings, featuredSlides: nextSlides },
      `Deleted featured slide "${slide.title}".`
    );
  };

  const handleTogglePinnedCatalogId = async (item: CatalogItem) => {
    const isPinned = featuredCatalogIds.includes(item.id);
    const nextIds = isPinned
      ? featuredCatalogIds.filter((id) => id !== item.id)
      : featuredCatalogIds.length < 20
      ? [...featuredCatalogIds, item.id]
      : featuredCatalogIds;
    if (!isPinned && featuredCatalogIds.length >= 20) {
      setError('Maximum 20 pinned catalog titles in Featured Hero.');
      return;
    }
    await persistAppearance(
      {
        ...settings,
        homeSections: {
          ...settings.homeSections,
          featuredCatalogIds: nextIds,
        },
      },
      isPinned ? `Removed "${item.title}" from Featured.` : `Added "${item.title}" to Featured.`
    );
  };

  const handleMovePinnedCatalogId = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= featuredCatalogIds.length) return;
    const nextIds = [...featuredCatalogIds];
    const [moved] = nextIds.splice(index, 1);
    nextIds.splice(target, 0, moved);
    await persistAppearance(
      {
        ...settings,
        homeSections: {
          ...settings.homeSections,
          featuredCatalogIds: nextIds,
        },
      },
      'Updated Featured order.'
    );
  };

  return (
    <div className="max-w-5xl space-y-5">
      {/* Sub-navigation & quick add bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex rounded-xl border border-[#1f293b] bg-[#131a26] p-1 gap-1"
          role="tablist"
          aria-label="Ads and Featured sections"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'ads'}
            onClick={() => setSubTab('ads')}
            className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap ${
              subTab === 'ads'
                ? 'bg-[#1f2a3f] text-white border border-[#314160]'
                : 'text-[#8e98ad] hover:text-white'
            }`}
          >
            <Megaphone className={`w-3.5 h-3.5 ${subTab === 'ads' ? 'text-[#fb954d]' : ''}`} />
            <span>Promo Ads ({promoAds.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'featured'}
            onClick={() => setSubTab('featured')}
            className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap ${
              subTab === 'featured'
                ? 'bg-[#1f2a3f] text-white border border-[#314160]'
                : 'text-[#8e98ad] hover:text-white'
            }`}
          >
            <Sparkles className={`w-3.5 h-3.5 ${subTab === 'featured' ? 'text-[#fb954d]' : ''}`} />
            <span>Featured Hero ({featuredSlides.length + pinnedCatalogItems.length})</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {subTab === 'ads' ? (
            <button
              type="button"
              disabled={promoAds.length >= 20 || isSaving}
              onClick={openCreateAdForm}
              className="h-10 px-4 rounded-full bg-gradient-to-b from-[#fb954d] to-[#fa8a40] hover:from-[#fca364] hover:to-[#fb954d] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Ad</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={featuredSlides.length >= 20 || isSaving}
              onClick={openCreateFeaturedForm}
              className="h-10 px-4 rounded-full bg-gradient-to-b from-[#fb954d] to-[#fa8a40] hover:from-[#fca364] hover:to-[#fb954d] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Featured Slide</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#ef4444]/40 bg-[#2a151b] p-3.5 text-xs text-[#fca5a5] flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="text-white/70 hover:text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-[#2a5440] bg-[#162721] p-3.5 text-xs text-[#a7f3d0] flex items-center justify-between gap-3"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notice"
            className="text-white/70 hover:text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* PROMO ADS TAB */}
      {subTab === 'ads' && (
        <div className="space-y-5">
          {/* Opening Loading Screen & Soundtrack Quick Card */}
          {(() => {
            const isSoundtrackMuted = settings.welcomeAd.audioUrl.trim() === MUTED_SOUNDTRACK_SENTINEL;
            return (
              <section className="rounded-xl border border-[#1f293b] bg-[#131a26] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-20 h-12 rounded-lg overflow-hidden border border-[#2a364d] bg-[#0e151f] shrink-0 flex items-center justify-center">
                    {settings.welcomeAd.imageUrl ? (
                      <ResilientPosterImage
                        src={settings.welcomeAd.imageUrl}
                        alt={settings.welcomeAd.topLabel || 'Loading Screen'}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Sparkles className="w-5 h-5 text-[#fb954d]" aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-semibold text-white truncate">
                        Opening Loading &amp; Soundtrack
                      </h2>
                      <span
                        className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded ${
                          settings.welcomeAd.enabled
                            ? 'bg-[#162721] text-[#34d399]'
                            : 'bg-[#1a2232] text-[#8e98ad]'
                        }`}
                      >
                        {settings.welcomeAd.enabled ? 'Banner On' : 'Circular Loader'}
                      </span>
                      <span
                        className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded ${
                          isSoundtrackMuted
                            ? 'bg-[#25171c] text-[#fca5a5]'
                            : 'bg-[#162721] text-[#34d399]'
                        }`}
                      >
                        {isSoundtrackMuted ? 'Soundtrack Muted' : 'Soundtrack On'}
                      </span>
                    </div>
                    <p className="text-xs text-[#8e98ad] mt-0.5 truncate">
                      Shows for {settings.welcomeAd.durationSeconds}s when visitors open the app.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() =>
                      void persistAppearance(
                        {
                          ...settings,
                          welcomeAd: {
                            ...settings.welcomeAd,
                            audioUrl: isSoundtrackMuted
                              ? DEFAULT_POST_OPEN_SOUNDTRACK_URL
                              : MUTED_SOUNDTRACK_SENTINEL,
                          },
                        },
                        isSoundtrackMuted
                          ? 'Post-open soundtrack enabled.'
                          : 'Post-open soundtrack muted.'
                      )
                    }
                    className="h-9 px-3 rounded-lg border border-[#2a364d] bg-[#0f1622] hover:border-[#fb954d] text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    {isSoundtrackMuted ? (
                      <>
                        <Volume2 className="w-3.5 h-3.5 text-[#34d399]" />
                        <span>Enable Audio</span>
                      </>
                    ) : (
                      <>
                        <VolumeX className="w-3.5 h-3.5 text-[#fca5a5]" />
                        <span>Mute Audio</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() =>
                      void persistAppearance(
                        {
                          ...settings,
                          welcomeAd: {
                            ...settings.welcomeAd,
                            enabled: !settings.welcomeAd.enabled,
                          },
                        },
                        settings.welcomeAd.enabled
                          ? 'Switched back to circular loading overlay.'
                          : 'Custom opening banner enabled.'
                      )
                    }
                    className="h-9 px-3 rounded-lg border border-[#2a364d] bg-[#0f1622] hover:border-[#fb954d] text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    {settings.welcomeAd.enabled ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5 text-[#8e98ad]" />
                        <span>Hide Banner</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5 text-[#34d399]" />
                        <span>Show Banner</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={onOpenWelcomeEditor}
                    className="h-9 px-3 rounded-lg bg-[#1a2436] hover:bg-[#233048] text-xs font-medium text-[#fb954d] inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Audio &amp; Timing</span>
                  </button>
                </div>
              </section>
            );
          })()}

          {/* Add / Edit Promo Ad Form */}
          {isAdFormOpen && (
            <form
              onSubmit={handleSaveAdForm}
              className="rounded-xl border border-[#fb954d]/40 bg-[#131a26] p-4 sm:p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-white">
                  {editingAdId ? 'Edit Promotional Ad' : 'Create Promotional Ad'}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setIsAdFormOpen(false);
                    setEditingAdId(null);
                  }}
                  aria-label="Close ad form"
                  className="h-8 w-8 rounded-full bg-[#1a2436] text-[#8e98ad] hover:text-white flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                  <span>Ad Title *</span>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={adTitle}
                    onChange={(e) => setAdTitle(e.target.value)}
                    placeholder="e.g. Weekend Unlimited Movie Pass"
                    className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                  <span>Placement</span>
                  <select
                    value={adPlacement}
                    onChange={(e) => setAdPlacement(e.target.value as PromoAdPlacement)}
                    className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                  >
                    <option value="home-banner">Home Top Banner (Below Hero &amp; Call Strip)</option>
                    <option value="between-sections">Between Latest &amp; All Catalog</option>
                    <option value="welcome">Welcome Splash Overlay</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1] sm:col-span-2">
                  <span>Caption / Offer Subtitle (optional)</span>
                  <input
                    type="text"
                    maxLength={160}
                    value={adSubtitle}
                    onChange={(e) => setAdSubtitle(e.target.value)}
                    placeholder="e.g. Stream & download new releases all weekend on MTN or Airtel."
                    className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                  />
                </label>

                <div className="sm:col-span-2 space-y-2 pt-1 border-t border-[#1f293b]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#b7c0d1] inline-flex items-center gap-1.5">
                      <ImageIcon className="w-3.5 h-3.5 text-[#fb954d]" />
                      <span>Ad Banner Image *</span>
                    </span>
                    <label className="h-9 px-3 rounded-lg bg-[#1a2436] hover:bg-[#233048] border border-[#2c3a54] text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                      <Upload className="w-3.5 h-3.5 text-[#fb954d]" />
                      <span>
                        {uploadTarget?.key === 'promo-ad-img'
                          ? `Uploading ${uploadTarget.percent}%`
                          : 'Upload Image'}
                      </span>
                      <input
                        type="file"
                        accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.avif"
                        className="sr-only"
                        disabled={Boolean(uploadTarget)}
                        onChange={(e) =>
                          void handleImageUpload(e, 'promo-ad-img', (url) => setAdImageUrl(url))
                        }
                      />
                    </label>
                  </div>
                  <div className="flex items-center gap-3">
                    {adImageUrl.trim() && (
                      <div className="w-20 h-12 rounded-lg overflow-hidden border border-[#2a364d] bg-[#0f1622] shrink-0">
                        <ResilientPosterImage
                          src={adImageUrl.trim()}
                          alt={adTitle || 'Ad preview'}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}
                    <input
                      type="text"
                      required
                      maxLength={500}
                      value={adImageUrl}
                      onChange={(e) => setAdImageUrl(e.target.value)}
                      placeholder="https://.../banner.jpg or upload image above"
                      className="flex-1 h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-xs text-white outline-none focus:border-[#fb954d]"
                    />
                  </div>
                  {imageAssets.length > 0 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto py-1">
                      {imageAssets.map((asset) => (
                        <button
                          key={asset.id}
                          type="button"
                          onClick={() => setAdImageUrl(asset.url)}
                          title={asset.name}
                          className={`w-12 h-8 rounded overflow-hidden shrink-0 border-2 bg-[#0e151f] ${
                            adImageUrl.trim() === asset.url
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

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#b7c0d1]">
                    Click Action (optional)
                  </label>
                  <select
                    value={adLinkMode}
                    onChange={(e) => setAdLinkMode(e.target.value as LinkMode)}
                    className="w-full h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-xs text-white outline-none focus:border-[#fb954d]"
                  >
                    <option value="none">Banner Display Only</option>
                    <option value="catalog">Open a Catalog Movie / Series</option>
                    <option value="external">Open External Link (https://)</option>
                  </select>
                </div>

                <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                  <span>Action Button Text (optional)</span>
                  <input
                    type="text"
                    maxLength={24}
                    value={adCtaLabel}
                    onChange={(e) => setAdCtaLabel(e.target.value)}
                    placeholder="e.g. Watch Now"
                    className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-xs text-white outline-none focus:border-[#fb954d]"
                  />
                </label>

                {adLinkMode === 'catalog' && (
                  <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1] sm:col-span-2">
                    <span>Target Movie / Series</span>
                    <select
                      value={adCatalogItemId}
                      onChange={(e) => setAdCatalogItemId(e.target.value)}
                      className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-xs text-white outline-none focus:border-[#fb954d]"
                    >
                      {linkableCatalog.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.title} ({item.type} · {item.genre})
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {adLinkMode === 'external' && (
                  <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1] sm:col-span-2">
                    <span>Destination HTTPS Link</span>
                    <input
                      type="url"
                      maxLength={500}
                      value={adLinkUrl}
                      onChange={(e) => setAdLinkUrl(e.target.value)}
                      placeholder="https://..."
                      className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-xs text-white outline-none focus:border-[#fb954d]"
                    />
                  </label>
                )}

                <label className="inline-flex items-center gap-2 text-xs font-medium text-white cursor-pointer sm:col-span-2 pt-1">
                  <input
                    type="checkbox"
                    checked={adActive}
                    onChange={(e) => setAdActive(e.target.checked)}
                    className="h-4 w-4 accent-[#fb954d]"
                  />
                  <span>Active (show immediately to site visitors)</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#1f293b]">
                <button
                  type="button"
                  onClick={() => {
                    setIsAdFormOpen(false);
                    setEditingAdId(null);
                  }}
                  className="h-10 px-4 rounded-full bg-[#1a2436] hover:bg-[#233048] text-xs font-medium text-[#b7c0d1]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving || Boolean(uploadTarget)}
                  className="h-10 px-5 rounded-full bg-gradient-to-b from-[#fb954d] to-[#fa8a40] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  <Check className="w-4 h-4" />
                  <span>{editingAdId ? 'Save Ad Changes' : 'Publish Ad'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Promo Ads List */}
          <section className="rounded-xl border border-[#1f293b] bg-[#131a26] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Promotional Banner Ads ({promoAds.length}/20)
                </h3>
                <p className="text-xs text-[#7c869a] mt-0.5">
                  Ads appear in the selected homepage banner slot or Welcome overlay.
                </p>
              </div>
            </div>

            {promoAds.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#2a364d] bg-[#0e151f] p-8 text-center space-y-3">
                <Megaphone className="w-7 h-7 text-[#fb954d] mx-auto" />
                <div>
                  <p className="text-sm font-semibold text-white">No promotional ads added yet</p>
                  <p className="text-xs text-[#7c869a] mt-1">
                    Add a banner ad to promote special passes, new movies, or partner sponsors.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openCreateAdForm}
                  className="h-10 px-4 rounded-full bg-[#fb954d] hover:bg-[#fca364] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create First Ad</span>
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {promoAds.map((ad, idx) => {
                  const linkedItem = ad.catalogItemId ? catalogById.get(ad.catalogItemId) : undefined;
                  return (
                    <div
                      key={ad.id}
                      className="rounded-xl border border-[#243047] bg-[#0f1622] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-20 h-12 rounded-lg overflow-hidden border border-[#2a364d] bg-[#131a26] shrink-0">
                          <ResilientPosterImage
                            src={ad.imageUrl}
                            alt={ad.title}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-semibold text-white truncate">{ad.title}</p>
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#fb954d]">
                              {PLACEMENT_LABELS[ad.placement]}
                            </span>
                            <span
                              className={`text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                                ad.active
                                  ? 'bg-[#162721] text-[#34d399]'
                                  : 'bg-[#1a2232] text-[#8e98ad]'
                              }`}
                            >
                              {ad.active ? 'Active' : 'Paused'}
                            </span>
                          </div>
                          {ad.subtitle && (
                            <p className="text-xs text-[#8e98ad] truncate">{ad.subtitle}</p>
                          )}
                          {(linkedItem || ad.linkUrl) && (
                            <p className="text-[11px] text-[#6d778a] truncate inline-flex items-center gap-1">
                              {linkedItem ? (
                                <>
                                  <Film className="w-3 h-3 text-[#fb954d]" />
                                  <span>Opens {linkedItem.title}</span>
                                </>
                              ) : (
                                <>
                                  <ExternalLink className="w-3 h-3 text-[#38bdf8]" />
                                  <span>{ad.linkUrl}</span>
                                </>
                              )}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                        <button
                          type="button"
                          disabled={idx === 0 || isSaving}
                          onClick={() => void handleMoveAd(idx, -1)}
                          aria-label={`Move ${ad.title} up`}
                          className="h-9 w-9 rounded-lg bg-[#182131] text-[#b7c0d1] hover:text-white disabled:opacity-35 flex items-center justify-center"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === promoAds.length - 1 || isSaving}
                          onClick={() => void handleMoveAd(idx, 1)}
                          aria-label={`Move ${ad.title} down`}
                          className="h-9 w-9 rounded-lg bg-[#182131] text-[#b7c0d1] hover:text-white disabled:opacity-35 flex items-center justify-center"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => void handleToggleAdActive(ad)}
                          aria-label={ad.active ? `Pause ${ad.title}` : `Activate ${ad.title}`}
                          title={ad.active ? 'Pause ad' : 'Activate ad'}
                          className="h-9 px-2.5 rounded-lg bg-[#182131] hover:bg-[#233048] text-xs font-medium text-white inline-flex items-center gap-1"
                        >
                          {ad.active ? (
                            <EyeOff className="w-3.5 h-3.5 text-[#8e98ad]" />
                          ) : (
                            <Eye className="w-3.5 h-3.5 text-[#34d399]" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditAdForm(ad)}
                          aria-label={`Edit ${ad.title}`}
                          className="h-9 px-2.5 rounded-lg bg-[#1a2436] hover:bg-[#233048] text-xs font-medium text-white inline-flex items-center gap-1"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => void handleDeleteAd(ad)}
                          aria-label={`Delete ${ad.title}`}
                          className="h-9 px-2.5 rounded-lg bg-[#25171c] hover:bg-[#3a1f26] text-[#fca5a5] inline-flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* FEATURED HERO TAB */}
      {subTab === 'featured' && (
        <div className="space-y-5">
          {/* Quick Hero Visibility Bar */}
          <section className="rounded-xl border border-[#1f293b] bg-[#131a26] p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Home Featured Hero Carousel</h2>
              <p className="text-xs text-[#8e98ad] mt-0.5">
                {featuredSlides.some((s) => s.active) || pinnedCatalogItems.length > 0
                  ? 'Showing your custom Featured slides and pinned catalog titles.'
                  : 'Currently rotating through your catalog automatically. Add custom slides or pin titles below.'}
              </p>
            </div>
            <label className="inline-flex items-center gap-2 rounded-lg border border-[#243047] bg-[#0f1622] px-3 py-2 text-xs font-medium text-white cursor-pointer">
              <input
                type="checkbox"
                checked={settings.homeSections.showHero}
                disabled={isSaving}
                onChange={(e) =>
                  void persistAppearance(
                    {
                      ...settings,
                      homeSections: {
                        ...settings.homeSections,
                        showHero: e.target.checked,
                      },
                    },
                    e.target.checked ? 'Featured Hero enabled.' : 'Featured Hero hidden.'
                  )
                }
                className="h-4 w-4 accent-[#fb954d]"
              />
              <span>Show Featured Hero</span>
            </label>
          </section>

          {/* Add / Edit Custom Featured Slide Form */}
          {isFeaturedFormOpen && (
            <form
              onSubmit={handleSaveFeaturedForm}
              className="rounded-xl border border-[#fb954d]/40 bg-[#131a26] p-4 sm:p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-white">
                  {editingFeaturedId ? 'Edit Featured Slide' : 'Add Custom Featured Slide'}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setIsFeaturedFormOpen(false);
                    setEditingFeaturedId(null);
                  }}
                  aria-label="Close featured slide form"
                  className="h-8 w-8 rounded-full bg-[#1a2436] text-[#8e98ad] hover:text-white flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                  <span>Slide Title *</span>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={featTitle}
                    onChange={(e) => setFeatTitle(e.target.value)}
                    placeholder="e.g. Coming This Friday"
                    className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
                  <span>Subtitle / Highlight (optional)</span>
                  <input
                    type="text"
                    maxLength={120}
                    value={featSubtitle}
                    onChange={(e) => setFeatSubtitle(e.target.value)}
                    placeholder="e.g. Exclusive Luganda Translated Premiere"
                    className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none focus:border-[#fb954d]"
                  />
                </label>

                <div className="sm:col-span-2 space-y-2 pt-1 border-t border-[#1f293b]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#b7c0d1] inline-flex items-center gap-1.5">
                      <ImageIcon className="w-3.5 h-3.5 text-[#fb954d]" />
                      <span>Hero Poster / Wide Artwork *</span>
                    </span>
                    <label className="h-9 px-3 rounded-lg bg-[#1a2436] hover:bg-[#233048] border border-[#2c3a54] text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                      <Upload className="w-3.5 h-3.5 text-[#fb954d]" />
                      <span>
                        {uploadTarget?.key === 'featured-slide-img'
                          ? `Uploading ${uploadTarget.percent}%`
                          : 'Upload Image'}
                      </span>
                      <input
                        type="file"
                        accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.avif"
                        className="sr-only"
                        disabled={Boolean(uploadTarget)}
                        onChange={(e) =>
                          void handleImageUpload(e, 'featured-slide-img', (url) =>
                            setFeatPosterUrl(url)
                          )
                        }
                      />
                    </label>
                  </div>
                  <div className="flex items-center gap-3">
                    {featPosterUrl.trim() && (
                      <div className="w-24 h-12 rounded-lg overflow-hidden border border-[#2a364d] bg-[#0f1622] shrink-0">
                        <ResilientPosterImage
                          src={featPosterUrl.trim()}
                          alt={featTitle || 'Featured preview'}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}
                    <input
                      type="text"
                      required
                      maxLength={500}
                      value={featPosterUrl}
                      onChange={(e) => setFeatPosterUrl(e.target.value)}
                      placeholder="https://.../featured-hero.jpg or upload image above"
                      className="flex-1 h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-xs text-white outline-none focus:border-[#fb954d]"
                    />
                  </div>
                  {imageAssets.length > 0 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto py-1">
                      {imageAssets.map((asset) => (
                        <button
                          key={asset.id}
                          type="button"
                          onClick={() => setFeatPosterUrl(asset.url)}
                          title={asset.name}
                          className={`w-12 h-8 rounded overflow-hidden shrink-0 border-2 bg-[#0e151f] ${
                            featPosterUrl.trim() === asset.url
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

                <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1] sm:col-span-2">
                  <span className="inline-flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-[#fb954d]" />
                    <span>Click Action (optional)</span>
                  </span>
                  <select
                    value={featLinkMode}
                    onChange={(e) => setFeatLinkMode(e.target.value as LinkMode)}
                    className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-xs text-white outline-none focus:border-[#fb954d]"
                  >
                    <option value="none">Showcase Only (No Link)</option>
                    <option value="catalog">Open a Catalog Movie / Series</option>
                    <option value="external">Open External Link (https://)</option>
                  </select>
                </label>

                {featLinkMode === 'catalog' && (
                  <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1] sm:col-span-2">
                    <span>Linked Movie / Series</span>
                    <select
                      value={featCatalogItemId}
                      onChange={(e) => setFeatCatalogItemId(e.target.value)}
                      className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-xs text-white outline-none focus:border-[#fb954d]"
                    >
                      {linkableCatalog.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.title} ({item.type} · {item.genre})
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {featLinkMode === 'external' && (
                  <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1] sm:col-span-2">
                    <span>Destination HTTPS Link</span>
                    <input
                      type="url"
                      maxLength={500}
                      value={featLinkUrl}
                      onChange={(e) => setFeatLinkUrl(e.target.value)}
                      placeholder="https://..."
                      className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-xs text-white outline-none focus:border-[#fb954d]"
                    />
                  </label>
                )}

                <label className="inline-flex items-center gap-2 text-xs font-medium text-white cursor-pointer sm:col-span-2 pt-1">
                  <input
                    type="checkbox"
                    checked={featActive}
                    onChange={(e) => setFeatActive(e.target.checked)}
                    className="h-4 w-4 accent-[#fb954d]"
                  />
                  <span>Active (include in Home Hero carousel)</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#1f293b]">
                <button
                  type="button"
                  onClick={() => {
                    setIsFeaturedFormOpen(false);
                    setEditingFeaturedId(null);
                  }}
                  className="h-10 px-4 rounded-full bg-[#1a2436] hover:bg-[#233048] text-xs font-medium text-[#b7c0d1]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving || Boolean(uploadTarget)}
                  className="h-10 px-5 rounded-full bg-gradient-to-b from-[#fb954d] to-[#fa8a40] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  <Check className="w-4 h-4" />
                  <span>{editingFeaturedId ? 'Save Slide Changes' : 'Add Featured Slide'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Custom Featured Slides List */}
          <section className="rounded-xl border border-[#1f293b] bg-[#131a26] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Custom Featured Slides ({featuredSlides.length}/20)
                </h3>
                <p className="text-xs text-[#7c869a] mt-0.5">
                  Upload custom hero posters, upcoming premieres, or announcements.
                </p>
              </div>
            </div>

            {featuredSlides.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#2a364d] bg-[#0e151f] p-6 text-center space-y-2.5">
                <Sparkles className="w-6 h-6 text-[#fb954d] mx-auto" />
                <p className="text-xs text-[#9aa5ba]">
                  No custom featured slides yet. You can add custom artwork above or pin existing catalog titles below.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {featuredSlides.map((slide, idx) => {
                  const linkedItem = slide.catalogItemId
                    ? catalogById.get(slide.catalogItemId)
                    : undefined;
                  return (
                    <div
                      key={slide.id}
                      className="rounded-xl border border-[#243047] bg-[#0f1622] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-20 h-12 rounded-lg overflow-hidden border border-[#2a364d] bg-[#131a26] shrink-0">
                          <ResilientPosterImage
                            src={slide.posterUrl}
                            alt={slide.title}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-semibold text-white truncate">{slide.title}</p>
                            <span
                              className={`text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                                slide.active
                                  ? 'bg-[#162721] text-[#34d399]'
                                  : 'bg-[#1a2232] text-[#8e98ad]'
                              }`}
                            >
                              {slide.active ? 'Active' : 'Paused'}
                            </span>
                          </div>
                          {slide.subtitle && (
                            <p className="text-xs text-[#8e98ad] truncate">{slide.subtitle}</p>
                          )}
                          {(linkedItem || slide.linkUrl) && (
                            <p className="text-[11px] text-[#6d778a] truncate">
                              {linkedItem ? `Opens ${linkedItem.title}` : slide.linkUrl}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                        <button
                          type="button"
                          disabled={idx === 0 || isSaving}
                          onClick={() => void handleMoveFeaturedSlide(idx, -1)}
                          aria-label={`Move ${slide.title} up`}
                          className="h-9 w-9 rounded-lg bg-[#182131] text-[#b7c0d1] hover:text-white disabled:opacity-35 flex items-center justify-center"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === featuredSlides.length - 1 || isSaving}
                          onClick={() => void handleMoveFeaturedSlide(idx, 1)}
                          aria-label={`Move ${slide.title} down`}
                          className="h-9 w-9 rounded-lg bg-[#182131] text-[#b7c0d1] hover:text-white disabled:opacity-35 flex items-center justify-center"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => void handleToggleFeaturedActive(slide)}
                          aria-label={slide.active ? `Pause ${slide.title}` : `Activate ${slide.title}`}
                          className="h-9 px-2.5 rounded-lg bg-[#182131] hover:bg-[#233048] text-white inline-flex items-center justify-center"
                        >
                          {slide.active ? (
                            <EyeOff className="w-3.5 h-3.5 text-[#8e98ad]" />
                          ) : (
                            <Eye className="w-3.5 h-3.5 text-[#34d399]" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditFeaturedForm(slide)}
                          aria-label={`Edit ${slide.title}`}
                          className="h-9 px-2.5 rounded-lg bg-[#1a2436] hover:bg-[#233048] text-white inline-flex items-center justify-center"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => void handleDeleteFeaturedSlide(slide)}
                          aria-label={`Delete ${slide.title}`}
                          className="h-9 px-2.5 rounded-lg bg-[#25171c] hover:bg-[#3a1f26] text-[#fca5a5] inline-flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Pinned Catalog Titles Picker */}
          <section className="rounded-xl border border-[#1f293b] bg-[#131a26] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Pinned Catalog Featured Titles ({pinnedCatalogItems.length}/20)
                </h3>
                <p className="text-xs text-[#7c869a] mt-0.5">
                  Tap any movie, series, or live channel below to feature or unpin it on the Home Hero.
                </p>
              </div>
              {pinnedCatalogItems.length > 0 && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() =>
                    void persistAppearance(
                      {
                        ...settings,
                        homeSections: { ...settings.homeSections, featuredCatalogIds: [] },
                      },
                      'Cleared pinned featured titles.'
                    )
                  }
                  className="h-8 px-3 rounded-lg border border-[#2a364d] bg-[#0f1622] text-xs text-[#fca5a5] hover:text-white"
                >
                  Clear Pinned
                </button>
              )}
            </div>

            {pinnedCatalogItems.length > 0 && (
              <div className="space-y-1.5">
                {pinnedCatalogItems.map((item, idx) => (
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
                        disabled={idx === 0 || isSaving}
                        onClick={() => void handleMovePinnedCatalogId(idx, -1)}
                        aria-label={`Move ${item.title} up`}
                        className="h-8 w-8 rounded bg-[#182131] text-[#b7c0d1] hover:text-white disabled:opacity-35 flex items-center justify-center"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === pinnedCatalogItems.length - 1 || isSaving}
                        onClick={() => void handleMovePinnedCatalogId(idx, 1)}
                        aria-label={`Move ${item.title} down`}
                        className="h-8 w-8 rounded bg-[#182131] text-[#b7c0d1] hover:text-white disabled:opacity-35 flex items-center justify-center"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => void handleTogglePinnedCatalogId(item)}
                        aria-label={`Unpin ${item.title}`}
                        className="h-8 w-8 rounded bg-[#25171c] text-[#fca5a5] hover:bg-[#3a1f26] flex items-center justify-center"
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
                  value={heroCatalogSearch}
                  onChange={(e) => setHeroCatalogSearch(e.target.value)}
                  placeholder="Search catalog to feature..."
                  className="w-full h-9 pl-8 pr-3 rounded-lg border border-[#2a364d] bg-[#0f1622] text-xs text-white placeholder-[#6d778a] outline-none focus:border-[#fb954d]"
                />
              </div>
              <div className="max-h-60 overflow-y-auto grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3 pr-1">
                {heroCandidateCatalog.slice(0, 60).map((item) => {
                  const pinned = featuredCatalogIds.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={isSaving}
                      onClick={() => void handleTogglePinnedCatalogId(item)}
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
    </div>
  );
}
