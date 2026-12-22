const DURATION_CACHE_KEY = 'wanluomovies-duration-cache-v1';
const MAX_CACHE_ENTRIES = 300;

const memoryDurationCache = new Map<string, number>();
const inflightUrlProbes = new Map<string, Promise<number | null>>();
let cacheHydrated = false;

function hydrateDurationCache() {
  if (cacheHydrated || typeof window === 'undefined') return;
  cacheHydrated = true;
  try {
    const raw = window.localStorage.getItem(DURATION_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return;
    for (const [key, val] of Object.entries(parsed)) {
      if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
        memoryDurationCache.set(key, val);
      }
    }
  } catch {
    // Ignore storage read errors
  }
}

function persistDurationCache() {
  if (typeof window === 'undefined') return;
  try {
    const entries = Array.from(memoryDurationCache.entries()).slice(-MAX_CACHE_ENTRIES);
    window.localStorage.setItem(DURATION_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage write errors
  }
}

export function getCachedMediaDuration(url?: string | null): number | null {
  if (!url) return null;
  hydrateDurationCache();
  const cached = memoryDurationCache.get(url.trim());
  return typeof cached === 'number' && Number.isFinite(cached) && cached > 0 ? cached : null;
}

export function setCachedMediaDuration(url: string, durationSeconds: number): void {
  const cleanUrl = url.trim();
  if (!cleanUrl || !Number.isFinite(durationSeconds) || durationSeconds <= 0) return;
  hydrateDurationCache();
  memoryDurationCache.set(cleanUrl, durationSeconds);
  persistDurationCache();
}

export function formatMediaDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.round(seconds);
  if (total >= 3600) {
    const hours = Math.floor(total / 3600);
    const minutes = Math.round((total % 3600) / 60);
    if (minutes === 60) return `${hours + 1}h`;
    if (minutes === 0) return `${hours}h`;
    return `${hours}h ${minutes}m`;
  }
  if (total >= 60) {
    const minutes = Math.floor(total / 60);
    const remSeconds = total % 60;
    if (minutes >= 10 || remSeconds === 0) return `${minutes}m`;
    return `${minutes}m ${remSeconds}s`;
  }
  return `0:${total.toString().padStart(2, '0')}`;
}

