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
  Maximize,
  Minimize,
  Maximize2,
  Minimize2,
  RectangleHorizontal,
  PictureInPicture2,
  Lock,
  RotateCcw,
  ChevronRight,
  ChevronDown,
  Check,
  Forward,
  Bookmark,
  Download,
  MoreHorizontal,
  ListVideo,
  Film,
  X,
  Cast,
  Captions,
  ThumbsUp,
  ThumbsDown,
  MessageSquareText,
  Send,
  Trash2,
  AlertCircle,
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

type PlayerReaction = 'like' | 'dislike' | null;

interface PlayerComment {
  id: string;
  author: string;
  text: string;
  timestampSec: number;
  createdAt: number;
}

const REACTIONS_STORAGE_KEY = 'calmaleng-player-reactions-v1';
const COMMENTS_STORAGE_KEY = 'calmaleng-player-comments-v1';
const CAPTIONS_STORAGE_KEY = 'calmaleng-player-cc-v1';

function readStoredReaction(itemId: string): PlayerReaction {
  if (typeof window === 'undefined' || !itemId) return null;
  try {
    const raw = window.localStorage.getItem(REACTIONS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, PlayerReaction>;
    const val = parsed?.[itemId];
    return val === 'like' || val === 'dislike' ? val : null;
  } catch {
    return null;
  }
}

function writeStoredReaction(itemId: string, reaction: PlayerReaction): void {
  if (typeof window === 'undefined' || !itemId) return;
  try {
    const raw = window.localStorage.getItem(REACTIONS_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, PlayerReaction>) : {};
    if (reaction === null) {
      delete parsed[itemId];
    } else {
      parsed[itemId] = reaction;
    }
    window.localStorage.setItem(REACTIONS_STORAGE_KEY, JSON.stringify(parsed));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function readStoredComments(itemId: string): PlayerComment[] {
  if (typeof window === 'undefined' || !itemId) return [];
  try {
    const raw = window.localStorage.getItem(COMMENTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Record<string, PlayerComment[]>;
    const list = parsed?.[itemId];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function writeStoredComments(itemId: string, comments: PlayerComment[]): void {
  if (typeof window === 'undefined' || !itemId) return;
  try {
    const raw = window.localStorage.getItem(COMMENTS_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, PlayerComment[]>) : {};
    parsed[itemId] = comments.slice(0, 50);
    window.localStorage.setItem(COMMENTS_STORAGE_KEY, JSON.stringify(parsed));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function readStoredCaptionsPref(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(CAPTIONS_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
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
  moreVideosItems?: CatalogItem[];
  onSelectUpNextItem?: (item: CatalogItem) => void;
  unlockedMovies?: string[];
  resolvedDurations?: Record<string, string>;
  layoutVariant?: PlayerLayoutVariant;
  viewerName?: string;
  resolvedStreamUrl: string;
  hasDirectVideo: boolean;
  hasHlsStream: boolean;
  hasExternalStream: boolean;
  isResolvingStream?: boolean;
  needsLiveChannelResolution: boolean;
  resolvedLiveEmbedUrl: string | null;
  isResolvingLive: boolean;
  streamError: string | null;
  onStreamError: (msg: string | null) => void;
  streamRetryNonce: number;
  onRetryStream: () => void;
  onUseBackupPlayer?: () => void;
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

const PREVIEW_DURATION_SEC = 90;
const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

function toEmbedUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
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
    if (host === 'drive.google.com' || host === 'drive.usercontent.google.com') {
      const fileMatch = /\/file\/d\/([a-zA-Z0-9_-]+)/.exec(parsed.pathname);
      const id = fileMatch?.[1] || parsed.searchParams.get('id');
      if (id) {
        return `https://drive.google.com/file/d/${encodeURIComponent(id)}/preview`;
      }
    }
    if (host.includes('dailymotion.com')) {
      const match = /\/video\/([a-zA-Z0-9]+)/.exec(parsed.pathname);
      if (match?.[1]) {
        return `https://www.dailymotion.com/embed/video/${encodeURIComponent(match[1])}?autoplay=1`;
      }
    }
    if (host === 'dai.ly') {
      const vid = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (vid) return `https://www.dailymotion.com/embed/video/${encodeURIComponent(vid)}?autoplay=1`;
    }
    if (host === 'ok.ru' || host === 'www.ok.ru' || host === 'm.ok.ru') {
      const match = /\/video(?:embed)?\/(\d+)/.exec(parsed.pathname);
      if (match?.[1]) {
        return `https://ok.ru/videoembed/${match[1]}?autoplay=1`;
      }
    }
    if (host === 'archive.org' || host === 'www.archive.org') {
      const match = /\/details\/([^/?#]+)/.exec(parsed.pathname);
      if (match?.[1]) {
        return `https://archive.org/embed/${encodeURIComponent(match[1])}`;
      }
    }
    if (host.includes('loom.com') && parsed.pathname.startsWith('/share/')) {
      const id = parsed.pathname.replace(/^\/share\//, '').split('/')[0];
      if (id) return `https://www.loom.com/embed/${encodeURIComponent(id)}`;
    }
    if (host === 'streamable.com' || host === 'www.streamable.com') {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (id && id !== 'e') return `https://streamable.com/e/${encodeURIComponent(id)}?autoplay=1`;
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
  moreVideosItems = [],
  onSelectUpNextItem,
  unlockedMovies = [],
  resolvedDurations,
  layoutVariant = 'cinematic',
  viewerName = 'Viewer',
  resolvedStreamUrl,
  hasDirectVideo,
  hasHlsStream,
  hasExternalStream,
  isResolvingStream = false,
  needsLiveChannelResolution,
  resolvedLiveEmbedUrl,
  isResolvingLive,
  streamError,
  onStreamError,
  streamRetryNonce,
  onRetryStream,
  onUseBackupPlayer,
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
  const [queueDrawerTab, setQueueDrawerTab] = useState<'none' | 'more-videos' | 'queue' | 'comments'>('none');
  const [autoplayEnabled, setAutoplayEnabled] = useState(true);
  const [captionsEnabled, setCaptionsEnabled] = useState(() => readStoredCaptionsPref());
  const [reaction, setReaction] = useState<PlayerReaction>(() => readStoredReaction(item.id));
  const [comments, setComments] = useState<PlayerComment[]>(() => readStoredComments(item.id));
  const [commentDraft, setCommentDraft] = useState('');
  const [hudNotice, setHudNotice] = useState<string | null>(null);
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
  const [didExpireWhileOpen, setDidExpireWhileOpen] = useState(false);
  const [watermarkCorner, setWatermarkCorner] = useState<'top-left' | 'top-right' | 'bottom-left'>(
    'top-right'
  );
  const watermarkCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const watermarkScoresRef = useRef<Record<'top-left' | 'top-right' | 'bottom-left', number>>({
    'top-left': 0,
    'top-right': 0,
    'bottom-left': 0,
  });
  const watermarkCorsBlockedRef = useRef(false);
  const watermarkSampleCountRef = useRef(0);
  const prevCanWatchRef = useRef<{ itemId: string; canWatch: boolean }>({
    itemId: item.id,
    canWatch,
  });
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

  const hideTimerRef = useRef<number | null>(null);
  const lastTouchTapRef = useRef<{ time: number; zone: 'left' | 'center' | 'right' } | null>(null);
  const singleTapTimerRef = useRef<number | null>(null);
  const skipTimerRef = useRef<number | null>(null);
  const shareTimerRef = useRef<number | null>(null);
  const hudNoticeTimerRef = useRef<number | null>(null);

  const isCinematic = layoutVariant !== 'classic';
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
    setReaction(readStoredReaction(item.id));
    setComments(readStoredComments(item.id));
    setCommentDraft('');
    setHudNotice(null);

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

  const showHudNoticeRef = useRef<(message: string) => void>(() => undefined);

  // Shared Live TV-style autoplay helper for all direct <video> & HLS playback
  const attemptVideoPlay = useCallback(
    (video: HTMLVideoElement, opts?: { surfaceErrors?: boolean }) => {
      const playPromise = video.play();
      if (!playPromise || typeof playPromise.catch !== 'function') return;
      void playPromise.catch((err: unknown) => {
        const name = err instanceof Error ? err.name : '';
        if (name === 'AbortError') return;
        if (name === 'NotAllowedError' && !video.muted) {
          video.muted = true;
          setIsMuted(true);
          showHudNoticeRef.current('Muted autoplay — tap volume to unmute');
          void video.play().catch((retryErr: unknown) => {
            const retryName = retryErr instanceof Error ? retryErr.name : '';
            if (retryName === 'AbortError' || retryName === 'NotAllowedError') return;
            if (opts?.surfaceErrors) {
              setIsBuffering(false);
              onStreamErrorRef.current(
                retryErr instanceof Error && retryErr.message
                  ? retryErr.message
                  : 'Unable to start video playback.'
              );
            }
          });
          return;
        }
        if (opts?.surfaceErrors && name !== 'NotAllowedError') {
          setIsBuffering(false);
          onStreamErrorRef.current(
            err instanceof Error && err.message ? err.message : 'Unable to start video playback.'
          );
        }
      });
    },
    []
  );

  // Respond to external Watch / Play / Pause triggers (Action button, Mini-player button, Episode switch)
  useEffect(() => {
    if (playTrigger === 0) return;
    if (!canWatch) return;
    const video = videoRef.current;
    if ((hasDirectVideo || hasHlsStream) && video && resolvedStreamUrl) {
      if (isPlaying) {
        attemptVideoPlay(video, { surfaceErrors: true });
      } else {
        video.pause();
      }
    }
  }, [playTrigger, isPlaying, canWatch, hasDirectVideo, hasHlsStream, resolvedStreamUrl, attemptVideoPlay]);

  // Sync volume/rate and start playback as soon as a direct or proxied stream URL finishes resolving
  useEffect(() => {
    if (!canWatch || !hasDirectVideo || hasHlsStream || !resolvedStreamUrl) return;
    const video = videoRef.current;
    if (!video) return;
    video.muted = isMuted;
    video.volume = isMuted ? 0 : volume;
    video.playbackRate = playbackRate;
    if (isPlaying && video.paused) {
      attemptVideoPlay(video, { surfaceErrors: true });
    }
  }, [canWatch, hasDirectVideo, hasHlsStream, resolvedStreamUrl, attemptVideoPlay]);

  // Pause and lock immediately if pass expires or is revoked
  useEffect(() => {
    const prev = prevCanWatchRef.current;
    const expiredSameItem = prev.itemId === item.id && prev.canWatch && !canWatch;
    prevCanWatchRef.current = { itemId: item.id, canWatch };

    if (canWatch) {
      setDidExpireWhileOpen(false);
      return;
    }

    if (expiredSameItem) {
      setDidExpireWhileOpen(true);
    } else if (prev.itemId !== item.id) {
      setDidExpireWhileOpen(false);
    }

    videoRef.current?.pause();
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    setIsBuffering(false);
    setUpNextCountdown(null);
    setIsSettingsOpen(false);
    setIsMoreOpen(false);
    setQueueDrawerTab('none');
    setShowControls(true);
    if (document.pictureInPictureElement) {
      void document.exitPictureInPicture().catch(() => undefined);
    }
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    }
    onPlayingChange(false);
  }, [canWatch, item.id, onPlayingChange]);

  // Reset auto-watermark corner analysis whenever the playing source changes
  useEffect(() => {
    watermarkScoresRef.current = { 'top-left': 0, 'top-right': 0, 'bottom-left': 0 };
    watermarkCorsBlockedRef.current = false;
    watermarkSampleCountRef.current = 0;
    setWatermarkCorner(isLiveTv ? 'top-right' : 'top-right');
  }, [item.id, resolvedStreamUrl, isLiveTv]);

  // Automatically detect fixed movie/Live TV logos in video corners and move Wanluomovies logo to the clearest open corner
  useEffect(() => {
    if (isMini || !canWatch || !isPlaying || isGuideOnlyLiveTv) return;
    if (hasExternalStream || (!hasDirectVideo && !hasHlsStream)) return;
    if (typeof document === 'undefined' || typeof window === 'undefined') return;

    const SAMPLE_W = 64;
    const SAMPLE_H = 36;
    if (!watermarkCanvasRef.current) {
      const c = document.createElement('canvas');
      c.width = SAMPLE_W;
      c.height = SAMPLE_H;
      watermarkCanvasRef.current = c;
    }

    const measureCornerClutter = (
      pixels: Uint8ClampedArray,
      x0: number,
      y0: number,
      x1: number,
      y1: number
    ): number => {
      let edgeSum = 0;
      let brightSum = 0;
      let count = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * SAMPLE_W + x) * 4;
          const lum = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
          const rightI = (y * SAMPLE_W + (x + 1)) * 4;
          const downI = ((y + 1) * SAMPLE_W + x) * 4;
          const lumR = 0.299 * pixels[rightI] + 0.587 * pixels[rightI + 1] + 0.114 * pixels[rightI + 2];
          const lumD = 0.299 * pixels[downI] + 0.587 * pixels[downI + 1] + 0.114 * pixels[downI + 2];
          const edge = Math.abs(lum - lumR) + Math.abs(lum - lumD);
          edgeSum += edge;
          if (lum > 185) brightSum += 1;
          count += 1;
        }
      }
      if (count === 0) return 0;
      return edgeSum / count + (brightSum / count) * 28;
    };

    const sampleCorners = () => {
      if (watermarkCorsBlockedRef.current) return;
      const video = videoRef.current;
      const canvas = watermarkCanvasRef.current;
      if (!video || !canvas || video.readyState < 2 || video.paused) return;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      let pixels: Uint8ClampedArray;
      try {
        ctx.drawImage(video, 0, 0, SAMPLE_W, SAMPLE_H);
        pixels = ctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H).data;
      } catch {
        // Cross-origin video without CORS headers: stop pixel sampling cleanly
        watermarkCorsBlockedRef.current = true;
        return;
      }

      const rawScores = {
        'top-left': measureCornerClutter(pixels, 1, 1, 17, 12),
        'top-right': measureCornerClutter(pixels, 46, 1, 62, 12),
        'bottom-left': measureCornerClutter(pixels, 1, 23, 17, 34),
      };

      const prev = watermarkScoresRef.current;
      const isFirst = watermarkSampleCountRef.current === 0;
      watermarkSampleCountRef.current += 1;
      const alpha = isFirst ? 1 : 0.35;
      const next = {
        'top-left': prev['top-left'] * (1 - alpha) + rawScores['top-left'] * alpha,
        'top-right': prev['top-right'] * (1 - alpha) + rawScores['top-right'] * alpha,
        'bottom-left': prev['bottom-left'] * (1 - alpha) + rawScores['bottom-left'] * alpha,
      };
      watermarkScoresRef.current = next;

      // Penalize top-left if a Live TV or Pass Active badge can occupy it
      const candidates: Array<'top-left' | 'top-right' | 'bottom-left'> = [
        'top-right',
        'top-left',
        'bottom-left',
      ];
      const effectiveScore = (corner: 'top-left' | 'top-right' | 'bottom-left') =>
        corner === 'top-left' && isLiveTv ? next[corner] + 1000 : next[corner];

      let best = candidates[0];
      for (const c of candidates) {
        if (effectiveScore(c) < effectiveScore(best)) best = c;
      }

      setWatermarkCorner((current) => {
        if (current === best) return current;
        const currScore = effectiveScore(current);
        const bestScore = effectiveScore(best);
        // Switch smoothly when the current corner is noticeably busier (hysteresis prevents jitter)
        if (isFirst || currScore >= 1000 || bestScore < currScore * 0.72 - 3) {
          return best;
        }
        return current;
      });
    };

    const initialTimer = window.setTimeout(sampleCorners, 900);
    const intervalId = window.setInterval(sampleCorners, 3500);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
    };
  }, [isMini, canWatch, isPlaying, isGuideOnlyLiveTv, hasExternalStream, hasDirectVideo, hasHlsStream, isLiveTv, item.id, resolvedStreamUrl]);

  const onStreamErrorRef = useRef(onStreamError);
  useEffect(() => {
    onStreamErrorRef.current = onStreamError;
  }, [onStreamError]);

  // Attach hls.js or native HLS playback when stream is an .m3u8 live feed
  useEffect(() => {
    if (!canWatch || !hasHlsStream) return;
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
  }, [canWatch, hasHlsStream, resolvedStreamUrl, streamRetryNonce]);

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
      if (hudNoticeTimerRef.current) window.clearTimeout(hudNoticeTimerRef.current);
    };
  }, []);

  const showHudNotice = useCallback((message: string) => {
    setHudNotice(message);
    if (hudNoticeTimerRef.current) window.clearTimeout(hudNoticeTimerRef.current);
    hudNoticeTimerRef.current = window.setTimeout(() => {
      setHudNotice(null);
    }, 1800);
  }, []);
  showHudNoticeRef.current = showHudNotice;

  // Keep native video textTracks synced with CC toggle
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !video.textTracks) return;
    for (let i = 0; i < video.textTracks.length; i += 1) {
      video.textTracks[i].mode = captionsEnabled ? 'showing' : 'hidden';
    }
  }, [captionsEnabled, resolvedStreamUrl]);

  const togglePlayPause = useCallback(() => {
    if (!canWatch) {
      onRequireSubscribe();
      return;
    }
    setUpNextCountdown(null);
    const video = videoRef.current;
    if ((hasDirectVideo || hasHlsStream) && video) {
      if (video.paused) {
        attemptVideoPlay(video, { surfaceErrors: true });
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
  }, [canWatch, onRequireSubscribe, hasDirectVideo, hasHlsStream, isPlaying, onPlayingChange, wakeControls, attemptVideoPlay]);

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
      showHudNotice(next ? 'Autoplay is on' : 'Autoplay is off');
      return next;
    });
    wakeControls();
  }, [wakeControls, showHudNotice]);

  const handleToggleCaptions = useCallback(() => {
    wakeControls();
    setCaptionsEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(CAPTIONS_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage error
      }
      const video = videoRef.current;
      const trackCount = video?.textTracks?.length ?? 0;
      if (video && trackCount > 0) {
        for (let i = 0; i < trackCount; i += 1) {
          video.textTracks[i].mode = next ? 'showing' : 'hidden';
        }
        showHudNotice(next ? 'Captions on' : 'Captions off');
      } else {
        showHudNotice(next ? 'Captions on · No embedded track' : 'Captions off');
      }
      return next;
    });
  }, [wakeControls, showHudNotice]);

  const handleToggleReaction = useCallback(
    (target: 'like' | 'dislike') => {
      wakeControls();
      setReaction((prev) => {
        const next: PlayerReaction = prev === target ? null : target;
        writeStoredReaction(item.id, next);
        if (next === 'like') showHudNotice('Added to liked videos');
        else if (next === 'dislike') showHudNotice('Feedback saved');
        return next;
      });
    },
    [item.id, wakeControls, showHudNotice]
  );

  const handleAddComment = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = commentDraft.trim();
      if (!trimmed) return;
      const entry: PlayerComment = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        author: viewerName.trim() || 'Viewer',
        text: trimmed.slice(0, 400),
        timestampSec: Math.max(0, Math.floor(activeTime)),
        createdAt: Date.now(),
      };
      setComments((prev) => {
        const next = [entry, ...prev];
        writeStoredComments(item.id, next);
        return next;
      });
      setCommentDraft('');
    },
    [commentDraft, viewerName, activeTime, item.id]
  );

  const handleDeleteComment = useCallback(
    (commentId: string) => {
      setComments((prev) => {
        const next = prev.filter((c) => c.id !== commentId);
        writeStoredComments(item.id, next);
        return next;
      });
    },
    [item.id]
  );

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
        showHudNotice('Link copied');
        if (shareTimerRef.current) window.clearTimeout(shareTimerRef.current);
        shareTimerRef.current = window.setTimeout(() => setShareCopied(false), 1800);
      }
    } catch {
      // Ignore clipboard permission errors
    }
  }, [item, currentEp, wakeControls, showHudNotice]);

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
    if (!video || !('pictureInPictureEnabled' in document)) return false;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
      return true;
    } catch {
      return false;
    }
  }, []);

  const handleCast = useCallback(async () => {
    wakeControls();
    const video = videoRef.current as (HTMLVideoElement & {
      remote?: { prompt?: () => Promise<void> };
    }) | null;
    if (video?.remote && typeof video.remote.prompt === 'function') {
      try {
        await video.remote.prompt();
        return;
      } catch {
        // Fall through to PiP or availability notice
      }
    }
    const openedPip = await handlePictureInPicture();
    if (openedPip) {
      showHudNotice('Picture-in-Picture active');
    } else {
      showHudNotice('Cast ready on supported devices');
    }
  }, [wakeControls, handlePictureInPicture, showHudNotice]);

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
        !hasHlsStream && !resolvedStreamUrl ? (
          <div className="w-full h-full bg-black" />
        ) : (
          <video
            key={hasHlsStream ? `hls:${resolvedStreamUrl}:${streamRetryNonce}` : `${activeVideoSrc}:${streamRetryNonce}`}
            ref={videoRef}
            src={hasHlsStream ? undefined : activeVideoSrc}
            playsInline
            autoPlay={isPlaying}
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
            onCanPlay={() => setIsBuffering(false)}
            onStalled={() => setIsBuffering(true)}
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
            onError={(e) => {
              setIsBuffering(false);
              if (hasHlsStream || !resolvedStreamUrl) return;
              const isProxied =
                resolvedStreamUrl.startsWith('/api/media/proxy-stream') ||
                resolvedStreamUrl.startsWith('/api/media/drive-mp4/');
              if (!isProxied && onDirectVideoErrorFallback?.()) {
                return;
              }
              const mediaErr = e.currentTarget.error;
              if (isProxied) {
                const probeUrl = activeVideoSrc;
                const canSwitchToTranscode =
                  !isUsingTranscode &&
                  !resolvedStreamUrl.includes('transcode=1') &&
                  (mediaErr?.code === MediaError.MEDIA_ERR_DECODE ||
                    mediaErr?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED);
                void fetch(probeUrl, {
                  method: 'GET',
                  headers: { Range: 'bytes=0-0' },
                })
                  .then(async (res) => {
                    if (!res.ok) {
                      const body = (await res.json().catch(() => ({}))) as { error?: string };
                      if (body.error) {
                        onStreamError(body.error);
                        return;
                      }
                      onStreamError(`Unable to load video stream (HTTP ${res.status}).`);
                      return;
                    }
                    await res.body?.cancel().catch(() => undefined);
                    if (canSwitchToTranscode) {
                      onStreamError(null);
                      setIsBuffering(true);
                      setTranscodeFallbackSource(`${resolvedStreamUrl}|${streamRetryNonce}`);
                      return;
                    }
                    onStreamError(
                      mediaErr?.code === MediaError.MEDIA_ERR_DECODE ||
                        mediaErr?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED
                        ? 'This video format or codec is not supported by your browser.'
                        : 'Unable to load video stream.'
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
                onStreamError('This video format is not supported by your browser. Try Download instead.');
              } else if (mediaErr?.code === MediaError.MEDIA_ERR_NETWORK) {
                onStreamError('Network error while loading the video stream. Please retry.');
              } else {
                onStreamError('Unable to load video stream.');
              }
            }}
            className={`w-full h-full ${isFullscreen ? 'object-contain' : 'object-cover'} bg-black`}
          />
        )
      ) : canWatch && hasExternalStream && (isPlaying || isLiveTv) ? (
        needsLiveChannelResolution && isResolvingLive ? (
          <div className="w-full h-full flex flex-col items-center justify-center bg-[#1f140c] text-center p-4">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-brand-bright border-t-transparent mb-2.5" />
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
                  onClick={onRetryStream}
                  className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-full bg-brand px-4 text-xs font-semibold text-brand-foreground hover:brightness-110"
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
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            referrerPolicy="no-referrer-when-downgrade"
            allowFullScreen
            onError={() => onStreamError('Unable to load the video player stream.')}
            className="block w-full h-full border-0 bg-black"
          />
        )
      ) : isGuideOnlyLiveTv ? (
        <div className="relative w-full h-full bg-[#1f140c] flex items-center justify-center overflow-hidden">
          <ResilientPosterImage
            src={item.poster}
            alt={item.title}
            className="absolute inset-0 w-full h-full object-cover opacity-25 blur-xl scale-110"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#1f140c]/95 via-[#1f140c]/70 to-[#1f140c]/80" />
          {!isMini && (
            <div className="relative z-10 flex items-center gap-4 px-5 py-4 max-w-lg mx-4 rounded-2xl bg-[#1f140c]/85 backdrop-blur-md border border-white/15 shadow-2xl">
              <div className="w-16 h-24 sm:w-20 sm:h-28 rounded-lg overflow-hidden bg-[#1f140c] border border-white/15 shrink-0 shadow-lg">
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

      {/* Status Badge (Live TV / Guide-only / Pass Active) */}
      {!isMini && (
        isLiveTv && (isGuideOnlyLiveTv || hasExternalStream || !canWatch) ? (
          <>
            <div
              className={`absolute top-3 left-3 z-20 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold uppercase tracking-wider text-white shadow transition-opacity duration-200 ${
                isGuideOnlyLiveTv
                  ? 'bg-[#332114]/95 border border-white/20 opacity-100'
                  : `bg-brand ${hasExternalStream || controlsVisible || !canWatch ? 'opacity-100' : 'opacity-0 pointer-events-none'}`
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
          !isLiveTv &&
          hasActiveTimedPass &&
          !hasFullCatalogPass &&
          (!isCinematic || !canWatch || hasExternalStream) && (
            <div
              className={`absolute top-3 left-3 z-20 px-2.5 py-1 rounded-md bg-black/75 border border-brand-bright/60 text-[11px] font-semibold text-white tabular-nums transition-opacity duration-200 ${
                controlsVisible || !canWatch ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              Pass Active · {formatPassRemaining(timedRemainingSeconds)} left
            </div>
          )
        )
      )}

      {/* Transient Frosted HUD Feedback Notice */}
      {!isMini && hudNotice && (
        <div className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 z-40 px-3.5 py-1.5 rounded-full bg-black/65 backdrop-blur-md border border-white/15 text-[11px] sm:text-xs font-medium text-white shadow-lg whitespace-nowrap">
          {hudNotice}
        </div>
      )}

      {!isMini && downloadError && (
        <div
          role="alert"
          className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 z-40 max-w-[90%] px-3.5 py-2 rounded-xl bg-rose-950/90 backdrop-blur-md border border-rose-400/35 text-[11px] sm:text-xs font-medium text-rose-100 shadow-lg text-center"
        >
          {downloadError}
        </div>
      )}

      {/* Auto-Separated Brand Watermark: moves automatically to the clearest open corner */}
      {!isMini && canWatch && isPlaying && !isGuideOnlyLiveTv && (() => {
        const topLeftOccupiedByBadge =
          (isLiveTv && hasExternalStream) ||
          (!isLiveTv &&
            hasActiveTimedPass &&
            !hasFullCatalogPass &&
            (!isCinematic || hasExternalStream) &&
            controlsVisible);
        const resolvedCorner: 'top-left' | 'top-right' | 'bottom-left' =
          watermarkCorner === 'top-left' && topLeftOccupiedByBadge
            ? 'top-right'
            : watermarkCorner;
        const posClass =
          resolvedCorner === 'top-right'
            ? `right-3 sm:right-5 ${
                controlsVisible && !hasExternalStream
                  ? 'top-14 sm:top-16 opacity-75'
                  : 'top-2.5 sm:top-3.5 opacity-90'
              }`
            : resolvedCorner === 'bottom-left'
            ? `left-3 sm:left-5 ${
                controlsVisible && !hasExternalStream
                  ? 'bottom-24 sm:bottom-28 opacity-75'
                  : 'bottom-4 sm:bottom-6 opacity-90'
              }`
            : `left-3 sm:left-5 ${
                controlsVisible && !hasExternalStream
                  ? 'top-14 sm:top-16 opacity-75'
                  : 'top-2.5 sm:top-3.5 opacity-90'
              }`;
        return (
          <img
            src="/assets/aistudio/file_000000005a3c820ea58926a6e3bcd782_76f4ad9d.png"
            alt=""
            aria-hidden="true"
            draggable={false}
            className={`pointer-events-none absolute z-20 h-11 w-11 sm:h-14 sm:w-14 object-contain mix-blend-screen drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)] select-none transition-all duration-500 ease-out ${posClass}`}
          />
        );
      })()}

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

      {/* Buffering / Stream Resolution Indicator */}
      {!isMini && canWatch && (isBuffering || (isResolvingStream && !resolvedStreamUrl)) && !streamError && (
        <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
          <div className="h-12 w-12 rounded-full bg-black/55 backdrop-blur-md border border-white/10 flex items-center justify-center shadow-lg">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-brand-bright border-t-transparent" />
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
        <div
          role="alert"
          className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/80 backdrop-blur-sm p-5 text-center"
        >
          <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-brand/20 border border-brand-bright/40 text-brand-bright">
            <AlertCircle className="w-5 h-5" aria-hidden="true" />
          </div>
          <p className="max-w-sm text-sm font-semibold text-white">{streamError}</p>
          <button
            type="button"
            onClick={onRetryStream}
            className="mt-3 inline-flex h-11 items-center gap-1.5 rounded-full bg-brand px-5 text-xs font-semibold text-brand-foreground hover:brightness-110"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Retry Stream</span>
          </button>
        </div>
      )}

      {/* Lock / Pass Gate Overlay */}
      {!isMini && !canWatch && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-5 text-center bg-black/70 backdrop-blur-sm">
          <div className="w-12 h-12 rounded-full bg-[#1f140c]/90 border border-brand-bright/60 text-brand-bright flex items-center justify-center mb-3 shadow-lg">
            <Lock className="w-5 h-5" aria-hidden="true" />
          </div>
          <p className="text-sm font-semibold text-white">
            {didExpireWhileOpen ? 'Subscription Expired' : 'Unlock to Watch'}
          </p>
          <p className="text-xs text-slate-300 mt-1 max-w-xs">
            {didExpireWhileOpen
              ? 'Your pass has ended and this title is now locked. Renew to continue watching.'
              : (() => {
                  const watchPlans = pricingPlans.filter((p) => p.accessType !== 'music-upload');
                  if (watchPlans.length === 0) {
                    return isVideoCatalogType(item.type)
                      ? 'Choose a pass to watch or download this title.'
                      : `Choose a pass to watch or download ${item.title}.`;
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
            className="mt-4 h-11 px-5 rounded-full bg-brand hover:brightness-110 text-brand-foreground text-xs font-bold shadow-lg shadow-black/30 transition-all active:scale-95"
          >
            {didExpireWhileOpen ? 'Renew Pass' : 'Choose Pass & Price'}
          </button>
        </div>
      )}

      {/* External Stream Ready-to-Play Overlay */}
      {!isMini && canWatch && hasExternalStream && !isPlaying && (
        <button
          type="button"
          onClick={togglePlayPause}
          aria-label="Play video"
          className="absolute inset-0 z-20 m-auto w-16 h-16 rounded-full bg-brand hover:brightness-110 text-brand-foreground flex items-center justify-center shadow-xl shadow-black/50 transition-transform active:scale-95"
        >
          <Play className="w-7 h-7 fill-current ml-0.5" />
        </button>
      )}

      {/* Up Next Countdown Overlay */}
      {!isMini && canWatch && upNextCountdown !== null && onNextUp && (
        <div className="absolute inset-0 z-30 bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center p-5 text-center space-y-3">
          <p className="text-xs font-medium text-slate-300 tabular-nums">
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
              className="h-11 px-5 rounded-full bg-brand hover:brightness-110 text-brand-foreground text-xs font-semibold inline-flex items-center gap-1.5"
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

      {/* Unified Liquid-Glass Watch Player HUD */}
      {!isMini && canWatch && !hasExternalStream && !isGuideOnlyLiveTv && (() => {
        const effectiveMoreVideos =
          moreVideosItems.length > 0
            ? moreVideosItems
            : movieParts.length > 1
            ? movieParts
            : upNextItems;
        const queueList =
          episodes.length > 0
            ? null
            : upNextItems.length > 0
            ? upNextItems
            : effectiveMoreVideos;

        return (
          <>
            {/* Top Overlay Bar: Minimize Chevron + Title/Subtitle | Autoplay + Cast + CC + Settings */}
            <div
              className={`absolute inset-x-0 top-0 z-30 bg-gradient-to-b from-black/75 via-black/30 to-transparent px-2.5 sm:px-5 pt-2 sm:pt-3.5 pb-8 flex items-center justify-between gap-2 transition-opacity duration-200 ${
                controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {/* Top-Left: Clean Minimize Chevron + Title & Subtitle */}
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
                    className="min-w-[40px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] rounded-full hover:bg-white/15 text-white flex items-center justify-center transition-colors shrink-0"
                  >
                    <ChevronDown className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.2]" />
                  </button>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs sm:text-[15px] font-semibold text-white truncate tabular-nums leading-tight drop-shadow-sm">
                    {cinematicTitle}
                  </p>
                  <p className="text-[11px] sm:text-xs text-white/75 truncate tabular-nums leading-tight mt-0.5 drop-shadow-sm">
                    {isLiveTv ? `Live TV · ${item.genre}` : cinematicSubtitle}
                  </p>
                </div>
              </div>

              {/* Top-Right: Cast, CC, Settings (unified Live TV player style) */}
              <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0">

                <button
                  type="button"
                  onClick={() => void handleCast()}
                  aria-label="Cast or Picture-in-Picture"
                  title="Cast / Picture-in-Picture"
                  className="min-w-[40px] sm:min-w-[44px] min-h-[44px] rounded-full hover:bg-white/15 text-white flex items-center justify-center transition-colors"
                >
                  <Cast className="w-[18px] h-[18px] sm:w-5 sm:h-5" />
                </button>

                <button
                  type="button"
                  onClick={handleToggleCaptions}
                  aria-label={captionsEnabled ? 'Turn off captions' : 'Turn on captions'}
                  aria-pressed={captionsEnabled}
                  title={captionsEnabled ? 'Captions on' : 'Captions off'}
                  className="relative min-w-[40px] sm:min-w-[44px] min-h-[44px] rounded-full hover:bg-white/15 text-white flex items-center justify-center transition-colors"
                >
                  <Captions className="w-[19px] h-[19px] sm:w-[22px] sm:h-[22px]" />
                  {captionsEnabled && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-2 left-1/2 -translate-x-1/2 w-4 h-[2.5px] rounded-full bg-brand-bright"
                    />
                  )}
                </button>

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
                    title="Settings"
                    className="min-w-[40px] sm:min-w-[44px] min-h-[44px] rounded-full hover:bg-white/15 text-white flex items-center justify-center transition-colors"
                  >
                    <Settings
                      className={`w-[18px] h-[18px] sm:w-5 sm:h-5 transition-transform duration-200 ${
                        isSettingsOpen ? 'rotate-45' : ''
                      }`}
                    />
                  </button>

                  {isSettingsOpen && (
                    <div className="absolute top-12 right-0 w-64 rounded-2xl bg-[#121216]/92 backdrop-blur-xl border border-white/15 p-3.5 shadow-2xl space-y-3 z-40">
                      {/* Quick Volume & Mute inside Settings */}
                      <div className="flex items-center gap-2 pb-2.5 border-b border-white/10">
                        <button
                          type="button"
                          onClick={() => {
                            setIsMuted((m) => !m);
                            wakeControls();
                          }}
                          aria-label={isMuted || volume === 0 ? 'Unmute' : 'Mute'}
                          className="min-w-[36px] min-h-[36px] rounded-full hover:bg-white/10 text-white flex items-center justify-center shrink-0"
                        >
                          {isMuted || volume === 0 ? (
                            <VolumeX className="w-4 h-4 text-slate-300" />
                          ) : (
                            <Volume2 className="w-4 h-4 text-white" />
                          )}
                        </button>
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
                          className="flex-1 h-1 accent-[var(--brand)] cursor-pointer"
                        />
                        <span className="text-[11px] text-slate-300 tabular-nums w-8 text-right">
                          {Math.round((isMuted ? 0 : volume) * 100)}%
                        </span>
                      </div>

                      <div className="pt-2 border-t border-white/10">
                        <div className="flex items-center justify-between text-[11px] mb-1.5">
                          <span className="font-semibold text-slate-400">Quality</span>
                          <span className="text-brand-bright font-medium tabular-nums">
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
                              {selectedHlsLevel === -1 && (
                                <Check className="w-3.5 h-3.5 text-brand-bright" />
                              )}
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
                                  <Check className="w-3.5 h-3.5 text-brand-bright" />
                                )}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-zinc-200 flex items-center justify-between py-1">
                            <span>Source stream ({activeQualityLabel})</span>
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Center Frosted Glass Transport Cluster: Previous, Play/Pause, Next */}
            {upNextCountdown === null && !streamError && !isBuffering && !(isResolvingStream && !resolvedStreamUrl) && queueDrawerTab === 'none' && (
              <div
                className={`absolute inset-0 z-20 flex items-center justify-center gap-7 sm:gap-12 pointer-events-none transition-opacity duration-200 ${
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
                  className={`min-w-[44px] min-h-[44px] w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-black/20 hover:bg-black/45 backdrop-blur-[2px] text-white flex items-center justify-center drop-shadow-[0_2px_8px_rgba(0,0,0,0.65)] transition-all active:scale-95 ${
                    controlsVisible ? 'pointer-events-auto' : 'pointer-events-none'
                  }`}
                >
                  <SkipBack className="w-5 h-5 sm:w-6 sm:h-6 fill-current" />
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    togglePlayPause();
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className={`min-w-[52px] min-h-[52px] w-13 h-13 sm:w-14 sm:h-14 rounded-full bg-black/20 hover:bg-black/45 backdrop-blur-[2px] text-white flex items-center justify-center drop-shadow-[0_2px_10px_rgba(0,0,0,0.7)] transition-all active:scale-95 ${
                    controlsVisible ? 'pointer-events-auto' : 'pointer-events-none'
                  }`}
                >
                  {isPlaying ? (
                    <Pause className="w-7 h-7 sm:w-8 sm:h-8 fill-current" />
                  ) : (
                    <Play className="w-7 h-7 sm:w-8 sm:h-8 fill-current ml-0.5" />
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
                  className={`min-w-[44px] min-h-[44px] w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-black/20 hover:bg-black/45 backdrop-blur-[2px] text-white flex items-center justify-center drop-shadow-[0_2px_8px_rgba(0,0,0,0.65)] transition-all active:scale-95 ${
                    controlsVisible ? 'pointer-events-auto' : 'pointer-events-none'
                  }`}
                >
                  <SkipForward className="w-5 h-5 sm:w-6 sm:h-6 fill-current" />
                </button>
              </div>
            )}

            {/* Bottom Controls Zone: Time Pill + Fullscreen | Orange Seek Bar | Frosted Action Capsules */}
            <div
              className={`absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t from-black/85 via-black/45 to-transparent pt-8 pb-2.5 sm:pb-3.5 px-2.5 sm:px-5 transition-opacity duration-200 ${
                controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {/* Row 1: Translucent Time Pill & Circular Frosted Fullscreen Button */}
              <div className="flex items-center justify-between gap-2 mb-1">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/45 backdrop-blur-md text-[11px] sm:text-xs font-medium text-white tabular-nums whitespace-nowrap">
                  {isLiveTv && activeDuration <= 0 ? (
                    <>
                      <span className="h-1.5 w-1.5 rounded-full bg-brand-bright animate-pulse" />
                      <span>LIVE</span>
                    </>
                  ) : (
                    <span>
                      {formatPlaybackClock(activeTime)} / {formatPlaybackClock(activeDuration)}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleFullscreen}
                  aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                  title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
                  className="min-w-[40px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] rounded-full bg-black/40 hover:bg-black/55 backdrop-blur-md text-white flex items-center justify-center transition-all active:scale-95"
                >
                  {isFullscreen ? (
                    <Minimize className="w-[18px] h-[18px] sm:w-5 sm:h-5 stroke-[2.2]" />
                  ) : (
                    <Maximize className="w-[18px] h-[18px] sm:w-5 sm:h-5 stroke-[2.2]" />
                  )}
                </button>
              </div>

              {/* Row 2: Wanluomovies Orange Seek Bar */}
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
                  className="relative w-full py-2 cursor-pointer group/seek touch-none"
                >
                  {hoverTime !== null && activeDuration > 0 && (
                    <div
                      className="absolute -top-6 -translate-x-1/2 px-2 py-0.5 rounded-md bg-black/85 backdrop-blur-md border border-white/15 text-[11px] font-medium text-white tabular-nums pointer-events-none whitespace-nowrap"
                      style={{ left: `${Math.min(96, Math.max(4, hoverPercent))}%` }}
                    >
                      {formatPlaybackClock(hoverTime)}
                    </div>
                  )}

                  <div className="relative w-full h-1 group-hover/seek:h-1.5 transition-[height] rounded-full bg-white/30">
                    <div
                      className="absolute inset-y-0 left-0 rounded-full bg-white/50 pointer-events-none"
                      style={{ width: `${bufferedPercent}%` }}
                    />
                    <div
                      className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[var(--brand-ink)] via-[var(--brand)] to-[var(--brand-secondary)] pointer-events-none"
                      style={{ width: `${playedPercent}%` }}
                    />
                    <div
                      className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-brand-bright shadow-[0_0_10px_rgba(251,146,60,0.85)] transition-transform pointer-events-none ${
                        isScrubbing ? 'scale-125' : 'scale-100'
                      }`}
                      style={{ left: `${playedPercent}%` }}
                    />
                  </div>
                </div>
              ) : (
                <div className="w-full py-2">
                  <div className="w-full h-1 rounded-full bg-gradient-to-r from-[var(--brand-ink)] via-[var(--brand)] to-[var(--brand-secondary)]" />
                </div>
              )}

              {/* Row 3: Bottom Frosted Action Capsules */}
              <div className="flex items-center justify-between gap-2 pt-1">
                {/* Bottom-Left Frosted 6-Action Pill: Like, Dislike, Comments, Share, Save, More */}
                <div className="relative inline-flex items-center rounded-full bg-black/40 backdrop-blur-md border border-white/15 px-0.5 sm:px-1.5 shadow-lg">
                  <button
                    type="button"
                    onClick={() => handleToggleReaction('like')}
                    aria-label={reaction === 'like' ? 'Remove like' : 'Like video'}
                    aria-pressed={reaction === 'like'}
                    title={reaction === 'like' ? 'Liked' : 'Like'}
                    className="min-w-[36px] sm:min-w-[42px] min-h-[40px] sm:min-h-[44px] rounded-full hover:bg-white/15 text-white flex items-center justify-center transition-colors"
                  >
                    <ThumbsUp
                      className={`w-4 h-4 sm:w-[18px] sm:h-[18px] ${
                        reaction === 'like' ? 'fill-white text-white' : 'text-white'
                      }`}
                    />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleToggleReaction('dislike')}
                    aria-label={reaction === 'dislike' ? 'Remove dislike' : 'Dislike video'}
                    aria-pressed={reaction === 'dislike'}
                    title={reaction === 'dislike' ? 'Disliked' : 'Dislike'}
                    className="min-w-[36px] sm:min-w-[42px] min-h-[40px] sm:min-h-[44px] rounded-full hover:bg-white/15 text-white flex items-center justify-center transition-colors"
                  >
                    <ThumbsDown
                      className={`w-4 h-4 sm:w-[18px] sm:h-[18px] ${
                        reaction === 'dislike' ? 'fill-white text-white' : 'text-white'
                      }`}
                    />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsSettingsOpen(false);
                      setIsMoreOpen(false);
                      setQueueDrawerTab((prev) => (prev === 'comments' ? 'none' : 'comments'));
                      wakeControls();
                    }}
                    aria-label={`Comments (${comments.length})`}
                    aria-expanded={queueDrawerTab === 'comments'}
                    title="Comments"
                    className={`relative min-w-[36px] sm:min-w-[42px] min-h-[40px] sm:min-h-[44px] rounded-full hover:bg-white/15 flex items-center justify-center transition-colors ${
                      queueDrawerTab === 'comments' ? 'bg-white/20 text-white' : 'text-white'
                    }`}
                  >
                    <MessageSquareText className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                    {comments.length > 0 && (
                      <span
                        aria-hidden="true"
                        className="absolute top-2 right-1.5 w-1.5 h-1.5 rounded-full bg-brand-bright"
                      />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleShare()}
                    aria-label={shareCopied ? 'Link copied' : 'Share'}
                    title={shareCopied ? 'Link copied' : 'Share'}
                    className="min-w-[36px] sm:min-w-[42px] min-h-[40px] sm:min-h-[44px] rounded-full hover:bg-white/15 text-white flex items-center justify-center transition-colors"
                  >
                    {shareCopied ? (
                      <Check className="w-4 h-4 sm:w-[18px] sm:h-[18px] text-emerald-400" />
                    ) : (
                      <Forward className="w-4 h-4 sm:w-[19px] sm:h-[19px]" />
                    )}
                  </button>

                  {onToggleWatchlist && (
                    <button
                      type="button"
                      onClick={() => {
                        onToggleWatchlist();
                        showHudNotice(isInWatchlist ? 'Removed from My List' : 'Saved to My List');
                        wakeControls();
                      }}
                      aria-label={isInWatchlist ? 'Remove from My List' : 'Save to My List'}
                      aria-pressed={isInWatchlist}
                      title={isInWatchlist ? 'Saved in My List' : 'Save to My List'}
                      className="min-w-[36px] sm:min-w-[42px] min-h-[40px] sm:min-h-[44px] rounded-full hover:bg-white/15 text-white flex items-center justify-center transition-colors"
                    >
                      <Bookmark
                        className={`w-4 h-4 sm:w-[18px] sm:h-[18px] ${
                          isInWatchlist ? 'fill-white text-white' : 'text-white'
                        }`}
                      />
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
                      className={`min-w-[36px] sm:min-w-[42px] min-h-[40px] sm:min-h-[44px] rounded-full hover:bg-white/15 flex items-center justify-center transition-colors ${
                        isMoreOpen ? 'bg-white/20 text-white' : 'text-white'
                      }`}
                    >
                      <MoreHorizontal className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                    </button>

                    {isMoreOpen && (
                      <div className="absolute bottom-12 left-0 w-56 rounded-2xl bg-[#121216]/94 backdrop-blur-xl border border-white/15 p-2 shadow-2xl z-40 space-y-1">
                        {/* Volume / Mute Control */}
                        <div className="flex items-center gap-2 px-2 py-1.5 border-b border-white/10">
                          <button
                            type="button"
                            onClick={() => {
                              setIsMuted((m) => !m);
                              wakeControls();
                            }}
                            aria-label={isMuted || volume === 0 ? 'Unmute' : 'Mute'}
                            className="w-8 h-8 rounded-full hover:bg-white/10 text-white flex items-center justify-center shrink-0"
                          >
                            {isMuted || volume === 0 ? (
                              <VolumeX className="w-4 h-4 text-slate-300" />
                            ) : (
                              <Volume2 className="w-4 h-4 text-white" />
                            )}
                          </button>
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
                            className="flex-1 h-1 accent-[var(--brand)] cursor-pointer"
                          />
                        </div>

                        {onDownload && !isLiveTv && (
                          <button
                            type="button"
                            onClick={() => {
                              onDownload();
                              setIsMoreOpen(false);
                              wakeControls();
                            }}
                            disabled={isPreparingDownload}
                            className="w-full min-h-[40px] px-3 rounded-xl text-xs text-white hover:bg-white/10 flex items-center justify-between transition-colors disabled:opacity-70"
                          >
                            <span>
                              {!canDownload
                                ? 'Unlock Download'
                                : isPreparingDownload
                                ? 'Preparing…'
                                : isDownloaded
                                ? 'Downloaded'
                                : 'Download Video'}
                            </span>
                            {!canDownload ? (
                              <Lock className="w-3.5 h-3.5 text-brand-bright" />
                            ) : isDownloaded && !isPreparingDownload ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Download className="w-3.5 h-3.5 text-slate-300" />
                            )}
                          </button>
                        )}

                        {!isFullscreen && (
                          <button
                            type="button"
                            onClick={() => {
                              onToggleTheater();
                              setIsMoreOpen(false);
                              wakeControls();
                            }}
                            className="w-full min-h-[40px] px-3 rounded-xl text-xs text-white hover:bg-white/10 flex items-center justify-between transition-colors"
                          >
                            <span>{isTheater ? 'Default View' : 'Theater Mode'}</span>
                            <RectangleHorizontal className="w-3.5 h-3.5 text-slate-300" />
                          </button>
                        )}

                        {pipSupported && (
                          <button
                            type="button"
                            onClick={() => {
                              void handlePictureInPicture();
                              setIsMoreOpen(false);
                              wakeControls();
                            }}
                            className="w-full min-h-[40px] px-3 rounded-xl text-xs text-white hover:bg-white/10 flex items-center justify-between transition-colors"
                          >
                            <span>Picture-in-Picture</span>
                            <PictureInPicture2 className="w-3.5 h-3.5 text-slate-300" />
                          </button>
                        )}

                        {!isLiveTv && (
                          <button
                            type="button"
                            onClick={() => {
                              seekTo(0);
                              setIsMoreOpen(false);
                            }}
                            className="w-full min-h-[40px] px-3 rounded-xl text-xs text-white hover:bg-white/10 flex items-center justify-between transition-colors"
                          >
                            <span>Restart</span>
                            <RotateCcw className="w-3.5 h-3.5 text-slate-300" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Bottom-Right Frosted Pills: "More videos" + Circular Queue Button */}
                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setIsSettingsOpen(false);
                      setIsMoreOpen(false);
                      setQueueDrawerTab((prev) => (prev === 'more-videos' ? 'none' : 'more-videos'));
                      wakeControls();
                    }}
                    aria-expanded={queueDrawerTab === 'more-videos'}
                    className={`min-h-[40px] sm:min-h-[44px] px-2.5 sm:px-4 rounded-full backdrop-blur-md border text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 shadow-lg transition-colors ${
                      queueDrawerTab === 'more-videos'
                        ? 'bg-white/25 border-white/40 text-white'
                        : 'bg-black/40 hover:bg-black/60 border-white/15 text-white'
                    }`}
                  >
                    <span className="hidden min-[400px]:inline">More videos</span>
                    <span
                      className="w-6 h-4 rounded-[5px] border-[1.5px] border-current relative inline-block shrink-0"
                      aria-hidden="true"
                    >
                      <span className="absolute -top-[4px] left-1 right-1 h-[1.5px] rounded-full bg-current/75" />
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsSettingsOpen(false);
                      setIsMoreOpen(false);
                      setQueueDrawerTab((prev) => (prev === 'queue' ? 'none' : 'queue'));
                      wakeControls();
                    }}
                    aria-label="Playlist and queue"
                    aria-expanded={queueDrawerTab === 'queue'}
                    title="Episodes & Queue"
                    className={`min-w-[40px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] rounded-full backdrop-blur-md border flex items-center justify-center shrink-0 shadow-lg transition-colors ${
                      queueDrawerTab === 'queue'
                        ? 'bg-white/25 border-white/40 text-white'
                        : 'bg-black/40 hover:bg-black/60 border-white/15 text-white'
                    }`}
                  >
                    <ListVideo className="w-[18px] h-[18px] sm:w-5 sm:h-5" />
                  </button>
                </div>
              </div>
            </div>

            {/* In-Player Frosted Overlay Sheets: Comments | More Videos | Queue */}
            {queueDrawerTab !== 'none' && (
              <div
                className="absolute inset-0 z-40 bg-black/78 backdrop-blur-xl flex flex-col p-3 sm:p-5 text-white"
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/15 shrink-0">
                  <div className="flex items-center gap-1.5 overflow-x-auto">
                    <button
                      type="button"
                      onClick={() => setQueueDrawerTab('more-videos')}
                      className={`min-h-[36px] px-3 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                        queueDrawerTab === 'more-videos'
                          ? 'bg-white text-slate-950'
                          : 'bg-white/10 text-zinc-200 hover:bg-white/20'
                      }`}
                    >
                      More videos ({effectiveMoreVideos.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setQueueDrawerTab('queue')}
                      className={`min-h-[36px] px-3 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                        queueDrawerTab === 'queue'
                          ? 'bg-white text-slate-950'
                          : 'bg-white/10 text-zinc-200 hover:bg-white/20'
                      }`}
                    >
                      {episodes.length > 0
                        ? `Queue (${episodes.length})`
                        : `Queue (${queueList?.length ?? 0})`}
                    </button>
                    <button
                      type="button"
                      onClick={() => setQueueDrawerTab('comments')}
                      className={`min-h-[36px] px-3 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                        queueDrawerTab === 'comments'
                          ? 'bg-white text-slate-950'
                          : 'bg-white/10 text-zinc-200 hover:bg-white/20'
                      }`}
                    >
                      Comments ({comments.length})
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setQueueDrawerTab('none')}
                    aria-label="Close panel"
                    className="min-w-[40px] min-h-[40px] rounded-full hover:bg-white/15 flex items-center justify-center transition-colors shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {queueDrawerTab === 'comments' ? (
                  <div className="flex-1 min-h-0 flex flex-col pt-3">
                    <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
                      {comments.length === 0 ? (
                        <div className="py-8 text-center">
                          <p className="text-xs font-medium text-slate-300">No comments yet</p>
                          <p className="text-[11px] text-slate-400 mt-1">
                            Add a note or reaction for {item.title}.
                          </p>
                        </div>
                      ) : (
                        comments.map((entry) => (
                          <div
                            key={entry.id}
                            className="rounded-xl bg-white/8 border border-white/10 p-2.5 flex items-start justify-between gap-2"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 text-[11px] text-slate-300">
                                <span className="font-semibold text-white truncate">
                                  {entry.author}
                                </span>
                                {!isLiveTv && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      seekTo(entry.timestampSec);
                                      setQueueDrawerTab('none');
                                    }}
                                    className="text-brand-bright hover:underline tabular-nums shrink-0"
                                  >
                                    {formatPlaybackClock(entry.timestampSec)}
                                  </button>
                                )}
                              </div>
                              <p className="text-xs text-zinc-100 mt-1 break-words leading-relaxed">
                                {entry.text}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleDeleteComment(entry.id)}
                              aria-label="Delete comment"
                              className="min-w-[32px] min-h-[32px] rounded-full hover:bg-white/10 text-slate-400 hover:text-white flex items-center justify-center shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>

                    <form
                      onSubmit={handleAddComment}
                      className="pt-2.5 mt-2 border-t border-white/15 flex items-center gap-2 shrink-0"
                    >
                      <input
                        type="text"
                        value={commentDraft}
                        onChange={(e) => setCommentDraft(e.target.value)}
                        placeholder="Add a comment..."
                        maxLength={400}
                        className="flex-1 min-w-0 h-10 px-3.5 rounded-full bg-white/10 border border-white/15 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-white/40"
                      />
                      <button
                        type="submit"
                        disabled={!commentDraft.trim()}
                        aria-label="Post comment"
                        className="h-10 px-4 rounded-full bg-brand hover:brightness-110 disabled:opacity-40 text-brand-foreground text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Post</span>
                      </button>
                    </form>
                  </div>
                ) : queueDrawerTab === 'queue' && episodes.length > 0 ? (
                  <div className="flex-1 overflow-y-auto pt-3 pr-1">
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
                                ? 'bg-brand/25 border-brand text-white'
                                : 'bg-white/8 border-white/10 text-zinc-200 hover:bg-white/15'
                            }`}
                          >
                            <div className="min-w-0 flex items-center gap-2">
                              <Play
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  isCurrent ? 'text-brand-bright fill-current' : 'text-slate-400'
                                }`}
                              />
                              <span className="text-xs font-semibold truncate tabular-nums">
                                {`P${ep.number}${ep.title ? ` · ${ep.title}` : ''}`}
                              </span>
                            </div>
                            {ep.duration && (
                              <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                                {ep.duration}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="flex-1 overflow-y-auto pt-3 pr-1">
                    {(() => {
                      const drawerList =
                        queueDrawerTab === 'queue' ? queueList ?? [] : effectiveMoreVideos;
                      if (drawerList.length === 0) {
                        return (
                          <p className="text-xs text-slate-400 text-center py-8">
                            No additional videos available right now.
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
                                    ? 'bg-brand/25 border-brand'
                                    : 'bg-white/8 hover:bg-white/15 border-white/10'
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
                                    <span className="absolute top-1.5 left-1.5 w-5 h-5 rounded-full bg-black/75 text-brand-bright flex items-center justify-center">
                                      <Lock className="w-2.5 h-2.5" />
                                    </span>
                                  )}
                                  {isCurrentPart && (
                                    <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-brand text-[10px] font-bold text-brand-foreground">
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
                                  <p className="text-xs font-semibold text-white truncate tabular-nums group-hover:text-brand-bright">
                                    {partItem.title}
                                  </p>
                                  <p className="text-[10px] text-slate-400 truncate mt-0.5 tabular-nums">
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
                )}
              </div>
            )}
          </>
        );
      })()}
    </div>
  );
}
