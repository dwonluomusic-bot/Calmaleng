import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Play,
  Pause,
  Plus,
  Check,
  Lock,
  Download,
  Music,
  Film,
  Trash2,
  ChevronDown,
  Maximize2,
  Tv,
  ChevronUp,
} from 'lucide-react';
import { CatalogItem } from '../data/catalog';
import { type User } from 'firebase/auth';
import { PricingPlan, sanitizeMediaUrl, UgandaPlanId } from '../services/firestoreService';
import { getDisplayDuration } from '../hooks/useResolvedDurations';
import { getItemPartCode, getSafeVideoSynopsis, isVideoCatalogType } from '../utils/mediaPart';
import {
  formatMediaDuration,
  formatPlaybackClock,
  isDirectAudioUrl,
  isGenericDurationLabel,
  isGoogleDriveFileUrl,
  isYouTubeVideoUrl,
  probeMediaDurationFromUrl,
} from '../utils/mediaDuration';
import { ResilientPosterImage } from './ResilientPosterImage';
import { YouTubeVideoPlayer } from './YouTubeVideoPlayer';

export type WatchDisplayMode = 'full' | 'mini';

interface DetailModalProps {
  item: CatalogItem | null;
  catalogItems?: CatalogItem[];
  onSelectItem?: (item: CatalogItem) => void;
  watchMode?: WatchDisplayMode;
  onWatchModeChange?: (mode: WatchDisplayMode) => void;
  user: User | null;
  isAdmin?: boolean;
  hasFullCatalogPass: boolean;
  hasActiveTimedPass: boolean;
  isWatchOnlyTimedPass?: boolean;
  passExpiresAtMs: number;
  unlockedMovies: string[];
  pricingPlans?: PricingPlan[];
  resolvedDurations?: Record<string, string>;
  onResolvedDuration?: (itemId: string, url: string | undefined, durationSeconds: number) => void;
  nowMs: number;
  isInWatchlist: boolean;
  isDownloaded: boolean;
  onToggleWatchlist: (id: string) => void;
  onDownloadComplete: (id: string) => void;
  onRemoveDownload: (id: string) => void;
  onDeleteMusic?: (item: CatalogItem) => Promise<void>;
  onRequireSubscribe: (item?: CatalogItem, preferredPlan?: UgandaPlanId) => void;
  onClose: () => void;
}

function isDirectVideoFile(url: string): boolean {
  if (!url) return false;
  if (url.startsWith('/uploads/')) return true;
  if (url.startsWith('/api/media/r2/')) {
    return /\.(mp4|webm|mov|m4v|ogg)(\?.*)?$/i.test(url);
  }
  try {
    const parsed = new URL(url);
    const decodedPath = decodeURIComponent(parsed.pathname);
    return /\.(mp4|webm|mov|m4v|ogg)$/i.test(decodedPath);
  } catch {
    return /\.(mp4|webm|mov|m4v|ogg)(\?.*)?$/i.test(url);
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

function isYouTubeChannelLiveUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return (
      (host === 'www.youtube.com' || host === 'youtube.com') &&
      (/^\/@[a-zA-Z0-9._-]+\/live\/?$/i.test(parsed.pathname) ||
        /^\/channel\/UC[a-zA-Z0-9_-]+\/live\/?$/i.test(parsed.pathname))
    );
  } catch {
    return false;
  }
}

function getGoogleDriveFileId(url: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.toLowerCase().includes('drive.google.com')) return null;
    const match = /\/file\/d\/([^/]+)/.exec(parsed.pathname);
    return match?.[1] || parsed.searchParams.get('id') || null;
  } catch {
    return null;
  }
}