export function formatPlaybackClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const remSeconds = safe % 60;
  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, '0')}:${remSeconds.toString().padStart(2, '0')}`;
  }
  return `${minutes}:${remSeconds.toString().padStart(2, '0')}`;
}

const GENERIC_DURATION_LABELS = new Set([
  '',
  '1h 45m',
  '1h 30m',
  '45m',
  'audio',
  'music video',
  'movie',
  'full movie',
  'series',
  'season 1',
  'live stream',
]);

export function isGenericDurationLabel(duration?: string | null): boolean {
  return GENERIC_DURATION_LABELS.has((duration || '').trim().toLowerCase());
}

export function isDirectAudioUrl(url: string): boolean {
  if (!url) return false;
  if (url.startsWith('/audio/')) return true;
  try {
    const parsed = new URL(url, typeof window !== 'undefined' ? window.location.origin : 'https://localhost');
    return /\.(mp3|wav|aac|m4a|flac)$/i.test(decodeURIComponent(parsed.pathname));
  } catch {
    return /\.(mp3|wav|aac|m4a|flac)(\?.*)?$/i.test(url);
  }
}

export function isDirectMediaUrl(url: string): boolean {
  if (!url) return false;
  if (
    url.startsWith('/uploads/') ||
    url.startsWith('/api/media/r2/') ||
    url.startsWith('/api/media/drive-mp4/') ||
    url.startsWith('/audio/')
  ) {
    return !/\.m3u8(\?.*)?$/i.test(url);
  }
  try {
    const parsed = new URL(url);
    return /\.(mp4|webm|mov|m4v|ogg|mp3|wav|aac|m4a|flac)$/i.test(
      decodeURIComponent(parsed.pathname)
    );
  } catch {
    return /\.(mp4|webm|mov|m4v|ogg|mp3|wav|aac|m4a|flac)(\?.*)?$/i.test(url);
  }
}

export function isYouTubeVideoUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (
      host !== 'youtube.com' &&
      host !== 'www.youtube.com' &&
      host !== 'm.youtube.com' &&
      host !== 'youtu.be'
    ) {
      return false;
    }
    if (/^\/(@[a-zA-Z0-9._-]+|channel\/UC[a-zA-Z0-9_-]+)\/live\/?$/i.test(parsed.pathname)) {
      return false;
    }
    if (host === 'youtu.be') {
      return /^\/[a-zA-Z0-9_-]{11}\/?$/.test(parsed.pathname);
    }
    if (parsed.pathname === '/watch') {
      return /^[a-zA-Z0-9_-]{11}$/.test(parsed.searchParams.get('v') || '');
    }
    return /^\/(shorts|embed)\/[a-zA-Z0-9_-]{11}\/?$/.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function isGoogleDriveFileUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (/\/folders?\//i.test(parsed.pathname) || parsed.pathname.toLowerCase() === '/folderview') {
      return false;
    }
    if (host === 'drive.google.com' || host.endsWith('.drive.google.com') || host === 'docs.google.com') {
      return (
        /\/file\/(?:[^/]+\/)*d\/[a-zA-Z0-9_-]{10,120}/.test(parsed.pathname) ||
        /^[a-zA-Z0-9_-]{10,120}$/.test(parsed.searchParams.get('id') || '')
      );
    }
    if (host === 'drive.usercontent.google.com') {
      return /^[a-zA-Z0-9_-]{10,120}$/.test(parsed.searchParams.get('id') || '');
    }
    return false;
  } catch {
    return false;
  }
}

export function isProbeableMediaUrl(url?: string | null): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return isDirectMediaUrl(trimmed) || isYouTubeVideoUrl(trimmed) || isGoogleDriveFileUrl(trimmed);
}

export function probeMediaDurationFromFile(file: File): Promise<number | null> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return Promise.resolve(null);
  }
  const isAudio =
    file.type.startsWith('audio/') || /\.(mp3|wav|aac|m4a|flac|ogg)$/i.test(file.name);

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const el = document.createElement(isAudio ? 'audio' : 'video');
    let settled = false;

    const finish = (seconds: number | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      el.removeAttribute('src');
      el.load();
      URL.revokeObjectURL(objectUrl);
      resolve(seconds);
    };

    const timer = window.setTimeout(() => finish(null), 6000);
    el.preload = 'metadata';
    if (!isAudio) {
      (el as HTMLVideoElement).muted = true;
      (el as HTMLVideoElement).playsInline = true;
    }
    el.onloadedmetadata = () => {
      const dur = el.duration;
      finish(Number.isFinite(dur) && dur > 0 ? dur : null);
    };
    el.onerror = () => finish(null);
    el.src = objectUrl;
  });
}

function probeHtmlMediaElementDuration(url: string): Promise<number | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  const isAudio = isDirectAudioUrl(url);

  return new Promise((resolve) => {
    const el = document.createElement(isAudio ? 'audio' : 'video');
    let settled = false;

    const finish = (seconds: number | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      el.onloadedmetadata = null;
      el.onerror = null;
      el.removeAttribute('src');
      el.load();
      resolve(seconds);
    };

    const timer = window.setTimeout(() => finish(null), 8000);
    el.preload = 'metadata';
    if (!isAudio) {
      (el as HTMLVideoElement).muted = true;
      (el as HTMLVideoElement).playsInline = true;
    }
    el.onloadedmetadata = () => {
      const dur = el.duration;
      finish(Number.isFinite(dur) && dur > 0 ? dur : null);
    };
    el.onerror = () => finish(null);
    el.src = url;
  });
}

export async function probeMediaDurationFromUrl(url?: string | null): Promise<number | null> {
  const cleanUrl = (url || '').trim();
  if (!cleanUrl || !isProbeableMediaUrl(cleanUrl)) return null;

  const cached = getCachedMediaDuration(cleanUrl);
  if (cached) return cached;

  const existing = inflightUrlProbes.get(cleanUrl);
  if (existing) return existing;

  const promise = (async (): Promise<number | null> => {
    try {
      if (isYouTubeVideoUrl(cleanUrl) || isGoogleDriveFileUrl(cleanUrl)) {
        const res = await fetch(`/api/media/duration?url=${encodeURIComponent(cleanUrl)}`);
        if (!res.ok) return null;
        const data = (await res.json()) as { durationSeconds?: unknown };
        const sec = Number(data.durationSeconds);
        if (Number.isFinite(sec) && sec > 0) {
          setCachedMediaDuration(cleanUrl, sec);
          return sec;
        }
        return null;
      }

      const sec = await probeHtmlMediaElementDuration(cleanUrl);
      if (sec && Number.isFinite(sec) && sec > 0) {
        setCachedMediaDuration(cleanUrl, sec);
        return sec;
      }
      return null;
    } catch {
      return null;
    } finally {
      inflightUrlProbes.delete(cleanUrl);
    }
  })();

  inflightUrlProbes.set(cleanUrl, promise);
  return promise;
}
