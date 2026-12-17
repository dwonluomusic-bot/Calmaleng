import { useEffect, useRef, useState } from 'react';
import { BRAND_LOGO_FALLBACK, BRAND_LOGO_SOURCE } from '../data/brand';

export type WelcomeAudioStatus = 'loading' | 'playing' | 'blocked' | 'ended';

interface OpeningAdOverlayProps {
  isReady?: boolean;
  minDurationMs?: number;
  maxDurationMs?: number;
  siteName?: string;
  onComplete: () => void;
}

export function OpeningAdOverlay({
  isReady = true,
  minDurationMs = 3000,
  maxDurationMs = 4500,
  siteName = 'Wanluomovies',
  onComplete,
}: OpeningAdOverlayProps) {
  const mountedAtRef = useRef<number>(Date.now());
  const [progress, setProgress] = useState(4);
  const [isClosing, setIsClosing] = useState(false);
  const [logoSrc, setLogoSrc] = useState(BRAND_LOGO_SOURCE);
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
      const minFraction = Math.min(1, elapsed / Math.max(1, minDurationMs));

      if (isReadyRef.current && elapsed >= minDurationMs) {
        setProgress(100);
        window.clearInterval(intervalId);
        window.setTimeout(dismiss, 140);
        return;
      }

      if (elapsed >= maxDurationMs) {
        setProgress(100);
        window.clearInterval(intervalId);
        window.setTimeout(dismiss, 140);
        return;
      }

      const targetCap = isReadyRef.current ? 99 : 88;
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
  }, [minDurationMs, maxDurationMs]);

  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - progress / 100);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={`Loading ${siteName}`}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#07090e] px-6 transition-opacity duration-300 ease-out ${
        isClosing ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Subtle radial glow behind spinner */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(234,88,12,0.16)_0%,rgba(251,149,77,0.05)_32%,transparent_68%)]"
      />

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
                <stop offset="0%" stopColor="#ea580c" />
                <stop offset="55%" stopColor="#fb954d" />
                <stop offset="100%" stopColor="#fde047" />
              </linearGradient>
            </defs>
            {/* Outer background track */}
            <circle
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              stroke="rgba(255,255,255,0.08)"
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
              stroke="rgba(251,149,77,0.35)"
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
              stroke="rgba(255,255,255,0.16)"
              strokeWidth="1.75"
              strokeDasharray="4 6"
            />
          </svg>

          {/* Center percentage readout */}
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-white tabular-nums">
              {progress}%
            </span>
          </div>
        </div>

        {/* Brand & Loading Label */}
        <div className="mt-6 flex items-center gap-2.5">
          <img
            src={logoSrc}
            onError={() => {
              if (logoSrc !== BRAND_LOGO_FALLBACK) {
                setLogoSrc(BRAND_LOGO_FALLBACK);
              }
            }}
            alt=""
            className="h-6 w-6 rounded-md object-contain"
          />
          <span className="font-display text-base sm:text-lg font-bold tracking-wide text-white">
            {siteName}
          </span>
        </div>

        <p className="mt-2 text-[11px] font-semibold uppercase tracking-[0.28em] text-[#fb954d]">
          Loading{progress < 100 ? '...' : ''}
        </p>

        {/* Horizontal progress bar */}
        <div
          aria-hidden="true"
          className="mt-4 h-1.5 w-56 sm:w-64 overflow-hidden rounded-full bg-white/10"
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#ea580c] via-[#fb954d] to-[#fde047] transition-[width] duration-150 ease-out"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>
    </div>
  );
}
