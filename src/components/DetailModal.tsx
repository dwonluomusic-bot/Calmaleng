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
import {
  extractGoogleDriveFileId,
  isGoogleDriveFolderUrl,
  PricingPlan,
  sanitizeMediaUrl,
  UgandaPlanId,
} from '../services/firestoreService';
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
import { GoogleDriveMoviePlayer } from './GoogleDriveMoviePlayer';
import { parseGoogleDriveUrl } from '../utils/googleDriveUrl';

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
  if (url.startsWith('/uploads/') || url.startsWith('/api/media/drive-mp4/')) return true;
  if (url.startsWith('/api/media/r2/')) {
    return /\.(mp4|webm|mov|m4v|ogg)(\?.*)?$/i.test(url);
  }
  try {
    const parsed = new URL(url);
    const decodedPath = decodeURIComponent(parsed.pathname);
    return /\.(mp4|webm|m4v|ogg|ogv)$/i.test(decodedPath);
  } catch {
    return /\.(mp4|webm|m4v|ogg|ogv)(\?.*)?$/i.test(url);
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

function isVimeoVideoUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return host === 'vimeo.com' || host.endsWith('.vimeo.com');
  } catch {
    return false;
  }
}

function getGoogleDriveFileId(url: string): string | null {
  return extractGoogleDriveFileId(url);
}

interface PreparedDownloadTarget {
  prepKey: string;
  sourceUrl: string;
  href: string;
  filename: string;
  sameOriginAttachment: boolean;
  expiresAtMs: number;
}

