import { useState } from 'react';
import { Film, RotateCcw } from 'lucide-react';
import { CatalogItem } from '../data/catalog';
import type { NavTab } from './BottomNav';

interface PosterGridProps {
  items: CatalogItem[];
  onSelectItem: (item: CatalogItem) => void;
  onResetFilters: () => void;
  activeLabel?: string;
  activeTab: NavTab;
  selectedGenre: string;
  genres: string[];
  onSelectGenre: (genre: string) => void;
}

export function PosterGrid({
  items,
  onSelectItem,
  onResetFilters,
  activeLabel,
  activeTab,
  selectedGenre,
  genres,
  onSelectGenre,
}: PosterGridProps) {
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const isWatchlist = activeLabel?.startsWith('My Saved List');
  const title = isWatchlist
    ? 'My saved list'
    : activeTab === 'movies'
      ? 'Movies'
      : activeTab === 'series'
        ? 'Series'
        : 'Browse the collection';
  const sectionName = isWatchlist ? 'Saved titles' : activeTab === 'home' ? 'Discover' : activeTab;

  if (items.length === 0) {
    return (
      <main className="flex-1 w-full max-w-[1600px] mx-auto px-3 sm:px-5 md:px-6 lg:px-8 pt-5 sm:pt-7 pb-[calc(76px+env(safe-area-inset-bottom))]">
        <section aria-label={`${title} catalog`} className="mb-5 sm:mb-7 text-left">
          <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.2em] text-[#13b981]">
            Calmaleng <span className="text-[#758078]">/</span> {sectionName}
          </p>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#e8efea] text-balance">
            {title}
          </h1>
        </section>
        <div className="min-h-[50vh] flex flex-col items-center justify-center text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#111713] border border-[#758078]/25 flex items-center justify-center text-[#758078] mb-4">
            <Film className="w-6 h-6" />
          </div>
          <h2 className="text-base font-semibold text-[#e8efea]">
            {activeTab === 'series' ? 'No series found' : activeTab === 'movies' ? 'No movies found' : 'No titles found'}
          </h2>
          <p className="text-xs text-[#758078] mt-1 max-w-xs">
            Try a different title, actor, or genre filter to browse the catalog.
          </p>
          <button
            type="button"
            onClick={onResetFilters}
            className="mt-5 h-11 px-4 rounded-full bg-[#111713] hover:bg-[#111713] border border-[#758078]/25 text-xs font-medium text-[#e8efea] inline-flex items-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Show all titles</span>
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="flex-1 w-full max-w-[1600px] mx-auto px-3 sm:px-5 md:px-6 lg:px-8 pt-5 sm:pt-7 pb-[calc(76px+env(safe-area-inset-bottom))]">
      <section aria-label={`${title} catalog`} className="mb-5 sm:mb-7">
        <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.2em] text-[#13b981]">
          Calmaleng <span className="text-[#758078]">/</span> {sectionName}
        </p>
        <div className="mt-1 flex items-end justify-between gap-3">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#e8efea] text-balance">
            {title}
          </h1>
          <span className="shrink-0 pb-1 text-xs tabular-nums text-[#758078]">
            {items.length} {items.length === 1 ? 'title' : 'titles'}
          </span>
        </div>
        {genres.length > 0 && (
          <div className="mt-4 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Filter by genre">
            {['All', ...genres].map((genre) => {
              const isSelected = selectedGenre === genre;
              return (
                <button
                  key={genre}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onSelectGenre(genre)}
                  className={`min-h-9 shrink-0 rounded-full border px-3.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#13b981] ${
                    isSelected
                      ? 'border-[#13b981] bg-[#13b981] text-[#080c09]'
                      : 'border-[#758078]/25 bg-[#111713] text-[#758078] hover:border-[#13b981]/60 hover:text-[#e8efea]'
                  }`}
                >
                  {genre}
                </button>
              );
            })}
          </div>
        )}
      </section>
      {activeLabel && (
        <div className="flex items-center justify-between mb-3 px-0.5">
          <p className="text-xs sm:text-sm font-medium text-[#758078]">{activeLabel}</p>
          <button
            type="button"
            onClick={onResetFilters}
            className="min-h-[44px] px-2 text-xs font-medium text-[#13b981] hover:text-[#13b981] transition-colors"
          >
            Clear filter
          </button>
        </div>
      )}

      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 2xl:grid-cols-8 gap-x-2.5 gap-y-4 sm:gap-x-3.5 sm:gap-y-5 md:gap-x-4 md:gap-y-6">
        {items.map((item) => {
          const isFailed = Boolean(failedImages[item.id]);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectItem(item)}
              className="group text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#13b981] rounded-lg"
            >
              <div className="relative aspect-[2/3] w-full overflow-hidden rounded-lg bg-[#111713]">
                {isFailed ? (
                  <div className="w-full h-full flex flex-col items-center justify-center p-2 text-center bg-gradient-to-b from-[#111713] to-[#080c09]">
                    <Film className="w-5 h-5 text-[#758078] mb-1.5" aria-hidden="true" />
                    <span className="text-[10px] font-semibold text-[#e8efea] uppercase line-clamp-2">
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
                <div className="absolute inset-0 bg-[#080c09]/0 group-hover:bg-[#080c09]/15 transition-colors" />
              </div>

              <div className="mt-1.5 px-0.5">
                <h3 className="text-[11.5px] sm:text-[13px] font-semibold leading-[1.25] tracking-tight text-[#e8efea] uppercase truncate group-hover:text-[#13b981] transition-colors">
                  {item.title}
                </h3>
                <p className="text-[10px] sm:text-[11px] leading-tight text-[#758078] tabular-nums mt-0.5">
                  {item.year}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </main>
  );
}
