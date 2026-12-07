import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CatalogItem } from '../data/catalog';
import {
  formatMediaDuration,
  getCachedMediaDuration,
  isGenericDurationLabel,
  isProbeableMediaUrl,
  isYouTubeVideoUrl,
  probeMediaDurationFromUrl,
  setCachedMediaDuration,
} from '../utils/mediaDuration';

function getItemProbeUrl(item: CatalogItem): string {
  if (item.type === 'live-tv') return '';
  const direct = (item.streamUrl || '').trim();
  if (item.type === 'music' && direct && isYouTubeVideoUrl(direct)) return '';
  if (direct && isProbeableMediaUrl(direct)) return direct;
  const dl = (item.downloadUrl || '').trim();
  if (dl && isProbeableMediaUrl(dl)) return dl;
  const epUrl = (item.episodes?.find((ep) => isProbeableMediaUrl(ep.streamUrl))?.streamUrl || '').trim();
  return epUrl;
}

export function getDisplayDuration(
  item: CatalogItem,
  resolvedDurations?: Record<string, string>
): string {
  if (item.type === 'live-tv') return item.duration;
  const resolved = resolvedDurations?.[item.id];
  if (resolved) return resolved;
  const probeUrl = getItemProbeUrl(item);
  if (probeUrl) {
    const cached = getCachedMediaDuration(probeUrl);
    if (cached) return formatMediaDuration(cached);
  }
  if (item.duration && !isGenericDurationLabel(item.duration)) {
    return item.duration;
  }
  return '';
}

export function useResolvedDurations(items: CatalogItem[]) {
  const [resolvedMap, setResolvedMap] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const item of items) {
      const url = getItemProbeUrl(item);
      if (!url) continue;
      const cached = getCachedMediaDuration(url);
      if (cached) {
        const formatted = formatMediaDuration(cached);
        if (formatted) initial[item.id] = formatted;
      }
    }
    return initial;
  });

  const attemptedKeysRef = useRef<Set<string>>(new Set());

  const recordDuration = useCallback(
    (itemId: string, url: string | undefined, durationSeconds: number) => {
      if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return;
      if (url) setCachedMediaDuration(url, durationSeconds);
      const formatted = formatMediaDuration(durationSeconds);
      if (!formatted) return;
      setResolvedMap((prev) =>
        prev[itemId] === formatted ? prev : { ...prev, [itemId]: formatted }
      );
    },
    []
  );

  const probeTargets = useMemo(() => {
    const targets: Array<{ id: string; url: string }> = [];
    for (const item of items) {
      const url = getItemProbeUrl(item);
      if (!url) continue;
      targets.push({ id: item.id, url });
    }
    return targets;
  }, [items]);

  useEffect(() => {
    const cachedUpdates: Record<string, string> = {};
    const pending: Array<{ id: string; url: string; key: string }> = [];

    for (const target of probeTargets) {
      const cached = getCachedMediaDuration(target.url);
      if (cached) {
        const formatted = formatMediaDuration(cached);
        if (formatted) cachedUpdates[target.id] = formatted;
        continue;
      }
      const key = `${target.id}::${target.url}`;
      if (!attemptedKeysRef.current.has(key)) {
        pending.push({ ...target, key });
      }
    }

    if (Object.keys(cachedUpdates).length > 0) {
      setResolvedMap((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const [id, val] of Object.entries(cachedUpdates)) {
          if (next[id] !== val) {
            next[id] = val;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }

    if (pending.length === 0) return;

    let cancelled = false;
    let cursor = 0;
    const concurrency = 2;

    const worker = async () => {
      while (!cancelled && cursor < pending.length) {
        const nextTask = pending[cursor];
        cursor += 1;
        attemptedKeysRef.current.add(nextTask.key);
        const sec = await probeMediaDurationFromUrl(nextTask.url);
        if (cancelled || !sec) continue;
        const formatted = formatMediaDuration(sec);
        if (!formatted) continue;
        setResolvedMap((prev) =>
          prev[nextTask.id] === formatted ? prev : { ...prev, [nextTask.id]: formatted }
        );
      }
    };

    for (let i = 0; i < Math.min(concurrency, pending.length); i += 1) {
      void worker();
    }

    return () => {
      cancelled = true;
    };
  }, [probeTargets]);

  return { resolvedDurations: resolvedMap, recordDuration };
}
