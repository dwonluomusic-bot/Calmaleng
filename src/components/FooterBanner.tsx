import { useState } from 'react';
import { Film, Globe, Phone, Popcorn, Tv } from 'lucide-react';

const FOOTER_BANNER_SRC =
  '/assets/aistudio/Wanluomovies_Family_Entertainment_Banner_d6359e8a.png';

export function FooterBanner() {
  const [hasImageError, setHasImageError] = useState(false);

  return (
    <footer
      aria-label="Wanluomovies promotional banner"
      className="w-full mt-auto border-t border-white/10 bg-[#070b09] pb-[calc(76px+env(safe-area-inset-bottom))]"
    >
      <div className="w-full h-[20dvh] min-h-[112px] flex items-center justify-center overflow-hidden bg-gradient-to-r from-[#0059ea] via-[#006bff] to-[#0059ea]">
        {!hasImageError ? (
          <img
            src={FOOTER_BANNER_SRC}
            alt="Wanluomovies — Your Home of Great Entertainment. Movies, Live TV, Series, Anywhere, Anytime. Contact us: +256783018655 / 0748791234."
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setHasImageError(true)}
            className="block h-full w-auto max-w-full object-contain mx-auto select-none pointer-events-none"
          />
        ) : (
          <div className="mx-auto max-w-6xl px-4 py-2 sm:px-6 text-center text-white space-y-1">
            <div>
              <p className="font-display text-lg sm:text-xl font-extrabold tracking-tight leading-tight">
                Wanluomovies — Your Home of Great Entertainment
              </p>
              <p className="text-[11px] sm:text-xs font-bold text-[#ffe100]">
                Contact us: +256783018655 / 0748791234
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] sm:text-xs font-semibold text-white/95">
              <span className="inline-flex items-center gap-1">
                <Film className="w-3.5 h-3.5" aria-hidden="true" />
                Movies
              </span>
              <span className="inline-flex items-center gap-1">
                <Tv className="w-3.5 h-3.5" aria-hidden="true" />
                Live TV
              </span>
              <span className="inline-flex items-center gap-1">
                <Popcorn className="w-3.5 h-3.5" aria-hidden="true" />
                Series
              </span>
              <span className="inline-flex items-center gap-1">
                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                Anywhere, Anytime
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#ffe100] px-2.5 py-0.5 text-[11px] font-bold text-[#071224]">
                <Phone className="w-3 h-3" aria-hidden="true" />
                Stream · Enjoy · Repeat
              </span>
            </div>
          </div>
        )}
      </div>
    </footer>
  );
}