export function DetailModal({
  item,
  catalogItems = [],
  onSelectItem,
  watchMode: controlledWatchMode,
  onWatchModeChange,
  user,
  isAdmin = false,
  hasFullCatalogPass,
  hasActiveTimedPass,
  isWatchOnlyTimedPass = false,
  passExpiresAtMs,
  unlockedMovies,
  pricingPlans = [],
  resolvedDurations,
  onResolvedDuration,
  nowMs,
  isInWatchlist,
  isDownloaded,
  onToggleWatchlist,
  onDownloadComplete,
  onRemoveDownload,
  onDeleteMusic,
  onRequireSubscribe,
  onClose,
}: DetailModalProps) {
  const isLiveTv = item?.type === 'live-tv';
  const isMusic = item?.type === 'music';
  const rawMusicUrl = isMusic
    ? sanitizeMediaUrl(item?.streamUrl) || sanitizeMediaUrl(item?.downloadUrl)
    : '';
  const isMusicVideo = Boolean(
    isMusic &&
      rawMusicUrl &&
      !isDirectAudioUrl(rawMusicUrl) &&
      (isYouTubeVideoUrl(rawMusicUrl) ||
        isDirectVideoFile(rawMusicUrl) ||
        isHlsStream(rawMusicUrl) ||
        isGoogleDriveFileUrl(rawMusicUrl) ||
        item?.genre === 'Music Video')
  );
  const isAudioOnlyMusic = Boolean(isMusic && !isMusicVideo);
  const isVideoTitle = isVideoCatalogType(item?.type);
  const itemPartCode = getItemPartCode(item);
  const isMovieUnlocked = item ? unlockedMovies.includes(item.id) : false;
  const canWatch = Boolean(
    isLiveTv || isMusic || (user && (hasFullCatalogPass || hasActiveTimedPass || isMovieUnlocked))
  );
  const hasTimedDownloadPass = Boolean(hasActiveTimedPass && !isWatchOnlyTimedPass);
  const canDownload = Boolean(
    isMusic || (user && (hasFullCatalogPass || hasTimedDownloadPass || isMovieUnlocked))
  );
  const canDeleteMusic = Boolean(
    isMusic && user && (isAdmin || item?.uploadedBy === user.uid) && onDeleteMusic
  );
  const timedRemainingSeconds = hasActiveTimedPass
    ? Math.max(0, Math.floor((passExpiresAtMs - nowMs) / 1000))
    : 0;

  const [internalWatchMode, setInternalWatchMode] = useState<WatchDisplayMode>('full');
  const watchMode = controlledWatchMode ?? internalWatchMode;
  const isMini = watchMode === 'mini';

  const setWatchMode = useCallback(
    (next: WatchDisplayMode) => {
      if (onWatchModeChange) {
        onWatchModeChange(next);
      } else {
        setInternalWatchMode(next);
      }
    },
    [onWatchModeChange]
  );

  const [isTheater, setIsTheater] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playTrigger, setPlayTrigger] = useState(0);
  const [activeEpisode, setActiveEpisode] = useState(1);
  const [downloadPct, setDownloadPct] = useState<number | null>(null);
  const [gateNotice, setGateNotice] = useState<'watch' | 'download-upgrade' | null>(null);
  const [resolvedLiveEmbedUrl, setResolvedLiveEmbedUrl] = useState<string | null>(null);
  const [isResolvingLive, setIsResolvingLive] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [streamRetryNonce, setStreamRetryNonce] = useState(0);
  const [useDriveAudioFallback, setUseDriveAudioFallback] = useState(false);
  const [confirmDeleteMusic, setConfirmDeleteMusic] = useState(false);
  const [isDeletingMusic, setIsDeletingMusic] = useState(false);
  const [liveMediaDurationSec, setLiveMediaDurationSec] = useState<number | null>(null);
  const [liveEpisodeDurations, setLiveEpisodeDurations] = useState<Record<number, string>>({});
  const [isSynopsisExpanded, setIsSynopsisExpanded] = useState(false);
  const [miniProgress, setMiniProgress] = useState({ currentTime: 0, duration: 0 });

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const watchScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setIsPlaying(Boolean(item && (item.type === 'live-tv' || canWatch)));
    setActiveEpisode(1);
    setDownloadPct(null);
    setGateNotice(null);
    setResolvedLiveEmbedUrl(null);
    setIsResolvingLive(false);
    setStreamError(null);
    setUseDriveAudioFallback(false);
    setConfirmDeleteMusic(false);
    setIsDeletingMusic(false);
    setLiveMediaDurationSec(null);
    setLiveEpisodeDurations({});
    setIsSynopsisExpanded(false);
    setMiniProgress({ currentTime: 0, duration: 0 });
    if (!controlledWatchMode) {
      setInternalWatchMode('full');
    }
    if (watchScrollRef.current) {
      watchScrollRef.current.scrollTop = 0;
    }
  }, [item?.id]);

  // Enforce: stop playback immediately if watch access expires or becomes inactive
  useEffect(() => {
    if (!canWatch) {
      setIsPlaying(false);
    } else if (gateNotice === 'watch') {
      setGateNotice(null);
    }
  }, [canWatch, gateNotice]);

  useEffect(() => {
    if (!canDownload) {
      setDownloadPct(null);
    } else if (gateNotice === 'download-upgrade') {
      setGateNotice(null);
    }
  }, [canDownload, gateNotice]);

  // Close on Escape when in full watch mode (and not in native fullscreen)
  useEffect(() => {
    if (!item || isMini) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [item, isMini, onClose]);

  const currentEpForStream = item?.episodes?.find((ep) => ep.number === activeEpisode);
  const driveAudioId = isAudioOnlyMusic ? getGoogleDriveFileId(rawMusicUrl) : null;
  const resolvedAudioUrl = isAudioOnlyMusic
    ? driveAudioId
      ? `https://drive.google.com/uc?export=download&id=${encodeURIComponent(driveAudioId)}`
      : rawMusicUrl
    : '';
  const resolvedStreamUrl = isAudioOnlyMusic
    ? ''
    : sanitizeMediaUrl(currentEpForStream?.streamUrl) ||
      sanitizeMediaUrl(item?.streamUrl) ||
      (isDirectVideoFile(sanitizeMediaUrl(currentEpForStream?.downloadUrl))
        ? sanitizeMediaUrl(currentEpForStream?.downloadUrl)
        : '') ||
      (isDirectVideoFile(sanitizeMediaUrl(item?.downloadUrl))
        ? sanitizeMediaUrl(item?.downloadUrl)
        : '');
  const hasHlsStream = Boolean(!isAudioOnlyMusic && resolvedStreamUrl && isHlsStream(resolvedStreamUrl));
  const hasDirectVideo = Boolean(!isAudioOnlyMusic && resolvedStreamUrl && isDirectVideoFile(resolvedStreamUrl));
  const hasExternalStream = Boolean(!isAudioOnlyMusic && resolvedStreamUrl && !hasDirectVideo && !hasHlsStream);
  const needsLiveChannelResolution = Boolean(
    hasExternalStream && isYouTubeChannelLiveUrl(resolvedStreamUrl)
  );

  // Probe real media duration even before playback starts or when locked
  useEffect(() => {
    if (!item || isLiveTv) return;
    const targetUrl = isAudioOnlyMusic
      ? resolvedAudioUrl
      : isMusicVideo && isYouTubeVideoUrl(resolvedStreamUrl)
      ? ''
      : resolvedStreamUrl;
    if (!targetUrl) return;
    let active = true;
    void probeMediaDurationFromUrl(targetUrl).then((sec) => {
      if (!active || !sec) return;
      if (item.type === 'series' && currentEpForStream) {
        const formatted = formatMediaDuration(sec);
        if (formatted) {
          setLiveEpisodeDurations((prev) =>
            prev[currentEpForStream.number] === formatted
              ? prev
              : { ...prev, [currentEpForStream.number]: formatted }
          );
        }
      } else {
        setLiveMediaDurationSec(sec);
      }
      onResolvedDuration?.(item.id, targetUrl, sec);
    });
    return () => {
      active = false;
    };
  }, [item, isLiveTv, isAudioOnlyMusic, isMusicVideo, resolvedAudioUrl, resolvedStreamUrl, currentEpForStream, onResolvedDuration]);

  // Resolve YouTube channel /live URLs to the active broadcast embed URL
  useEffect(() => {
    if (!canWatch || !needsLiveChannelResolution) return;
    let active = true;
    setIsResolvingLive(true);
    setStreamError(null);
    fetch(`/api/live-tv/resolve?url=${encodeURIComponent(resolvedStreamUrl)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('Live channel feed is currently offline.');
        return (await res.json()) as { embedUrl?: string };
      })
      .then((data) => {
        if (!active) return;
        if (data.embedUrl) {
          setResolvedLiveEmbedUrl(data.embedUrl);
        } else {
          setStreamError('Live broadcast is currently unavailable.');
        }
      })
      .catch((err) => {
        if (!active) return;
        setStreamError(err instanceof Error ? err.message : 'Unable to connect to live channel.');
      })
      .finally(() => {
        if (active) setIsResolvingLive(false);
      });
    return () => {
      active = false;
    };
  }, [canWatch, needsLiveChannelResolution, resolvedStreamUrl, streamRetryNonce]);

  useEffect(() => {
    if (downloadPct === null || !item || !canDownload) return;
    if (downloadPct >= 100) {
      onDownloadComplete(item.id);
      setDownloadPct(null);
      return;
    }
    const timer = window.setTimeout(() => {
      setDownloadPct((prev) => (prev === null ? null : Math.min(100, prev + 20)));
    }, 180);
    return () => window.clearTimeout(timer);
  }, [downloadPct, item, canDownload, onDownloadComplete]);

  // Build ordered Up Next recommendations queue
  const upNextItems = useMemo(() => {
    if (!item || catalogItems.length === 0) return [];
    const candidates = catalogItems.filter((candidate) => {
      if (candidate.id === item.id) return false;
      if (isMusic) return candidate.type === 'music';
      return candidate.type !== 'music';
    });

    const sorted = [...candidates].sort((a, b) => {
      const aScore = isMusic
        ? a.artist && item.artist && a.artist.toLowerCase() === item.artist.toLowerCase()
          ? 3
          : 1
        : (a.type === item.type ? 2 : 0) +
          (a.genre.toLowerCase() === item.genre.toLowerCase() ? 1 : 0);
      const bScore = isMusic
        ? b.artist && item.artist && b.artist.toLowerCase() === item.artist.toLowerCase()
          ? 3
          : 1
        : (b.type === item.type ? 2 : 0) +
          (b.genre.toLowerCase() === item.genre.toLowerCase() ? 1 : 0);
      return bScore - aScore;
    });
    return sorted.slice(0, 12);
  }, [catalogItems, item, isMusic]);

  const nextEpisode = useMemo(() => {
    if (!item?.episodes || item.episodes.length === 0) return null;
    const idx = item.episodes.findIndex((ep) => ep.number === activeEpisode);
    if (idx >= 0 && idx + 1 < item.episodes.length) {
      return item.episodes[idx + 1];
    }
    return null;
  }, [item, activeEpisode]);

  const firstPlayableUpNext = useMemo(() => {
    if (nextEpisode) {
      return {
        label: `P${nextEpisode.number}`,
        trigger: () => {
          setActiveEpisode(nextEpisode.number);
          setIsPlaying(true);
          setPlayTrigger((n) => n + 1);
        },
      };
    }
    const nextItem = upNextItems[0];
    if (!nextItem || !onSelectItem) return null;
    const nextUnlocked =
      nextItem.type === 'live-tv' ||
      nextItem.type === 'music' ||
      Boolean(user && (hasFullCatalogPass || hasActiveTimedPass || unlockedMovies.includes(nextItem.id)));
    if (!nextUnlocked) return null;
    const nextPartCode = getItemPartCode(nextItem);
    return {
      label: isVideoCatalogType(nextItem.type) ? nextPartCode || nextItem.genre : nextItem.title,
      trigger: () => {
        setWatchMode('full');
        onSelectItem(nextItem);
      },
    };
  }, [
    nextEpisode,
    upNextItems,
    onSelectItem,
    user,
    hasFullCatalogPass,
    hasActiveTimedPass,
    unlockedMovies,
    setWatchMode,
  ]);

  const handlePlaybackTick = useCallback(
    (state: { currentTime: number; duration: number }) => {
      setMiniProgress(state);
    },
    []
  );

  const handleLiveDurationChange = useCallback(
    (dur: number) => {
      if (!item || isLiveTv) return;
      if (item.type === 'series' && currentEpForStream) {
        const formatted = formatMediaDuration(dur);
        if (formatted) {
          setLiveEpisodeDurations((prev) => ({
            ...prev,
            [currentEpForStream.number]: formatted,
          }));
        }
      } else {
        setLiveMediaDurationSec(dur);
      }
    },
    [item, isLiveTv, currentEpForStream]
  );

  const handlePlayerResolvedDuration = useCallback(
    (dur: number) => {
      if (!item) return;
      onResolvedDuration?.(item.id, resolvedStreamUrl, dur);
    },
    [item, resolvedStreamUrl, onResolvedDuration]
  );

  const handleToggleTheater = useCallback(() => {
    setIsTheater((prev) => !prev);
  }, []);

  const handleExpandFromMini = useCallback(() => {
    setWatchMode('full');
  }, [setWatchMode]);

  const handleRetryStream = useCallback(() => {
    setStreamRetryNonce((n) => n + 1);
  }, []);

  if (!item) return null;

  const currentEp = item.episodes?.find((ep) => ep.number === activeEpisode);
  const safeSynopsis = getSafeVideoSynopsis(item);
  const displayDuration =
    (liveMediaDurationSec ? formatMediaDuration(liveMediaDurationSec) : '') ||
    getDisplayDuration(item, resolvedDurations);

  const musicStreamSanitized = sanitizeMediaUrl(item.streamUrl);
  const resolvedDownloadUrl = isMusic
    ? sanitizeMediaUrl(item.downloadUrl) ||
      (musicStreamSanitized && !isYouTubeVideoUrl(musicStreamSanitized) ? musicStreamSanitized : '')
    : sanitizeMediaUrl(currentEp?.downloadUrl) ||
      sanitizeMediaUrl(item.downloadUrl) ||
      (isDirectVideoFile(resolvedStreamUrl) ? resolvedStreamUrl : '');

  const handlePlayAttempt = () => {
    if (!canWatch) {
      setGateNotice('watch');
      onRequireSubscribe(item);
      return;
    }
    if (isAudioOnlyMusic && audioRef.current) {
      if (audioRef.current.paused) {
        void audioRef.current.play().catch(() => undefined);
        setIsPlaying(true);
      } else {
        audioRef.current.pause();
        setIsPlaying(false);
      }
      return;
    }
    setIsPlaying((prev) => !prev);
    setPlayTrigger((n) => n + 1);
  };

  const triggerRealFileDownload = (rawUrl: string) => {
    const exactSongName = item.title
      .replace(/[/\\:*?"<>|\r\n\x00-\x1f]+/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120);
    const safeTitle = isMusic
      ? exactSongName || 'song'
      : `${item.title}${currentEp ? `-Ep${currentEp.number}` : ''}`
          .replace(/[^a-zA-Z0-9_-]+/g, '-')
          .replace(/^-+|-+$/g, '');

    let href = rawUrl;
    const isLocalServed =
      rawUrl.startsWith('/uploads/') ||
      rawUrl.startsWith('/api/media/r2/') ||
      rawUrl.startsWith('/audio/');
    let downloadExt = isMusicVideo ? '.mp4' : isMusic ? '.mp3' : '';

    if (rawUrl.startsWith('/uploads/')) {
      const filename = rawUrl.slice('/uploads/'.length);
      href = `/api/media/download/${encodeURIComponent(filename)}?name=${encodeURIComponent(
        safeTitle || filename
      )}`;
    } else if (rawUrl.startsWith('/audio/')) {
      const filename = rawUrl.slice('/audio/'.length);
      href = `/api/audio/download/${encodeURIComponent(filename)}?name=${encodeURIComponent(
        safeTitle || filename
      )}`;
    } else if (rawUrl.startsWith('/api/media/r2/')) {
      const sep = rawUrl.includes('?') ? '&' : '?';
      href = `${rawUrl}${sep}download=1&name=${encodeURIComponent(safeTitle || 'wanluomovies-media')}`;
    } else {
      try {
        const parsed = new URL(rawUrl);
        const decodedPath = decodeURIComponent(parsed.pathname);
        const extMatch =
          /\.(mp3|wav|aac|m4a|flac|mp4|webm|mov|m4v|ogg|jpg|jpeg|png|webp)$/i.exec(decodedPath);
        if (extMatch) {
          downloadExt = extMatch[0].toLowerCase();
        }
        if (parsed.hostname.includes('firebasestorage.googleapis.com')) {
          const ext = extMatch ? extMatch[0].toLowerCase() : isMusic ? '.mp3' : '.mp4';
          const downloadFileName = `${safeTitle || 'wanluomovies-media'}${ext}`;
          parsed.searchParams.set(
            'response-content-disposition',
            `attachment; filename="${downloadFileName}"`
          );
          href = parsed.toString();
        }
      } catch {
        href = rawUrl;
      }
    }

    const link = document.createElement('a');
    link.href = href;
    link.download = isMusic
      ? `${safeTitle}${downloadExt && !safeTitle.toLowerCase().endsWith(downloadExt) ? downloadExt : ''}`
      : safeTitle || 'wanluomovies-media';
    if (!isLocalServed) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleDownloadAttempt = () => {
    if (!canDownload) {
      setGateNotice(canWatch ? 'download-upgrade' : 'watch');
      onRequireSubscribe(item, canWatch ? 'single-movie' : undefined);
      return;
    }
    if (isMusic) {
      if (resolvedDownloadUrl) {
        triggerRealFileDownload(resolvedDownloadUrl);
      }
      return;
    }
    if (isDownloaded) {
      onRemoveDownload(item.id);
      return;
    }
    if (resolvedDownloadUrl) {
      triggerRealFileDownload(resolvedDownloadUrl);
      onDownloadComplete(item.id);
      return;
    }
    if (downloadPct === null) {
      setDownloadPct(0);
    }
  };

  const miniPercent =
    miniProgress.duration > 0
      ? Math.min(100, Math.max(0, (miniProgress.currentTime / miniProgress.duration) * 100))
      : 0;

  return (
    <div
      ref={watchScrollRef}
      role={isMini ? 'region' : 'dialog'}
      aria-modal={!isMini}
      aria-labelledby="detail-modal-title"
      className={
        isMini
          ? 'fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] sm:bottom-5 left-3 right-3 sm:left-auto sm:right-5 sm:w-[390px] z-40 rounded-xl bg-[#131a26]/95 backdrop-blur-md border border-[#263147] shadow-2xl overflow-hidden'
          : 'fixed inset-0 z-50 bg-[#070b09] text-white overflow-y-auto'
      }
    >
      {/* Watch Page Top Bar (Full Mode Only) */}
      {!isMini && (
        <header className="sticky top-0 z-40 h-12 sm:h-14 bg-[#070b09]/95 backdrop-blur-md border-b border-white/10 px-2 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-1 sm:gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setWatchMode('mini')}
              aria-label="Minimize to mini-player"
              title="Minimize to mini-player"
              className="min-w-[44px] min-h-[44px] rounded-full hover:bg-white/10 text-[#d4dce8] hover:text-white flex items-center justify-center transition-colors shrink-0"
            >
              <ChevronDown className="w-5 h-5" />
            </button>
            <div className="min-w-0 flex items-center gap-2">
              <span className="font-display text-sm sm:text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0">
                Wanluomovies
              </span>
              <span className="text-[#4a5568] hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="text-xs text-[#9aa5ba] truncate hidden sm:inline tabular-nums">
                {isVideoTitle
                  ? item.type === 'series' && currentEp
                    ? `P${currentEp.number}`
                    : itemPartCode || item.genre
                  : item.title}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close player"
            className="min-w-[44px] min-h-[44px] rounded-full hover:bg-white/10 text-[#d4dce8] hover:text-white flex items-center justify-center transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </header>
      )}

      {/* Unified Watch Container — keeps Video / Audio Stage stably mounted across Full / Theater / Mini */}
      <div
        className={
          isMini
            ? 'flex items-center relative'
            : isTheater && !isAudioOnlyMusic
            ? 'w-full pb-12'
            : 'max-w-7xl mx-auto px-3 sm:px-6 py-3 sm:py-5 pb-12'
        }
      >
        <div
          className={
            isMini
              ? 'flex items-center w-full'
              : isTheater && !isAudioOnlyMusic
              ? 'grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-x-6 gap-y-5 items-start'
              : 'grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-x-6 gap-y-5 items-start'
          }
        >
          {/* SLOT 1: Single Mounted Media Stage (Video / Theater / Mini Thumbnail OR Audio Music Stage) */}
          <div
            className={
              isMini
                ? isAudioOnlyMusic
                  ? 'w-16 h-14 shrink-0 bg-[#0d131d] relative overflow-hidden cursor-pointer'
                  : 'w-28 aspect-video shrink-0 bg-black relative overflow-hidden'
                : isAudioOnlyMusic
                ? 'lg:col-start-1 lg:row-start-1 relative w-full rounded-xl bg-[#0d131d] overflow-hidden border border-[#20293a]'
                : isTheater
                ? 'lg:col-span-2 w-full bg-black border-b border-white/10'
                : 'lg:col-start-1 lg:row-start-1 -mx-3 sm:mx-0 w-[calc(100%+1.5rem)] sm:w-full aspect-video bg-black sm:rounded-xl overflow-hidden border-b sm:border border-white/10'
            }
          >
            {isAudioOnlyMusic ? (
              isMini ? (
                <button
                  type="button"
                  onClick={handleExpandFromMini}
                  aria-label="Expand song player"
                  className="w-full h-full relative block"
                >
                  <ResilientPosterImage
                    src={item.poster}
                    alt={item.title}
                    className="w-full h-full object-cover"
                    fallback={
                      <div className="w-full h-full flex items-center justify-center bg-[#0d131d]">
                        <Music className="w-6 h-6 text-[#ef4444]" />
                      </div>
                    }
                  />
                </button>
              ) : (
                <div className="relative">
                  <ResilientPosterImage
                    src={item.poster}
                    alt=""
                    ariaHidden
                    className="absolute inset-0 w-full h-full object-cover opacity-25 blur-2xl scale-110 pointer-events-none"
                  />
                  <div className="relative z-10 p-5 sm:p-6 flex flex-col gap-5 bg-gradient-to-b from-black/40 to-[#0d131d]/95">
                    <div className="flex flex-col sm:flex-row items-center sm:items-end gap-4 sm:gap-5">
                      <div className="w-40 h-40 sm:w-44 sm:h-44 rounded-xl overflow-hidden bg-[#0b1018] border border-white/10 shadow-2xl shrink-0">
                        <ResilientPosterImage
                          src={item.poster}
                          alt={item.title}
                          className="w-full h-full object-contain"
                          fallback={
                            <div className="w-full h-full flex items-center justify-center bg-gradient-to-b from-[#1a2436] to-[#101721]">
                              <Music className="w-10 h-10 text-[#ef4444]" />
                            </div>
                          }
                        />
                      </div>
                      <div className="min-w-0 flex-1 text-center sm:text-left space-y-1.5">
                        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#ef4444]">
                          <Music className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{item.artist || item.cast[0] || 'Artist'} · Audio Only</span>
                        </div>
                        <h1
                          id="detail-modal-title"
                          className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight break-words"
                        >
                          {item.title}
                        </h1>
                        <p className="text-xs text-[#8e98ad] tabular-nums">
                          {item.year} · {displayDuration || 'Audio'}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              )
            ) : (
              <div
                className={
                  !isMini && isTheater
                    ? 'max-w-[1400px] mx-auto w-full aspect-video max-h-[76dvh]'
                    : 'w-full h-full'
                }
              >
                <YouTubeVideoPlayer
                  item={item}
                  currentEp={currentEpForStream}
                  resolvedStreamUrl={resolvedStreamUrl}
                  hasDirectVideo={hasDirectVideo}
                  hasHlsStream={hasHlsStream}
                  hasExternalStream={hasExternalStream}
                  needsLiveChannelResolution={needsLiveChannelResolution}
                  resolvedLiveEmbedUrl={resolvedLiveEmbedUrl}
                  isResolvingLive={isResolvingLive}
                  streamError={streamError}
                  onStreamError={setStreamError}
                  streamRetryNonce={streamRetryNonce}
                  onRetryStream={handleRetryStream}
                  canWatch={canWatch}
                  isLiveTv={isLiveTv}
                  isMini={isMini}
                  isTheater={isTheater}
                  isPlaying={isPlaying}
                  onPlayingChange={setIsPlaying}
                  onPlaybackTick={handlePlaybackTick}
                  onToggleTheater={handleToggleTheater}
                  onExpandFromMini={handleExpandFromMini}
                  onNextUp={firstPlayableUpNext?.trigger}
                  nextUpTitle={firstPlayableUpNext?.label}
                  onRequireSubscribe={() => onRequireSubscribe(item)}
                  pricingPlans={pricingPlans}
                  hasActiveTimedPass={hasActiveTimedPass}
                  hasFullCatalogPass={hasFullCatalogPass}
                  timedRemainingSeconds={timedRemainingSeconds}
                  onResolvedDuration={handlePlayerResolvedDuration}
                  onLiveDurationChange={handleLiveDurationChange}
                  playTrigger={playTrigger}
                />
              </div>
            )}

            {/* Keep <audio> mounted for Audio-Only Music across Full & Mini modes */}
            {isAudioOnlyMusic && resolvedAudioUrl && (
              <div className={isMini ? 'hidden' : 'relative z-10 px-5 sm:px-6 pb-5'}>
                <div className="rounded-xl bg-[#0b1018]/90 border border-[#242e42] p-3">
                  {driveAudioId && useDriveAudioFallback ? (
                    <iframe
                      src={`https://drive.google.com/file/d/${encodeURIComponent(driveAudioId)}/preview`}
                      title={item.title}
                      allow="autoplay"
                      className="w-full h-20 border-0 rounded-lg bg-[#0b1018]"
                    />
                  ) : (
                    <audio
                      ref={audioRef}
                      src={resolvedAudioUrl}
                      controls
                      preload="metadata"
                      onLoadedMetadata={(e) => {
                        const dur = e.currentTarget.duration;
                        if (Number.isFinite(dur) && dur > 0) {
                          setLiveMediaDurationSec(dur);
                          onResolvedDuration?.(item.id, resolvedAudioUrl, dur);
                        }
                      }}
                      onTimeUpdate={(e) => {
                        setMiniProgress({
                          currentTime: e.currentTarget.currentTime,
                          duration: Number.isFinite(e.currentTarget.duration)
                            ? e.currentTarget.duration
                            : 0,
                        });
                      }}
                      onPlay={() => {
                        setStreamError(null);
                        setIsPlaying(true);
                      }}
                      onPause={() => setIsPlaying(false)}
                      onError={() => {
                        if (driveAudioId) {
                          setUseDriveAudioFallback(true);
                        } else {
                          setStreamError('Unable to load audio file.');
                        }
                      }}
                      className="w-full h-10"
                    />
                  )}
                  {streamError && <p className="mt-2 text-xs text-[#fb7185]">{streamError}</p>}
                </div>
              </div>
            )}
          </div>

          {/* Mini-Player Metadata & Controls */}
          {isMini && (
            <>
              <button
                type="button"
                onClick={handleExpandFromMini}
                className="flex-1 min-w-0 px-3 py-2 text-left hover:bg-white/5 transition-colors"
              >
                <p
                  id="detail-modal-title"
                  className="text-xs font-semibold text-white truncate tabular-nums"
                >
                  {isVideoTitle
                    ? item.type === 'series' && currentEp
                      ? `P${currentEp.number}`
                      : itemPartCode || item.genre
                    : item.title}
                </p>
                <p className="text-[11px] text-[#9aa5ba] truncate tabular-nums mt-0.5">
                  {isLiveTv
                    ? 'Live TV'
                    : miniProgress.duration > 0
                    ? `${formatPlaybackClock(miniProgress.currentTime)} / ${formatPlaybackClock(miniProgress.duration)}`
                    : isMusic
                    ? item.artist || item.cast[0] || 'Music Video'
                    : item.genre}
                </p>
              </button>

              <div className="flex items-center pr-1 shrink-0">
                <button
                  type="button"
                  onClick={handlePlayAttempt}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="min-w-[44px] min-h-[44px] rounded-full hover:bg-white/10 text-white flex items-center justify-center transition-colors"
                >
                  {!canWatch ? (
                    <Lock className="w-4 h-4 text-[#fb954d]" />
                  ) : isPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleExpandFromMini}
                  aria-label="Expand player"
                  className="min-w-[44px] min-h-[44px] rounded-full hover:bg-white/10 text-[#cfd6e3] hover:text-white hidden sm:flex items-center justify-center transition-colors"
                >
                  <Maximize2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close mini-player"
                  className="min-w-[44px] min-h-[44px] rounded-full hover:bg-white/10 text-[#cfd6e3] hover:text-white flex items-center justify-center transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Orange Mini-Player Progress Line */}
              <div className="absolute inset-x-0 bottom-0 h-0.5 bg-white/10 pointer-events-none">
                <div
                  className="h-full bg-[#fb954d] transition-[width] duration-150"
                  style={{ width: `${isLiveTv ? 100 : miniPercent}%` }}
                />
              </div>
            </>
          )}

          {/* SLOT 2: Primary Watch Info, Actions & Synopsis (Full Mode Only) */}
          {!isMini && (
            <div
              className={
                isTheater && !isAudioOnlyMusic
                  ? 'lg:col-start-1 lg:row-start-2 min-w-0 space-y-4 px-3 sm:px-6 lg:pr-0 lg:pl-6 max-w-4xl lg:max-w-none w-full'
                  : 'lg:col-start-1 lg:row-start-2 min-w-0 space-y-4'
              }
            >
              {!isAudioOnlyMusic && (
                <div className="space-y-1.5">
                  {isVideoTitle ? (
                    item.type === 'series' && currentEp ? (
                      <h1
                        id="detail-modal-title"
                        className="font-display text-lg sm:text-2xl font-bold text-white tracking-tight tabular-nums"
                      >
                        {`P${currentEp.number}`}
                      </h1>
                    ) : itemPartCode ? (
                      <h1
                        id="detail-modal-title"
                        className="font-display text-lg sm:text-2xl font-bold text-white tracking-tight tabular-nums"
                      >
                        {itemPartCode}
                      </h1>
                    ) : (
                      <h1 id="detail-modal-title" className="sr-only">
                        {item.genre}
                      </h1>
                    )
                  ) : (
                    <h1
                      id="detail-modal-title"
                      className="font-display text-lg sm:text-2xl font-bold text-white tracking-tight [text-wrap:balance]"
                    >
                      {item.title}
                    </h1>
                  )}
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#9aa5ba] tabular-nums">
                    {isMusic && (
                      <>
                        <span className="font-semibold text-white">
                          {item.artist || item.cast[0] || 'Artist'}
                        </span>
                        <span aria-hidden="true">·</span>
                      </>
                    )}
                    <span>{item.year}</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">
                      {item.type === 'live-tv' ? 'Live TV' : isMusicVideo ? 'Music Video' : item.type}
                    </span>
                    {!isMusic && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{item.genre}</span>
                      </>
                    )}
                    {displayDuration ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{displayDuration}</span>
                      </>
                    ) : null}
                    {item.rating && item.rating !== 'PG-13' ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{item.rating}</span>
                      </>
                    ) : null}
                  </div>
                </div>
              )}

              {/* Single-Line Actions Row */}
              <div className="flex flex-wrap items-center gap-2">
                {isLiveTv && !resolvedStreamUrl ? (
                  <span className="min-h-[44px] px-4 rounded-full bg-[#171f2e] border border-[#2c364a] text-[#d4dce8] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
                    <Tv className="w-3.5 h-3.5 text-[#fb954d]" aria-hidden="true" />
                    <span>DStv Channel Guide</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={handlePlayAttempt}
                    className={`min-h-[44px] px-5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all active:scale-95 ${
                      canWatch
                        ? isMusic
                          ? 'bg-gradient-to-b from-[#ef4444] to-[#dc2626] text-white'
                          : 'bg-gradient-to-b from-[#fb954d] to-[#fa8a40] hover:from-[#fca161] hover:to-[#fb954d] text-white'
                        : 'bg-[#171f2e] border border-[#2c364a] text-[#cfd6e3] hover:border-[#fb954d]/60 hover:text-white'
                    }`}
                  >
                    {!canWatch ? (
                      <Lock className="w-3.5 h-3.5 text-[#fb954d]" />
                    ) : isPlaying ? (
                      <Pause className="w-3.5 h-3.5 fill-current" />
                    ) : (
                      <Play className="w-3.5 h-3.5 fill-current" />
                    )}
                    <span>
                      {isAudioOnlyMusic
                        ? isPlaying
                          ? 'Pause Song'
                          : 'Listen Free'
                        : isMusicVideo
                        ? isPlaying
                          ? 'Pause Video'
                          : 'Watch Video'
                        : !canWatch
                        ? 'Unlock to Watch'
                        : isPlaying
                        ? 'Pause'
                        : item.type === 'series'
                        ? `Watch P${activeEpisode}`
                        : item.type === 'live-tv'
                        ? 'Watch Live'
                        : 'Play Movie'}
                    </span>
                  </button>
                )}

                {item.type !== 'live-tv' && (!isMusic || Boolean(resolvedDownloadUrl)) && (
                  <button
                    type="button"
                    onClick={handleDownloadAttempt}
                    disabled={downloadPct !== null}
                    title={
                      !canDownload && canWatch
                        ? 'Your 4-hour pass is watch-only. Unlock Per Movie or 1 Week for downloads.'
                        : undefined
                    }
                    className={`min-h-[44px] px-4 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                      !canDownload
                        ? 'bg-[#121926] border-[#263147] text-[#9aa5ba] hover:border-[#fb954d]/60 hover:text-white'
                        : isMusic
                        ? 'bg-[#121926] border-[#ef4444]/40 text-white hover:bg-[#1a2335]'
                        : isDownloaded
                        ? 'bg-[#14251f] border-[#2a5440] text-[#fca5a5]'
                        : 'bg-[#121926] border-[#263147] text-white hover:bg-[#1a2335]'
                    }`}
                  >
                    {!canDownload ? (
                      <Lock className="w-3.5 h-3.5 text-[#fb954d]" />
                    ) : !isMusic && isDownloaded ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Download className="w-3.5 h-3.5 text-[#ef4444]" />
                    )}
                    <span>
                      {isMusic
                        ? 'Download Free'
                        : !canDownload
                        ? 'Download'
                        : downloadPct !== null
                        ? `Downloading ${downloadPct}%`
                        : isDownloaded
                        ? 'Downloaded'
                        : 'Download'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onToggleWatchlist(item.id)}
                  className={`min-h-[44px] px-4 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                    isInWatchlist
                      ? 'bg-[#1a2438] border-[#fb954d]/60 text-[#fb954d]'
                      : 'bg-[#121926] border-[#263147] text-white hover:bg-[#1a2335]'
                  }`}
                >
                  {isInWatchlist ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>In My List</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" />
                      <span>My List</span>
                    </>
                  )}
                </button>

                {canDeleteMusic &&
                  (confirmDeleteMusic ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isDeletingMusic}
                        onClick={async () => {
                          if (!onDeleteMusic) return;
                          setIsDeletingMusic(true);
                          try {
                            await onDeleteMusic(item);
                            onClose();
                          } finally {
                            setIsDeletingMusic(false);
                          }
                        }}
                        className="min-h-[44px] px-4 rounded-full bg-[#dc2626] hover:bg-[#ef4444] text-white text-xs font-semibold whitespace-nowrap shrink-0"
                      >
                        {isDeletingMusic ? 'Deleting…' : 'Confirm Delete'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteMusic(false)}
                        className="min-h-[44px] px-3 rounded-full bg-[#1a2436] text-[#b7c0d1] text-xs font-medium whitespace-nowrap shrink-0"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteMusic(true)}
                      className="min-h-[44px] px-4 rounded-full bg-[#25171c] hover:bg-[#3a1f26] border border-[#59262f] text-[#fca5a5] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Delete Song</span>
                    </button>
                  ))}
              </div>

              {gateNotice && (
                <p className="text-xs text-[#fb954d]">
                  {gateNotice === 'download-upgrade'
                    ? 'Offline downloads require unlocking this title or an unlimited pass.'
                    : !user
                    ? 'Select a price first, then log in to watch or download titles.'
                    : 'Choose a streaming pass to unlock.'}
                </p>
              )}

              {/* YouTube-Style Description Box */}
              {(isMusic || safeSynopsis || item.cast.length > 0) && (
                <div className="rounded-xl bg-[#101722] border border-[#1f293b] p-4 space-y-2">
                  {!isMusic && safeSynopsis && (
                    <>
                      <p
                        className={`text-sm leading-relaxed text-[#cfd6e3] ${
                          !isSynopsisExpanded ? 'line-clamp-3' : ''
                        }`}
                      >
                        {safeSynopsis}
                      </p>
                      {safeSynopsis.length > 140 && (
                        <button
                          type="button"
                          onClick={() => setIsSynopsisExpanded((prev) => !prev)}
                          className="text-xs font-semibold text-white hover:text-[#fb954d] inline-flex items-center gap-1"
                        >
                          <span>{isSynopsisExpanded ? 'Show less' : 'Show more'}</span>
                          {isSynopsisExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                    </>
                  )}

                  <div className="text-xs text-[#8e98ad] pt-1">
                    <span className="text-[#cfd6e3] font-medium">
                      {isMusic ? 'Artist: ' : 'Cast: '}
                    </span>
                    {isMusic
                      ? item.artist || item.cast[0] || 'Artist'
                      : item.cast.length > 0
                      ? item.cast.join(', ')
                      : 'Featured Cast'}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SLOT 3: Right Rail — Episodes & Up Next Queue (Full Mode Only) */}
          {!isMini && (
            <aside
              className={
                isTheater && !isAudioOnlyMusic
                  ? 'lg:col-start-2 lg:row-start-2 space-y-5 px-3 sm:px-6 lg:pl-0 lg:pr-6'
                  : 'lg:col-start-2 lg:row-start-1 lg:row-span-2 space-y-5'
              }
            >
              {/* Series Episodes Selector */}
              {item.episodes && item.episodes.length > 0 && (
                <div className="rounded-xl bg-[#101722] border border-[#1f293b] p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-white">Episodes</h2>
                    {currentEp && (
                      <span className="text-xs text-[#9aa5ba] tabular-nums">
                        {activeEpisode}/{item.episodes.length}
                      </span>
                    )}
                  </div>
                  <div className="space-y-1.5 max-h-[340px] overflow-y-auto pr-0.5">
                    {item.episodes.map((ep) => {
                      const selected = ep.number === activeEpisode;
                      const epDisplayDuration =
                        liveEpisodeDurations[ep.number] ||
                        (!isGenericDurationLabel(ep.duration) ? ep.duration : ep.duration);
                      return (
                        <button
                          key={ep.number}
                          type="button"
                          onClick={() => {
                            setActiveEpisode(ep.number);
                            if (!canWatch) {
                              setGateNotice('watch');
                              onRequireSubscribe(item);
                              return;
                            }
                            setIsPlaying(true);
                            setPlayTrigger((n) => n + 1);
                          }}
                          className={`w-full min-h-[48px] text-left p-2.5 rounded-lg border transition-colors flex items-start justify-between gap-2.5 ${
                            selected
                              ? 'bg-[#1a2232] border-[#fb954d]/60'
                              : 'bg-[#0c121b] border-[#1c2536] hover:border-[#2e3a52]'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white truncate flex items-center gap-1.5">
                              {!canWatch ? (
                                <Lock className="w-3 h-3 text-[#fb954d] shrink-0" aria-hidden="true" />
                              ) : selected ? (
                                <Play className="w-3 h-3 text-[#fb954d] fill-current shrink-0" aria-hidden="true" />
                              ) : null}
                              <span className="truncate tabular-nums">
                                {`P${ep.number}`}
                              </span>
                            </p>
                            {ep.synopsis && (
                              <p className="text-[11px] text-[#7c869a] mt-0.5 line-clamp-1">
                                {ep.synopsis}
                              </p>
                            )}
                          </div>
                          <span className="text-[11px] text-[#8e98ad] tabular-nums shrink-0">
                            {epDisplayDuration}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Up Next Recommendations */}
              {upNextItems.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-white">Up Next</h2>
                    <span className="text-xs text-[#8e98ad] tabular-nums">
                      {upNextItems.length} titles
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {upNextItems.map((nextItem) => {
                      const nextDuration = getDisplayDuration(nextItem, resolvedDurations);
                      const isNextLive = nextItem.type === 'live-tv';
                      const isNextVideo = isVideoCatalogType(nextItem.type);
                      const nextPartCode = getItemPartCode(nextItem);
                      const isNextUnlocked =
                        isNextLive ||
                        nextItem.type === 'music' ||
                        Boolean(
                          user &&
                            (hasFullCatalogPass ||
                              hasActiveTimedPass ||
                              unlockedMovies.includes(nextItem.id))
                        );

                      return (
                        <button
                          key={nextItem.id}
                          type="button"
                          onClick={() => {
                            if (onSelectItem) {
                              onSelectItem(nextItem);
                            }
                          }}
                          className="w-full min-h-[48px] group text-left flex items-start gap-3 p-1.5 -mx-1.5 rounded-xl hover:bg-[#121926] transition-colors"
                        >
                          <div className="relative w-36 aspect-video rounded-lg overflow-hidden bg-[#0e151f] border border-white/10 shrink-0">
                            <ResilientPosterImage
                              src={nextItem.poster}
                              alt={
                                isNextVideo
                                  ? nextPartCode
                                    ? `${nextItem.genre} ${nextPartCode}`
                                    : `${nextItem.genre} poster`
                                  : nextItem.title
                              }
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                              fallback={
                                <div className="w-full h-full flex items-center justify-center bg-[#121926]">
                                  <Film className="w-5 h-5 text-[#6d778a]" />
                                </div>
                              }
                            />
                            {isNextLive ? (
                              <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-red-600/95 text-[10px] font-bold uppercase text-white inline-flex items-center gap-1">
                                <Tv className="w-2.5 h-2.5" />
                                Live
                              </span>
                            ) : nextDuration ? (
                              <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/85 text-[10px] font-medium text-white tabular-nums">
                                {nextDuration}
                              </span>
                            ) : null}
                            {!isNextUnlocked && (
                              <span
                                aria-label="Locked"
                                className="absolute top-1 left-1 w-5 h-5 rounded-full bg-black/75 text-[#fb954d] flex items-center justify-center"
                              >
                                <Lock className="w-2.5 h-2.5" />
                              </span>
                            )}
                          </div>

                          <div className="min-w-0 flex-1 py-0.5 space-y-1">
                            {isNextVideo ? (
                              <>
                                {nextPartCode && (
                                  <p className="text-xs font-semibold text-white tabular-nums group-hover:text-[#fb954d] transition-colors">
                                    {nextPartCode}
                                  </p>
                                )}
                                <p className="text-[11px] text-[#8e98ad] truncate tabular-nums">
                                  {nextDuration || `${nextItem.year} · ${nextItem.genre}`}
                                </p>
                              </>
                            ) : (
                              <>
                                <p className="text-xs font-semibold text-white line-clamp-2 group-hover:text-[#fb954d] transition-colors">
                                  {nextItem.title}
                                </p>
                                <p className="text-[11px] text-[#8e98ad] truncate tabular-nums">
                                  {nextItem.type === 'music'
                                    ? `${nextItem.artist || nextItem.cast[0] || 'Artist'} · ${nextItem.year}`
                                    : `${nextItem.year} · ${nextItem.genre}`}
                                </p>
                              </>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}
