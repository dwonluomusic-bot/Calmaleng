import { useMemo, useState, type ReactNode } from 'react';
import { Check, Download, Film, RotateCcw, Sparkles, Star, Trash2 } from 'lucide-react';
import { CatalogItem } from '../data/catalog';
import {
  DEFAULT_HOME_SECTIONS,
  type FeaturedSlideItem,
  type FooterContactItem,
  type HomeSectionsSettings,
  type PromoAdItem,
} from '../data/siteAppearance';
import { FeaturedHero, type FeaturedHeroSlide } from './FeaturedHero';
import { PromoAdSlot } from './PromoAdSlot';
import { getDisplayDuration } from '../hooks/useResolvedDurations';
import { getItemPartCode, isVideoCatalogType } from '../utils/mediaPart';
import { ResilientPosterImage } from './ResilientPosterImage';

interface PosterGridProps {
  items: CatalogItem[];
  allCatalogItems?: CatalogItem[];
  resolvedDurations?: Record<string, string>;
  onSelectItem: (item: CatalogItem) => void;
  onResetFilters: () => void;
  homeSections?: HomeSectionsSettings;
  promoAds?: PromoAdItem[];
  featuredSlides?: FeaturedSlideItem[];
  footerContacts?: FooterContactItem[];
  isHomeTab?: boolean;
  showDownloadFilter?: boolean;
  downloads?: string[];
  downloadedCount?: number;
  showDownloadedOnly?: boolean;
  onToggleDownloadedOnly?: (next: boolean) => void;
  onRemoveDownload?: (id: string) => void;
  hasFooter?: boolean;
  activeLabel?: string;
  afterFeaturedSlot?: ReactNode;
}

