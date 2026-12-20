import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { CatalogItem } from '../data/catalog';
import type { FooterContactItem } from '../data/siteAppearance';
import { isVideoCatalogType } from '../utils/mediaPart';
import { ProducerCreditStrip } from './ProducerCreditStrip';
import { ResilientPosterImage } from './ResilientPosterImage';

export interface FeaturedHeroSlide {
  id: string;
  title: string;
  subtitle?: string;
  poster: string;
  kind: 'catalog' | 'custom';
  catalogItem?: CatalogItem;
  linkUrl?: string;
}

interface FeaturedHeroProps {
  items?: CatalogItem[];
  slides?: FeaturedHeroSlide[];
  resolvedDurations?: Record<string, string>;
  autoRotateMs?: number;
  onSelectItem: (item: CatalogItem) => void;
  producerContacts?: FooterContactItem[];
  showProducerMarquee?: boolean;
}

export function FeaturedHero({
  items = [],
  slides,
  resolvedDurations: _resolvedDurations,
  autoRotateMs = 6000,
  onSelectItem,
  producerContacts = [],
  showProducerMarquee = false,
}: FeaturedHeroProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [previousIndex, setPreviousIndex] = useState<number | null>(null);
  const [isSlideVisible, setIsSlideVisible] = useState(true);

  const resolvedSlides: FeaturedHeroSlide[] =
    slides && slides.length > 0
      ? slides
      : items.map((item) => ({
          id: item.id,
          title: item.title,
          poster: item.poster,
          kind: 'catalog',
          catalogItem: item,
        }));

  const slideCount = resolvedSlides.length;
  const normalizedIndex = slideCount > 0 ? activeIndex % slideCount : 0;
  const normalizedPrevious =
    previousIndex !== null &&
    slideCount > 1 &&
    previousIndex < slideCount &&
    previousIndex !== normalizedIndex
      ? previousIndex
      : null;

  const transitionTo = (nextIndex: number) => {
    if (slideCount <= 1) return;
    const wrappedNext = ((nextIndex % slideCount) + slideCount) % slideCount;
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
    if (slideCount <= 1) return;
    const timer = window.setTimeout(() => {
      const next = (normalizedIndex + 1) % slideCount;
      setPreviousIndex(normalizedIndex);
      setActiveIndex(next);
      setIsSlideVisible(false);
    }, autoRotateMs);
    return () => window.clearTimeout(timer);
  }, [normalizedIndex, slideCount, autoRotateMs]);

  if (slideCount === 0) return null;

  const slide = resolvedSlides[normalizedIndex];
  const previousSlide = normalizedPrevious !== null ? resolvedSlides[normalizedPrevious] : null;

  const goTo = (direction: number) => {
    transitionTo(normalizedIndex + direction);
  };

  const maxDots = 8;
  const dotWindowStart =
    slideCount <= maxDots
      ? 0
      : Math.min(Math.max(0, normalizedIndex - Math.floor(maxDots / 2)), slideCount - maxDots);
  const visibleDots = resolvedSlides.slice(dotWindowStart, dotWindowStart + maxDots);

  const validProducerContacts = (producerContacts ?? []).filter(
    (c) => Boolean(c?.name?.trim()) && Boolean(c?.phone?.trim())
  );
  const hasBottomMarquee = Boolean(showProducerMarquee);

  return (
    <section
      aria-label="Featured showcase"
      className={`relative isolate mx-3 mt-3 sm:mx-6 flex ${
        hasBottomMarquee
          ? 'min-h-[224px] min-[480px]:min-h-[280px] md:min-h-[340px] lg:min-h-[400px]'
          : 'min-h-[200px] min-[480px]:min-h-[260px] md:min-h-[340px] lg:min-h-[400px]'
      } flex-col overflow-hidden rounded-[28px] border border-[var(--glass-edge)] bg-[#1f140c] text-white shadow-[var(--shadow-glass)]`}
    >
      {/* Cross-fading sharp full-bleed backdrop */}
      <div className="absolute inset-0 -z-10 overflow-hidden bg-gradient-to-br from-[#332114] via-[#291a0f] to-[#1f140c]">
        {previousSlide && (
          <div
            key={`prev-${previousSlide.id}`}
            className="absolute inset-0 z-0 opacity-100"
          >
            <ResilientPosterImage
              src={previousSlide.poster}
              alt=""
              ariaHidden
              className="h-full w-full object-cover object-top"
              fallback={
                <div className="h-full w-full bg-gradient-to-br from-navy-hover via-navy-surface to-navy" />
              }
            />
          </div>
        )}

        <div
          key={`active-${slide.id}`}
          className={`absolute inset-0 z-10 transition-opacity duration-1000 ease-in-out motion-reduce:transition-none ${
            isSlideVisible ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <ResilientPosterImage
            src={slide.poster}
            alt=""
            ariaHidden
            className="h-full w-full object-cover object-top"
            fallback={
              <div className="h-full w-full bg-gradient-to-br from-navy-hover via-navy-surface to-navy" />
            }
          />
        </div>

        {/* Bottom-weighted cinema scrim */}
        <div
          className="absolute inset-0 z-20"
          style={{
            background:
              slide.kind === 'custom'
                ? 'linear-gradient(to bottom, transparent 30%, rgba(12, 18, 26, 0.56) 70%, rgba(12, 18, 26, 0.88) 100%)'
                : 'linear-gradient(to bottom, transparent 48%, rgba(12, 18, 26, 0.34) 76%, rgba(12, 18, 26, 0.8) 100%)',
          }}
        />
      </div>

      {/* Tap anywhere on the featured poster when linked */}
      {slide.catalogItem ? (
        <button
          type="button"
          onClick={() => onSelectItem(slide.catalogItem!)}
          aria-label={
            isVideoCatalogType(slide.catalogItem.type)
              ? `Open ${slide.title || 'featured title'}`
              : `Open ${slide.catalogItem.title}`
          }
          className="absolute inset-0 z-10 cursor-pointer bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand"
        />
      ) : slide.linkUrl ? (
        <a
          href={slide.linkUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={slide.title}
          className="absolute inset-0 z-10 cursor-pointer bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand"
        />
      ) : null}

      {/* Custom featured slide caption */}
      {slide.kind === 'custom' && (slide.title || slide.subtitle) && (
        <div
          className={`pointer-events-none relative z-20 mx-auto mt-auto w-full max-w-7xl px-12 sm:px-14 lg:px-20 ${
            slideCount > 1
              ? 'pb-2'
              : hasBottomMarquee
              ? 'pb-14 lg:pb-16'
              : 'pb-5'
          }`}
        >
          <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.2em] text-brand-bright">
            Featured
          </p>
          <h2 className="mt-0.5 font-display text-base sm:text-xl md:text-2xl font-extrabold text-white drop-shadow line-clamp-1">
            {slide.title}
          </h2>
          {slide.subtitle && (
            <p className="mt-0.5 text-xs sm:text-sm text-white/85 drop-shadow line-clamp-1 max-w-2xl">
              {slide.subtitle}
            </p>
          )}
        </div>
      )}

      {/* Bar indicators */}
      {slideCount > 1 && (
        <div
          className={`pointer-events-none relative z-20 flex items-end ${
            slide.kind === 'custom' ? '' : 'flex-1'
          }`}
        >
          <div
            className={`mx-auto flex w-full max-w-7xl flex-col items-center gap-2 px-12 min-[480px]:px-14 md:px-16 lg:px-20 ${
              hasBottomMarquee
                ? 'pb-[54px] md:pb-[58px] lg:pb-[64px]'
                : 'pb-2.5 md:pb-3.5'
            }`}
          >
            <div
              className="pointer-events-auto inline-flex items-center gap-[7px]"
              aria-label={`Featured slide ${normalizedIndex + 1} of ${slideCount}`}
            >
              {visibleDots.map((dot, offset) => {
                const index = dotWindowStart + offset;
                const isActive = index === normalizedIndex;
                return (
                  <button
                    key={dot.id}
                    type="button"
                    aria-label={
                      dot.catalogItem && isVideoCatalogType(dot.catalogItem.type)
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
              {slideCount > maxDots && (
                <span className="ml-1 text-[11px] font-medium text-white/75 tabular-nums">
                  {normalizedIndex + 1}/{slideCount}
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Lower-positioned frosted carousel arrows */}
      {slideCount > 1 && (
        <>
          <button
            type="button"
            aria-label="Previous featured slide"
            onClick={() => goTo(-1)}
            className={`absolute left-2.5 md:left-5 ${
              hasBottomMarquee ? 'top-[56%] md:top-[62%]' : 'top-[75%] md:top-[72%]'
            } -translate-y-1/2 z-20 flex h-[34px] w-[34px] md:h-[42px] md:w-[42px] items-center justify-center rounded-full border border-white/25 bg-[#1f140c]/60 text-white backdrop-blur-md transition-colors hover:bg-brand hover:text-brand-foreground hover:border-brand active:scale-95 after:absolute after:-inset-1.5 md:after:inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand`}
          >
            <ChevronLeft className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Next featured slide"
            onClick={() => goTo(1)}
            className={`absolute right-2.5 md:right-5 ${
              hasBottomMarquee ? 'top-[56%] md:top-[62%]' : 'top-[75%] md:top-[72%]'
            } -translate-y-1/2 z-20 flex h-[34px] w-[34px] md:h-[42px] md:w-[42px] items-center justify-center rounded-full border border-white/25 bg-[#1f140c]/60 text-white backdrop-blur-md transition-colors hover:bg-brand hover:text-brand-foreground hover:border-brand active:scale-95 after:absolute after:-inset-1.5 md:after:inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand`}
          >
            <ChevronRight className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        </>
      )}

      {/* Overlaid luoancientmovies-style scrolling producer numbers band */}
      {hasBottomMarquee && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20">
          <ProducerCreditStrip contacts={validProducerContacts} />
        </div>
      )}
    </section>
  );
}
