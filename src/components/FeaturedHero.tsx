import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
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

function getCategoryLabel(type: CatalogItem['type']): string {
  switch (type) {
    case 'series':
      return 'Series';
    case 'live-tv':
      return 'Live TV';
    case 'music':
      return 'Music Video';
    default:
      return 'Movie';
  }
}

export function FeaturedHero({
  items,
  resolvedDurations,
  autoRotateMs = 6000,
  onSelectItem,
}: FeaturedHeroProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [previousIndex, setPreviousIndex] = useState<number | null>(null);
  const [isSlideVisible, setIsSlideVisible] = useState(true);

  const itemCount = items.length;
  const normalizedIndex = itemCount > 0 ? activeIndex % itemCount : 0;
  const normalizedPrevious =
    previousIndex !== null && itemCount > 1 && previousIndex < itemCount && previousIndex !== normalizedIndex
      ? previousIndex
      : null;

  const transitionTo = (nextIndex: number) => {
    if (itemCount <= 1) return;
    const wrappedNext = ((nextIndex % itemCount) + itemCount) % itemCount;
    if (wrappedNext === normalizedIndex) return;
    setPreviousIndex(normalizedIndex);
    setActiveIndex(wrappedNext);
    setIsSlideVisible(false);
  };

  useEffect(() => {
    if (isSlideVisible) return;
    let innerFrameId = 0;
    const outerFrameId = window.requestAnimationFrame(() => {
      innerFrameId = window.requestAnimationFrame(() => {
        setIsSlideVisible(true);
      });
    });
    return () => {
      window.cancelAnimationFrame(outerFrameId);
      if (innerFrameId) window.cancelAnimationFrame(innerFrameId);
    };
  }, [isSlideVisible, normalizedIndex]);

  useEffect(() => {
    if (itemCount <= 1) return;
    const timer = window.setTimeout(() => {
      const next = (normalizedIndex + 1) % itemCount;
      setPreviousIndex(normalizedIndex);
      setActiveIndex(next);
      setIsSlideVisible(false);
    }, autoRotateMs);
    return () => window.clearTimeout(timer);
  }, [normalizedIndex, itemCount, autoRotateMs]);

  if (itemCount === 0) return null;

  const item = items[normalizedIndex];
  const previousItem = normalizedPrevious !== null ? items[normalizedPrevious] : null;
  const displayDuration = getDisplayDuration(item, resolvedDurations);
  const isVideoTitle = isVideoCatalogType(item.type);
  const partCode = getItemPartCode(item);
  const safeSynopsis = getSafeVideoSynopsis(item);
  const categoryLabel = getCategoryLabel(item.type);

  const goTo = (direction: number) => {
    transitionTo(normalizedIndex + direction);
  };

  const maxDots = 8;
  const dotWindowStart =
    itemCount <= maxDots
      ? 0
      : Math.min(Math.max(0, normalizedIndex - Math.floor(maxDots / 2)), itemCount - maxDots);
  const visibleDots = items.slice(dotWindowStart, dotWindowStart + maxDots);

  return (
    <section
      aria-label="Featured title"
      className="relative isolate flex min-h-[200px] min-[480px]:min-h-[260px] md:min-h-[360px] xl:min-h-[460px] flex-col overflow-hidden bg-[#09090b] text-white"
    >
      {/* Cross-fading sharp full-bleed backdrop */}
      <div className="absolute inset-0 -z-10 overflow-hidden bg-gradient-to-br from-[#1b120c] via-[#101014] to-[#09090b]">
        {previousItem && (
          <div
            key={`prev-${previousItem.id}`}
            className="absolute inset-0 z-0 opacity-100"
          >
            <ResilientPosterImage
              src={previousItem.poster}
              alt=""
              ariaHidden
              className="h-full w-full object-cover object-top"
              fallback={
                <div className="h-full w-full bg-gradient-to-br from-[#1b120c] via-[#101014] to-[#09090b]" />
              }
            />
          </div>
        )}

        <div
          key={`active-${item.id}`}
          className={`absolute inset-0 z-10 transition-opacity duration-1000 ease-in-out motion-reduce:transition-none ${
            isSlideVisible ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <ResilientPosterImage
            src={item.poster}
            alt=""
            ariaHidden
            className="h-full w-full object-cover object-top"
            fallback={
              <div className="h-full w-full bg-gradient-to-br from-[#1b120c] via-[#101014] to-[#09090b]" />
            }
          />
        </div>

        {/* Bottom-weighted cinema scrim + desktop readability scrim */}
        <div
          className="absolute inset-0 z-20"
          style={{
            background:
              'linear-gradient(to bottom, transparent 40%, rgba(9, 9, 11, 0.25) 68%, #09090b 100%)',
          }}
        />
        <div className="absolute inset-0 z-20 bg-gradient-to-r from-[#09090b]/80 via-[#09090b]/35 to-transparent" />
      </div>

      {/* Foreground Content: bottom-anchored frosted card on mobile, centered open layout on desktop */}
      <div className="relative z-10 flex flex-1 items-end md:items-center">
        <div className="mx-auto w-full max-w-7xl px-12 pb-3.5 pt-6 min-[480px]:px-14 md:px-16 md:py-8 lg:px-20">
          <button
            type="button"
            onClick={() => onSelectItem(item)}
            className="group inline-block max-w-full cursor-pointer rounded-[10px] border border-white/10 bg-[#09090b]/75 px-3 py-2.5 text-left backdrop-blur-md transition-colors hover:border-[#ea580c]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c] md:block md:max-w-[560px] md:rounded-none md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none"
          >
            <p className="mb-1 text-[10px] font-extrabold uppercase tracking-[0.2em] text-[#f97316] md:mb-2.5 md:text-[11px]">
              Featured <span aria-hidden="true">·</span> {categoryLabel}
            </p>

            {isVideoTitle ? (
              partCode ? (
                <h1 className="font-display text-[clamp(1.05rem,3.6vw,3rem)] font-extrabold leading-[1.1] tracking-tight text-white tabular-nums transition-colors group-hover:text-zinc-100 md:text-[clamp(1.85rem,3.8vw,3rem)]">
                  {partCode}
                </h1>
              ) : null
            ) : (
              <h1 className="font-display text-[clamp(1.05rem,3.6vw,3rem)] font-extrabold leading-[1.1] tracking-tight text-white text-balance transition-colors group-hover:text-zinc-100 md:text-[clamp(1.85rem,3.8vw,3rem)]">
                {item.title}
              </h1>
            )}

            {safeSynopsis && (
              <p className="hidden sm:mt-2.5 sm:line-clamp-2 sm:max-w-lg sm:text-sm sm:leading-relaxed sm:text-zinc-200 md:text-base">
                {safeSynopsis}
              </p>
            )}

            <p className="mt-1.5 text-xs sm:text-sm text-zinc-300 tabular-nums md:mt-3">
              {item.year} <span aria-hidden="true">·</span> {item.genre}
              {displayDuration ? (
                <>
                  {' '}
                  <span aria-hidden="true">·</span> {displayDuration}
                </>
              ) : null}
            </p>
          </button>

          {itemCount > 1 && (
            <div
              className="mt-2.5 flex items-center gap-[7px] md:mt-6"
              aria-label={`Featured title ${normalizedIndex + 1} of ${itemCount}`}
            >
              {visibleDots.map((dot, offset) => {
                const index = dotWindowStart + offset;
                const isActive = index === normalizedIndex;
                return (
                  <button
                    key={dot.id}
                    type="button"
                    aria-label={
                      isVideoCatalogType(dot.type)
                        ? `Show featured title ${index + 1}`
                        : `Show ${dot.title}`
                    }
                    onClick={() => transitionTo(index)}
                    className={`relative h-1 rounded-[2px] transition-all duration-300 cursor-pointer after:absolute after:-inset-x-1 after:-inset-y-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c] ${
                      isActive ? 'w-6 bg-[#ea580c]' : 'w-[5px] bg-white/30 hover:bg-white/65'
                    }`}
                  />
                );
              })}
              {itemCount > maxDots && (
                <span className="ml-1 text-[11px] font-medium text-white/75 tabular-nums">
                  {normalizedIndex + 1}/{itemCount}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Lower-positioned frosted carousel arrows */}
      {itemCount > 1 && (
        <>
          <button
            type="button"
            aria-label="Previous featured title"
            onClick={() => goTo(-1)}
            className="absolute left-2.5 md:left-5 top-[75%] md:top-[72%] -translate-y-1/2 z-20 flex h-[34px] w-[34px] md:h-[42px] md:w-[42px] items-center justify-center rounded-full border border-white/15 bg-black/45 text-white backdrop-blur-md transition-colors hover:bg-[#ea580c]/25 hover:border-[#ea580c]/60 active:scale-95 after:absolute after:-inset-1.5 md:after:inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c]"
          >
            <ChevronLeft className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Next featured title"
            onClick={() => goTo(1)}
            className="absolute right-2.5 md:right-5 top-[75%] md:top-[72%] -translate-y-1/2 z-20 flex h-[34px] w-[34px] md:h-[42px] md:w-[42px] items-center justify-center rounded-full border border-white/15 bg-black/45 text-white backdrop-blur-md transition-colors hover:bg-[#ea580c]/25 hover:border-[#ea580c]/60 active:scale-95 after:absolute after:-inset-1.5 md:after:inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c]"
          >
            <ChevronRight className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        </>
      )}
    </section>
  );
}
