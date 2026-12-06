import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import { auth } from '../firebase';

export const SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.file',
] as const;

const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.ogg', '.mkv']);
const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const MAX_DRIVE_VIDEO_BYTES = 1024 * 1024 * 1024; // 1 GB
const MAX_DRIVE_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB

// In-memory OAuth access token cache only — never persisted to localStorage/sessionStorage.
let cachedAccessToken: string | null = null;
let isSigningIn = false;

export class DriveAuthError extends Error {
  readonly needsAuth = true;
  constructor(message = 'Google Drive authorization expired or is missing. Sign in with Google to continue.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

export interface GoogleDriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  kind: 'video' | 'image';
  sizeBytes: number;
  modifiedTime?: string;
  thumbnailLink?: string;
  webViewLink?: string;
  webContentLink?: string;
  shared: boolean;
  canDelete: boolean;
  streamUrl: string;
  downloadUrl: string;
  posterUrl: string;
}

export interface ListDriveFilesResult {
  files: GoogleDriveFileItem[];
  nextPageToken: string | null;
}

export function buildDrivePreviewUrl(fileId: string): string {
  return `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/preview`;
}

export function buildDriveDownloadUrl(fileId: string): string {
  return `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
}

export function buildDriveImageUrl(fileId: string): string {
  return `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w1000`;
}

export function initGoogleDriveAuth(
  onAuthSuccess?: (user: User, accessToken: string) => void,
  onAuthFailure?: () => void
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
}

export function getGoogleDriveAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearGoogleDriveToken(): void {
  cachedAccessToken = null;
}

export async function signInWithGoogleDrive(): Promise<{ user: User; accessToken: string }> {
  const provider = new GoogleAuthProvider();
  for (const scope of SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({
    prompt: 'consent select_account',
  });

  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to obtain Google Drive access token from Google sign-in.');
    }
    cachedAccessToken = credential.accessToken;
    return {
      user: result.user,
      accessToken: cachedAccessToken,
    };
  } finally {
    isSigningIn = false;
  }
}

interface RawDriveFile {
  id?: string;
  name?: string;
  mimeType?: string;
  size?: string;
  modifiedTime?: string;
  thumbnailLink?: string;
  webViewLink?: string;
  webContentLink?: string;
  shared?: boolean;
  capabilities?: {
    canDelete?: boolean;
  };
}

function mapDriveFile(raw: RawDriveFile): GoogleDriveFileItem | null {
  if (!raw.id || !raw.name) return null;
  const mimeType = raw.mimeType || 'application/octet-stream';
  const kind: 'video' | 'image' = mimeType.startsWith('image/') ? 'image' : 'video';
  return {
    id: raw.id,
    name: raw.name,
    mimeType,
    kind,
    sizeBytes: Number(raw.size || 0) || 0,
    modifiedTime: raw.modifiedTime,
    thumbnailLink: raw.thumbnailLink,
    webViewLink: raw.webViewLink,
    webContentLink: raw.webContentLink,
    shared: Boolean(raw.shared),
    canDelete: Boolean(raw.capabilities?.canDelete),
    streamUrl: buildDrivePreviewUrl(raw.id),
    downloadUrl: buildDriveDownloadUrl(raw.id),
    posterUrl: buildDriveImageUrl(raw.id),
  };
}

function requireAccessToken(): string {
  if (!cachedAccessToken) {
    throw new DriveAuthError();
  }
  return cachedAccessToken;
}

async function parseDriveErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const data = (await response.json()) as {
      error?: { message?: string };
    };
    if (data?.error?.message) return data.error.message;
  } catch {
    // ignore JSON parse errors
  }
  return fallback;
}

export async function listGoogleDriveMediaFiles(options?: {
  query?: string;
  kind?: 'all' | 'video' | 'image';
  pageToken?: string;
}): Promise<ListDriveFilesResult> {
  const token = requireAccessToken();
  const kind = options?.kind ?? 'all';
  const searchTerm = (options?.query || '').trim();

  const clauses: string[] = ['trashed = false'];
  if (kind === 'video') {
    clauses.push("mimeType contains 'video/'");
  } else if (kind === 'image') {
    clauses.push("mimeType contains 'image/'");
  } else {
    clauses.push("(mimeType contains 'video/' or mimeType contains 'image/')");
  }

  if (searchTerm) {
    const escaped = searchTerm.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    clauses.push(`name contains '${escaped}'`);
  }

  const params = new URLSearchParams({
    q: clauses.join(' and '),
    pageSize: '25',
    orderBy: 'modifiedTime desc',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
    fields:
      'nextPageToken,files(id,name,mimeType,size,modifiedTime,thumbnailLink,webViewLink,webContentLink,shared,capabilities(canDelete))',
  });
  if (options?.pageToken) {
    params.set('pageToken', options.pageToken);
  }

  const response = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (response.status === 401) {
    cachedAccessToken = null;
    throw new DriveAuthError();
  }

  if (!response.ok) {
    const msg = await parseDriveErrorMessage(
      response,
      `Google Drive request failed (HTTP ${response.status}).`
    );
    throw new Error(msg);
  }

  const data = (await response.json()) as {
    files?: RawDriveFile[];
    nextPageToken?: string;
  };

  const files = (data.files || [])
    .map(mapDriveFile)
    .filter((item): item is GoogleDriveFileItem => item !== null);

  return {
    files,
    nextPageToken: data.nextPageToken || null,
  };
}

function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx).toLowerCase() : '';
}

function inferDriveMimeType(file: File, kind: 'video' | 'image'): string {
  if (file.type) return file.type;
  const ext = getExtension(file.name);
  if (kind === 'video') {
    const map: Record<string, string> = {
      '.mp4': 'video/mp4',
      '.webm': 'video/webm',
      '.mov': 'video/quicktime',
      '.m4v': 'video/x-m4v',
      '.ogg': 'video/ogg',
      '.mkv': 'video/x-matroska',
    };
    return map[ext] || 'video/mp4';
  }
  const map: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
  };
  return map[ext] || 'image/jpeg';
}

export async function uploadFileToGoogleDrive(
  file: File,
  kind: 'video' | 'image',
  onProgress?: (percent: number) => void
): Promise<GoogleDriveFileItem> {
  const token = requireAccessToken();

  const ext = getExtension(file.name);
  const allowedExts = kind === 'video' ? VIDEO_EXTENSIONS : IMAGE_EXTENSIONS;
  if (!allowedExts.has(ext)) {
    throw new Error(
      kind === 'video'
        ? 'Unsupported video format. Use MP4, WebM, MOV, M4V, OGG, or MKV.'
        : 'Unsupported image format. Use JPG, PNG, or WebP.'
    );
  }

  if (file.size <= 0) {
    throw new Error('Selected file is empty.');
  }

  const maxBytes = kind === 'video' ? MAX_DRIVE_VIDEO_BYTES : MAX_DRIVE_IMAGE_BYTES;
  if (file.size > maxBytes) {
    throw new Error(
      kind === 'video'
        ? 'Video exceeds the 1 GB upload limit.'
        : 'Poster image exceeds the 15 MB upload limit.'
    );
  }

  const mimeType = inferDriveMimeType(file, kind);
  const initParams = new URLSearchParams({
    uploadType: 'resumable',
    supportsAllDrives: 'true',
    fields:
      'id,name,mimeType,size,modifiedTime,thumbnailLink,webViewLink,webContentLink,shared,capabilities(canDelete)',
  });

  const initResponse = await fetch(
    `https://www.googleapis.com/upload/drive/v3/files?${initParams.toString()}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType,
        'X-Upload-Content-Length': String(file.size),
      },
      body: JSON.stringify({
        name: file.name,
        mimeType,
      }),
    }
  );

  if (initResponse.status === 401) {
    cachedAccessToken = null;
    throw new DriveAuthError();
  }

  if (!initResponse.ok) {
    const msg = await parseDriveErrorMessage(
      initResponse,
      `Failed to start Google Drive upload (HTTP ${initResponse.status}).`
    );
    throw new Error(msg);
  }

  const uploadSessionUri = initResponse.headers.get('Location');
  if (!uploadSessionUri) {
    throw new Error('Google Drive did not return a resumable upload session URL.');
  }

  const rawFile = await new Promise<RawDriveFile>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadSessionUri, true);
    xhr.setRequestHeader('Content-Type', mimeType);

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
      }
    };

    xhr.onload = () => {
      if (xhr.status === 401) {
        cachedAccessToken = null;
        reject(new DriveAuthError());
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const parsed = JSON.parse(xhr.responseText || '{}') as RawDriveFile;
          onProgress?.(100);
          resolve(parsed);
        } catch {
          reject(new Error('Google Drive upload completed, but response was unreadable.'));
        }
        return;
      }
      try {
        const errParsed = JSON.parse(xhr.responseText || '{}') as {
          error?: { message?: string };
        };
        reject(
          new Error(
            errParsed.error?.message || `Google Drive upload failed (HTTP ${xhr.status}).`
          )
        );
      } catch {
        reject(new Error(`Google Drive upload failed (HTTP ${xhr.status}).`));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading file to Google Drive.'));
    };

    xhr.send(file);
  });

  const mapped = mapDriveFile(rawFile);
  if (!mapped) {
    throw new Error('Uploaded Google Drive file metadata was incomplete.');
  }
  return mapped;
}

/**
 * Updates Drive sharing permissions so anyone with the link can view.
 * Must only be called after explicit user confirmation in the UI.
 */
export async function shareGoogleDriveFilePublicly(fileId: string): Promise<void> {
  const token = requireAccessToken();
  const response = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions?supportsAllDrives=true`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        role: 'reader',
        type: 'anyone',
      }),
    }
  );

  if (response.status === 401) {
    cachedAccessToken = null;
    throw new DriveAuthError();
  }

  if (!response.ok) {
    const msg = await parseDriveErrorMessage(
      response,
      `Unable to share Google Drive file publicly (HTTP ${response.status}).`
    );
    throw new Error(msg);
  }
}

/**
 * Permanently deletes a file from Google Drive.
 * Must only be called after explicit user confirmation in the UI.
 */
export async function deleteGoogleDriveFile(fileId: string): Promise<void> {
  const token = requireAccessToken();
  const response = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }
  );

  if (response.status === 401) {
    cachedAccessToken = null;
    throw new DriveAuthError();
  }

  if (!response.ok && response.status !== 404) {
    const msg = await parseDriveErrorMessage(
      response,
      `Unable to delete Google Drive file (HTTP ${response.status}).`
    );
    throw new Error(msg);
  }
}
