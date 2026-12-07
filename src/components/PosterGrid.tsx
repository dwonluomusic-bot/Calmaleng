import { useEffect, useMemo, useState } from 'react';
import { Film, Music, Play, Radio, RotateCcw, Search, Sparkles, Upload, X } from 'lucide-react';
import { CatalogItem, DSTV_LIVE_TV_CATEGORIES, KAMPALA_TOP_ARTISTS } from '../data/catalog';
import { FeaturedHero } from './FeaturedHero';
import { FeaturedContactAd } from './FeaturedContactAd';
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
  isMusicTab?: boolean;
  isLiveTvTab?: boolean;
  activeLabel?: string;
  searchQuery?: string;
  onSearchChange?: (value: string) => void;
  isSplashAdOpen?: boolean;
}

export function PosterGrid({
  items,
  resolvedDurations,
  onSelectItem,
  onResetFilters,
  onUploadMusic,
  isMusicTab = false,
  isLiveTvTab = false,
  activeLabel,
  searchQuery = '',
  onSearchChange,
  isSplashAdOpen = false,
}: PosterGridProps) {
  const [selectedLiveCategory, setSelectedLiveCategory] = useState<string>('All');
  const [selectedArtist, setSelectedArtist] = useState<string>('All');

  useEffect(() => {
    if (!isLiveTvTab) {
      setSelectedLiveCategory('All');
    }
  }, [isLiveTvTab]);

  useEffect(() => {
    if (!isMusicTab) {
      setSelectedArtist('All');
    }
  }, [isMusicTab]);

  const liveCategoryCounts = useMemo(() => {
    if (!isLiveTvTab) return new Map<string, number>();
    const counts = new Map<string, number>();
    counts.set('All', items.length);
    for (const item of items) {
      counts.set(item.genre, (counts.get(item.genre) ?? 0) + 1);
    }
    return counts;
  }, [isLiveTvTab, items]);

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
    if (isLiveTvTab && selectedLiveCategory !== 'All') {
      return items.filter((item) => item.genre === selectedLiveCategory);
    }
    if (isMusicTab && selectedArtist !== 'All') {
      return items.filter((item) => {
        const artistName = (item.artist || item.cast[0] || '').trim().toLowerCase();
        return artistName === selectedArtist.toLowerCase();
      });
    }
    return items;
  }, [isLiveTvTab, selectedLiveCategory, isMusicTab, selectedArtist, items]);

  const hasMusicSearch = isMusicTab && Boolean(searchQuery.trim());

  if (items.length === 0 && !hasMusicSearch) {
    return (
      <div className="flex-1 w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 pt-16 sm:pt-24 pb-[calc(96px+env(safe-area-inset-bottom))] flex flex-col items-center justify-center text-center">
        <div className="w-12 h-12 rounded-2xl bg-[#161e2c] border border-[#242e42] flex items-center justify-center text-[#ef4444] mb-4">
          {isMusicTab ? <Music className="w-6 h-6" /> : <Film className="w-6 h-6 text-[#7c869a]" />}
        </div>
        <h2 className="text-base font-semibold text-white">
          {isMusicTab ? 'No music videos available yet' : 'No titles found'}
        </h2>
        <p className="text-xs text-[#6d778a] mt-1 max-w-xs">
          {isMusicTab
            ? 'Browse Ugandan music videos or upload tracks to build the Kampala music video collection.'
            : 'Try a different title, actor, or genre filter to browse the catalog.'}
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {isMusicTab && onUploadMusic && (
            <button
              type="button"
              onClick={onUploadMusic}
              className="h-11 px-5 rounded-full bg-gradient-to-b from-[#ef4444] to-[#dc2626] text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Upload Music Video</span>
            </button>
          )}
          <button
            type="button"
            onClick={onResetFilters}
            className="h-11 px-4 rounded-full bg-[#1a2232] hover:bg-[#232d42] border border-[#2f3541] text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Show all titles</span>
          </button>
        </div>
      </div>
    );
  }

  const videoItems = displayedItems.filter((item) => item.type === 'movie' || item.type === 'series');
  const homeSpotlightItems = videoItems.length > 0 ? videoItems : displayedItems;
  const gridItems = !activeLabel && videoItems.length > 0 ? videoItems : displayedItems;

  return (
    <main className="flex-1 w-full max-w-[1600px] mx-auto pb-[calc(84px+env(safe-area-inset-bottom))]">
      {!activeLabel && (
        <>
          <FeaturedHero
            items={homeSpotlightItems.slice(0, 5)}
            resolvedDurations={resolvedDurations}
            onSelectItem={onSelectItem}
          />
          <FeaturedContactAd paused={isSplashAdOpen} />
          <section className="px-4 pb-6 sm:px-6" aria-labelledby="latest-heading">
            <div className="mx-auto max-w-7xl">
              <div className="mb-4 flex items-end justify-between">
                <div>
                  <p className="mb-1 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.22em] text-brand"><Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Fresh picks</p>
                  <h2 id="latest-heading" className="font-display text-xl font-bold text-foreground sm:text-2xl">Latest Movies</h2>
                </div>
                <span className="pb-1 text-xs font-semibold uppercase tracking-widest text-muted">{homeSpotlightItems.length} titles</span>
              </div>
              <div className="-mx-4 flex snap-x gap-2 lg:gap-3 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6">
                {homeSpotlightItems.slice(0, 8).map((item) => {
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
                      key={item.id}
                      type="button"
                      onClick={() => onSelectItem(item)}
                      aria-label={
                        isVideoTitle
                          ? `${partCode ? `${partCode} · ` : ''}${durationText || `${item.year} · ${item.genre}`}`
                          : undefined
                      }
                      className="group w-[124px] sm:w-[152px] shrink-0 snap-start text-left rounded-[6px] transition-transform duration-150 active:scale-[0.95] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ef4444]"
                    >
                      <div className="relative w-full aspect-[2/3] overflow-hidden rounded-[6px] bg-[#161e2c] ring-1 ring-white/10 shadow-[0_8px_18px_-8px_rgba(0,0,0,0.65)]">
                        <ResilientPosterImage
                          src={item.poster}
                          alt={posterLabel}
                          loading="lazy"
                          className="w-full h-full object-cover transition-transform duration-150 ease-out group-hover:scale-[1.03]"
                          fallback={
                            <div className="w-full h-full flex flex-col items-center justify-center p-2 text-center bg-gradient-to-b from-[#1a2436] to-[#101721]">
                              <Film className="w-5 h-5 text-[#6d778a] mb-1.5" aria-hidden="true" />
                              <span className="text-[10px] font-semibold text-[#9aa5ba] line-clamp-2 uppercase tabular-nums">
                                {isVideoTitle ? partCode || item.genre : item.title}
                              </span>
                            </div>
                          }
                        />
                      </div>
                      {isVideoTitle ? (
                        <>
                          {partCode && (
                            <p className="mt-1.5 px-0.5 text-[12px] md:text-[14px] font-semibold leading-[1.4] text-white tabular-nums truncate group-hover:text-[#ef4444] transition-colors">
                              {partCode}
                            </p>
                          )}
                          <p
                            className={`${
                              partCode ? 'mt-0.5' : 'mt-1.5'
                            } px-0.5 text-[10px] md:text-[12px] leading-[1.4] text-[#8e98ad] truncate tabular-nums`}
                          >
                            {durationText || `${item.year} · ${item.genre}`}
                          </p>
                        </>
                      ) : (
                        <>
                          <h3
                            className={`mt-1.5 px-0.5 text-[12px] md:text-[14px] font-semibold leading-[1.4] text-white truncate group-hover:text-[#ef4444] transition-colors ${
                              isMusic ? '' : 'uppercase'
                            }`}
                          >
                            {item.title}
                          </h3>
                          <p className="mt-0.5 px-0.5 text-[10px] md:text-[12px] leading-[1.4] text-[#8e98ad] truncate tabular-nums">
                            {durationText ? `${item.year} · ${durationText}` : `${item.year} · ${item.genre}`}
                          </p>
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          <div className="mx-4 border-t border-foreground/10 sm:mx-6" />
          <div className="mx-auto max-w-7xl px-4 pb-4 pt-6 sm:px-6">
            <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.22em] text-brand">All content</p>
            <h2 className="font-display text-xl font-bold text-foreground sm:text-2xl">Movies &amp; series</h2>
          </div>
        </>
      )}

      {activeLabel && !isMusicTab && (
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 pt-4 pb-3 sm:px-6">
          <p className="text-xs sm:text-sm font-medium text-[#8e98ad]">{activeLabel}</p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onResetFilters}
              className="min-h-[44px] px-2 text-xs font-medium text-[#ef4444] hover:text-[#fca86b] transition-colors"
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
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#ef4444]">
                Kampala · Uganda · Free Watch
              </p>
              <h1 className="font-display text-lg sm:text-2xl font-bold text-white tracking-tight">
                Ugandan Music Videos
                <span className="ml-2 text-xs sm:text-sm font-medium text-[#8e98ad] tabular-nums">
                  ({gridItems.length})
                </span>
              </h1>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              {onSearchChange && (
                <label className="relative flex-1 sm:w-64 md:w-72 flex items-center">
                  <Search
                    className="w-4 h-4 text-[#6d778a] absolute left-3.5 pointer-events-none shrink-0"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => onSearchChange(e.target.value)}
                    placeholder="Search artist or song..."
                    aria-label="Search Ugandan music videos"
                    className="w-full h-10 pl-10 pr-9 rounded-full bg-[#0e151f] border border-[#242e42] text-xs sm:text-sm text-white placeholder-[#6d778a] focus:outline-none focus:border-[#ef4444]"
                  />
                  {searchQuery.trim() && (
                    <button
                      type="button"
                      onClick={() => onSearchChange('')}
                      aria-label="Clear music video search"
                      className="absolute right-1.5 p-1.5 text-[#6d778a] hover:text-white rounded-full"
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
                  className="h-10 px-3.5 rounded-full bg-[#381519] hover:bg-[#4c1c22] border border-[#ef4444]/40 text-xs font-semibold text-[#fca5a5] inline-flex items-center gap-1.5 shrink-0 transition-colors"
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
                      ? 'border-[#ef4444] bg-[#381519] text-white'
                      : 'border-[#242e42] bg-[#131925] text-[#9aa5ba] hover:border-[#3b4761] hover:text-white'
                  }`}
                >
                  {artist === 'All' && <Music className="w-3.5 h-3.5 text-[#ef4444]" aria-hidden="true" />}
                  <span>{artist === 'All' ? 'All Artists' : artist}</span>
                  <span className={`tabular-nums text-[10px] ${active ? 'text-[#fca5a5]' : 'text-[#6d778a]'}`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {isLiveTvTab && (
        <div className="mx-auto max-w-7xl px-4 pb-4 sm:px-6">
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
                  className={`h-9 shrink-0 rounded-full border px-3.5 text-xs font-semibold transition-colors inline-flex items-center gap-1.5 ${
                    active
                      ? 'border-[#ef4444] bg-[#381519] text-white'
                      : 'border-[#242e42] bg-[#131925] text-[#9aa5ba] hover:border-[#3b4761] hover:text-white'
                  }`}
                >
                  {category === 'All' && <Radio className="w-3.5 h-3.5 text-[#ef4444]" aria-hidden="true" />}
                  <span>{category === 'All' ? 'All Live Channels' : category}</span>
                  <span className={`tabular-nums text-[10px] ${active ? 'text-[#fca5a5]' : 'text-[#6d778a]'}`}>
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
          <p className="text-sm text-[#9aa5ba]">No live channels match this category filter.</p>
          <button
            type="button"
            onClick={() => setSelectedLiveCategory('All')}
            className="mt-3 h-10 px-4 rounded-full bg-[#1a2232] hover:bg-[#232d42] border border-[#2f3541] text-xs font-medium text-white inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Show all live channels</span>
          </button>
        </div>
      ) : isMusicTab && gridItems.length === 0 ? (
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 text-center">
          <p className="text-sm text-[#9aa5ba]">No Ugandan music videos match this artist or search filter.</p>
          <button
            type="button"
            onClick={() => {
              setSelectedArtist('All');
              onSearchChange?.('');
            }}
            className="mt-3 h-10 px-4 rounded-full bg-[#1a2232] hover:bg-[#232d42] border border-[#2f3541] text-xs font-medium text-white inline-flex items-center gap-1.5"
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
              : 'mx-auto grid max-w-7xl grid-cols-3 gap-2 px-4 sm:grid-cols-4 sm:px-6 md:grid-cols-5 lg:gap-3'
          }
        >
          {gridItems.map((item) => {
            const isMusic = item.type === 'music';
            const isLiveTv = item.type === 'live-tv';
            const isVideoTitle = !isMusic && !isLiveTv;
            const partCode = isVideoTitle ? getItemPartCode(item) : '';
            const durationText = getDisplayDuration(item, resolvedDurations);
            const musicStreamUrl = (item.streamUrl || item.downloadUrl || '').trim();
            const isAudioOnlyMusic = isMusic && isDirectAudioUrl(musicStreamUrl);
            const posterLabel = isVideoTitle
              ? partCode
                ? `${item.genre} ${partCode}`
                : `${item.genre} poster`
              : item.title;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectItem(item)}
                aria-label={
                  isVideoTitle
                    ? `${partCode ? `${partCode} · ` : ''}${durationText || `${item.year} · ${item.genre}`}`
                    : isMusic
                    ? `${item.title} by ${item.artist || item.cast[0] || 'Artist'}`
                    : undefined
                }
                className={
                  isVideoTitle
                    ? 'group min-w-0 w-full text-left rounded-[6px] transition-transform duration-150 active:scale-[0.95] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ef4444]'
                    : 'group min-w-0 w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ef4444] rounded-lg'
                }
              >
                <div
                  className={
                    isVideoTitle
                      ? 'relative w-full aspect-[2/3] overflow-hidden rounded-[6px] bg-[#161e2c] ring-1 ring-white/10 shadow-[0_8px_18px_-8px_rgba(0,0,0,0.65)]'
                      : isMusic
                      ? 'relative w-full aspect-video overflow-hidden rounded-lg bg-[#161e2c] ring-1 ring-white/10 shadow-[0_8px_18px_-8px_rgba(0,0,0,0.65)]'
                      : 'relative w-full overflow-hidden rounded-lg bg-[#161e2c]'
                  }
                >
                  <ResilientPosterImage
                    src={item.poster}
                    alt={posterLabel}
                    loading="lazy"
                    className={
                      isVideoTitle || isMusic
                        ? 'w-full h-full object-cover transition-transform duration-200 ease-out group-hover:scale-[1.04]'
                        : 'w-full h-auto object-cover transition-transform duration-200 ease-out group-hover:scale-[1.04] group-active:scale-[0.98]'
                    }
                    fallback={
                      <div className="w-full h-full flex flex-col items-center justify-center p-2 text-center bg-gradient-to-b from-[#1a2436] to-[#101721]">
                        {isMusic ? (
                          <Music className="w-5 h-5 text-[#ef4444] mb-1.5" aria-hidden="true" />
                        ) : (
                          <Film className="w-5 h-5 text-[#6d778a] mb-1.5" aria-hidden="true" />
                        )}
                        <span
                          className={`text-[10px] font-semibold text-[#9aa5ba] line-clamp-2 tabular-nums ${
                            isMusic ? '' : 'uppercase'
                          }`}
                        >
                          {isVideoTitle ? partCode || item.genre : item.title}
                        </span>
                      </div>
                    }
                  />
                  {isLiveTv && (
                    item.streamUrl ? (
                      <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-full bg-red-600/95 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white shadow">
                        <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                        Live
                      </span>
                    ) : (
                      <span className="absolute left-1.5 top-1.5 inline-flex items-center rounded-full bg-[#101721]/90 border border-white/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#cbd5e1] shadow">
                        DStv
                      </span>
                    )
                  )}
                  {isMusic && isAudioOnlyMusic && (
                    <span className="absolute left-1.5 top-1.5 inline-flex items-center rounded bg-[#101721]/90 border border-white/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#e2e8f0]">
                      Audio
                    </span>
                  )}
                  {isMusic && !isAudioOnlyMusic && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/0 group-hover:bg-black/30 transition-colors">
                      <span className="w-10 h-10 rounded-full bg-black/70 border border-white/20 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-lg">
                        <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
                      </span>
                    </div>
                  )}
                  {!isMusic && <div className="absolute inset-0 bg-black/0 group-hover:bg-black/15 transition-colors" />}
                </div>

                <div className="mt-1.5 px-0.5">
                  {isVideoTitle ? (
                    <>
                      {partCode && (
                        <p className="text-[12px] md:text-[14px] font-semibold leading-[1.4] text-white tabular-nums truncate group-hover:text-[#ef4444] transition-colors">
                          {partCode}
                        </p>
                      )}
                      <p
                        className={`${
                          partCode ? 'mt-0.5' : ''
                        } text-[10px] md:text-[12px] leading-[1.4] text-[#8e98ad] truncate tabular-nums`}
                      >
                        {durationText || `${item.year} · ${item.genre}`}
                      </p>
                    </>
                  ) : (
                    <>
                      <h3
                        className={`text-[12px] sm:text-[13.5px] font-semibold leading-[1.3] tracking-tight text-white truncate group-hover:text-[#ef4444] transition-colors ${
                          isMusic ? '' : 'uppercase'
                        }`}
                      >
                        {item.title}
                      </h3>
                      <p className="text-[10.5px] sm:text-[11.5px] leading-tight text-[#8e98ad] tabular-nums mt-0.5 truncate">
                        {isLiveTv
                          ? item.duration.startsWith('DStv')
                            ? `${item.duration} · ${item.genre}`
                            : `Free · ${item.duration}`
                          : `${item.artist || item.cast[0] || 'Artist'}${durationText ? ` · ${durationText}` : ''} · ${item.year}`}
                      </p>
                    </>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </main>
  );
}

