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

  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - progress / 100);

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
              className="h-6 w-6 rounded-md object-contain"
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
          {/* Circular Loading Ring */}
          <div className="relative flex h-32 w-32 sm:h-36 sm:w-36 items-center justify-center">
            <svg
              className="h-full w-full -rotate-90"
              viewBox="0 0 120 120"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="wanluo-loading-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="var(--brand-ink, #c2410c)" />
                  <stop offset="55%" stopColor="var(--brand, #fb923c)" />
                  <stop offset="100%" stopColor="var(--brand-bright, #fed7aa)" />
                </linearGradient>
              </defs>
              {/* Outer background track */}
              <circle
                cx="60"
                cy="60"
                r={radius}
                fill="none"
                stroke="var(--border-subtle)"
                strokeWidth="6"
              />
              {/* Progress arc */}
              <circle
                cx="60"
                cy="60"
                r={radius}
                fill="none"
                stroke="url(#wanluo-loading-grad)"
                strokeWidth="6"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                className="transition-[stroke-dashoffset] duration-150 ease-out"
              />
            </svg>

            {/* Spinning outer orbit accent */}
            <svg
              className="absolute inset-0 h-full w-full animate-spin motion-reduce:animate-none"
              style={{ animationDuration: '2.2s' }}
              viewBox="0 0 120 120"
              aria-hidden="true"
            >
              <circle
                cx="60"
                cy="60"
                r="57"
                fill="none"
                stroke="color-mix(in srgb, var(--brand, #fb923c) 52%, transparent)"
                strokeWidth="1.5"
                strokeDasharray="24 72 10 72"
                strokeLinecap="round"
              />
            </svg>

            {/* Counter-rotating inner segmented ring */}
            <svg
              className="absolute inset-3.5 h-[calc(100%-1.75rem)] w-[calc(100%-1.75rem)] animate-spin motion-reduce:animate-none"
              style={{ animationDuration: '3.6s', animationDirection: 'reverse' }}
              viewBox="0 0 100 100"
              aria-hidden="true"
            >
              <circle
                cx="50"
                cy="50"
                r="42"
                fill="none"
                stroke="var(--border-subtle)"
                strokeWidth="1.75"
                strokeDasharray="4 6"
              />
            </svg>

            {/* Center percentage readout */}
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-foreground tabular-nums">
                {progress}%
              </span>
            </div>
          </div>

          {/* Brand & Loading Label */}
          <div className="mt-6 flex items-center gap-2.5">
            <img
              src={logoSrc}
              onError={() => {
                if (logoSrc !== fallbackLogo) {
                  setLogoSrc(fallbackLogo);
                }
              }}
              alt=""
              className="h-6 w-6 rounded-md object-contain"
            />
            <span className="font-display text-base sm:text-lg font-bold tracking-wide text-foreground">
              {resolvedSiteName}
            </span>
          </div>

          <p className="mt-2 text-[11px] font-semibold uppercase tracking-[0.28em] text-brand-ink">
            {topLabelText}
            {progress < 100 ? '...' : ''}
          </p>

          {/* Horizontal progress bar */}
          <div
            aria-hidden="true"
            className="mt-4 h-1.5 w-56 sm:w-64 overflow-hidden rounded-full bg-subtle"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-[var(--brand-ink)] via-[var(--brand)] to-[var(--brand-bright)] transition-[width] duration-150 ease-out"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
