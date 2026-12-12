import { useCallback, useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Settings,
  Maximize2,
  Minimize2,
  RectangleHorizontal,
  PictureInPicture2,
  Lock,
  RotateCcw,
  ChevronRight,
  ChevronDown,
  Check,
  Share2,
  Bookmark,
  Download,
  MoreHorizontal,
  ListVideo,
  Film,
  X,
} from 'lucide-react';
import { CatalogItem, Episode } from '../data/catalog';
import {
  getPosterProxyUrl,
  isExternalHttpUrl,
  normalizeGoogleDrivePosterUrl,
  PricingPlan,
} from '../services/firestoreService';
import { formatPlaybackClock } from '../utils/mediaDuration';
import { getItemPartCode, isVideoCatalogType } from '../utils/mediaPart';
import { ResilientPosterImage } from './ResilientPosterImage';

interface HlsQualityOption {
  index: number;
  label: string;
}

export type PlayerLayoutVariant = 'cinematic' | 'classic';

interface YouTubeVideoPlayerProps {
  item: CatalogItem;
  currentEp?: Episode;
  episodes?: Episode[];
  activeEpisode?: number;
  onSelectEpisode?: (episodeNumber: number) => void;
  movieParts?: CatalogItem[];
  upNextItems?: CatalogItem[];
  onSelectUpNextItem?: (item: CatalogItem) => void;
  unlockedMovies?: string[];
  resolvedDurations?: Record<string, string>;
  layoutVariant?: PlayerLayoutVariant;
  resolvedStreamUrl: string;
  hasDirectVideo: boolean;
  hasHlsStream: boolean;
  hasExternalStream: boolean;
  needsLiveChannelResolution: boolean;
  resolvedLiveEmbedUrl: string | null;
  isResolvingLive: boolean;
  streamError: string | null;
  onStreamError: (msg: string | null) => void;
  streamRetryNonce: number;
  onRetryStream: () => void;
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
  downloadPct?: number | null;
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

const PREVIEW_DURATION_SEC = 90;
const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

function toEmbedUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (host.includes('youtube.com')) {
      if (parsed.pathname.startsWith('/embed/')) {
        if (!parsed.searchParams.has('autoplay')) parsed.searchParams.set('autoplay', '1');
        if (!parsed.searchParams.has('playsinline')) parsed.searchParams.set('playsinline', '1');
        return parsed.toString();
      }
      const vid = parsed.searchParams.get('v');
      if (vid) return `https://www.youtube.com/embed/${encodeURIComponent(vid)}?autoplay=1&playsinline=1`;
    }
    if (host === 'youtu.be') {
      const vid = parsed.pathname.replace(/^\/+/, '');
      if (vid) return `https://www.youtube.com/embed/${encodeURIComponent(vid)}?autoplay=1&playsinline=1`;
    }
    if (host.includes('vimeo.com') && !host.includes('player.vimeo.com')) {
      const vid = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (vid && /^\d+$/.test(vid)) {
        return `https://player.vimeo.com/video/${vid}?autoplay=1`;
      }
    }
    if (host.includes('drive.google.com')) {
      const match = /\/file\/d\/([^/]+)/.exec(parsed.pathname);
      const fileId = match?.[1] || parsed.searchParams.get('id');
      if (fileId) {
        return `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/preview`;
      }
    }
  } catch {
    return url;
  }
  return url;
}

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

