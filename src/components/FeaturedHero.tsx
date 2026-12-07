import { useState } from 'react';
import { ChevronLeft, ChevronRight, Play } from 'lucide-react';
import type { CatalogItem } from '../data/catalog';
import { getDisplayDuration } from '../hooks/useResolvedDurations';
import { getItemPartCode, getSafeVideoSynopsis, isVideoCatalogType } from '../utils/mediaPart';
import { ResilientPosterImage } from './ResilientPosterImage';

interface FeaturedHeroProps {
  items: CatalogItem[];
  resolvedDurations?: Record<string, string>;
  onSelectItem: (item: CatalogItem) => void;
}

export function FeaturedHero({ items, resolvedDurations, onSelectItem }: FeaturedHeroProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  if (items.length === 0) return null;

  const item = items[activeIndex % items.length];
  const displayDuration = getDisplayDuration(item, resolvedDurations);
  const isVideoTitle = isVideoCatalogType(item.type);
  const partCode = getItemPartCode(item);
  const safeSynopsis = getSafeVideoSynopsis(item);
  const goTo = (direction: number) => {
    setActiveIndex((current) => (current + direction + items.length) % items.length);
  };

  return (
    <section aria-label="Featured title" className="relative isolate overflow-hidden bg-background">
      <div className="absolute inset-0 -z-10">
        <ResilientPosterImage
          src={item.poster}
          alt=""
          ariaHidden
          className="h-full w-full object-cover opacity-45 blur-[2px]"
          fallback={
            <div className="h-full w-full bg-gradient-to-br from-[#172133] via-[#0e1522] to-background" />
          }
        />
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/45 to-background/10" />
        <div className="absolute inset-0 bg-gradient-to-r from-background/75 via-transparent to-background/15" />
      </div>
      <div className="mx-auto flex min-h-[270px] max-w-7xl items-end px-4 pb-10 pt-8 sm:min-h-[350px] sm:px-6 sm:pb-12">
        <div className="max-w-xl">
          <p className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.24em] text-brand">
            <span className="h-2 w-2 rounded-full bg-brand" /> Featured · WANLUOMOVIES
          </p>
          {isVideoTitle ? (
            partCode ? (
              <h1 className="font-display text-3xl font-extrabold tracking-tight text-foreground tabular-nums sm:text-5xl">
                {partCode}
              </h1>
            ) : null
          ) : (
            <h1 className="font-display text-3xl font-extrabold tracking-tight text-foreground text-balance sm:text-5xl">
              {item.title}
            </h1>
          )}
          {safeSynopsis && (
            <p className="mt-3 line-clamp-2 max-w-lg text-sm leading-relaxed text-muted sm:text-base">{safeSynopsis}</p>
          )}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => onSelectItem(item)} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-brand px-5 text-sm font-bold text-brand-foreground transition-transform hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground">
              <Play className="h-4 w-4 fill-current" aria-hidden="true" /> Explore title
            </button>
            <span className="text-sm text-muted tabular-nums">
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
      {items.length > 1 && (
        <>
          <button type="button" aria-label="Previous featured title" onClick={() => goTo(-1)} className="absolute left-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-foreground/15 bg-background/65 text-foreground backdrop-blur hover:bg-background sm:left-6">
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <button type="button" aria-label="Next featured title" onClick={() => goTo(1)} className="absolute right-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-foreground/15 bg-background/65 text-foreground backdrop-blur hover:bg-background sm:right-6">
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </button>
          <div className="absolute bottom-3 right-5 flex gap-1.5" aria-label={`Featured title ${activeIndex + 1} of ${items.length}`}>
            {items.slice(0, 8).map((dot, index) => (
              <button
                key={dot.id}
                type="button"
                aria-label={isVideoCatalogType(dot.type) ? `Show featured title ${index + 1}` : `Show ${dot.title}`}
                onClick={() => setActiveIndex(index)}
                className={`h-1.5 rounded-full transition-all ${index === activeIndex ? 'w-7 bg-brand' : 'w-1.5 bg-foreground/35 hover:bg-foreground/70'}`}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
