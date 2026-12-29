import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ExternalLink, X } from 'lucide-react';
import type { CatalogItem } from '../data/catalog';
import { BRAND_LOGO_FALLBACK, BRAND_LOGO_SOURCE } from '../data/brand';
import type { PromoAdItem, SiteBrandingSettings, WelcomeAdSettings } from '../data/siteAppearance';
import { ResilientPosterImage } from './ResilientPosterImage';

export type WelcomeAudioStatus = 'loading' | 'playing' | 'blocked' | 'ended';

interface OpeningAdOverlayProps {
  isReady?: boolean;
  minDurationMs?: number;
  maxDurationMs?: number;
  siteName?: string;
  branding?: SiteBrandingSettings;
  welcomeAd?: WelcomeAdSettings;
  promoAds?: PromoAdItem[];
  catalogById?: Map<string, CatalogItem>;
  onSelectItem?: (item: CatalogItem) => void;
  onComplete: () => void;
}

export function OpeningAdOverlay({
  isReady = true,
  minDurationMs = 3000,
  maxDurationMs = 4500,
  siteName = 'Wanluomovies',
  branding,
  welcomeAd,
  promoAds,
  catalogById,
  onSelectItem,
  onComplete,
}: OpeningAdOverlayProps) {
  const mountedAtRef = useRef<number>(Date.now());
  const [progress, setProgress] = useState(4);
  const [isClosing, setIsClosing] = useState(false);

  const primaryLogo = branding?.logoUrl?.trim() || BRAND_LOGO_SOURCE;
  const fallbackLogo = branding?.logoFallbackUrl?.trim() || BRAND_LOGO_FALLBACK;
  const [logoSrc, setLogoSrc] = useState(primaryLogo);

  useEffect(() => {
    setLogoSrc(primaryLogo);
  }, [primaryLogo]);

  const resolvedMinMs = welcomeAd
    ? Math.min(60000, Math.max(3000, Math.round((welcomeAd.durationSeconds || 3) * 1000)))
    : minDurationMs;
  const resolvedMaxMs = Math.max(resolvedMinMs + 1500, maxDurationMs);

  const resolvedSiteName = branding?.siteName?.trim() || siteName;
  const topLabelText = welcomeAd?.topLabel?.trim() || 'Loading';
  const showSkipButton = Boolean(welcomeAd?.showSkipButton);
  const skipLabel = welcomeAd?.skipButtonLabel?.trim() || 'Skip';

  const activeWelcomePromo = promoAds?.find(
    (ad) => ad.active && ad.placement === 'welcome' && Boolean(ad.imageUrl?.trim())
  );
  const customBannerUrl =
    activeWelcomePromo?.imageUrl?.trim() ||
    (welcomeAd?.enabled ? welcomeAd.imageUrl?.trim() : '');
  const showWelcomeBanner = Boolean(customBannerUrl);
  const linkedCatalogItem =
    activeWelcomePromo?.catalogItemId && catalogById
      ? catalogById.get(activeWelcomePromo.catalogItemId)
      : undefined;

  const completedRef = useRef(false);
  const isReadyRef = useRef(isReady);
  isReadyRef.current = isReady;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const dismiss = () => {
    if (completedRef.current) return;
    completedRef.current = true;
    setProgress(100);
    setIsClosing(true);
    window.setTimeout(() => {
      onCompleteRef.current();
    }, 260);
  };

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      const elapsed = Date.now() - mountedAtRef.current;
      const minFraction = Math.min(1, elapsed / Math.max(1, resolvedMinMs));

      if ((isReadyRef.current || showWelcomeBanner) && elapsed >= resolvedMinMs) {
        setProgress(100);
        window.clearInterval(intervalId);
        window.setTimeout(dismiss, 140);
        return;
      }

      if (elapsed >= resolvedMaxMs) {
        setProgress(100);
        window.clearInterval(intervalId);
        window.setTimeout(dismiss, 140);
        return;
      }

      const targetCap = isReadyRef.current || showWelcomeBanner ? 99 : 88;
      const nextValue = Math.min(targetCap, Math.max(4, Math.round(minFraction * targetCap)));
      setProgress((prev) => (nextValue > prev ? nextValue : prev));
    }, 50);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        dismiss();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [resolvedMinMs, resolvedMaxMs, showWelcomeBanner]);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={`${topLabelText} ${resolvedSiteName}`}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-background px-3 py-4 sm:px-6 transition-opacity duration-300 ease-out ${
        isClosing ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Ambient soft pastel backdrop */}
      <div aria-hidden="true" className="luo-ambient-backdrop !absolute" />

      {showSkipButton && (
        <button
          type="button"
          onClick={dismiss}
          className="absolute top-4 right-4 sm:top-6 sm:right-6 z-20 inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-subtle glass-panel px-4 text-xs font-semibold text-foreground transition-colors hover:border-brand hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <span>{skipLabel}</span>
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}

      {showWelcomeBanner && customBannerUrl ? (
        <div className="relative z-10 flex w-full max-w-[360px] sm:max-w-[384px] md:max-w-[920px] flex-col items-center text-center space-y-4">
          <div className="flex items-center gap-2.5">
            <img
              src={logoSrc}
              onError={() => {
                if (logoSrc !== fallbackLogo) {
                  setLogoSrc(fallbackLogo);
                }
              }}
              alt=""
              className="h-7 w-7 rounded-full bg-black object-cover ring-1 ring-black/10"
            />
            <span className="font-display text-sm sm:text-base font-bold tracking-wide text-foreground">
              {resolvedSiteName}
            </span>
          </div>

          <div className="relative w-full overflow-hidden rounded-2xl border border-glass-edge glass-panel-strong shadow-2xl">
            <ResilientPosterImage
              src={customBannerUrl}
              alt={
                activeWelcomePromo?.title ||
                welcomeAd?.imageAlt ||
                `${resolvedSiteName} welcome banner`
              }
              className="h-[205px] md:h-[445px] max-h-[68dvh] w-full object-contain bg-[#1f140c]"
            />
            {(activeWelcomePromo?.title || activeWelcomePromo?.subtitle || linkedCatalogItem || activeWelcomePromo?.linkUrl) && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-subtle bg-surface-strong px-4 py-3.5 text-left">
                <div className="min-w-0">
                  {activeWelcomePromo?.title && (
                    <p className="font-display text-sm sm:text-base font-bold text-foreground truncate">
                      {activeWelcomePromo.title}
                    </p>
                  )}
                  {activeWelcomePromo?.subtitle && (
                    <p className="text-xs text-muted line-clamp-2 mt-0.5">
                      {activeWelcomePromo.subtitle}
                    </p>
                  )}
                </div>
                {linkedCatalogItem && onSelectItem ? (
                  <button
                    type="button"
                    onClick={() => onSelectItem(linkedCatalogItem)}
                    className="h-9 px-4 rounded-full bg-brand text-brand-foreground text-xs font-bold inline-flex items-center gap-1.5 shrink-0 self-start sm:self-center"
                  >
                    <span>{activeWelcomePromo?.ctaLabel || 'Watch Now'}</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : activeWelcomePromo?.linkUrl ? (
                  <a
                    href={activeWelcomePromo.linkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-9 px-4 rounded-full bg-brand text-brand-foreground text-xs font-bold inline-flex items-center gap-1.5 shrink-0 self-start sm:self-center"
                  >
                    <span>{activeWelcomePromo.ctaLabel || 'Learn More'}</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            )}
          </div>

          <div className="w-full max-w-sm space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-brand-ink">
              {topLabelText}
              {progress < 100 ? '...' : ''}
            </p>
            <div
              aria-hidden="true"
              className="h-1.5 w-full overflow-hidden rounded-full bg-subtle"
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-[var(--brand-ink)] via-[var(--brand)] to-[var(--brand-bright)] transition-[width] duration-150 ease-out"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="relative flex flex-col items-center text-center">
          {/* Chasing-dot loader ring around the brand logo */}
          <div className="relative flex h-40 w-40 sm:h-44 sm:w-44 items-center justify-center">
            {Array.from({ length: 12 }).map((_, index) => {
              const angleDeg = index * 30 - 90;
              const angleRad = (angleDeg * Math.PI) / 180;
              const dotRadiusPct = 44;
              const leftPct = 50 + Math.cos(angleRad) * dotRadiusPct;
              const topPct = 50 + Math.sin(angleRad) * dotRadiusPct;
              const palette = [
                '#7c3aed',
                '#9333ea',
                '#c026d3',
                '#db2777',
                '#e11d48',
                '#f43f5e',
                '#f97316',
                '#fb923c',
                '#f59e0b',
                '#facc15',
                '#ec4899',
                '#8b5cf6',
              ];
              return (
                <span
                  key={index}
                  aria-hidden="true"
                  className="animate-loader-dot-chase absolute h-3 w-3 sm:h-3.5 sm:w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
                  style={{
                    left: `${leftPct}%`,
                    top: `${topPct}%`,
                    backgroundColor: palette[index],
                    boxShadow: `0 0 12px ${palette[index]}88`,
                    animationDelay: `${-(12 - index) * (1.1 / 12)}s`,
                  }}
                />
              );
            })}

            {/* Subtle soft glow behind brand badge */}
            <div
              aria-hidden="true"
              className="absolute h-24 w-24 sm:h-28 sm:w-28 rounded-full opacity-35 blur-xl"
              style={{
                background: 'linear-gradient(135deg, #7c3aed 0%, #ec4899 50%, #f97316 100%)',
              }}
            />

            {/* Centered Brand Logo */}
            <div className="animate-loader-logo-pulse relative flex h-24 w-24 sm:h-28 sm:w-28 items-center justify-center overflow-hidden rounded-full bg-black shadow-xl ring-2 ring-black/15">
              <img
                src={logoSrc}
                onError={() => {
                  if (logoSrc !== fallbackLogo) {
                    setLogoSrc(fallbackLogo);
                  }
                }}
                alt={`${resolvedSiteName} logo`}
                className="h-full w-full object-cover"
              />
            </div>
          </div>

          {/* Brand name */}
          <span className="mt-5 font-display text-lg sm:text-xl font-extrabold tracking-tight text-foreground">
            {resolvedSiteName}
          </span>

          {/* Loading label with bouncing dots */}
          <div className="mt-2 flex items-center justify-center gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-muted tabular-nums">
              {topLabelText} {progress}%
            </p>
            <span aria-hidden="true" className="inline-flex items-center gap-1">
              <span
                className="animate-loader-bounce-dot h-1.5 w-1.5 rounded-full bg-[#9333ea]"
                style={{ animationDelay: '0s' }}
              />
              <span
                className="animate-loader-bounce-dot h-1.5 w-1.5 rounded-full bg-[#ec4899]"
                style={{ animationDelay: '0.16s' }}
              />
              <span
                className="animate-loader-bounce-dot h-1.5 w-1.5 rounded-full bg-[#f97316]"
                style={{ animationDelay: '0.32s' }}
              />
            </span>
          </div>

          {/* Horizontal brand gradient progress bar */}
          <div
            aria-hidden="true"
            className="mt-4 h-1.5 w-56 sm:w-64 overflow-hidden rounded-full bg-subtle"
          >
            <div
              className="h-full rounded-full transition-[width] duration-150 ease-out"
              style={{
                width: `${progress}%`,
                background: 'linear-gradient(90deg, #7c3aed 0%, #ec4899 52%, #f97316 84%, #facc15 100%)',
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
