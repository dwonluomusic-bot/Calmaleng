import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, FileDown, ExternalLink } from 'lucide-react';
import {
  detectVlcPlatform,
  downloadVlcPlaylist,
  isVlcCompatibleUrl,
  openStreamInVlc,
  resolveAbsoluteStreamUrl,
} from '../utils/vlcPlayer';

function VlcConeIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path d="M12 2.5L7.6 15.8h8.8L12 2.5z" fill="#FF8800" />
      <path d="M10.1 8.2h3.8l-.7-2.2h-2.4l-.7 2.2z" fill="#FFFFFF" />
      <path d="M8.6 12.8h6.8l-.7-2.2H9.3l-.7 2.2z" fill="#FFFFFF" />
      <path
        d="M5.6 15.8h12.8l1.6 3.5a1.1 1.1 0 01-1 1.6H5a1.1 1.1 0 01-1-1.6l1.6-3.5z"
        fill="#E87100"
      />
    </svg>
  );
}

interface PlayInVlcButtonProps {
  streamUrl: string;
  title: string;
  isLoading?: boolean;
  onBeforeOpen?: () => void;
}

export function PlayInVlcButton({
  streamUrl,
  title,
  isLoading = false,
  onBeforeOpen,
}: PlayInVlcButtonProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  const absoluteUrl = resolveAbsoluteStreamUrl(streamUrl);
  const compatible = isVlcCompatibleUrl(streamUrl);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  useEffect(() => {
    if (!statusNote) return;
    const id = window.setTimeout(() => setStatusNote(null), 4000);
    return () => window.clearTimeout(id);
  }, [statusNote]);

  if (!isLoading && (!absoluteUrl || !compatible)) {
    return null;
  }

  const platform = detectVlcPlatform();

  const handleOpenVlc = () => {
    if (isLoading || !absoluteUrl) return;
    onBeforeOpen?.();
    const ok = openStreamInVlc(absoluteUrl, title);
    if (ok) {
      setStatusNote(
        platform === 'android'
          ? 'Opening VLC… if nothing opens, install VLC or use the arrow menu for Copy Link.'
          : platform === 'ios'
          ? 'Opening VLC for iOS…'
          : 'Launching VLC… if your browser does not open VLC, use Download .m3u from the arrow menu.'
      );
    }
  };

  const handleDownloadM3u = () => {
    if (!absoluteUrl) return;
    onBeforeOpen?.();
    downloadVlcPlaylist(absoluteUrl, title);
    setMenuOpen(false);
    setStatusNote('Playlist downloaded — double-click the .m3u file to open in VLC.');
  };

  const handleCopyLink = async () => {
    if (!absoluteUrl) return;
    try {
      await navigator.clipboard.writeText(absoluteUrl);
      setCopied(true);
      setStatusNote('Stream link copied — paste in VLC: Media > Open Network Stream.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setStatusNote('Could not copy automatically. Long-press or copy from Download .m3u.');
    }
    setMenuOpen(false);
  };

  return (
    <div ref={wrapperRef} className="relative inline-flex flex-col shrink-0">
      <div className="inline-flex items-stretch rounded-full glass-panel border border-[#ff8800]/35 overflow-hidden">
        <button
          type="button"
          onClick={handleOpenVlc}
          disabled={isLoading || !absoluteUrl}
          title="Open this movie directly in VLC Media Player"
          className="min-h-[44px] pl-3.5 pr-2.5 text-xs font-semibold text-foreground hover:bg-surface-hover inline-flex items-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-60"
        >
          <VlcConeIcon className="w-4 h-4 shrink-0" />
          <span>{isLoading ? 'Preparing VLC…' : 'Play in VLC'}</span>
        </button>
        <button
          type="button"
          aria-label="More VLC playback options"
          aria-expanded={menuOpen}
          disabled={isLoading || !absoluteUrl}
          onClick={() => setMenuOpen((prev) => !prev)}
          className="min-h-[44px] px-2 border-l border-[#ff8800]/25 text-muted hover:text-foreground hover:bg-surface-hover inline-flex items-center justify-center transition-colors disabled:opacity-60"
        >
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform ${menuOpen ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
      </div>

      {menuOpen && (
        <div
          role="menu"
          className="absolute left-0 top-[calc(100%+6px)] z-40 w-60 rounded-2xl border border-subtle bg-surface shadow-xl p-1.5 space-y-0.5"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              handleOpenVlc();
            }}
            className="w-full min-h-[40px] px-3 rounded-xl text-left text-xs font-medium text-foreground hover:bg-surface-hover inline-flex items-center gap-2.5 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[#ff8800] shrink-0" aria-hidden="true" />
            <span>Open in VLC App</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={handleDownloadM3u}
            className="w-full min-h-[40px] px-3 rounded-xl text-left text-xs font-medium text-foreground hover:bg-surface-hover inline-flex items-center gap-2.5 transition-colors"
          >
            <FileDown className="w-3.5 h-3.5 text-[#ff8800] shrink-0" aria-hidden="true" />
            <span>Download .m3u for VLC</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => void handleCopyLink()}
            className="w-full min-h-[40px] px-3 rounded-xl text-left text-xs font-medium text-foreground hover:bg-surface-hover inline-flex items-center gap-2.5 transition-colors"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" aria-hidden="true" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-[#ff8800] shrink-0" aria-hidden="true" />
            )}
            <span>{copied ? 'Link Copied' : 'Copy Stream Link for VLC'}</span>
          </button>
        </div>
      )}

      {statusNote && (
        <p
          role="status"
          className="absolute left-0 top-[calc(100%+6px)] z-30 w-64 rounded-xl border border-[#ff8800]/30 bg-surface/95 backdrop-blur-md px-3 py-2 text-[11px] leading-snug text-foreground shadow-lg"
        >
          {statusNote}
        </p>
      )}
    </div>
  );
}
