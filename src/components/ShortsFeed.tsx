import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Film,
  Lock,
  Pause,
  Play,
  Share2,
  Sparkles,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { CatalogItem } from '../data/catalog';
import { sanitizeMediaUrl } from '../services/firestoreService';
import { formatPlaybackClock } from '../utils/mediaDuration';
import { ResilientPosterImage } from './ResilientPosterImage';

const FREE_SHORT_LIMIT_SECONDS = 120;
const SHORTS_WATCHED_STORAGE_KEY = 'wanluomovies-shorts-watched-v1';

function readStoredWatchedSeconds(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(SHORTS_WATCHED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [id, val] of Object.entries(parsed)) {
      if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
        out[id] = Math.min(FREE_SHORT_LIMIT_SECONDS, val);
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeStoredWatchedSeconds(map: Record<string, number>): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(SHORTS_WATCHED_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function isDirectVideoFile(url: string): boolean {
  if (!url) return false;
  if (url.startsWith('/uploads/') || url.startsWith('/api/media/drive-mp4/')) return true;
  if (url.startsWith('/api/media/r2/')) {
    return /\.(mp4|webm|mov|m4v|ogg)(\?.*)?$/i.test(url);
  }
  try {
    const parsed = new URL(url);
    const decodedPath = decodeURIComponent(parsed.pathname);
    return /\.(mp4|webm|mov|m4v|ogg|ogv)$/i.test(decodedPath);
  } catch {
    return /\.(mp4|webm|mov|m4v|ogg|ogv)(\?.*)?$/i.test(url);
  }
}

function isHlsStream(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url, typeof window !== 'undefined' ? window.location.origin : 'https://localhost');
    return /\.m3u8$/i.test(decodeURIComponent(parsed.pathname));
  } catch {
    return /\.m3u8(\?.*)?$/i.test(url);
  }
}

function toShortEmbedUrl(url: string, muted: boolean): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    const host = parsed.hostname.toLowerCase();
    const muteParam = muted ? '1' : '0';
    if (host.includes('youtube.com')) {
      if (parsed.pathname.startsWith('/shorts/')) {
        const vid = parsed.pathname.replace(/^\/shorts\//, '').split('/')[0];
        if (vid) {
          return `https://www.youtube.com/embed/${encodeURIComponent(vid)}?autoplay=1&playsinline=1&mute=${muteParam}&loop=1&playlist=${encodeURIComponent(vid)}`;
        }
      }
      if (parsed.pathname.startsWith('/embed/')) {
        parsed.searchParams.set('autoplay', '1');
        parsed.searchParams.set('playsinline', '1');
        parsed.searchParams.set('mute', muteParam);
        return parsed.toString();
      }
      const vid = parsed.searchParams.get('v');
      if (vid) {
        return `https://www.youtube.com/embed/${encodeURIComponent(vid)}?autoplay=1&playsinline=1&mute=${muteParam}&loop=1&playlist=${encodeURIComponent(vid)}`;
      }
    }
    if (host === 'youtu.be') {
      const vid = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (vid) {
        return `https://www.youtube.com/embed/${encodeURIComponent(vid)}?autoplay=1&playsinline=1&mute=${muteParam}&loop=1&playlist=${encodeURIComponent(vid)}`;
      }
    }
    if (host.includes('vimeo.com') && !host.includes('player.vimeo.com')) {
      const vid = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (vid && /^\d+$/.test(vid)) {
        return `https://player.vimeo.com/video/${vid}?autoplay=1&muted=${muteParam}&loop=1`;
      }
    }
    if (host === 'drive.google.com' || host === 'drive.usercontent.google.com') {
      const fileMatch = /\/file\/d\/([a-zA-Z0-9_-]+)/.exec(parsed.pathname);
      const id = fileMatch?.[1] || parsed.searchParams.get('id');
      if (id) {
        return `https://drive.google.com/file/d/${encodeURIComponent(id)}/preview`;
      }
    }
    if (host === 'streamable.com' || host === 'www.streamable.com') {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (id && id !== 'e') {
        return `https://streamable.com/e/${encodeURIComponent(id)}?autoplay=1&muted=${muteParam}`;
      }
    }
    if (host === 'dropbox.com' || host === 'www.dropbox.com') {
      parsed.searchParams.delete('dl');
      parsed.searchParams.set('raw', '1');
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return url;
}

interface ShortSlideProps {
  item: CatalogItem;
  index: number;
  totalCount: number;
  isActive: boolean;
  isUnlimited: boolean;
  watchedSec: number;
  isMuted: boolean;
  autoMutedNotice: boolean;
  isInWatchlist: boolean;
  onRecordWatchTick: (itemId: string, deltaSec: number) => void;
  onAutoMuted: () => void;
  onToggleMute: () => void;
  onToggleWatchlist: (id: string) => void;
  onRequireSubscribe: (item: CatalogItem) => void;
  onNextShort: () => void;
}

function ShortSlide({
  item,
  index,
  totalCount,
  isActive,
  isUnlimited,
  watchedSec,
  isMuted,
  autoMutedNotice,
  isInWatchlist,
  onRecordWatchTick,
  onAutoMuted,
  onToggleMute,
  onToggleWatchlist,
  onRequireSubscribe,
  onNextShort,
}: ShortSlideProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);

  const [isPausedByUser, setIsPausedByUser] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);

  const remainingSec = Math.max(0, Math.ceil(FREE_SHORT_LIMIT_SECONDS - watchedSec));
  const isLimitReached = !isUnlimited && watchedSec >= FREE_SHORT_LIMIT_SECONDS;
  const shouldPlay = isActive && !isPausedByUser && !isLimitReached;

  const rawUrl = sanitizeMediaUrl(item.streamUrl) || sanitizeMediaUrl(item.downloadUrl);
  const hasHls = Boolean(rawUrl && isHlsStream(rawUrl));
  const hasDirectVideo = Boolean(
    rawUrl &&
      !hasHls &&
      (isDirectVideoFile(rawUrl) || rawUrl.startsWith('/api/media/') || rawUrl.startsWith('/uploads/'))
  );
  const embedUrl = useMemo(() => {
    if (!rawUrl || hasHls || hasDirectVideo) return '';
    return toShortEmbedUrl(rawUrl, isMuted);
  }, [rawUrl, hasHls, hasDirectVideo, isMuted]);
  const hasExternalEmbed = Boolean(embedUrl && !hasHls && !hasDirectVideo);

  // Reset user pause when sliding away
  useEffect(() => {
    if (!isActive) {
      setIsPausedByUser(false);
      setIsPlaying(false);
    }
  }, [isActive]);

  // Attach HLS when needed
  useEffect(() => {
    if (!hasHls || !rawUrl || !isActive || isLimitReached) return;
    const video = videoRef.current;
    if (!video) return;

    setVideoError(null);
    let hls: Hls | null = null;
    hlsRef.current = null;

    if (Hls.isSupported()) {
      hls = new Hls({ enableWorker: true, lowLatencyMode: true, backBufferLength: 20 });
      hlsRef.current = hls;
      hls.loadSource(rawUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (shouldPlay) {
          void video.play().catch(() => {
            video.muted = true;
            onAutoMuted();
            void video.play().catch(() => undefined);
          });
        }
      });
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) hls?.startLoad();
        else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls?.recoverMediaError();
        else {
          hls?.destroy();
          setVideoError('Unable to play this short video stream.');
        }
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = rawUrl;
    } else {
      setVideoError('This video format is not supported in your browser.');
    }

    return () => {
      hls?.destroy();
      hlsRef.current = null;
    };
  }, [hasHls, rawUrl, isActive, isLimitReached]);

  // Sync mute & play/pause on direct/HLS <video>
  useEffect(() => {
    const video = videoRef.current;
    if (!video || (!hasDirectVideo && !hasHls)) return;
    video.muted = isMuted;
  }, [isMuted, hasDirectVideo, hasHls]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || (!hasDirectVideo && !hasHls)) return;

    if (!shouldPlay) {
      if (!video.paused) {
        video.pause();
      }
      return;
    }

    video.muted = isMuted;
    const playPromise = video.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch((err) => {
        if (err && typeof err === 'object' && 'name' in err && err.name === 'NotAllowedError' && !video.muted) {
          video.muted = true;
          onAutoMuted();
          void video.play().catch(() => undefined);
        }
      });
    }
  }, [shouldPlay, hasDirectVideo, hasHls, isMuted, onAutoMuted]);

  // Accumulate active watch time for the 2-minute free limit
  useEffect(() => {
    if (!shouldPlay || isUnlimited) return;
    const interval = window.setInterval(() => {
      const video = videoRef.current;
      if ((hasDirectVideo || hasHls) && video) {
        if (!video.paused && !video.ended && video.readyState >= 2) {
          onRecordWatchTick(item.id, 0.25);
        }
      } else if (hasExternalEmbed) {
        onRecordWatchTick(item.id, 0.25);
      }
    }, 250);

    return () => window.clearInterval(interval);
  }, [shouldPlay, isUnlimited, hasDirectVideo, hasHls, hasExternalEmbed, item.id, onRecordWatchTick]);

  // Pause immediately when limit hits
  useEffect(() => {
    if (isLimitReached) {
      videoRef.current?.pause();
      setIsPlaying(false);
    }
  }, [isLimitReached]);

  const handleTogglePlayPause = () => {
    if (isLimitReached) {
      onRequireSubscribe(item);
      return;
    }
    setIsPausedByUser((prev) => !prev);
  };

  const handleShare = async () => {
    const shareUrl = typeof window !== 'undefined' ? window.location.href : '';
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: `${item.title} · Wanluomovies Shorts`,
          text: `Watch ${item.title} on Wanluomovies`,
          url: shareUrl,
        });
        return;
      }
    } catch {
      // Fallback to clipboard
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && shareUrl) {
        await navigator.clipboard.writeText(shareUrl);
        setShareCopied(true);
        window.setTimeout(() => setShareCopied(false), 1800);
      }
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const freeProgressPct = isUnlimited
    ? 100
    : Math.min(100, Math.max(0, (watchedSec / FREE_SHORT_LIMIT_SECONDS) * 100));

  const metadataLine = [item.genre, String(item.year), item.duration]
    .filter((part) => Boolean(part && part.trim()))
    .join(' · ');

  return (
    <div className="relative w-full h-full bg-navy overflow-hidden select-none flex items-center justify-center">
      {/* Video / Embed / Poster Layer */}
      {isLimitReached ? (
        <div className="relative w-full h-full bg-navy">
          <ResilientPosterImage
            src={item.poster}
            alt={item.title}
            className="w-full h-full object-cover opacity-35 blur-md scale-105"
          />
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6" style={{ background: 'linear-gradient(to top, color-mix(in srgb, var(--header-bg, #1f140c) 95%, transparent), color-mix(in srgb, var(--header-bg, #1f140c) 80%, transparent), color-mix(in srgb, var(--header-bg, #1f140c) 65%, transparent))' }}>
            <div className="w-14 h-14 rounded-full bg-brand/20 border border-brand/40 flex items-center justify-center text-brand mb-4">
              <Lock className="w-6 h-6" aria-hidden="true" />
            </div>
            <h3 className="font-display text-lg sm:text-xl font-bold text-white leading-snug">
              2-minute free preview ended
            </h3>
            <p className="mt-2 text-xs sm:text-sm text-slate-300 max-w-xs leading-relaxed">
              Subscribe to keep watching <span className="font-semibold text-white">{item.title}</span> and all Wanluomovies shorts without limits.
            </p>
            <button
              type="button"
              onClick={() => onRequireSubscribe(item)}
              className="mt-5 min-h-[48px] px-6 rounded-full bg-brand hover:bg-brand-bright text-brand-foreground text-sm font-bold shadow-lg shadow-black/30 inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Subscribe to Continue</span>
            </button>
            {index < totalCount - 1 && (
              <button
                type="button"
                onClick={onNextShort}
                className="mt-3 min-h-[44px] px-4 text-xs font-medium text-zinc-300 hover:text-white inline-flex items-center gap-1.5"
              >
                <span>Swipe up for next short</span>
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      ) : hasDirectVideo || hasHls ? (
        <>
          <video
            ref={videoRef}
            src={hasHls ? undefined : rawUrl}
            poster={item.poster || undefined}
            playsInline
            loop
            muted={isMuted}
            preload={isActive ? 'auto' : 'metadata'}
            onClick={handleTogglePlayPause}
            onWaiting={() => setIsBuffering(true)}
            onPlaying={() => {
              setIsBuffering(false);
              setIsPlaying(true);
              setVideoError(null);
            }}
            onPause={() => {
              setIsBuffering(false);
              setIsPlaying(false);
            }}
            onTimeUpdate={(e) => {
              const vid = e.currentTarget;
              if (!isUnlimited && Number.isFinite(vid.currentTime) && vid.currentTime > FREE_SHORT_LIMIT_SECONDS) {
                vid.currentTime = FREE_SHORT_LIMIT_SECONDS;
                vid.pause();
              }
            }}
            onError={() => {
              setIsBuffering(false);
              setVideoError('Unable to load this short video.');
            }}
            className="w-full h-full object-cover bg-black cursor-pointer"
          />
          {videoError && (
            <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center text-center px-6">
              <Film className="w-8 h-8 text-zinc-400 mb-2" aria-hidden="true" />
              <p className="text-sm font-medium text-white">{videoError}</p>
            </div>
          )}
        </>
      ) : hasExternalEmbed && isActive ? (
        <iframe
          key={`${item.id}-${isMuted ? 'm' : 'u'}`}
          src={embedUrl}
          title={item.title}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          referrerPolicy="no-referrer-when-downgrade"
          allowFullScreen
          className="w-full h-full border-0 bg-black"
        />
      ) : (
        <div
          onClick={handleTogglePlayPause}
          className="relative w-full h-full bg-navy cursor-pointer"
        >
          <ResilientPosterImage
            src={item.poster}
            alt={item.title}
            className="w-full h-full object-cover"
          />
          {!rawUrl && (
            <div className="absolute inset-0 bg-black/50 flex flex-col items-center justify-center text-center px-6">
              <Film className="w-8 h-8 text-zinc-300 mb-2" aria-hidden="true" />
              <p className="text-xs font-medium text-zinc-200">
                Attach a video file or stream link in Admin to play this short.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Tap-to-play/pause feedback indicator */}
      {!isLimitReached && (hasDirectVideo || hasHls) && isPausedByUser && (
        <button
          type="button"
          onClick={handleTogglePlayPause}
          aria-label="Resume short video"
          className="absolute inset-0 flex items-center justify-center bg-black/20"
        >
          <span className="w-16 h-16 rounded-full bg-black/60 backdrop-blur-sm text-white flex items-center justify-center shadow-lg">
            <Play className="w-7 h-7 fill-white translate-x-0.5" aria-hidden="true" />
          </span>
        </button>
      )}

      {!isLimitReached && isBuffering && isActive && !isPausedByUser && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="w-9 h-9 rounded-full border-2 border-brand border-t-transparent animate-spin" />
        </div>
      )}

      {/* Top Gradient & Live 2-Minute Countdown */}
      <div className="pointer-events-none absolute inset-x-0 top-0 p-3.5 sm:p-4 bg-gradient-to-b from-black/75 via-black/30 to-transparent flex items-center justify-between gap-2">
        {!isUnlimited ? (
          <div
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold tabular-nums whitespace-nowrap backdrop-blur-sm ${
              isLimitReached
                ? 'bg-red-600/85 text-white'
                : remainingSec <= 20
                ? 'bg-brand text-brand-foreground'
                : 'bg-navy/70 text-white'
            }`}
          >
            <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>
              {isLimitReached ? 'Preview ended' : `Free · ${formatPlaybackClock(remainingSec)}`}
            </span>
          </div>
        ) : (
          <span className="text-xs font-semibold text-white/90 tracking-wide">
            Shorts
          </span>
        )}

        <span className="rounded-md bg-black/50 backdrop-blur-sm px-2 py-1 text-[11px] font-medium text-white/90 tabular-nums whitespace-nowrap">
          {index + 1} / {totalCount}
        </span>
      </div>

      {/* Right Thumb Action Rail */}
      {!isLimitReached && (
        <div className="absolute right-3 bottom-20 sm:bottom-16 z-10 flex flex-col items-center gap-3">
          {(hasDirectVideo || hasHls) && (
            <button
              type="button"
              onClick={handleTogglePlayPause}
              aria-label={isPlaying ? 'Pause short' : 'Play short'}
              className="w-11 h-11 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-sm text-white flex items-center justify-center transition-colors"
            >
              {isPlaying ? (
                <Pause className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Play className="w-5 h-5 fill-white translate-x-0.5" aria-hidden="true" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
            className="relative w-11 h-11 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-sm text-white flex items-center justify-center transition-colors"
          >
            {isMuted ? (
              <VolumeX className="w-5 h-5 text-brand-bright" aria-hidden="true" />
            ) : (
              <Volume2 className="w-5 h-5" aria-hidden="true" />
            )}
          </button>

          {autoMutedNotice && isMuted && (
            <button
              type="button"
              onClick={onToggleMute}
              className="rounded-md bg-black/75 px-2 py-1 text-[10px] font-semibold text-brand-bright whitespace-nowrap"
            >
              Tap to unmute
            </button>
          )}

          <button
            type="button"
            onClick={() => onToggleWatchlist(item.id)}
            aria-label={isInWatchlist ? 'Remove from saved list' : 'Save short'}
            className={`w-11 h-11 rounded-full backdrop-blur-sm flex items-center justify-center transition-colors ${
              isInWatchlist
                ? 'bg-brand text-brand-foreground'
                : 'bg-black/55 hover:bg-black/75 text-white'
            }`}
          >
            <Bookmark className={`w-5 h-5 ${isInWatchlist ? 'fill-current' : ''}`} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => void handleShare()}
            aria-label="Share short"
            className="w-11 h-11 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-sm text-white flex items-center justify-center transition-colors"
          >
            {shareCopied ? (
              <Check className="w-5 h-5 text-emerald-400" aria-hidden="true" />
            ) : (
              <Share2 className="w-5 h-5" aria-hidden="true" />
            )}
          </button>
        </div>
      )}

      {/* Bottom Metadata Scrim */}
      {!isLimitReached && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 p-4 pr-16 bg-gradient-to-t from-black/90 via-black/50 to-transparent">
          <h2 className="font-display text-base sm:text-lg font-bold text-white leading-snug line-clamp-2">
            {item.title}
          </h2>
          {metadataLine && (
            <p className="mt-1 text-xs font-medium text-zinc-300 truncate">
              {metadataLine}
            </p>
          )}
          {item.synopsis && item.synopsis !== `${item.title} (${item.year}) · ${item.genre}` && (
            <p className="mt-1 text-xs text-zinc-300/90 line-clamp-2 leading-relaxed">
              {item.synopsis}
            </p>
          )}
        </div>
      )}

      {/* 2-Minute Countdown Progress Track */}
      {!isUnlimited && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1 bg-white/15">
          <div
            className={`h-full transition-[width] duration-200 ${
              isLimitReached ? 'bg-red-500' : 'bg-brand'
            }`}
            style={{ width: `${freeProgressPct}%` }}
          />
        </div>
      )}
    </div>
  );
}

interface ShortsFeedProps {
  shorts: CatalogItem[];
  initialShortId?: string | null;
  onInitialShortHandled?: () => void;
  searchQuery?: string;
  isAdmin: boolean;
  hasFullCatalogPass: boolean;
  hasActiveTimedPass: boolean;
  unlockedMovies: string[];
  watchlist: string[];
  onToggleWatchlist: (id: string) => void;
  onRequireSubscribe: (item: CatalogItem) => void;
  onOpenAdminUploadShort: () => void;
  onClearSearch?: () => void;
  onBrowseMovies: () => void;
}

export function ShortsFeed({
  shorts,
  initialShortId = null,
  onInitialShortHandled,
  searchQuery = '',
  isAdmin,
  hasFullCatalogPass,
  hasActiveTimedPass,
  unlockedMovies,
  watchlist,
  onToggleWatchlist,
  onRequireSubscribe,
  onOpenAdminUploadShort,
  onClearSearch,
  onBrowseMovies,
}: ShortsFeedProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<Array<HTMLDivElement | null>>([]);

  const [activeIndex, setActiveIndex] = useState(0);
  const [watchedMap, setWatchedMap] = useState<Record<string, number>>(() =>
    readStoredWatchedSeconds()
  );
  const [isMuted, setIsMuted] = useState(false);
  const [autoMutedNotice, setAutoMutedNotice] = useState(false);

  const visibleShorts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? shorts.filter(
          (item) =>
            item.title.toLowerCase().includes(q) ||
            item.genre.toLowerCase().includes(q) ||
            item.synopsis.toLowerCase().includes(q)
        )
      : shorts;
    return [...filtered].sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));
  }, [shorts, searchQuery]);

  useEffect(() => {
    if (activeIndex >= visibleShorts.length && visibleShorts.length > 0) {
      setActiveIndex(0);
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTo({ top: 0 });
      }
    }
  }, [visibleShorts.length, activeIndex]);

  useEffect(() => {
    if (!initialShortId || visibleShorts.length === 0) return;
    const targetIdx = visibleShorts.findIndex((item) => item.id === initialShortId);
    if (targetIdx < 0) return;
    setActiveIndex(targetIdx);
    const targetNode = slideRefs.current[targetIdx];
    if (targetNode) {
      targetNode.scrollIntoView({ behavior: 'auto', block: 'start' });
    }
    onInitialShortHandled?.();
  }, [initialShortId, visibleShorts, onInitialShortHandled]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || visibleShorts.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            const idxAttr = entry.target.getAttribute('data-short-index');
            const parsedIdx = idxAttr ? Number.parseInt(idxAttr, 10) : NaN;
            if (Number.isFinite(parsedIdx)) {
              setActiveIndex(parsedIdx);
            }
          }
        }
      },
      {
        root: container,
        threshold: [0.6, 0.85],
      }
    );

    slideRefs.current.forEach((node) => {
      if (node) observer.observe(node);
    });

    return () => observer.disconnect();
  }, [visibleShorts]);

  const scrollToSlide = useCallback(
    (targetIdx: number) => {
      const bounded = Math.max(0, Math.min(visibleShorts.length - 1, targetIdx));
      const targetNode = slideRefs.current[bounded];
      if (targetNode) {
        targetNode.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    },
    [visibleShorts.length]
  );

  // Keyboard ArrowUp / ArrowDown navigation on desktop
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'PageDown') {
        e.preventDefault();
        scrollToSlide(activeIndex + 1);
      } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        scrollToSlide(activeIndex - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, scrollToSlide]);

  const handleRecordWatchTick = useCallback((itemId: string, deltaSec: number) => {
    setWatchedMap((prev) => {
      const current = prev[itemId] ?? 0;
      if (current >= FREE_SHORT_LIMIT_SECONDS) return prev;
      const nextVal = Math.min(FREE_SHORT_LIMIT_SECONDS, +(current + deltaSec).toFixed(2));
      const nextMap = { ...prev, [itemId]: nextVal };
      writeStoredWatchedSeconds(nextMap);
      return nextMap;
    });
  }, []);

  const handleAutoMuted = useCallback(() => {
    setIsMuted(true);
    setAutoMutedNotice(true);
  }, []);

  const handleToggleMute = useCallback(() => {
    setAutoMutedNotice(false);
    setIsMuted((prev) => !prev);
  }, []);

  if (visibleShorts.length === 0) {
    const isSearchFiltered = Boolean(searchQuery.trim());
    return (
      <section
        aria-label="Shorts feed"
        className="flex-1 flex flex-col items-center justify-center bg-navy text-white px-6 py-12 min-h-[calc(100dvh-132px)] lg:min-h-[calc(100dvh-77px)] pb-24 lg:pb-12 text-center"
      >
        <div className="w-16 h-16 rounded-2xl bg-navy-surface border border-white/10 flex items-center justify-center text-brand mb-4">
          <Film className="w-7 h-7" aria-hidden="true" />
        </div>
        <h2 className="font-display text-xl font-bold text-white">
          {isSearchFiltered ? 'No matching shorts' : 'No Shorts uploaded yet'}
        </h2>
        <p className="mt-2 max-w-sm text-sm text-slate-300 leading-relaxed">
          {isSearchFiltered
            ? `No short videos matched "${searchQuery.trim()}".`
            : 'Short videos uploaded in Admin appear here so visitors can watch up to 2 minutes free per video.'}
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {isSearchFiltered && onClearSearch ? (
            <button
              type="button"
              onClick={onClearSearch}
              className="min-h-[44px] px-5 rounded-full bg-brand hover:bg-brand-bright text-brand-foreground text-sm font-bold transition-colors whitespace-nowrap"
            >
              Clear Search
            </button>
          ) : isAdmin ? (
            <button
              type="button"
              onClick={onOpenAdminUploadShort}
              className="min-h-[44px] px-5 rounded-full bg-brand hover:bg-brand-bright text-brand-foreground text-sm font-bold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Upload Short in Admin</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onBrowseMovies}
              className="min-h-[44px] px-5 rounded-full bg-brand hover:bg-brand-bright text-brand-foreground text-sm font-bold transition-colors whitespace-nowrap"
            >
              Browse Movies
            </button>
          )}
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Shorts feed"
      className="relative flex-1 bg-navy flex items-center justify-center h-[calc(100dvh-114px)] lg:h-[calc(100dvh-77px)] overflow-hidden"
    >
      {/* Centered 9:16 Stage on Desktop / Edge-to-Edge Vertical Snap Feed on Mobile */}
      <div className="relative w-full h-full lg:w-auto lg:h-[min(780px,calc(100dvh-105px))] lg:aspect-[9/16] lg:max-w-[440px] lg:rounded-2xl lg:overflow-hidden lg:border lg:border-white/10 lg:shadow-2xl">
        <div
          ref={scrollContainerRef}
          className="w-full h-full overflow-y-auto snap-y snap-mandatory overscroll-y-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {visibleShorts.map((shortItem, idx) => {
            const isUnlimited = Boolean(
              isAdmin ||
                hasFullCatalogPass ||
                hasActiveTimedPass ||
                unlockedMovies.includes(shortItem.id)
            );
            return (
              <div
                key={shortItem.id}
                ref={(el) => {
                  slideRefs.current[idx] = el;
                }}
                data-short-index={idx}
                className="w-full h-full snap-start snap-always shrink-0"
              >
                <ShortSlide
                  item={shortItem}
                  index={idx}
                  totalCount={visibleShorts.length}
                  isActive={idx === activeIndex}
                  isUnlimited={isUnlimited}
                  watchedSec={watchedMap[shortItem.id] ?? 0}
                  isMuted={isMuted}
                  autoMutedNotice={autoMutedNotice}
                  isInWatchlist={watchlist.includes(shortItem.id)}
                  onRecordWatchTick={handleRecordWatchTick}
                  onAutoMuted={handleAutoMuted}
                  onToggleMute={handleToggleMute}
                  onToggleWatchlist={onToggleWatchlist}
                  onRequireSubscribe={onRequireSubscribe}
                  onNextShort={() => scrollToSlide(idx + 1)}
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* Desktop Vertical Prev / Next Stage Controls */}
      {visibleShorts.length > 1 && (
        <div className="hidden lg:flex flex-col items-center gap-3 ml-5">
          <button
            type="button"
            onClick={() => scrollToSlide(activeIndex - 1)}
            disabled={activeIndex === 0}
            aria-label="Previous short"
            className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 disabled:pointer-events-none text-white flex items-center justify-center transition-colors"
          >
            <ChevronUp className="w-5 h-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => scrollToSlide(activeIndex + 1)}
            disabled={activeIndex >= visibleShorts.length - 1}
            aria-label="Next short"
            className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 disabled:pointer-events-none text-white flex items-center justify-center transition-colors"
          >
            <ChevronDown className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      )}
    </section>
  );
}
