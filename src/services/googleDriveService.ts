import { getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import { auth as primaryAuth } from '../firebase';

export const SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.file',
] as const;

// Dedicated Firebase Auth app configured with the AI Studio Google Drive OAuth project
// so Drive authorization uses the enabled Workspace OAuth client without displacing
// the primary wanluo-movies app/database login session.
const DRIVE_OAUTH_APP_NAME = 'google-drive-oauth';
const DRIVE_OAUTH_CONFIG = {
  projectId: 'gen-lang-client-0149986055',
  appId: '1:44109063582:web:ba8095a6a28750630ba28f',
  apiKey: 'AIzaSyDCKqANrUFsazXGq8JLBCt-5YSR9m6w3FQ',
  authDomain: 'gen-lang-client-0149986055.firebaseapp.com',
  storageBucket: 'gen-lang-client-0149986055.firebasestorage.app',
  messagingSenderId: '44109063582',
  oAuthClientId: '44109063582-4hk22buk2tgad8sn53craih6n0v5edgh.apps.googleusercontent.com',
};

const existingDriveApp = getApps().find((app) => app.name === DRIVE_OAUTH_APP_NAME);
const driveApp = existingDriveApp ?? initializeApp(DRIVE_OAUTH_CONFIG, DRIVE_OAUTH_APP_NAME);
const driveAuth = getAuth(driveApp);

const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.ogg', '.mkv']);
const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.aac', '.m4a', '.ogg', '.flac']);
const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const MAX_DRIVE_VIDEO_BYTES = 1024 * 1024 * 1024; // 1 GB
const MAX_DRIVE_AUDIO_BYTES = 100 * 1024 * 1024; // 100 MB
const MAX_DRIVE_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB

// In-memory OAuth access token cache only — never persisted to localStorage/sessionStorage.
let cachedAccessToken: string | null = null;
let isSigningIn = false;

export class DriveAuthError extends Error {
  readonly needsAuth = true;
  constructor(
    message = 'Google Drive authorization expired or is missing. Sign in with Google to continue.'
  ) {
    super(message);
    this.name = 'DriveAuthError';
  }
}

export type DriveMediaKind = 'video' | 'image' | 'audio';

export interface GoogleDriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  kind: DriveMediaKind;
  sizeBytes: number;
  modifiedTime?: string;
  thumbnailLink?: string;
  webViewLink?: string;
  webContentLink?: string;
  shared: boolean;
  canDelete: boolean;
  streamUrl: string;
  downloadUrl: string;
  previewUrl: string;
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
  const unsubDrive = onAuthStateChanged(driveAuth, (user) => {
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

  const unsubPrimary = onAuthStateChanged(primaryAuth, (user) => {
    if (!user) {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });

  return () => {
    unsubDrive();
    unsubPrimary();
  };
}

export function getGoogleDriveAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearGoogleDriveToken(): void {
  cachedAccessToken = null;
  void driveAuth.signOut().catch(() => undefined);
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
    const result = await signInWithPopup(driveAuth, provider);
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

function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx).toLowerCase() : '';
}

function mapDriveFile(raw: RawDriveFile): GoogleDriveFileItem | null {
  if (!raw.id || !raw.name) return null;
  const mimeType = raw.mimeType || 'application/octet-stream';
  const ext = getExtension(raw.name);
  const kind: DriveMediaKind =
    mimeType.startsWith('image/') || IMAGE_EXTENSIONS.has(ext)
      ? 'image'
      : mimeType.startsWith('audio/') || (AUDIO_EXTENSIONS.has(ext) && !mimeType.startsWith('video/'))
      ? 'audio'
      : 'video';
  const previewUrl = buildDrivePreviewUrl(raw.id);
  const downloadUrl = buildDriveDownloadUrl(raw.id);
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
    streamUrl: kind === 'audio' ? downloadUrl : previewUrl,
    downloadUrl,
    previewUrl,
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
  kind?: 'all' | DriveMediaKind;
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
  } else if (kind === 'audio') {
    clauses.push("mimeType contains 'audio/'");
  } else {
    clauses.push(
      "(mimeType contains 'video/' or mimeType contains 'image/' or mimeType contains 'audio/')"
    );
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

function inferDriveMimeType(file: File, kind: DriveMediaKind): string {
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
  if (kind === 'audio') {
    const map: Record<string, string> = {
      '.mp3': 'audio/mpeg',
      '.wav': 'audio/wav',
      '.aac': 'audio/aac',
      '.m4a': 'audio/mp4',
      '.ogg': 'audio/ogg',
      '.flac': 'audio/flac',
    };
    return map[ext] || 'audio/mpeg';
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
  kind: DriveMediaKind,
  onProgress?: (percent: number) => void
): Promise<GoogleDriveFileItem> {
  const token = requireAccessToken();

  const ext = getExtension(file.name);
  if (kind === 'audio' && file.type.startsWith('video/') && !AUDIO_EXTENSIONS.has(ext)) {
    throw new Error('Music is audio-only. Video files are not allowed.');
  }

  const allowedExts =
    kind === 'video' ? VIDEO_EXTENSIONS : kind === 'audio' ? AUDIO_EXTENSIONS : IMAGE_EXTENSIONS;
  if (!allowedExts.has(ext)) {
    throw new Error(
      kind === 'video'
        ? 'Unsupported video format. Use MP4, WebM, MOV, M4V, OGG, or MKV.'
        : kind === 'audio'
        ? 'Unsupported audio format. Music is audio-only (MP3, WAV, AAC, M4A, OGG, or FLAC).'
        : 'Unsupported image format. Use JPG, PNG, or WebP.'
    );
  }

  if (file.size <= 0) {
    throw new Error('Selected file is empty.');
  }

  const maxBytes =
    kind === 'video'
      ? MAX_DRIVE_VIDEO_BYTES
      : kind === 'audio'
      ? MAX_DRIVE_AUDIO_BYTES
      : MAX_DRIVE_IMAGE_BYTES;
  if (file.size > maxBytes) {
    throw new Error(
      kind === 'video'
        ? 'Video exceeds the 1 GB upload limit.'
        : kind === 'audio'
        ? 'Audio file exceeds the 100 MB upload limit.'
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
