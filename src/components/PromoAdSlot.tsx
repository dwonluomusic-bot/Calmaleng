import { useEffect, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react';
import type { CatalogItem } from '../data/catalog';
import type { PromoAdItem } from '../data/siteAppearance';
import { ResilientPosterImage } from './ResilientPosterImage';

interface PromoAdSlotProps {
  ads: PromoAdItem[];
  catalogById: Map<string, CatalogItem>;
  onSelectItem: (item: CatalogItem) => void;
  ariaLabel?: string;
}

export function PromoAdSlot({
  ads,
  catalogById,
  onSelectItem,
  ariaLabel = 'Promotional announcement',
}: PromoAdSlotProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const count = ads.length;
  const normalizedIndex = count > 0 ? activeIndex % count : 0;

  useEffect(() => {
    if (count <= 1) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % count);
    }, 7000);
    return () => window.clearInterval(timer);
  }, [count]);

  if (count === 0) return null;

  const ad = ads[normalizedIndex];
  const linkedItem = ad.catalogItemId ? catalogById.get(ad.catalogItemId) : undefined;
  const ctaText = ad.ctaLabel || (linkedItem ? 'Watch Now' : ad.linkUrl ? 'Learn More' : '');

  const cardInner = (
    <div className="relative isolate flex min-h-[124px] sm:min-h-[156px] w-full items-end sm:items-center overflow-hidden rounded-[28px] border border-[var(--glass-edge)] bg-[#1f140c] text-white shadow-[var(--shadow-glass)]">
      <ResilientPosterImage
        src={ad.imageUrl}
        alt={ad.title}
        className="absolute inset-0 -z-20 h-full w-full object-cover object-center transition-transform duration-500 group-hover/ad:scale-[1.02]"
        fallback={<div className="absolute inset-0 -z-20 bg-gradient-to-r from-[#332114] to-[#1f140c]" />}
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10"
        style={{
          background:
            'linear-gradient(90deg, rgba(31, 20, 12, 0.90) 0%, rgba(31, 20, 12, 0.68) 55%, rgba(31, 20, 12, 0.25) 100%)',
        }}
      />

      <div className="flex w-full flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 sm:px-7 sm:py-5">
        <div className="min-w-0 max-w-2xl space-y-1 text-left">
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-brand-bright">
            Sponsored
          </p>
          <h3 className="font-display text-base sm:text-xl font-bold leading-snug text-white line-clamp-2">
            {ad.title}
          </h3>
          {ad.subtitle && (
            <p className="text-xs sm:text-sm text-white/85 line-clamp-2">{ad.subtitle}</p>
          )}
        </div>

        {ctaText && (linkedItem || ad.linkUrl) && (
          <span className="inline-flex h-10 shrink-0 items-center gap-1.5 self-start sm:self-center rounded-full bg-brand px-4 text-xs font-bold text-brand-foreground shadow-sm whitespace-nowrap transition-transform duration-150 group-hover/ad:translate-x-0.5">
            <span>{ctaText}</span>
            {linkedItem ? (
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </span>
        )}
      </div>
    </div>
  );

  return (
    <section aria-label={ariaLabel} className="mx-auto max-w-7xl px-3 py-3 sm:px-6">
      <div className="relative">
        {linkedItem ? (
          <button
            type="button"
            onClick={() => onSelectItem(linkedItem)}
            className="group/ad block w-full text-left rounded-[28px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
          >
            {cardInner}
          </button>
        ) : ad.linkUrl ? (
          <a
            href={ad.linkUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="group/ad block w-full rounded-[28px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
          >
            {cardInner}
          </a>
        ) : (
          <div className="group/ad w-full">{cardInner}</div>
        )}

        {count > 1 && (
          <div className="mt-2 flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-1.5">
              {ads.map((entry, idx) => (
                <button
                  key={entry.id}
                  type="button"
                  aria-label={`Show ad ${idx + 1}: ${entry.title}`}
                  onClick={() => setActiveIndex(idx)}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === normalizedIndex ? 'w-5 bg-brand' : 'w-2 bg-slate-300 hover:bg-slate-400'
                  }`}
                />
              ))}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Previous promotion"
                onClick={() => setActiveIndex((normalizedIndex - 1 + count) % count)}
                className="h-7 w-7 rounded-full border border-subtle bg-surface text-foreground hover:bg-surface-hover flex items-center justify-center backdrop-blur-md"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Next promotion"
                onClick={() => setActiveIndex((normalizedIndex + 1) % count)}
                className="h-7 w-7 rounded-full border border-subtle bg-surface text-foreground hover:bg-surface-hover flex items-center justify-center backdrop-blur-md"
              >
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
