import { useEffect, useRef, useState } from 'react';
import { Download, Maximize2, Pause, Play, Volume2, VolumeX, X } from 'lucide-react';
import { CatalogItem } from '../data/catalog';

interface DetailModalProps {
  item: CatalogItem | null;
  onClose: () => void;
}

function isDirectVideoFile(url: string): boolean {
  if (!url) return false;
  if (url.startsWith('/uploads/') || url.startsWith('/api/media/r2/')) return true;
  try {
    return /\.(mp4|webm|mov|m4v|ogg)$/i.test(decodeURIComponent(new URL(url).pathname));
  } catch {
    return false;
  }
}

function toEmbedUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (host.includes('youtube.com')) {
      const videoId = parsed.searchParams.get('v');
      if (videoId) return `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?autoplay=1`;
    }
    if (host === 'youtu.be') {
      const videoId = parsed.pathname.replace(/^\/+/, '');
      if (videoId) return `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?autoplay=1`;
    }
    if (host.includes('vimeo.com') && !host.includes('player.vimeo.com')) {
      const videoId = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (videoId && /^\d+$/.test(videoId)) {
        return `https://player.vimeo.com/video/${videoId}?autoplay=1`;
      }
    }
    if (host.includes('drive.google.com')) {
      const match = /\/file\/d\/([^/]+)/.exec(parsed.pathname);
      if (match?.[1]) return `https://drive.google.com/file/d/${encodeURIComponent(match[1])}/preview`;
    }
  } catch {
    return url;
  }
  return url;
}

