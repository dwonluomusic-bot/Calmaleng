import { useEffect, useState } from 'react';
import { X } from 'lucide-react';

interface SplashAdOverlayProps {
  durationSeconds?: number;
  onFinish: () => void;
}

const BANNER_SRC = '/assets/aistudio/Wanluomovies_Family_Entertainment_Banner_d6359e8a.png';

export function SplashAdOverlay({
  durationSeconds = 10,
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
      className={`fixed inset-0 z-50 flex flex-col justify-between bg-gradient-to-b from-[#006bff] via-[#0059ea] to-[#0040b8] text-white transition-opacity duration-200 motion-reduce:transition-none pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] ${
        isExiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Top Bar: Countdown + Skip control */}
      <div className="relative z-10 flex items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <span className="text-xs font-medium tracking-wide text-white/90 tabular-nums">
          Ad · {secondsLeft}s
        </span>

        <button
          type="button"
          onClick={handleDismiss}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-full bg-black/45 px-4 py-2 text-xs font-semibold text-white backdrop-blur-md transition-colors hover:bg-black/65 focus:outline-none focus-visible:ring-2 focus-visible:ring-white whitespace-nowrap shrink-0"
          aria-label={`Skip ad (${secondsLeft} seconds remaining)`}
        >
          <span>Skip</span>
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Main Banner Canvas */}
      <div className="relative flex flex-1 items-center justify-center px-2 sm:px-6 overflow-hidden">
        {!imageError ? (
          <img
            src={BANNER_SRC}
            alt="Wanluomovies — Your Home of Great Entertainment. Movies, Live TV, Series, Anywhere, Anytime. Contact us: +256783018655 / 0748791234."
            referrerPolicy="no-referrer"
            onError={() => setImageError(true)}
            className="max-h-full w-full max-w-6xl object-contain select-none"
          />
        ) : (
          <div className="mx-auto max-w-xl rounded-2xl border border-white/20 bg-black/30 p-8 text-center backdrop-blur-md">
            <h1 className="font-display text-3xl font-bold tracking-tight text-white">
              Wanluomovies
            </h1>
            <p className="mt-2 text-base font-medium text-white/90">
              Your Home of Great Entertainment
            </p>
            <p className="mt-3 text-sm text-yellow-300 font-semibold">
              Contact us: +256783018655 / 0748791234
            </p>
            <p className="mt-4 text-xs text-white/80">
              Movies · Live TV · Series · Anywhere, Anytime
            </p>
          </div>
        )}
      </div>

      {/* Bottom 10s Progress Bar */}
      <div className="relative z-10 px-4 pb-4 pt-2 sm:px-6">
        <div className="mx-auto max-w-6xl overflow-hidden rounded-full bg-white/20 h-1.5">
          <div className="h-full w-full origin-left bg-yellow-300 animate-splash-ad-progress" />
        </div>
      </div>
    </div>
  );
}
