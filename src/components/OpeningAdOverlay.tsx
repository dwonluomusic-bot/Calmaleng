import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

interface OpeningAdOverlayProps {
  durationMs?: number;
  imageSrc?: string;
  onComplete: () => void;
}

const DEFAULT_AD_IMAGE = '/assets/aistudio/Wanluomovies_Family_Entertainment_Banner_d6359e8a.png';

export function OpeningAdOverlay({
  durationMs = 4000,
  imageSrc = DEFAULT_AD_IMAGE,
  onComplete,
}: OpeningAdOverlayProps) {
  const [secondsLeft, setSecondsLeft] = useState(() => Math.max(1, Math.ceil(durationMs / 1000)));
  const [isClosing, setIsClosing] = useState(false);
  const [progressStarted, setProgressStarted] = useState(false);
  const completedRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const dismiss = () => {
    if (completedRef.current) return;
    completedRef.current = true;
    setIsClosing(true);
    window.setTimeout(() => {
      onCompleteRef.current();
    }, 280);
  };

  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      setProgressStarted(true);
    });

    const startedAt = Date.now();
    const intervalId = window.setInterval(() => {
      const remainingMs = Math.max(0, durationMs - (Date.now() - startedAt));
      setSecondsLeft(Math.max(1, Math.ceil(remainingMs / 1000)));
    }, 200);

    const fadeTimer = window.setTimeout(() => {
      if (completedRef.current) return;
      completedRef.current = true;
      setIsClosing(true);
    }, Math.max(0, durationMs - 280));

    const finishTimer = window.setTimeout(() => {
      onCompleteRef.current();
    }, durationMs);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        dismiss();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearInterval(intervalId);
      window.clearTimeout(fadeTimer);
      window.clearTimeout(finishTimer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [durationMs]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Wanluomovies welcome advertisement"
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[radial-gradient(circle_at_center,#006bff_0%,#0049c7_65%,#002e8a_100%)] px-3 py-4 sm:px-6 transition-opacity duration-300 ease-out ${
        isClosing ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div className="absolute inset-x-0 top-0 flex items-center justify-between px-4 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6">
        <span className="text-xs font-medium tracking-wide text-white/85">
          Wanluomovies · Welcome
        </span>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Skip advertisement"
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-white/25 bg-black/35 px-4 text-xs font-semibold text-white backdrop-blur-sm tabular-nums transition-colors hover:bg-black/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <span>Skip ({secondsLeft}s)</span>
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      <div className="flex w-full max-w-6xl items-center justify-center">
        <img
          src={imageSrc}
          alt="Wanluomovies — Your Home of Great Entertainment. Movies, Live TV, Series, Anywhere, Anytime. Contact +256783018655 or 0748791234."
          className="max-h-[80dvh] w-full rounded-xl object-contain shadow-2xl shadow-black/35 sm:rounded-2xl"
        />
      </div>

      <div
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-1 bg-white/20"
      >
        <div
          className={`h-full w-full origin-left bg-[#fde047] transition-transform duration-[4000ms] ease-linear ${
            progressStarted ? 'scale-x-100' : 'scale-x-0'
          }`}
        />
      </div>
    </div>
  );
}
