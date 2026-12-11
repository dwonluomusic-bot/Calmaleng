import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { CatalogItem } from '../data/catalog';
import { isVideoCatalogType } from '../utils/mediaPart';
import { ResilientPosterImage } from './ResilientPosterImage';

interface FeaturedHeroProps {
  items: CatalogItem[];
  resolvedDurations?: Record<string, string>;
  autoRotateMs?: number;
  onSelectItem: (item: CatalogItem) => void;
}

export function FeaturedHero({
  items,
  resolvedDurations: _resolvedDurations,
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

        {/* Bottom-weighted cinema scrim */}
        <div
          className="absolute inset-0 z-20"
          style={{
            background:
              'linear-gradient(to bottom, transparent 50%, rgba(9, 9, 11, 0.28) 76%, #09090b 100%)',
          }}
        />
      </div>

      {/* Tap anywhere on the featured poster to open the title */}
      <button
        type="button"
        onClick={() => onSelectItem(item)}
        aria-label={
          isVideoCatalogType(item.type) ? 'Open featured title' : `Open ${item.title}`
        }
        className="absolute inset-0 z-10 cursor-pointer bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ea580c]"
      />

      {/* Bar indicators */}
      {itemCount > 1 && (
        <div className="pointer-events-none relative z-20 flex flex-1 items-end">
          <div className="mx-auto w-full max-w-7xl px-12 pb-3.5 min-[480px]:px-14 md:px-16 md:pb-5 lg:px-20">
            <div
              className="pointer-events-auto inline-flex items-center gap-[7px]"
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
          </div>
        </div>
      )}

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
