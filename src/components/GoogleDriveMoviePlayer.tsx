import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  Minimize2,
  RectangleHorizontal,
  PictureInPicture2,
  Lock,
  RotateCcw,
  ExternalLink,
  HardDrive,
  Film,
  Download,
  Bookmark,
  Check,
  Loader2,
  Settings,
  X,
  ChevronRight,
} from 'lucide-react';
import { CatalogItem, Episode } from '../data/catalog';
import { PricingPlan } from '../services/firestoreService';
import { formatPlaybackClock } from '../utils/mediaDuration';
import { getItemPartCode, isVideoCatalogType } from '../utils/mediaPart';
import {
  parseGoogleDriveUrl,
  toVideoEmbedUrl,
  type ParsedGoogleDriveUrl,
} from '../utils/googleDriveUrl';
import { ResilientPosterImage } from './ResilientPosterImage';

interface HlsQualityOption {
  index: number;
  label: string;
}

export interface GoogleDriveMoviePlayerProps {
  item: CatalogItem;
  currentEp?: Episode;
  episodes?: Episode[];
  activeEpisode?: number;
  onSelectEpisode?: (episodeNumber: number) => void;
  movieParts?: CatalogItem[];
  upNextItems?: CatalogItem[];
  onSelectUpNextItem?: (item: CatalogItem) => void;
  /** Raw source URL configured for the movie/episode (e.g. Google Drive link, MP4, YouTube, HLS). */
  sourceUrl: string;
  /** Resolved playback URL (may be a proxied stream URL when Direct Stream mode is active). */
  resolvedStreamUrl: string;
  driveSource?: ParsedGoogleDriveUrl | null;
  playbackMode?: 'drive-embed' | 'direct' | 'hls' | 'embed' | 'preview';
  canSwitchDriveMode?: boolean;
  onSwitchDriveMode?: (mode: 'drive-embed' | 'direct') => void;
  isResolvingStream?: boolean;
  needsLiveChannelResolution: boolean;
  resolvedLiveEmbedUrl: string | null;
  isResolvingLive: boolean;
  streamError: string | null;
  onStreamError: (msg: string | null) => void;
  streamRetryNonce: number;
  onRetryStream: () => void;
  onDirectVideoErrorFallback?: () => boolean;
  canWatch: boolean;
  isLiveTv: boolean;
  isMini: boolean;
  isTheater: boolean;
  isPlaying: boolean;
  onPlayingChange: (playing: boolean) => void;
  onPlaybackTick?: (state: { currentTime: number; duration: number }) => void;
  onToggleTheater: () => void;
  onMinimize?: () => void;
  onExpandFromMini?: () => void;
  onPrevious?: () => void;
  previousTitle?: string;
  onNextUp?: () => void;
  nextUpTitle?: string;
  isInWatchlist?: boolean;
  onToggleWatchlist?: () => void;
  isDownloaded?: boolean;
  canDownload?: boolean;
  isPreparingDownload?: boolean;
  downloadError?: string | null;
  onDownload?: () => void;
  onRequireSubscribe: () => void;
  pricingPlans: PricingPlan[];
  hasActiveTimedPass: boolean;
  hasFullCatalogPass: boolean;
  timedRemainingSeconds: number;
  onResolvedDuration?: (durationSec: number) => void;
  onLiveDurationChange?: (durationSec: number) => void;
  playTrigger: number;
}

const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

