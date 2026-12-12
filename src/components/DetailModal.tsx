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
  Share2,
  SkipBack,
  SkipForward,
  Star,
  Flag,
} from 'lucide-react';
import { CatalogItem } from '../data/catalog';
import { type User } from 'firebase/auth';
import { PricingPlan, sanitizeMediaUrl, UgandaPlanId } from '../services/firestoreService';
import { getDisplayDuration } from '../hooks/useResolvedDurations';
import {
  extractBaseMovieTitle,
  getItemPartCode,
  getMoviePartsForItem,
  getSafeVideoSynopsis,
  isVideoCatalogType,
} from '../utils/mediaPart';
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
  autoPlayNonce?: number;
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
  autoPlayNonce = 0,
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
  const [shareCopied, setShareCopied] = useState(false);
  const [reportSubmitted, setReportSubmitted] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const watchScrollRef = useRef<HTMLDivElement | null>(null);
  const handledAutoPlayNonceRef = useRef(0);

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
    setShareCopied(false);
    setReportSubmitted(false);
    if (!controlledWatchMode) {
      setInternalWatchMode('full');
    }
    if (watchScrollRef.current) {
      watchScrollRef.current.scrollTop = 0;
    }
  }, [item?.id]);

  // Trigger immediate playback when Watch Now is clicked after payment confirmation
  useEffect(() => {
    if (!item || autoPlayNonce <= 0 || autoPlayNonce === handledAutoPlayNonceRef.current) {
      return;
    }
    if (item.type !== 'live-tv' && !canWatch) {
      return;
    }
    handledAutoPlayNonceRef.current = autoPlayNonce;
    setGateNotice(null);
    setWatchMode('full');
    setIsPlaying(true);
    setPlayTrigger((n) => n + 1);
    if (audioRef.current && item.type === 'music') {
      void audioRef.current.play().catch(() => undefined);
    }
  }, [autoPlayNonce, item, canWatch, setWatchMode]);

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

  const sameMovieParts = useMemo(() => {
    if (!item || !isVideoTitle) return [];
    return getMoviePartsForItem(item, catalogItems);
  }, [item, isVideoTitle, catalogItems]);

  const movieBaseTitle = useMemo(() => {
    if (!item) return '';
    return isVideoTitle ? extractBaseMovieTitle(item.title) || item.title : item.title;
  }, [item, isVideoTitle]);

  // Build ordered Up Next recommendations queue:
  // For movies/series, strictly show ONLY the parts of the movie the user chose.
  const upNextItems = useMemo(() => {
    if (!item || catalogItems.length === 0) return [];
    if (isVideoTitle) {
      return sameMovieParts.filter((candidate) => candidate.id !== item.id);
    }
    const candidates = catalogItems.filter((candidate) => {
      if (candidate.id === item.id) return false;
      if (isLiveTv) return candidate.type === 'live-tv';
      if (isMusic) return candidate.type === 'music';
      return false;
    });

    const sorted = [...candidates].sort((a, b) => {
      const aScore = isMusic
        ? a.artist && item.artist && a.artist.toLowerCase() === item.artist.toLowerCase()
          ? 3
          : 1
        : a.genre.toLowerCase() === item.genre.toLowerCase()
        ? 2
        : 1;
      const bScore = isMusic
        ? b.artist && item.artist && b.artist.toLowerCase() === item.artist.toLowerCase()
          ? 3
          : 1
        : b.genre.toLowerCase() === item.genre.toLowerCase()
        ? 2
        : 1;
      return bScore - aScore;
    });
    return sorted.slice(0, 12);
  }, [catalogItems, item, isVideoTitle, sameMovieParts, isLiveTv, isMusic]);

  // Related titles for the bottom 2:3 poster grid (Luo Ancient Movies watch page style)
  const relatedItems = useMemo(() => {
    if (!item || catalogItems.length === 0) return [];
    const partIds = new Set(sameMovieParts.map((p) => p.id));
    partIds.add(item.id);
    const primaryGenre = (item.genre || '').toLowerCase().split(',')[0]?.trim() || '';
    const candidates = catalogItems.filter((candidate) => {
      if (partIds.has(candidate.id)) return false;
      if (isLiveTv) return candidate.type === 'live-tv';
      if (isMusic) return candidate.type === 'music';
      return candidate.type === item.type;
    });
    const seenBaseTitles = new Set<string>();
    const deduped: CatalogItem[] = [];
    const sorted = [...candidates].sort((a, b) => {
      const aMatch = primaryGenre && (a.genre || '').toLowerCase().includes(primaryGenre) ? 2 : 1;
      const bMatch = primaryGenre && (b.genre || '').toLowerCase().includes(primaryGenre) ? 2 : 1;
      if (bMatch !== aMatch) return bMatch - aMatch;
      return (b.year || 0) - (a.year || 0);
    });
    for (const candidate of sorted) {
      if (isVideoCatalogType(candidate.type)) {
        const key = (extractBaseMovieTitle(candidate.title) || candidate.title).toLowerCase();
        if (seenBaseTitles.has(key)) continue;
        seenBaseTitles.add(key);
      }
      deduped.push(candidate);
      if (deduped.length >= 12) break;
    }
    return deduped;
  }, [catalogItems, item, sameMovieParts, isLiveTv, isMusic]);

  const nextEpisode = useMemo(() => {
    if (!item?.episodes || item.episodes.length === 0) return null;
    const idx = item.episodes.findIndex((ep) => ep.number === activeEpisode);
    if (idx >= 0 && idx + 1 < item.episodes.length) {
      return item.episodes[idx + 1];
    }
    return null;
  }, [item, activeEpisode]);

  const previousEpisode = useMemo(() => {
    if (!item?.episodes || item.episodes.length === 0) return null;
    const idx = item.episodes.findIndex((ep) => ep.number === activeEpisode);
    if (idx > 0) {
      return item.episodes[idx - 1];
    }
    return null;
  }, [item, activeEpisode]);

  const previousEpisodeAction = useMemo(() => {
    if (previousEpisode) {
      return {
        label: `P${previousEpisode.number}`,
        trigger: () => {
          setActiveEpisode(previousEpisode.number);
          setIsPlaying(true);
          setPlayTrigger((n) => n + 1);
        },
      };
    }
    if (item && isVideoTitle && sameMovieParts.length > 1 && onSelectItem) {
      const idx = sameMovieParts.findIndex((part) => part.id === item.id);
      if (idx > 0) {
        const prevPart = sameMovieParts[idx - 1];
        return {
          label: getItemPartCode(prevPart) || prevPart.title,
          trigger: () => {
            setWatchMode('full');
            onSelectItem(prevPart);
          },
        };
      }
    }
    return null;
  }, [previousEpisode, item, isVideoTitle, sameMovieParts, onSelectItem, setWatchMode]);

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
    const nextItem =
      item && isVideoTitle && sameMovieParts.length > 1
        ? (() => {
            const idx = sameMovieParts.findIndex((part) => part.id === item.id);
            return idx >= 0 && idx + 1 < sameMovieParts.length ? sameMovieParts[idx + 1] : null;
          })()
        : upNextItems[0];
    if (!nextItem || !onSelectItem) return null;
    const nextUnlocked =
      nextItem.type === 'live-tv' ||
      nextItem.type === 'music' ||
      Boolean(user && (hasFullCatalogPass || hasActiveTimedPass || unlockedMovies.includes(nextItem.id)));
    if (!nextUnlocked) return null;
    const nextPartCode = getItemPartCode(nextItem);
    return {
      label: isVideoCatalogType(nextItem.type) ? nextPartCode || nextItem.title : nextItem.title,
      trigger: () => {
        setWatchMode('full');
        onSelectItem(nextItem);
      },
    };
  }, [
    nextEpisode,
    item,
    isVideoTitle,
    sameMovieParts,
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
      const perMoviePlanId = pricingPlans.find((p) => p.accessType === 'per-movie')?.id ?? 'single-movie';
      onRequireSubscribe(item, canWatch ? perMoviePlanId : undefined);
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

  const handleShare = async () => {
    const shareTitle =
      isVideoTitle && item.type === 'series' && currentEp
        ? `${item.title} · P${currentEp.number}`
        : item.title;
    const shareUrl = typeof window !== 'undefined' ? window.location.href : '';
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({
          title: shareTitle,
          text: `Watch ${shareTitle} on Wanluomovies`,
          url: shareUrl,
        });
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard && shareUrl) {
        await navigator.clipboard.writeText(shareUrl);
        setShareCopied(true);
        window.setTimeout(() => setShareCopied(false), 2200);
      }
    } catch {
      // Share cancelled or unavailable
    }
  };

  const miniPercent =
    miniProgress.duration > 0
      ? Math.min(100, Math.max(0, (miniProgress.currentTime / miniProgress.duration) * 100))
      : 0;

  const hasEpisodesPanel = Boolean(item.episodes && item.episodes.length > 0);
  const hasMultiPartPanel = Boolean(
    isVideoTitle &&
      sameMovieParts.length > 0 &&
      (!item.episodes || item.episodes.length === 0 || sameMovieParts.length > 1)
  );
  const hasSidebarContent = Boolean(
    hasEpisodesPanel || hasMultiPartPanel || (!isVideoTitle && upNextItems.length > 0)
  );
  const displayRatingValue =
    item.rating && item.rating.trim() ? item.rating.trim() : isLiveTv ? 'LIVE' : 'HD';
  const activeCodeBadge =
    isVideoTitle && item.type === 'series' && currentEp
      ? `P${String(currentEp.number).padStart(2, '0')}`
      : itemPartCode || null;

  const renderEpisodesAndPartsPanel = (compactMobile: boolean) => (
    <div className={compactMobile ? 'p-4 space-y-4' : 'p-4 space-y-4'}>
      {hasEpisodesPanel && item.episodes && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#171f2e] flex items-center gap-2 min-w-0">
              <span className="rounded-md bg-[#0077c1] px-2 py-0.5 text-xs font-bold text-white shrink-0">
                {item.type === 'movie' ? 'Parts' : 'Ep'}
              </span>
              <span className="truncate">
                {item.type === 'movie'
                  ? `All Parts (${item.episodes.length})`
                  : `Episodes (${item.episodes.length})`}
              </span>
            </h3>
            <span className="text-xs font-medium text-[#0077c1] shrink-0">Tap box to play</span>
          </div>

          <div
            className={
              compactMobile
                ? 'grid grid-cols-5 sm:grid-cols-6 md:grid-cols-8 gap-2'
                : 'grid grid-cols-5 gap-1.5'
            }
          >
            {item.episodes.map((ep) => {
              const selected = ep.number === activeEpisode;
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
                  aria-label={`Play part ${ep.number}`}
                  className={`relative aspect-square min-h-[44px] flex flex-col items-center justify-center rounded-lg text-xs font-bold tabular-nums transition-all active:scale-95 ${
                    selected
                      ? 'bg-[#0077c1] text-white shadow-md shadow-[#0077c1]/25 ring-2 ring-[#0077c1]/30'
                      : 'bg-[#e3e8ee]/80 hover:bg-[#6bd8de]/35 text-[#171f2e] border border-white/80'
                  }`}
                >
                  {!canWatch && (
                    <Lock
                      className={`absolute top-1 right-1 w-2.5 h-2.5 ${
                        selected ? 'text-white/90' : 'text-[#0077c1]'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                  {selected && canWatch ? (
                    <Play className="w-3.5 h-3.5 fill-current mb-0.5" aria-hidden="true" />
                  ) : null}
                  <span>{String(ep.number).padStart(2, '0')}</span>
                </button>
              );
            })}
          </div>

          {currentEp && (
            <div className="rounded-lg bg-white/80 border border-[#171f2e]/10 px-3 py-2 flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#171f2e] truncate">
                {currentEp.title?.trim() &&
                currentEp.title.trim().toLowerCase() !== `p${currentEp.number}` &&
                currentEp.title.trim().toLowerCase() !== `part ${currentEp.number}`
                  ? `P${currentEp.number} · ${currentEp.title.trim()}`
                  : `Part ${currentEp.number}`}
              </span>
              <span className="text-[#596475] tabular-nums shrink-0">
                {liveEpisodeDurations[currentEp.number] ||
                  (!isGenericDurationLabel(currentEp.duration)
                    ? currentEp.duration
                    : currentEp.duration)}
              </span>
            </div>
          )}
        </div>
      )}

      {hasMultiPartPanel && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#171f2e] truncate">
              Parts · {movieBaseTitle}
            </h3>
            <span className="text-xs font-medium text-[#0077c1] shrink-0">Tap box to play</span>
          </div>

          <div
            className={
              compactMobile
                ? 'grid grid-cols-5 sm:grid-cols-6 md:grid-cols-8 gap-2'
                : 'grid grid-cols-4 gap-1.5'
            }
          >
            {sameMovieParts.map((partItem, idx) => {
              const isCurrentPart = partItem.id === item.id;
              const partCode = getItemPartCode(partItem);
              const shortCode = partCode || `P${String(idx + 1).padStart(2, '0')}`;
              const isPartUnlocked = Boolean(
                user &&
                  (hasFullCatalogPass ||
                    hasActiveTimedPass ||
                    unlockedMovies.includes(partItem.id))
              );
              return (
                <button
                  key={partItem.id}
                  type="button"
                  onClick={() => {
                    if (isCurrentPart) {
                      handlePlayAttempt();
                    } else {
                      onSelectItem?.(partItem);
                    }
                  }}
                  title={partItem.title}
                  className={`relative aspect-square min-h-[44px] flex flex-col items-center justify-center rounded-lg text-xs font-bold tabular-nums transition-all active:scale-95 ${
                    isCurrentPart
                      ? 'bg-[#0077c1] text-white shadow-md shadow-[#0077c1]/25 ring-2 ring-[#0077c1]/30'
                      : 'bg-[#e3e8ee]/80 hover:bg-[#6bd8de]/35 text-[#171f2e] border border-white/80'
                  }`}
                >
                  {!isPartUnlocked && (
                    <Lock
                      className={`absolute top-1 right-1 w-2.5 h-2.5 ${
                        isCurrentPart ? 'text-white/90' : 'text-[#0077c1]'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                  {isCurrentPart && isPartUnlocked ? (
                    <Play className="w-3.5 h-3.5 fill-current mb-0.5" aria-hidden="true" />
                  ) : null}
                  <span className="truncate max-w-full px-1">{shortCode}</span>
                </button>
              );
            })}
          </div>

          {!compactMobile && sameMovieParts.length > 1 && (
            <div className="space-y-1.5 max-h-[260px] overflow-y-auto pr-0.5 pt-1">
              {sameMovieParts.map((partItem, idx) => {
                const isCurrentPart = partItem.id === item.id;
                const partDuration = getDisplayDuration(partItem, resolvedDurations);
                const partCode = getItemPartCode(partItem);
                return (
                  <button
                    key={partItem.id}
                    type="button"
                    onClick={() => {
                      if (isCurrentPart) {
                        handlePlayAttempt();
                      } else {
                        onSelectItem?.(partItem);
                      }
                    }}
                    className={`w-full min-h-[44px] text-left px-2.5 py-2 rounded-lg border text-xs transition-colors flex items-center justify-between gap-2 ${
                      isCurrentPart
                        ? 'bg-[#0077c1]/10 border-[#0077c1] text-[#0077c1] font-semibold'
                        : 'bg-white/70 border-[#171f2e]/10 text-[#171f2e] hover:bg-white'
                    }`}
                  >
                    <span className="truncate">
                      {partCode ? `${partCode} · ` : `P${idx + 1} · `}
                      {partItem.title}
                    </span>
                    {partDuration && (
                      <span className="text-[11px] text-[#596475] tabular-nums shrink-0">
                        {partDuration}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {!isVideoTitle && upNextItems.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#171f2e]">
              {isLiveTv ? 'Live Channels' : 'Up Next'}
            </h3>
            <span className="text-xs text-[#596475] tabular-nums">
              {upNextItems.length} {isLiveTv ? 'channels' : 'tracks'}
            </span>
          </div>
          <div className="space-y-2 max-h-[420px] overflow-y-auto pr-0.5">
            {upNextItems.map((nextItem) => {
              const nextDuration = getDisplayDuration(nextItem, resolvedDurations);
              const isNextLive = nextItem.type === 'live-tv';
              return (
                <button
                  key={nextItem.id}
                  type="button"
                  onClick={() => onSelectItem?.(nextItem)}
                  className="w-full min-h-[48px] group text-left flex items-center gap-2.5 p-1.5 rounded-lg bg-white/60 hover:bg-white border border-white/80 hover:border-[#0077c1]/30 transition-colors"
                >
                  <div className="relative w-20 aspect-video rounded-md overflow-hidden bg-[#171f2e] shrink-0">
                    <ResilientPosterImage
                      src={nextItem.poster}
                      alt={nextItem.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      fallback={
                        <div className="w-full h-full flex items-center justify-center bg-[#171f2e]">
                          <Film className="w-4 h-4 text-slate-400" />
                        </div>
                      }
                    />
                    {isNextLive ? (
                      <span className="absolute bottom-0.5 right-0.5 px-1 py-0.5 rounded bg-[#0077c1] text-[9px] font-bold uppercase text-white">
                        Live
                      </span>
                    ) : nextDuration ? (
                      <span className="absolute bottom-0.5 right-0.5 px-1 py-0.5 rounded bg-black/80 text-[9px] font-medium text-white tabular-nums">
                        {nextDuration}
                      </span>
                    ) : null}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#171f2e] line-clamp-2 group-hover:text-[#0077c1] transition-colors">
                      {nextItem.title}
                    </p>
                    <p className="text-[11px] text-[#596475] truncate tabular-nums mt-0.5">
                      {nextItem.artist || `${nextItem.year} · ${nextItem.genre}`}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div
      ref={watchScrollRef}
      role={isMini ? 'region' : 'dialog'}
      aria-modal={!isMini}
      aria-labelledby="detail-modal-title"
      className={
        isMini
          ? 'fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] sm:bottom-5 left-3 right-3 sm:left-auto sm:right-5 sm:w-[390px] z-40 rounded-2xl bg-white/95 backdrop-blur-md border border-[#171f2e]/15 text-[#171f2e] shadow-[0_30px_80px_-20px_rgba(24,56,110,0.45)] overflow-hidden'
          : 'fixed inset-0 z-50 bg-[#eef4fb] text-[#171f2e] overflow-y-auto'
      }
    >
      {/* Subtle Luo Ancient Sky-Glass Ambient Gradient Backdrop (Full Mode Only) */}
      {!isMini && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 overflow-hidden"
          style={{
            background:
              'radial-gradient(600px circle at 10% 8%, rgba(103,213,245,0.22), transparent 60%), radial-gradient(540px circle at 92% 12%, rgba(243,188,237,0.18), transparent 60%), radial-gradient(580px circle at 80% 88%, rgba(162,243,199,0.16), transparent 60%)',
          }}
        />
      )}

      {/* Watch Page Top Bar (Full Mode Only) */}
      {!isMini && (
        <header className="sticky top-0 z-40 h-12 sm:h-14 bg-[#eef4fb]/85 backdrop-blur-md border-b border-[#171f2e]/10 px-2 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setWatchMode('mini')}
              aria-label="Minimize to mini-player"
              title="Minimize to mini-player"
              className="min-w-[44px] min-h-[44px] rounded-full hover:bg-white/80 text-[#596475] hover:text-[#171f2e] flex items-center justify-center transition-colors shrink-0"
            >
              <ChevronDown className="w-5 h-5" />
            </button>
            <div className="min-w-0 flex items-center gap-2">
              <span className="font-display text-sm sm:text-base font-bold tracking-tight text-[#171f2e] whitespace-nowrap shrink-0">
                Wanluomovies
              </span>
              <span className="text-[#596475]/50 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="text-xs text-[#596475] truncate hidden sm:inline tabular-nums">
                {isVideoTitle && item.type === 'series' && currentEp
                  ? `${item.title} · P${currentEp.number}`
                  : item.title}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close player"
            className="min-w-[44px] min-h-[44px] rounded-full hover:bg-white/80 text-[#596475] hover:text-[#171f2e] flex items-center justify-center transition-colors shrink-0"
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
            : 'relative z-10 w-full max-w-[1440px] mx-auto pb-20 lg:pb-10'
        }
      >
        <div
          className={
            isMini
              ? 'flex items-center w-full'
              : isTheater && !isAudioOnlyMusic
              ? 'flex flex-col'
              : 'flex flex-col lg:flex-row lg:items-start'
          }
        >
          {/* PRIMARY WATCH COLUMN: Player Stage + Action Bar + Mobile Episodes + Info */}
          <div className={isMini ? 'flex items-center w-full' : 'flex-1 min-w-0'}>
            {/* SLOT 1: Single Mounted Media Stage */}
            <div
              id="video-player"
              className={
                isMini
                  ? isAudioOnlyMusic
                    ? 'w-16 h-14 shrink-0 bg-[#171f2e] relative overflow-hidden cursor-pointer'
                    : 'w-28 aspect-video shrink-0 bg-[#171f2e] relative overflow-hidden'
                  : isAudioOnlyMusic
                  ? 'relative w-full lg:m-4 lg:w-[calc(100%-2rem)] lg:rounded-xl bg-[#171f2e] overflow-hidden shadow-[0_20px_40px_-20px_rgba(24,56,110,0.45)]'
                  : isTheater
                  ? 'w-full bg-[#0e0f12] border-b border-[#171f2e]/15'
                  : 'relative w-full aspect-video bg-[#171f2e] lg:mt-4 lg:ml-6 lg:w-[calc(100%-1.5rem)] lg:rounded-lg overflow-hidden shadow-[0_20px_40px_-20px_rgba(24,56,110,0.45)]'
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
                        <div className="w-full h-full flex items-center justify-center bg-[#171f2e]">
                          <Music className="w-6 h-6 text-[#42c2e6]" />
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
                    <div className="relative z-10 p-5 sm:p-6 flex flex-col gap-5 bg-gradient-to-b from-[#171f2e]/60 to-[#0e0f12]/95">
                      <div className="flex flex-col sm:flex-row items-center sm:items-end gap-4 sm:gap-5">
                        <div className="w-40 h-40 sm:w-44 sm:h-44 rounded-xl overflow-hidden bg-[#0e0f12] border border-white/15 shadow-2xl shrink-0">
                          <ResilientPosterImage
                            src={item.poster}
                            alt={item.title}
                            className="w-full h-full object-contain"
                            fallback={
                              <div className="w-full h-full flex items-center justify-center bg-gradient-to-b from-[#1d1f23] to-[#0e0f12]">
                                <Music className="w-10 h-10 text-[#42c2e6]" />
                              </div>
                            }
                          />
                        </div>
                        <div className="min-w-0 flex-1 text-center sm:text-left space-y-1.5">
                          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#42c2e6]">
                            <Music className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{item.artist || item.cast[0] || 'Artist'} · Audio Only</span>
                          </div>
                          <h1
                            id="detail-modal-title"
                            className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight break-words"
                          >
                            {item.title}
                          </h1>
                          <p className="text-xs text-slate-300 tabular-nums">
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
                    episodes={item.episodes}
                    activeEpisode={activeEpisode}
                    onSelectEpisode={(epNum) => {
                      setActiveEpisode(epNum);
                      if (!canWatch) {
                        setGateNotice('watch');
                        onRequireSubscribe(item);
                        return;
                      }
                      setIsPlaying(true);
                      setPlayTrigger((n) => n + 1);
                    }}
                    movieParts={sameMovieParts}
                    upNextItems={upNextItems}
                    onSelectUpNextItem={(nextItem) => {
                      setWatchMode('full');
                      onSelectItem?.(nextItem);
                    }}
                    unlockedMovies={unlockedMovies}
                    resolvedDurations={resolvedDurations}
                    layoutVariant={
                      item.type === 'movie' || item.type === 'series' ? 'cinematic' : 'classic'
                    }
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
                    onMinimize={() => setWatchMode('mini')}
                    onExpandFromMini={handleExpandFromMini}
                    onPrevious={previousEpisodeAction?.trigger}
                    previousTitle={previousEpisodeAction?.label}
                    onNextUp={firstPlayableUpNext?.trigger}
                    nextUpTitle={firstPlayableUpNext?.label}
                    isInWatchlist={isInWatchlist}
                    onToggleWatchlist={() => onToggleWatchlist(item.id)}
                    isDownloaded={isDownloaded}
                    canDownload={canDownload}
                    downloadPct={downloadPct}
                    onDownload={handleDownloadAttempt}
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
                  <div className="rounded-xl bg-[#0e0f12]/90 border border-white/10 p-3">
                    {driveAudioId && useDriveAudioFallback ? (
                      <iframe
                        src={`https://drive.google.com/file/d/${encodeURIComponent(driveAudioId)}/preview`}
                        title={item.title}
                        allow="autoplay"
                        className="w-full h-20 border-0 rounded-lg bg-[#0e0f12]"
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
                    {streamError && <p className="mt-2 text-xs text-rose-400">{streamError}</p>}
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
                  className="flex-1 min-w-0 px-3 py-2 text-left hover:bg-[#eef4fb]/70 transition-colors"
                >
                  <p
                    id="detail-modal-title"
                    className="text-xs font-semibold text-[#171f2e] truncate tabular-nums"
                  >
                    {isVideoTitle && item.type === 'series' && currentEp
                      ? `${item.title} · P${currentEp.number}`
                      : item.title}
                  </p>
                  <p className="text-[11px] text-[#596475] truncate tabular-nums mt-0.5">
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
                    className="min-w-[44px] min-h-[44px] rounded-full hover:bg-[#eef4fb] text-[#171f2e] flex items-center justify-center transition-colors"
                  >
                    {!canWatch ? (
                      <Lock className="w-4 h-4 text-[#0077c1]" />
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
                    className="min-w-[44px] min-h-[44px] rounded-full hover:bg-[#eef4fb] text-[#596475] hover:text-[#171f2e] hidden sm:flex items-center justify-center transition-colors"
                  >
                    <Maximize2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close mini-player"
                    className="min-w-[44px] min-h-[44px] rounded-full hover:bg-[#eef4fb] text-[#596475] hover:text-[#171f2e] flex items-center justify-center transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Luo Ancient Blue Mini-Player Progress Line */}
                <div className="absolute inset-x-0 bottom-0 h-0.5 bg-[#e3e8ee] pointer-events-none">
                  <div
                    className="h-full bg-[#0077c1] transition-[width] duration-150"
                    style={{ width: `${isLiveTv ? 100 : miniPercent}%` }}
                  />
                </div>
              </>
            )}

            {/* LUO ANCIENT ACTION BAR DIRECTLY BELOW PLAYER (Full Mode Only) */}
            {!isMini && (
              <>
                <div className="flex flex-wrap items-center justify-around gap-2 border-b border-[#171f2e]/10 py-3 px-3 sm:px-6 bg-white/75 backdrop-blur-md lg:mt-3 lg:mx-6 lg:rounded-xl lg:border lg:border-white/80 lg:shadow-[0_1px_0_0_rgba(255,255,255,0.9)_inset,0_20px_40px_-20px_rgba(45,71,114,0.2)]">
                  {/* Share */}
                  <button
                    type="button"
                    onClick={handleShare}
                    className="min-w-[52px] min-h-[44px] flex flex-col items-center justify-center gap-1 text-[#596475] hover:text-[#171f2e] transition-colors"
                  >
                    {shareCopied ? (
                      <Check className="w-5 h-5 text-[#24a965]" aria-hidden="true" />
                    ) : (
                      <Share2 className="w-5 h-5" aria-hidden="true" />
                    )}
                    <span className="text-xs font-medium whitespace-nowrap">
                      {shareCopied ? 'Copied' : 'Share'}
                    </span>
                  </button>

                  {/* My List */}
                  <button
                    type="button"
                    onClick={() => onToggleWatchlist(item.id)}
                    className={`min-w-[52px] min-h-[44px] flex flex-col items-center justify-center gap-1 transition-colors ${
                      isInWatchlist
                        ? 'text-[#0077c1]'
                        : 'text-[#596475] hover:text-[#171f2e]'
                    }`}
                  >
                    {isInWatchlist ? (
                      <Check className="w-5 h-5" aria-hidden="true" />
                    ) : (
                      <Plus className="w-5 h-5" aria-hidden="true" />
                    )}
                    <span className="text-xs font-medium whitespace-nowrap">
                      {isInWatchlist ? 'Saved' : 'My List'}
                    </span>
                  </button>

                  {/* Prev Ep / Previous */}
                  <button
                    type="button"
                    onClick={() => previousEpisodeAction?.trigger()}
                    disabled={!previousEpisodeAction}
                    className={`min-w-[56px] min-h-[44px] flex flex-col items-center justify-center gap-1 transition-colors ${
                      previousEpisodeAction
                        ? 'text-[#596475] hover:text-[#171f2e]'
                        : 'text-[#596475]/40 cursor-not-allowed'
                    }`}
                  >
                    <SkipBack className="w-5 h-5" aria-hidden="true" />
                    <span className="text-xs font-medium whitespace-nowrap">
                      {item.type === 'series' ? 'Prev Ep' : 'Previous'}
                    </span>
                  </button>

                  {/* Next Ep / Next */}
                  <button
                    type="button"
                    onClick={() => firstPlayableUpNext?.trigger()}
                    disabled={!firstPlayableUpNext}
                    className={`min-w-[56px] min-h-[44px] flex flex-col items-center justify-center gap-1 transition-colors ${
                      firstPlayableUpNext
                        ? 'text-[#596475] hover:text-[#171f2e]'
                        : 'text-[#596475]/40 cursor-not-allowed'
                    }`}
                  >
                    <SkipForward className="w-5 h-5" aria-hidden="true" />
                    <span className="text-xs font-medium whitespace-nowrap">
                      {item.type === 'series' ? 'Next Ep' : 'Next'}
                    </span>
                  </button>

                  {/* Primary Action CTA(s): Watch/Subscribe + Signature Blue Download Button */}
                  <div className="flex items-center gap-2 shrink-0">
                    {isLiveTv && !resolvedStreamUrl ? (
                      <span className="min-h-[44px] px-4 rounded-lg bg-[#e3e8ee] text-[#171f2e] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap">
                        <Tv className="w-4 h-4 text-[#0077c1]" aria-hidden="true" />
                        <span>Channel Guide</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={handlePlayAttempt}
                        className={`min-h-[44px] px-4 rounded-lg text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors active:scale-95 ${
                          !canWatch || isLiveTv
                            ? 'bg-[#0077c1] hover:bg-[#0063a3] text-white shadow-sm'
                            : 'bg-white hover:bg-[#eef4fb] text-[#171f2e] border border-[#171f2e]/15'
                        }`}
                      >
                        {!canWatch ? (
                          <Lock className="w-4 h-4" aria-hidden="true" />
                        ) : isPlaying ? (
                          <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
                        ) : (
                          <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                        )}
                        <span>
                          {isAudioOnlyMusic
                            ? isPlaying
                              ? 'Pause'
                              : 'Listen'
                            : isMusicVideo
                            ? isPlaying
                              ? 'Pause'
                              : 'Watch'
                            : !canWatch
                            ? 'Subscribe'
                            : isPlaying
                            ? 'Pause'
                            : isLiveTv
                            ? 'Watch Live'
                            : 'Watch'}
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
                            ? 'Your active pass is watch-only. Unlock Per Movie to download this title.'
                            : undefined
                        }
                        className={`min-h-[44px] px-4 rounded-lg text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed active:scale-95 ${
                          isDownloaded && !isMusic
                            ? 'bg-[#24a965] hover:bg-[#1f9558] text-white shadow-sm'
                            : 'bg-[#0077c1] hover:bg-[#0063a3] text-white shadow-sm'
                        }`}
                      >
                        {!canDownload ? (
                          <Lock className="w-4 h-4" aria-hidden="true" />
                        ) : !isMusic && isDownloaded ? (
                          <Check className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Download className="w-4 h-4" aria-hidden="true" />
                        )}
                        <span>
                          {isMusic
                            ? 'Download'
                            : downloadPct !== null
                            ? `${downloadPct}%`
                            : isDownloaded
                            ? 'Downloaded'
                            : 'Download'}
                        </span>
                      </button>
                    )}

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
                            className="min-h-[44px] px-3.5 rounded-lg bg-[#de3b3d] hover:bg-rose-700 text-white text-xs font-semibold whitespace-nowrap transition-colors"
                          >
                            {isDeletingMusic ? 'Deleting…' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteMusic(false)}
                            className="min-h-[44px] px-3 rounded-lg bg-[#e3e8ee] hover:bg-slate-200 text-[#171f2e] text-xs font-medium whitespace-nowrap transition-colors"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteMusic(true)}
                          className="min-h-[44px] px-3.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                          <span>Delete</span>
                        </button>
                      ))}
                  </div>
                </div>

                {gateNotice && (
                  <div className="px-4 lg:px-6 pt-3">
                    <p className="text-xs font-semibold text-[#0077c1]">
                      {gateNotice === 'download-upgrade'
                        ? 'Offline downloads require unlocking this title with Per Movie.'
                        : !user
                        ? 'Select a price first, then log in to watch or download titles.'
                        : 'Choose a streaming pass to unlock.'}
                    </p>
                  </div>
                )}

                {/* MOBILE EPISODES / PARTS TILE GRID (Luo Ancient Mobile Watch Layout) */}
                {hasSidebarContent && (
                  <div className="lg:hidden bg-white/75 backdrop-blur-md border-b border-[#171f2e]/10">
                    {renderEpisodesAndPartsPanel(true)}
                  </div>
                )}

                {/* TITLE, PIPE-SEPARATED METADATA & 2-COLUMN INFO SECTION */}
                <div className="px-4 lg:px-6 py-5">
                  {!isAudioOnlyMusic && (
                    <div className="flex items-start justify-between gap-3 mb-4">
                      <div className="min-w-0">
                        <h1
                          id="detail-modal-title"
                          className="font-display text-xl lg:text-2xl font-bold text-[#171f2e] tracking-tight flex flex-wrap items-center gap-2 [text-wrap:balance]"
                        >
                          <span>{item.title}</span>
                          {activeCodeBadge && (
                            <span className="text-base font-normal text-[#596475] tabular-nums">
                              {activeCodeBadge}
                            </span>
                          )}
                        </h1>
                        <div className="flex flex-wrap items-center gap-2 text-sm text-[#596475] mt-1.5 tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <Star
                              className="w-4 h-4 text-[#e49e22] fill-[#e49e22]"
                              aria-hidden="true"
                            />
                            <span className="text-[#171f2e] font-semibold">
                              {displayRatingValue}
                            </span>
                          </span>
                          <span aria-hidden="true">|</span>
                          <span>{item.year}</span>
                          {!isMusic && item.genre && (
                            <>
                              <span aria-hidden="true">|</span>
                              <span>{item.genre}</span>
                            </>
                          )}
                          {isMusic && (
                            <>
                              <span aria-hidden="true">|</span>
                              <span>{item.artist || item.cast[0] || 'Artist'}</span>
                            </>
                          )}
                          {displayDuration && (
                            <>
                              <span aria-hidden="true">|</span>
                              <span>{displayDuration}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* 2-Column Story Overview & Rating Block (Luo Ancient Watch Layout) */}
                  <div className="grid md:grid-cols-2 gap-6 py-5 border-t border-[#171f2e]/10">
                    <div className="space-y-2 min-w-0">
                      <h2 className="text-lg font-bold text-[#171f2e]">
                        {isVideoTitle && currentEp?.title
                          ? currentEp.title
                          : !isMusic
                          ? 'Story Overview'
                          : item.title}
                      </h2>
                      <p className="text-xs font-medium text-[#596475] tabular-nums">
                        {item.year}
                        {displayDuration ? ` · ${displayDuration}` : ''}
                      </p>
                      {!isMusic && safeSynopsis ? (
                        <>
                          <p
                            className={`text-sm text-[#596475] leading-relaxed ${
                              !isSynopsisExpanded ? 'line-clamp-4' : ''
                            }`}
                          >
                            {safeSynopsis}
                          </p>
                          {safeSynopsis.length > 180 && (
                            <button
                              type="button"
                              onClick={() => setIsSynopsisExpanded((prev) => !prev)}
                              className="text-xs font-semibold text-[#0077c1] hover:underline inline-flex items-center gap-1 pt-0.5"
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
                      ) : (
                        <p className="text-sm text-[#596475] leading-relaxed">
                          {isMusic
                            ? `${item.artist || item.cast[0] || 'Featured Artist'} — Stream and download free on Wanluomovies.`
                            : `Watch ${item.title} on Wanluomovies.`}
                        </p>
                      )}
                    </div>

                    <div className="space-y-3 md:border-l md:border-[#171f2e]/10 md:pl-6">
                      <div className="flex items-center gap-2.5">
                        <Star
                          className="w-8 h-8 text-[#e49e22] fill-[#e49e22] shrink-0"
                          aria-hidden="true"
                        />
                        <span className="text-3xl font-bold text-[#171f2e] tabular-nums">
                          {displayRatingValue}
                        </span>
                      </div>
                      <div className="text-sm text-[#596475] space-y-1.5">
                        <p>
                          <span className="font-semibold text-[#171f2e]">
                            {isMusic ? 'Artist: ' : 'Genre: '}
                          </span>
                          {isMusic ? item.artist || item.cast[0] || 'Artist' : item.genre}
                        </p>
                        {!isMusic && (
                          <p>
                            <span className="font-semibold text-[#171f2e]">Cast: </span>
                            {item.cast.length > 0 ? item.cast.join(', ') : 'Featured Cast'}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Rights & Report Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-t border-[#171f2e]/10 text-xs sm:text-sm text-[#596475]">
                    <p>
                      {reportSubmitted
                        ? 'Thanks — your playback issue report has been noted.'
                        : 'Find any content issue or broken stream? Let us know.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => setReportSubmitted((prev) => !prev)}
                      className="min-h-[40px] px-2.5 rounded-lg inline-flex items-center gap-1.5 hover:text-[#171f2e] hover:bg-white/70 transition-colors shrink-0"
                    >
                      <Flag className="w-4 h-4" aria-hidden="true" />
                      <span>{reportSubmitted ? 'Reported' : 'Report'}</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* RIGHT DESKTOP SIDEBAR: Episodes / Parts Tile Grid (Full Mode Only) */}
          {!isMini && hasSidebarContent && (
            <aside
              className={
                isTheater && !isAudioOnlyMusic
                  ? 'hidden lg:block w-full px-6 pb-4'
                  : 'hidden lg:block lg:w-72 xl:w-80 shrink-0 bg-white/75 backdrop-blur-md border-l border-[#171f2e]/10 lg:mt-4 lg:mr-6 lg:rounded-xl lg:border lg:border-white/80 lg:shadow-[0_1px_0_0_rgba(255,255,255,0.9)_inset,0_20px_40px_-20px_rgba(45,71,114,0.2)]'
              }
            >
              {renderEpisodesAndPartsPanel(false)}
            </aside>
          )}
        </div>

        {/* RELATED MOVIES / SERIES 2:3 POSTER GRID (Full Mode Only — Luo Ancient Style) */}
        {!isMini && relatedItems.length > 0 && (
          <section className="px-4 lg:px-6 pt-6">
            <h2 className="font-display text-xl lg:text-2xl font-bold text-[#171f2e] mb-4">
              {isLiveTv
                ? 'More Live Channels'
                : isMusic
                ? 'Related Music'
                : item.type === 'series'
                ? 'Related Series'
                : 'Related Movies'}
            </h2>

            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 2xl:grid-cols-7 gap-2.5 lg:gap-3.5">
              {relatedItems.map((relItem) => {
                const isRelUnlocked =
                  relItem.type === 'live-tv' ||
                  relItem.type === 'music' ||
                  Boolean(
                    user &&
                      (hasFullCatalogPass ||
                        hasActiveTimedPass ||
                        unlockedMovies.includes(relItem.id))
                  );
                return (
                  <button
                    key={relItem.id}
                    type="button"
                    onClick={() => onSelectItem?.(relItem)}
                    className="group text-left flex flex-col gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077c1] rounded-lg"
                  >
                    <div className="relative w-full aspect-[2/3] rounded-md overflow-hidden bg-[#171f2e] shadow-[0_8px_18px_-8px_rgba(45,71,114,0.35)] ring-1 ring-white/80">
                      <ResilientPosterImage
                        src={relItem.poster}
                        alt={relItem.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                        fallback={
                          <div className="w-full h-full flex items-center justify-center bg-[#171f2e]">
                            <Film className="w-6 h-6 text-slate-400" />
                          </div>
                        }
                      />
                      {!isRelUnlocked && (
                        <span
                          aria-label="Locked"
                          className="absolute top-1.5 left-1.5 w-5 h-5 rounded-full bg-[#171f2e]/80 text-[#42c2e6] flex items-center justify-center backdrop-blur-sm"
                        >
                          <Lock className="w-2.5 h-2.5" />
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 px-0.5">
                      <p className="text-xs font-semibold text-[#171f2e] line-clamp-2 group-hover:text-[#0077c1] transition-colors leading-snug">
                        {relItem.title}
                      </p>
                      <p className="text-[11px] text-[#596475] truncate tabular-nums mt-0.5">
                        {relItem.year}
                        {relItem.genre ? ` · ${relItem.genre}` : ''}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
