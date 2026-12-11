import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Play } from 'lucide-react';
import type { CatalogItem } from '../data/catalog';
import { getDisplayDuration } from '../hooks/useResolvedDurations';
import { getItemPartCode, getSafeVideoSynopsis, isVideoCatalogType } from '../utils/mediaPart';
import { ResilientPosterImage } from './ResilientPosterImage';

interface FeaturedHeroProps {
  items: CatalogItem[];
  resolvedDurations?: Record<string, string>;
  autoRotateMs?: number;
  onSelectItem: (item: CatalogItem) => void;
}

export function FeaturedHero({
  items,
  resolvedDurations,
  autoRotateMs = 6000,
  onSelectItem,
}: FeaturedHeroProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const itemCount = items.length;
  const normalizedIndex = itemCount > 0 ? activeIndex % itemCount : 0;

  useEffect(() => {
    if (itemCount <= 1) return;
    const timer = window.setTimeout(() => {
      setActiveIndex((current) => (current + 1) % itemCount);
    }, autoRotateMs);
    return () => window.clearTimeout(timer);
  }, [normalizedIndex, itemCount, autoRotateMs]);

  if (itemCount === 0) return null;

  const item = items[normalizedIndex];
  const displayDuration = getDisplayDuration(item, resolvedDurations);
  const isVideoTitle = isVideoCatalogType(item.type);
  const partCode = getItemPartCode(item);
  const safeSynopsis = getSafeVideoSynopsis(item);
  const goTo = (direction: number) => {
    setActiveIndex((current) => (current + direction + itemCount) % itemCount);
  };

  const maxDots = 8;
  const dotWindowStart =
    itemCount <= maxDots
      ? 0
      : Math.min(Math.max(0, normalizedIndex - Math.floor(maxDots / 2)), itemCount - maxDots);
  const visibleDots = items.slice(dotWindowStart, dotWindowStart + maxDots);

  return (
    <section aria-label="Featured title" className="relative isolate overflow-hidden bg-[#09090b] text-white">
      <div className="absolute inset-0 -z-10">
        <ResilientPosterImage
          src={item.poster}
          alt=""
          ariaHidden
          className="h-full w-full object-cover opacity-50 blur-[2px]"
          fallback={
            <div className="h-full w-full bg-gradient-to-br from-[#1b120c] via-[#101014] to-[#09090b]" />
          }
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#09090b] via-[#09090b]/55 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#09090b]/85 via-[#09090b]/40 to-transparent" />
      </div>
      <div className="mx-auto flex min-h-[290px] max-w-7xl items-end px-4 pb-10 pt-8 sm:min-h-[370px] sm:px-6 sm:pb-12">
        <div className="max-w-xl">
          <p className="mb-3 flex items-center gap-2 text-xs font-bold tracking-[0.14em] text-[#f97316]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#f97316]" aria-hidden="true" /> Featured <span aria-hidden="true">·</span> Wanluomovies
          </p>
          {isVideoTitle ? (
            partCode ? (
              <h1 className="font-display text-3xl font-extrabold tracking-tight text-white tabular-nums sm:text-5xl">
                {partCode}
              </h1>
            ) : null
          ) : (
            <h1 className="font-display text-3xl font-extrabold tracking-tight text-white text-balance sm:text-5xl">
              {item.title}
            </h1>
          )}
          {safeSynopsis && (
            <p className="mt-3 line-clamp-2 max-w-lg text-sm leading-relaxed text-zinc-300 sm:text-base">{safeSynopsis}</p>
          )}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => onSelectItem(item)} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#ea580c] hover:bg-[#c2410c] px-5 text-sm font-bold text-white shadow-lg shadow-[#ea580c]/30 transition-all hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">
              <Play className="h-4 w-4 fill-current" aria-hidden="true" /> Explore title
            </button>
            <span className="text-sm text-zinc-300 tabular-nums">
              {item.year} <span aria-hidden="true">·</span> {item.genre}
              {displayDuration ? (
                <>
                  {' '}
                  <span aria-hidden="true">·</span> {displayDuration}
                </>
              ) : null}
            </span>
          </div>
        </div>
      </div>
      {itemCount > 1 && (
        <>
          <button type="button" aria-label="Previous featured title" onClick={() => goTo(-1)} className="absolute left-2.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-[#09090b]/60 text-white backdrop-blur-sm hover:bg-[#09090b]/85 sm:left-5">
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <button type="button" aria-label="Next featured title" onClick={() => goTo(1)} className="absolute right-2.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-[#09090b]/60 text-white backdrop-blur-sm hover:bg-[#09090b]/85 sm:right-5">
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </button>
          <div className="absolute bottom-3 right-5 flex items-center gap-1.5" aria-label={`Featured title ${normalizedIndex + 1} of ${itemCount}`}>
            {itemCount > maxDots && (
              <span className="mr-1 text-[11px] font-medium text-white/85 tabular-nums drop-shadow-sm">
                {normalizedIndex + 1}/{itemCount}
              </span>
            )}
            {visibleDots.map((dot, offset) => {
              const index = dotWindowStart + offset;
              return (
                <button
                  key={dot.id}
                  type="button"
                  aria-label={isVideoCatalogType(dot.type) ? `Show featured title ${index + 1}` : `Show ${dot.title}`}
                  onClick={() => setActiveIndex(index)}
                  className={`h-1.5 rounded-full transition-all ${index === normalizedIndex ? 'w-7 bg-[#ea580c]' : 'w-1.5 bg-white/45 hover:bg-white/85'}`}
                />
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
