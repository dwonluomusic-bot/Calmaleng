import { useEffect, useMemo, useState } from 'react';
import { Film, Music, Radio, RotateCcw, Sparkles, Upload } from 'lucide-react';
import { CatalogItem, DSTV_LIVE_TV_CATEGORIES } from '../data/catalog';
import { FeaturedHero } from './FeaturedHero';
import { FeaturedContactAd } from './FeaturedContactAd';
import { getDisplayDuration } from '../hooks/useResolvedDurations';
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
  isSplashAdOpen = false,
}: PosterGridProps) {
  const [selectedLiveCategory, setSelectedLiveCategory] = useState<string>('All');

  useEffect(() => {
    if (!isLiveTvTab) {
      setSelectedLiveCategory('All');
    }
  }, [isLiveTvTab]);

  const liveCategoryCounts = useMemo(() => {
    if (!isLiveTvTab) return new Map<string, number>();
    const counts = new Map<string, number>();
    counts.set('All', items.length);
    for (const item of items) {
      counts.set(item.genre, (counts.get(item.genre) ?? 0) + 1);
    }
    return counts;
  }, [isLiveTvTab, items]);

  const displayedItems = useMemo(() => {
    if (!isLiveTvTab || selectedLiveCategory === 'All') return items;
    return items.filter((item) => item.genre === selectedLiveCategory);
  }, [isLiveTvTab, selectedLiveCategory, items]);
  if (items.length === 0) {
    return (
      <div className="flex-1 w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 pt-16 sm:pt-24 pb-[calc(96px+env(safe-area-inset-bottom))] flex flex-col items-center justify-center text-center">
        <div className="w-12 h-12 rounded-2xl bg-[#161e2c] border border-[#242e42] flex items-center justify-center text-[#ef4444] mb-4">
          {isMusicTab ? <Music className="w-6 h-6" /> : <Film className="w-6 h-6 text-[#7c869a]" />}
        </div>
        <h2 className="text-base font-semibold text-white">
          {isMusicTab ? 'No songs uploaded yet' : 'No titles found'}
        </h2>
        <p className="text-xs text-[#6d778a] mt-1 max-w-xs">
          {isMusicTab
            ? 'Upload audio songs for free listening and downloading across the catalog.'
            : 'Try a different title, actor, or genre filter to browse the catalog.'}
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {isMusicTab && onUploadMusic && (
            <button
              type="button"
              onClick={onUploadMusic}
              className="h-11 px-5 rounded-full bg-gradient-to-b from-[#ef4444] to-[#dc2626] text-[#06120d] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Upload Song</span>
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
      {activeLabel && (
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 pt-4 pb-3 sm:px-6">
          <p className="text-xs sm:text-sm font-medium text-[#8e98ad]">{activeLabel}</p>
          <div className="flex items-center gap-2">
            {isMusicTab && onUploadMusic && (
              <button
                type="button"
                onClick={onUploadMusic}
                className="h-9 px-3.5 rounded-full bg-[#381519] hover:bg-[#184034] border border-[#ef4444]/40 text-xs font-semibold text-[#ef4444] inline-flex items-center gap-1.5 transition-colors"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Upload Song</span>
              </button>
            )}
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
      ) : (
      <div
        className={
          isLiveTvTab || isMusicTab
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
              className={
                isVideoTitle
                  ? 'group min-w-0 w-full text-left rounded-[6px] transition-transform duration-150 active:scale-[0.95] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ef4444]'
                  : 'group text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ef4444] rounded-lg'
              }
            >
              <div
                className={
                  isVideoTitle
                    ? 'relative w-full aspect-[2/3] overflow-hidden rounded-[6px] bg-[#161e2c] ring-1 ring-white/10 shadow-[0_8px_18px_-8px_rgba(0,0,0,0.65)]'
                    : 'relative w-full overflow-hidden rounded-lg bg-[#161e2c]'
                }
              >
                <ResilientPosterImage
                  src={item.poster}
                  alt={posterLabel}
                  loading="lazy"
                  className={
                    isVideoTitle
                      ? 'w-full h-full object-cover transition-transform duration-150 ease-out group-hover:scale-[1.03]'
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
                {isMusic && (
                  <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-full bg-[#381519]/95 border border-[#ef4444]/40 px-2 py-0.5 text-[10px] font-semibold text-[#ef4444] shadow">
                    Audio
                  </span>
                )}
                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/15 transition-colors" />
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
                      className={`text-[11.5px] sm:text-[13px] font-semibold leading-[1.25] tracking-tight text-white truncate group-hover:text-[#ef4444] transition-colors ${
                        isMusic ? '' : 'uppercase'
                      }`}
                    >
                      {item.title}
                    </h3>
                    <p className="text-[10px] sm:text-[11px] leading-tight text-[#566176] tabular-nums mt-0.5 truncate">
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

