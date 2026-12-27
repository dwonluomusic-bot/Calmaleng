import { useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Radio,
  Share2,
  X,
} from 'lucide-react';
import { getRadioPublicUrls, type PublicRadioState } from '../services/radioService';

interface RadioShareDrawerProps {
  isOpen: boolean;
  state: PublicRadioState;
  onClose: () => void;
}

export function RadioShareDrawer({ isOpen, state, onClose }: RadioShareDrawerProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  if (!isOpen) return null;

  const urls = getRadioPublicUrls(state.externalStream?.publicStreamUrl);
  const hasExternalUrl = Boolean(state.externalStream?.publicStreamUrl?.trim());
  const bitrate = state.externalStream?.bitrateKbps || 128;

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 2200);
    } catch {
      // Clipboard blocked in restricted contexts
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="radio-share-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[90dvh] overflow-y-auto rounded-t-3xl border border-subtle bg-surface-strong p-5 text-foreground shadow-2xl sm:rounded-3xl sm:p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 id="radio-share-title" className="font-display text-xl font-bold text-foreground">
              Listen Outside the App
            </h2>
            <p className="text-xs text-muted tabular-nums">
              {state.station.name} · {state.station.frequency} {state.station.unit} · {bitrate} kbps MP3
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-surface hover:text-foreground transition-colors"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Shareable listener page */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-foreground inline-flex items-center gap-1.5">
              <Share2 className="h-3.5 w-3.5 text-brand-ink" aria-hidden="true" />
              Standalone Listener Page
            </span>
            <a
              href={urls.standaloneUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-brand-ink hover:underline"
            >
              Open
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={urls.standaloneUrl}
              className="h-11 min-w-0 flex-1 rounded-xl border border-subtle bg-surface px-3 text-xs text-foreground font-mono"
            />
            <button
              type="button"
              onClick={() => void copyText('standalone', urls.standaloneUrl)}
              className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-brand px-4 text-xs font-semibold text-brand-foreground hover:bg-brand-secondary transition-colors"
            >
              {copiedKey === 'standalone' ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy
                </>
              )}
            </button>
          </div>
        </div>

        {/* Direct MP3 stream URL */}
        <div className="space-y-1.5">
          <span className="text-xs font-semibold text-foreground inline-flex items-center gap-1.5">
            <Radio className="h-3.5 w-3.5 text-brand-ink" aria-hidden="true" />
            {hasExternalUrl ? 'Public MP3 Stream URL (Relay)' : 'Direct MP3 Stream URL (VLC & Radio Apps)'}
          </span>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={urls.primaryStreamUrl}
              className="h-11 min-w-0 flex-1 rounded-xl border border-subtle bg-surface px-3 text-xs text-foreground font-mono"
            />
            <button
              type="button"
              onClick={() => void copyText('stream', urls.primaryStreamUrl)}
              className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-subtle bg-surface px-4 text-xs font-semibold text-foreground hover:border-brand transition-colors"
            >
              {copiedKey === 'stream' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy
                </>
              )}
            </button>
          </div>
          {hasExternalUrl && (
            <div className="flex items-center gap-2 pt-1 text-[11px] text-muted">
              <span className="truncate font-mono">Studio feed: {urls.directMp3Url}</span>
              <button
                type="button"
                onClick={() => void copyText('studio-mp3', urls.directMp3Url)}
                className="shrink-0 font-semibold text-brand-ink hover:underline"
              >
                {copiedKey === 'studio-mp3' ? 'Copied' : 'Copy'}
              </button>
            </div>
          )}
        </div>

        {/* One-tap playlist downloads */}
        <div className="flex flex-wrap gap-2.5">
          <a
            href={urls.m3uUrl}
            download="wanluo-100-6-fm.m3u"
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-subtle bg-surface px-4 text-xs font-semibold text-foreground hover:border-brand transition-colors whitespace-nowrap"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Open in VLC (.m3u)
          </a>
          <a
            href={urls.plsUrl}
            download="wanluo-100-6-fm.pls"
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-subtle bg-surface px-4 text-xs font-semibold text-foreground hover:border-brand transition-colors whitespace-nowrap"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Radio Playlist (.pls)
          </a>
        </div>

        {/* Embed player snippet */}
        <div className="space-y-2 border-t border-subtle pt-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-foreground inline-flex items-center gap-1.5">
              <Code2 className="h-3.5 w-3.5 text-brand-ink" aria-hidden="true" />
              Embed on Any Website
            </span>
            <button
              type="button"
              onClick={() => void copyText('embed', urls.embedCode)}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-brand-ink hover:bg-surface transition-colors"
            >
              {copiedKey === 'embed' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                  Copied Code
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy Embed Code
                </>
              )}
            </button>
          </div>
          <pre className="overflow-x-auto rounded-xl border border-subtle bg-surface p-3 text-[11px] leading-relaxed text-muted font-mono">
            {urls.embedCode}
          </pre>
          <a
            href={urls.embedUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-brand-ink hover:underline"
          >
            Preview embed player
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </div>
      </div>
    </div>
  );
}