function isNonDownloadableSource(url: string): boolean {
  return (
    !url ||
    isYouTubeVideoUrl(url) ||
    isYouTubeChannelLiveUrl(url) ||
    isGoogleDriveFolderUrl(url) ||
    isHlsStream(url)
  );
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
  const isMovieUnlocked = item ? unlockedMovies.includes(item.id) : false;
  const canWatch = Boolean(
    isLiveTv || isMusic || (user && (hasFullCatalogPass || hasActiveTimedPass || isMovieUnlocked))
  );
  const canDownload = Boolean(
    isMusic || (user && (hasFullCatalogPass || hasActiveTimedPass || isMovieUnlocked))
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
  const [isPreparingDownload, setIsPreparingDownload] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [preparedDownload, setPreparedDownload] = useState<PreparedDownloadTarget | null>(null);
  const [pendingSaveDownload, setPendingSaveDownload] = useState<
    (PreparedDownloadTarget & { needsManualTap: boolean }) | null
  >(null);
  const [gateNotice, setGateNotice] = useState<'watch' | null>(null);
  const [resolvedLiveEmbedUrl, setResolvedLiveEmbedUrl] = useState<string | null>(null);
  const [isResolvingLive, setIsResolvingLive] = useState(false);
  const [resolvedProxyStream, setResolvedProxyStream] = useState<{
    sourceKey: string;
    url: string;
  } | null>(null);
  const [isResolvingProxyStream, setIsResolvingProxyStream] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [streamRetryNonce, setStreamRetryNonce] = useState(0);
  const [forceProxySourceKey, setForceProxySourceKey] = useState<string | null>(null);
  const [embedFallbackSourceKey, setEmbedFallbackSourceKey] = useState<string | null>(null);
  const [driveDirectStreamKey, setDriveDirectStreamKey] = useState<string | null>(null);
  const [useDriveAudioFallback, setUseDriveAudioFallback] = useState(false);
  const [confirmDeleteMusic, setConfirmDeleteMusic] = useState(false);
  const [isDeletingMusic, setIsDeletingMusic] = useState(false);
  const [liveMediaDurationSec, setLiveMediaDurationSec] = useState<number | null>(null);
  const [liveEpisodeDurations, setLiveEpisodeDurations] = useState<Record<number, string>>({});
  const [isSynopsisExpanded, setIsSynopsisExpanded] = useState(false);
  const [miniProgress, setMiniProgress] = useState({ currentTime: 0, duration: 0 });

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const watchScrollRef = useRef<HTMLDivElement | null>(null);
  const handledAutoPlayNonceRef = useRef(0);
  const prevCanWatchRef = useRef<{ itemId: string | null; canWatch: boolean }>({
    itemId: null,
    canWatch: false,
  });
  const prepInFlightRef = useRef<{
    prepKey: string;
    promise: Promise<PreparedDownloadTarget>;
  } | null>(null);
  const currentPrepKeyRef = useRef('');

  useEffect(() => {
    setIsPlaying(Boolean(item && (item.type === 'live-tv' || canWatch)));
    setActiveEpisode(1);
    setIsPreparingDownload(false);
    setDownloadError(null);
    setGateNotice(null);
    setResolvedLiveEmbedUrl(null);
    setIsResolvingLive(false);
    setResolvedProxyStream(null);
    setIsResolvingProxyStream(false);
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
    prevCanWatchRef.current = { itemId: item?.id ?? null, canWatch };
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

  // Enforce: stop playback immediately if watch access expires or becomes inactive,
  // and auto-start playback when access unlocks while the player modal is open.
  useEffect(() => {
    const currentItemId = item?.id ?? null;
    const prev = prevCanWatchRef.current;
    const justUnlockedSameItem =
      Boolean(item) &&
      item?.type !== 'live-tv' &&
      prev.itemId === currentItemId &&
      !prev.canWatch &&
      canWatch;
    prevCanWatchRef.current = { itemId: currentItemId, canWatch };

    if (!canWatch) {
      setIsPlaying(false);
    } else if (justUnlockedSameItem) {
      setGateNotice(null);
      setWatchMode('full');
      setIsPlaying(true);
      setPlayTrigger((n) => n + 1);
      if (audioRef.current && item?.type === 'music') {
        void audioRef.current.play().catch(() => undefined);
      }
    } else if (gateNotice === 'watch') {
      setGateNotice(null);
    }
  }, [canWatch, gateNotice, item, setWatchMode]);

  useEffect(() => {
    setDownloadError(null);
  }, [activeEpisode]);

  useEffect(() => {
    if (!canDownload) {
      setIsPreparingDownload(false);
      setDownloadError(null);
    }
  }, [canDownload]);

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
  const epStreamCandidate = sanitizeMediaUrl(currentEpForStream?.streamUrl);
  const itemStreamCandidate = sanitizeMediaUrl(item?.streamUrl);
  const epDownloadCandidate = sanitizeMediaUrl(currentEpForStream?.downloadUrl);
  const itemDownloadCandidate = sanitizeMediaUrl(item?.downloadUrl);
  const canUseDownloadAsStream = (candidate: string) =>
    Boolean(
      candidate &&
        isVideoTitle &&
        !isGoogleDriveFolderUrl(candidate) &&
        /^https?:\/\//i.test(candidate)
    );

  const resolvedStreamUrl = isAudioOnlyMusic
    ? ''
    : epStreamCandidate ||
      itemStreamCandidate ||
      (canUseDownloadAsStream(epDownloadCandidate) ? epDownloadCandidate : '') ||
      (canUseDownloadAsStream(itemDownloadCandidate) ? itemDownloadCandidate : '');

  const driveSource = useMemo(
    () => (isAudioOnlyMusic ? null : parseGoogleDriveUrl(resolvedStreamUrl)),
    [isAudioOnlyMusic, resolvedStreamUrl]
  );
  const isGoogleDriveMovieLink = Boolean(
    isVideoTitle &&
      !isAudioOnlyMusic &&
      resolvedStreamUrl &&
      (Boolean(driveSource) ||
        Boolean(extractGoogleDriveFileId(resolvedStreamUrl)) ||
        isGoogleDriveFileUrl(resolvedStreamUrl) ||
        isGoogleDriveFolderUrl(resolvedStreamUrl))
  );
  const directFallbackSourceKey = `${item?.id ?? ''}|${activeEpisode}|${user?.uid ?? 'anon'}|${resolvedStreamUrl}`;
  const isDriveDirectModeActive = Boolean(
    driveSource &&
      driveSource.kind === 'file' &&
      user &&
      driveDirectStreamKey === directFallbackSourceKey
  );
  const isDriveEmbedMode = Boolean(driveSource && !isDriveDirectModeActive);
  const isEmbedFallbackActive = Boolean(
    isVideoTitle &&
      !isAudioOnlyMusic &&
      resolvedStreamUrl &&
      !isDriveEmbedMode &&
      (embedFallbackSourceKey === directFallbackSourceKey ||
        (!user &&
          canWatch &&
          !isDirectVideoFile(resolvedStreamUrl) &&
          !isHlsStream(resolvedStreamUrl)))
  );
  const isForcedProxyForDirect = Boolean(
    user &&
      resolvedStreamUrl &&
      !driveSource &&
      isDirectVideoFile(resolvedStreamUrl) &&
      forceProxySourceKey === directFallbackSourceKey
  );
  const needsProxyStreamResolution = Boolean(
    isVideoTitle &&
      !isAudioOnlyMusic &&
      !isEmbedFallbackActive &&
      Boolean(user) &&
      resolvedStreamUrl &&
      !isHlsStream(resolvedStreamUrl) &&
      (isDriveDirectModeActive ||
        isForcedProxyForDirect ||
        (!driveSource &&
          !isDirectVideoFile(resolvedStreamUrl) &&
          !isYouTubeVideoUrl(resolvedStreamUrl) &&
          !isYouTubeChannelLiveUrl(resolvedStreamUrl) &&
          !isVimeoVideoUrl(resolvedStreamUrl)))
  );
  const proxyStreamSourceKey = `${item?.id ?? ''}|${activeEpisode}|${user?.uid ?? 'anon'}|${resolvedStreamUrl}|${streamRetryNonce}`;
  const effectivePlayerStreamUrl = needsProxyStreamResolution
    ? resolvedProxyStream?.sourceKey === proxyStreamSourceKey
      ? resolvedProxyStream.url
      : ''
    : resolvedStreamUrl;

  const hasHlsStream = Boolean(
    !isAudioOnlyMusic &&
      !isEmbedFallbackActive &&
      !isDriveEmbedMode &&
      !needsProxyStreamResolution &&
      resolvedStreamUrl &&
      isHlsStream(resolvedStreamUrl)
  );
  const hasDirectVideo = Boolean(
    !isAudioOnlyMusic &&
      !isEmbedFallbackActive &&
      !isDriveEmbedMode &&
      (needsProxyStreamResolution ||
        (resolvedStreamUrl && isDirectVideoFile(resolvedStreamUrl)))
  );
  const hasExternalStream = Boolean(
    !isAudioOnlyMusic &&
      resolvedStreamUrl &&
      (isDriveEmbedMode ||
        isEmbedFallbackActive ||
        (!needsProxyStreamResolution &&
          !isGoogleDriveMovieLink &&
          !hasDirectVideo &&
          !hasHlsStream))
  );
  const playerPlaybackMode: 'drive-embed' | 'direct' | 'hls' | 'embed' | 'preview' =
    isDriveEmbedMode
      ? 'drive-embed'
      : hasHlsStream
      ? 'hls'
      : hasDirectVideo
      ? 'direct'
      : hasExternalStream
      ? 'embed'
      : 'preview';
  const needsLiveChannelResolution = Boolean(
    hasExternalStream && isYouTubeChannelLiveUrl(resolvedStreamUrl)
  );
  const musicStreamSanitized = sanitizeMediaUrl(item?.streamUrl);
  const videoDownloadCandidate =
    sanitizeMediaUrl(currentEpForStream?.downloadUrl) ||
    sanitizeMediaUrl(item?.downloadUrl) ||
    resolvedStreamUrl;
  const resolvedDownloadUrl = isMusic
    ? sanitizeMediaUrl(item?.downloadUrl) ||
      (musicStreamSanitized && !isNonDownloadableSource(musicStreamSanitized)
        ? musicStreamSanitized
        : '')
    : videoDownloadCandidate && !isNonDownloadableSource(videoDownloadCandidate)
    ? videoDownloadCandidate
    : '';
  const currentPrepKey =
    item && !isLiveTv && canDownload && resolvedDownloadUrl
      ? `${item.id}|${activeEpisode}|${user?.uid ?? 'anon'}|${resolvedDownloadUrl}`
      : '';
  currentPrepKeyRef.current = currentPrepKey;

  useEffect(() => {
    setPreparedDownload(null);
    setPendingSaveDownload(null);
    prepInFlightRef.current = null;
  }, [currentPrepKey]);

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

  // Resolve Google Drive and direct-host movie/episode links through the app's inline stream proxy (never Drive iframe)
  useEffect(() => {
    if (!needsProxyStreamResolution || !resolvedStreamUrl) {
      setIsResolvingProxyStream(false);
      return;
    }
    if (!canWatch || !user) {
      setIsResolvingProxyStream(false);
      return;
    }

    let active = true;
    setIsResolvingProxyStream(true);
    setStreamError(null);
    setResolvedProxyStream((prev) =>
      prev?.sourceKey === proxyStreamSourceKey ? prev : null
    );

    const streamFilenameHint = item
      ? `${item.title}${currentEpForStream ? `-P${currentEpForStream.number}` : ''}`
      : 'wanluomovies-stream';

    user
      .getIdToken()
      .then((idToken) =>
        fetch('/api/media/stream-ticket', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            url: resolvedStreamUrl,
            filename: streamFilenameHint,
          }),
        })
      )
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          streamUrl?: string;
          error?: string;
        };
        if (!res.ok || !data.streamUrl) {
          throw new Error(data.error || 'Unable to load this video stream.');
        }
        if (active) {
          setResolvedProxyStream({
            sourceKey: proxyStreamSourceKey,
            url: data.streamUrl,
          });
        }
      })
      .catch((err) => {
        if (!active) return;
        const message =
          err instanceof Error ? err.message : 'Unable to stream this video right now.';
        setResolvedProxyStream(null);
        // Automatically fall back to Google Drive / embedded player for any valid http(s) link
        if (resolvedStreamUrl && /^https?:\/\//i.test(resolvedStreamUrl)) {
          setStreamError(null);
          if (driveSource) {
            setDriveDirectStreamKey(null);
          } else {
            setEmbedFallbackSourceKey(directFallbackSourceKey);
          }
          return;
        }
        setStreamError(message);
      })
      .finally(() => {
        if (active) {
          setIsResolvingProxyStream(false);
        }
      });

    return () => {
      active = false;
    };
  }, [
    canWatch,
    user,
    needsProxyStreamResolution,
    resolvedStreamUrl,
    proxyStreamSourceKey,
    item?.title,
    currentEpForStream?.number,
  ]);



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

  // Populate the player's "More videos" sheet: movie parts first, supplemented by related catalog videos
  const moreVideosItems = useMemo(() => {
    if (!item || catalogItems.length === 0) return [];
    const seen = new Set<string>();
    const results: CatalogItem[] = [];
    const pushUnique = (candidate: CatalogItem) => {
      if (seen.has(candidate.id)) return;
      seen.add(candidate.id);
      results.push(candidate);
    };
    if (isVideoTitle && sameMovieParts.length > 1) {
      sameMovieParts.forEach(pushUnique);
    }
    const related = catalogItems
      .filter((candidate) => {
        if (candidate.id === item.id || seen.has(candidate.id)) return false;
        if (isLiveTv) return candidate.type === 'live-tv';
        if (isMusic) return candidate.type === 'music';
        return isVideoCatalogType(candidate.type);
      })
      .sort((a, b) => {
        const aScore = a.genre.toLowerCase() === item.genre.toLowerCase() ? 2 : 1;
        const bScore = b.genre.toLowerCase() === item.genre.toLowerCase() ? 2 : 1;
        return bScore - aScore;
      });
    for (const candidate of related) {
      if (results.length >= 12) break;
      pushUnique(candidate);
    }
    return results;
  }, [catalogItems, item, isVideoTitle, sameMovieParts, isLiveTv, isMusic]);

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
    setStreamError(null);
    setForceProxySourceKey(null);
    setEmbedFallbackSourceKey(null);
    setStreamRetryNonce((n) => n + 1);
  }, []);

  const triggerSameOriginAttachmentDownload = useCallback(
    (href: string, downloadFilename: string) => {
      const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
      const isSafariLike =
        /safari/i.test(ua) && !/chrome|crios|crmo|android|fxios|edgios/i.test(ua);

      if (isSafariLike) {
        const iframe = document.createElement('iframe');
        iframe.style.display = 'none';
        iframe.setAttribute('aria-hidden', 'true');
        iframe.src = href;
        document.body.appendChild(iframe);
        window.setTimeout(() => {
          iframe.remove();
        }, 60_000);
        return;
      }

      const link = document.createElement('a');
      link.href = href;
      link.download = downloadFilename;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      window.setTimeout(() => {
        link.remove();
      }, 1000);
    },
    []
  );

  const triggerExternalFallbackDownload = useCallback(
    (href: string, downloadFilename: string) => {
      const link = document.createElement('a');
      link.href = href;
      link.download = downloadFilename;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      window.setTimeout(() => {
        link.remove();
      }, 1000);
    },
    []
  );

  const triggerPreparedDownload = useCallback(
    (target: PreparedDownloadTarget) => {
      if (target.sameOriginAttachment) {
        triggerSameOriginAttachmentDownload(target.href, target.filename);
      } else {
        triggerExternalFallbackDownload(target.href, target.filename);
      }
    },
    [triggerExternalFallbackDownload, triggerSameOriginAttachmentDownload]
  );

  const prepareDownloadTarget = useCallback(
    (rawUrl: string, prepKey: string): Promise<PreparedDownloadTarget> => {
      if (prepInFlightRef.current?.prepKey === prepKey) {
        return prepInFlightRef.current.promise;
      }

      const task = (async (): Promise<PreparedDownloadTarget> => {
        if (!item) {
          throw new Error('No media item selected for download.');
        }

        const exactSongName = item.title
          .replace(/[/\\:*?"<>|\r\n\x00-\x1f]+/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 120);
        const safeTitle = isMusic
          ? exactSongName || 'song'
          : `${item.title}${currentEpForStream ? `-P${currentEpForStream.number}` : ''}`
              .replace(/[^a-zA-Z0-9_-]+/g, '-')
              .replace(/^-+|-+$/g, '') || 'wanluomovies-video';

        const defaultExt = isAudioOnlyMusic ? '.mp3' : '.mp4';
        const extractKnownExt = (inputUrl: string): string => {
          try {
            const parsed = new URL(inputUrl, window.location.origin);
            const match =
              /\.(mp3|wav|aac|m4a|flac|mp4|webm|mov|m4v|mkv|ogg|jpg|jpeg|png|webp)$/i.exec(
                decodeURIComponent(parsed.pathname)
              );
            return match ? match[0].toLowerCase() : '';
          } catch {
            return '';
          }
        };

        let parsedInput: URL | null = null;
        try {
          parsedInput = new URL(rawUrl, window.location.origin);
        } catch {
          parsedInput = null;
        }

        const isSameOriginLocalPath =
          parsedInput &&
          parsedInput.origin === window.location.origin &&
          (parsedInput.pathname.startsWith('/uploads/') ||
            parsedInput.pathname.startsWith('/audio/') ||
            parsedInput.pathname.startsWith('/api/media/r2/') ||
            parsedInput.pathname.startsWith('/api/media/drive-mp4/'));

        if (isSameOriginLocalPath && parsedInput) {
          let href = rawUrl;
          if (parsedInput.pathname.startsWith('/uploads/')) {
            const filename = decodeURIComponent(parsedInput.pathname.slice('/uploads/'.length));
            href = `/api/media/download/${encodeURIComponent(filename)}?name=${encodeURIComponent(
              safeTitle
            )}`;
          } else if (parsedInput.pathname.startsWith('/audio/')) {
            const filename = decodeURIComponent(parsedInput.pathname.slice('/audio/'.length));
            href = `/api/audio/download/${encodeURIComponent(filename)}?name=${encodeURIComponent(
              safeTitle
            )}`;
          } else {
            const r2Url = new URL(
              parsedInput.pathname + parsedInput.search,
              window.location.origin
            );
            r2Url.searchParams.set('download', '1');
            r2Url.searchParams.set('name', safeTitle);
            href = r2Url.pathname + r2Url.search;
          }

          const probeRes = await fetch(href, {
            headers: { Range: 'bytes=0-0' },
          });
          void probeRes.body?.cancel().catch(() => undefined);
          if (!probeRes.ok && probeRes.status !== 206) {
            throw new Error(
              'Video file could not be reached on storage. Please try again shortly.'
            );
          }

          const ext = extractKnownExt(rawUrl) || defaultExt;
          const downloadFilename = safeTitle.toLowerCase().endsWith(ext)
            ? safeTitle
            : `${safeTitle}${ext}`;

          return {
            prepKey,
            sourceUrl: rawUrl,
            href,
            filename: downloadFilename,
            sameOriginAttachment: true,
            expiresAtMs: Date.now() + 10 * 60 * 1000,
          };
        }

        if (user) {
          const idToken = await user.getIdToken();
          const ticketRes = await fetch('/api/media/download-ticket', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              url: rawUrl,
              filename: safeTitle,
              mediaKind: isAudioOnlyMusic ? 'audio' : 'video',
            }),
          });

          const ticketPayload = (await ticketRes.json().catch(() => null)) as {
            downloadUrl?: string;
            filename?: string;
            error?: string;
          } | null;

          if (!ticketRes.ok || !ticketPayload?.downloadUrl) {
            throw new Error(
              ticketPayload?.error || 'Unable to prepare direct download for this video link.'
            );
          }

          const fallbackFilename = `${safeTitle}${extractKnownExt(rawUrl) || defaultExt}`;
          return {
            prepKey,
            sourceUrl: rawUrl,
            href: ticketPayload.downloadUrl,
            filename: ticketPayload.filename || fallbackFilename,
            sameOriginAttachment: true,
            expiresAtMs: Date.now() + 10 * 60 * 1000,
          };
        }

        const fallbackExt = extractKnownExt(rawUrl) || defaultExt;
        const fallbackFilename = safeTitle.toLowerCase().endsWith(fallbackExt)
          ? safeTitle
          : `${safeTitle}${fallbackExt}`;
        let fallbackHref = rawUrl;
        if (parsedInput && parsedInput.hostname.includes('firebasestorage.googleapis.com')) {
          parsedInput.searchParams.set(
            'response-content-disposition',
            `attachment; filename="${fallbackFilename}"`
          );
          fallbackHref = parsedInput.toString();
        }
        return {
          prepKey,
          sourceUrl: rawUrl,
          href: fallbackHref,
          filename: fallbackFilename,
          sameOriginAttachment: false,
          expiresAtMs: Date.now() + 10 * 60 * 1000,
        };
      })();

      const trackedPromise = task
        .then((target) => {
          if (currentPrepKeyRef.current === prepKey) {
            setPreparedDownload(target);
          }
          return target;
        })
        .finally(() => {
          if (prepInFlightRef.current?.prepKey === prepKey) {
            prepInFlightRef.current = null;
          }
        });

      prepInFlightRef.current = { prepKey, promise: trackedPromise };
      return trackedPromise;
    },
    [item, currentEpForStream, isMusic, isAudioOnlyMusic, user]
  );

  // Pre-prepare direct download target so clicking Download triggers synchronously within the user gesture
  useEffect(() => {
    if (!item || isLiveTv || !canDownload || !resolvedDownloadUrl || !currentPrepKey) {
      return;
    }
    if (
      preparedDownload &&
      preparedDownload.prepKey === currentPrepKey &&
      preparedDownload.expiresAtMs > Date.now()
    ) {
      return;
    }
    void prepareDownloadTarget(resolvedDownloadUrl, currentPrepKey).catch(() => undefined);
  }, [
    item,
    isLiveTv,
    canDownload,
    resolvedDownloadUrl,
    currentPrepKey,
    preparedDownload,
    prepareDownloadTarget,
  ]);

  if (!item) return null;

  const currentEp = item.episodes?.find((ep) => ep.number === activeEpisode);
  const safeSynopsis = getSafeVideoSynopsis(item);
  const displayDuration =
    (liveMediaDurationSec ? formatMediaDuration(liveMediaDurationSec) : '') ||
    getDisplayDuration(item, resolvedDurations);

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

  const handleDownloadAttempt = () => {
    if (isPreparingDownload) return;
    setDownloadError(null);

    if (!canDownload) {
      setGateNotice('watch');
      onRequireSubscribe(item);
      return;
    }

    if (!resolvedDownloadUrl || !currentPrepKey) {
      setDownloadError(
        'This title streams via an external embed or live playlist and does not have a downloadable video file.'
      );
      return;
    }

    const activeTarget =
      preparedDownload &&
      preparedDownload.prepKey === currentPrepKey &&
      preparedDownload.expiresAtMs > Date.now()
        ? preparedDownload
        : null;

    if (activeTarget) {
      triggerPreparedDownload(activeTarget);
      setPendingSaveDownload({ ...activeTarget, needsManualTap: false });
      if (!isMusic) {
        onDownloadComplete(item.id);
      }
      return;
    }

    const prepKeyAtStart = currentPrepKey;
    const rawUrlAtStart = resolvedDownloadUrl;
    setIsPreparingDownload(true);
    setPendingSaveDownload(null);

    void prepareDownloadTarget(rawUrlAtStart, prepKeyAtStart)
      .then((target) => {
        if (currentPrepKeyRef.current !== prepKeyAtStart) return;
        const userActivation = (
          navigator as Navigator & { userActivation?: { isActive?: boolean } }
        ).userActivation;
        const hasUserActivation = userActivation ? Boolean(userActivation.isActive) : true;

        if (hasUserActivation) {
          triggerPreparedDownload(target);
          setPendingSaveDownload({ ...target, needsManualTap: false });
          if (!isMusic) {
            onDownloadComplete(item.id);
          }
        } else {
          setPendingSaveDownload({ ...target, needsManualTap: true });
        }
      })
      .catch((err) => {
        if (currentPrepKeyRef.current !== prepKeyAtStart) return;
        setDownloadError(
          err instanceof Error && err.message.trim()
            ? err.message
            : 'Unable to download this file to your device.'
        );
      })
      .finally(() => {
        setIsPreparingDownload(false);
      });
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
          ? 'fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] sm:bottom-5 left-3 right-3 sm:left-auto sm:right-5 sm:w-[390px] z-40 rounded-2xl glass-panel-strong text-foreground shadow-2xl overflow-hidden'
          : 'fixed inset-0 z-50 bg-background text-foreground overflow-y-auto'
      }
    >
      {/* Watch Page Top Bar (Full Mode Only) */}
      {!isMini && (
        <header className="sticky top-0 z-40 h-12 sm:h-14 bg-[var(--header-bg)] text-[var(--header-fg)] border-b border-[var(--header-border)] px-2 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-1 sm:gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setWatchMode('mini')}
              aria-label="Minimize to mini-player"
              title="Minimize to mini-player"
              className="min-w-[44px] min-h-[44px] rounded-full hover:bg-surface-hover text-muted hover:text-foreground flex items-center justify-center transition-colors shrink-0"
            >
              <ChevronDown className="w-5 h-5" />
            </button>
            <div className="min-w-0 flex items-center gap-2">
              <span className="font-display text-sm sm:text-base font-bold tracking-tight text-foreground whitespace-nowrap shrink-0">
                Wanluomovies
              </span>
              <span className="text-muted hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="text-xs text-muted truncate hidden sm:inline tabular-nums">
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
            className="min-w-[44px] min-h-[44px] rounded-full hover:bg-surface-hover text-muted hover:text-foreground flex items-center justify-center transition-colors shrink-0"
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
                  ? 'w-16 h-14 shrink-0 bg-[#121216] relative overflow-hidden cursor-pointer'
                  : 'w-28 aspect-video shrink-0 bg-black relative overflow-hidden'
                : isAudioOnlyMusic
                ? 'lg:col-start-1 lg:row-start-1 relative w-full rounded-xl bg-[#121216] overflow-hidden border border-subtle shadow-sm'
                : isTheater
                ? 'lg:col-span-2 w-full bg-black border-b border-subtle'
                : 'lg:col-start-1 lg:row-start-1 w-full aspect-video bg-black rounded-2xl sm:rounded-[24px] overflow-hidden border border-subtle shadow-md'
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
                      <div className="w-full h-full flex items-center justify-center bg-[#121216]">
                        <Music className="w-6 h-6 text-brand-bright" />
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
                  <div className="relative z-10 p-5 sm:p-6 flex flex-col gap-5 bg-gradient-to-b from-black/40 to-[#121216]/95">
                    <div className="flex flex-col sm:flex-row items-center sm:items-end gap-4 sm:gap-5">
                      <div className="w-40 h-40 sm:w-44 sm:h-44 rounded-xl overflow-hidden bg-[#1f140c] border border-white/10 shadow-2xl shrink-0">
                        <ResilientPosterImage
                          src={item.poster}
                          alt={item.title}
                          className="w-full h-full object-contain"
                          fallback={
                            <div className="w-full h-full flex items-center justify-center bg-gradient-to-b from-[#332114] to-[#1f140c]">
                              <Music className="w-10 h-10 text-brand-bright" />
                            </div>
                          }
                        />
                      </div>
                      <div className="min-w-0 flex-1 text-center sm:text-left space-y-1.5">
                        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-bright">
                          <Music className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{item.artist || item.cast[0] || 'Artist'} · Audio Only</span>
                        </div>
                        <h1
                          id="detail-modal-title"
                          className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight break-words"
                        >
                          {item.title}
                        </h1>
                        <p className="text-xs text-zinc-400 tabular-nums">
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
                <GoogleDriveMoviePlayer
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
                  sourceUrl={resolvedStreamUrl}
                  resolvedStreamUrl={effectivePlayerStreamUrl}
                  driveSource={driveSource}
                  playbackMode={playerPlaybackMode}
                  canSwitchDriveMode={Boolean(driveSource && driveSource.kind === 'file' && user)}
                  onSwitchDriveMode={(mode) => {
                    setStreamError(null);
                    setEmbedFallbackSourceKey(null);
                    if (mode === 'direct') {
                      setDriveDirectStreamKey(directFallbackSourceKey);
                    } else {
                      setDriveDirectStreamKey(null);
                    }
                  }}
                  isResolvingStream={isResolvingProxyStream}
                  needsLiveChannelResolution={needsLiveChannelResolution}
                  resolvedLiveEmbedUrl={resolvedLiveEmbedUrl}
                  isResolvingLive={isResolvingLive}
                  streamError={streamError}
                  onStreamError={(msg) => {
                    if (
                      msg &&
                      isVideoTitle &&
                      !isAudioOnlyMusic &&
                      needsProxyStreamResolution &&
                      resolvedStreamUrl &&
                      /^https?:\/\//i.test(resolvedStreamUrl)
                    ) {
                      setStreamError(null);
                      if (driveSource) {
                        setDriveDirectStreamKey(null);
                      } else if (embedFallbackSourceKey !== directFallbackSourceKey) {
                        setEmbedFallbackSourceKey(directFallbackSourceKey);
                      }
                      return;
                    }
                    setStreamError(msg);
                  }}
                  streamRetryNonce={streamRetryNonce}
                  onRetryStream={handleRetryStream}
                  onDirectVideoErrorFallback={() => {
                    if (
                      !user ||
                      !resolvedStreamUrl ||
                      driveSource ||
                      !isDirectVideoFile(resolvedStreamUrl) ||
                      forceProxySourceKey === directFallbackSourceKey
                    ) {
                      return false;
                    }
                    setStreamError(null);
                    setForceProxySourceKey(directFallbackSourceKey);
                    return true;
                  }}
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
                  isPreparingDownload={isPreparingDownload}
                  downloadError={downloadError}
                  onDownload={handleDownloadAttempt}
                  onRequireSubscribe={() => onRequireSubscribe(item)}
                  pricingPlans={pricingPlans ?? []}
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
                <div className="rounded-xl bg-[#1f140c]/90 border border-white/10 p-3">
                  {driveAudioId && useDriveAudioFallback ? (
                    <iframe
                      src={`https://drive.google.com/file/d/${encodeURIComponent(driveAudioId)}/preview`}
                      title={item.title}
                      allow="autoplay"
                      className="w-full h-20 border-0 rounded-lg bg-[#1f140c]"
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
                className="flex-1 min-w-0 px-3 py-2 text-left hover:bg-surface-hover transition-colors"
              >
                <p
                  id="detail-modal-title"
                  className="text-xs font-semibold text-foreground truncate tabular-nums"
                >
                  {isVideoTitle && item.type === 'series' && currentEp
                    ? `${item.title} · P${currentEp.number}`
                    : item.title}
                </p>
                <p className="text-[11px] text-muted truncate tabular-nums mt-0.5">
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
                  className="min-w-[44px] min-h-[44px] rounded-full hover:bg-surface-hover text-foreground flex items-center justify-center transition-colors"
                >
                  {!canWatch ? (
                    <Lock className="w-4 h-4 text-brand-ink" />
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
                  className="min-w-[44px] min-h-[44px] rounded-full hover:bg-surface-hover text-muted hover:text-foreground hidden sm:flex items-center justify-center transition-colors"
                >
                  <Maximize2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close mini-player"
                  className="min-w-[44px] min-h-[44px] rounded-full hover:bg-surface-hover text-muted hover:text-foreground flex items-center justify-center transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Gold Mini-Player Progress Line */}
              <div className="absolute inset-x-0 bottom-0 h-0.5 bg-[var(--border-subtle)] pointer-events-none">
                <div
                  className="h-full bg-brand transition-[width] duration-150"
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
                  <h1
                    id="detail-modal-title"
                    className="font-display text-lg sm:text-2xl font-bold text-foreground tracking-tight [text-wrap:balance]"
                  >
                    {isVideoTitle && item.type === 'series' && currentEp
                      ? `${item.title} · P${currentEp.number}`
                      : item.title}
                  </h1>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted tabular-nums">
                    {isMusic && (
                      <>
                        <span className="font-semibold text-foreground">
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
                  <span className="min-h-[44px] px-4 rounded-full glass-panel text-foreground text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
                    <Tv className="w-3.5 h-3.5 text-brand-ink" aria-hidden="true" />
                    <span>DStv Channel Guide</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={handlePlayAttempt}
                    className={`min-h-[44px] px-5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all active:scale-95 ${
                      canWatch
                        ? 'bg-brand hover:brightness-110 text-brand-foreground font-bold shadow-sm'
                        : 'glass-panel hover:bg-surface-hover text-foreground'
                    }`}
                  >
                    {!canWatch ? (
                      <Lock className="w-3.5 h-3.5 text-brand-ink" />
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
                  <div className="inline-flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={handleDownloadAttempt}
                      disabled={isPreparingDownload}
                      title={
                        !canDownload
                          ? 'Unlock a pass to download to your device'
                          : isDownloaded && !isMusic
                          ? 'Download file to device again'
                          : 'Download video file to device'
                      }
                      className={`min-h-[44px] px-4 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-60 ${
                        !canDownload
                          ? 'glass-panel text-foreground hover:border-brand/60'
                          : isMusic
                          ? 'glass-panel border-brand/40 text-foreground hover:bg-surface-hover'
                          : isDownloaded
                          ? 'bg-emerald-500/15 border-emerald-600/40 dark:border-emerald-400/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/25'
                          : 'glass-panel text-foreground hover:bg-surface-hover'
                      }`}
                    >
                      {!canDownload ? (
                        <Lock className="w-3.5 h-3.5 text-brand-ink" />
                      ) : !isMusic && isDownloaded && !isPreparingDownload ? (
                        <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300" />
                      ) : (
                        <Download
                          className={`w-3.5 h-3.5 text-brand-ink ${
                            isPreparingDownload ? 'animate-pulse' : ''
                          }`}
                        />
                      )}
                      <span>
                        {isPreparingDownload
                          ? 'Preparing…'
                          : isMusic
                          ? 'Download Free'
                          : !canDownload
                          ? 'Download'
                          : isDownloaded
                          ? 'Downloaded'
                          : 'Download'}
                      </span>
                    </button>

                    {!isMusic && isDownloaded && canDownload && (
                      <button
                        type="button"
                        onClick={() => {
                          setDownloadError(null);
                          setPendingSaveDownload(null);
                          onRemoveDownload(item.id);
                        }}
                        aria-label="Remove from downloaded list"
                        title="Remove from downloaded list"
                        className="min-w-[44px] min-h-[44px] rounded-full glass-panel hover:bg-rose-500/15 hover:border-rose-500/50 text-muted hover:text-rose-700 dark:hover:text-rose-200 inline-flex items-center justify-center transition-colors shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => onToggleWatchlist(item.id)}
                  className={`min-h-[44px] px-4 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                    isInWatchlist
                      ? 'bg-brand/15 border-brand text-brand-ink'
                      : 'glass-panel text-foreground hover:bg-surface-hover'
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
                        className="min-h-[44px] px-4 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                      >
                        {isDeletingMusic ? 'Deleting…' : 'Confirm Delete'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteMusic(false)}
                        className="min-h-[44px] px-3 rounded-full glass-panel hover:bg-surface-hover text-foreground text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteMusic(true)}
                      className="min-h-[44px] px-4 rounded-full bg-rose-500/12 hover:bg-rose-500/20 border border-rose-500/40 text-rose-700 dark:text-rose-200 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Delete Song</span>
                    </button>
                  ))}
              </div>

              {gateNotice && (
                <p className="text-xs font-medium text-brand-ink">
                  {!user
                    ? 'Select a price first, then log in to watch or download titles.'
                    : 'Choose a streaming pass to unlock.'}
                </p>
              )}

              {pendingSaveDownload && (
                <div className="flex flex-wrap items-center gap-2">
                  {pendingSaveDownload.needsManualTap ? (
                    <a
                      href={pendingSaveDownload.href}
                      download={pendingSaveDownload.filename}
                      target={pendingSaveDownload.sameOriginAttachment ? undefined : '_blank'}
                      rel={pendingSaveDownload.sameOriginAttachment ? undefined : 'noopener noreferrer'}
                      onClick={() => {
                        setPendingSaveDownload((prev) =>
                          prev ? { ...prev, needsManualTap: false } : null
                        );
                        if (!isMusic) {
                          onDownloadComplete(item.id);
                        }
                      }}
                      className="min-h-[40px] px-4 rounded-full bg-brand hover:brightness-110 text-brand-foreground text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>File ready — Tap to Save to Device</span>
                    </a>
                  ) : (
                    <a
                      href={pendingSaveDownload.href}
                      download={pendingSaveDownload.filename}
                      target={pendingSaveDownload.sameOriginAttachment ? undefined : '_blank'}
                      rel={pendingSaveDownload.sameOriginAttachment ? undefined : 'noopener noreferrer'}
                      className="text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:opacity-80 underline underline-offset-2 inline-flex items-center gap-1"
                    >
                      <Download className="w-3 h-3" aria-hidden="true" />
                      <span>Download started · Tap here if your browser didn&apos;t save it</span>
                    </a>
                  )}
                </div>
              )}

              {downloadError && (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400" role="alert">
                  {downloadError}
                </p>
              )}

              {/* YouTube-Style Description Box */}
              {(isMusic || safeSynopsis || item.cast.length > 0) && (
                <div className="rounded-xl glass-panel p-4 space-y-2">
                  {!isMusic && safeSynopsis && (
                    <>
                      <p
                        className={`text-sm leading-relaxed text-foreground ${
                          !isSynopsisExpanded ? 'line-clamp-3' : ''
                        }`}
                      >
                        {safeSynopsis}
                      </p>
                      {safeSynopsis.length > 140 && (
                        <button
                          type="button"
                          onClick={() => setIsSynopsisExpanded((prev) => !prev)}
                          className="text-xs font-semibold text-brand-ink hover:text-foreground inline-flex items-center gap-1 transition-colors"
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

                  <div className="text-xs text-muted pt-1">
                    <span className="text-foreground font-semibold">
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
              {/* Series Episodes / Multi-Part Selector */}
              {item.episodes && item.episodes.length > 0 && (
                <div className="rounded-xl glass-panel p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-foreground">
                      {item.type === 'movie' ? 'All Parts' : 'All Parts & Episodes'}
                    </h2>
                    {currentEp && (
                      <span className="text-xs text-muted tabular-nums">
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
                      const cleanEpTitle = ep.title?.trim();
                      const showEpTitle =
                        cleanEpTitle &&
                        cleanEpTitle.toLowerCase() !== `p${ep.number}` &&
                        cleanEpTitle.toLowerCase() !== `part ${ep.number}` &&
                        cleanEpTitle.toLowerCase() !== `episode ${ep.number}`;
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
                              ? 'bg-brand/15 border-brand'
                              : 'bg-surface border-subtle hover:border-brand/50'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-foreground truncate flex items-center gap-1.5">
                              {!canWatch ? (
                                <Lock className="w-3 h-3 text-brand-ink shrink-0" aria-hidden="true" />
                              ) : selected ? (
                                <Play className="w-3 h-3 text-brand-ink fill-current shrink-0" aria-hidden="true" />
                              ) : null}
                              <span className="truncate tabular-nums">
                                {showEpTitle ? `P${ep.number} · ${cleanEpTitle}` : `Part ${ep.number}`}
                              </span>
                            </p>
                            {ep.synopsis && (
                              <p className="text-[11px] text-muted mt-0.5 line-clamp-1">
                                {ep.synopsis}
                              </p>
                            )}
                          </div>
                          <span className="text-[11px] text-muted tabular-nums shrink-0">
                            {epDisplayDuration}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* All Parts of the Chosen Movie (never shows unrelated movies or Live TV) */}
              {isVideoTitle &&
                sameMovieParts.length > 0 &&
                (!item.episodes || item.episodes.length === 0 || sameMovieParts.length > 1) && (
                  <div className="rounded-xl glass-panel p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <h2 className="text-sm font-semibold text-foreground truncate">
                          All Parts · {movieBaseTitle}
                        </h2>
                      </div>
                      <span className="text-xs text-muted tabular-nums shrink-0">
                        {sameMovieParts.length} {sameMovieParts.length === 1 ? 'part' : 'parts'}
                      </span>
                    </div>

                    <div className="space-y-2">
                      {sameMovieParts.map((partItem, idx) => {
                        const isCurrentPart = partItem.id === item.id;
                        const partDuration = getDisplayDuration(partItem, resolvedDurations);
                        const partCode = getItemPartCode(partItem);
                        const partLabel =
                          partCode || (sameMovieParts.length === 1 ? 'Full Movie' : `Part ${idx + 1}`);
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
                            className={`w-full min-h-[56px] group text-left flex items-start gap-3 p-2 rounded-xl border transition-colors ${
                              isCurrentPart
                                ? 'bg-brand/15 border-brand'
                                : 'bg-surface border-subtle hover:border-brand/50'
                            }`}
                          >
                            <div className="relative w-28 aspect-video rounded-lg overflow-hidden bg-surface-strong border border-subtle shrink-0">
                              <ResilientPosterImage
                                src={partItem.poster}
                                alt={partItem.title}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                                fallback={
                                  <div className="w-full h-full flex items-center justify-center bg-surface-strong">
                                    <Film className="w-5 h-5 text-muted" />
                                  </div>
                                }
                              />
                              {partDuration && (
                                <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/85 text-[10px] font-medium text-white tabular-nums">
                                  {partDuration}
                                </span>
                              )}
                              {!isPartUnlocked && (
                                <span
                                  aria-label="Locked"
                                  className="absolute top-1 left-1 w-5 h-5 rounded-full bg-black/75 text-brand-bright flex items-center justify-center"
                                >
                                  <Lock className="w-2.5 h-2.5" />
                                </span>
                              )}
                            </div>

                            <div className="min-w-0 flex-1 py-0.5 space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`text-[11px] font-bold uppercase tracking-wider tabular-nums ${
                                    isCurrentPart ? 'text-brand-ink' : 'text-muted'
                                  }`}
                                >
                                  {partLabel}
                                </span>
                                {isCurrentPart && (
                                  <span className="text-[10px] font-semibold text-brand-ink">
                                    Watching
                                  </span>
                                )}
                              </div>
                              <p className="text-xs font-semibold text-foreground line-clamp-2 group-hover:text-brand-ink transition-colors">
                                {partItem.title}
                              </p>
                              <p className="text-[11px] text-muted truncate tabular-nums">
                                {partDuration || `${partItem.year} · ${partItem.genre}`}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

              {/* Up Next Recommendations (Live TV / non-video only) */}
              {!isVideoTitle && upNextItems.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-foreground">Up Next</h2>
                    <span className="text-xs text-muted tabular-nums">
                      {upNextItems.length} titles
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {upNextItems.map((nextItem) => {
                      const nextDuration = getDisplayDuration(nextItem, resolvedDurations);
                      const isNextLive = nextItem.type === 'live-tv';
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
                          className="w-full min-h-[48px] group text-left flex items-start gap-3 p-1.5 -mx-1.5 rounded-xl hover:bg-surface-hover transition-colors"
                        >
                          <div className="relative w-36 aspect-video rounded-lg overflow-hidden bg-surface-strong border border-subtle shrink-0">
                            <ResilientPosterImage
                              src={nextItem.poster}
                              alt={nextItem.title}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                              fallback={
                                <div className="w-full h-full flex items-center justify-center bg-surface-strong">
                                  <Film className="w-5 h-5 text-muted" />
                                </div>
                              }
                            />
                            {isNextLive ? (
                              <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-brand text-[10px] font-bold uppercase text-brand-foreground inline-flex items-center gap-1">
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
                                className="absolute top-1 left-1 w-5 h-5 rounded-full bg-black/75 text-brand-bright flex items-center justify-center"
                              >
                                <Lock className="w-2.5 h-2.5" />
                              </span>
                            )}
                          </div>

                          <div className="min-w-0 flex-1 py-0.5 space-y-1">
                            <p className="text-xs font-semibold text-foreground line-clamp-2 group-hover:text-brand-ink transition-colors">
                              {nextItem.title}
                            </p>
                            <p className="text-[11px] text-muted truncate tabular-nums">
                              {`${nextItem.year} · ${nextItem.genre}`}
                            </p>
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