function formatPassRemaining(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins.toString().padStart(2, '0')}m`;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function GoogleDriveMoviePlayer({
  item,
  currentEp,
  episodes = [],
  movieParts = [],
  sourceUrl,
  resolvedStreamUrl,
  driveSource: driveSourceProp,
  playbackMode,
  canSwitchDriveMode = false,
  onSwitchDriveMode,
  isResolvingStream = false,
  needsLiveChannelResolution,
  resolvedLiveEmbedUrl,
  isResolvingLive,
  streamError,
  onStreamError,
  streamRetryNonce,
  onRetryStream,
  onDirectVideoErrorFallback,
  canWatch,
  isLiveTv,
  isMini,
  isTheater,
  isPlaying,
  onPlayingChange,
  onPlaybackTick,
  onToggleTheater,
  onMinimize,
  onExpandFromMini,
  onPrevious,
  previousTitle,
  onNextUp,
  nextUpTitle,
  isInWatchlist = false,
  onToggleWatchlist,
  isDownloaded = false,
  canDownload = false,
  isPreparingDownload = false,
  downloadError = null,
  onDownload,
  onRequireSubscribe,
  hasActiveTimedPass,
  hasFullCatalogPass,
  timedRemainingSeconds,
  onResolvedDuration,
  onLiveDurationChange,
  playTrigger,
}: GoogleDriveMoviePlayerProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const seekBarRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const skipTimerRef = useRef<number | null>(null);

  const driveInfo = useMemo(
    () => driveSourceProp ?? parseGoogleDriveUrl(sourceUrl || resolvedStreamUrl),
    [driveSourceProp, sourceUrl, resolvedStreamUrl]
  );

  const effectiveMode = useMemo(() => {
    if (playbackMode) return playbackMode;
    if (driveInfo && !resolvedStreamUrl.startsWith('/api/media/proxy-stream')) {
      return 'drive-embed';
    }
    if (resolvedStreamUrl && /\.m3u8(\?.*)?$/i.test(resolvedStreamUrl)) {
      return 'hls';
    }
    if (
      resolvedStreamUrl &&
      (resolvedStreamUrl.startsWith('/uploads/') ||
        resolvedStreamUrl.startsWith('/api/media/') ||
        /\.(mp4|webm|m4v|ogg|ogv)(\?.*)?$/i.test(resolvedStreamUrl))
    ) {
      return 'direct';
    }
    if (resolvedStreamUrl || sourceUrl) {
      return 'embed';
    }
    return 'preview';
  }, [playbackMode, driveInfo, resolvedStreamUrl, sourceUrl]);

  const isDriveEmbed = effectiveMode === 'drive-embed' && Boolean(driveInfo);
  const isIframeEmbed = isDriveEmbed || effectiveMode === 'embed';
  const isDirectVideo = effectiveMode === 'direct';
  const isHlsStream = effectiveMode === 'hls';
  const isPreviewOnly = effectiveMode === 'preview';
  const isGuideOnlyLiveTv = isLiveTv && isPreviewOnly;

  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverPercent, setHoverPercent] = useState(0);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [iframeNonce, setIframeNonce] = useState(0);
  const [skipFeedback, setSkipFeedback] = useState<{
    dir: 'back' | 'forward';
    amount: number;
    nonce: number;
  } | null>(null);
  const [hlsLevels, setHlsLevels] = useState<HlsQualityOption[]>([]);
  const [selectedHlsLevel, setSelectedHlsLevel] = useState<number>(-1);
  const [detectedVideoHeight, setDetectedVideoHeight] = useState<number | null>(null);
  const [upNextCountdown, setUpNextCountdown] = useState<number | null>(null);
  const [transcodeFallbackSource, setTranscodeFallbackSource] = useState<string | null>(null);

  const isUsingTranscode = Boolean(
    resolvedStreamUrl &&
      (resolvedStreamUrl.startsWith('/api/media/proxy-stream') ||
        resolvedStreamUrl.startsWith('/api/media/drive-mp4/')) &&
      !resolvedStreamUrl.includes('transcode=1') &&
      transcodeFallbackSource === `${resolvedStreamUrl}|${streamRetryNonce}`
  );
  const activeVideoSrc = isUsingTranscode
    ? `${resolvedStreamUrl}${resolvedStreamUrl.includes('?') ? '&' : '?'}transcode=1`
    : resolvedStreamUrl;

  const embedUrl = useMemo(() => {
    if (isDriveEmbed && driveInfo) return driveInfo.previewUrl;
    if (needsLiveChannelResolution && resolvedLiveEmbedUrl) return resolvedLiveEmbedUrl;
    return toVideoEmbedUrl(resolvedStreamUrl || sourceUrl);
  }, [isDriveEmbed, driveInfo, needsLiveChannelResolution, resolvedLiveEmbedUrl, resolvedStreamUrl, sourceUrl]);

  const playerTitle =
    isVideoCatalogType(item.type) && currentEp
      ? `${item.title} · P${currentEp.number}`
      : isVideoCatalogType(item.type)
      ? getItemPartCode(item) || item.title
      : item.title;

  const scheduleControlsHide = useCallback(() => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    if (!isPlaying || isSettingsOpen || isScrubbing || !canWatch || isMini || isIframeEmbed) {
      return;
    }
    hideTimerRef.current = window.setTimeout(() => {
      setShowControls(false);
    }, 2800);
  }, [isPlaying, isSettingsOpen, isScrubbing, canWatch, isMini, isIframeEmbed]);

  const wakeControls = useCallback(() => {
    setShowControls(true);
    scheduleControlsHide();
  }, [scheduleControlsHide]);

  useEffect(() => {
    scheduleControlsHide();
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [scheduleControlsHide]);

  useEffect(() => {
    return () => {
      if (skipTimerRef.current) window.clearTimeout(skipTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setCurrentTime(0);
    setDuration(0);
    setBufferedEnd(0);
    setIsBuffering(false);
    setIsSettingsOpen(false);
    setHlsLevels([]);
    setSelectedHlsLevel(-1);
    setDetectedVideoHeight(null);
    setUpNextCountdown(null);
    setIframeLoaded(false);
    setShowControls(true);
  }, [item.id, currentEp?.number, resolvedStreamUrl, sourceUrl, effectiveMode, streamRetryNonce, iframeNonce]);

  useEffect(() => {
    onPlaybackTick?.({ currentTime, duration });
  }, [currentTime, duration, onPlaybackTick]);

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = isMuted;
    video.volume = isMuted ? 0 : volume;
    video.playbackRate = playbackRate;
  }, [isMuted, volume, playbackRate]);

  useEffect(() => {
    if (playTrigger === 0 || !canWatch) return;
    const video = videoRef.current;
    if ((isDirectVideo || isHlsStream) && video && resolvedStreamUrl) {
      if (isPlaying) {
        void video.play().catch(() => undefined);
      } else {
        video.pause();
      }
    }
  }, [playTrigger, isPlaying, canWatch, isDirectVideo, isHlsStream, resolvedStreamUrl]);

  useEffect(() => {
    if (!canWatch || !isDirectVideo || !resolvedStreamUrl) return;
    const video = videoRef.current;
    if (!video) return;
    video.muted = isMuted;
    video.volume = isMuted ? 0 : volume;
    video.playbackRate = playbackRate;
    if (isPlaying && video.paused) {
      void video.play().catch(() => undefined);
    }
  }, [canWatch, isDirectVideo, resolvedStreamUrl, isMuted, volume, playbackRate, isPlaying]);

  useEffect(() => {
    if (!canWatch) {
      videoRef.current?.pause();
      onPlayingChange(false);
    }
  }, [canWatch, onPlayingChange]);

  const onStreamErrorRef = useRef(onStreamError);
  useEffect(() => {
    onStreamErrorRef.current = onStreamError;
  }, [onStreamError]);

  useEffect(() => {
    if (!canWatch || !isHlsStream) return;
    const video = videoRef.current;
    if (!video) return;

    onStreamErrorRef.current(null);
    let hls: Hls | null = null;
    let networkRetries = 0;
    let mediaRetries = 0;
    let cancelled = false;
    hlsRef.current = null;

    const tryPlay = () => {
      if (cancelled) return;
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        void playPromise.catch((err: unknown) => {
          if (cancelled) return;
          const name = err instanceof Error ? err.name : '';
          if (name === 'NotAllowedError' && !video.muted) {
            video.muted = true;
            setIsMuted(true);
            void video.play().catch(() => undefined);
          }
        });
      }
    };

    const handleNativeError = () => {
      if (cancelled) return;
      setIsBuffering(false);
      onStreamErrorRef.current('Live stream signal is currently unavailable.');
    };

    if (Hls.isSupported()) {
      hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        liveSyncDurationCount: 3,
        liveMaxLatencyDurationCount: 10,
        maxBufferLength: 30,
        backBufferLength: 30,
        manifestLoadingTimeOut: 15000,
        manifestLoadingMaxRetry: 4,
        levelLoadingTimeOut: 15000,
        fragLoadingTimeOut: 15000,
        fragLoadingMaxRetry: 4,
      });
      hlsRef.current = hls;
      hls.loadSource(resolvedStreamUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
        networkRetries = 0;
        mediaRetries = 0;
        const mapped = data.levels
          .map((lvl, idx) => ({
            index: idx,
            label: lvl.height ? `${lvl.height}p` : `Stream ${idx + 1}`,
          }))
          .sort((a, b) => parseInt(b.label, 10) - parseInt(a.label, 10));
        setHlsLevels(mapped);
        setSelectedHlsLevel(-1);
        tryPlay();
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal || cancelled) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRetries < 4) {
          networkRetries += 1;
          hls?.startLoad();
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetries < 4) {
          mediaRetries += 1;
          hls?.recoverMediaError();
        } else {
          hls?.destroy();
          hlsRef.current = null;
          setIsBuffering(false);
          onStreamErrorRef.current('Live stream signal is currently unavailable.');
        }
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.addEventListener('error', handleNativeError);
      video.src = resolvedStreamUrl;
      tryPlay();
    } else {
      onStreamErrorRef.current('Your browser does not support HLS live playback.');
    }

    return () => {
      cancelled = true;
      video.removeEventListener('error', handleNativeError);
      hls?.destroy();
      hlsRef.current = null;
    };
  }, [canWatch, isHlsStream, resolvedStreamUrl, streamRetryNonce]);

  useEffect(() => {
    if (upNextCountdown === null) return;
    if (upNextCountdown <= 0) {
      setUpNextCountdown(null);
      onNextUp?.();
      return;
    }
    const timer = window.setTimeout(() => {
      setUpNextCountdown((c) => (c === null ? null : c - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [upNextCountdown, onNextUp]);

  const togglePlayPause = useCallback(() => {
    if (!canWatch) {
      onRequireSubscribe();
      return;
    }
    setUpNextCountdown(null);
    const video = videoRef.current;
    if ((isDirectVideo || isHlsStream) && video) {
      if (video.paused) {
        void video.play().catch(() => undefined);
        onPlayingChange(true);
      } else {
        video.pause();
        onPlayingChange(false);
      }
      wakeControls();
      return;
    }
    onPlayingChange(!isPlaying);
    wakeControls();
  }, [canWatch, onRequireSubscribe, isDirectVideo, isHlsStream, isPlaying, onPlayingChange, wakeControls]);

  const seekBy = useCallback(
    (deltaSeconds: number) => {
      if (!canWatch || !videoRef.current) return;
      const video = videoRef.current;
      const maxDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : duration;
      const next = Math.max(0, Math.min(maxDur || video.currentTime + deltaSeconds, video.currentTime + deltaSeconds));
      video.currentTime = next;
      setCurrentTime(next);
      setSkipFeedback({
        dir: deltaSeconds < 0 ? 'back' : 'forward',
        amount: Math.abs(Math.round(deltaSeconds)),
        nonce: Date.now(),
      });
      if (skipTimerRef.current) window.clearTimeout(skipTimerRef.current);
      skipTimerRef.current = window.setTimeout(() => setSkipFeedback(null), 650);
      wakeControls();
    },
    [canWatch, duration, wakeControls]
  );

  const seekTo = useCallback(
    (targetSeconds: number) => {
      if (!canWatch || !videoRef.current) return;
      const clamped = Math.max(0, Math.min(duration || targetSeconds, targetSeconds));
      videoRef.current.currentTime = clamped;
      setCurrentTime(clamped);
      wakeControls();
    },
    [canWatch, duration, wakeControls]
  );

  const handleFullscreen = useCallback(() => {
    if (!canWatch) {
      onRequireSubscribe();
      return;
    }
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void el.requestFullscreen().catch(() => undefined);
    }
    wakeControls();
  }, [canWatch, onRequireSubscribe, wakeControls]);

  const handlePictureInPicture = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !('pictureInPictureEnabled' in document)) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      // Ignore PiP rejection
    }
  }, []);

  const handleReload = useCallback(() => {
    onStreamError(null);
    if (isIframeEmbed) {
      setIframeLoaded(false);
      setIframeNonce((n) => n + 1);
    }
    onRetryStream();
  }, [isIframeEmbed, onRetryStream, onStreamError]);

  useEffect(() => {
    if (isMini || !canWatch || isIframeEmbed) return;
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
      const key = e.key.toLowerCase();
      if (key === ' ' || key === 'k') {
        e.preventDefault();
        togglePlayPause();
      } else if (key === 'j') {
        e.preventDefault();
        seekBy(-10);
      } else if (key === 'l') {
        e.preventDefault();
        seekBy(10);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekBy(-5);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekBy(5);
      } else if (key === 'm') {
        e.preventDefault();
        setIsMuted((m) => !m);
        wakeControls();
      } else if (key === 'f') {
        e.preventDefault();
        handleFullscreen();
      } else if (key === 't' && !isFullscreen) {
        e.preventDefault();
        onToggleTheater();
        wakeControls();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isMini,
    canWatch,
    isIframeEmbed,
    togglePlayPause,
    seekBy,
    handleFullscreen,
    onToggleTheater,
    isFullscreen,
    wakeControls,
  ]);

  const computeTimeFromPointer = (clientX: number): { sec: number; pct: number } => {
    const bar = seekBarRef.current;
    if (!bar || duration <= 0) return { sec: 0, pct: 0 };
    const rect = bar.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return { sec: ratio * duration, pct: ratio * 100 };
  };

  const handleSeekPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canWatch || duration <= 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsScrubbing(true);
    const { sec, pct } = computeTimeFromPointer(e.clientX);
    setHoverTime(sec);
    setHoverPercent(pct);
    seekTo(sec);
  };

  const handleSeekPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    const { sec, pct } = computeTimeFromPointer(e.clientX);
    setHoverTime(sec);
    setHoverPercent(pct);
    if (isScrubbing) seekTo(sec);
  };

  const handleSeekPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbing) return;
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsScrubbing(false);
    scheduleControlsHide();
  };

  const playedPercent =
    duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const bufferedPercent =
    duration > 0 ? Math.min(100, Math.max(playedPercent, (bufferedEnd / duration) * 100)) : 0;
  const pipSupported =
    typeof document !== 'undefined' &&
    Boolean(document.pictureInPictureEnabled) &&
    (isDirectVideo || isHlsStream);
  const nativeControlsVisible =
    !isMini &&
    canWatch &&
    !isIframeEmbed &&
    !isGuideOnlyLiveTv &&
    (showControls || !isPlaying || isSettingsOpen || isScrubbing);
  const activeQualityLabel =
    hlsLevels.length > 0
      ? selectedHlsLevel === -1
        ? 'Auto'
        : hlsLevels.find((l) => l.index === selectedHlsLevel)?.label || 'Auto'
      : detectedVideoHeight
      ? `${detectedVideoHeight}p`
      : 'HD';
  const showIframeStage = canWatch && isIframeEmbed && (isPlaying || isLiveTv || isDriveEmbed);

  return (
    <div
      ref={stageRef}
      onMouseMove={() => {
        if (!isMini && !isIframeEmbed) wakeControls();
      }}
      onMouseLeave={() => {
        if (!isMini && !isIframeEmbed && isPlaying && !isSettingsOpen && !isScrubbing) {
          setShowControls(false);
        }
      }}
      className={`relative w-full h-full bg-black overflow-hidden select-none flex flex-col ${
        !nativeControlsVisible && isPlaying && !isMini && !isIframeEmbed ? 'cursor-none' : ''
      }`}
    >
      {/* Top toolbar for Google Drive Player mode */}
      {!isMini && canWatch && (isDriveEmbed || (driveInfo && isDirectVideo)) && (
        <div className="relative z-30 flex items-center justify-between gap-2 px-3 py-2 bg-[#140e09]/95 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-brand/20 border border-brand/40 px-2 py-0.5 text-[11px] font-semibold text-brand-bright shrink-0">
              <HardDrive className="w-3 h-3" aria-hidden="true" />
              <span>{driveInfo?.kind === 'folder' ? 'Drive Folder' : 'Google Drive'}</span>
            </span>
            <span className="text-xs font-medium text-white truncate">{playerTitle}</span>
            {!isLiveTv && hasActiveTimedPass && !hasFullCatalogPass && (
              <span className="hidden sm:inline text-[11px] text-zinc-400 tabular-nums shrink-0">
                · {formatPassRemaining(timedRemainingSeconds)} left
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {canSwitchDriveMode && driveInfo?.kind === 'file' && onSwitchDriveMode && (
              <button
                type="button"
                onClick={() => onSwitchDriveMode(isDriveEmbed ? 'direct' : 'drive-embed')}
                className="h-7 px-2.5 rounded-md bg-white/10 hover:bg-white/20 text-[11px] font-medium text-white inline-flex items-center gap-1 transition-colors"
                title={
                  isDriveEmbed
                    ? 'Switch to Direct HTML5 Stream'
                    : 'Switch to Google Drive Embed Player'
                }
              >
                <Film className="w-3 h-3" aria-hidden="true" />
                <span className="hidden sm:inline">
                  {isDriveEmbed ? 'Direct Stream' : 'Drive Player'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={handleReload}
              aria-label="Reload player"
              title="Reload player"
              className="h-7 w-7 rounded-md bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            {driveInfo?.directViewUrl && (
              <a
                href={driveInfo.directViewUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open in Google Drive"
                title="Open in Google Drive"
                className="h-7 px-2 rounded-md bg-white/10 hover:bg-white/20 text-[11px] font-medium text-white inline-flex items-center gap-1 transition-colors"
              >
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                <span className="hidden md:inline">Open</span>
              </a>
            )}

            {onMinimize && (
              <button
                type="button"
                onClick={onMinimize}
                aria-label="Minimize player"
                title="Minimize player"
                className="h-7 w-7 rounded-md bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
              >
                <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={onToggleTheater}
              aria-label={isTheater ? 'Exit theater mode' : 'Theater mode'}
              title={isTheater ? 'Exit theater mode' : 'Theater mode'}
              className="hidden sm:flex h-7 w-7 rounded-md bg-white/10 hover:bg-white/20 text-white items-center justify-center transition-colors"
            >
              <RectangleHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={handleFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              className="h-7 w-7 rounded-md bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
            >
              {isFullscreen ? (
                <Minimize className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Maximize className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Main Media Viewport */}
      <div className="relative flex-1 min-h-0 w-full bg-black overflow-hidden">
        {canWatch && (isDirectVideo || isHlsStream) ? (
          isResolvingStream && !resolvedStreamUrl ? (
            <div className="w-full h-full flex flex-col items-center justify-center bg-[#140e09] text-center p-4">
              <Loader2 className="h-7 w-7 animate-spin text-brand-bright mb-2.5" aria-hidden="true" />
              {!isMini && (
                <p className="text-xs font-medium text-zinc-300">
                  Preparing direct video stream…
                </p>
              )}
            </div>
          ) : (
            <video
              key={
                isHlsStream
                  ? `hls:${resolvedStreamUrl}:${streamRetryNonce}`
                  : `${activeVideoSrc}:${streamRetryNonce}`
              }
              ref={videoRef}
              src={isHlsStream ? undefined : activeVideoSrc}
              playsInline
              autoPlay={isPlaying}
              preload="metadata"
              onLoadedMetadata={(e) => {
                const vid = e.currentTarget;
                if (vid.videoHeight > 0) setDetectedVideoHeight(vid.videoHeight);
                if (!isLiveTv && Number.isFinite(vid.duration) && vid.duration > 0) {
                  setDuration(vid.duration);
                  onLiveDurationChange?.(vid.duration);
                  onResolvedDuration?.(vid.duration);
                }
              }}
              onTimeUpdate={(e) => {
                if (!isScrubbing) setCurrentTime(e.currentTarget.currentTime);
                if (Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0) {
                  setDuration(e.currentTarget.duration);
                }
              }}
              onProgress={(e) => {
                const vid = e.currentTarget;
                if (vid.buffered.length > 0) {
                  setBufferedEnd(vid.buffered.end(vid.buffered.length - 1));
                }
              }}
              onWaiting={() => setIsBuffering(true)}
              onPlaying={() => {
                setIsBuffering(false);
                onStreamError(null);
                onPlayingChange(true);
              }}
              onPlay={() => {
                onStreamError(null);
                onPlayingChange(true);
              }}
              onPause={() => {
                setIsBuffering(false);
                onPlayingChange(false);
              }}
              onEnded={() => {
                onPlayingChange(false);
                if (!isLiveTv && onNextUp && !isMini) {
                  setUpNextCountdown(5);
                }
              }}
              onError={(e) => {
                setIsBuffering(false);
                if (isHlsStream || !resolvedStreamUrl) return;
                const isProxied =
                  resolvedStreamUrl.startsWith('/api/media/proxy-stream') ||
                  resolvedStreamUrl.startsWith('/api/media/drive-mp4/');
                if (!isProxied && onDirectVideoErrorFallback?.()) {
                  return;
                }
                const mediaErr = e.currentTarget.error;
                if (isProxied) {
                  const canSwitchToTranscode =
                    !isUsingTranscode &&
                    !resolvedStreamUrl.includes('transcode=1') &&
                    (mediaErr?.code === MediaError.MEDIA_ERR_DECODE ||
                      mediaErr?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED);
                  void fetch(activeVideoSrc, {
                    method: 'GET',
                    headers: { Range: 'bytes=0-0' },
                  })
                    .then(async (res) => {
                      if (!res.ok) {
                        const body = (await res.json().catch(() => ({}))) as { error?: string };
                        onStreamError(
                          body.error || `Unable to load video stream (HTTP ${res.status}).`
                        );
                        return;
                      }
                      if (canSwitchToTranscode) {
                        onStreamError(null);
                        setIsBuffering(true);
                        setTranscodeFallbackSource(`${resolvedStreamUrl}|${streamRetryNonce}`);
                        return;
                      }
                      onStreamError(
                        'This video format or codec is not supported by your browser.'
                      );
                    })
                    .catch(() => {
                      if (canSwitchToTranscode) {
                        onStreamError(null);
                        setIsBuffering(true);
                        setTranscodeFallbackSource(`${resolvedStreamUrl}|${streamRetryNonce}`);
                        return;
                      }
                      onStreamError('Unable to reach the video stream server. Please retry.');
                    });
                  return;
                }
                if (mediaErr?.code === MediaError.MEDIA_ERR_DECODE) {
                  onStreamError('This video could not be decoded by your browser.');
                } else if (mediaErr?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED) {
                  onStreamError('This video format is not supported by your browser.');
                } else if (mediaErr?.code === MediaError.MEDIA_ERR_NETWORK) {
                  onStreamError('Network error while loading the video stream. Please retry.');
                } else {
                  onStreamError('Unable to load video stream.');
                }
              }}
              className="w-full h-full object-contain bg-black"
            />
          )
        ) : showIframeStage ? (
          needsLiveChannelResolution && isResolvingLive ? (
            <div className="w-full h-full flex flex-col items-center justify-center bg-[#1f140c] text-center p-4">
              <Loader2 className="h-7 w-7 animate-spin text-brand-bright mb-2.5" aria-hidden="true" />
              {!isMini && (
                <p className="text-xs font-medium text-slate-300">
                  Tuning into {item.title} live broadcast…
                </p>
              )}
            </div>
          ) : needsLiveChannelResolution && !resolvedLiveEmbedUrl ? (
            <div className="w-full h-full flex flex-col items-center justify-center bg-[#1f140c] text-center p-4">
              {!isMini && (
                <>
                  <p className="text-sm font-semibold text-white">
                    {streamError || 'Live broadcast is currently unavailable.'}
                  </p>
                  <button
                    type="button"
                    onClick={handleReload}
                    className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-full bg-brand px-4 text-xs font-semibold text-brand-foreground hover:brightness-110"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Retry Live Stream</span>
                  </button>
                </>
              )}
            </div>
          ) : embedUrl ? (
            <div className="relative w-full h-full bg-black">
              {!iframeLoaded && (
                <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center bg-[#120c07] text-center p-4">
                  <Loader2 className="h-7 w-7 animate-spin text-brand-bright mb-2.5" aria-hidden="true" />
                  {!isMini && (
                    <p className="text-xs font-medium text-zinc-300">
                      {isDriveEmbed
                        ? driveInfo?.kind === 'folder'
                          ? 'Loading Google Drive folder…'
                          : 'Loading Google Drive player…'
                        : 'Loading video player…'}
                    </p>
                  )}
                </div>
              )}
              <iframe
                key={`${embedUrl}:${streamRetryNonce}:${iframeNonce}`}
                src={embedUrl}
                title={playerTitle}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                referrerPolicy="no-referrer-when-downgrade"
                allowFullScreen
                onLoad={() => {
                  setIframeLoaded(true);
                  onStreamError(null);
                  if (isDriveEmbed && !isPlaying) {
                    onPlayingChange(true);
                  }
                }}
                className="w-full h-full border-0 bg-black"
              />
            </div>
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-[#140e09] text-center p-5">
              <HardDrive className="w-8 h-8 text-brand-bright mb-2.5" aria-hidden="true" />
              <p className="text-sm font-semibold text-white">
                This video link could not be embedded.
              </p>
              <p className="text-xs text-zinc-400 mt-1 max-w-sm">
                Make sure the Google Drive URL is shared with &ldquo;Anyone with the link&rdquo;.
              </p>
            </div>
          )
        ) : isGuideOnlyLiveTv ? (
          <div className="relative w-full h-full bg-[#1f140c] flex items-center justify-center overflow-hidden">
            <ResilientPosterImage
              src={item.poster}
              alt={item.title}
              className="absolute inset-0 w-full h-full object-cover opacity-25 blur-xl scale-110"
            />
            <div className="relative z-10 flex items-center gap-4 px-5 py-4 max-w-lg mx-4 rounded-2xl bg-[#1f140c]/85 border border-white/15 shadow-2xl">
              <div className="w-16 h-24 rounded-lg overflow-hidden bg-[#1f140c] border border-white/15 shrink-0">
                <ResilientPosterImage
                  src={item.poster}
                  alt={item.title}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0 text-left space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-brand-bright">
                  {item.duration} · {item.genre}
                </p>
                <h2 className="font-display text-base sm:text-lg font-bold text-white truncate">
                  {item.title}
                </h2>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Channel guide entry. Live playback begins when a stream link is configured.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="relative w-full h-full bg-[#120c07] flex items-center justify-center overflow-hidden">
            <ResilientPosterImage
              src={item.poster}
              alt={playerTitle}
              className={`absolute inset-0 w-full h-full object-cover ${
                !canWatch ? 'opacity-40 blur-md scale-105' : 'opacity-50 blur-sm scale-105'
              }`}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-black/50" />
            {!isMini && canWatch && (
              <div className="relative z-10 flex flex-col items-center text-center px-4 gap-3">
                {sourceUrl || embedUrl ? (
                  <button
                    type="button"
                    onClick={() => onPlayingChange(true)}
                    className="h-16 w-16 rounded-full bg-brand text-brand-foreground flex items-center justify-center shadow-2xl hover:brightness-110 transition-transform active:scale-95"
                    aria-label={`Play ${playerTitle}`}
                  >
                    <Play className="w-7 h-7 fill-current ml-0.5" aria-hidden="true" />
                  </button>
                ) : (
                  <>
                    <Film className="w-10 h-10 text-brand-bright/80" aria-hidden="true" />
                    <p className="text-sm font-semibold text-white">No video link attached yet</p>
                    <p className="text-xs text-zinc-300 max-w-xs">
                      Add a Google Drive link or direct video URL for this title in the Admin Dashboard.
                    </p>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* Click-to-toggle overlay for native video */}
        {canWatch && !isIframeEmbed && !isGuideOnlyLiveTv && !isPreviewOnly && !isMini && (
          <button
            type="button"
            onClick={togglePlayPause}
            aria-label={isPlaying ? 'Pause video' : 'Play video'}
            className="absolute inset-0 z-10 cursor-pointer bg-transparent"
          />
        )}

        {/* Mini-player click-to-expand overlay */}
        {isMini && (
          <button
            type="button"
            onClick={onExpandFromMini}
            aria-label="Expand video player"
            className="absolute inset-0 z-20 cursor-pointer bg-black/0 hover:bg-black/15 transition-colors"
          />
        )}

        {/* Skip feedback */}
        {skipFeedback && !isMini && (
          <div
            key={skipFeedback.nonce}
            className={`pointer-events-none absolute top-1/2 -translate-y-1/2 z-20 rounded-full bg-black/75 px-4 py-2 text-xs font-bold text-white ${
              skipFeedback.dir === 'back' ? 'left-8' : 'right-8'
            }`}
          >
            {skipFeedback.dir === 'back' ? `-${skipFeedback.amount}s` : `+${skipFeedback.amount}s`}
          </div>
        )}

        {/* Buffering spinner for native video */}
        {isBuffering && canWatch && (isDirectVideo || isHlsStream) && !streamError && !isMini && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
            <Loader2 className="h-9 w-9 animate-spin text-brand-bright" aria-hidden="true" />
          </div>
        )}

        {/* Locked / Subscribe Overlay */}
        {!canWatch && !isMini && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center text-center px-6 bg-black/55">
            <div className="h-14 w-14 rounded-full bg-black/70 border border-white/15 flex items-center justify-center mb-3">
              <Lock className="w-6 h-6 text-brand-bright" aria-hidden="true" />
            </div>
            <h3 className="font-display text-lg font-bold text-white">{playerTitle}</h3>
            <p className="text-xs text-zinc-300 mt-1 max-w-sm">
              Activate a pass to unlock streaming on this title.
            </p>
            <button
              type="button"
              onClick={onRequireSubscribe}
              className="mt-4 inline-flex h-10 items-center gap-2 rounded-full bg-brand px-5 text-xs font-bold text-brand-foreground hover:brightness-110 transition-colors"
            >
              <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              <span>Unlock to Watch</span>
            </button>
          </div>
        )}

        {/* Stream Error Banner */}
        {streamError && canWatch && !isMini && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center text-center px-6 bg-black/85">
            <p className="text-sm font-semibold text-white max-w-md">{streamError}</p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={handleReload}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-brand px-4 text-xs font-semibold text-brand-foreground hover:brightness-110"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Retry</span>
              </button>
              {driveInfo && !isDriveEmbed && onSwitchDriveMode && (
                <button
                  type="button"
                  onClick={() => onSwitchDriveMode('drive-embed')}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white/15 hover:bg-white/25 px-4 text-xs font-semibold text-white"
                >
                  <HardDrive className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Play with Google Drive</span>
                </button>
              )}
              {driveInfo?.directViewUrl && (
                <a
                  href={driveInfo.directViewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white/10 hover:bg-white/20 px-4 text-xs font-semibold text-white"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Open in Drive</span>
                </a>
              )}
            </div>
          </div>
        )}

        {/* Up Next Countdown */}
        {upNextCountdown !== null && onNextUp && !isMini && (
          <div className="absolute bottom-20 right-4 z-30 rounded-xl bg-black/90 border border-white/15 p-3 shadow-2xl flex items-center gap-3">
            <div className="text-left">
              <p className="text-[11px] text-zinc-400">Up next in {upNextCountdown}s</p>
              <p className="text-xs font-semibold text-white truncate max-w-[160px]">
                {nextUpTitle || 'Next title'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setUpNextCountdown(null);
                onNextUp();
              }}
              className="h-8 px-3 rounded-full bg-brand text-brand-foreground text-xs font-semibold"
            >
              Play
            </button>
            <button
              type="button"
              onClick={() => setUpNextCountdown(null)}
              aria-label="Cancel autoplay"
              className="h-8 w-8 rounded-full bg-white/10 text-white flex items-center justify-center"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Live TV badge */}
        {!isMini && isLiveTv && !isGuideOnlyLiveTv && !isDriveEmbed && (
          <div className="pointer-events-none absolute top-3 left-3 z-20 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-brand text-[11px] font-bold uppercase tracking-wider text-brand-foreground shadow">
            <span className="h-1.5 w-1.5 rounded-full bg-current animate-pulse" />
            Live TV
          </div>
        )}

        {/* Custom Bottom Controls Bar for Direct Video / HLS */}
        {!isMini && canWatch && (isDirectVideo || isHlsStream) && (
          <div
            className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/90 via-black/55 to-transparent px-3 sm:px-4 pt-10 pb-3 transition-opacity duration-200 ${
              nativeControlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            {/* Seekbar (non-live) */}
            {!isLiveTv && (
              <div
                ref={seekBarRef}
                onPointerDown={handleSeekPointerDown}
                onPointerMove={handleSeekPointerMove}
                onPointerUp={handleSeekPointerUp}
                onPointerLeave={() => setHoverTime(null)}
                className="relative h-5 flex items-center cursor-pointer group"
              >
                <div className="relative w-full h-1 group-hover:h-1.5 rounded-full bg-white/25 overflow-hidden transition-all">
                  <div
                    className="absolute inset-y-0 left-0 bg-white/40"
                    style={{ width: `${bufferedPercent}%` }}
                  />
                  <div
                    className="absolute inset-y-0 left-0 bg-brand"
                    style={{ width: `${playedPercent}%` }}
                  />
                </div>
                {hoverTime !== null && duration > 0 && (
                  <div
                    className="pointer-events-none absolute -top-7 -translate-x-1/2 rounded bg-black/90 px-1.5 py-0.5 text-[10px] font-medium text-white tabular-nums"
                    style={{ left: `${hoverPercent}%` }}
                  >
                    {formatPlaybackClock(hoverTime)}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 mt-1">
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                {onPrevious && (
                  <button
                    type="button"
                    onClick={onPrevious}
                    title={previousTitle ? `Previous: ${previousTitle}` : 'Previous'}
                    aria-label={previousTitle ? `Previous: ${previousTitle}` : 'Previous'}
                    className="h-8 w-8 rounded-full text-white hover:bg-white/15 flex items-center justify-center"
                  >
                    <SkipBack className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={togglePlayPause}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="h-9 w-9 rounded-full bg-brand text-brand-foreground flex items-center justify-center hover:brightness-110"
                >
                  {isPlaying ? (
                    <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
                  ) : (
                    <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
                  )}
                </button>

                {onNextUp && (
                  <button
                    type="button"
                    onClick={onNextUp}
                    title={nextUpTitle ? `Next: ${nextUpTitle}` : 'Next'}
                    aria-label={nextUpTitle ? `Next: ${nextUpTitle}` : 'Next'}
                    className="h-8 w-8 rounded-full text-white hover:bg-white/15 flex items-center justify-center"
                  >
                    <SkipForward className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsMuted((m) => !m)}
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                  className="h-8 w-8 rounded-full text-white hover:bg-white/15 flex items-center justify-center"
                >
                  {isMuted || volume === 0 ? (
                    <VolumeX className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Volume2 className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>

                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={isMuted ? 0 : volume}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setVolume(next);
                    if (next > 0 && isMuted) setIsMuted(false);
                  }}
                  aria-label="Volume"
                  className="hidden sm:block w-16 accent-[#fb923c] cursor-pointer"
                />

                {!isLiveTv && (
                  <span className="text-[11px] font-medium text-zinc-200 tabular-nums whitespace-nowrap ml-1">
                    {formatPlaybackClock(currentTime)} / {formatPlaybackClock(duration)}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1 relative">
                {onToggleWatchlist && (
                  <button
                    type="button"
                    onClick={onToggleWatchlist}
                    aria-label={isInWatchlist ? 'Remove from watchlist' : 'Save to watchlist'}
                    className="hidden md:flex h-8 w-8 rounded-full text-white hover:bg-white/15 items-center justify-center"
                  >
                    <Bookmark
                      className={`w-4 h-4 ${isInWatchlist ? 'fill-current text-brand-bright' : ''}`}
                      aria-hidden="true"
                    />
                  </button>
                )}

                {canDownload && onDownload && (
                  <button
                    type="button"
                    onClick={onDownload}
                    disabled={isPreparingDownload}
                    title={downloadError || (isDownloaded ? 'Downloaded' : 'Download')}
                    aria-label={isDownloaded ? 'Downloaded' : 'Download'}
                    className="hidden md:flex h-8 w-8 rounded-full text-white hover:bg-white/15 items-center justify-center disabled:opacity-60"
                  >
                    {isPreparingDownload ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : isDownloaded ? (
                      <Check className="w-4 h-4 text-brand-bright" aria-hidden="true" />
                    ) : (
                      <Download className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsSettingsOpen((o) => !o)}
                  aria-label="Playback settings"
                  className="h-8 px-2 rounded-full text-white hover:bg-white/15 flex items-center gap-1 text-[11px] font-medium"
                >
                  <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">{activeQualityLabel}</span>
                </button>

                {isSettingsOpen && (
                  <div className="absolute bottom-10 right-0 w-44 rounded-xl bg-[#18120d] border border-white/15 p-2 shadow-2xl z-30 space-y-2 text-xs">
                    {hlsLevels.length > 0 && (
                      <div>
                        <p className="px-2 py-1 text-[10px] font-semibold uppercase text-zinc-400">
                          Quality
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedHlsLevel(-1);
                            if (hlsRef.current) hlsRef.current.currentLevel = -1;
                            setIsSettingsOpen(false);
                          }}
                          className={`w-full text-left px-2 py-1 rounded-md flex items-center justify-between ${
                            selectedHlsLevel === -1 ? 'bg-brand/20 text-brand-bright' : 'text-white hover:bg-white/10'
                          }`}
                        >
                          <span>Auto</span>
                          {selectedHlsLevel === -1 && <Check className="w-3 h-3" />}
                        </button>
                        {hlsLevels.map((lvl) => (
                          <button
                            key={lvl.index}
                            type="button"
                            onClick={() => {
                              setSelectedHlsLevel(lvl.index);
                              if (hlsRef.current) hlsRef.current.currentLevel = lvl.index;
                              setIsSettingsOpen(false);
                            }}
                            className={`w-full text-left px-2 py-1 rounded-md flex items-center justify-between ${
                              selectedHlsLevel === lvl.index
                                ? 'bg-brand/20 text-brand-bright'
                                : 'text-white hover:bg-white/10'
                            }`}
                          >
                            <span>{lvl.label}</span>
                            {selectedHlsLevel === lvl.index && <Check className="w-3 h-3" />}
                          </button>
                        ))}
                      </div>
                    )}
                    {!isLiveTv && (
                      <div>
                        <p className="px-2 py-1 text-[10px] font-semibold uppercase text-zinc-400">
                          Speed
                        </p>
                        <div className="grid grid-cols-3 gap-1 px-1">
                          {PLAYBACK_SPEEDS.map((speed) => (
                            <button
                              key={speed}
                              type="button"
                              onClick={() => {
                                setPlaybackRate(speed);
                                setIsSettingsOpen(false);
                              }}
                              className={`py-1 rounded-md text-[11px] font-medium ${
                                playbackRate === speed
                                  ? 'bg-brand text-brand-foreground'
                                  : 'bg-white/10 text-white hover:bg-white/20'
                              }`}
                            >
                              {speed}x
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {pipSupported && (
                  <button
                    type="button"
                    onClick={() => void handlePictureInPicture()}
                    aria-label="Picture in picture"
                    className="hidden sm:flex h-8 w-8 rounded-full text-white hover:bg-white/15 items-center justify-center"
                  >
                    <PictureInPicture2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}

                {onMinimize && (
                  <button
                    type="button"
                    onClick={onMinimize}
                    aria-label="Minimize player"
                    className="h-8 w-8 rounded-full text-white hover:bg-white/15 flex items-center justify-center"
                  >
                    <Minimize2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={onToggleTheater}
                  aria-label={isTheater ? 'Exit theater mode' : 'Theater mode'}
                  className="hidden sm:flex h-8 w-8 rounded-full text-white hover:bg-white/15 items-center justify-center"
                >
                  <RectangleHorizontal className="w-4 h-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={handleFullscreen}
                  aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                  className="h-8 w-8 rounded-full text-white hover:bg-white/15 flex items-center justify-center"
                >
                  {isFullscreen ? (
                    <Minimize className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Maximize className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom part/episode quick strip for Google Drive embeds when multiple parts exist */}
      {!isMini && canWatch && isDriveEmbed && (onPrevious || onNextUp) && (
        <div className="relative z-30 flex items-center justify-between gap-2 px-3 py-1.5 bg-[#140e09]/95 border-t border-white/10 shrink-0">
          <button
            type="button"
            onClick={onPrevious}
            disabled={!onPrevious}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-200 hover:text-white disabled:opacity-40"
          >
            <SkipBack className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{previousTitle || 'Previous'}</span>
          </button>
          <span className="text-[10px] text-zinc-400">
            {episodes.length > 0
              ? `${episodes.length} episodes`
              : movieParts.length > 1
              ? `${movieParts.length} parts`
              : ''}
          </span>
          <button
            type="button"
            onClick={onNextUp}
            disabled={!onNextUp}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-bright hover:text-white disabled:opacity-40"
          >
            <span>{nextUpTitle || 'Next'}</span>
            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
