import { ChangeEvent, FormEvent, useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  X,
  Music,
  Upload,
  Link2,
  Lock,
  Check,
  Image as ImageIcon,
  LogIn,
  FolderOpen,
  Share2,
} from 'lucide-react';
import {
  createMusicCatalogItem,
  sanitizeMediaUrl,
  uploadMusicMediaFile,
  validateAudioUrlInput,
} from '../services/firestoreService';
import {
  DriveAuthError,
  getGoogleDriveAccessToken,
  type GoogleDriveFileItem,
  initGoogleDriveAuth,
  shareGoogleDriveFilePublicly,
  signInWithGoogleDrive,
  uploadFileToGoogleDrive,
} from '../services/googleDriveService';
import { GoogleSignInButton } from './GoogleSignInButton';

interface MusicUploadModalProps {
  isOpen: boolean;
  user: User | null;
  isAdmin: boolean;
  hasMusicUploadPass: boolean;
  musicUploadExpiresAtMs: number;
  uploadPriceUgx: number;
  nowMs: number;
  onRequireLogin: () => void;
  onRequireUploadPass: () => void;
  onUploaded: (songId: string) => void;
  onClose: () => void;
}

export function MusicUploadModal({
  isOpen,
  user,
  isAdmin,
  hasMusicUploadPass,
  musicUploadExpiresAtMs,
  uploadPriceUgx,
  nowMs,
  onRequireLogin,
  onRequireUploadPass,
  onUploaded,
  onClose,
}: MusicUploadModalProps) {
  const [artist, setArtist] = useState('');
  const [title, setTitle] = useState('');
  const [year, setYear] = useState(() => String(new Date().getFullYear()));
  const [audioMode, setAudioMode] = useState<'direct' | 'link'>('direct');
  const [artworkMode, setArtworkMode] = useState<'direct' | 'link'>('direct');
  const [audioUrl, setAudioUrl] = useState('');
  const [artworkUrl, setArtworkUrl] = useState('');
  const [audioFileName, setAudioFileName] = useState('');
  const [artworkFileName, setArtworkFileName] = useState('');
  const [driveNeedsAuth, setDriveNeedsAuth] = useState<boolean>(() => !getGoogleDriveAccessToken());
  const [driveConnecting, setDriveConnecting] = useState(false);
  const [uploadedDriveAudio, setUploadedDriveAudio] = useState<GoogleDriveFileItem | null>(null);
  const [uploadedDriveArtwork, setUploadedDriveArtwork] = useState<GoogleDriveFileItem | null>(null);
  const [confirmSharePublic, setConfirmSharePublic] = useState(false);
  const [isSharingPublic, setIsSharingPublic] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    target: 'audio' | 'artwork';
    percent: number;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const unsub = initGoogleDriveAuth(
      () => setDriveNeedsAuth(false),
      () => setDriveNeedsAuth(true)
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!isOpen) {
      setError('');
      setUploadProgress(null);
      setIsSubmitting(false);
      setConfirmSharePublic(false);
    } else {
      setDriveNeedsAuth(!getGoogleDriveAccessToken());
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const canUpload = Boolean(user && (isAdmin || hasMusicUploadPass));
  const useGoogleDriveForUpload = isAdmin;
  const expiryLabel =
    hasMusicUploadPass && musicUploadExpiresAtMs > nowMs
      ? new Date(musicUploadExpiresAtMs).toLocaleDateString()
      : '';

  const resetForm = () => {
    setArtist('');
    setTitle('');
    setYear(String(new Date().getFullYear()));
    setAudioUrl('');
    setArtworkUrl('');
    setAudioFileName('');
    setArtworkFileName('');
    setUploadedDriveAudio(null);
    setUploadedDriveArtwork(null);
    setConfirmSharePublic(false);
    setError('');
  };

  const handleConnectDrive = async () => {
    setError('');
    setDriveConnecting(true);
    try {
      await signInWithGoogleDrive();
      setDriveNeedsAuth(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect Google Drive.');
    } finally {
      setDriveConnecting(false);
    }
  };

  const ensureAdminDriveAuth = async (): Promise<boolean> => {
    if (!useGoogleDriveForUpload || getGoogleDriveAccessToken()) return true;
    setDriveConnecting(true);
    try {
      await signInWithGoogleDrive();
      setDriveNeedsAuth(false);
      return true;
    } catch (err) {
      setDriveNeedsAuth(true);
      setError(
        err instanceof Error
          ? err.message
          : 'Sign in with Google above first to upload songs directly to Google Drive.'
      );
      return false;
    } finally {
      setDriveConnecting(false);
    }
  };

  const handleAudioFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canUpload) return;

    setError('');
    if (!(await ensureAdminDriveAuth())) {
      return;
    }

    setUploadProgress({ target: 'audio', percent: 0 });
    try {
      if (useGoogleDriveForUpload) {
        const uploaded = await uploadFileToGoogleDrive(file, 'audio', (percent) =>
          setUploadProgress({ target: 'audio', percent })
        );
        setUploadedDriveAudio(uploaded);
        setAudioUrl(uploaded.downloadUrl);
      } else {
        const uploadedUrl = await uploadMusicMediaFile(
          file,
          'audio',
          (percent) => setUploadProgress({ target: 'audio', percent }),
          { isAdmin }
        );
        setUploadedDriveAudio(null);
        setAudioUrl(uploadedUrl);
      }
      setAudioFileName(file.name);
      if (!title.trim()) {
        const cleanName = file.name.replace(/\.[^.]+$/, '').trim();
        if (cleanName) setTitle(cleanName);
      }
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setDriveNeedsAuth(true);
      }
      setError(err instanceof Error ? err.message : 'Unable to upload song file.');
    } finally {
      setUploadProgress(null);
    }
  };

  const handleArtworkFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canUpload) return;

    setError('');
    if (!(await ensureAdminDriveAuth())) {
      return;
    }

    setUploadProgress({ target: 'artwork', percent: 0 });
    try {
      if (useGoogleDriveForUpload) {
        const uploaded = await uploadFileToGoogleDrive(file, 'image', (percent) =>
          setUploadProgress({ target: 'artwork', percent })
        );
        setUploadedDriveArtwork(uploaded);
        setArtworkUrl(uploaded.posterUrl);
      } else {
        const uploadedUrl = await uploadMusicMediaFile(
          file,
          'image',
          (percent) => setUploadProgress({ target: 'artwork', percent }),
          { isAdmin }
        );
        setUploadedDriveArtwork(null);
        setArtworkUrl(uploadedUrl);
      }
      setArtworkFileName(file.name);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setDriveNeedsAuth(true);
      }
      setError(err instanceof Error ? err.message : 'Unable to upload artwork.');
    } finally {
      setUploadProgress(null);
    }
  };

  const unsharedDriveFiles = [uploadedDriveAudio, uploadedDriveArtwork].filter(
    (f): f is GoogleDriveFileItem => Boolean(f && !f.shared)
  );

  const handleConfirmShareDriveFiles = async () => {
    if (unsharedDriveFiles.length === 0) return;
    setError('');
    setIsSharingPublic(true);
    try {
      for (const file of unsharedDriveFiles) {
        await shareGoogleDriveFilePublicly(file.id);
      }
      if (uploadedDriveAudio) {
        setUploadedDriveAudio({ ...uploadedDriveAudio, shared: true });
      }
      if (uploadedDriveArtwork) {
        setUploadedDriveArtwork({ ...uploadedDriveArtwork, shared: true });
      }
      setConfirmSharePublic(false);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setDriveNeedsAuth(true);
      }
      setError(err instanceof Error ? err.message : 'Unable to share Google Drive files publicly.');
    } finally {
      setIsSharingPublic(false);
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!user) {
      onRequireLogin();
      return;
    }
    if (!isAdmin && !hasMusicUploadPass) {
      onRequireUploadPass();
      return;
    }

    setError('');
    try {
      const cleanArtist = artist.trim();
      const cleanTitle = title.trim();
      if (!cleanArtist) {
        setError('Enter the artist name.');
        return;
      }
      if (!cleanTitle) {
        setError('Enter the song title.');
        return;
      }
      const safeAudio = validateAudioUrlInput(audioUrl);
      const safeArtwork = sanitizeMediaUrl(artworkUrl);
      if (!safeArtwork) {
        setError('Upload artwork or paste an artwork image link.');
        return;
      }
      const parsedYear = Number(year);
      if (!Number.isFinite(parsedYear) || parsedYear < 1900 || parsedYear > 2100) {
        setError('Enter a valid release year.');
        return;
      }

      setIsSubmitting(true);
      const createdId = await createMusicCatalogItem({
        artist: cleanArtist,
        title: cleanTitle,
        audioUrl: safeAudio,
        artworkUrl: safeArtwork,
        year: parsedYear,
        uploadedBy: user.uid,
      });
      resetForm();
      onUploaded(createdId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish song.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const previewArtwork = sanitizeMediaUrl(artworkUrl);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="music-upload-modal-title"
    >
      <div
        className="w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-[#131a26] border border-[#242e42] p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="music-upload-modal-title"
              className="font-display text-lg sm:text-xl font-bold text-white flex items-center gap-2"
            >
              <Music className="w-5 h-5 text-[#00e2a1]" aria-hidden="true" />
              <span>Upload Song (Audio Only)</span>
            </h2>
            <p className="mt-1 text-xs text-[#8e98ad]">
              Users upload audio songs only. Listeners can play and download songs for free with exact name &amp; artwork.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close music upload modal"
            className="w-10 h-10 rounded-full bg-[#1b2333] hover:bg-[#242f45] text-[#94a3b8] hover:text-white flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!user ? (
          <div className="rounded-xl border border-[#2a364d] bg-[#0f1622] p-5 text-center space-y-3">
            <div className="mx-auto w-11 h-11 rounded-full bg-[#182235] border border-[#2f3d59] text-[#00e2a1] flex items-center justify-center">
              <Lock className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-white">Log in before uploading songs</p>
              <p className="text-xs leading-relaxed text-[#9aa5ba]">
                You must log in to your account first. Uploading songs is {uploadPriceUgx.toLocaleString()} UGX for 2 months for members and free for admins.
              </p>
            </div>
            <button
              type="button"
              onClick={onRequireLogin}
              className="w-full h-11 rounded-full bg-gradient-to-b from-[#00e2a1] to-[#00c48c] text-[#06120d] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-opacity hover:opacity-95"
            >
              <LogIn className="w-4 h-4" aria-hidden="true" />
              <span>Log in to Upload Song</span>
            </button>
          </div>
        ) : (
          <>
            {isAdmin ? (
              <div className="space-y-2.5">
                <div className="p-3.5 rounded-xl bg-[#162721] border border-[#2a5440] flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#6ee7b7]">
                    Admin Account · Google Drive Storage Default
                  </span>
                  <Check className="w-4 h-4 text-[#6ee7b7] shrink-0" aria-hidden="true" />
                </div>

                {driveNeedsAuth ? (
                  <div className="p-3.5 rounded-xl bg-[#0f1622] border border-[#2a3b57] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <FolderOpen className="w-4 h-4 text-[#6ee7b7] shrink-0 mt-0.5" aria-hidden="true" />
                      <p className="text-xs text-[#b7c0d1]">
                        Sign in with Google to save uploaded songs and artwork directly to your Google Drive.
                      </p>
                    </div>
                    <GoogleSignInButton
                      disabled={driveConnecting}
                      onClick={() => void handleConnectDrive()}
                      label={driveConnecting ? 'Connecting...' : 'Sign in with Google'}
                      className="shrink-0"
                    />
                  </div>
                ) : (
                  <div className="px-3.5 py-2.5 rounded-xl bg-[#0f1622] border border-[#22344d] flex items-center justify-between gap-2 text-xs text-[#9aa5ba]">
                    <span className="inline-flex items-center gap-1.5 text-[#6ee7b7] font-medium">
                      <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                      Google Drive connected for uploads
                    </span>
                  </div>
                )}
              </div>
            ) : hasMusicUploadPass ? (
              <div className="p-3.5 rounded-xl bg-[#162721] border border-[#2a5440] flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#6ee7b7]">2-Month Music Upload Pass Active</span>
                <span className="text-[#94c9b0] tabular-nums">Valid until {expiryLabel}</span>
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-[#241c13] border border-[#fb954d]/50 space-y-3">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-[#fb954d]">
                    Music Upload Pass Required · {uploadPriceUgx.toLocaleString()} UGX for 2 Months
                  </p>
                  <p className="text-[11px] leading-relaxed text-[#d9c4aa]">
                    Activate your 2-month upload pass to upload audio songs directly or by link. Listening and downloading remain free for everyone.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onRequireUploadPass}
                  className="w-full h-10 rounded-full bg-gradient-to-b from-yellow-400 to-amber-500 hover:from-yellow-300 hover:to-amber-400 text-gray-950 text-xs font-semibold tabular-nums transition-all active:scale-[0.98]"
                >
                  Pay {uploadPriceUgx.toLocaleString()} UGX (2 Months Upload)
                </button>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="music-artist" className="block text-xs text-[#9aa5ba] mb-1">
                    Artist name
                  </label>
                  <input
                    id="music-artist"
                    type="text"
                    required
                    disabled={!canUpload}
                    value={artist}
                    onChange={(e) => setArtist(e.target.value)}
                    placeholder="e.g. Eddy Kenzo"
                    className="w-full h-10 px-3 rounded-xl bg-[#0e151f] border border-[#242d3e] text-sm text-white placeholder-[#6d778a] disabled:opacity-50 focus:outline-none focus:border-[#00e2a1]"
                  />
                </div>

                <div>
                  <label htmlFor="music-year" className="block text-xs text-[#9aa5ba] mb-1">
                    Year
                  </label>
                  <input
                    id="music-year"
                    type="number"
                    min={1900}
                    max={2100}
                    required
                    disabled={!canUpload}
                    value={year}
                    onChange={(e) => setYear(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-[#0e151f] border border-[#242d3e] text-sm text-white tabular-nums disabled:opacity-50 focus:outline-none focus:border-[#00e2a1]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="music-title" className="block text-xs text-[#9aa5ba] mb-1">
                  Song title <span className="text-[#6d778a]">(kept exact on playback &amp; download)</span>
                </label>
                <input
                  id="music-title"
                  type="text"
                  required
                  disabled={!canUpload}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Exact song name"
                  className="w-full h-10 px-3 rounded-xl bg-[#0e151f] border border-[#242d3e] text-sm text-white placeholder-[#6d778a] disabled:opacity-50 focus:outline-none focus:border-[#00e2a1]"
                />
              </div>

              {/* Song File (Direct Upload or Link) */}
              <div className="p-3.5 rounded-xl bg-[#0f1622] border border-[#222b3d] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-white">Song file (Audio Only)</span>
                  <div className="inline-flex rounded-lg bg-[#131a26] border border-[#242e42] p-0.5 text-[11px]">
                    <button
                      type="button"
                      disabled={!canUpload}
                      onClick={() => setAudioMode('direct')}
                      className={`px-2.5 py-1 rounded-md font-medium inline-flex items-center gap-1 transition-colors ${
                        audioMode === 'direct' ? 'bg-[#1b2436] text-[#00e2a1]' : 'text-[#8e98ad]'
                      }`}
                    >
                      <Upload className="w-3 h-3" aria-hidden="true" />
                      <span>Direct upload</span>
                    </button>
                    <button
                      type="button"
                      disabled={!canUpload}
                      onClick={() => setAudioMode('link')}
                      className={`px-2.5 py-1 rounded-md font-medium inline-flex items-center gap-1 transition-colors ${
                        audioMode === 'link' ? 'bg-[#1b2436] text-[#00e2a1]' : 'text-[#8e98ad]'
                      }`}
                    >
                      <Link2 className="w-3 h-3" aria-hidden="true" />
                      <span>Link</span>
                    </button>
                  </div>
                </div>

                {audioMode === 'direct' ? (
                  <div className="space-y-2">
                    <label
                      className={`w-full h-11 px-3 rounded-xl border border-dashed flex items-center justify-center gap-2 text-xs font-medium transition-colors ${
                        canUpload
                          ? 'border-[#2f3d59] bg-[#131a26] hover:border-[#00e2a1] text-white cursor-pointer'
                          : 'border-[#242e42] bg-[#131a26] text-[#6d778a] opacity-50 cursor-not-allowed'
                      }`}
                    >
                      <Upload className="w-4 h-4 text-[#00e2a1]" aria-hidden="true" />
                      <span className="truncate">
                        {uploadProgress?.target === 'audio'
                          ? `Uploading audio ${uploadProgress.percent}%`
                          : audioFileName
                          ? `Uploaded: ${audioFileName}`
                          : 'Choose audio file (.mp3, .wav, .aac, .m4a, .ogg, .flac)'}
                      </span>
                      <input
                        type="file"
                        accept=".mp3,.wav,.aac,.m4a,.ogg,.flac,audio/*"
                        className="sr-only"
                        disabled={!canUpload || Boolean(uploadProgress)}
                        onChange={(e) => void handleAudioFileChange(e)}
                      />
                    </label>
                    {audioUrl && (
                      <p className="text-[11px] text-[#6ee7b7] truncate">Audio ready: {audioFileName || audioUrl}</p>
                    )}
                  </div>
                ) : (
                  <input
                    type="url"
                    aria-label="Audio file link"
                    disabled={!canUpload}
                    value={audioUrl}
                    onChange={(e) => setAudioUrl(e.target.value)}
                    placeholder="https://.../song.mp3"
                    className="w-full h-10 px-3 rounded-xl bg-[#131a26] border border-[#242d3e] text-xs text-white placeholder-[#6d778a] disabled:opacity-50 focus:outline-none focus:border-[#00e2a1]"
                  />
                )}
              </div>

              {/* Artwork (Direct Upload or Link) */}
              <div className="p-3.5 rounded-xl bg-[#0f1622] border border-[#222b3d] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-white">Artwork</span>
                  <div className="inline-flex rounded-lg bg-[#131a26] border border-[#242e42] p-0.5 text-[11px]">
                    <button
                      type="button"
                      disabled={!canUpload}
                      onClick={() => setArtworkMode('direct')}
                      className={`px-2.5 py-1 rounded-md font-medium inline-flex items-center gap-1 transition-colors ${
                        artworkMode === 'direct' ? 'bg-[#1b2436] text-[#00e2a1]' : 'text-[#8e98ad]'
                      }`}
                    >
                      <Upload className="w-3 h-3" aria-hidden="true" />
                      <span>Direct upload</span>
                    </button>
                    <button
                      type="button"
                      disabled={!canUpload}
                      onClick={() => setArtworkMode('link')}
                      className={`px-2.5 py-1 rounded-md font-medium inline-flex items-center gap-1 transition-colors ${
                        artworkMode === 'link' ? 'bg-[#1b2436] text-[#00e2a1]' : 'text-[#8e98ad]'
                      }`}
                    >
                      <Link2 className="w-3 h-3" aria-hidden="true" />
                      <span>Link</span>
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  {previewArtwork && (
                    <img
                      src={previewArtwork}
                      alt={title || 'Song artwork preview'}
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded-lg object-cover border border-[#2a364d] shrink-0 bg-[#0b1018]"
                    />
                  )}
                  <div className="flex-1 min-w-0">
                    {artworkMode === 'direct' ? (
                      <label
                        className={`w-full h-11 px-3 rounded-xl border border-dashed flex items-center justify-center gap-2 text-xs font-medium transition-colors ${
                          canUpload
                            ? 'border-[#2f3d59] bg-[#131a26] hover:border-[#00e2a1] text-white cursor-pointer'
                            : 'border-[#242e42] bg-[#131a26] text-[#6d778a] opacity-50 cursor-not-allowed'
                        }`}
                      >
                        <ImageIcon className="w-4 h-4 text-[#00e2a1]" aria-hidden="true" />
                        <span className="truncate">
                          {uploadProgress?.target === 'artwork'
                            ? `Uploading artwork ${uploadProgress.percent}%`
                            : artworkFileName
                            ? `Uploaded: ${artworkFileName}`
                            : 'Choose cover image (.jpg, .png, .webp)'}
                        </span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="sr-only"
                          disabled={!canUpload || Boolean(uploadProgress)}
                          onChange={(e) => void handleArtworkFileChange(e)}
                        />
                      </label>
                    ) : (
                      <input
                        type="url"
                        aria-label="Artwork image link"
                        disabled={!canUpload}
                        value={artworkUrl}
                        onChange={(e) => setArtworkUrl(e.target.value)}
                        placeholder="https://.../cover.jpg"
                        className="w-full h-10 px-3 rounded-xl bg-[#131a26] border border-[#242d3e] text-xs text-white placeholder-[#6d778a] disabled:opacity-50 focus:outline-none focus:border-[#00e2a1]"
                      />
                    )}
                  </div>
                </div>
              </div>

              {unsharedDriveFiles.length > 0 && (
                <div className="p-3 rounded-xl bg-[#241c13] border border-[#fb954d]/40 space-y-2 text-xs">
                  <p className="text-[#fde68a]">
                    {unsharedDriveFiles.length === 1
                      ? 'Your newly uploaded Google Drive file is currently private.'
                      : `Your ${unsharedDriveFiles.length} newly uploaded Google Drive files are currently private.`}{' '}
                    Share publicly so all listeners can stream and see artwork.
                  </p>
                  {confirmSharePublic ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isSharingPublic}
                        onClick={() => void handleConfirmShareDriveFiles()}
                        className="h-8 px-3 rounded-lg bg-[#fb954d] hover:bg-[#fca364] text-white text-[11px] font-semibold"
                      >
                        {isSharingPublic
                          ? 'Sharing...'
                          : `Confirm Public Share (${unsharedDriveFiles.length})`}
                      </button>
                      <button
                        type="button"
                        disabled={isSharingPublic}
                        onClick={() => setConfirmSharePublic(false)}
                        className="h-8 px-3 rounded-lg bg-[#1a2436] text-[#d4d9e4] text-[11px]"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmSharePublic(true)}
                      className="h-8 px-3 rounded-lg bg-[#1a2436] hover:bg-[#233048] border border-[#2a3b57] text-[#6ee7b7] text-[11px] font-medium inline-flex items-center gap-1.5"
                    >
                      <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Share Publicly on Google Drive</span>
                    </button>
                  )}
                </div>
              )}

              {error && (
                <p className="text-xs text-[#fb7185]" role="alert">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={!canUpload || Boolean(uploadProgress) || isSubmitting}
                className="w-full h-11 rounded-full bg-gradient-to-b from-[#00e2a1] to-[#00c48c] disabled:opacity-50 text-[#06120d] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-opacity"
              >
                <Check className="w-4 h-4" aria-hidden="true" />
                <span>{isSubmitting ? 'Publishing Song…' : 'Publish Song'}</span>
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
