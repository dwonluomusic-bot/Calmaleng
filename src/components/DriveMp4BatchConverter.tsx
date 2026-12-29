import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Film, Loader2, RefreshCw } from 'lucide-react';
import type { CatalogItem, Episode } from '../data/catalog';
import { getApiAuthHeaders, getCurrentNeonUser } from '../services/neonAuth';
import { auth } from '../firebase';
import { upsertCatalogItem } from '../services/firestoreService';
import {
  buildGoogleDriveMp4Path,
  isConvertibleGoogleDriveLink,
  isDriveMp4ProxyUrl,
  isMpgVideoUrl,
} from '../utils/googleDriveMp4';

interface ConvertDriveResponse {
  mp4Path?: string;
  detectedExt?: string;
  originalFilename?: string;
  isMpg?: boolean;
  willTranscodeToMp4?: boolean;
  error?: string;
}

interface BatchIssue {
  title: string;
  message: string;
}

interface BatchSummary {
  checked: number;
  convertedMovies: number;
  convertedLinks: number;
  alreadyMp4: number;
  issues: BatchIssue[];
}

interface DriveMp4BatchConverterProps {
  catalog: CatalogItem[];
  onRefreshCatalog?: () => Promise<void> | void;
  compact?: boolean;
}

function collectCatalogDriveLinks(item: CatalogItem): string[] {
  if (item.type === 'music') return [];
  const urls: string[] = [];
  if (item.streamUrl) urls.push(item.streamUrl);
  if (item.downloadUrl) urls.push(item.downloadUrl);
  if (Array.isArray(item.episodes)) {
    for (const ep of item.episodes) {
      if (ep.streamUrl) urls.push(ep.streamUrl);
      if (ep.downloadUrl) urls.push(ep.downloadUrl);
    }
  }
  return urls;
}

