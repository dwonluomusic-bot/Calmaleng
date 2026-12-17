import { useEffect, useMemo, useState } from 'react';
import { Check, Download, Film, Phone, Radio, RotateCcw, Sparkles, Star, Trash2 } from 'lucide-react';
import { CatalogItem, DSTV_LIVE_TV_CATEGORIES } from '../data/catalog';
import {
  DEFAULT_HOME_SECTIONS,
  type FeaturedSlideItem,
  type FooterContactItem,
  type HomeSectionsSettings,
  type PromoAdItem,
} from '../data/siteAppearance';
import { FeaturedHero, type FeaturedHeroSlide } from './FeaturedHero';
import { PromoAdSlot } from './PromoAdSlot';
import { ProducerCreditStrip } from './ProducerCreditStrip';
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
  isLiveTvTab?: boolean;
  showDownloadFilter?: boolean;
  downloads?: string[];
  downloadedCount?: number;
  showDownloadedOnly?: boolean;
  onToggleDownloadedOnly?: (next: boolean) => void;
  onRemoveDownload?: (id: string) => void;
  hasFooter?: boolean;
  activeLabel?: string;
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
  isLiveTvTab = false,
  showDownloadFilter = false,
  downloads = [],
  downloadedCount,
  showDownloadedOnly = false,
  onToggleDownloadedOnly,
  onRemoveDownload,
  hasFooter = false,
  activeLabel,
}: PosterGridProps) {
  const [selectedLiveCategory, setSelectedLiveCategory] = useState<string>('All');
  const [selectedLiveNetwork, setSelectedLiveNetwork] = useState<'All' | 'StarTimes' | 'DStv'>('All');
  const [callStripImgFailed, setCallStripImgFailed] = useState(false);
  const [mountNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!isLiveTvTab) {
      setSelectedLiveCategory('All');
      setSelectedLiveNetwork('All');
    }
  }, [isLiveTvTab]);

  const liveNetworkItems = useMemo(() => {
    if (!isLiveTvTab || selectedLiveNetwork === 'All') return items;
    if (selectedLiveNetwork === 'StarTimes') {
      return items.filter(
        (item) =>
          item.id.startsWith('startimes-') ||
          item.duration.startsWith('StarTimes') ||
          item.cast.some((c) => c.toLowerCase().includes('startimes'))
      );
    }
    return items.filter(
      (item) =>
        item.id.startsWith('dstv-') ||
        item.duration.startsWith('DStv') ||
        item.cast.some((c) => c.toLowerCase() === 'dstv')
    );
  }, [isLiveTvTab, selectedLiveNetwork, items]);

  const liveNetworkCounts = useMemo(() => {
    if (!isLiveTvTab) return { All: 0, StarTimes: 0, DStv: 0 };
    let starTimesCount = 0;
    let dstvCount = 0;
    for (const item of items) {
      if (
        item.id.startsWith('startimes-') ||
        item.duration.startsWith('StarTimes') ||
        item.cast.some((c) => c.toLowerCase().includes('startimes'))
      ) {
        starTimesCount += 1;
      }
      if (
        item.id.startsWith('dstv-') ||
        item.duration.startsWith('DStv') ||
        item.cast.some((c) => c.toLowerCase() === 'dstv')
      ) {
        dstvCount += 1;
      }
    }
    return { All: items.length, StarTimes: starTimesCount, DStv: dstvCount };
  }, [isLiveTvTab, items]);

  const liveCategoryCounts = useMemo(() => {
    if (!isLiveTvTab) return new Map<string, number>();
    const counts = new Map<string, number>();
    counts.set('All', liveNetworkItems.length);
    for (const item of liveNetworkItems) {
      counts.set(item.genre, (counts.get(item.genre) ?? 0) + 1);
    }
    return counts;
  }, [isLiveTvTab, liveNetworkItems]);

  const displayedItems = useMemo(() => {
    if (isLiveTvTab) {
      if (selectedLiveCategory !== 'All') {
        return liveNetworkItems.filter((item) => item.genre === selectedLiveCategory);
      }
      return liveNetworkItems;
    }
    return items;
  }, [isLiveTvTab, selectedLiveCategory, liveNetworkItems, items]);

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
              ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
              : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'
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
              ? 'border-brand bg-brand text-white shadow-sm'
              : 'border-slate-200 bg-white text-slate-700 hover:border-brand/50 hover:text-slate-900'
          }`}
        >
          <Download
            className={`w-3.5 h-3.5 ${showDownloadedOnly ? 'text-white' : 'text-brand'}`}
            aria-hidden="true"
          />
          <span>{homeSections.downloadedTabLabel || DEFAULT_HOME_SECTIONS.downloadedTabLabel}</span>
          <span
            className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums leading-none ${
              showDownloadedOnly
                ? 'bg-white/20 text-white'
                : 'bg-brand/10 text-brand border border-brand/25'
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
        className={`group w-[124px] sm:w-[156px] lg:w-[184px] shrink-0 text-left rounded-[6px] transition-transform duration-150 active:scale-[0.95] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c] ${
          isClone ? 'latest-marquee-clone' : ''
        }`}
      >
        <div className="relative w-full aspect-[2/3] overflow-hidden rounded-[6px] bg-slate-100 ring-1 ring-slate-200/90 shadow-sm">
          <ResilientPosterImage
            src={item.poster}
            alt={isClone ? '' : posterLabel}
            ariaHidden={isClone || undefined}
            loading="eager"
            className="w-full h-full object-cover transition-transform duration-150 ease-out group-hover:scale-[1.03]"
            fallback={
              <div className="w-full h-full flex flex-col items-center justify-center p-2 text-center bg-gradient-to-b from-slate-100 to-slate-200">
                <Film className="w-5 h-5 text-slate-400 mb-1.5" aria-hidden="true" />
                <span className="text-[10px] font-semibold text-slate-700 line-clamp-2 uppercase tabular-nums">
                  {isVideoTitle ? partCode || item.genre : item.title}
                </span>
              </div>
            }
          />
        </div>
        {isVideoTitle ? (
          <>
            {partCode && (
              <p className="mt-1.5 px-0.5 text-[12px] md:text-[14px] font-semibold leading-[1.4] text-slate-900 tabular-nums truncate group-hover:text-[#ea580c] transition-colors">
                {partCode}
              </p>
            )}
            <p
              className={`${
                partCode ? 'mt-0.5' : 'mt-1.5'
              } px-0.5 text-[10px] md:text-[12px] leading-[1.4] text-slate-500 truncate tabular-nums`}
            >
              {durationText || `${item.year} · ${item.genre}`}
            </p>
          </>
        ) : (
          <>
            <h3 className="mt-1.5 px-0.5 text-[12px] md:text-[14px] font-semibold leading-[1.4] text-slate-900 truncate group-hover:text-[#ea580c] transition-colors uppercase">
              {item.title}
            </h3>
            <p className="mt-0.5 px-0.5 text-[10px] md:text-[12px] leading-[1.4] text-slate-500 truncate tabular-nums">
              {durationText ? `${item.year} · ${durationText}` : `${item.year} · ${item.genre}`}
            </p>
          </>
        )}
      </button>
    );
  };

  const trimmedCallPhone = (
    homeSections.showCallStrip
      ? homeSections.callStripPhone || DEFAULT_HOME_SECTIONS.callStripPhone || '0783018655'
      : ''
  ).trim();
  const telHref = trimmedCallPhone.replace(/[^+\d]/g, '');

  const customCallImage = (homeSections.callStripImageUrl || '').trim();
  const hasCustomCallImage =
    Boolean(customCallImage) &&
    customCallImage !== DEFAULT_HOME_SECTIONS.callStripImageUrl &&
    !callStripImgFailed;

  useEffect(() => {
    setCallStripImgFailed(false);
  }, [customCallImage]);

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
        />
      )}

      {isHomeTab && !activeLabel && !isEmptyCatalog && homeSections.showProducerStrip && (
        <ProducerCreditStrip contacts={footerContacts} />
      )}

      {isHomeTab && !activeLabel && !isEmptyCatalog && homeSections.showCallStrip && (telHref || hasCustomCallImage) && (
        <div className="flex justify-center px-4 pt-4 pb-1 sm:px-6 sm:pt-5 sm:pb-2">
          {hasCustomCallImage ? (
            <a
              href={telHref ? `tel:${telHref}` : '#'}
              aria-label={homeSections.callStripAlt || `Call Us Now on ${trimmedCallPhone}`}
              title={trimmedCallPhone ? `CALL US NOW! · ${trimmedCallPhone}` : homeSections.callStripAlt}
              className="inline-flex max-w-full items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
            >
              <img
                src={customCallImage}
                alt={homeSections.callStripAlt || `Call ${trimmedCallPhone}`}
                onError={() => setCallStripImgFailed(true)}
                className="h-11 sm:h-12 w-auto max-w-full object-contain rounded-full shadow-sm"
              />
            </a>
          ) : (
            <a
              href={`tel:${telHref}`}
              aria-label={`Call Us Now on ${trimmedCallPhone}`}
              title={`CALL US NOW! · ${trimmedCallPhone}`}
              className="group/call relative inline-flex max-w-full min-h-[44px] h-11 sm:h-12 items-center gap-2.5 sm:gap-3 rounded-full border border-[#6be0fa]/70 bg-[#1ebce3] hover:bg-[#15a6cb] pl-4 pr-1.5 sm:pl-6 sm:pr-1.5 text-white shadow-[0_8px_20px_-4px_rgba(30,188,227,0.45)] transition-colors duration-150 motion-reduce:transition-none active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ebce3] focus-visible:ring-offset-2 focus-visible:ring-offset-white"
            >
              <span className="flex min-w-0 items-center gap-1.5 text-[11px] min-[400px]:text-xs sm:text-sm font-extrabold uppercase tracking-[0.04em] whitespace-nowrap [text-shadow:0_1px_2px_rgba(8,51,68,0.25)]">
                <span>CALL US NOW!</span>
                <span aria-hidden="true" className="text-white/75">
                  ·
                </span>
                <span className="truncate tabular-nums">{trimmedCallPhone}</span>
              </span>
              <span className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full bg-[#f1f5f9] text-[#1ebce3] transition-colors duration-150 group-hover/call:bg-white group-hover/call:text-[#15a6cb] shadow-sm">
                <Phone
                  className="h-4 w-4 sm:h-[18px] sm:w-[18px] fill-current"
                  aria-hidden="true"
                />
              </span>
            </a>
          )}
        </div>
      )}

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
              <p className="text-xs sm:text-sm font-medium text-slate-600">{activeLabel}</p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="min-h-[44px] px-2 text-xs font-semibold text-[#ea580c] hover:text-[#c2410c] transition-colors"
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
            <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-[#ea580c] mb-4">
              {showDownloadedOnly ? (
                <Download className="w-6 h-6 text-[#ea580c]" />
              ) : (
                <Film className="w-6 h-6 text-slate-400" />
              )}
            </div>
            <h2 className="text-base font-semibold text-slate-900">
              {showDownloadedOnly ? 'No downloaded movies yet' : 'No titles found'}
            </h2>
            <p className="text-xs text-slate-600 mt-1 max-w-xs">
              {showDownloadedOnly
                ? 'Open any unlocked movie and tap Download to save the video file to your device.'
                : 'Try a different title, actor, or genre filter to browse the catalog.'}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              {showDownloadedOnly && onToggleDownloadedOnly ? (
                <button
                  type="button"
                  onClick={() => onToggleDownloadedOnly(false)}
                  className="h-11 px-4 rounded-full bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors"
                >
                  <Film className="w-3.5 h-3.5" />
                  <span>Browse all movies</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="h-11 px-4 rounded-full bg-slate-100 hover:bg-slate-200 border border-slate-200 text-xs font-medium text-slate-800 inline-flex items-center gap-1.5 transition-colors"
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
                            <p className="mb-1 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.22em] text-brand">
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

                  <div className="mx-4 border-t border-slate-200 sm:mx-6" />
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
                    <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.22em] text-brand">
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
            <p className="text-xs sm:text-sm font-medium text-slate-600">{activeLabel}</p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onResetFilters}
                className="min-h-[44px] px-2 text-xs font-semibold text-[#ea580c] hover:text-[#c2410c] transition-colors"
              >
                Clear filter
              </button>
            </div>
          </div>
          {showDownloadFilter && renderDownloadFilterPills()}
        </div>
      )}

      {isLiveTvTab && (
        <div className="mx-auto max-w-7xl px-4 pb-4 sm:px-6 space-y-2.5">
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5" role="tablist" aria-label="Filter Live TV by network">
            {([
              { id: 'All', label: 'All Live Networks' },
              { id: 'StarTimes', label: 'StarTimes Live' },
              { id: 'DStv', label: 'DStv Live' },
            ] as const).map((net) => {
              const active = selectedLiveNetwork === net.id;
              const count = liveNetworkCounts[net.id];
              return (
                <button
                  key={net.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setSelectedLiveNetwork(net.id);
                    setSelectedLiveCategory('All');
                  }}
                  className={`h-9 shrink-0 rounded-full border px-3.5 text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
                    active
                      ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:text-slate-900'
                  }`}
                >
                  <span>{net.label}</span>
                  <span className={`tabular-nums text-[10px] ${active ? 'text-white/80' : 'text-slate-400'}`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {DSTV_LIVE_TV_CATEGORIES.map((category) => {
              const count = liveCategoryCounts.get(category) ?? 0;
              if (category !== 'All' && count === 0) return null;
              const active = selectedLiveCategory === category;
              return (
                <button
                  key={category}
                  type="button"
                  onClick={() => setSelectedLiveCategory(category)}
                  className={`h-9 shrink-0 rounded-full border px-3.5 text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
                    active
                      ? 'border-brand bg-brand text-white shadow-sm'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'
                  }`}
                >
                  {category === 'All' && <Radio className={`w-3.5 h-3.5 ${active ? 'text-white' : 'text-brand'}`} aria-hidden="true" />}
                  <span>{category === 'All' ? 'All Live Channels' : category}</span>
                  <span className={`tabular-nums text-[10px] ${active ? 'text-white/85' : 'text-slate-400'}`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {isLiveTvTab && gridItems.length === 0 ? (
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 text-center">
          <p className="text-sm text-slate-600">No live channels match this category filter.</p>
          <button
            type="button"
            onClick={() => {
              setSelectedLiveNetwork('All');
              setSelectedLiveCategory('All');
            }}
            className="mt-3 h-10 px-4 rounded-full bg-slate-100 hover:bg-slate-200 border border-slate-200 text-xs font-medium text-slate-800 inline-flex items-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Show all live channels</span>
          </button>
        </div>
      ) : (
        <div
          className={
            isLiveTvTab
              ? 'mx-auto grid max-w-7xl grid-cols-3 gap-x-3 gap-y-5 px-4 sm:grid-cols-4 sm:gap-4 sm:px-6 md:grid-cols-5 lg:grid-cols-6'
              : 'mx-auto grid max-w-7xl grid-cols-3 items-start gap-2.5 px-4 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 lg:gap-4 sm:px-6'
          }
        >
          {gridItems.map((item) => {
            const isLiveTv = item.type === 'live-tv';
            const isVideoTitle = !isLiveTv;
            const durationText = getDisplayDuration(item, resolvedDurations);
            const posterLabel = item.title;
            const isRecentUpload =
              isVideoTitle &&
              Boolean(item.createdAtMs && mountNowMs - item.createdAtMs < 48 * 3600 * 1000);
            const episodeCount =
              isVideoTitle && item.type === 'series' && item.episodes ? item.episodes.length : 0;

            const isItemDownloaded = isVideoTitle && downloadSet.has(item.id);

            return (
              <div key={item.id} className="relative min-w-0 w-full flex flex-col">
                <button
                  type="button"
                  onClick={() => onSelectItem(item)}
                  aria-label={
                    isVideoTitle
                      ? `${item.title} · ${durationText || `${item.year} · ${item.genre}`}`
                      : undefined
                  }
                  className={
                    isVideoTitle
                      ? 'group min-w-0 w-full flex flex-col items-center text-center focus:outline-none'
                      : 'group min-w-0 w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c] rounded-lg'
                  }
                >
                  <div
                    className={
                      isVideoTitle
                        ? 'relative w-full aspect-[2/3] overflow-hidden rounded-lg bg-slate-100 border border-slate-200/80 transition-all duration-200 group-hover:scale-105 group-hover:border-brand group-focus-visible:border-brand group-active:scale-[0.98]'
                        : 'relative w-full overflow-hidden rounded-lg bg-slate-100 ring-1 ring-slate-200/90 shadow-sm'
                    }
                  >
                    <ResilientPosterImage
                      src={item.poster}
                      alt={posterLabel}
                      loading="lazy"
                      className={
                        isVideoTitle
                          ? 'w-full h-full object-cover'
                          : 'w-full h-auto object-cover transition-transform duration-200 ease-out group-hover:scale-[1.04] group-active:scale-[0.98]'
                      }
                      fallback={
                        <div className="w-full h-full flex flex-col items-center justify-center p-2 text-center bg-gradient-to-b from-slate-100 to-slate-200">
                          <Film className="w-5 h-5 text-slate-400 mb-1.5" aria-hidden="true" />
                          <span
                            className={`text-[10px] font-semibold text-slate-700 break-words tabular-nums ${
                              isVideoTitle ? '' : 'line-clamp-2 uppercase'
                            }`}
                          >
                            {item.title}
                          </span>
                        </div>
                      }
                    />
                    {isVideoTitle && (
                      <>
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
                          <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-brand text-white text-[8px] font-bold uppercase tracking-wide shadow-sm">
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
                          <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-brand/95 text-white text-[9px] font-bold tabular-nums shadow border border-white/20 backdrop-blur-sm">
                            {episodeCount} ep
                          </span>
                        )}
                      </>
                    )}
                    {isLiveTv && (
                      item.streamUrl ? (
                        <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-full bg-brand px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white shadow">
                          <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                          Live
                        </span>
                      ) : (
                        <span className="absolute left-1.5 top-1.5 inline-flex items-center rounded-full bg-slate-900/85 border border-white/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white shadow">
                          DStv
                        </span>
                      )
                    )}
                    {isLiveTv && <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors" />}
                  </div>

                  {isVideoTitle ? (
                    <h3 className="mt-1.5 w-full px-0.5 text-center text-[10.5px] sm:text-xs font-bold leading-tight text-foreground line-clamp-2 group-hover:text-brand transition-colors">
                      {item.title}
                    </h3>
                  ) : (
                    <div className="mt-1.5 w-full px-0.5">
                      <h3 className="text-[12px] sm:text-[13.5px] font-semibold leading-[1.3] tracking-tight text-foreground truncate group-hover:text-brand transition-colors uppercase">
                        {item.title}
                      </h3>
                      <p className="text-[10.5px] sm:text-[11.5px] leading-tight text-slate-500 tabular-nums mt-0.5 truncate">
                        {item.duration.startsWith('DStv') || item.duration.startsWith('StarTimes')
                          ? `${item.duration} · ${item.genre}`
                          : `Free · ${item.duration}`}
                      </p>
                    </div>
                  )}
                </button>

                {showDownloadedOnly && isItemDownloaded && onRemoveDownload && (
                  <button
                    type="button"
                    onClick={() => onRemoveDownload(item.id)}
                    aria-label={`Remove ${item.title} from downloads`}
                    className="mt-1.5 mx-auto h-7 px-2.5 rounded-full border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 text-[10px] font-medium text-slate-600 inline-flex items-center gap-1 transition-colors"
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                    <span>Remove</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
        </>
      )}
    </main>
  );
}

