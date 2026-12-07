import { useEffect, useState } from 'react';

const CONTACT_AD_SRC = '/assets/aistudio/Glossy_Green_Phone_Contact_Badge_2fc9fb7d.png';
const CONTACT_AD_VISIBLE_MS = 7000;
const CONTACT_AD_HIDDEN_MS = 60000;

interface FeaturedContactAdProps {
  paused?: boolean;
}

export function FeaturedContactAd({ paused = false }: FeaturedContactAdProps) {
  const [isVisible, setIsVisible] = useState(true);
  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    if (paused) {
      return;
    }

    const delayMs = isVisible ? CONTACT_AD_VISIBLE_MS : CONTACT_AD_HIDDEN_MS;
    const timer = window.setTimeout(() => {
      setIsVisible((prev) => !prev);
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [paused, isVisible]);

  if (paused || !isVisible) {
    return null;
  }

  return (
    <div className="mx-auto flex w-full max-w-7xl justify-center px-4 pb-5 pt-1 sm:px-6 animate-contact-ad-enter">
      <a
        href="tel:0783018655"
        aria-label="Call WANLUOMOVIES support on 0783018655"
        className="inline-flex min-h-[44px] w-[30%] min-w-[128px] max-w-[360px] items-center justify-center rounded-full transition-transform hover:scale-[1.02] active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
      >
        {!imageError ? (
          <img
            src={CONTACT_AD_SRC}
            alt="Call 0783018655"
            decoding="async"
            onError={() => setImageError(true)}
            className="block h-auto w-full object-contain drop-shadow-[0_6px_16px_rgba(0,0,0,0.45)] select-none"
          />
        ) : (
          <span className="inline-flex w-full items-center justify-center rounded-full border border-yellow-400 bg-emerald-600 px-3 py-2 text-xs font-extrabold tracking-wide text-white shadow-lg">
            Call 0783018655
          </span>
        )}
      </a>
    </div>
  );
}
