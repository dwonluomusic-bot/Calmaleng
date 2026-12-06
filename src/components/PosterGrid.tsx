import { useState } from 'react';
import { Film, RotateCcw, Sparkles } from 'lucide-react';
import { CatalogItem } from '../data/catalog';
import { FeaturedHero } from './FeaturedHero';

interface PosterGridProps {
  items: CatalogItem[];
  onSelectItem: (item: CatalogItem) => void;
  onResetFilters: () => void;
  activeLabel?: string;
}

export function PosterGrid({
  items,
  onSelectItem,
  onResetFilters,
  activeLabel,
}: PosterGridProps) {
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  if (items.length === 0) {
    return (
      <div className="flex-1 w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 pt-16 sm:pt-24 pb-[calc(96px+env(safe-area-inset-bottom))] flex flex-col items-center justify-center text-center">
        <div className="w-12 h-12 rounded-2xl bg-[#161e2c] border border-[#242e42] flex items-center justify-center text-[#7c869a] mb-4">
          <Film className="w-6 h-6" />
        </div>
        <h2 className="text-base font-semibold text-white">No titles found</h2>
        <p className="text-xs text-[#6d778a] mt-1 max-w-xs">
          Try a different title, actor, or genre filter to browse the catalog.
        </p>
        <button
          type="button"
          onClick={onResetFilters}
          className="mt-5 h-11 px-4 rounded-full bg-[#1a2232] hover:bg-[#232d42] border border-[#2f3541] text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Show all titles</span>
        </button>
      </div>
    );
  }

  const vodItems = items.filter((item) => item.type !== 'live-tv');
  const homeSpotlightItems = vodItems.length > 0 ? vodItems : items;

  return (
    <main className="flex-1 w-full max-w-[1600px] mx-auto pb-[calc(84px+env(safe-area-inset-bottom))]">
      {!activeLabel && (
        <>
          <FeaturedHero items={homeSpotlightItems.slice(0, 5)} onSelectItem={onSelectItem} />
          <section className="px-4 pb-6 sm:px-6" aria-labelledby="latest-heading">
            <div className="mx-auto max-w-7xl">
              <div className="mb-4 flex items-end justify-between">
                <div>
                  <p className="mb-1 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.22em] text-brand"><Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Fresh picks</p>
                  <h2 id="latest-heading" className="font-display text-xl font-bold text-foreground sm:text-2xl">Latest Movies</h2>
                </div>
                <span className="pb-1 text-xs font-semibold uppercase tracking-widest text-muted">{homeSpotlightItems.length} titles</span>
              </div>
              <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6">
                {homeSpotlightItems.slice(0, 8).map((item) => (
                  <button key={item.id} type="button" onClick={() => onSelectItem(item)} className="group w-[132px] shrink-0 snap-start text-left sm:w-[160px]">
                    <div className="relative aspect-[2/3] overflow-hidden rounded-xl bg-panel">
                      <img src={item.poster} alt={item.title} loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                      <span className="absolute left-2 top-2 rounded-full bg-brand px-2 py-1 text-[10px] font-extrabold uppercase tracking-wider text-brand-foreground">New</span>
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-2 pt-8">
                        <span className="text-[11px] font-semibold text-white">{item.year} · {item.genre}</span>
                      </div>
                    </div>
                    <h3 className="mt-2 truncate text-sm font-semibold text-foreground group-hover:text-brand">{item.title}</h3>
                    <span className="mt-1 inline-flex min-h-8 items-center text-xs font-bold uppercase tracking-wider text-brand">View details</span>
                  </button>
                ))}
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
          <button
            type="button"
            onClick={onResetFilters}
            className="min-h-[44px] px-2 text-xs font-medium text-[#00e2a1] hover:text-[#fca86b] transition-colors"
          >
            Clear filter
          </button>
        </div>
      )}

      <div className="mx-auto grid max-w-7xl grid-cols-3 gap-x-3 gap-y-5 px-4 sm:grid-cols-4 sm:gap-4 sm:px-6 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 2xl:grid-cols-8">
        {items.map((item) => {
          const isFailed = Boolean(failedImages[item.id]);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectItem(item)}
              className="group text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00e2a1] rounded-lg"
            >
              <div className="relative aspect-[2/3] w-full overflow-hidden rounded-lg bg-[#161e2c]">
                {isFailed ? (
                  <div className="w-full h-full flex flex-col items-center justify-center p-2 text-center bg-gradient-to-b from-[#1a2436] to-[#101721]">
                    <Film className="w-5 h-5 text-[#6d778a] mb-1.5" aria-hidden="true" />
                    <span className="text-[10px] font-semibold text-[#9aa5ba] uppercase line-clamp-2">
                      {item.title}
                    </span>
                  </div>
                ) : (
                  <img
                    src={item.poster}
                    alt={item.title}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setFailedImages((prev) => ({ ...prev, [item.id]: true }))
                    }
                    className="w-full h-full object-cover transition-transform duration-200 ease-out group-hover:scale-[1.04] group-active:scale-[0.98]"
                  />
                )}
                {item.type === 'live-tv' && (
                  <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-full bg-red-600/95 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white shadow">
                    <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                    Live
                  </span>
                )}
                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/15 transition-colors" />
              </div>

              <div className="mt-1.5 px-0.5">
                <h3 className="text-[11.5px] sm:text-[13px] font-semibold leading-[1.25] tracking-tight text-white uppercase truncate group-hover:text-[#00e2a1] transition-colors">
                  {item.title}
                </h3>
                <p className="text-[10px] sm:text-[11px] leading-tight text-[#566176] tabular-nums mt-0.5 truncate">
                  {item.type === 'live-tv' ? `Free · ${item.duration}` : item.year}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </main>
  );
}
