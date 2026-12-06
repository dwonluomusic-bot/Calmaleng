import { useEffect, useState } from 'react';
import { X } from 'lucide-react';

interface SplashAdOverlayProps {
  durationSeconds?: number;
  onFinish: () => void;
}

const BANNER_SRC = '/assets/aistudio/Wanluomovies_Family_Entertainment_Banner_d6359e8a.png';

export function SplashAdOverlay({
  durationSeconds = 5,
  onFinish,
}: SplashAdOverlayProps) {
  const [secondsLeft, setSecondsLeft] = useState(durationSeconds);
  const [isExiting, setIsExiting] = useState(false);
  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    const startTime = Date.now();
    const totalMs = durationSeconds * 1000;

    const intervalId = window.setInterval(() => {
      const elapsed = Date.now() - startTime;
      const remaining = Math.max(0, Math.ceil((totalMs - elapsed) / 1000));
      setSecondsLeft(remaining);

      if (elapsed >= totalMs) {
        window.clearInterval(intervalId);
        setIsExiting(true);
      }
    }, 200);

    return () => window.clearInterval(intervalId);
  }, [durationSeconds]);

  useEffect(() => {
    if (!isExiting) return;
    const timeoutId = window.setTimeout(() => {
      onFinish();
    }, 220);
    return () => window.clearTimeout(timeoutId);
  }, [isExiting, onFinish]);

  const handleDismiss = () => {
    setIsExiting(true);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="WANLUOMOVIES welcome promotion"
      onClick={handleDismiss}
      className={`fixed inset-0 z-50 flex h-dvh w-full flex-col overflow-hidden bg-gradient-to-b from-[#006bff] via-[#0059ea] to-[#0045c4] text-white transition-opacity duration-200 motion-reduce:transition-none ${
        isExiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative flex h-full w-full flex-1 items-center justify-center overflow-hidden"
      >
        {/* Top Overlay Bar: Countdown + Skip control */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-3 bg-gradient-to-b from-black/55 to-transparent px-4 pb-6 pt-[calc(14px+env(safe-area-inset-top))] sm:px-6">
          <span className="rounded-full bg-black/55 px-3 py-1.5 text-xs font-semibold tracking-wide text-white/95 tabular-nums backdrop-blur-sm">
            Ad · {secondsLeft}s
          </span>

          <button
            type="button"
            onClick={handleDismiss}
            className="pointer-events-auto inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-black/60 px-4 text-xs font-semibold text-white backdrop-blur-md transition-colors hover:bg-black/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-white whitespace-nowrap shrink-0"
            aria-label={`Skip ad (${secondsLeft} seconds remaining)`}
          >
            <span>Skip</span>
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Full-Screen Media */}
        {!imageError ? (
          <img
            src={BANNER_SRC}
            alt="WANLUOMOVIES — Your Home of Great Entertainment. Movies, Live TV, Series, Anywhere, Anytime. Contact us: +256783018655 / 0748791234."
            referrerPolicy="no-referrer"
            onError={() => setImageError(true)}
            className="block h-full w-full object-contain select-none"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center">
            <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight uppercase text-white">
              WANLUOMOVIES
            </h2>
            <p className="mt-2 text-base sm:text-lg font-medium text-white/90">
              Your Home of Great Entertainment
            </p>
            <p className="mt-3 text-sm font-semibold text-yellow-300">
              Contact us: +256783018655 / 0748791234
            </p>
          </div>
        )}

        {/* Bottom 5s Progress Bar */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 pb-[env(safe-area-inset-bottom)]">
          <div className="h-1.5 w-full bg-white/25">
            <div
              className="h-full w-full origin-left bg-yellow-300 animate-splash-ad-progress"
              style={{ animationDuration: `${durationSeconds}s` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
