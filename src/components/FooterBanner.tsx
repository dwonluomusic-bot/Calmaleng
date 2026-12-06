import { useState } from 'react';
import { Film, Globe, Phone, Popcorn, Tv } from 'lucide-react';

const FOOTER_BANNER_SRC =
  '/assets/aistudio/Wanluomovies_Family_Entertainment_Banner_d6359e8a.png';

export function FooterBanner() {
  const [hasImageError, setHasImageError] = useState(false);

  return (
    <footer
      aria-label="WANLUOMOVIES promotional banner"
      className="w-full mt-auto border-t border-white/10 bg-[#070b09] pb-[calc(64px+env(safe-area-inset-bottom))]"
    >
      <div className="w-full h-[8dvh] min-h-[48px] flex items-center justify-center overflow-hidden bg-gradient-to-r from-[#0059ea] via-[#006bff] to-[#0059ea]">
        {!hasImageError ? (
          <img
            src={FOOTER_BANNER_SRC}
            alt="WANLUOMOVIES — Your Home of Great Entertainment. Movies, Live TV, Series, Anywhere, Anytime. Contact us: +256783018655 / 0748791234."
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setHasImageError(true)}
            className="block h-full w-auto max-w-full object-contain mx-auto select-none pointer-events-none"
          />
        ) : (
          <div className="mx-auto max-w-6xl px-3 py-1 sm:px-6 text-center text-white flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5">
            <p className="font-display text-xs sm:text-sm font-extrabold tracking-tight leading-tight uppercase">
              WANLUOMOVIES — Your Home of Great Entertainment
            </p>
            <span className="hidden sm:inline-flex items-center gap-2 text-[11px] font-semibold text-white/95">
              <span className="inline-flex items-center gap-1">
                <Film className="w-3 h-3" aria-hidden="true" />
                Movies
              </span>
              <span className="inline-flex items-center gap-1">
                <Tv className="w-3 h-3" aria-hidden="true" />
                Live TV
              </span>
              <span className="inline-flex items-center gap-1">
                <Popcorn className="w-3 h-3" aria-hidden="true" />
                Series
              </span>
              <span className="inline-flex items-center gap-1">
                <Globe className="w-3 h-3" aria-hidden="true" />
                Anywhere, Anytime
              </span>
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-bold text-[#ffe100]">
              <Phone className="w-3 h-3" aria-hidden="true" />
              +256783018655 / 0748791234
            </span>
          </div>
        )}
      </div>
    </footer>
  );
}
