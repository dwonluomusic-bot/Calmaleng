import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  X,
  Play,
  Pause,
  Plus,
  Check,
  Volume2,
  VolumeX,
  Maximize2,
  Lock,
  Download,
  RotateCcw,
  Music,
  Trash2,
} from 'lucide-react';
import { CatalogItem } from '../data/catalog';
import { type User } from 'firebase/auth';
import { PricingPlan, sanitizeMediaUrl, UgandaPlanId } from '../services/firestoreService';
import { getDisplayDuration } from '../hooks/useResolvedDurations';
import {
  formatMediaDuration,
  formatPlaybackClock,
  isGenericDurationLabel,
  probeMediaDurationFromUrl,
} from '../utils/mediaDuration';

interface DetailModalProps {
  item: CatalogItem | null;
  user: User | null;
  isAdmin?: boolean;
  hasFullCatalogPass: boolean;
  hasActiveTimedPass: boolean;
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

const PREVIEW_DURATION_SEC = 90;

function formatTime(seconds: number): string {
  return formatPlaybackClock(seconds);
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
  onClose,
}: DetailModalProps) {
  const isLiveTv = item?.type === 'live-tv';
  const isMusic = item?.type === 'music';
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

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [progress, setProgress] = useState(12);
  const [quality, setQuality] = useState<'1080p' | '720p' | '480p'>('1080p');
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

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setIsPlaying(item?.type === 'live-tv');
    setProgress(12);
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
    if (!item) return;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = item.poster;
    img.onload = () => {
      imgRef.current = img;
    };
  }, [item]);

  // Enforce: stop playback immediately if watch access expires or becomes inactive
  useEffect(() => {
    if (!canWatch) {
      setIsPlaying(false);
      videoRef.current?.pause();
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

  const currentEpForStream = item?.episodes?.find((ep) => ep.number === activeEpisode);
  const rawAudioUrl = isMusic
    ? sanitizeMediaUrl(item?.streamUrl) || sanitizeMediaUrl(item?.downloadUrl)
    : '';
  const driveAudioId = isMusic ? getGoogleDriveFileId(rawAudioUrl) : null;
  const resolvedAudioUrl = driveAudioId
    ? `https://drive.google.com/uc?export=download&id=${encodeURIComponent(driveAudioId)}`
    : rawAudioUrl;
  const resolvedStreamUrl = isMusic
    ? ''
    : sanitizeMediaUrl(currentEpForStream?.streamUrl) ||
      sanitizeMediaUrl(item?.streamUrl) ||
      (isDirectVideoFile(sanitizeMediaUrl(currentEpForStream?.downloadUrl))
        ? sanitizeMediaUrl(currentEpForStream?.downloadUrl)
        : '') ||
      (isDirectVideoFile(sanitizeMediaUrl(item?.downloadUrl))
        ? sanitizeMediaUrl(item?.downloadUrl)
        : '');
  const hasHlsStream = Boolean(!isMusic && resolvedStreamUrl && isHlsStream(resolvedStreamUrl));
  const hasDirectVideo = Boolean(!isMusic && resolvedStreamUrl && isDirectVideoFile(resolvedStreamUrl));
  const hasExternalStream = Boolean(!isMusic && resolvedStreamUrl && !hasDirectVideo && !hasHlsStream);
  const needsLiveChannelResolution = Boolean(
    hasExternalStream && isYouTubeChannelLiveUrl(resolvedStreamUrl)
  );

  // Probe real media duration even before playback starts or when locked
  useEffect(() => {
    if (!item || isLiveTv) return;
    const targetUrl = isMusic ? resolvedAudioUrl : resolvedStreamUrl;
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
  }, [item, isLiveTv, isMusic, resolvedAudioUrl, resolvedStreamUrl, currentEpForStream, onResolvedDuration]);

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

  // Attach hls.js or native HLS playback when stream is an .m3u8 live feed
  useEffect(() => {
    if (!canWatch || !hasHlsStream) return;
    const video = videoRef.current;
    if (!video) return;

    setStreamError(null);
    let hls: Hls | null = null;

    if (Hls.isSupported()) {
      hls = new Hls({
        enableWorker: true,
        lowLatencyMode: true,
        backBufferLength: 30,
      });
      hls.loadSource(resolvedStreamUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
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
          setStreamError('Live stream signal is currently unavailable.');
        }
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = resolvedStreamUrl;
      void video.play().catch(() => undefined);
    } else {
      setStreamError('Your browser does not support HLS live playback.');
    }

    return () => {
      hls?.destroy();
    };
  }, [canWatch, hasHlsStream, resolvedStreamUrl, streamRetryNonce]);

  useEffect(() => {
    if (!isPlaying || !canWatch || isMusic || hasDirectVideo || hasHlsStream || hasExternalStream) return;
    const timer = window.setInterval(() => {
      setProgress((prev) => (prev >= 100 ? 0 : prev + 0.4));
    }, 200);
    return () => window.clearInterval(timer);
  }, [isPlaying, canWatch, isMusic, hasDirectVideo, hasHlsStream, hasExternalStream]);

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

  useEffect(() => {
    if (!item) return;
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
          const t = progress / 100;
          const zoom = activePlay ? 1.04 + Math.sin(t * Math.PI) * 0.08 : 1.02;
          const panX = activePlay ? Math.sin(t * Math.PI * 2) * 14 : 0;
          const panY = activePlay ? Math.cos(t * Math.PI * 2) * 10 : 0;

          const fgScale = Math.min((w * 0.96) / img.naturalWidth, (h * 0.96) / img.naturalHeight) * zoom;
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
  }, [item, isPlaying, canWatch, progress]);

  if (!item) return null;

  const currentEp = item.episodes?.find((ep) => ep.number === activeEpisode);
  const currentSeconds = (progress / 100) * PREVIEW_DURATION_SEC;
  const displayDuration =
    (liveMediaDurationSec ? formatMediaDuration(liveMediaDurationSec) : '') ||
    getDisplayDuration(item, resolvedDurations);

  const resolvedDownloadUrl = isMusic
    ? sanitizeMediaUrl(item.downloadUrl) || sanitizeMediaUrl(item.streamUrl)
    : sanitizeMediaUrl(currentEp?.downloadUrl) ||
      sanitizeMediaUrl(item.downloadUrl) ||
      (isDirectVideoFile(resolvedStreamUrl) ? resolvedStreamUrl : '');

  const handlePlayAttempt = () => {
    if (!canWatch) {
      setGateNotice('watch');
      onRequireSubscribe(item);
      return;
    }
    if (isMusic && audioRef.current) {
      if (audioRef.current.paused) {
        void audioRef.current.play().catch(() => undefined);
        setIsPlaying(true);
      } else {
        audioRef.current.pause();
        setIsPlaying(false);
      }
      return;
    }
    if ((hasDirectVideo || hasHlsStream) && videoRef.current) {
      if (videoRef.current.paused) {
        void videoRef.current.play().catch(() => undefined);
        setIsPlaying(true);
      } else {
        videoRef.current.pause();
        setIsPlaying(false);
      }
      return;
    }
    setIsPlaying((p) => !p);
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
    let downloadExt = isMusic ? '.mp3' : '';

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
      setGateNotice('watch');
      onRequireSubscribe(item);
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

  const handleFullscreen = () => {
    if (!canWatch) {
      onRequireSubscribe(item);
      return;
    }
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void el.requestFullscreen().catch(() => undefined);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-md p-0 sm:p-4 md:p-6 overflow-y-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="detail-modal-title"
    >
      <div
        className="w-full max-w-2xl max-h-[94dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-[#131a26] border border-[#242e42] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Media Stage */}
        {isMusic ? (
          <div className="relative w-full bg-[#0d131d] overflow-hidden border-b border-[#242e42]">
            <img
              src={item.poster}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-25 blur-2xl scale-110 pointer-events-none"
            />
            <div className="relative z-10 p-5 sm:p-6 pt-12 sm:pt-12 flex flex-col gap-5 bg-gradient-to-b from-black/40 to-[#131a26]/95">
              <div className="absolute top-3 left-3 z-20 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#123027] border border-[#00e2a1]/40 text-[11px] font-semibold text-[#00e2a1]">
                <Music className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Audio Only · Free Listen &amp; Download</span>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close details"
                className="absolute top-3 right-3 z-20 w-11 h-11 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center transition-colors"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex flex-col sm:flex-row items-center sm:items-end gap-4 sm:gap-5 pt-2">
                <div className="w-40 h-40 sm:w-44 sm:h-44 rounded-xl overflow-hidden bg-[#0b1018] border border-white/10 shadow-2xl shrink-0">
                  <img
                    src={item.poster}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                </div>
                <div className="min-w-0 flex-1 text-center sm:text-left space-y-1">
                  <p className="text-xs font-semibold text-[#00e2a1]">
                    {item.artist || item.cast[0] || 'Artist'}
                  </p>
                  <h2
                    id="detail-modal-title"
                    className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight break-words"
                  >
                    {item.title}
                  </h2>
                  <p className="text-xs text-[#8e98ad] tabular-nums">
                    {item.year} · {displayDuration || 'Audio'}
                  </p>
                </div>
              </div>

              {resolvedAudioUrl ? (
                <div className="rounded-xl bg-[#0b1018]/85 border border-[#242e42] p-3">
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
                  {streamError && (
                    <p className="mt-2 text-xs text-[#fb7185]">{streamError}</p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-[#fb7185]">No audio file URL attached to this song.</p>
              )}
            </div>
          </div>
        ) : (
          <div ref={stageRef} className="relative w-full aspect-video bg-black overflow-hidden group">
            {canWatch && (hasDirectVideo || hasHlsStream) ? (
              <>
                <video
                  ref={videoRef}
                  src={hasHlsStream ? undefined : resolvedStreamUrl}
                  controls
                  playsInline
                  autoPlay
                  onLoadedMetadata={(e) => {
                    const dur = e.currentTarget.duration;
                    if (!isLiveTv && Number.isFinite(dur) && dur > 0) {
                      if (item.type === 'series' && currentEp) {
                        const formatted = formatMediaDuration(dur);
                        if (formatted) {
                          setLiveEpisodeDurations((prev) => ({
                            ...prev,
                            [currentEp.number]: formatted,
                          }));
                        }
                      } else {
                        setLiveMediaDurationSec(dur);
                      }
                      onResolvedDuration?.(item.id, resolvedStreamUrl, dur);
                    }
                  }}
                  onPlay={() => {
                    setStreamError(null);
                    setIsPlaying(true);
                  }}
                  onPause={() => setIsPlaying(false)}
                  onError={() => {
                    if (!hasHlsStream) setStreamError('Unable to load video stream.');
                  }}
                  className="w-full h-full object-contain bg-black"
                />
                {streamError && (
                  <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-black/80 p-5 text-center">
                    <p className="text-sm font-semibold text-white">{streamError}</p>
                    <button
                      type="button"
                      onClick={() => setStreamRetryNonce((n) => n + 1)}
                      className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-full bg-[#fb954d] px-4 text-xs font-semibold text-white hover:bg-[#fca364]"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Retry Live Stream</span>
                    </button>
                  </div>
                )}
              </>
            ) : canWatch && hasExternalStream && isPlaying ? (
              needsLiveChannelResolution && isResolvingLive ? (
                <div className="w-full h-full flex flex-col items-center justify-center bg-[#090d14] text-center p-5">
                  <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#fb954d] border-t-transparent mb-3" />
                  <p className="text-xs font-medium text-[#b7c0d1]">
                    Tuning into {item.title} live broadcast…
                  </p>
                </div>
              ) : needsLiveChannelResolution && !resolvedLiveEmbedUrl ? (
                <div className="w-full h-full flex flex-col items-center justify-center bg-[#090d14] text-center p-5">
                  <p className="text-sm font-semibold text-white">
                    {streamError || 'Live broadcast is currently unavailable.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setStreamRetryNonce((n) => n + 1)}
                    className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-full bg-[#fb954d] px-4 text-xs font-semibold text-white hover:bg-[#fca364]"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Retry Live Stream</span>
                  </button>
                </div>
              ) : (
                <iframe
                  src={
                    needsLiveChannelResolution && resolvedLiveEmbedUrl
                      ? resolvedLiveEmbedUrl
                      : toEmbedUrl(resolvedStreamUrl)
                  }
                  title={item.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="w-full h-full border-0 bg-black"
                />
              )
            ) : (
              <>
                <img
                  src={item.poster}
                  alt={item.title}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover opacity-35 blur-md scale-105"
                />
                <canvas
                  ref={canvasRef}
                  width={640}
                  height={360}
                  className={`relative w-full h-full object-cover ${!canWatch ? 'brightness-50' : ''}`}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#131a26] via-black/30 to-black/50 pointer-events-none" />
              </>
            )}

            {isLiveTv ? (
              <div className="absolute top-3 left-3 z-20 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-600/90 text-[11px] font-bold uppercase tracking-wider text-white shadow">
                <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                Free Live TV
              </div>
            ) : (
              hasActiveTimedPass &&
              !hasFullCatalogPass && (
                <div className="absolute top-3 left-3 z-20 px-3 py-1 rounded-full bg-black/75 border border-[#fb954d]/50 text-[11px] font-semibold text-white tabular-nums">
                  Pass Active · {formatPassRemaining(timedRemainingSeconds)} left
                </div>
              )
            )}

            {/* Close Button */}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close details"
              className="absolute top-3 right-3 z-20 w-11 h-11 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center transition-colors"
            >
              <X className="w-5 h-5" />
            </button>

            {!canWatch ? (
              /* Subscription & Login Gate Overlay */
              <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center">
                <div className="w-12 h-12 rounded-full bg-[#131a26]/90 border border-[#fb954d]/50 text-[#fb954d] flex items-center justify-center mb-3 shadow-lg">
                  <Lock className="w-5 h-5" aria-hidden="true" />
                </div>
                <p className="text-sm font-semibold text-white">
                  Unlock to Watch &amp; Download
                </p>
                <p className="text-xs text-[#b7c0d1] mt-1 max-w-xs">
                  {(() => {
                    const watchPlans = pricingPlans.filter((p) => p.accessType !== 'music-upload');
                    if (watchPlans.length === 0) {
                      return `Choose a pass to watch and download ${item.title}.`;
                    }
                    const summary = watchPlans
                      .slice(0, 4)
                      .map((p) => `${p.label} (${p.priceUgx.toLocaleString()} UGX)`)
                      .join(' · ');
                    return summary;
                  })()}
                </p>
                <button
                  type="button"
                  onClick={() => onRequireSubscribe(item)}
                  className="mt-4 h-11 px-5 rounded-full bg-gradient-to-b from-yellow-400 to-amber-500 hover:from-yellow-300 hover:to-amber-400 text-gray-950 text-xs font-semibold shadow-lg shadow-yellow-500/25 transition-transform active:scale-95"
                >
                  Choose Pass &amp; Price
                </button>
              </div>
            ) : hasDirectVideo || hasHlsStream || (hasExternalStream && isPlaying) ? null : (
              <>
                {/* Center Play / Pause Trigger */}
                <button
                  type="button"
                  onClick={handlePlayAttempt}
                  aria-label={isPlaying ? 'Pause stream' : 'Play stream'}
                  className="absolute inset-0 m-auto w-14 h-14 rounded-full bg-[#fb954d] hover:bg-[#fca364] text-white flex items-center justify-center shadow-lg shadow-[#fb954d]/30 transition-transform active:scale-95"
                >
                  {isPlaying ? (
                    <Pause className="w-6 h-6 fill-current" />
                  ) : (
                    <Play className="w-6 h-6 fill-current ml-0.5" />
                  )}
                </button>

                {!hasExternalStream && (
                  /* Player Controls Bar for fallback preview */
                  <div className="absolute bottom-0 inset-x-0 px-4 py-3 flex flex-col gap-2">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={0.4}
                      value={progress}
                      onChange={(e) => setProgress(Number(e.target.value))}
                      aria-label="Seek playback position"
                      className="w-full h-1 accent-[#fb954d] cursor-pointer"
                    />
                    <div className="flex items-center justify-between text-xs text-slate-300">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={handlePlayAttempt}
                          className="hover:text-white transition-colors font-medium"
                        >
                          {isPlaying ? 'Pause' : 'Play'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsMuted((m) => !m)}
                          aria-label={isMuted ? 'Unmute' : 'Mute'}
                          className="hover:text-white transition-colors"
                        >
                          {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                        </button>
                        <span className="tabular-nums text-[#94a3b8]">
                          {formatTime(currentSeconds)} / {formatTime(PREVIEW_DURATION_SEC)}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setQuality((q) =>
                              q === '1080p' ? '720p' : q === '720p' ? '480p' : '1080p'
                            )
                          }
                          className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[11px] font-medium tabular-nums transition-colors"
                        >
                          {quality}
                        </button>
                        <button
                          type="button"
                          onClick={handleFullscreen}
                          aria-label="Toggle fullscreen"
                          className="p-1 text-slate-300 hover:text-white transition-colors"
                        >
                          <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Metadata & Actions */}
        <div className="p-5 sm:p-6 space-y-5">
          <div className="flex flex-col gap-4">
            {!isMusic && (
              <div>
                <h2
                  id="detail-modal-title"
                  className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight"
                >
                  {item.title}
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#8e98ad] mt-1.5">
                  <span className="tabular-nums">{item.year}</span>
                  <span aria-hidden="true">·</span>
                  <span className="capitalize">{item.type === 'live-tv' ? 'Live TV' : item.type}</span>
                  <span aria-hidden="true">·</span>
                  <span>{item.genre}</span>
                  {displayDuration ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{displayDuration}</span>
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

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handlePlayAttempt}
                className={`h-11 px-5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-all active:scale-95 ${
                  canWatch
                    ? isMusic
                      ? 'bg-gradient-to-b from-[#00e2a1] to-[#00c48c] text-[#06120d]'
                      : 'bg-gradient-to-b from-[#fb954d] to-[#fa8a40] hover:from-[#fca161] hover:to-[#fb954d] text-white'
                    : 'bg-[#1b2333] border border-[#2f3541] text-[#9aa5ba] hover:border-[#fb954d]/60 hover:text-white'
                }`}
              >
                {!canWatch ? (
                  <Lock className="w-3.5 h-3.5 text-[#fb954d]" />
                ) : isMusic && isPlaying ? (
                  <Pause className="w-3.5 h-3.5 fill-current" />
                ) : (
                  <Play className="w-3.5 h-3.5 fill-current" />
                )}
                <span>
                  {isMusic
                    ? isPlaying
                      ? 'Pause Song'
                      : 'Listen Free'
                    : item.type === 'series'
                    ? `Watch Ep ${activeEpisode}`
                    : item.type === 'live-tv'
                    ? 'Watch Live'
                    : 'Watch Now'}
                </span>
              </button>

              {item.type !== 'live-tv' && (
                <button
                  type="button"
                  onClick={handleDownloadAttempt}
                  disabled={downloadPct !== null || (isMusic && !resolvedDownloadUrl)}
                  className={`h-11 px-4 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                    !canDownload
                      ? 'bg-[#171f2e] border-[#2c364a] text-[#9aa5ba] hover:border-[#fb954d]/60 hover:text-white'
                      : isMusic
                      ? 'bg-[#171f2e] border-[#00e2a1]/40 text-white hover:bg-[#1e283b]'
                      : isDownloaded
                      ? 'bg-[#162721] border-[#2a5440] text-[#6ee7b7]'
                      : 'bg-[#171f2e] border-[#2c364a] text-white hover:bg-[#1e283b]'
                  }`}
                >
                  {!canDownload ? (
                    <Lock className="w-3.5 h-3.5 text-[#fb954d]" />
                  ) : !isMusic && isDownloaded ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Download className="w-3.5 h-3.5 text-[#00e2a1]" />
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
                className={`h-11 px-4 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                  isInWatchlist
                    ? 'bg-[#1c283d] border-[#8b93f8] text-[#8b93f8]'
                    : 'bg-[#171f2e] border-[#2c364a] text-white hover:bg-[#1e283b]'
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

              {canDeleteMusic && (
                confirmDeleteMusic ? (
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
                      className="h-11 px-4 rounded-full bg-[#dc2626] hover:bg-[#ef4444] text-white text-xs font-semibold"
                    >
                      {isDeletingMusic ? 'Deleting…' : 'Confirm Delete'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteMusic(false)}
                      className="h-11 px-3 rounded-full bg-[#1a2436] text-[#b7c0d1] text-xs font-medium"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteMusic(true)}
                    className="h-11 px-4 rounded-full bg-[#25171c] hover:bg-[#3a1f26] border border-[#59262f] text-[#fca5a5] text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Delete Song</span>
                  </button>
                )
              )}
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
          </div>

          {!isMusic && (
            <p className="text-sm leading-relaxed text-[#b7c0d1]">{item.synopsis}</p>
          )}

          <div className="text-xs text-[#7c869a]">
            <span className="text-[#9aa5ba] font-medium">
              {isMusic ? 'Artist: ' : 'Cast: '}
            </span>
            {isMusic ? item.artist || item.cast[0] || 'Artist' : item.cast.join(', ')}
          </div>

          {item.episodes && item.episodes.length > 0 && (
            <div className="pt-4 border-t border-[#202838] space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">Episodes</h3>
                {currentEp && (
                  <span className="text-xs text-[#7c869a] tabular-nums">
                    Episode {currentEp.number}
                    {(() => {
                      const epDur =
                        liveEpisodeDurations[currentEp.number] ||
                        (!isGenericDurationLabel(currentEp.duration) ? currentEp.duration : '');
                      return epDur ? ` · ${epDur}` : '';
                    })()}
                  </span>
                )}
              </div>
              <div className="space-y-2">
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
                        setProgress(0);
                        setIsPlaying(true);
                      }}
                      className={`w-full text-left p-3 rounded-xl border transition-colors flex items-start justify-between gap-3 ${
                        selected
                          ? 'bg-[#1a2436] border-[#8b93f8]/60'
                          : 'bg-[#0f1622] border-[#1f2838] hover:border-[#2e3a52]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate flex items-center gap-1.5">
                          {!canWatch && (
                            <Lock className="w-3 h-3 text-[#fb954d] shrink-0" aria-hidden="true" />
                          )}
                          <span>
                            {ep.number}. {ep.title}
                          </span>
                        </p>
                        <p className="text-[11px] text-[#7c869a] mt-0.5 line-clamp-1">
                          {ep.synopsis}
                        </p>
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
        </div>
      </div>
    </div>
  );
}