export function YouTubeVideoPlayer({
  item,
  currentEp,
  episodes = [],
  activeEpisode = 1,
  onSelectEpisode,
  movieParts = [],
  upNextItems = [],
  onSelectUpNextItem,
  unlockedMovies = [],
  resolvedDurations,
  layoutVariant = 'classic',
  resolvedStreamUrl,
  hasDirectVideo,
  hasHlsStream,
  hasExternalStream,
  needsLiveChannelResolution,
  resolvedLiveEmbedUrl,
  isResolvingLive,
  streamError,
  onStreamError,
  streamRetryNonce,
  onRetryStream,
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
  downloadPct = null,
  onDownload,
  onRequireSubscribe,
  pricingPlans,
  hasActiveTimedPass,
  hasFullCatalogPass,
  timedRemainingSeconds,
  onResolvedDuration,
  onLiveDurationChange,
  playTrigger,
}: YouTubeVideoPlayerProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const seekBarRef = useRef<HTMLDivElement | null>(null);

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
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [queueDrawerTab, setQueueDrawerTab] = useState<'none' | 'more-videos' | 'queue'>('none');
  const [autoplayEnabled, setAutoplayEnabled] = useState(true);
  const [shareCopied, setShareCopied] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverPercent, setHoverPercent] = useState(0);
  const [skipFeedback, setSkipFeedback] = useState<{
    dir: 'back' | 'forward';
    amount: number;
    nonce: number;
  } | null>(null);
  const [hlsLevels, setHlsLevels] = useState<HlsQualityOption[]>([]);
  const [selectedHlsLevel, setSelectedHlsLevel] = useState<number>(-1);
  const [detectedVideoHeight, setDetectedVideoHeight] = useState<number | null>(null);
  const [upNextCountdown, setUpNextCountdown] = useState<number | null>(null);
  const [previewTime, setPreviewTime] = useState(0);

  const hideTimerRef = useRef<number | null>(null);
  const lastTouchTapRef = useRef<{ time: number; zone: 'left' | 'center' | 'right' } | null>(null);
  const singleTapTimerRef = useRef<number | null>(null);
  const skipTimerRef = useRef<number | null>(null);
  const shareTimerRef = useRef<number | null>(null);

  const isCinematic = layoutVariant === 'cinematic';
  const isFallbackPreview = !hasDirectVideo && !hasHlsStream && !hasExternalStream;
  const isGuideOnlyLiveTv = isLiveTv && isFallbackPreview;
  const activeDuration = isFallbackPreview ? (isGuideOnlyLiveTv ? 0 : PREVIEW_DURATION_SEC) : duration;
  const activeTime = isFallbackPreview ? previewTime : currentTime;

  const scheduleControlsHide = useCallback(() => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    if (
      !isPlaying ||
      isSettingsOpen ||
      isMoreOpen ||
      queueDrawerTab !== 'none' ||
      isScrubbing ||
      !canWatch ||
      isMini
    ) {
      return;
    }
    hideTimerRef.current = window.setTimeout(() => {
      setShowControls(false);
    }, 2800);
  }, [isPlaying, isSettingsOpen, isMoreOpen, queueDrawerTab, isScrubbing, canWatch, isMini]);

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
    setCurrentTime(0);
    setDuration(0);
    setBufferedEnd(0);
    setIsBuffering(false);
    setIsSettingsOpen(false);
    setIsMoreOpen(false);
    setQueueDrawerTab('none');
    setHlsLevels([]);
    setSelectedHlsLevel(-1);
    setDetectedVideoHeight(null);
    setUpNextCountdown(null);
    setPreviewTime(0);
    setShowControls(true);

    const posterSrc = normalizeGoogleDrivePosterUrl(item.poster);
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    let triedProxy = false;
    img.onload = () => {
      imgRef.current = img;
    };
    img.onerror = () => {
      if (!triedProxy && isExternalHttpUrl(posterSrc)) {
        triedProxy = true;
        img.src = getPosterProxyUrl(posterSrc);
        return;
      }
      imgRef.current = null;
    };
    img.src = posterSrc;
  }, [item.id, item.poster, currentEp?.number, resolvedStreamUrl]);

  // Report ticks upward for the Mini-player progress & clock
  useEffect(() => {
    onPlaybackTick?.({ currentTime: activeTime, duration: activeDuration });
  }, [activeTime, activeDuration, onPlaybackTick]);

  // Track fullscreen changes
  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Sync play/pause & mute/volume/speed with HTMLVideoElement
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = isMuted;
    video.volume = isMuted ? 0 : volume;
    video.playbackRate = playbackRate;
  }, [isMuted, volume, playbackRate]);

  // Respond to external Watch / Play / Pause triggers (Action button, Mini-player button, Episode switch)
  useEffect(() => {
    if (playTrigger === 0) return;
    if (!canWatch) return;
    const video = videoRef.current;
    if ((hasDirectVideo || hasHlsStream) && video) {
      if (isPlaying) {
        void video.play().catch(() => undefined);
      } else {
        video.pause();
      }
    }
  }, [playTrigger, isPlaying, canWatch, hasDirectVideo, hasHlsStream]);

  // Pause immediately if pass expires or is locked
  useEffect(() => {
    if (!canWatch) {
      videoRef.current?.pause();
      onPlayingChange(false);
    }
  }, [canWatch, onPlayingChange]);

  // Attach hls.js or native HLS playback when stream is an .m3u8 live feed
  useEffect(() => {
    if (!canWatch || !hasHlsStream) return;
    const video = videoRef.current;
    if (!video) return;

    onStreamError(null);
    let hls: Hls | null = null;
    hlsRef.current = null;

    if (Hls.isSupported()) {
      hls = new Hls({
        enableWorker: true,
        lowLatencyMode: true,
        backBufferLength: 30,
      });
      hlsRef.current = hls;
      hls.loadSource(resolvedStreamUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
        const mapped = data.levels
          .map((lvl, idx) => ({
            index: idx,
            label: lvl.height ? `${lvl.height}p` : `Stream ${idx + 1}`,
          }))
          .sort((a, b) => parseInt(b.label, 10) - parseInt(a.label, 10));
        setHlsLevels(mapped);
        setSelectedHlsLevel(-1);
        void video.play().catch(() => undefined);
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          hls?.startLoad();
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          hls?.recoverMediaError();
        } else {
          hls?.destroy();
          onStreamError('Live stream signal is currently unavailable.');
        }
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = resolvedStreamUrl;
      void video.play().catch(() => undefined);
    } else {
      onStreamError('Your browser does not support HLS live playback.');
    }

    return () => {
      hls?.destroy();
      hlsRef.current = null;
    };
  }, [canWatch, hasHlsStream, resolvedStreamUrl, streamRetryNonce, onStreamError]);

  // Fallback preview timer when no video URL is attached (movies/series preview only)
  useEffect(() => {
    if (!isPlaying || !canWatch || !isFallbackPreview || isGuideOnlyLiveTv) return;
    const timer = window.setInterval(() => {
      setPreviewTime((prev) => (prev >= PREVIEW_DURATION_SEC ? 0 : +(prev + 0.25).toFixed(2)));
    }, 250);
    return () => window.clearInterval(timer);
  }, [isPlaying, canWatch, isFallbackPreview, isGuideOnlyLiveTv]);

  // Draw fallback poster canvas animation
  useEffect(() => {
    if (!isFallbackPreview || isGuideOnlyLiveTv) return;
    let rafId = 0;

    const drawFrame = () => {
      const canvas = canvasRef.current;
      const img = imgRef.current;
      if (canvas && img && img.complete && img.naturalWidth > 0) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.clearRect(0, 0, w, h);

          ctx.save();
          ctx.filter = 'blur(22px) brightness(0.45)';
          const bgScale = Math.max(w / img.naturalWidth, h / img.naturalHeight) * 1.15;
          const bw = img.naturalWidth * bgScale;
          const bh = img.naturalHeight * bgScale;
          ctx.drawImage(img, (w - bw) / 2, (h - bh) / 2, bw, bh);
          ctx.restore();

          const activePlay = isPlaying && canWatch;
          const t = previewTime / PREVIEW_DURATION_SEC;
          const zoom = activePlay ? 1.04 + Math.sin(t * Math.PI) * 0.08 : 1.02;
          const panX = activePlay ? Math.sin(t * Math.PI * 2) * 14 : 0;
          const panY = activePlay ? Math.cos(t * Math.PI * 2) * 10 : 0;

          const fgScale =
            Math.min((w * 0.96) / img.naturalWidth, (h * 0.96) / img.naturalHeight) * zoom;
          const fw = img.naturalWidth * fgScale;
          const fh = img.naturalHeight * fgScale;

          ctx.save();
          ctx.shadowColor = 'rgba(0,0,0,0.65)';
          ctx.shadowBlur = 24;
          ctx.drawImage(img, (w - fw) / 2 + panX, (h - fh) / 2 + panY, fw, fh);
          ctx.restore();
        }
      }
      if (isPlaying && canWatch) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    drawFrame();
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isFallbackPreview, isPlaying, canWatch, previewTime, item.poster]);

  // Up Next auto-advance countdown when a video ends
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

  useEffect(() => {
    return () => {
      if (shareTimerRef.current) window.clearTimeout(shareTimerRef.current);
    };
  }, []);

  const togglePlayPause = useCallback(() => {
    if (!canWatch) {
      onRequireSubscribe();
      return;
    }
    setUpNextCountdown(null);
    const video = videoRef.current;
    if ((hasDirectVideo || hasHlsStream) && video) {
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
  }, [canWatch, onRequireSubscribe, hasDirectVideo, hasHlsStream, isPlaying, onPlayingChange, wakeControls]);

  const seekBy = useCallback(
    (deltaSeconds: number) => {
      if (!canWatch) return;
      const dir = deltaSeconds < 0 ? 'back' : 'forward';
      const amount = Math.abs(Math.round(deltaSeconds));
      setSkipFeedback({ dir, amount, nonce: Date.now() });
      if (skipTimerRef.current) window.clearTimeout(skipTimerRef.current);
      skipTimerRef.current = window.setTimeout(() => setSkipFeedback(null), 650);

      if (isFallbackPreview) {
        setPreviewTime((prev) => Math.max(0, Math.min(PREVIEW_DURATION_SEC, prev + deltaSeconds)));
      } else if (videoRef.current) {
        const video = videoRef.current;
        const maxDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : activeDuration;
        const next = Math.max(0, Math.min(maxDur || video.currentTime + deltaSeconds, video.currentTime + deltaSeconds));
        video.currentTime = next;
        setCurrentTime(next);
      }
      wakeControls();
    },
    [canWatch, isFallbackPreview, activeDuration, wakeControls]
  );

  const seekTo = useCallback(
    (targetSeconds: number) => {
      if (!canWatch) return;
      const clamped = Math.max(0, Math.min(activeDuration || targetSeconds, targetSeconds));
      if (isFallbackPreview) {
        setPreviewTime(clamped);
      } else if (videoRef.current) {
        videoRef.current.currentTime = clamped;
        setCurrentTime(clamped);
      }
      wakeControls();
    },
    [canWatch, activeDuration, isFallbackPreview, wakeControls]
  );

  const handlePreviousTransport = useCallback(() => {
    if (!canWatch) {
      onRequireSubscribe();
      return;
    }
    setUpNextCountdown(null);
    if (onPrevious && activeTime <= 5) {
      onPrevious();
      wakeControls();
      return;
    }
    if (activeTime > 2) {
      seekTo(0);
    } else {
      seekBy(-10);
    }
  }, [canWatch, onRequireSubscribe, onPrevious, activeTime, seekTo, seekBy, wakeControls]);

  const handleNextTransport = useCallback(() => {
    if (!canWatch) {
      onRequireSubscribe();
      return;
    }
    setUpNextCountdown(null);
    if (onNextUp) {
      onNextUp();
      wakeControls();
      return;
    }
    const isVideo = isVideoCatalogType(item.type);
    const hasDrawerItems =
      episodes.length > 0 || (isVideo ? movieParts.length > 1 : upNextItems.length > 0);
    if (hasDrawerItems) {
      setQueueDrawerTab(episodes.length > 0 ? 'queue' : 'more-videos');
      wakeControls();
      return;
    }
    seekBy(10);
  }, [canWatch, onRequireSubscribe, onNextUp, item.type, episodes.length, movieParts.length, upNextItems.length, seekBy, wakeControls]);

  const handleToggleAutoplay = useCallback(() => {
    setAutoplayEnabled((prev) => {
      const next = !prev;
      if (!next) {
        setUpNextCountdown(null);
      }
      return next;
    });
    wakeControls();
  }, [wakeControls]);

  const handleShare = useCallback(async () => {
    wakeControls();
    const label = isVideoCatalogType(item.type) && currentEp
      ? `${item.title} · P${currentEp.number}`
      : item.title;
    const shareUrl = typeof window !== 'undefined' ? window.location.href : '';
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: `${label} · Wanluomovies`,
          text: `Watch ${label} on Wanluomovies`,
          url: shareUrl,
        });
        return;
      }
    } catch {
      // Fall through to clipboard copy when native share is dismissed or unavailable
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && shareUrl) {
        await navigator.clipboard.writeText(shareUrl);
        setShareCopied(true);
        if (shareTimerRef.current) window.clearTimeout(shareTimerRef.current);
        shareTimerRef.current = window.setTimeout(() => setShareCopied(false), 1800);
      }
    } catch {
      // Ignore clipboard permission errors
    }
  }, [item, currentEp, wakeControls]);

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
      // Ignore unsupported PiP failure
    }
  }, []);

  // Keyboard shortcuts when watching in full mode
  useEffect(() => {
    if (isMini || !canWatch || hasExternalStream) return;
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
    hasExternalStream,
    togglePlayPause,
    seekBy,
    handleFullscreen,
    onToggleTheater,
    isFullscreen,
    wakeControls,
  ]);

  const computeTimeFromPointer = (clientX: number): { sec: number; pct: number } => {
    const bar = seekBarRef.current;
    if (!bar || activeDuration <= 0) return { sec: 0, pct: 0 };
    const rect = bar.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return { sec: ratio * activeDuration, pct: ratio * 100 };
  };

  const handleSeekPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canWatch || activeDuration <= 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsScrubbing(true);
    const { sec, pct } = computeTimeFromPointer(e.clientX);
    setHoverTime(sec);
    setHoverPercent(pct);
    seekTo(sec);
  };

  const handleSeekPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeDuration <= 0) return;
    const { sec, pct } = computeTimeFromPointer(e.clientX);
    setHoverTime(sec);
    setHoverPercent(pct);
    if (isScrubbing) {
      seekTo(sec);
    }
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

  const handleStageTapOrClick = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isMini) {
      onExpandFromMini?.();
      return;
    }
    if (!canWatch || hasExternalStream) return;
    if (isSettingsOpen || isMoreOpen || queueDrawerTab !== 'none') {
      setIsSettingsOpen(false);
      setIsMoreOpen(false);
      setQueueDrawerTab('none');
      wakeControls();
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
    const zone: 'left' | 'center' | 'right' =
      relX < 0.36 ? 'left' : relX > 0.64 ? 'right' : 'center';

    if (e.pointerType === 'touch') {
      const now = Date.now();
      const last = lastTouchTapRef.current;
      if (last && now - last.time < 300 && last.zone === zone && zone !== 'center') {
        if (singleTapTimerRef.current) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        lastTouchTapRef.current = null;
        seekBy(zone === 'left' ? -10 : 10);
        return;
      }
      lastTouchTapRef.current = { time: now, zone };
      if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = window.setTimeout(() => {
        setShowControls((prev) => {
          const next = !prev;
          if (next) scheduleControlsHide();
          return next;
        });
        singleTapTimerRef.current = null;
      }, 240);
      return;
    }

    // Desktop mouse: click toggles play/pause, double-click toggles fullscreen
    if (e.detail === 2) {
      if (singleTapTimerRef.current) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      if (zone === 'left' || zone === 'right') {
        seekBy(zone === 'left' ? -10 : 10);
      } else {
        handleFullscreen();
      }
      return;
    }
    togglePlayPause();
  };

  const handleSelectHlsQuality = (levelIndex: number) => {
    setSelectedHlsLevel(levelIndex);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = levelIndex;
    }
    setIsSettingsOpen(false);
  };

  const playedPercent =
    activeDuration > 0 ? Math.min(100, Math.max(0, (activeTime / activeDuration) * 100)) : 0;
  const bufferedPercent =
    activeDuration > 0 ? Math.min(100, Math.max(playedPercent, (bufferedEnd / activeDuration) * 100)) : 0;
  const pipSupported =
    typeof document !== 'undefined' &&
    Boolean(document.pictureInPictureEnabled) &&
    (hasDirectVideo || hasHlsStream);
  const controlsVisible =
    !isMini &&
    canWatch &&
    !hasExternalStream &&
    !isGuideOnlyLiveTv &&
    (showControls || !isPlaying || isSettingsOpen || isMoreOpen || queueDrawerTab !== 'none' || isScrubbing);
  const activeQualityLabel =
    hlsLevels.length > 0
      ? selectedHlsLevel === -1
        ? 'Auto'
        : hlsLevels.find((l) => l.index === selectedHlsLevel)?.label || 'Auto'
      : detectedVideoHeight
      ? `${detectedVideoHeight}p`
      : 'HD';
  const cinematicTitle =
    item.type === 'series' && currentEp
      ? `${item.title} · P${currentEp.number}`
      : item.title;
  const cinematicSubtitle = [
    item.genre,
    String(item.year),
    hasActiveTimedPass && !hasFullCatalogPass
      ? `Pass ${formatPassRemaining(timedRemainingSeconds)} left`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div
      ref={stageRef}
      onMouseMove={() => {
        if (!isMini) wakeControls();
      }}
      onMouseLeave={() => {
        if (isPlaying && !isSettingsOpen && !isMoreOpen && queueDrawerTab === 'none' && !isScrubbing && !isMini) {
          setShowControls(false);
        }
      }}
      className={`relative w-full h-full bg-black overflow-hidden select-none ${
        !controlsVisible && isPlaying && !isMini && !hasExternalStream ? 'cursor-none' : ''
      }`}
    >
      {/* Media Layer */}
      {canWatch && (hasDirectVideo || hasHlsStream) ? (
        <video
          ref={videoRef}
          src={hasHlsStream ? undefined : resolvedStreamUrl}
          playsInline
          autoPlay
          preload="metadata"
          onLoadedMetadata={(e) => {
            const vid = e.currentTarget;
            const dur = vid.duration;
            if (vid.videoHeight > 0) {
              setDetectedVideoHeight(vid.videoHeight);
            }
            if (!isLiveTv && Number.isFinite(dur) && dur > 0) {
              setDuration(dur);
              onLiveDurationChange?.(dur);
              onResolvedDuration?.(dur);
            }
          }}
          onTimeUpdate={(e) => {
            if (!isScrubbing) {
              setCurrentTime(e.currentTarget.currentTime);
            }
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
            if (!isLiveTv && onNextUp && !isMini && (!isCinematic || autoplayEnabled)) {
              setUpNextCountdown(5);
            }
          }}
          onError={() => {
            setIsBuffering(false);
            if (!hasHlsStream) onStreamError('Unable to load video stream.');
          }}
          className="w-full h-full object-contain bg-black"
        />
      ) : canWatch && hasExternalStream && (isPlaying || isLiveTv) ? (
        needsLiveChannelResolution && isResolvingLive ? (
          <div className="w-full h-full flex flex-col items-center justify-center bg-[#09090b] text-center p-4">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#0077c1] border-t-transparent mb-2.5" />
            {!isMini && (
              <p className="text-xs font-medium text-zinc-300">
                Tuning into {item.title} live broadcast…
              </p>
            )}
          </div>
        ) : needsLiveChannelResolution && !resolvedLiveEmbedUrl ? (
          <div className="w-full h-full flex flex-col items-center justify-center bg-[#09090b] text-center p-4">
            {!isMini && (
              <>
                <p className="text-sm font-semibold text-white">
                  {streamError || 'Live broadcast is currently unavailable.'}
                </p>
                <button
                  type="button"
                  onClick={onRetryStream}
                  className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-full bg-[#0077c1] px-4 text-xs font-semibold text-white hover:bg-[#0063a3]"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Retry Live Stream</span>
                </button>
              </>
            )}
          </div>
        ) : (
          <iframe
            src={
              needsLiveChannelResolution && resolvedLiveEmbedUrl
                ? resolvedLiveEmbedUrl
                : toEmbedUrl(resolvedStreamUrl)
            }
            title={isVideoCatalogType(item.type) ? getItemPartCode(item) || item.genre : item.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            className="w-full h-full border-0 bg-black"
          />
        )
      ) : isGuideOnlyLiveTv ? (
        <div className="relative w-full h-full bg-[#09090b] flex items-center justify-center overflow-hidden">
          <ResilientPosterImage
            src={item.poster}
            alt={item.title}
            className="absolute inset-0 w-full h-full object-cover opacity-25 blur-xl scale-110"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#09090b]/95 via-[#09090b]/70 to-[#09090b]/80" />
          {!isMini && (
            <div className="relative z-10 flex items-center gap-4 px-5 py-4 max-w-lg mx-4 rounded-2xl bg-[#121216]/90 backdrop-blur-md border border-white/10 shadow-2xl">
              <div className="w-16 h-24 sm:w-20 sm:h-28 rounded-lg overflow-hidden bg-[#09090b] border border-white/10 shrink-0 shadow-lg">
                <ResilientPosterImage
                  src={item.poster}
                  alt={item.title}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0 text-left space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#42c2e6]">
                  {item.duration} · {item.genre}
                </p>
                <h2 className="font-display text-base sm:text-lg font-bold text-white truncate">
                  {item.title}
                </h2>
                <p className="text-xs text-zinc-300 leading-relaxed">
                  DStv subscription channel guide. Live video is available for free-to-air feeds or when an authorized .m3u8 stream link is configured in Admin.
                </p>
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          <ResilientPosterImage
            src={item.poster}
            alt={isVideoCatalogType(item.type) ? `${item.genre} poster` : item.title}
            className="absolute inset-0 w-full h-full object-cover opacity-35 blur-md scale-105"
          />
          <canvas
            ref={canvasRef}
            width={640}
            height={360}
            className={`relative w-full h-full object-cover ${!canWatch ? 'brightness-50' : ''}`}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-black/45 pointer-events-none" />
        </>
      )}

      {/* Gesture Layer (Double-tap left/right 10s skip & play/wake controls) */}
      {(canWatch && !hasExternalStream && !isGuideOnlyLiveTv) || isMini ? (
        <div
          onPointerDown={handleStageTapOrClick}
          className="absolute inset-0 z-10"
          aria-hidden="true"
        />
      ) : null}

      {/* Mini-player click-to-expand overlay */}
      {isMini && (
        <button
          type="button"
          onClick={onExpandFromMini}
          aria-label="Expand video player"
          className="absolute inset-0 z-20 cursor-pointer bg-black/0 hover:bg-black/15 transition-colors"
        />
      )}

      {/* Status Badge (Live / Pass Countdown — suppressed in cinematic mode when unlocked because top bar shows it) */}
      {!isMini && (
        isLiveTv ? (
          <>
            <div
              className={`absolute top-3 left-3 z-20 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold uppercase tracking-wider text-white shadow transition-opacity duration-200 ${
                isGuideOnlyLiveTv
                  ? 'bg-[#18181b]/95 border border-white/15 opacity-100'
                  : `bg-[#0077c1] ${hasExternalStream || controlsVisible || !canWatch ? 'opacity-100' : 'opacity-0 pointer-events-none'}`
              }`}
            >
              {!isGuideOnlyLiveTv && <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />}
              {isGuideOnlyLiveTv ? 'DStv Guide' : 'Live TV'}
            </div>
            {isGuideOnlyLiveTv && (
              <div className="pointer-events-none absolute top-3 right-3 z-20 rounded-md bg-black/75 border border-white/15 px-2.5 py-1 text-[11px] font-medium text-zinc-200">
                {item.duration}
              </div>
            )}
          </>
        ) : (
          hasActiveTimedPass &&
          !hasFullCatalogPass &&
          (!isCinematic || !canWatch || hasExternalStream) && (
            <div
              className={`absolute top-3 left-3 z-20 px-2.5 py-1 rounded-md bg-black/75 border border-[#0077c1]/60 text-[11px] font-semibold text-white tabular-nums transition-opacity duration-200 ${
                controlsVisible || !canWatch ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              Pass Active · {formatPassRemaining(timedRemainingSeconds)} left
            </div>
          )
        )
      )}

      {/* External embed quick Theater / Fullscreen triggers */}
      {!isMini && canWatch && hasExternalStream && isPlaying && (
        <div className="absolute bottom-3 right-3 z-20 flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleTheater}
            aria-label={isTheater ? 'Exit theater mode' : 'Theater mode'}
            className="min-w-[40px] min-h-[40px] px-2.5 rounded-lg bg-black/75 hover:bg-black/90 text-white border border-white/15 inline-flex items-center justify-center transition-colors"
          >
            <RectangleHorizontal className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            className="min-w-[40px] min-h-[40px] px-2.5 rounded-lg bg-black/75 hover:bg-black/90 text-white border border-white/15 inline-flex items-center justify-center transition-colors"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      )}

      {/* Buffering Indicator */}
      {!isMini && canWatch && isBuffering && !streamError && (
        <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
          <div className="h-11 w-11 rounded-full bg-black/55 backdrop-blur-sm flex items-center justify-center">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-[#0077c1] border-t-transparent" />
          </div>
        </div>
      )}

      {/* Double-Tap / Keyboard Skip Ripple Feedback */}
      {!isMini && skipFeedback && (
        <div
          key={skipFeedback.nonce}
          className={`absolute inset-y-0 z-20 flex items-center justify-center w-1/3 pointer-events-none ${
            skipFeedback.dir === 'back' ? 'left-0' : 'right-0'
          }`}
        >
          <div className="px-4 py-2.5 rounded-full bg-black/65 backdrop-blur-sm text-white text-xs font-semibold tabular-nums shadow-lg">
            {skipFeedback.dir === 'back' ? `-${skipFeedback.amount}s` : `+${skipFeedback.amount}s`}
          </div>
        </div>
      )}

      {/* Stream Error Overlay */}
      {!isMini && streamError && canWatch && (hasDirectVideo || hasHlsStream) && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/80 p-5 text-center">
          <p className="text-sm font-semibold text-white">{streamError}</p>
          <button
            type="button"
            onClick={onRetryStream}
            className="mt-3 inline-flex h-11 items-center gap-1.5 rounded-full bg-[#0077c1] px-5 text-xs font-semibold text-white hover:bg-[#0063a3]"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Retry Stream</span>
          </button>
        </div>
      )}

      {/* Lock / Pass Gate Overlay */}
      {!isMini && !canWatch && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-5 text-center bg-[#0e0f12]/70 backdrop-blur-sm">
          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-[#0077c1]/20 border border-[#42c2e6]/40 text-[#42c2e6] flex items-center justify-center mb-3.5 shadow-lg">
            <Lock className="w-7 h-7 sm:w-9 sm:h-9" aria-hidden="true" />
          </div>
          <p className="text-base sm:text-xl font-bold text-white">Subscription Required</p>
          <p className="text-xs sm:text-sm text-slate-200/85 mt-1.5 max-w-sm">
            {(() => {
              const watchPlans = pricingPlans.filter((p) => p.accessType !== 'music-upload');
              if (watchPlans.length === 0) {
                return isVideoCatalogType(item.type)
                  ? 'Subscribe to watch and download this title.'
                  : `Subscribe to watch and download ${item.title}.`;
              }
              return watchPlans
                .slice(0, 4)
                .map((p) => `${p.label} (${p.priceUgx.toLocaleString()} UGX)`)
                .join(' · ');
            })()}
          </p>
          <button
            type="button"
            onClick={onRequireSubscribe}
            className="mt-4 min-h-[44px] px-6 rounded-lg bg-[#0077c1] hover:bg-[#0063a3] text-white text-sm font-semibold shadow-lg shadow-[#0077c1]/30 transition-all active:scale-95"
          >
            Subscribe to Unlock
          </button>
        </div>
      )}

      {/* External Stream Ready-to-Play Overlay */}
      {!isMini && canWatch && hasExternalStream && !isPlaying && (
        <button
          type="button"
          onClick={togglePlayPause}
          aria-label="Play video"
          className="absolute inset-0 z-20 m-auto w-16 h-16 rounded-full bg-[#0077c1] hover:bg-[#0063a3] text-white flex items-center justify-center shadow-xl shadow-black/50 transition-transform active:scale-95"
        >
          <Play className="w-7 h-7 fill-current ml-0.5" />
        </button>
      )}

      {/* Up Next Countdown Overlay */}
      {!isMini && upNextCountdown !== null && onNextUp && (
        <div className="absolute inset-0 z-30 bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center p-5 text-center space-y-3">
          <p className="text-xs font-medium text-zinc-300 tabular-nums">
            Up next in {upNextCountdown}s
          </p>
          {nextUpTitle && (
            <p className="font-display text-base sm:text-lg font-bold text-white max-w-md truncate">
              {nextUpTitle}
            </p>
          )}
          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setUpNextCountdown(null);
                onNextUp();
              }}
              className="h-11 px-5 rounded-full bg-[#0077c1] hover:bg-[#0063a3] text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Play Now</span>
            </button>
            <button
              type="button"
              onClick={() => setUpNextCountdown(null)}
              className="h-11 px-4 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-medium"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Center Play Overlay when Paused (Classic Mode Only — Cinematic uses Center Transport Cluster) */}
      {!isMini &&
        !isCinematic &&
        canWatch &&
        !hasExternalStream &&
        !isGuideOnlyLiveTv &&
        !isPlaying &&
        upNextCountdown === null &&
        !streamError && (
        <button
          type="button"
          onClick={togglePlayPause}
          aria-label="Play video"
          className="absolute inset-0 z-20 m-auto w-16 h-16 rounded-full bg-black/65 hover:bg-[#0077c1] border border-white/20 hover:border-transparent text-white flex items-center justify-center shadow-xl transition-all active:scale-95"
        >
          <Play className="w-7 h-7 fill-current ml-0.5" />
        </button>
      )}

      {/* Redesigned Cinematic Overlay HUD (Movies & Series Only) */}
      {!isMini && isCinematic && canWatch && !hasExternalStream && !isGuideOnlyLiveTv && (
        <>
          {/* Top Overlay Bar */}
          <div
            className={`absolute inset-x-0 top-0 z-30 bg-gradient-to-b from-black/80 via-black/40 to-transparent px-2.5 sm:px-4 pt-2 sm:pt-3 pb-7 flex items-center justify-between gap-2 transition-opacity duration-200 ${
              controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {/* Top-Left: Minimize Chevron + Title / Metadata */}
            <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1">
              {onMinimize && (
                <button
                  type="button"
                  onClick={() => {
                    setIsSettingsOpen(false);
                    setIsMoreOpen(false);
                    setQueueDrawerTab('none');
                    onMinimize();
                  }}
                  aria-label="Minimize to mini-player"
                  title="Minimize to mini-player"
                  className="min-w-[44px] min-h-[44px] rounded-full bg-black/35 hover:bg-black/60 backdrop-blur-md border border-white/10 text-white flex items-center justify-center transition-colors shrink-0"
                >
                  <ChevronDown className="w-5 h-5" />
                </button>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-xs sm:text-sm font-semibold text-white truncate tabular-nums leading-tight">
                  {cinematicTitle}
                </p>
                <p className="text-[11px] text-white/75 truncate tabular-nums leading-tight mt-0.5">
                  {cinematicSubtitle}
                </p>
              </div>
            </div>

            {/* Top-Right: Autoplay Toggle, PiP, Volume & Settings */}
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              <button
                type="button"
                role="switch"
                aria-checked={autoplayEnabled}
                aria-label={autoplayEnabled ? 'Disable autoplay next' : 'Enable autoplay next'}
                title={autoplayEnabled ? 'Autoplay is on' : 'Autoplay is off'}
                onClick={handleToggleAutoplay}
                className="min-h-[44px] px-1 flex items-center justify-center shrink-0"
              >
                <span
                  className={`relative inline-flex items-center w-11 h-6 rounded-full border transition-colors duration-200 ${
                    autoplayEnabled
                      ? 'bg-[#0077c1]/90 border-[#42c2e6]/70'
                      : 'bg-black/50 border-white/25'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full bg-white text-slate-950 shadow-sm flex items-center justify-center transition-transform duration-200 ${
                      autoplayEnabled ? 'translate-x-5' : 'translate-x-0.5'
                    }`}
                  >
                    {autoplayEnabled ? (
                      <Play className="w-2.5 h-2.5 fill-current ml-0.5 text-[#0077c1]" />
                    ) : (
                      <Pause className="w-2.5 h-2.5 fill-current text-slate-700" />
                    )}
                  </span>
                </span>
              </button>

              {pipSupported && (
                <button
                  type="button"
                  onClick={() => {
                    void handlePictureInPicture();
                    wakeControls();
                  }}
                  aria-label="Picture-in-Picture"
                  title="Picture-in-Picture"
                  className="min-w-[44px] min-h-[44px] rounded-full bg-black/35 hover:bg-black/60 backdrop-blur-md border border-white/10 text-white flex items-center justify-center transition-colors"
                >
                  <PictureInPicture2 className="w-4 h-4" />
                </button>
              )}

              <div className="flex items-center group/vol shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setIsMuted((m) => !m);
                    wakeControls();
                  }}
                  aria-label={isMuted || volume === 0 ? 'Unmute' : 'Mute'}
                  title={isMuted || volume === 0 ? 'Unmute (M)' : 'Mute (M)'}
                  className="min-w-[44px] min-h-[44px] rounded-full bg-black/35 hover:bg-black/60 backdrop-blur-md border border-white/10 text-white flex items-center justify-center transition-colors"
                >
                  {isMuted || volume === 0 ? (
                    <VolumeX className="w-4 h-4" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>
                <div className="hidden sm:flex items-center w-0 overflow-hidden group-hover/vol:w-20 focus-within:w-20 transition-[width] duration-200">
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={isMuted ? 0 : volume}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setVolume(v);
                      setIsMuted(v === 0);
                      wakeControls();
                    }}
                    aria-label="Volume"
                    className="w-16 h-1 ml-1.5 accent-[#0077c1] cursor-pointer"
                  />
                </div>
              </div>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setIsMoreOpen(false);
                    setIsSettingsOpen((o) => !o);
                    wakeControls();
                  }}
                  aria-label="Playback settings"
                  aria-expanded={isSettingsOpen}
                  className={`min-w-[44px] min-h-[44px] rounded-full bg-black/35 hover:bg-black/60 backdrop-blur-md border border-white/10 flex items-center justify-center transition-colors ${
                    isSettingsOpen ? 'text-[#42c2e6] border-[#0077c1]/60' : 'text-white'
                  }`}
                >
                  <Settings
                    className={`w-4 h-4 transition-transform duration-200 ${
                      isSettingsOpen ? 'rotate-45' : ''
                    }`}
                  />
                </button>

                {isSettingsOpen && (
                  <div className="absolute top-12 right-0 w-60 rounded-xl bg-[#121216]/95 backdrop-blur-md border border-white/15 p-3 shadow-2xl space-y-3 z-40">
                    <div>
                      <p className="text-[11px] font-semibold text-zinc-400 mb-1.5">
                        Playback Speed
                      </p>
                      <div className="grid grid-cols-3 gap-1">
                        {PLAYBACK_SPEEDS.map((rate) => (
                          <button
                            key={rate}
                            type="button"
                            onClick={() => {
                              setPlaybackRate(rate);
                              setIsSettingsOpen(false);
                            }}
                            className={`h-9 rounded-lg text-xs font-medium tabular-nums transition-colors ${
                              playbackRate === rate
                                ? 'bg-[#0077c1] text-white'
                                : 'bg-white/5 text-zinc-200 hover:bg-white/15'
                            }`}
                          >
                            {rate === 1 ? 'Normal' : `${rate}x`}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-white/10">
                      <div className="flex items-center justify-between text-[11px] mb-1.5">
                        <span className="font-semibold text-zinc-400">Quality</span>
                        <span className="text-[#42c2e6] font-medium tabular-nums">
                          {activeQualityLabel}
                        </span>
                      </div>
                      {hlsLevels.length > 0 ? (
                        <div className="space-y-1 max-h-36 overflow-y-auto">
                          <button
                            type="button"
                            onClick={() => handleSelectHlsQuality(-1)}
                            className={`w-full h-9 px-2.5 rounded-lg text-xs flex items-center justify-between transition-colors ${
                              selectedHlsLevel === -1
                                ? 'bg-white/15 text-white font-semibold'
                                : 'text-zinc-200 hover:bg-white/10'
                            }`}
                          >
                            <span>Auto</span>
                            {selectedHlsLevel === -1 && <Check className="w-3.5 h-3.5 text-[#42c2e6]" />}
                          </button>
                          {hlsLevels.map((lvl) => (
                            <button
                              key={lvl.index}
                              type="button"
                              onClick={() => handleSelectHlsQuality(lvl.index)}
                              className={`w-full h-9 px-2.5 rounded-lg text-xs flex items-center justify-between tabular-nums transition-colors ${
                                selectedHlsLevel === lvl.index
                                  ? 'bg-white/15 text-white font-semibold'
                                  : 'text-zinc-200 hover:bg-white/10'
                              }`}
                            >
                              <span>{lvl.label}</span>
                              {selectedHlsLevel === lvl.index && (
                                <Check className="w-3.5 h-3.5 text-[#42c2e6]" />
                              )}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-zinc-200 flex items-center justify-between py-1">
                          <span>Source stream</span>
                          <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Center Transport Cluster: Previous, Play/Pause, Next */}
          {upNextCountdown === null && !streamError && !isBuffering && queueDrawerTab === 'none' && (
            <div
              className={`absolute inset-0 z-20 flex items-center justify-center gap-5 sm:gap-9 pointer-events-none transition-opacity duration-200 ${
                controlsVisible ? 'opacity-100' : 'opacity-0'
              }`}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handlePreviousTransport();
                }}
                onPointerDown={(e) => e.stopPropagation()}
                aria-label={previousTitle && activeTime <= 5 ? `Previous: ${previousTitle}` : 'Restart or rewind'}
                title={previousTitle && activeTime <= 5 ? `Previous: ${previousTitle}` : 'Restart / Rewind 10s'}
                className={`min-w-[44px] min-h-[44px] w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-md border border-white/15 text-white flex items-center justify-center shadow-lg transition-all active:scale-95 ${
                  controlsVisible ? 'pointer-events-auto' : 'pointer-events-none'
                }`}
              >
                <SkipBack className="w-5 h-5 fill-current" />
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  togglePlayPause();
                }}
                onPointerDown={(e) => e.stopPropagation()}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className={`min-w-[52px] min-h-[52px] w-13 h-13 sm:w-16 sm:h-16 rounded-full bg-black/50 hover:bg-[#0077c1] backdrop-blur-md border border-white/20 hover:border-transparent text-white flex items-center justify-center shadow-xl transition-all active:scale-95 ${
                  controlsVisible ? 'pointer-events-auto' : 'pointer-events-none'
                }`}
              >
                {isPlaying ? (
                  <Pause className="w-6 h-6 sm:w-7 sm:h-7 fill-current" />
                ) : (
                  <Play className="w-6 h-6 sm:w-7 sm:h-7 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleNextTransport();
                }}
                onPointerDown={(e) => e.stopPropagation()}
                aria-label={nextUpTitle ? `Next: ${nextUpTitle}` : 'Next or skip forward'}
                title={nextUpTitle ? `Next: ${nextUpTitle}` : 'Next / Forward 10s'}
                className={`min-w-[44px] min-h-[44px] w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-md border border-white/15 text-white flex items-center justify-center shadow-lg transition-all active:scale-95 ${
                  controlsVisible ? 'pointer-events-auto' : 'pointer-events-none'
                }`}
              >
                <SkipForward className="w-5 h-5 fill-current" />
              </button>
            </div>
          )}

          {/* Bottom Controls Zone: Time/Fullscreen + Orange Seek Bar + Bottom Action Capsules */}
          <div
            className={`absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t from-black/90 via-black/60 to-transparent pt-7 pb-2 sm:pb-3 px-2.5 sm:px-4 transition-opacity duration-200 ${
              controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {/* Time Pill & Fullscreen / Theater Row */}
            <div className="flex items-center justify-between gap-2 mb-0.5">
              <div className="inline-flex items-center px-3 py-1 rounded-full bg-black/50 backdrop-blur-md border border-white/15 text-[11px] sm:text-xs font-medium text-white tabular-nums whitespace-nowrap">
                {`${formatPlaybackClock(activeTime)} / ${formatPlaybackClock(activeDuration)}`}
              </div>

              <div className="flex items-center gap-1.5">
                {!isFullscreen && (
                  <button
                    type="button"
                    onClick={() => {
                      onToggleTheater();
                      wakeControls();
                    }}
                    aria-label={isTheater ? 'Default view' : 'Theater mode'}
                    title={isTheater ? 'Default view (T)' : 'Theater mode (T)'}
                    className={`hidden md:flex min-w-[44px] min-h-[44px] rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-md border border-white/15 items-center justify-center transition-colors ${
                      isTheater ? 'text-[#42c2e6] border-[#0077c1]/60' : 'text-white'
                    }`}
                  >
                    <RectangleHorizontal className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleFullscreen}
                  aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                  title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
                  className="min-w-[44px] min-h-[44px] sm:w-10 sm:h-10 rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-md border border-white/15 text-white flex items-center justify-center transition-colors"
                >
                  {isFullscreen ? (
                    <Minimize2 className="w-4 h-4" />
                  ) : (
                    <Maximize2 className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Brand-Orange Seek Bar */}
            <div
              ref={seekBarRef}
              onPointerDown={handleSeekPointerDown}
              onPointerMove={handleSeekPointerMove}
              onPointerUp={handleSeekPointerUp}
              onPointerLeave={() => {
                if (!isScrubbing) setHoverTime(null);
              }}
              role="slider"
              aria-label="Seek video"
              aria-valuemin={0}
              aria-valuemax={Math.round(activeDuration)}
              aria-valuenow={Math.round(activeTime)}
              tabIndex={0}
              className="relative w-full py-2 cursor-pointer group/seek touch-none"
            >
              {hoverTime !== null && activeDuration > 0 && (
                <div
                  className="absolute -top-6 -translate-x-1/2 px-2 py-0.5 rounded bg-black/90 border border-white/15 text-[11px] font-medium text-white tabular-nums pointer-events-none whitespace-nowrap"
                  style={{ left: `${Math.min(96, Math.max(4, hoverPercent))}%` }}
                >
                  {formatPlaybackClock(hoverTime)}
                </div>
              )}

              <div className="relative w-full h-1 group-hover/seek:h-1.5 transition-[height] rounded-full bg-white/30">
                <div
                  className="absolute inset-y-0 left-0 rounded-full bg-white/45 pointer-events-none"
                  style={{ width: `${bufferedPercent}%` }}
                />
                <div
                  className="absolute inset-y-0 left-0 rounded-full bg-[#0077c1] pointer-events-none"
                  style={{ width: `${playedPercent}%` }}
                />
                <div
                  className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-[#0077c1] ring-2 ring-white/85 shadow-[0_0_10px_rgba(0,119,193,0.75)] transition-transform pointer-events-none ${
                    isScrubbing ? 'scale-125' : 'scale-100'
                  }`}
                  style={{ left: `${playedPercent}%` }}
                />
              </div>
            </div>

            {/* Bottom Action Capsules Row */}
            <div className="flex items-center justify-between gap-2 pt-0.5">
              {/* Bottom-Left Real Actions Capsule: Share, Save, Download, More */}
              <div className="relative inline-flex items-center rounded-full bg-black/50 backdrop-blur-md border border-white/15 px-1">
                <button
                  type="button"
                  onClick={() => void handleShare()}
                  aria-label={shareCopied ? 'Link copied' : 'Share'}
                  title={shareCopied ? 'Link copied' : 'Share'}
                  className="min-w-[40px] sm:min-w-[44px] min-h-[44px] rounded-full hover:bg-white/10 text-white flex items-center justify-center transition-colors"
                >
                  {shareCopied ? (
                    <Check className="w-4 h-4 text-[#42c2e6]" />
                  ) : (
                    <Share2 className="w-4 h-4" />
                  )}
                </button>

                {onToggleWatchlist && (
                  <button
                    type="button"
                    onClick={() => {
                      onToggleWatchlist();
                      wakeControls();
                    }}
                    aria-label={isInWatchlist ? 'Remove from My List' : 'Save to My List'}
                    title={isInWatchlist ? 'In My List' : 'Save to My List'}
                    className="min-w-[40px] sm:min-w-[44px] min-h-[44px] rounded-full hover:bg-white/10 text-white flex items-center justify-center transition-colors"
                  >
                    <Bookmark
                      className={`w-4 h-4 ${
                        isInWatchlist ? 'fill-[#0077c1] text-[#0077c1]' : 'text-white'
                      }`}
                    />
                  </button>
                )}

                {onDownload && (
                  <button
                    type="button"
                    onClick={() => {
                      onDownload();
                      wakeControls();
                    }}
                    disabled={downloadPct !== null}
                    aria-label={
                      !canDownload
                        ? 'Unlock to download'
                        : isDownloaded
                        ? 'Downloaded'
                        : downloadPct !== null
                        ? `Downloading ${downloadPct}%`
                        : 'Download'
                    }
                    title={
                      !canDownload
                        ? 'Unlock Per Movie to download'
                        : isDownloaded
                        ? 'Downloaded'
                        : 'Download'
                    }
                    className="min-w-[40px] sm:min-w-[44px] min-h-[44px] rounded-full hover:bg-white/10 text-white flex items-center justify-center transition-colors disabled:opacity-70"
                  >
                    {!canDownload ? (
                      <Lock className="w-4 h-4 text-[#42c2e6]" />
                    ) : downloadPct !== null ? (
                      <span className="text-[10px] font-bold text-[#42c2e6] tabular-nums">
                        {downloadPct}%
                      </span>
                    ) : isDownloaded ? (
                      <Check className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <Download className="w-4 h-4" />
                    )}
                  </button>
                )}

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setIsSettingsOpen(false);
                      setIsMoreOpen((prev) => !prev);
                      wakeControls();
                    }}
                    aria-label="More player options"
                    aria-expanded={isMoreOpen}
                    title="More options"
                    className={`min-w-[40px] sm:min-w-[44px] min-h-[44px] rounded-full hover:bg-white/10 flex items-center justify-center transition-colors ${
                      isMoreOpen ? 'text-[#42c2e6]' : 'text-white'
                    }`}
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </button>

                  {isMoreOpen && (
                    <div className="absolute bottom-12 left-0 w-48 rounded-xl bg-[#121216]/95 backdrop-blur-md border border-white/15 p-1.5 shadow-2xl z-40 space-y-0.5">
                      {!isFullscreen && (
                        <button
                          type="button"
                          onClick={() => {
                            onToggleTheater();
                            setIsMoreOpen(false);
                            wakeControls();
                          }}
                          className="w-full min-h-[40px] px-3 rounded-lg text-xs text-white hover:bg-white/10 flex items-center justify-between transition-colors"
                        >
                          <span>{isTheater ? 'Default View' : 'Theater Mode'}</span>
                          <RectangleHorizontal className="w-3.5 h-3.5 text-zinc-400" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setIsMoreOpen(false);
                          setIsSettingsOpen(true);
                          wakeControls();
                        }}
                        className="w-full min-h-[40px] px-3 rounded-lg text-xs text-white hover:bg-white/10 flex items-center justify-between transition-colors"
                      >
                        <span>Speed &amp; Quality</span>
                        <span className="text-[11px] text-[#42c2e6] tabular-nums">
                          {playbackRate === 1 ? '1x' : `${playbackRate}x`}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          seekTo(0);
                          setIsMoreOpen(false);
                        }}
                        className="w-full min-h-[40px] px-3 rounded-lg text-xs text-white hover:bg-white/10 flex items-center justify-between transition-colors"
                      >
                        <span>Restart</span>
                        <RotateCcw className="w-3.5 h-3.5 text-zinc-400" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Bottom-Right: All Parts / Queue Triggers */}
              {(episodes.length > 0 ||
                (isVideoCatalogType(item.type) ? movieParts.length > 0 : upNextItems.length > 0)) && (
                <div className="flex items-center gap-1.5 shrink-0">
                  {(isVideoCatalogType(item.type)
                    ? episodes.length === 0 || movieParts.length > 1
                    : upNextItems.length > 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsSettingsOpen(false);
                        setIsMoreOpen(false);
                        setQueueDrawerTab((prev) => (prev === 'more-videos' ? 'none' : 'more-videos'));
                        wakeControls();
                      }}
                      aria-expanded={queueDrawerTab === 'more-videos'}
                      className={`min-h-[44px] px-3 sm:px-3.5 rounded-full backdrop-blur-md border text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
                        queueDrawerTab === 'more-videos'
                          ? 'bg-[#0077c1] border-[#42c2e6] text-white'
                          : 'bg-black/50 hover:bg-black/70 border-white/15 text-white'
                      }`}
                    >
                      <span className="hidden min-[380px]:inline">
                        {isVideoCatalogType(item.type) ? 'All parts' : 'More videos'}
                      </span>
                      <span className="inline min-[380px]:hidden">
                        {isVideoCatalogType(item.type) ? 'Parts' : 'Videos'}
                      </span>
                      <span
                        className="w-5 h-3.5 rounded-[4px] border border-current/80 relative inline-block shrink-0"
                        aria-hidden="true"
                      >
                        <span className="absolute -top-1 left-0.5 right-0.5 h-px bg-current/60" />
                      </span>
                    </button>
                  )}

                  {episodes.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsSettingsOpen(false);
                        setIsMoreOpen(false);
                        setQueueDrawerTab((prev) => (prev === 'queue' ? 'none' : 'queue'));
                        wakeControls();
                      }}
                      aria-label="Episodes and parts"
                      aria-expanded={queueDrawerTab === 'queue'}
                      title="Episodes & All Parts"
                      className={`min-w-[44px] min-h-[44px] rounded-full backdrop-blur-md border flex items-center justify-center shrink-0 transition-colors ${
                        queueDrawerTab === 'queue'
                          ? 'bg-[#0077c1] border-[#42c2e6] text-white'
                          : 'bg-black/50 hover:bg-black/70 border-white/15 text-white'
                      }`}
                    >
                      <ListVideo className="w-4 h-4" />
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* In-Player All Parts / Queue Overlay Sheet */}
          {queueDrawerTab !== 'none' && (
            <div
              className="absolute inset-0 z-40 bg-black/75 backdrop-blur-md flex flex-col p-3 sm:p-5 text-white"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/15 shrink-0">
                <div className="flex items-center gap-1.5">
                  {episodes.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setQueueDrawerTab('queue')}
                      className={`min-h-[36px] px-3 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                        queueDrawerTab === 'queue'
                          ? 'bg-[#0077c1] text-white'
                          : 'bg-white/10 text-zinc-300 hover:bg-white/20'
                      }`}
                    >
                      {item.type === 'movie' ? `All Parts (${episodes.length})` : `Episodes (${episodes.length})`}
                    </button>
                  )}
                  {(isVideoCatalogType(item.type)
                    ? episodes.length === 0 || movieParts.length > 1
                    : upNextItems.length > 0) && (
                    <button
                      type="button"
                      onClick={() => setQueueDrawerTab('more-videos')}
                      className={`min-h-[36px] px-3 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                        queueDrawerTab === 'more-videos' || episodes.length === 0
                          ? 'bg-[#0077c1] text-white'
                          : 'bg-white/10 text-zinc-300 hover:bg-white/20'
                      }`}
                    >
                      {isVideoCatalogType(item.type)
                        ? `All Parts (${movieParts.length})`
                        : `More Videos (${upNextItems.length})`}
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setQueueDrawerTab('none')}
                  aria-label="Close queue"
                  className="min-w-[44px] min-h-[44px] rounded-full hover:bg-white/15 flex items-center justify-center transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto pt-3 pr-1">
                {queueDrawerTab === 'queue' && episodes.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {episodes.map((ep) => {
                      const isCurrent = ep.number === activeEpisode;
                      return (
                        <button
                          key={ep.number}
                          type="button"
                          onClick={() => {
                            onSelectEpisode?.(ep.number);
                            setQueueDrawerTab('none');
                          }}
                          className={`min-h-[48px] text-left p-2.5 rounded-xl border flex items-center justify-between gap-2 transition-colors ${
                            isCurrent
                              ? 'bg-[#0077c1]/20 border-[#0077c1] text-white'
                              : 'bg-white/5 border-white/10 text-zinc-200 hover:bg-white/15'
                          }`}
                        >
                          <div className="min-w-0 flex items-center gap-2">
                            <Play
                              className={`w-3.5 h-3.5 shrink-0 ${
                                isCurrent ? 'text-[#42c2e6] fill-current' : 'text-zinc-400'
                              }`}
                            />
                            <span className="text-xs font-semibold truncate tabular-nums">
                              {`P${ep.number}`}
                            </span>
                          </div>
                          {ep.duration && (
                            <span className="text-[11px] text-zinc-400 tabular-nums shrink-0">
                              {ep.duration}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : (() => {
                  const drawerList = isVideoCatalogType(item.type) ? movieParts : upNextItems;
                  if (drawerList.length === 0) {
                    return (
                      <p className="text-xs text-zinc-400 text-center py-6">
                        No additional parts available right now.
                      </p>
                    );
                  }
                  return (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {drawerList.map((partItem) => {
                        const isCurrentPart = partItem.id === item.id;
                        const partCode = getItemPartCode(partItem);
                        const partDuration = resolvedDurations?.[partItem.id] || partItem.duration;
                        const isUnlocked =
                          partItem.type === 'live-tv' ||
                          partItem.type === 'music' ||
                          hasFullCatalogPass ||
                          hasActiveTimedPass ||
                          unlockedMovies.includes(partItem.id);
                        return (
                          <button
                            key={partItem.id}
                            type="button"
                            onClick={() => {
                              setQueueDrawerTab('none');
                              if (!isCurrentPart) {
                                onSelectUpNextItem?.(partItem);
                              }
                            }}
                            className={`group text-left rounded-xl border overflow-hidden transition-colors ${
                              isCurrentPart
                                ? 'bg-[#0077c1]/20 border-[#0077c1]'
                                : 'bg-white/5 hover:bg-white/15 border-white/10'
                            }`}
                          >
                            <div className="relative aspect-video bg-black overflow-hidden">
                              <ResilientPosterImage
                                src={partItem.poster}
                                alt={partItem.title}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                                fallback={
                                  <div className="w-full h-full flex items-center justify-center bg-zinc-900">
                                    <Film className="w-4 h-4 text-zinc-500" />
                                  </div>
                                }
                              />
                              {!isUnlocked && (
                                <span className="absolute top-1.5 left-1.5 w-5 h-5 rounded-full bg-black/75 text-[#42c2e6] flex items-center justify-center">
                                  <Lock className="w-2.5 h-2.5" />
                                </span>
                              )}
                              {isCurrentPart && (
                                <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-[#0077c1] text-[10px] font-bold text-white">
                                  Playing
                                </span>
                              )}
                              {partDuration && (
                                <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/80 text-[10px] text-white tabular-nums">
                                  {partDuration}
                                </span>
                              )}
                            </div>
                            <div className="p-2">
                              <p className="text-xs font-semibold text-white truncate tabular-nums group-hover:text-[#42c2e6]">
                                {partItem.title}
                              </p>
                              <p className="text-[10px] text-zinc-400 truncate mt-0.5 tabular-nums">
                                {partCode ? `${partCode} · ` : ''}
                                {partItem.genre} · {partItem.year}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}
        </>
      )}

      {/* Classic Controls Chrome (Live TV & Music Videos) */}
      {!isMini && !isCinematic && canWatch && !hasExternalStream && !isGuideOnlyLiveTv && (
        <div
          className={`absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t from-black/90 via-black/55 to-transparent pt-10 pb-2 px-2.5 sm:px-4 transition-opacity duration-200 ${
            controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {/* Seek Bar with Buffered & Site-Orange Progress */}
          {!isLiveTv || activeDuration > 0 ? (
            <div
              ref={seekBarRef}
              onPointerDown={handleSeekPointerDown}
              onPointerMove={handleSeekPointerMove}
              onPointerUp={handleSeekPointerUp}
              onPointerLeave={() => {
                if (!isScrubbing) setHoverTime(null);
              }}
              role="slider"
              aria-label="Seek video"
              aria-valuemin={0}
              aria-valuemax={Math.round(activeDuration)}
              aria-valuenow={Math.round(activeTime)}
              tabIndex={0}
              className="relative w-full py-2.5 cursor-pointer group/seek touch-none"
            >
              {hoverTime !== null && activeDuration > 0 && (
                <div
                  className="absolute -top-6 -translate-x-1/2 px-2 py-0.5 rounded bg-black/90 border border-white/15 text-[11px] font-medium text-white tabular-nums pointer-events-none whitespace-nowrap"
                  style={{ left: `${Math.min(96, Math.max(4, hoverPercent))}%` }}
                >
                  {formatPlaybackClock(hoverTime)}
                </div>
              )}

              <div className="relative w-full h-1 group-hover/seek:h-1.5 transition-[height] rounded-full bg-white/25">
                <div
                  className="absolute inset-y-0 left-0 rounded-full bg-white/45 pointer-events-none"
                  style={{ width: `${bufferedPercent}%` }}
                />
                <div
                  className="absolute inset-y-0 left-0 rounded-full bg-[#0077c1] pointer-events-none"
                  style={{ width: `${playedPercent}%` }}
                />
                <div
                  className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-[#0077c1] shadow-md transition-transform pointer-events-none ${
                    isScrubbing ? 'scale-110' : 'scale-0 group-hover/seek:scale-100'
                  }`}
                  style={{ left: `${playedPercent}%` }}
                />
              </div>
            </div>
          ) : (
            <div className="w-full py-2">
              <div className="w-full h-1 rounded-full bg-[#0077c1]" />
            </div>
          )}

          {/* Control Buttons Row */}
          <div className="relative flex items-center justify-between gap-2 text-white">
            {/* Left Controls */}
            <div className="flex items-center gap-0.5 sm:gap-1 min-w-0">
              <button
                type="button"
                onClick={togglePlayPause}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="min-w-[44px] min-h-[44px] rounded-lg hover:bg-white/10 flex items-center justify-center transition-colors shrink-0"
              >
                {isPlaying ? (
                  <Pause className="w-5 h-5 fill-current" />
                ) : (
                  <Play className="w-5 h-5 fill-current ml-0.5" />
                )}
              </button>

              {onNextUp && (
                <button
                  type="button"
                  onClick={onNextUp}
                  aria-label={nextUpTitle ? `Next: ${nextUpTitle}` : 'Next'}
                  title={nextUpTitle ? `Next: ${nextUpTitle}` : 'Next'}
                  className="min-w-[44px] min-h-[44px] rounded-lg hover:bg-white/10 flex items-center justify-center transition-colors shrink-0"
                >
                  <SkipForward className="w-4 h-4 fill-current" />
                </button>
              )}

              <div className="flex items-center group/vol shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setIsMuted((m) => !m);
                    wakeControls();
                  }}
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                  className="min-w-[44px] min-h-[44px] rounded-lg hover:bg-white/10 flex items-center justify-center transition-colors"
                >
                  {isMuted || volume === 0 ? (
                    <VolumeX className="w-5 h-5" />
                  ) : (
                    <Volume2 className="w-5 h-5" />
                  )}
                </button>
                <div className="hidden sm:flex items-center w-0 overflow-hidden group-hover/vol:w-20 focus-within:w-20 transition-[width] duration-200">
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={isMuted ? 0 : volume}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setVolume(v);
                      setIsMuted(v === 0);
                      wakeControls();
                    }}
                    aria-label="Volume"
                    className="w-16 h-1 ml-1 accent-[#0077c1] cursor-pointer"
                  />
                </div>
              </div>

              <span className="ml-1 text-xs text-white/95 tabular-nums whitespace-nowrap">
                {isLiveTv && activeDuration <= 0
                  ? 'Live'
                  : `${formatPlaybackClock(activeTime)} / ${formatPlaybackClock(activeDuration)}`}
              </span>
            </div>

            {/* Right Controls */}
            <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
              {pipSupported && (
                <button
                  type="button"
                  onClick={() => void handlePictureInPicture()}
                  aria-label="Picture-in-Picture"
                  title="Picture-in-Picture"
                  className="min-w-[44px] min-h-[44px] rounded-lg hover:bg-white/10 flex items-center justify-center transition-colors"
                >
                  <PictureInPicture2 className="w-4 h-4" />
                </button>
              )}

              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setIsSettingsOpen((o) => !o);
                    wakeControls();
                  }}
                  aria-label="Playback settings"
                  aria-expanded={isSettingsOpen}
                  className={`min-w-[44px] min-h-[44px] rounded-lg hover:bg-white/10 flex items-center justify-center transition-colors ${
                    isSettingsOpen ? 'text-[#42c2e6]' : ''
                  }`}
                >
                  <Settings
                    className={`w-4 h-4 transition-transform duration-200 ${
                      isSettingsOpen ? 'rotate-45' : ''
                    }`}
                  />
                </button>

                {isSettingsOpen && (
                  <div className="absolute bottom-12 right-0 w-60 rounded-xl bg-[#121216]/95 backdrop-blur-md border border-white/15 p-3 shadow-2xl space-y-3 z-40">
                    <div>
                      <p className="text-[11px] font-semibold text-zinc-400 mb-1.5">
                        Playback Speed
                      </p>
                      <div className="grid grid-cols-3 gap-1">
                        {PLAYBACK_SPEEDS.map((rate) => (
                          <button
                            key={rate}
                            type="button"
                            onClick={() => {
                              setPlaybackRate(rate);
                              setIsSettingsOpen(false);
                            }}
                            className={`h-9 rounded-lg text-xs font-medium tabular-nums transition-colors ${
                              playbackRate === rate
                                ? 'bg-[#0077c1] text-white'
                                : 'bg-white/5 text-zinc-200 hover:bg-white/15'
                            }`}
                          >
                            {rate === 1 ? 'Normal' : `${rate}x`}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-white/10">
                      <div className="flex items-center justify-between text-[11px] mb-1.5">
                        <span className="font-semibold text-zinc-400">Quality</span>
                        <span className="text-[#42c2e6] font-medium tabular-nums">
                          {activeQualityLabel}
                        </span>
                      </div>
                      {hlsLevels.length > 0 ? (
                        <div className="space-y-1 max-h-36 overflow-y-auto">
                          <button
                            type="button"
                            onClick={() => handleSelectHlsQuality(-1)}
                            className={`w-full h-9 px-2.5 rounded-lg text-xs flex items-center justify-between transition-colors ${
                              selectedHlsLevel === -1
                                ? 'bg-white/15 text-white font-semibold'
                                : 'text-zinc-200 hover:bg-white/10'
                            }`}
                          >
                            <span>Auto</span>
                            {selectedHlsLevel === -1 && <Check className="w-3.5 h-3.5 text-[#42c2e6]" />}
                          </button>
                          {hlsLevels.map((lvl) => (
                            <button
                              key={lvl.index}
                              type="button"
                              onClick={() => handleSelectHlsQuality(lvl.index)}
                              className={`w-full h-9 px-2.5 rounded-lg text-xs flex items-center justify-between tabular-nums transition-colors ${
                                selectedHlsLevel === lvl.index
                                  ? 'bg-white/15 text-white font-semibold'
                                  : 'text-zinc-200 hover:bg-white/10'
                              }`}
                            >
                              <span>{lvl.label}</span>
                              {selectedHlsLevel === lvl.index && (
                                <Check className="w-3.5 h-3.5 text-[#42c2e6]" />
                              )}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-zinc-200 flex items-center justify-between py-1">
                          <span>Source stream</span>
                          <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {!isFullscreen && (
                <button
                  type="button"
                  onClick={() => {
                    onToggleTheater();
                    wakeControls();
                  }}
                  aria-label={isTheater ? 'Default view' : 'Theater mode'}
                  title={isTheater ? 'Default view (T)' : 'Theater mode (T)'}
                  className={`hidden md:flex min-w-[44px] min-h-[44px] rounded-lg hover:bg-white/10 items-center justify-center transition-colors ${
                    isTheater ? 'text-[#42c2e6]' : ''
                  }`}
                >
                  <RectangleHorizontal className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={handleFullscreen}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
                className="min-w-[44px] min-h-[44px] rounded-lg hover:bg-white/10 flex items-center justify-center transition-colors"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
