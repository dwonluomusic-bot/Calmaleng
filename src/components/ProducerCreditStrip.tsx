import { useEffect, useState } from 'react';
import { Phone } from 'lucide-react';

const PRODUCERS = [
  { name: 'Producer Robinson', phone: '0783018655' },
  { name: 'Producer Tommis Brown', phone: '0786037459' },
] as const;
const VISIBLE_DURATION_MS = 60_000;
const COOLDOWN_DURATION_MS = 30_000;
const STORAGE_KEY = 'wanluomovies-producer-strip-cycle-v3';

type CyclePhase = 'visible' | 'hidden';

interface StoredCycleState {
  phase: CyclePhase;
  endsAtMs: number;
}

function readStoredCycleState(): StoredCycleState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredCycleState>;
    if (
      (parsed.phase === 'visible' || parsed.phase === 'hidden') &&
      typeof parsed.endsAtMs === 'number' &&
      Number.isFinite(parsed.endsAtMs)
    ) {
      return { phase: parsed.phase, endsAtMs: parsed.endsAtMs };
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function writeStoredCycleState(state: StoredCycleState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage write errors
  }
}

function resolveInitialCycleState(nowMs: number): StoredCycleState {
  const stored = readStoredCycleState();
  if (!stored) {
    const initial: StoredCycleState = {
      phase: 'visible',
      endsAtMs: nowMs + VISIBLE_DURATION_MS,
    };
    writeStoredCycleState(initial);
    return initial;
  }

  if (nowMs < stored.endsAtMs) {
    return stored;
  }

  if (stored.phase === 'visible') {
    const cooldownEndsAtMs = stored.endsAtMs + COOLDOWN_DURATION_MS;
    if (nowMs < cooldownEndsAtMs) {
      const hiddenState: StoredCycleState = {
        phase: 'hidden',
        endsAtMs: cooldownEndsAtMs,
      };
      writeStoredCycleState(hiddenState);
      return hiddenState;
    }
  }

  const freshVisible: StoredCycleState = {
    phase: 'visible',
    endsAtMs: nowMs + VISIBLE_DURATION_MS,
  };
  writeStoredCycleState(freshVisible);
  return freshVisible;
}

function MarqueePhrase({ hiddenFromScreenReaders = false }: { hiddenFromScreenReaders?: boolean }) {
  return (
    <div
      aria-hidden={hiddenFromScreenReaders || undefined}
      className="inline-flex shrink-0 items-center gap-3 px-6 text-[13px] sm:text-sm font-semibold tracking-[0.01em] text-foreground whitespace-nowrap"
    >
      {PRODUCERS.map((producer, index) => (
        <span key={producer.phone} className="inline-flex items-center gap-3">
          {index > 0 && (
            <span className="text-muted" aria-hidden="true">
              /
            </span>
          )}
          <a
            href={`tel:${producer.phone}`}
            tabIndex={hiddenFromScreenReaders ? -1 : undefined}
            aria-label={
              hiddenFromScreenReaders
                ? undefined
                : `Call ${producer.name} on ${producer.phone}`
            }
            className="inline-flex min-h-[44px] items-center gap-2 rounded-sm transition-colors hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <Phone className="h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
            <span>{producer.name}</span>
            <span className="tabular-nums">{producer.phone}</span>
          </a>
        </span>
      ))}
    </div>
  );
}

export function ProducerCreditStrip() {
  const [cycle, setCycle] = useState<StoredCycleState>(() =>
    resolveInitialCycleState(Date.now())
  );

  useEffect(() => {
    const remainingMs = Math.max(0, cycle.endsAtMs - Date.now());
    const timer = window.setTimeout(() => {
      const now = Date.now();
      const nextPhase: CyclePhase = cycle.phase === 'visible' ? 'hidden' : 'visible';
      const nextDuration =
        nextPhase === 'visible' ? VISIBLE_DURATION_MS : COOLDOWN_DURATION_MS;
      const nextState: StoredCycleState = {
        phase: nextPhase,
        endsAtMs: now + nextDuration,
      };
      writeStoredCycleState(nextState);
      setCycle(nextState);
    }, remainingMs);

    return () => window.clearTimeout(timer);
  }, [cycle]);

  if (cycle.phase !== 'visible') {
    return null;
  }

  return (
    <div className="border-y border-foreground/10 bg-panel/85">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="group relative flex min-h-[44px] w-full items-center overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 z-10 w-6 bg-gradient-to-r from-panel to-transparent sm:w-10"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 z-10 w-6 bg-gradient-to-l from-panel to-transparent sm:w-10"
          />
          <div className="animate-producer-marquee flex w-max items-center group-hover:[animation-play-state:paused] group-focus-within:[animation-play-state:paused]">
            <div className="flex shrink-0 items-center">
              <MarqueePhrase />
              <MarqueePhrase hiddenFromScreenReaders />
              <MarqueePhrase hiddenFromScreenReaders />
            </div>
            <div className="flex shrink-0 items-center" aria-hidden="true">
              <MarqueePhrase hiddenFromScreenReaders />
              <MarqueePhrase hiddenFromScreenReaders />
              <MarqueePhrase hiddenFromScreenReaders />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
