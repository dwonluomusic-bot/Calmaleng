const GOOGLE_DRIVE_ID_RE = /^[a-zA-Z0-9_-]{10,120}$/;
const MPG_EXT_RE = /\.(mpg|mpeg|m2p|m2v|vob)(?:[?#]|$)/i;
const CONVERTIBLE_VIDEO_EXT_RE = /\.(mpg|mpeg|m2p|m2v|vob|ts|m2ts|mts|avi|mkv|flv|f4v|wmv|asf|divx|mov|3gp|3g2)$/i;

export function isDriveMp4ProxyUrl(raw?: string | null): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/api/media/drive-mp4/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.pathname.startsWith('/api/media/drive-mp4/');
  } catch {
    return false;
  }
}

export function extractGoogleDriveIdForMp4(raw?: string | null): {
  fileId: string;
  resourceKey?: string;
} | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Handle already-converted /api/media/drive-mp4/<id>.mp4 links
  if (trimmed.startsWith('/api/media/drive-mp4/')) {
    try {
      const parsed = new URL(trimmed, 'https://localhost');
      const seg = parsed.pathname.slice('/api/media/drive-mp4/'.length).split('/')[0] || '';
      const id = seg.replace(/\.mp4$/i, '');
      const resourceKey = parsed.searchParams.get('resourcekey') || undefined;
      if (GOOGLE_DRIVE_ID_RE.test(id)) {
        return {
          fileId: id,
          ...(resourceKey && GOOGLE_DRIVE_ID_RE.test(resourceKey) ? { resourceKey } : {}),
        };
      }
    } catch {
      return null;
    }
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (parsed.pathname.startsWith('/api/media/drive-mp4/')) {
      const seg = parsed.pathname.slice('/api/media/drive-mp4/'.length).split('/')[0] || '';
      const id = seg.replace(/\.mp4$/i, '');
      const resourceKey = parsed.searchParams.get('resourcekey') || undefined;
      if (GOOGLE_DRIVE_ID_RE.test(id)) {
        return {
          fileId: id,
          ...(resourceKey && GOOGLE_DRIVE_ID_RE.test(resourceKey) ? { resourceKey } : {}),
        };
      }
      return null;
    }
    if (/\/folders?\//i.test(parsed.pathname) || parsed.pathname.toLowerCase() === '/folderview') {
      return null;
    }
    let candidate: string | null = null;
    if (
      host === 'drive.google.com' ||
      host.endsWith('.drive.google.com') ||
      host === 'docs.google.com' ||
      host === 'drive.usercontent.google.com'
    ) {
      const fileMatch = /\/file\/(?:[^/]+\/)*d\/([a-zA-Z0-9_-]+)/.exec(parsed.pathname);
      candidate = fileMatch?.[1] || parsed.searchParams.get('id');
    } else if (/^lh\d+\.googleusercontent\.com$/i.test(host)) {
      const lhMatch = /^\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/.exec(parsed.pathname);
      candidate = lhMatch?.[1] || null;
    }
    if (candidate && GOOGLE_DRIVE_ID_RE.test(candidate)) {
      const resourceKey = parsed.searchParams.get('resourcekey') || undefined;
      return {
        fileId: candidate,
        ...(resourceKey && /^[a-zA-Z0-9_-]{4,120}$/.test(resourceKey) ? { resourceKey } : {}),
      };
    }
  } catch {
    return null;
  }
  return null;
}

export function isMpgVideoUrl(raw?: string | null): boolean {
  if (!raw) return false;
  return MPG_EXT_RE.test(raw.trim());
}

export function replaceExtWithMp4(filename: string): string {
  const cleaned = filename.trim();
  if (!cleaned) return 'video.mp4';
  if (cleaned.toLowerCase().endsWith('.mp4')) return cleaned;
  if (CONVERTIBLE_VIDEO_EXT_RE.test(cleaned)) {
    return cleaned.replace(CONVERTIBLE_VIDEO_EXT_RE, '.mp4');
  }
  return `${cleaned}.mp4`;
}

export function buildGoogleDriveMp4Path(raw?: string | null): string | null {
  const extracted = extractGoogleDriveIdForMp4(raw);
  if (!extracted) return null;
  const query = extracted.resourceKey
    ? `?resourcekey=${encodeURIComponent(extracted.resourceKey)}`
    : '';
  return `/api/media/drive-mp4/${encodeURIComponent(extracted.fileId)}.mp4${query}`;
}

export function isConvertibleGoogleDriveLink(raw?: string | null): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (isDriveMp4ProxyUrl(trimmed)) return false;
  return Boolean(extractGoogleDriveIdForMp4(trimmed));
}
