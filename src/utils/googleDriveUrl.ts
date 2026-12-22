const GOOGLE_DRIVE_ID_RE = /^[a-zA-Z0-9_-]{10,120}$/;
const RESOURCE_KEY_RE = /^[a-zA-Z0-9_-]{4,120}$/;

export interface ParsedGoogleDriveUrl {
  kind: 'file' | 'folder';
  id: string;
  resourceKey?: string;
  previewUrl: string;
  directViewUrl: string;
  downloadUrl: string;
  streamUrl: string;
}

function buildDriveResult(
  kind: 'file' | 'folder',
  id: string,
  resourceKey?: string
): ParsedGoogleDriveUrl {
  const safeId = encodeURIComponent(id);
  const cleanResourceKey =
    resourceKey && RESOURCE_KEY_RE.test(resourceKey) ? resourceKey : undefined;
  const rkParam = cleanResourceKey ? `resourcekey=${encodeURIComponent(cleanResourceKey)}` : '';

  if (kind === 'folder') {
    return {
      kind,
      id,
      ...(cleanResourceKey ? { resourceKey: cleanResourceKey } : {}),
      previewUrl: `https://drive.google.com/embeddedfolderview?id=${safeId}${rkParam ? `&${rkParam}` : ''}#grid`,
      directViewUrl: `https://drive.google.com/drive/folders/${safeId}${rkParam ? `?${rkParam}` : ''}`,
      downloadUrl: '',
      streamUrl: '',
    };
  }

  return {
    kind,
    id,
    ...(cleanResourceKey ? { resourceKey: cleanResourceKey } : {}),
    previewUrl: `https://drive.google.com/file/d/${safeId}/preview${rkParam ? `?${rkParam}` : ''}`,
    directViewUrl: `https://drive.google.com/file/d/${safeId}/view${rkParam ? `?${rkParam}` : ''}`,
    downloadUrl: `https://drive.google.com/uc?export=download&id=${safeId}${rkParam ? `&${rkParam}` : ''}`,
    streamUrl: `https://drive.usercontent.google.com/download?id=${safeId}&export=download&confirm=t${rkParam ? `&${rkParam}` : ''}`,
  };
}

/**
 * Parses Google Drive file, folder, docs, googleusercontent, and local
 * /api/media/drive-mp4/<id>.mp4 URLs into normalized embed & view URLs.
 */
export function parseGoogleDriveUrl(raw?: string | null): ParsedGoogleDriveUrl | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('/api/media/drive-mp4/')) {
    try {
      const parsed = new URL(trimmed, 'https://localhost');
      const segment = parsed.pathname.slice('/api/media/drive-mp4/'.length).split('/')[0] || '';
      const id = segment.replace(/\.mp4$/i, '');
      const resourceKey = parsed.searchParams.get('resourcekey') || undefined;
      if (GOOGLE_DRIVE_ID_RE.test(id)) {
        return buildDriveResult('file', id, resourceKey);
      }
    } catch {
      return null;
    }
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const resourceKey = parsed.searchParams.get('resourcekey') || undefined;

  if (parsed.pathname.startsWith('/api/media/drive-mp4/')) {
    const segment = parsed.pathname.slice('/api/media/drive-mp4/'.length).split('/')[0] || '';
    const id = segment.replace(/\.mp4$/i, '');
    if (GOOGLE_DRIVE_ID_RE.test(id)) {
      return buildDriveResult('file', id, resourceKey);
    }
    return null;
  }

  if (
    host === 'drive.google.com' ||
    host.endsWith('.drive.google.com') ||
    host === 'docs.google.com' ||
    host === 'drive.usercontent.google.com'
  ) {
    // Folder URLs: /drive/folders/<id>, /drive/u/0/folders/<id>, /folderview?id=<id>, /embeddedfolderview?id=<id>
    const folderMatch = /\/folders?\/([a-zA-Z0-9_-]+)/i.exec(parsed.pathname);
    if (folderMatch?.[1] && GOOGLE_DRIVE_ID_RE.test(folderMatch[1])) {
      return buildDriveResult('folder', folderMatch[1], resourceKey);
    }
    const lowerPath = parsed.pathname.toLowerCase();
    if (lowerPath === '/folderview' || lowerPath === '/embeddedfolderview') {
      const folderId = parsed.searchParams.get('id');
      if (folderId && GOOGLE_DRIVE_ID_RE.test(folderId)) {
        return buildDriveResult('folder', folderId, resourceKey);
      }
    }

    // File URLs: /file/d/<id>/..., /file/u/0/d/<id>/..., /document/d/<id>, /open?id=<id>, /uc?id=<id>, /download?id=<id>
    const fileMatch = /\/(?:file|video|media)\/(?:[^/]+\/)*d\/([a-zA-Z0-9_-]+)/i.exec(
      parsed.pathname
    );
    const id = fileMatch?.[1] || parsed.searchParams.get('id');
    if (id && GOOGLE_DRIVE_ID_RE.test(id)) {
      return buildDriveResult('file', id, resourceKey);
    }
    return null;
  }

  if (/^lh\d+\.googleusercontent\.com$/i.test(host)) {
    const lhMatch = /^\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/.exec(parsed.pathname);
    const id = lhMatch?.[1];
    if (id && GOOGLE_DRIVE_ID_RE.test(id)) {
      return buildDriveResult('file', id, resourceKey);
    }
  }

  return null;
}

export function toVideoEmbedUrl(url: string): string {
  const drive = parseGoogleDriveUrl(url);
  if (drive) return drive.previewUrl;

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
