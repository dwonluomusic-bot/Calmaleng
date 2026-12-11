import { useEffect, useMemo, useState } from 'react';
import { Film, Music, Phone, Play, Radio, RotateCcw, Search, Sparkles, Star, Upload, X } from 'lucide-react';
import { CatalogItem, DSTV_LIVE_TV_CATEGORIES, KAMPALA_TOP_ARTISTS } from '../data/catalog';
import { FeaturedHero } from './FeaturedHero';
import { getDisplayDuration } from '../hooks/useResolvedDurations';
import { isDirectAudioUrl } from '../utils/mediaDuration';
import { getItemPartCode, isVideoCatalogType } from '../utils/mediaPart';
import { ResilientPosterImage } from './ResilientPosterImage';

interface PosterGridProps {
  items: CatalogItem[];
  resolvedDurations?: Record<string, string>;
  onSelectItem: (item: CatalogItem) => void;
  onResetFilters: () => void;
  onUploadMusic?: () => void;
  isHomeTab?: boolean;
  isMusicTab?: boolean;
  isLiveTvTab?: boolean;
  hasFooter?: boolean;
  activeLabel?: string;
  searchQuery?: string;
  onSearchChange?: (value: string) => void;
}

export function PosterGrid({
  items,
  resolvedDurations,
  onSelectItem,
  onResetFilters,
  onUploadMusic,
  isHomeTab = false,
  isMusicTab = false,
  isLiveTvTab = false,
  hasFooter = false,
  activeLabel,
  searchQuery = '',
  onSearchChange,
}: PosterGridProps) {
  const [selectedLiveCategory, setSelectedLiveCategory] = useState<string>('All');
  const [selectedLiveNetwork, setSelectedLiveNetwork] = useState<'All' | 'StarTimes' | 'DStv'>('All');
  const [selectedArtist, setSelectedArtist] = useState<string>('All');
  const [mountNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!isLiveTvTab) {
      setSelectedLiveCategory('All');
      setSelectedLiveNetwork('All');
    }
  }, [isLiveTvTab]);

  useEffect(() => {
    if (!isMusicTab) {
      setSelectedArtist('All');
    }
  }, [isMusicTab]);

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

  const musicArtistData = useMemo(() => {
    if (!isMusicTab) {
      return {
        artists: [] as string[],
        counts: new Map<string, number>(),
      };
    }
    const counts = new Map<string, number>();
    counts.set('All', items.length);
    const dynamicArtists: string[] = [];
    const baseSet = new Set<string>(KAMPALA_TOP_ARTISTS);

    for (const item of items) {
      const artistName = (item.artist || item.cast[0] || '').trim();
      if (!artistName) continue;
      counts.set(artistName, (counts.get(artistName) ?? 0) + 1);
      if (!baseSet.has(artistName) && !dynamicArtists.includes(artistName)) {
        dynamicArtists.push(artistName);
      }
    }

    return {
      artists: [...KAMPALA_TOP_ARTISTS, ...dynamicArtists],
      counts,
    };
  }, [isMusicTab, items]);

  const displayedItems = useMemo(() => {
    if (isLiveTvTab) {
      if (selectedLiveCategory !== 'All') {
        return liveNetworkItems.filter((item) => item.genre === selectedLiveCategory);
      }
      return liveNetworkItems;
    }
    if (isMusicTab && selectedArtist !== 'All') {
      return items.filter((item) => {
        const artistName = (item.artist || item.cast[0] || '').trim().toLowerCase();
        return artistName === selectedArtist.toLowerCase();
      });
    }
    return items;
  }, [isLiveTvTab, selectedLiveCategory, liveNetworkItems, isMusicTab, selectedArtist, items]);

  const hasMusicSearch = isMusicTab && Boolean(searchQuery.trim());
  const isEmptyCatalog = items.length === 0 && !hasMusicSearch;

  const videoItems = displayedItems.filter((item) => item.type === 'movie' || item.type === 'series');
  const homeSpotlightItems = videoItems.length > 0 ? videoItems : displayedItems;
  const latestMovies = homeSpotlightItems.slice(0, 8);
  const shouldAutoScrollLatest = latestMovies.length > 1;
  const latestRepeatCount = shouldAutoScrollLatest
    ? Math.max(1, Math.ceil(8 / latestMovies.length))
    : 1;
  const gridItems = !activeLabel && videoItems.length > 0 ? videoItems : displayedItems;

  const renderLatestCard = (item: CatalogItem, key: string, isClone = false) => {
    const durationText = getDisplayDuration(item, resolvedDurations);
    const isMusic = item.type === 'music';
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
        className={`group w-[124px] sm:w-[152px] shrink-0 text-left rounded-[6px] transition-transform duration-150 active:scale-[0.95] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c] ${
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
            <h3
              className={`mt-1.5 px-0.5 text-[12px] md:text-[14px] font-semibold leading-[1.4] text-slate-900 truncate group-hover:text-[#ea580c] transition-colors ${
                isMusic ? '' : 'uppercase'
              }`}
            >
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

  return (
    <main
      className={`flex-1 w-full max-w-[1600px] mx-auto ${
        hasFooter ? 'pb-10 sm:pb-14' : 'pb-[calc(84px+env(safe-area-inset-bottom))]'
      }`}
    >
      {!activeLabel && !isEmptyCatalog && (
        <FeaturedHero
          items={homeSpotlightItems}
          resolvedDurations={resolvedDurations}
          onSelectItem={onSelectItem}
        />
      )}

      {isHomeTab && !activeLabel && !isEmptyCatalog && (
        <div className="border-y border-white/10 bg-[#121216]">
          <div className="mx-auto flex max-w-7xl items-center justify-center px-4 py-2 sm:px-6 sm:py-2.5">
            <a
              href="tel:0783018655"
              aria-label="Call us on 0783018655"
              className="group inline-flex min-h-[44px] items-center justify-center gap-3 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c]"
            >
              <span className="text-sm sm:text-base font-semibold tracking-wide text-zinc-100 tabular-nums">
                0783018655
              </span>
              <span className="inline-flex h-10 sm:h-11 items-center gap-1.5 rounded-full bg-[#ea580c] px-4 text-xs sm:text-sm font-bold text-white shadow-sm shadow-[#ea580c]/30 transition-all group-hover:bg-[#c2410c] group-active:scale-95 whitespace-nowrap shrink-0">
                <Phone className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                <span>Call us</span>
              </span>
            </a>
          </div>
        </div>
      )}

      {isEmptyCatalog ? (
        <div className="w-full px-4 sm:px-6 lg:px-8 pt-16 sm:pt-24 pb-12 flex flex-col items-center justify-center text-center">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-[#ea580c] mb-4">
            {isMusicTab ? <Music className="w-6 h-6" /> : <Film className="w-6 h-6 text-slate-400" />}
          </div>
          <h2 className="text-base font-semibold text-slate-900">
            {isMusicTab ? 'No music videos available yet' : 'No titles found'}
          </h2>
          <p className="text-xs text-slate-600 mt-1 max-w-xs">
            {isMusicTab
              ? 'Browse Ugandan music videos or upload tracks to build the Kampala music video collection.'
              : 'Try a different title, actor, or genre filter to browse the catalog.'}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            {isMusicTab && onUploadMusic && (
              <button
                type="button"
                onClick={onUploadMusic}
                className="h-11 px-5 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm shadow-[#ea580c]/25 transition-colors"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Upload Music Video</span>
              </button>
            )}
            <button
              type="button"
              onClick={onResetFilters}
              className="h-11 px-4 rounded-full bg-slate-100 hover:bg-slate-200 border border-slate-200 text-xs font-medium text-slate-800 inline-flex items-center gap-1.5 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Show all titles</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {!activeLabel && (
            <>
              <section className="px-4 pt-5 pb-6 sm:px-6" aria-labelledby="latest-heading">
            <div className="mx-auto max-w-7xl">
              <div className="mb-4 flex items-end justify-between">
                <div>
                  <p className="mb-1 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.22em] text-brand"><Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Fresh picks</p>
                  <h2 id="latest-heading" className="font-display text-xl font-bold text-foreground sm:text-2xl">Latest Movies</h2>
                </div>
                <span className="pb-1 text-xs font-semibold uppercase tracking-widest text-muted">{homeSpotlightItems.length} titles</span>
              </div>
              {shouldAutoScrollLatest ? (
                <div className="latest-marquee-viewport relative -mx-4 overflow-hidden pb-2 sm:-mx-6">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-0 z-10 w-4 bg-gradient-to-r from-background to-transparent sm:w-8"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 right-0 z-10 w-4 bg-gradient-to-l from-background to-transparent sm:w-8"
                  />
                  <div className="animate-latest-marquee flex w-max items-start">
                    <div className="flex shrink-0 items-start gap-2 pr-2 lg:gap-3 lg:pr-3">
                      {Array.from({ length: latestRepeatCount }, (_, copyIndex) =>
                        latestMovies.map((item) =>
                          renderLatestCard(item, `latest-a-${copyIndex}-${item.id}`, copyIndex > 0)
                        )
                      )}
                    </div>
                    <div
                      className="latest-marquee-clone flex shrink-0 items-start gap-2 pr-2 lg:gap-3 lg:pr-3"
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
                <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6 lg:gap-3">
                  {latestMovies.map((item) => renderLatestCard(item, `latest-single-${item.id}`))}
                </div>
              )}
            </div>
          </section>

          <div className="mx-4 border-t border-slate-200 sm:mx-6" />
          <div className="mx-auto max-w-7xl px-4 pb-4 pt-6 sm:px-6">
            <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.22em] text-brand">All content</p>
            <h2 className="font-display text-xl font-bold text-foreground sm:text-2xl">Movies &amp; series</h2>
          </div>
        </>
      )}

      {activeLabel && !isMusicTab && (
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

      {isMusicTab && (
        <div className="mx-auto max-w-7xl px-4 pt-4 pb-4 sm:px-6 space-y-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#ea580c]">
                Kampala · Uganda · Free Watch
              </p>
              <h1 className="font-display text-lg sm:text-2xl font-bold text-slate-900 tracking-tight">
                Ugandan Music Videos
                <span className="ml-2 text-xs sm:text-sm font-medium text-slate-500 tabular-nums">
                  ({gridItems.length})
                </span>
              </h1>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              {onSearchChange && (
                <label className="relative flex-1 sm:w-64 md:w-72 flex items-center">
                  <Search
                    className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none shrink-0"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => onSearchChange(e.target.value)}
                    placeholder="Search artist or song..."
                    aria-label="Search Ugandan music videos"
                    className="w-full h-10 pl-10 pr-9 rounded-full bg-white border border-slate-200 text-xs sm:text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#ea580c] focus:ring-1 focus:ring-[#ea580c]/30"
                  />
                  {searchQuery.trim() && (
                    <button
                      type="button"
                      onClick={() => onSearchChange('')}
                      aria-label="Clear music video search"
                      className="absolute right-1.5 p-1.5 text-slate-400 hover:text-slate-700 rounded-full"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </label>
              )}

              {onUploadMusic && (
                <button
                  type="button"
                  onClick={onUploadMusic}
                  className="h-10 px-3.5 rounded-full bg-orange-50 hover:bg-orange-100 border border-orange-200 text-xs font-semibold text-[#ea580c] inline-flex items-center gap-1.5 shrink-0 transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Upload</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Filter music videos by Kampala artist">
            {musicArtistData.artists.map((artist) => {
              const count = musicArtistData.counts.get(artist) ?? 0;
              if (artist !== 'All' && count === 0 && !hasMusicSearch) return null;
              const active = selectedArtist === artist;
              return (
                <button
                  key={artist}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedArtist(artist)}
                  className={`h-9 shrink-0 rounded-full border px-3.5 text-xs font-semibold transition-colors inline-flex items-center gap-1.5 ${
                    active
                      ? 'border-[#ea580c] bg-[#ea580c] text-white shadow-sm'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'
                  }`}
                >
                  {artist === 'All' && <Music className={`w-3.5 h-3.5 ${active ? 'text-white' : 'text-[#ea580c]'}`} aria-hidden="true" />}
                  <span>{artist === 'All' ? 'All Artists' : artist}</span>
                  <span className={`tabular-nums text-[10px] ${active ? 'text-white/85' : 'text-slate-400'}`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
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
                      ? 'border-[#ea580c] bg-[#ea580c] text-white shadow-sm'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'
                  }`}
                >
                  {category === 'All' && <Radio className={`w-3.5 h-3.5 ${active ? 'text-white' : 'text-[#ea580c]'}`} aria-hidden="true" />}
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
      ) : isMusicTab && gridItems.length === 0 ? (
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 text-center">
          <p className="text-sm text-slate-600">No Ugandan music videos match this artist or search filter.</p>
          <button
            type="button"
            onClick={() => {
              setSelectedArtist('All');
              onSearchChange?.('');
            }}
            className="mt-3 h-10 px-4 rounded-full bg-slate-100 hover:bg-slate-200 border border-slate-200 text-xs font-medium text-slate-800 inline-flex items-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Show all music videos</span>
          </button>
        </div>
      ) : (
        <div
          className={
            isMusicTab
              ? 'mx-auto grid max-w-7xl grid-cols-2 gap-x-3 gap-y-5 px-4 sm:grid-cols-3 sm:gap-4 sm:px-6 lg:grid-cols-4'
              : isLiveTvTab
              ? 'mx-auto grid max-w-7xl grid-cols-3 gap-x-3 gap-y-5 px-4 sm:grid-cols-4 sm:gap-4 sm:px-6 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 2xl:grid-cols-8'
              : 'mx-auto grid max-w-7xl grid-cols-3 items-start gap-2 px-4 md:grid-cols-6 md:gap-2.5 lg:grid-cols-8 sm:px-6'
          }
        >
          {gridItems.map((item) => {
            const isMusic = item.type === 'music';
            const isLiveTv = item.type === 'live-tv';
            const isVideoTitle = !isMusic && !isLiveTv;
            const durationText = getDisplayDuration(item, resolvedDurations);
            const musicStreamUrl = (item.streamUrl || item.downloadUrl || '').trim();
            const isAudioOnlyMusic = isMusic && isDirectAudioUrl(musicStreamUrl);
            const posterLabel = item.title;
            const isRecentUpload =
              isVideoTitle &&
              Boolean(item.createdAtMs && mountNowMs - item.createdAtMs < 48 * 3600 * 1000);
            const episodeCount =
              isVideoTitle && item.type === 'series' && item.episodes ? item.episodes.length : 0;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectItem(item)}
                aria-label={
                  isVideoTitle
                    ? `${item.title} · ${durationText || `${item.year} · ${item.genre}`}`
                    : isMusic
                    ? `${item.title} by ${item.artist || item.cast[0] || 'Artist'}`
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
                      ? 'relative w-full aspect-[2/3] overflow-hidden rounded-lg bg-slate-100 border border-slate-200/80 transition-all duration-200 group-hover:scale-105 group-hover:border-[#ea580c] group-hover:shadow-[0_0_12px_rgba(234,88,12,0.38)] group-focus-visible:border-[#ea580c] group-focus-visible:shadow-[0_0_12px_rgba(234,88,12,0.38)] group-active:scale-[0.98]'
                      : isMusic
                      ? 'relative w-full aspect-video overflow-hidden rounded-lg bg-slate-100 ring-1 ring-slate-200/90 shadow-sm'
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
                        : isMusic
                        ? 'w-full h-full object-cover transition-transform duration-200 ease-out group-hover:scale-[1.04]'
                        : 'w-full h-auto object-cover transition-transform duration-200 ease-out group-hover:scale-[1.04] group-active:scale-[0.98]'
                    }
                    fallback={
                      <div className="w-full h-full flex flex-col items-center justify-center p-2 text-center bg-gradient-to-b from-slate-100 to-slate-200">
                        {isMusic ? (
                          <Music className="w-5 h-5 text-[#ea580c] mb-1.5" aria-hidden="true" />
                        ) : (
                          <Film className="w-5 h-5 text-slate-400 mb-1.5" aria-hidden="true" />
                        )}
                        <span
                          className={`text-[10px] font-semibold text-slate-700 break-words tabular-nums ${
                            isMusic || isVideoTitle ? '' : 'line-clamp-2 uppercase'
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
                        <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-[#ea580c] text-white text-[8px] font-bold uppercase tracking-wide shadow-[0_0_8px_rgba(234,88,12,0.55)]">
                          NEW
                        </span>
                      )}
                      {episodeCount > 0 && (
                        <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-[#ea580c]/95 text-white text-[9px] font-bold tabular-nums shadow border border-white/20 backdrop-blur-sm">
                          {episodeCount} ep
                        </span>
                      )}
                    </>
                  )}
                  {isLiveTv && (
                    item.streamUrl ? (
                      <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-full bg-[#ea580c] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white shadow">
                        <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                        Live
                      </span>
                    ) : (
                      <span className="absolute left-1.5 top-1.5 inline-flex items-center rounded-full bg-slate-900/85 border border-white/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white shadow">
                        DStv
                      </span>
                    )
                  )}
                  {isMusic && isAudioOnlyMusic && (
                    <span className="absolute left-1.5 top-1.5 inline-flex items-center rounded bg-slate-900/85 border border-white/15 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                      Audio
                    </span>
                  )}
                  {isMusic && !isAudioOnlyMusic && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/0 group-hover:bg-black/25 transition-colors">
                      <span className="w-10 h-10 rounded-full bg-[#ea580c] text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-lg">
                        <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
                      </span>
                    </div>
                  )}
                  {isLiveTv && <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors" />}
                </div>

                {isVideoTitle ? (
                  <h3 className="mt-1.5 w-full px-0.5 text-center text-[10px] md:text-[11px] font-bold leading-tight text-slate-900 line-clamp-2 group-hover:text-[#ea580c] transition-colors">
                    {item.title}
                  </h3>
                ) : (
                  <div className="mt-1.5 w-full px-0.5">
                    <h3
                      className={`text-[12px] sm:text-[13.5px] font-semibold leading-[1.3] tracking-tight text-slate-900 truncate group-hover:text-[#ea580c] transition-colors ${
                        isMusic ? '' : 'uppercase'
                      }`}
                    >
                      {item.title}
                    </h3>
                    <p className="text-[10.5px] sm:text-[11.5px] leading-tight text-slate-500 tabular-nums mt-0.5 truncate">
                      {isLiveTv
                        ? item.duration.startsWith('DStv') || item.duration.startsWith('StarTimes')
                          ? `${item.duration} · ${item.genre}`
                          : `Free · ${item.duration}`
                        : `${item.artist || item.cast[0] || 'Artist'}${durationText ? ` · ${durationText}` : ''} · ${item.year}`}
                    </p>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}
        </>
      )}
    </main>
  );
}