export function DetailModal({ item, onClose }: DetailModalProps) {
  const [activeEpisode, setActiveEpisode] = useState(1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    setActiveEpisode(1);
    setIsPlaying(false);
    setIsMuted(false);
  }, [item]);

  useEffect(() => {
    if (!item) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [item, onClose]);

  if (!item) return null;

  const episode = item.episodes?.find((entry) => entry.number === activeEpisode);
  const streamUrl = episode?.streamUrl || item.streamUrl || episode?.downloadUrl || item.downloadUrl || '';
  const directVideo = isDirectVideoFile(streamUrl);
  const embedUrl = streamUrl && !directVideo ? toEmbedUrl(streamUrl) : '';
  const downloadUrl = episode?.downloadUrl || item.downloadUrl || (directVideo ? streamUrl : '');

  const play = () => {
    if (directVideo && videoRef.current) {
      if (videoRef.current.paused) {
        void videoRef.current.play().catch(() => undefined);
      } else {
        videoRef.current.pause();
      }
      return;
    }
    if (embedUrl) setIsPlaying(true);
  };

  const download = () => {
    if (!downloadUrl) return;
    const anchor = document.createElement('a');
    anchor.href = downloadUrl;
    anchor.download = `${item.title}${episode ? `-Ep${episode.number}` : ''}`;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  };

  const toggleFullscreen = () => {
    const stage = stageRef.current;
    if (!stage) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void stage.requestFullscreen?.().catch(() => undefined);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4 md:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="detail-modal-title"
    >
      <div
        className="w-full max-w-2xl md:max-w-3xl max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-[#131a26] border border-[#242e42] shadow-2xl pb-[env(safe-area-inset-bottom)] sm:pb-0"
        onClick={(event) => event.stopPropagation()}
      >
        <div ref={stageRef} className="relative aspect-video w-full bg-[#090d14] overflow-hidden">
          {directVideo ? (
            <video
              ref={videoRef}
              key={streamUrl}
              src={streamUrl}
              poster={item.poster}
              controls
              playsInline
              autoPlay={isPlaying}
              muted={isMuted}
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              className="w-full h-full object-contain bg-black"
            />
          ) : embedUrl && isPlaying ? (
            <iframe
              key={embedUrl}
              src={embedUrl}
              title={`${item.title} video`}
              allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
              allowFullScreen
              className="w-full h-full border-0 bg-black"
            />
          ) : (
            <>
              <img
                src={item.poster}
                alt=""
                aria-hidden="true"
                className="absolute inset-0 w-full h-full object-cover opacity-35 blur-md scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#131a26] via-black/30 to-black/50" />
              {embedUrl ? (
                <button
                  type="button"
                  onClick={play}
                  aria-label="Play video"
                  className="absolute inset-0 m-auto w-14 h-14 rounded-full bg-[#fb954d] hover:bg-[#fca364] text-white flex items-center justify-center shadow-lg transition-transform active:scale-95"
                >
                  <Play className="w-6 h-6 fill-current ml-0.5" />
                </button>
              ) : (
                <p className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-[#b7c0d1]">
                  Video isn&apos;t available for this title yet.
                </p>
              )}
            </>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="absolute top-3 right-3 z-20 w-11 h-11 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center transition-colors"
          >
            <X className="w-5 h-5" />
          </button>

          {directVideo && (
            <div className="absolute bottom-3 left-3 z-10 flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!videoRef.current) return;
                  if (videoRef.current.paused) void videoRef.current.play().catch(() => undefined);
                  else videoRef.current.pause();
                }}
                aria-label={isPlaying ? 'Pause video' : 'Play video'}
                className="w-10 h-10 rounded-full bg-black/65 text-white flex items-center justify-center"
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
              </button>
              <button
                type="button"
                onClick={() => setIsMuted((muted) => !muted)}
                aria-label={isMuted ? 'Unmute video' : 'Mute video'}
                className="w-10 h-10 rounded-full bg-black/65 text-white flex items-center justify-center"
              >
                {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label="Toggle fullscreen"
                className="w-10 h-10 rounded-full bg-black/65 text-white flex items-center justify-center"
              >
                <Maximize2 className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          <div>
            <h2 id="detail-modal-title" className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
              {item.title}
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#8e98ad] mt-1.5">
              <span>{item.year}</span><span aria-hidden="true">·</span>
              <span className="capitalize">{item.type}</span><span aria-hidden="true">·</span>
              <span>{item.genre}</span><span aria-hidden="true">·</span>
              <span>{item.duration}</span><span aria-hidden="true">·</span>
              <span>{item.rating}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={play}
              disabled={!streamUrl}
              className="h-11 px-5 rounded-full bg-gradient-to-b from-[#fb954d] to-[#fa8a40] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{item.type === 'series' ? `Watch Ep ${activeEpisode}` : 'Watch Now'}</span>
            </button>
            {downloadUrl && (
              <button
                type="button"
                onClick={download}
                className="h-11 px-4 rounded-full border border-[#2c364a] bg-[#171f2e] text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#1e283b]"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </button>
            )}
          </div>

          <p className="text-sm leading-relaxed text-[#b7c0d1]">{item.synopsis}</p>
          <div className="text-xs text-[#7c869a]">
            <span className="text-[#9aa5ba] font-medium">Cast: </span>{item.cast.join(', ')}
          </div>

          {item.episodes && item.episodes.length > 0 && (
            <section className="pt-4 border-t border-[#202838] space-y-2.5" aria-labelledby="episodes-heading">
              <h3 id="episodes-heading" className="text-sm font-semibold text-white">Episodes</h3>
              <div className="space-y-2">
                {item.episodes.map((entry) => (
                  <button
                    key={entry.number}
                    type="button"
                    onClick={() => {
                      setActiveEpisode(entry.number);
                      setIsPlaying(false);
                    }}
                    aria-pressed={entry.number === activeEpisode}
                    className={`w-full text-left p-3 rounded-xl border transition-colors flex items-start justify-between gap-3 ${
                      entry.number === activeEpisode
                        ? 'bg-[#1a2436] border-[#8b93f8]/60'
                        : 'bg-[#0f1622] border-[#1f2838] hover:border-[#2e3a52]'
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-white truncate">{entry.number}. {entry.title}</span>
                      <span className="block text-[11px] text-[#7c869a] mt-0.5 line-clamp-1">{entry.synopsis}</span>
                    </span>
                    <span className="text-[11px] text-[#8e98ad] tabular-nums shrink-0">{entry.duration}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
