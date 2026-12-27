import { useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  Headphones,
  Play,
  Radio,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import studioHeroImg from '../assets/images/wanluo_radio_studio_1798412193606.jpg';
import {
  DEFAULT_RADIO_STATE,
  fetchRadioState,
  getRadioPublicUrls,
  getRadioWsUrl,
  type PublicRadioState,
} from '../services/radioService';

export function RadioEmbedPlayer() {
  const [state, setState] = useState<PublicRadioState>(DEFAULT_RADIO_STATE);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let active = true;
    void fetchRadioState()
      .then((next) => {
        if (active) setState(next);
      })
      .catch(() => undefined);

    const wsUrl = getRadioWsUrl('/ws/radio');
    if (!wsUrl) return;
    const ws = new WebSocket(wsUrl);
    ws.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      try {
        const msg = JSON.parse(event.data) as {
          type?: string;
          state?: PublicRadioState;
          listenerCount?: number;
        };
        if (msg.type === 'radio:state' && msg.state) {
          setState(msg.state);
        } else if (msg.type === 'radio:listeners' && typeof msg.listenerCount === 'number') {
          setState((prev) => ({ ...prev, listenerCount: msg.listenerCount! }));
        }
      } catch {
        // Ignore malformed control frame
      }
    };
    return () => {
      active = false;
      ws.close();
    };
  }, []);

  const urls = getRadioPublicUrls(state.externalStream?.publicStreamUrl);
  const isLive = state.mode === 'live' && Boolean(state.liveShow);
  const isRelayLive = state.relayStatus?.state === 'live';
  const showTitle = isLive
    ? state.liveShow!.title
    : state.currentTrack?.title || state.station.name;
  const subTitle = isLive
    ? `Live Host: ${state.liveShow!.host}`
    : state.currentTrack?.artist || state.station.tagline;

  const handleTogglePlay = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    setErrorMsg('');
    if (isPlaying) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      setIsPlaying(false);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      audio.src = `${urls.primaryStreamUrl}?t=${Date.now()}`;
      audio.muted = isMuted;
      await audio.play();
      setIsPlaying(true);
    } catch {
      setErrorMsg('Tap again to start the live stream.');
      setIsPlaying(false);
    } finally {
      setIsLoading(false);
    }
  };

  const handleToggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    if (audioRef.current) audioRef.current.muted = next;
  };

  return (
    <div className="min-h-screen w-full bg-background p-2 sm:p-3 flex items-center justify-center">
      <audio
        ref={audioRef}
        preload="none"
        onPlaying={() => {
          setIsPlaying(true);
          setIsLoading(false);
        }}
        onPause={() => setIsPlaying(false)}
        onError={() => {
          setIsPlaying(false);
          setIsLoading(false);
          setErrorMsg('Stream unavailable right now.');
        }}
      />

      <div className="w-full max-w-2xl rounded-2xl border border-subtle bg-surface-strong p-3 sm:p-4 shadow-sm flex items-center gap-3 sm:gap-4">
        <div className="relative h-16 w-16 sm:h-20 sm:w-20 shrink-0 overflow-hidden rounded-xl bg-surface">
          <img
            src={studioHeroImg}
            alt="Wanluo 100.6 FM studio"
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-black/25 flex items-center justify-center">
            <Radio className="h-6 w-6 text-white drop-shadow" aria-hidden="true" />
          </div>
        </div>

        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold text-brand-ink tabular-nums">
            {(isLive || isRelayLive) && (
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-red-500" aria-hidden="true" />
            )}
            <span>
              {state.station.frequency} {state.station.unit}
            </span>
            <span aria-hidden="true" className="text-muted">·</span>
            <span className={isLive ? 'text-red-500' : 'text-muted'}>
              {isLive ? 'On Air Live' : state.mode === 'autodj' ? 'Auto-DJ' : 'Standby'}
            </span>
            <span aria-hidden="true" className="text-muted">·</span>
            <span className="inline-flex items-center gap-1 text-muted font-medium">
              <Headphones className="h-3 w-3" aria-hidden="true" />
              {state.listenerCount}
            </span>
          </div>
          <p className="truncate font-display text-sm sm:text-base font-bold text-foreground">
            {showTitle}
          </p>
          <p className="truncate text-xs text-muted">
            {errorMsg || subTitle}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={isMuted ? 'Unmute' : 'Mute'}
            className="hidden sm:flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:bg-surface hover:text-foreground transition-colors"
          >
            {isMuted ? (
              <VolumeX className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Volume2 className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => void handleTogglePlay()}
            aria-label={isPlaying ? 'Stop radio' : 'Play live radio'}
            className="inline-flex h-12 min-w-[48px] items-center justify-center gap-2 rounded-xl bg-brand px-3.5 sm:px-4 text-xs sm:text-sm font-semibold text-brand-foreground hover:bg-brand-secondary transition-colors whitespace-nowrap"
          >
            {isPlaying ? (
              <>
                <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                <span className="hidden sm:inline">Stop</span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                <span className="hidden sm:inline">{isLoading ? 'Loading…' : 'Listen'}</span>
              </>
            )}
          </button>

          <a
            href={urls.standaloneUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open full Wanluo 100.6 FM radio page"
            className="hidden sm:flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:bg-surface hover:text-foreground transition-colors"
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </a>
        </div>
      </div>
    </div>
  );
}
