import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Phone } from 'lucide-react';
import type { CatalogItem } from '../data/catalog';
import { isVideoCatalogType } from '../utils/mediaPart';
import { ResilientPosterImage } from './ResilientPosterImage';

interface FeaturedHeroProps {
  items: CatalogItem[];
  resolvedDurations?: Record<string, string>;
  autoRotateMs?: number;
  callPhone?: string;
  onSelectItem: (item: CatalogItem) => void;
}

export function FeaturedHero({
  items,
  resolvedDurations: _resolvedDurations,
  autoRotateMs = 6000,
  callPhone,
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
  const trimmedCallPhone = (callPhone || '').trim();
  const telHref = trimmedCallPhone.replace(/[^+\d]/g, '');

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
        className="absolute inset-0 z-10 cursor-pointer bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand"
      />

      {/* Bar indicators & Call Us pill */}
      {(itemCount > 1 || Boolean(telHref)) && (
        <div className="pointer-events-none relative z-20 flex flex-1 items-end">
          <div className="mx-auto flex w-full max-w-7xl flex-col items-center gap-2 px-12 pb-2.5 min-[480px]:px-14 md:px-16 md:pb-3.5 lg:px-20">
            {itemCount > 1 && (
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
                      className={`relative h-1 rounded-[2px] transition-all duration-300 cursor-pointer after:absolute after:-inset-x-1 after:-inset-y-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                        isActive ? 'w-6 bg-brand' : 'w-[5px] bg-white/30 hover:bg-white/65'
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

            {telHref && (
              <a
                href={`tel:${telHref}`}
                aria-label={`Call Us Now on ${trimmedCallPhone}`}
                title={`CALL US NOW! · ${trimmedCallPhone}`}
                className="pointer-events-auto group/call relative inline-flex max-w-full min-h-[44px] h-11 sm:h-12 items-center gap-2.5 sm:gap-3 rounded-full border border-[#6be0fa]/70 bg-[#1ebce3] hover:bg-[#15a6cb] pl-4 pr-1.5 sm:pl-6 sm:pr-1.5 text-white shadow-[0_6px_20px_-4px_rgba(30,188,227,0.55)] transition-colors duration-150 motion-reduce:transition-none active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#09090b]"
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
        </div>
      )}

      {/* Lower-positioned frosted carousel arrows */}
      {itemCount > 1 && (
        <>
          <button
            type="button"
            aria-label="Previous featured title"
            onClick={() => goTo(-1)}
            className="absolute left-2.5 md:left-5 top-[75%] md:top-[72%] -translate-y-1/2 z-20 flex h-[34px] w-[34px] md:h-[42px] md:w-[42px] items-center justify-center rounded-full border border-white/15 bg-black/45 text-white backdrop-blur-md transition-colors hover:bg-brand/25 hover:border-brand/60 active:scale-95 after:absolute after:-inset-1.5 md:after:inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <ChevronLeft className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Next featured title"
            onClick={() => goTo(1)}
            className="absolute right-2.5 md:right-5 top-[75%] md:top-[72%] -translate-y-1/2 z-20 flex h-[34px] w-[34px] md:h-[42px] md:w-[42px] items-center justify-center rounded-full border border-white/15 bg-black/45 text-white backdrop-blur-md transition-colors hover:bg-brand/25 hover:border-brand/60 active:scale-95 after:absolute after:-inset-1.5 md:after:inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <ChevronRight className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        </>
      )}
    </section>
  );
}
