import { useEffect, useState } from 'react';
import { X } from 'lucide-react';

interface SplashAdOverlayProps {
  durationSeconds?: number;
  onFinish: () => void;
}

const BANNER_SRC = '/assets/aistudio/Wanluomovies_Family_Entertainment_Banner_d6359e8a.png';

export function SplashAdOverlay({
  durationSeconds = 6,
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
      aria-label="Wanluomovies welcome promotion"
      onClick={handleDismiss}
      className={`fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4 sm:p-6 transition-opacity duration-200 motion-reduce:transition-none ${
        isExiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-2xl overflow-hidden rounded-2xl border border-white/20 bg-[#0059ea] text-white shadow-2xl"
      >
        {/* Top Overlay Bar: Countdown + Skip control */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-3 bg-gradient-to-b from-black/55 to-transparent p-2.5 sm:p-3">
          <span className="rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-white/95 tabular-nums backdrop-blur-sm">
            Ad · {secondsLeft}s
          </span>

          <button
            type="button"
            onClick={handleDismiss}
            className="pointer-events-auto inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-black/60 px-3.5 text-xs font-semibold text-white backdrop-blur-md transition-colors hover:bg-black/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-white whitespace-nowrap shrink-0"
            aria-label={`Skip ad (${secondsLeft} seconds remaining)`}
          >
            <span>Skip</span>
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Natural Banner-Sized Media */}
        {!imageError ? (
          <img
            src={BANNER_SRC}
            alt="Wanluomovies — Your Home of Great Entertainment. Movies, Live TV, Series, Anywhere, Anytime. Contact us: +256783018655 / 0748791234."
            referrerPolicy="no-referrer"
            onError={() => setImageError(true)}
            className="block w-full h-auto object-cover select-none"
          />
        ) : (
          <div className="flex aspect-video w-full flex-col items-center justify-center bg-gradient-to-br from-[#006bff] to-[#0040b8] p-6 text-center">
            <h2 className="font-display text-2xl font-bold tracking-tight text-white">
              Wanluomovies
            </h2>
            <p className="mt-1.5 text-sm font-medium text-white/90">
              Your Home of Great Entertainment
            </p>
            <p className="mt-2 text-xs font-semibold text-yellow-300">
              Contact us: +256783018655 / 0748791234
            </p>
          </div>
        )}

        {/* Bottom 6s Progress Bar */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-1 bg-white/25">
          <div className="h-full w-full origin-left bg-yellow-300 animate-splash-ad-progress" />
        </div>
      </div>
    </div>
  );
}
