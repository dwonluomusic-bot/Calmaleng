import { ChangeEvent, FormEvent, useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  X,
  Music,
  Upload,
  Link2,
  Lock,
  Check,
  LogIn,
} from 'lucide-react';
import {
  createMusicCatalogItem,
  uploadAdminMediaFile,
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
  onRequireLogin,
  onUploaded,
  onClose,
}: MusicUploadModalProps) {
  const [artist, setArtist] = useState('');
  const [title, setTitle] = useState('');
  const [year, setYear] = useState(() => String(new Date().getFullYear()));
  const [videoMode, setVideoMode] = useState<'direct' | 'link'>('direct');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoFileName, setVideoFileName] = useState('');
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) {
      setError('');
      setUploadProgress(null);
      setIsSubmitting(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const canUpload = Boolean(user && isAdmin);

  const resetForm = () => {
    setArtist('');
    setTitle('');
    setYear(String(new Date().getFullYear()));
    setVideoUrl('');
    setVideoFileName('');
    setError('');
  };

  const handleVideoFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canUpload) return;

    setError('');
    setUploadProgress(0);
    try {
      const uploadedUrl = await uploadAdminMediaFile(
        file,
        'video',
        (percent) => setUploadProgress(percent),
        { preferredProvider: 'auto' }
      );
      setVideoUrl(uploadedUrl);
      setVideoFileName(file.name);
      if (!title.trim()) {
        const cleanName = file.name.replace(/\.[^.]+$/, '').trim();
        if (cleanName) setTitle(cleanName);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload music video file.');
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
    if (!isAdmin) {
      setError('Only admin users can upload music videos.');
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
        setError('Enter the music video title.');
        return;
      }
      const safeVideo = validateAudioUrlInput(videoUrl);
      const parsedYear = Number(year);
      if (!Number.isFinite(parsedYear) || parsedYear < 1900 || parsedYear > 2100) {
        setError('Enter a valid release year.');
        return;
      }

      setIsSubmitting(true);
      const createdId = await createMusicCatalogItem({
        artist: cleanArtist,
        title: cleanTitle,
        audioUrl: safeVideo,
        artworkUrl: '/images/wanluo-movies-logo.png',
        year: parsedYear,
        uploadedBy: user.uid,
      });
      resetForm();
      onUploaded(createdId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish music video.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-md p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="music-upload-modal-title"
    >
      <div
        className="w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-[#f4f5f8] text-slate-900 border border-white/80 p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="music-upload-modal-title"
              className="font-display text-lg sm:text-xl font-bold text-slate-900 flex items-center gap-2"
            >
              <Music className="w-5 h-5 text-[#ea580c]" aria-hidden="true" />
              <span>Upload Music Video</span>
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Admin-only upload for music videos with direct file upload or Google Drive video links. No poster needed.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close music video upload modal"
            className="w-10 h-10 rounded-full bg-white hover:bg-slate-50 border border-slate-200/80 text-slate-600 hover:text-slate-900 shadow-sm flex items-center justify-center shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!user ? (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 text-center shadow-sm space-y-3">
            <div className="mx-auto w-11 h-11 rounded-full bg-orange-50 border border-orange-200 text-[#ea580c] flex items-center justify-center">
              <Lock className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900">Log in as admin to upload music videos</p>
              <p className="text-xs leading-relaxed text-slate-600">
                You must log in to your admin account before uploading music videos.
              </p>
            </div>
            <button
              type="button"
              onClick={onRequireLogin}
              className="w-full h-11 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-sm font-semibold shadow-sm inline-flex items-center justify-center gap-2 transition-colors"
            >
              <LogIn className="w-4 h-4" aria-hidden="true" />
              <span>Log in to Admin Account</span>
            </button>
          </div>
        ) : !isAdmin ? (
          <div className="p-4 rounded-2xl bg-orange-50 border border-orange-200 space-y-2 text-center">
            <p className="text-xs font-semibold text-[#ea580c]">
              Admin Access Required
            </p>
            <p className="text-[11px] leading-relaxed text-slate-600">
              Only site administrators are permitted to upload music videos.
            </p>
          </div>
        ) : (
          <>
            <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-emerald-800">
                Admin Account · Music Video Upload Active
              </span>
              <Check className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="music-artist" className="block text-xs font-medium text-slate-700 mb-1">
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
                    className="w-full h-10 px-3 rounded-xl bg-white border border-slate-200 text-sm text-slate-900 placeholder-slate-400 shadow-sm disabled:opacity-50 focus:outline-none focus:border-[#ea580c] focus:ring-2 focus:ring-[#ea580c]/20"
                  />
                </div>

                <div>
                  <label htmlFor="music-year" className="block text-xs font-medium text-slate-700 mb-1">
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
                    className="w-full h-10 px-3 rounded-xl bg-white border border-slate-200 text-sm text-slate-900 tabular-nums shadow-sm disabled:opacity-50 focus:outline-none focus:border-[#ea580c] focus:ring-2 focus:ring-[#ea580c]/20"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="music-title" className="block text-xs font-medium text-slate-700 mb-1">
                  Music video title
                </label>
                <input
                  id="music-title"
                  type="text"
                  required
                  disabled={!canUpload}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Exact music video name"
                  className="w-full h-10 px-3 rounded-xl bg-white border border-slate-200 text-sm text-slate-900 placeholder-slate-400 shadow-sm disabled:opacity-50 focus:outline-none focus:border-[#ea580c] focus:ring-2 focus:ring-[#ea580c]/20"
                />
              </div>

              {/* Video File Source (Direct Upload or Google Drive Link) */}
              <div className="p-3.5 rounded-2xl bg-white border border-slate-200/80 shadow-sm space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900">Music Video Source (Direct Upload or Google Drive)</span>
                  <div className="inline-flex rounded-lg bg-slate-100 border border-slate-200 p-0.5 text-[11px]">
                    <button
                      type="button"
                      disabled={!canUpload}
                      onClick={() => setVideoMode('direct')}
                      className={`px-2.5 py-1 rounded-md font-semibold inline-flex items-center gap-1 transition-colors ${
                        videoMode === 'direct' ? 'bg-white text-[#ea580c] shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      <Upload className="w-3 h-3" aria-hidden="true" />
                      <span>Direct upload</span>
                    </button>
                    <button
                      type="button"
                      disabled={!canUpload}
                      onClick={() => setVideoMode('link')}
                      className={`px-2.5 py-1 rounded-md font-semibold inline-flex items-center gap-1 transition-colors ${
                        videoMode === 'link' ? 'bg-white text-[#ea580c] shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      <Link2 className="w-3 h-3" aria-hidden="true" />
                      <span>Google Drive Link</span>
                    </button>
                  </div>
                </div>

                {videoMode === 'direct' ? (
                  <div className="space-y-2">
                    <label
                      className={`w-full h-11 px-3 rounded-xl border border-dashed flex items-center justify-center gap-2 text-xs font-medium transition-colors ${
                        canUpload
                          ? 'border-slate-300 bg-slate-50 hover:border-[#ea580c] hover:bg-orange-50/40 text-slate-800 cursor-pointer'
                          : 'border-slate-200 bg-slate-50 text-slate-400 opacity-50 cursor-not-allowed'
                      }`}
                    >
                      <Upload className="w-4 h-4 text-[#ea580c]" aria-hidden="true" />
                      <span className="truncate">
                        {uploadProgress !== null
                          ? `Uploading music video ${uploadProgress}%`
                          : videoFileName
                          ? `Uploaded: ${videoFileName}`
                          : 'Choose video file (.mp4, .webm, .mov, .m4v)'}
                      </span>
                      <input
                        type="file"
                        accept=".mp4,.webm,.mov,.m4v,video/*"
                        className="sr-only"
                        disabled={!canUpload || uploadProgress !== null}
                        onChange={(e) => void handleVideoFileChange(e)}
                      />
                    </label>
                    {videoUrl && (
                      <p className="text-[11px] font-medium text-[#ea580c] truncate">Video ready: {videoFileName || videoUrl}</p>
                    )}
                  </div>
                ) : (
                  <input
                    type="url"
                    aria-label="Google Drive video link"
                    disabled={!canUpload}
                    value={videoUrl}
                    onChange={(e) => setVideoUrl(e.target.value)}
                    placeholder="https://drive.google.com/file/d/... or video link"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder-slate-400 disabled:opacity-50 focus:outline-none focus:border-[#ea580c] focus:ring-2 focus:ring-[#ea580c]/20"
                  />
                )}
              </div>

              {error && (
                <p className="text-xs text-rose-600 font-medium" role="alert">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={!canUpload || uploadProgress !== null || isSubmitting}
                className="w-full h-11 rounded-full bg-[#ea580c] hover:bg-[#c2410c] disabled:opacity-50 text-white text-sm font-bold shadow-lg shadow-[#ea580c]/20 inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Check className="w-4 h-4" aria-hidden="true" />
                <span>{isSubmitting ? 'Publishing Music Video…' : 'Publish Music Video'}</span>
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
