import { Radio, Square, Volume2, VolumeX } from 'lucide-react';
import type { UseLiveRadioResult } from '../hooks/useLiveRadio';

interface RadioMiniPlayerProps {
  radio: UseLiveRadioResult;
  onOpenRadioPage: () => void;
}

export function RadioMiniPlayer({ radio, onOpenRadioPage }: RadioMiniPlayerProps) {
  if (!radio.isTunedIn) return null;

  const { state, isMuted, isPlaying } = radio;
  const isLive = state.mode === 'live' && Boolean(state.liveShow);
  const title = isLive
    ? state.liveShow!.title
    : state.currentTrack?.title || state.station.name;

  return (
    <div
      role="region"
      aria-label="Wanluo 100.6 FM mini player"
      className="fixed bottom-[calc(64px+env(safe-area-inset-bottom))] left-3 right-3 z-30 mx-auto max-w-md lg:bottom-5 lg:left-auto lg:right-5 lg:w-[360px]"
    >
      <div className="flex h-[52px] items-center gap-3 rounded-2xl border border-subtle bg-surface-strong/95 px-3 shadow-lg backdrop-blur-md">
        <button
          type="button"
          onClick={onOpenRadioPage}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand text-brand-foreground">
            <Radio className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold text-brand-ink tabular-nums leading-tight">
              {isLive && (
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-red-500" aria-hidden="true" />
              )}
              <span>
                {state.station.frequency} {state.station.unit} · {isLive ? 'On Air' : isPlaying ? 'Auto-DJ' : 'Tuned In'}
              </span>
            </span>
            <span className="block truncate text-xs font-medium text-foreground leading-tight">
              {title}
            </span>
          </span>
        </button>

        <button
          type="button"
          onClick={radio.toggleMute}
          aria-label={isMuted ? 'Unmute radio' : 'Mute radio'}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-surface hover:text-foreground transition-colors"
        >
          {isMuted ? (
            <VolumeX className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Volume2 className="h-4 w-4" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={radio.stopListening}
          aria-label="Stop radio"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-surface hover:text-rose-500 transition-colors"
        >
          <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