export function PosterGrid({
  items,
  allCatalogItems,
  resolvedDurations,
  onSelectItem,
  onResetFilters,
  homeSections = DEFAULT_HOME_SECTIONS,
  promoAds = [],
  featuredSlides = [],
  footerContacts,
  isHomeTab = false,
  showDownloadFilter = false,
  downloads = [],
  downloadedCount,
  showDownloadedOnly = false,
  onToggleDownloadedOnly,
  onRemoveDownload,
  hasFooter = false,
  activeLabel,
  afterFeaturedSlot,
}: PosterGridProps) {
  const [mountNowMs] = useState(() => Date.now());
  const displayedItems = items;

  const isEmptyCatalog = items.length === 0;
  const downloadSet = useMemo(() => new Set(downloads), [downloads]);
  const resolvedDownloadedBadgeCount = downloadedCount ?? downloads.length;

  const fullCatalogById = useMemo(
    () => new Map((allCatalogItems ?? items).map((item) => [item.id, item])),
    [allCatalogItems, items]
  );

  const videoItems = displayedItems.filter((item) => item.type === 'movie' || item.type === 'series');
  const homeSpotlightItems = videoItems.length > 0 ? videoItems : displayedItems;

  const heroSlides = useMemo<FeaturedHeroSlide[]>(() => {
    const customSlides: FeaturedHeroSlide[] = featuredSlides
      .filter((slide) => slide.active && Boolean(slide.posterUrl))
      .map((slide) => ({
        id: slide.id,
        title: slide.title,
        subtitle: slide.subtitle || undefined,
        poster: slide.posterUrl,
        kind: 'custom',
        catalogItem: slide.catalogItemId ? fullCatalogById.get(slide.catalogItemId) : undefined,
        linkUrl: slide.linkUrl || undefined,
      }));

    const pinnedIds = homeSections.featuredCatalogIds ?? [];
    const byId = new Map(displayedItems.map((item) => [item.id, item]));
    const pinnedSlides: FeaturedHeroSlide[] = pinnedIds
      .map((id) => byId.get(id) ?? fullCatalogById.get(id))
      .filter((item): item is CatalogItem => Boolean(item))
      .map((item) => ({
        id: item.id,
        title: item.title,
        poster: item.poster,
        kind: 'catalog',
        catalogItem: item,
      }));

    if (customSlides.length > 0 || pinnedSlides.length > 0) {
      return [...customSlides, ...pinnedSlides];
    }

    return homeSpotlightItems.map((item) => ({
      id: item.id,
      title: item.title,
      poster: item.poster,
      kind: 'catalog',
      catalogItem: item,
    }));
  }, [featuredSlides, homeSections.featuredCatalogIds, displayedItems, fullCatalogById, homeSpotlightItems]);
  const latestMovies = homeSpotlightItems.slice(0, 8);
  const shouldAutoScrollLatest = latestMovies.length > 1;
  const latestRepeatCount = shouldAutoScrollLatest
    ? Math.max(1, Math.ceil(8 / latestMovies.length))
    : 1;
  const gridItems = !activeLabel && videoItems.length > 0 ? videoItems : displayedItems;

  const renderDownloadFilterPills = () => {
    if (!showDownloadFilter || !onToggleDownloadedOnly) return null;
    return (
      <div
        className="flex items-center gap-2"
        role="tablist"
        aria-label="Filter Movies library by downloads"
      >
        <button
          type="button"
          role="tab"
          aria-selected={!showDownloadedOnly}
          onClick={() => onToggleDownloadedOnly(false)}
          className={`h-9 shrink-0 rounded-full border px-3.5 text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
            !showDownloadedOnly
              ? 'border-brand bg-brand/15 text-brand-bright shadow-sm'
              : 'border-white/15 bg-white/[0.06] text-slate-200 hover:border-brand/50 hover:text-white'
          }`}
        >
          <span>{homeSections.allMoviesTabLabel || DEFAULT_HOME_SECTIONS.allMoviesTabLabel}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={showDownloadedOnly}
          onClick={() => onToggleDownloadedOnly(true)}
          className={`h-9 shrink-0 rounded-full border px-3.5 text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
            showDownloadedOnly
              ? 'border-brand bg-brand text-brand-foreground shadow-sm'
              : 'border-white/15 bg-white/[0.06] text-slate-200 hover:border-brand/50 hover:text-white'
          }`}
        >
          <Download
            className={`w-3.5 h-3.5 ${showDownloadedOnly ? 'text-brand-foreground' : 'text-brand-bright'}`}
            aria-hidden="true"
          />
          <span>{homeSections.downloadedTabLabel || DEFAULT_HOME_SECTIONS.downloadedTabLabel}</span>
          <span
            className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums leading-none ${
              showDownloadedOnly
                ? 'bg-[#0b192c]/15 text-brand-foreground'
                : 'bg-brand/20 text-brand-bright border border-brand/40'
            }`}
          >
            {resolvedDownloadedBadgeCount}
          </span>
        </button>
      </div>
    );
  };

  const renderLatestCard = (item: CatalogItem, key: string, isClone = false) => {
    const durationText = getDisplayDuration(item, resolvedDurations);
    const isVideoTitle = isVideoCatalogType(item.type);
    const partCode = getItemPartCode(item);
    const posterLabel = isVideoTitle
      ? partCode
        ? `${item.genre} ${partCode}`
        : `${item.genre} poster`
      : item.title;

    return (
      <button
        key={key}
        type="button"
        onClick={() => onSelectItem(item)}
        tabIndex={isClone ? -1 : undefined}
        aria-hidden={isClone || undefined}
        aria-label={
          isClone
            ? undefined
            : isVideoTitle
            ? `${partCode ? `${partCode} · ` : ''}${durationText || `${item.year} · ${item.genre}`}`
            : undefined
        }
        className={`group w-[124px] sm:w-[156px] lg:w-[184px] shrink-0 text-left rounded-[6px] transition-transform duration-150 active:scale-[0.95] focus:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
          isClone ? 'latest-marquee-clone' : ''
        }`}
      >
        <div className="relative w-full aspect-[2/3] overflow-hidden rounded-[6px] bg-navy-surface ring-1 ring-white/15 shadow-sm">
          <ResilientPosterImage
            src={item.poster}
            alt={isClone ? '' : posterLabel}
            ariaHidden={isClone || undefined}
            loading="eager"
            className="w-full h-full object-cover transition-transform duration-150 ease-out group-hover:scale-[1.03]"
            fallback={
              <div className="w-full h-full flex flex-col items-center justify-center p-2 text-center bg-gradient-to-b from-navy-surface to-navy">
                <Film className="w-5 h-5 text-slate-400 mb-1.5" aria-hidden="true" />
                <span className="text-[10px] font-semibold text-slate-200 line-clamp-2 uppercase tabular-nums">
                  {isVideoTitle ? partCode || item.genre : item.title}
                </span>
              </div>
            }
          />
        </div>
        {isVideoTitle ? (
          <>
            {partCode && (
              <p className="mt-1.5 px-0.5 text-[12px] md:text-[14px] font-semibold leading-[1.4] text-foreground tabular-nums truncate group-hover:text-brand-bright transition-colors">
                {partCode}
              </p>
            )}
            <p
              className={`${
                partCode ? 'mt-0.5' : 'mt-1.5'
              } px-0.5 text-[10px] md:text-[12px] leading-[1.4] text-muted truncate tabular-nums`}
            >
              {durationText || `${item.year} · ${item.genre}`}
            </p>
          </>
        ) : (
          <>
            <h3 className="mt-1.5 px-0.5 text-[12px] md:text-[14px] font-semibold leading-[1.4] text-foreground truncate group-hover:text-brand-bright transition-colors uppercase">
              {item.title}
            </h3>
            <p className="mt-0.5 px-0.5 text-[10px] md:text-[12px] leading-[1.4] text-muted truncate tabular-nums">
              {durationText ? `${item.year} · ${durationText}` : `${item.year} · ${item.genre}`}
            </p>
          </>
        )}
      </button>
    );
  };

  const homeBannerAds = useMemo(
    () => promoAds.filter((ad) => ad.active && ad.placement === 'home-banner' && Boolean(ad.imageUrl)),
    [promoAds]
  );

  const betweenSectionAds = useMemo(
    () =>
      promoAds.filter(
        (ad) => ad.active && ad.placement === 'between-sections' && Boolean(ad.imageUrl)
      ),
    [promoAds]
  );

  return (
    <main
      className={`flex-1 min-w-0 w-full ${
        hasFooter
          ? 'pb-10 sm:pb-14'
          : 'pb-[calc(84px+env(safe-area-inset-bottom))] lg:pb-12'
      }`}
    >
      {homeSections.showHero && !activeLabel && heroSlides.length > 0 && (
        <FeaturedHero
          slides={heroSlides}
          resolvedDurations={resolvedDurations}
          autoRotateMs={homeSections.heroAutoRotateMs}
          onSelectItem={onSelectItem}
          producerContacts={footerContacts}
          showProducerMarquee={isHomeTab && !isEmptyCatalog && homeSections.showProducerStrip}
        />
      )}

      {afterFeaturedSlot}

      {isHomeTab && !activeLabel && !isEmptyCatalog && homeBannerAds.length > 0 && (
        <PromoAdSlot
          ads={homeBannerAds}
          catalogById={fullCatalogById}
          onSelectItem={onSelectItem}
          ariaLabel="Home promotion"
        />
      )}

      {isEmptyCatalog ? (
        <>
          {activeLabel && (
            <div className="mx-auto flex max-w-7xl items-center justify-between px-4 pt-4 pb-3 sm:px-6">
              <p className="text-xs sm:text-sm font-medium text-muted">{activeLabel}</p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="min-h-[44px] px-2 text-xs font-semibold text-brand-bright hover:text-white transition-colors"
                >
                  Clear filter
                </button>
              </div>
            </div>
          )}

          {showDownloadFilter && (
            <div className="mx-auto max-w-7xl px-4 pb-2 sm:px-6">
              {renderDownloadFilterPills()}
            </div>
          )}

          <div className="w-full px-4 sm:px-6 lg:px-8 pt-12 sm:pt-20 pb-12 flex flex-col items-center justify-center text-center">
            <div className="w-12 h-12 rounded-2xl bg-navy-surface border border-white/15 flex items-center justify-center text-brand-bright mb-4">
              {showDownloadedOnly ? (
                <Download className="w-6 h-6 text-brand-bright" />
              ) : (
                <Film className="w-6 h-6 text-slate-300" />
              )}
            </div>
            <h2 className="text-base font-semibold text-foreground">
              {showDownloadedOnly ? 'No downloaded movies yet' : 'No titles found'}
            </h2>
            <p className="text-xs text-muted mt-1 max-w-xs">
              {showDownloadedOnly
                ? 'Open any unlocked movie and tap Download to save the video file to your device.'
                : 'Try a different title, actor, or genre filter to browse the catalog.'}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              {showDownloadedOnly && onToggleDownloadedOnly ? (
                <button
                  type="button"
                  onClick={() => onToggleDownloadedOnly(false)}
                  className="h-11 px-4 rounded-full bg-brand hover:bg-brand-bright text-xs font-bold text-brand-foreground inline-flex items-center gap-1.5 transition-colors"
                >
                  <Film className="w-3.5 h-3.5" />
                  <span>Browse all movies</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="h-11 px-4 rounded-full bg-navy-surface hover:bg-navy-hover border border-white/15 text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Show all titles</span>
                </button>
              )}
            </div>
          </div>
        </>
      ) : (
        <>
          {!activeLabel && (
            <>
              {homeSections.showLatestSection && (
                <>
                  <section className="px-4 pt-5 pb-6 sm:px-6" aria-labelledby="latest-heading">
                    <div className="mx-auto max-w-7xl">
                      <div className="mb-4 flex items-end justify-between">
                        <div>
                          {homeSections.latestEyebrow && (
                            <p className="mb-1 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.22em] text-brand-ink">
                              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />{' '}
                              {homeSections.latestEyebrow}
                            </p>
                          )}
                          <h2 id="latest-heading" className="font-display text-xl font-bold text-foreground sm:text-2xl">
                            {homeSections.latestHeading}
                          </h2>
                        </div>
                        <span className="pb-1 text-xs font-semibold uppercase tracking-widest text-muted">
                          {homeSpotlightItems.length} titles
                        </span>
                      </div>
                      {shouldAutoScrollLatest ? (
                        <div className="latest-marquee-viewport relative -mx-4 overflow-hidden pb-2 sm:-mx-6 lg:mx-0">
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-y-0 left-0 z-10 w-4 bg-gradient-to-r from-background to-transparent sm:w-8"
                          />
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-y-0 right-0 z-10 w-4 bg-gradient-to-l from-background to-transparent sm:w-8"
                          />
                          <div className="animate-latest-marquee flex w-max items-start">
                            <div className="flex shrink-0 items-start gap-2.5 pr-2.5 lg:gap-4 lg:pr-4">
                              {Array.from({ length: latestRepeatCount }, (_, copyIndex) =>
                                latestMovies.map((item) =>
                                  renderLatestCard(item, `latest-a-${copyIndex}-${item.id}`, copyIndex > 0)
                                )
                              )}
                            </div>
                            <div
                              className="latest-marquee-clone flex shrink-0 items-start gap-2.5 pr-2.5 lg:gap-4 lg:pr-4"
                              aria-hidden="true"
                            >
                              {Array.from({ length: latestRepeatCount }, (_, copyIndex) =>
                                latestMovies.map((item) =>
                                  renderLatestCard(item, `latest-b-${copyIndex}-${item.id}`, true)
                                )
                              )}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="-mx-4 flex gap-2.5 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0 lg:gap-4">
                          {latestMovies.map((item) => renderLatestCard(item, `latest-single-${item.id}`))}
                        </div>
                      )}
                    </div>
                  </section>

                  <div className="mx-4 border-t border-white/10 sm:mx-6" />
                </>
              )}
              {isHomeTab && betweenSectionAds.length > 0 && (
                <PromoAdSlot
                  ads={betweenSectionAds}
                  catalogById={fullCatalogById}
                  onSelectItem={onSelectItem}
                  ariaLabel="Featured promotion"
                />
              )}
              <div className="mx-auto max-w-7xl px-4 pb-4 pt-6 sm:px-6 flex flex-wrap items-end justify-between gap-3">
                <div>
                  {homeSections.allContentEyebrow && (
                    <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.22em] text-brand-ink">
                      {homeSections.allContentEyebrow}
                    </p>
                  )}
                  <h2 className="font-display text-xl font-bold text-foreground sm:text-2xl">
                    {homeSections.allContentHeading}
                  </h2>
                </div>
                {renderDownloadFilterPills()}
              </div>
            </>
          )}

      {activeLabel && (
        <div className="mx-auto max-w-7xl px-4 pt-4 pb-3 sm:px-6 space-y-2.5">
          <div className="flex items-center justify-between">
            <p className="text-xs sm:text-sm font-medium text-muted">{activeLabel}</p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onResetFilters}
                className="min-h-[44px] px-2 text-xs font-semibold text-brand-bright hover:text-white transition-colors"
              >
                Clear filter
              </button>
            </div>
          </div>
          {showDownloadFilter && renderDownloadFilterPills()}
        </div>
      )}

      <div className="mx-auto grid max-w-7xl grid-cols-3 items-start gap-2.5 px-4 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 lg:gap-4 sm:px-6">
        {gridItems.map((item) => {
          const durationText = getDisplayDuration(item, resolvedDurations);
          const posterLabel = item.title;
          const isRecentUpload = Boolean(
            item.createdAtMs && mountNowMs - item.createdAtMs < 48 * 3600 * 1000
          );
          const episodeCount = item.type === 'series' && item.episodes ? item.episodes.length : 0;
          const isItemDownloaded = downloadSet.has(item.id);

          return (
            <div key={item.id} className="relative min-w-0 w-full flex flex-col">
              <button
                type="button"
                onClick={() => onSelectItem(item)}
                aria-label={`${item.title} · ${durationText || `${item.year} · ${item.genre}`}`}
                className="group min-w-0 w-full flex flex-col items-center text-center focus:outline-none"
              >
                <div className="relative w-full aspect-[2/3] overflow-hidden rounded-lg bg-navy-surface border border-white/10 transition-all duration-200 group-hover:scale-105 group-hover:border-brand group-focus-visible:border-brand group-active:scale-[0.98]">
                  <ResilientPosterImage
                    src={item.poster}
                    alt={posterLabel}
                    loading="lazy"
                    className="w-full h-full object-cover"
                    fallback={
                      <div className="w-full h-full flex flex-col items-center justify-center p-2 text-center bg-gradient-to-b from-navy-surface to-navy">
                        <Film className="w-5 h-5 text-slate-400 mb-1.5" aria-hidden="true" />
                        <span className="text-[10px] font-semibold text-slate-200 break-words tabular-nums">
                          {item.title}
                        </span>
                      </div>
                    }
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200" />
                  {item.rating && (
                    <div className="absolute bottom-1.5 left-1.5 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                      <Star className="w-2.5 h-2.5 text-amber-400 fill-amber-400" aria-hidden="true" />
                      <span className="text-[9px] font-bold text-amber-300 tabular-nums drop-shadow">
                        {item.rating}
                      </span>
                    </div>
                  )}
                  {isRecentUpload && (
                    <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-brand text-brand-foreground text-[8px] font-bold uppercase tracking-wide shadow-sm">
                      NEW
                    </span>
                  )}
                  {isItemDownloaded && (
                    <span
                      title="Downloaded"
                      className="absolute top-1.5 left-1.5 w-5 h-5 rounded-full bg-emerald-600/95 text-white flex items-center justify-center shadow border border-white/25"
                    >
                      <Check className="w-3 h-3" strokeWidth={2.75} aria-hidden="true" />
                    </span>
                  )}
                  {episodeCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-[#0b192c]/90 text-[#facc15] text-[9px] font-bold tabular-nums shadow border border-[#facc15]/30 backdrop-blur-sm">
                      {episodeCount} ep
                    </span>
                  )}
                </div>

                <h3 className="mt-1.5 w-full px-0.5 text-center text-[10.5px] sm:text-xs font-bold leading-tight text-foreground line-clamp-2 group-hover:text-brand-ink transition-colors">
                  {item.title}
                </h3>
              </button>

              {showDownloadedOnly && isItemDownloaded && onRemoveDownload && (
                <button
                  type="button"
                  onClick={() => onRemoveDownload(item.id)}
                  aria-label={`Remove ${item.title} from downloads`}
                  className="mt-1.5 mx-auto h-7 px-2.5 rounded-full border border-white/15 bg-navy-surface hover:bg-rose-500/20 hover:border-rose-400/50 hover:text-rose-200 text-[10px] font-medium text-slate-200 inline-flex items-center gap-1 transition-colors"
                >
                  <Trash2 className="w-3 h-3" aria-hidden="true" />
                  <span>Remove</span>
                </button>
              )}
            </div>
          );
        })}
      </div>
        </>
      )}
    </main>
  );
}

