export type VlcPlatform = 'android' | 'ios' | 'desktop';

export function detectVlcPlatform(): VlcPlatform {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent || '';
  if (/android/i.test(ua)) return 'android';
  if (/iPad|iPhone|iPod/i.test(ua)) return 'ios';
  if (/Macintosh/i.test(ua) && typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1) {
    return 'ios';
  }
  return 'desktop';
}

export function resolveAbsoluteStreamUrl(rawUrl?: string | null): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    if (trimmed.startsWith('/')) {
      if (typeof window === 'undefined' || !window.location?.origin) return '';
      return new URL(trimmed, window.location.origin).toString();
    }
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function isVlcCompatibleUrl(rawUrl?: string | null): boolean {
  const abs = resolveAbsoluteStreamUrl(rawUrl);
  if (!abs) return false;
  try {
    const parsed = new URL(abs);
    const host = parsed.hostname.toLowerCase();
    // YouTube / Vimeo web watch & embed pages cannot be streamed directly by VLC deep links
    if (
      host === 'youtube.com' ||
      host.endsWith('.youtube.com') ||
      host === 'youtu.be' ||
      host === 'youtube-nocookie.com' ||
      host.endsWith('.youtube-nocookie.com') ||
      host === 'vimeo.com' ||
      host.endsWith('.vimeo.com') ||
      host === 'dailymotion.com' ||
      host.endsWith('.dailymotion.com')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function sanitizeFilename(title: string): string {
  const cleaned = (title || 'movie')
    .replace(/[^\w\s-]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 80);
  return cleaned || 'movie';
}

export function buildVlcDeepLink(absoluteUrl: string, title?: string): string {
  const platform = detectVlcPlatform();
  const safeTitle = (title || 'Wanluomovies').replace(/[\r\n;#]+/g, ' ').trim().slice(0, 120) || 'Wanluomovies';

  if (platform === 'android') {
    const parsed = new URL(absoluteUrl);
    const scheme = parsed.protocol.replace(':', '') || 'https';
    const hostAndPath = absoluteUrl.replace(/^https?:\/\//i, '');
    return `intent://${hostAndPath}#Intent;scheme=${scheme};package=org.videolan.vlc;type=video/*;S.title=${encodeURIComponent(safeTitle)};end`;
  }

  if (platform === 'ios') {
    return `vlc-x-callback://x-callback-url/stream?url=${encodeURIComponent(absoluteUrl)}`;
  }

  return `vlc://${absoluteUrl}`;
}

export function openStreamInVlc(rawUrl: string, title?: string): boolean {
  const absoluteUrl = resolveAbsoluteStreamUrl(rawUrl);
  if (!absoluteUrl || !isVlcCompatibleUrl(absoluteUrl)) return false;

  const deepLink = buildVlcDeepLink(absoluteUrl, title);
  const anchor = document.createElement('a');
  anchor.href = deepLink;
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  window.setTimeout(() => {
    anchor.remove();
  }, 500);
  return true;
}

export function downloadVlcPlaylist(rawUrl: string, title?: string): boolean {
  const absoluteUrl = resolveAbsoluteStreamUrl(rawUrl);
  if (!absoluteUrl || !isVlcCompatibleUrl(absoluteUrl)) return false;

  const safeTitle = (title || 'Wanluomovies').replace(/[\r\n]+/g, ' ').trim().slice(0, 120) || 'Wanluomovies';
  const m3uContent = `#EXTM3U\n#EXTINF:-1,${safeTitle}\n${absoluteUrl}\n`;
  const blob = new Blob([m3uContent], { type: 'audio/x-mpegurl;charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);

  const anchor = document.createElement('a');
  anchor.href = blobUrl;
  anchor.download = `${sanitizeFilename(safeTitle)}.m3u`;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  window.setTimeout(() => {
    anchor.remove();
    URL.revokeObjectURL(blobUrl);
  }, 1500);
  return true;
}
