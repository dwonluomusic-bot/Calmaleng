import { useState } from 'react';
import { Film, RotateCcw } from 'lucide-react';
import { CatalogItem } from '../data/catalog';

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
      <div className="flex-1 w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-24 flex flex-col items-center justify-center text-center pb-24">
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

  return (
    <main className="flex-1 w-full max-w-[1600px] mx-auto px-3 sm:px-5 md:px-6 lg:px-8 pt-3 sm:pt-4 md:pt-5 pb-[calc(76px+env(safe-area-inset-bottom))]">
      {activeLabel && (
        <div className="flex items-center justify-between mb-3 px-0.5">
          <p className="text-xs sm:text-sm font-medium text-[#8e98ad]">{activeLabel}</p>
          <button
            type="button"
            onClick={onResetFilters}
            className="min-h-[44px] px-2 text-xs font-medium text-[#fb954d] hover:text-[#fca86b] transition-colors"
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
              className="group text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#fb954d] rounded-lg"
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
                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/15 transition-colors" />
              </div>

              <div className="mt-1.5 px-0.5">
                <h3 className="text-[11.5px] sm:text-[13px] font-semibold leading-[1.25] tracking-tight text-white uppercase truncate group-hover:text-[#fb954d] transition-colors">
                  {item.title}
                </h3>
                <p className="text-[10px] sm:text-[11px] leading-tight text-[#566176] tabular-nums mt-0.5">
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
