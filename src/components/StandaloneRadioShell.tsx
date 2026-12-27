import { ArrowLeft, Radio } from 'lucide-react';
import { LiveRadioPage } from './LiveRadioPage';
import { useLiveRadio } from '../hooks/useLiveRadio';

export function StandaloneRadioShell() {
  const radio = useLiveRadio();
  const stationName = radio.state.station.name || 'Wanluo 100.6 FM';
  const freq = `${radio.state.station.frequency} ${radio.state.station.unit}`;

  return (
    <div className="min-h-dvh w-full bg-background text-foreground flex flex-col">
      <header className="sticky top-0 z-30 border-b border-subtle bg-surface-strong/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand text-brand-foreground">
              <Radio className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 leading-tight">
              <p className="truncate font-display text-sm sm:text-base font-bold text-foreground">
                {stationName}
              </p>
              <p className="text-[11px] font-medium text-muted tabular-nums">
                {freq} · Live Broadcast
              </p>
            </div>
          </div>

          <a
            href="/"
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-subtle bg-surface px-3.5 text-xs font-semibold text-foreground hover:border-brand transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Open App</span>
          </a>
        </div>
      </header>

      <div className="flex-1">
        <LiveRadioPage radio={radio} user={null} isAdmin={false} />
      </div>
    </div>
  );
}