export function DriveMp4BatchConverter({
  catalog,
  onRefreshCatalog,
  compact = false,
}: DriveMp4BatchConverterProps) {
  const [isRunning, setIsRunning] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [summary, setSummary] = useState<BatchSummary | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const stats = useMemo(() => {
    let pendingDriveMovies = 0;
    let alreadyConvertedMovies = 0;
    let explicitMpgMovies = 0;
    let totalPendingLinks = 0;

    for (const item of catalog) {
      if (item.type === 'music') continue;
      const urls = collectCatalogDriveLinks(item);
      const convertibleUrls = urls.filter((u) => isConvertibleGoogleDriveLink(u));
      const hasAlreadyConverted = urls.some((u) => isDriveMp4ProxyUrl(u));
      const hasExplicitMpg = urls.some((u) => isMpgVideoUrl(u));
      if (convertibleUrls.length > 0) {
        pendingDriveMovies += 1;
        totalPendingLinks += new Set(convertibleUrls).size;
      } else if (hasAlreadyConverted) {
        alreadyConvertedMovies += 1;
      }
      if (hasExplicitMpg) {
        explicitMpgMovies += 1;
      }
    }

    return {
      pendingDriveMovies,
      alreadyConvertedMovies,
      explicitMpgMovies,
      totalPendingLinks,
    };
  }, [catalog]);

  const runBatchConversion = async (mode: 'mpg-only' | 'all-drive') => {
    if (!auth.currentUser && !getCurrentNeonUser()) {
      setErrorBanner('Please log in as admin before converting catalog links.');
      return;
    }

    const candidates = catalog.filter(
      (item) =>
        item.type !== 'music' &&
        collectCatalogDriveLinks(item).some((u) => isConvertibleGoogleDriveLink(u))
    );

    if (candidates.length === 0) {
      setSummary({
        checked: 0,
        convertedMovies: 0,
        convertedLinks: 0,
        alreadyMp4: stats.alreadyConvertedMovies,
        issues: [],
      });
      return;
    }

    setIsRunning(true);
    setErrorBanner(null);
    setSummary(null);

    const probeCache = new Map<string, ConvertDriveResponse>();
    const issues: BatchIssue[] = [];
    let checkedCount = 0;
    let convertedMovies = 0;
    let convertedLinks = 0;
    let alreadyMp4 = 0;

    try {
      const authHeaders = await getApiAuthHeaders(false);
      if (!authHeaders.Authorization) {
        setErrorBanner('Please log in as admin before converting catalog links.');
        return;
      }

      const resolveConvertedUrl = async (
        rawUrl: string,
        title: string
      ): Promise<{ nextUrl: string; changed: boolean }> => {
        if (!isConvertibleGoogleDriveLink(rawUrl)) {
          return { nextUrl: rawUrl, changed: false };
        }

        // Fast path: explicit .mpg/.mpeg Google Drive link converts immediately
        if (isMpgVideoUrl(rawUrl)) {
          const mp4Path = buildGoogleDriveMp4Path(rawUrl);
          if (mp4Path) {
            return { nextUrl: mp4Path, changed: true };
          }
        }

        if (mode === 'all-drive') {
          let cached = probeCache.get(rawUrl);
          if (!cached) {
            const res = await fetch('/api/media/convert-drive-link', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...authHeaders,
              },
              body: JSON.stringify({ url: rawUrl }),
            });
            cached = (await res.json().catch(() => ({}))) as ConvertDriveResponse;
            if (!res.ok || !cached.mp4Path) {
              issues.push({
                title,
                message: cached.error || 'Could not reach Google Drive file.',
              });
              // Still fall back to canonical /api/media/drive-mp4/<id>.mp4 only if not private? No — keep original and report issue.
              return { nextUrl: rawUrl, changed: false };
            }
            probeCache.set(rawUrl, cached);
          }
          if (cached.mp4Path) {
            return { nextUrl: cached.mp4Path, changed: true };
          }
          return { nextUrl: rawUrl, changed: false };
        }

        // mpg-only mode: probe Google Drive to detect .mpg/.mpeg or non-native formats
        let cached = probeCache.get(rawUrl);
        if (!cached) {
          const res = await fetch('/api/media/convert-drive-link', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...authHeaders,
            },
            body: JSON.stringify({ url: rawUrl }),
          });
          cached = (await res.json().catch(() => ({}))) as ConvertDriveResponse;
          if (!res.ok || !cached.mp4Path) {
            issues.push({
              title,
              message: cached.error || 'Could not inspect Google Drive file.',
            });
            return { nextUrl: rawUrl, changed: false };
          }
          probeCache.set(rawUrl, cached);
        }

        if (cached.isMpg || cached.willTranscodeToMp4) {
          return { nextUrl: cached.mp4Path!, changed: true };
        }
        alreadyMp4 += 1;
        return { nextUrl: rawUrl, changed: false };
      };

      for (let i = 0; i < candidates.length; i += 1) {
        const item = candidates[i];
        checkedCount += 1;
        setProgressText(`Checking ${i + 1} of ${candidates.length}: ${item.title}...`);

        let itemChanged = false;
        let nextStreamUrl = item.streamUrl;
        let nextDownloadUrl = item.downloadUrl;
        let nextEpisodes: Episode[] | undefined = item.episodes;

        if (item.streamUrl && isConvertibleGoogleDriveLink(item.streamUrl)) {
          const res = await resolveConvertedUrl(item.streamUrl, item.title);
          if (res.changed) {
            nextStreamUrl = res.nextUrl;
            itemChanged = true;
            convertedLinks += 1;
          }
        }

        if (item.downloadUrl && isConvertibleGoogleDriveLink(item.downloadUrl)) {
          if (item.downloadUrl === item.streamUrl && itemChanged && nextStreamUrl) {
            nextDownloadUrl = nextStreamUrl;
            convertedLinks += 1;
          } else {
            const res = await resolveConvertedUrl(item.downloadUrl, item.title);
            if (res.changed) {
              nextDownloadUrl = res.nextUrl;
              itemChanged = true;
              convertedLinks += 1;
            }
          }
        }

        if (Array.isArray(item.episodes) && item.episodes.length > 0) {
          const updatedEps: Episode[] = [];
          let epsChanged = false;
          for (const ep of item.episodes) {
            let epStream = ep.streamUrl;
            let epDownload = ep.downloadUrl;
            if (ep.streamUrl && isConvertibleGoogleDriveLink(ep.streamUrl)) {
              const res = await resolveConvertedUrl(
                ep.streamUrl,
                `${item.title} (Ep ${ep.number})`
              );
              if (res.changed) {
                epStream = res.nextUrl;
                epsChanged = true;
                convertedLinks += 1;
              }
            }
            if (ep.downloadUrl && isConvertibleGoogleDriveLink(ep.downloadUrl)) {
              if (ep.downloadUrl === ep.streamUrl && epStream !== ep.streamUrl) {
                epDownload = epStream;
                epsChanged = true;
                convertedLinks += 1;
              } else {
                const res = await resolveConvertedUrl(
                  ep.downloadUrl,
                  `${item.title} (Ep ${ep.number})`
                );
                if (res.changed) {
                  epDownload = res.nextUrl;
                  epsChanged = true;
                  convertedLinks += 1;
                }
              }
            }
            updatedEps.push({
              ...ep,
              ...(epStream !== undefined ? { streamUrl: epStream } : {}),
              ...(epDownload !== undefined ? { downloadUrl: epDownload } : {}),
            });
          }
          if (epsChanged) {
            nextEpisodes = updatedEps;
            itemChanged = true;
          }
        }

        if (itemChanged) {
          try {
            await upsertCatalogItem(
              {
                ...item,
                streamUrl: nextStreamUrl,
                downloadUrl: nextDownloadUrl,
                episodes: nextEpisodes,
              },
              true
            );
            convertedMovies += 1;
          } catch (saveErr) {
            issues.push({
              title: item.title,
              message:
                saveErr instanceof Error
                  ? saveErr.message
                  : 'Failed to save converted MP4 link.',
            });
          }
        }
      }

      if (convertedMovies > 0) {
        await onRefreshCatalog?.();
      }

      setSummary({
        checked: checkedCount,
        convertedMovies,
        convertedLinks,
        alreadyMp4,
        issues,
      });
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Unable to complete batch MP4 conversion.'
      );
    } finally {
      setIsRunning(false);
      setProgressText(null);
    }
  };

  if (compact && stats.pendingDriveMovies === 0 && !summary && !errorBanner) {
    return null;
  }

  return (
    <div className="p-3.5 sm:p-4 rounded-xl bg-[#0e151f] border border-[#6b472d]/70 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-white flex items-center gap-1.5">
            <Film className="w-3.5 h-3.5 text-[#fdba74] shrink-0" />
            <span>Convert MPG Movies to MP4 Google Drive Links</span>
          </p>
          <p className="text-[11px] text-[#8e98ad] mt-0.5">
            {stats.pendingDriveMovies > 0
              ? `${stats.pendingDriveMovies} title(s) (${stats.totalPendingLinks} Google Drive link${stats.totalPendingLinks === 1 ? '' : 's'}) ready to scan & convert to /api/media/drive-mp4/*.mp4.${
                  stats.alreadyConvertedMovies > 0
                    ? ` ${stats.alreadyConvertedMovies} already converted.`
                    : ''
                }`
              : stats.alreadyConvertedMovies > 0
              ? `All ${stats.alreadyConvertedMovies} Google Drive movie title(s) are already using MP4 links.`
              : 'No unconverted Google Drive movie links found in the catalog.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isRunning || stats.pendingDriveMovies === 0}
            onClick={() => void runBatchConversion('mpg-only')}
            className="h-8 px-3 rounded-lg bg-[#fb923c] hover:bg-[#fdba74] disabled:opacity-50 text-[#1f1308] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {isRunning ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>Convert MPG → MP4</span>
          </button>
          <button
            type="button"
            disabled={isRunning || stats.pendingDriveMovies === 0}
            onClick={() => void runBatchConversion('all-drive')}
            className="h-8 px-3 rounded-lg bg-[#3f2919] hover:bg-[#4d321f] disabled:opacity-50 border border-[#6b472d] text-[#fed7aa] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <span>Convert All Drive → MP4</span>
          </button>
        </div>
      </div>

      {progressText && (
        <p role="status" className="text-[11px] text-[#fdba74] flex items-center gap-1.5">
          <Loader2 className="w-3 h-3 animate-spin shrink-0" />
          <span className="truncate">{progressText}</span>
        </p>
      )}

      {errorBanner && (
        <p role="alert" className="text-[11px] text-rose-300 flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{errorBanner}</span>
        </p>
      )}

      {summary && (
        <div className="space-y-2 pt-2 border-t border-[#1e2738]">
          <p className="text-[11px] text-emerald-300 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>
              Checked {summary.checked} title(s) · Converted {summary.convertedMovies} title(s) ({summary.convertedLinks} link(s)) to MP4
              {summary.alreadyMp4 > 0 ? ` · ${summary.alreadyMp4} link(s) already native MP4` : ''}.
            </span>
          </p>
          {summary.issues.length > 0 && (
            <div className="space-y-1">
              {summary.issues.slice(0, 6).map((issue, idx) => (
                <p key={`${issue.title}-${idx}`} className="text-[11px] text-amber-300">
                  <span className="font-semibold">{issue.title}:</span> {issue.message}
                </p>
              ))}
              {summary.issues.length > 6 && (
                <p className="text-[11px] text-[#8e98ad]">
                  + {summary.issues.length - 6} more link(s) could not be checked.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
