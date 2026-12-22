import { useState } from 'react';
import { Check, Loader2, RefreshCw } from 'lucide-react';
import { auth } from '../firebase';
import { isConvertibleGoogleDriveLink, isDriveMp4ProxyUrl } from '../utils/googleDriveMp4';

interface ConvertDriveResponse {
  fileId?: string;
  mp4Path?: string;
  mp4Url?: string;
  originalFilename?: string;
  detectedExt?: string;
  detectedContentType?: string;
  isMpg?: boolean;
  willTranscodeToMp4?: boolean;
  error?: string;
}

interface DriveToMp4ButtonProps {
  url: string;
  onConverted: (mp4Path: string, meta: ConvertDriveResponse) => void;
  variant?: 'dark' | 'theme';
  compact?: boolean;
}

export function DriveToMp4Button({
  url,
  onConverted,
  variant = 'theme',
  compact = false,
}: DriveToMp4ButtonProps) {
  const [isConverting, setIsConverting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const trimmed = url.trim();
  const showConvert = isConvertibleGoogleDriveLink(trimmed);
  const alreadyConverted = isDriveMp4ProxyUrl(trimmed);

  if (!showConvert && !alreadyConverted) {
    return null;
  }

  const handleConvert = async () => {
    setError(null);
    setNotice(null);
    const currentUser = auth.currentUser;
    if (!currentUser) {
      setError('Log in first to convert this Google Drive link.');
      return;
    }

    setIsConverting(true);
    try {
      const idToken = await currentUser.getIdToken();
      const res = await fetch('/api/media/convert-drive-link', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ url: trimmed }),
      });
      const data = (await res.json().catch(() => ({}))) as ConvertDriveResponse;
      if (!res.ok || !data.mp4Path) {
        throw new Error(data.error || 'Could not convert this Google Drive link to MP4.');
      }
      onConverted(data.mp4Path, data);
      if (data.isMpg) {
        setNotice(`Converted ${data.detectedExt || '.mpg'} to .mp4 link`);
      } else if (data.willTranscodeToMp4) {
        setNotice(`Converted ${data.detectedExt || 'video'} to .mp4 link`);
      } else {
        setNotice('MP4 stream link ready');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Conversion failed.');
    } finally {
      setIsConverting(false);
    }
  };

  if (alreadyConverted) {
    return (
      <span
        className={
          variant === 'dark'
            ? 'inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300'
            : 'inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400'
        }
      >
        <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>{notice || 'Google Drive MP4 link active (auto-converts MPG)'}</span>
      </span>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => void handleConvert()}
        disabled={isConverting}
        className={
          variant === 'dark'
            ? `${compact ? 'h-7 px-2.5 text-[10px]' : 'h-8 px-3 text-[11px]'} rounded-lg bg-[#fb923c]/20 hover:bg-[#fb923c]/30 border border-[#fb923c]/40 font-semibold text-[#fed7aa] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50`
            : `${compact ? 'h-7 px-2.5 text-[10px]' : 'h-8 px-3 text-[11px]'} rounded-lg bg-brand/15 hover:bg-brand/25 border border-brand/35 font-semibold text-brand-ink inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50`
        }
      >
        {isConverting ? (
          <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
        ) : (
          <RefreshCw className="w-3 h-3" aria-hidden="true" />
        )}
        <span>{isConverting ? 'Converting...' : 'Convert MPG → MP4'}</span>
      </button>
      {error && (
        <span
          role="alert"
          className={
            variant === 'dark'
              ? 'text-[11px] text-rose-300'
              : 'text-[11px] text-rose-600 dark:text-rose-400'
          }
        >
          {error}
        </span>
      )}
    </div>
  );
}
