import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { DEFAULT_WELCOME_AD, type WelcomeAdSettings } from '../data/siteAppearance';

export type WelcomeAudioStatus = 'loading' | 'playing' | 'blocked' | 'ended';

interface OpeningAdOverlayProps {
  durationMs?: number;
  audioStatus: WelcomeAudioStatus;
  audioStartedAtMs: number | null;
  onUnlockSound?: () => void;
  onSkip: () => void;
  imageSrc?: string;
  welcomeAd?: WelcomeAdSettings;
  siteName?: string;
  onComplete: () => void;
}

export function OpeningAdOverlay({
  durationMs = 13600,
  audioStatus,
  audioStartedAtMs,
  onUnlockSound,
  onSkip,
  imageSrc,
  welcomeAd = DEFAULT_WELCOME_AD,
  siteName = 'Wanluomovies',
  onComplete,
}: OpeningAdOverlayProps) {
  const mountedAtRef = useRef<number>(Date.now());
  const [secondsLeft, setSecondsLeft] = useState(() => Math.max(1, Math.ceil(durationMs / 1000)));
  const [isClosing, setIsClosing] = useState(false);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const completedRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  const onSkipRef = useRef(onSkip);
  onCompleteRef.current = onComplete;
  onSkipRef.current = onSkip;

  const isAudioActive = audioStatus === 'playing';
  const timelineOriginMs = isAudioActive && audioStartedAtMs ? audioStartedAtMs : mountedAtRef.current;
  const resolvedImageSrc = imageSrc || welcomeAd.imageUrl || DEFAULT_WELCOME_AD.imageUrl;
  const resolvedImageAlt = welcomeAd.imageAlt || DEFAULT_WELCOME_AD.imageAlt;
  const resolvedTopLabel = welcomeAd.topLabel;
  const showSkip = welcomeAd.showSkipButton !== false;
  const skipLabel = welcomeAd.skipButtonLabel || 'Skip';

  const dismiss = (skipped: boolean) => {
    if (completedRef.current) return;
    completedRef.current = true;
    if (skipped) {
      onSkipRef.current();
    }
    setIsClosing(true);
    window.setTimeout(() => {
      onCompleteRef.current();
    }, 280);
  };

  useEffect(() => {
    if (audioStatus === 'ended') {
      dismiss(false);
    }
  }, [audioStatus]);

  useEffect(() => {
    const updateCountdown = () => {
      const remainingMs = Math.max(0, durationMs - (Date.now() - timelineOriginMs));
      setSecondsLeft(Math.max(1, Math.ceil(remainingMs / 1000)));
      if (remainingMs <= 0 && !isAudioActive) {
        dismiss(false);
      }
    };

    updateCountdown();
    const intervalId = window.setInterval(updateCountdown, 200);

    // Safety fallback if audio is active and 'ended' does not fire on time
    const safetyTimer = window.setTimeout(
      () => {
        dismiss(false);
      },
      Math.max(1000, durationMs - (Date.now() - timelineOriginMs) + 1200)
    );

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        dismiss(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.clearInterval(intervalId);
      window.clearTimeout(safetyTimer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [durationMs, timelineOriginMs, isAudioActive]);

  useEffect(() => {
    const bar = progressBarRef.current;
    if (!bar) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion || typeof bar.animate !== 'function') {
      bar.classList.remove('scale-x-0');
      bar.classList.add('scale-x-100');
      return;
    }

    const elapsedMs = Math.max(0, Date.now() - timelineOriginMs);
    const startProgress = Math.min(1, elapsedMs / Math.max(1, durationMs));
    const remainingMs = Math.max(50, durationMs - elapsedMs);

    const animation = bar.animate(
      [{ transform: `scaleX(${startProgress})` }, { transform: 'scaleX(1)' }],
      {
        duration: remainingMs,
        easing: 'linear',
        fill: 'forwards',
      }
    );

    return () => {
      animation.cancel();
    };
  }, [durationMs, timelineOriginMs]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${siteName} welcome advertisement`}
      onClick={() => {
        if (!isAudioActive) {
          onUnlockSound?.();
        }
      }}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[radial-gradient(circle_at_center,#006bff_0%,#0049c7_65%,#002e8a_100%)] px-3 py-4 sm:px-6 transition-opacity duration-300 ease-out ${
        isClosing ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-2 px-4 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6">
        <span className="text-xs font-medium tracking-wide text-white/85 truncate">
          {resolvedTopLabel}
        </span>
        {showSkip && (
          <button
            type="button"
            data-welcome-skip="true"
            onClick={(event) => {
              event.stopPropagation();
              dismiss(true);
            }}
            aria-label="Skip advertisement"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-white/25 bg-black/35 px-4 text-xs font-semibold text-white backdrop-blur-sm tabular-nums transition-colors hover:bg-black/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white whitespace-nowrap shrink-0"
          >
            <span>
              {skipLabel} ({secondsLeft}s)
            </span>
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {resolvedImageSrc && (
        <div className="flex w-full max-w-6xl items-center justify-center">
          <img
            src={resolvedImageSrc}
            referrerPolicy="no-referrer"
            alt={resolvedImageAlt}
            className="max-h-[80dvh] w-full rounded-xl object-contain shadow-2xl shadow-black/35 sm:rounded-2xl"
          />
        </div>
      )}

      <div
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-1 bg-white/20"
      >
        <div
          ref={progressBarRef}
          className="h-full w-full origin-left scale-x-0 bg-[#fde047]"
        />
      </div>
    </div>
  );
}
