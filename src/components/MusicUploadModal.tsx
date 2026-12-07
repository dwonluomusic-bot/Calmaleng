import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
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
} from 'lucide-react';
import {
  createMusicCatalogItem,
  getPosterProxyUrl,
  isExternalHttpUrl,
  isGoogleDriveFolderUrl,
  normalizeGoogleDrivePosterUrl,
  resolvePosterFromUrl,
  sanitizeMediaUrl,
  sanitizePosterUrl,
  uploadMusicMediaFile,
  validateAudioUrlInput,
} from '../services/firestoreService';

interface MusicUploadModalProps {
  isOpen: boolean;
  user: User | null;
  isAdmin: boolean;
  hasMusicUploadPass: boolean;
  musicUploadExpiresAtMs: number;
  nowMs: number;
  onRequireLogin: () => void;
  onUploaded: (songId: string) => void;
  onClose: () => void;
}

export function MusicUploadModal({
  isOpen,
  user,
  isAdmin,
  hasMusicUploadPass,
  musicUploadExpiresAtMs,
  nowMs,
  onRequireLogin,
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
  const [artworkLocalPreview, setArtworkLocalPreview] = useState<string | null>(null);
  const [artworkUseProxy, setArtworkUseProxy] = useState(false);
  const [artworkPreviewError, setArtworkPreviewError] = useState(false);
  const [artworkPreviewErrorMessage, setArtworkPreviewErrorMessage] = useState<string | null>(null);
  const [artworkResolving, setArtworkResolving] = useState(false);
  const attemptedArtworkResolveRef = useRef<Set<string>>(new Set());
  const latestArtworkInputRef = useRef<string>('');
  latestArtworkInputRef.current = artworkUrl.trim();
  const [uploadProgress, setUploadProgress] = useState<{
    target: 'audio' | 'artwork';
    percent: number;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    return () => {
      if (artworkLocalPreview) {
        URL.revokeObjectURL(artworkLocalPreview);
      }
    };
  }, [artworkLocalPreview]);

  useEffect(() => {
    if (!isOpen) {
      setError('');
      setUploadProgress(null);
      setIsSubmitting(false);
      setArtworkLocalPreview(null);
      setArtworkPreviewError(false);
      setArtworkPreviewErrorMessage(null);
      setArtworkUseProxy(false);
      setArtworkResolving(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const canUpload = Boolean(user && (isAdmin || hasMusicUploadPass));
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
    setError('');
  };

  const handleAudioFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canUpload) return;

    setError('');
    setUploadProgress({ target: 'audio', percent: 0 });
    try {
      const uploadedUrl = await uploadMusicMediaFile(
        file,
        'audio',
        (percent) => setUploadProgress({ target: 'audio', percent }),
        { isAdmin }
      );
      setAudioUrl(uploadedUrl);
      setAudioFileName(file.name);
      if (!title.trim()) {
        const cleanName = file.name.replace(/\.[^.]+$/, '').trim();
        if (cleanName) setTitle(cleanName);
      }
    } catch (err) {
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
    setArtworkLocalPreview(URL.createObjectURL(file));
    setArtworkPreviewError(false);
    setArtworkUseProxy(false);
    setUploadProgress({ target: 'artwork', percent: 0 });
    try {
      const uploadedUrl = await uploadMusicMediaFile(
        file,
        'image',
        (percent) => setUploadProgress({ target: 'artwork', percent }),
        { isAdmin }
      );
      setArtworkUrl(uploadedUrl);
      setArtworkFileName(file.name);
      setArtworkLocalPreview(null);
    } catch (err) {
      setArtworkLocalPreview(null);
      setError(err instanceof Error ? err.message : 'Unable to upload artwork.');
    } finally {
      setUploadProgress(null);
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!user) {
      onRequireLogin();
      return;
    }
    if (!isAdmin && !hasMusicUploadPass) {
      setError('Admin approval or an active upload pass is required to publish songs.');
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
      const safeArtwork = sanitizePosterUrl(artworkUrl);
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

  const normalizedArtworkUrl =
    normalizeGoogleDrivePosterUrl(artworkUrl) || sanitizeMediaUrl(artworkUrl);
  const previewArtwork =
    artworkLocalPreview ||
    (artworkUseProxy && isExternalHttpUrl(normalizedArtworkUrl)
      ? getPosterProxyUrl(normalizedArtworkUrl)
      : normalizedArtworkUrl);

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
              <Music className="w-5 h-5 text-[#ef4444]" aria-hidden="true" />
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
            <div className="mx-auto w-11 h-11 rounded-full bg-[#182235] border border-[#2f3d59] text-[#ef4444] flex items-center justify-center">
              <Lock className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-white">Log in before uploading songs</p>
              <p className="text-xs leading-relaxed text-[#9aa5ba]">
                You must log in to your account before uploading audio songs.
              </p>
            </div>
            <button
              type="button"
              onClick={onRequireLogin}
              className="w-full h-11 rounded-full bg-gradient-to-b from-[#ef4444] to-[#dc2626] text-[#06120d] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-opacity hover:opacity-95"
            >
              <LogIn className="w-4 h-4" aria-hidden="true" />
              <span>Log in to Upload Song</span>
            </button>
          </div>
        ) : (
          <>
            {isAdmin ? (
              <div className="p-3.5 rounded-xl bg-[#162721] border border-[#2a5440] flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#fca5a5]">
                  Admin Account · Free Unlimited Song Uploads (Cloudflare R2)
                </span>
                <Check className="w-4 h-4 text-[#fca5a5] shrink-0" aria-hidden="true" />
              </div>
            ) : hasMusicUploadPass ? (
              <div className="p-3.5 rounded-xl bg-[#162721] border border-[#2a5440] flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#fca5a5]">Upload Pass Active</span>
                <span className="text-[#94c9b0] tabular-nums">Valid until {expiryLabel}</span>
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-[#241c13] border border-[#fb954d]/50 space-y-1.5">
                <p className="text-xs font-semibold text-[#fb954d]">
                  Admin Upload Permission Required
                </p>
                <p className="text-[11px] leading-relaxed text-[#d9c4aa]">
                  Song publishing is currently restricted to site admins. Listening and downloading remain free for everyone.
                </p>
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
                    className="w-full h-10 px-3 rounded-xl bg-[#0e151f] border border-[#242d3e] text-sm text-white placeholder-[#6d778a] disabled:opacity-50 focus:outline-none focus:border-[#ef4444]"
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
                    className="w-full h-10 px-3 rounded-xl bg-[#0e151f] border border-[#242d3e] text-sm text-white tabular-nums disabled:opacity-50 focus:outline-none focus:border-[#ef4444]"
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
                  className="w-full h-10 px-3 rounded-xl bg-[#0e151f] border border-[#242d3e] text-sm text-white placeholder-[#6d778a] disabled:opacity-50 focus:outline-none focus:border-[#ef4444]"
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
                        audioMode === 'direct' ? 'bg-[#1b2436] text-[#ef4444]' : 'text-[#8e98ad]'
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
                        audioMode === 'link' ? 'bg-[#1b2436] text-[#ef4444]' : 'text-[#8e98ad]'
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
                          ? 'border-[#2f3d59] bg-[#131a26] hover:border-[#ef4444] text-white cursor-pointer'
                          : 'border-[#242e42] bg-[#131a26] text-[#6d778a] opacity-50 cursor-not-allowed'
                      }`}
                    >
                      <Upload className="w-4 h-4 text-[#ef4444]" aria-hidden="true" />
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
                      <p className="text-[11px] text-[#fca5a5] truncate">Audio ready: {audioFileName || audioUrl}</p>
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
                    className="w-full h-10 px-3 rounded-xl bg-[#131a26] border border-[#242d3e] text-xs text-white placeholder-[#6d778a] disabled:opacity-50 focus:outline-none focus:border-[#ef4444]"
                  />
                )}
              </div>

              {/* Artwork (External URL or Upload) */}
              <div className="p-3.5 rounded-xl bg-[#0f1622] border border-[#222b3d] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-white">Poster / Artwork (External URL or Upload)</span>
                  <div className="inline-flex rounded-lg bg-[#131a26] border border-[#242e42] p-0.5 text-[11px]">
                    <button
                      type="button"
                      disabled={!canUpload}
                      onClick={() => setArtworkMode('link')}
                      className={`px-2.5 py-1 rounded-md font-medium inline-flex items-center gap-1 transition-colors ${
                        artworkMode === 'link' ? 'bg-[#1b2436] text-[#ef4444]' : 'text-[#8e98ad]'
                      }`}
                    >
                      <Link2 className="w-3 h-3" aria-hidden="true" />
                      <span>External URL</span>
                    </button>
                    <button
                      type="button"
                      disabled={!canUpload}
                      onClick={() => setArtworkMode('direct')}
                      className={`px-2.5 py-1 rounded-md font-medium inline-flex items-center gap-1 transition-colors ${
                        artworkMode === 'direct' ? 'bg-[#1b2436] text-[#ef4444]' : 'text-[#8e98ad]'
                      }`}
                    >
                      <Upload className="w-3 h-3" aria-hidden="true" />
                      <span>Upload</span>
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  {previewArtwork && !(artworkPreviewError && !artworkLocalPreview) && (
                    <img
                      key={previewArtwork}
                      src={previewArtwork}
                      alt={title || 'Song artwork preview'}
                      referrerPolicy="no-referrer"
                      onLoad={() => {
                        setArtworkPreviewError(false);
                        setArtworkPreviewErrorMessage(null);
                        setArtworkResolving(false);
                      }}
                      onError={() => {
                        if (artworkLocalPreview) return;
                        const trimmedArt = artworkUrl.trim();
                        if (isGoogleDriveFolderUrl(trimmedArt)) {
                          setArtworkPreviewErrorMessage(
                            'This is a Google Drive folder link. Open the image file itself, set sharing to "Anyone with the link", and copy the file link.'
                          );
                          setArtworkPreviewError(true);
                          return;
                        }
                        if (isExternalHttpUrl(trimmedArt) && !artworkUseProxy) {
                          let isValidExternalHost = false;
                          try {
                            isValidExternalHost = new URL(trimmedArt).hostname.includes('.');
                          } catch {
                            isValidExternalHost = false;
                          }
                          if (!isValidExternalHost) {
                            setArtworkPreviewError(true);
                            return;
                          }
                          if (!attemptedArtworkResolveRef.current.has(trimmedArt)) {
                            attemptedArtworkResolveRef.current.add(trimmedArt);
                            setArtworkResolving(true);
                            void resolvePosterFromUrl(trimmedArt)
                              .then((resolved) => {
                                if (latestArtworkInputRef.current !== trimmedArt) return;
                                if (
                                  resolved.sourceType === 'webpage' &&
                                  resolved.posterUrl &&
                                  resolved.posterUrl !== trimmedArt
                                ) {
                                  setArtworkUrl(resolved.posterUrl);
                                  setArtworkUseProxy(resolved.posterUrl === normalizedArtworkUrl);
                                  return;
                                }
                                setArtworkUseProxy(true);
                              })
                              .catch((err) => {
                                if (latestArtworkInputRef.current !== trimmedArt) return;
                                const msg = err instanceof Error ? err.message : '';
                                if (msg && !/log in|admin|authentication/i.test(msg)) {
                                  setArtworkPreviewErrorMessage(msg);
                                }
                                setArtworkUseProxy(true);
                              })
                              .finally(() => {
                                if (latestArtworkInputRef.current === trimmedArt) {
                                  setArtworkResolving(false);
                                }
                              });
                            return;
                          }
                          setArtworkUseProxy(true);
                          return;
                        }
                        setArtworkPreviewError(true);
                        if (!artworkPreviewErrorMessage && previewArtwork.startsWith('/api/media/poster-proxy')) {
                          void fetch(previewArtwork)
                            .then(async (res) => {
                              if (res.ok) return;
                              const payload = (await res.json().catch(() => ({}))) as { error?: string };
                              if (payload.error && latestArtworkInputRef.current === trimmedArt) {
                                setArtworkPreviewErrorMessage(payload.error);
                              }
                            })
                            .catch(() => undefined);
                        }
                      }}
                      className="w-12 h-12 rounded-lg object-cover border border-[#2a364d] shrink-0 bg-[#0b1018]"
                    />
                  )}
                  <div className="flex-1 min-w-0">
                    {artworkMode === 'direct' ? (
                      <label
                        className={`w-full h-11 px-3 rounded-xl border border-dashed flex items-center justify-center gap-2 text-xs font-medium transition-colors ${
                          canUpload
                            ? 'border-[#2f3d59] bg-[#131a26] hover:border-[#ef4444] text-white cursor-pointer'
                            : 'border-[#242e42] bg-[#131a26] text-[#6d778a] opacity-50 cursor-not-allowed'
                        }`}
                      >
                        <ImageIcon className="w-4 h-4 text-[#ef4444]" aria-hidden="true" />
                        <span className="truncate">
                          {uploadProgress?.target === 'artwork'
                            ? `Uploading artwork ${uploadProgress.percent}%`
                            : artworkFileName
                            ? `Uploaded: ${artworkFileName}`
                            : 'Choose cover image (Any Format)'}
                        </span>
                        <input
                          type="file"
                          accept="image/*,.jpg,.jpeg,.png,.webp,.jfif,.gif,.avif,.bmp,.ico,.svg,.tif,.tiff,.heic,.heif,.apng,.jp2"
                          className="sr-only"
                          disabled={!canUpload || Boolean(uploadProgress)}
                          onChange={(e) => void handleArtworkFileChange(e)}
                        />
                      </label>
                    ) : (
                      <input
                        type="text"
                        aria-label="Artwork image link"
                        disabled={!canUpload}
                        value={artworkUrl}
                        onChange={(e) => {
                          setArtworkLocalPreview(null);
                          setArtworkPreviewError(false);
                          setArtworkPreviewErrorMessage(null);
                          setArtworkUseProxy(false);
                          setArtworkUrl(e.target.value);
                        }}
                        placeholder="https://.../cover.jpg, Google Drive link, or webpage link"
                        className="w-full h-10 px-3 rounded-xl bg-[#131a26] border border-[#242d3e] text-xs text-white placeholder-[#6d778a] disabled:opacity-50 focus:outline-none focus:border-[#ef4444]"
                      />
                    )}
                  </div>
                </div>
                {artworkResolving && (
                  <p className="text-[11px] text-[#8e98ad]">Resolving artwork preview…</p>
                )}
                {artworkPreviewError && !artworkLocalPreview && !artworkResolving && artworkUrl.trim() && (
                  <p className="text-[11px] text-[#fca5a5]">
                    {artworkPreviewErrorMessage ||
                      'Artwork preview could not load — upload an image or check the URL.'}
                  </p>
                )}
              </div>

              {error && (
                <p className="text-xs text-[#fb7185]" role="alert">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={!canUpload || Boolean(uploadProgress) || isSubmitting}
                className="w-full h-11 rounded-full bg-gradient-to-b from-[#ef4444] to-[#dc2626] disabled:opacity-50 text-[#06120d] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-opacity"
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
