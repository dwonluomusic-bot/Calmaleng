import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronsUp,
  Film,
  GripVertical,
  RotateCcw,
} from 'lucide-react';
import type { CatalogItem } from '../data/catalog';
import { saveSiteLayout } from '../services/siteLayoutService';
import { ResilientPosterImage } from './ResilientPosterImage';

interface AdminPosterOrderPanelProps {
  catalog: CatalogItem[];
  posterOrderIds: string[];
  onPosterOrderSaved: (nextIds: string[]) => void;
  onSavePosterOrder?: (nextIds: string[]) => Promise<string[]>;
  onToggleNew?: (item: CatalogItem, nextIsNew: boolean) => void | Promise<void>;
}

export function sortItemsByPosterOrder(
  items: CatalogItem[],
  posterOrderIds: string[]
): CatalogItem[] {
  if (!posterOrderIds || posterOrderIds.length === 0) return items;
  const orderIndex = new Map<string, number>();
  posterOrderIds.forEach((id, idx) => orderIndex.set(id, idx));
  return [...items].sort((a, b) => {
    const idxA = orderIndex.has(a.id) ? (orderIndex.get(a.id) as number) : Number.MAX_SAFE_INTEGER;
    const idxB = orderIndex.has(b.id) ? (orderIndex.get(b.id) as number) : Number.MAX_SAFE_INTEGER;
    if (idxA !== idxB) return idxA - idxB;
    return 0;
  });
}

export function AdminPosterOrderPanel({
  catalog,
  posterOrderIds,
  onPosterOrderSaved,
  onSavePosterOrder,
  onToggleNew,
}: AdminPosterOrderPanelProps) {
  const videoCatalog = useMemo(
    () => catalog.filter((item) => item.type === 'movie' || item.type === 'series'),
    [catalog]
  );

  const [orderedIds, setOrderedIds] = useState<string[]>(() =>
    sortItemsByPosterOrder(videoCatalog, posterOrderIds).map((item) => item.id)
  );
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const savedOrderKey = useMemo(() => posterOrderIds.join('|'), [posterOrderIds]);

  useEffect(() => {
    const validIdSet = new Set(videoCatalog.map((item) => item.id));
    if (!hasUnsavedChanges) {
      setOrderedIds(sortItemsByPosterOrder(videoCatalog, posterOrderIds).map((item) => item.id));
      return;
    }
    // Preserve admin's unsaved rearrangement if catalog refreshes in the background.
    setOrderedIds((prev) => {
      const kept = prev.filter((id) => validIdSet.has(id));
      const keptSet = new Set(kept);
      const added = videoCatalog.map((item) => item.id).filter((id) => !keptSet.has(id));
      if (kept.length === prev.length && added.length === 0) return prev;
      return [...kept, ...added];
    });
  }, [videoCatalog, savedOrderKey, posterOrderIds, hasUnsavedChanges]);

  const byId = useMemo(
    () => new Map(videoCatalog.map((item) => [item.id, item])),
    [videoCatalog]
  );

  const orderedItems = useMemo(
    () => orderedIds.map((id) => byId.get(id)).filter((item): item is CatalogItem => Boolean(item)),
    [orderedIds, byId]
  );

  const moveItem = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= orderedIds.length || fromIdx === toIdx) return;
    setNotice(null);
    setError(null);
    setHasUnsavedChanges(true);
    setOrderedIds((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  };

  const handleDropOn = (targetId: string) => {
    if (!draggingId || draggingId === targetId) {
      setDraggingId(null);
      setDragOverId(null);
      return;
    }
    const fromIdx = orderedIds.indexOf(draggingId);
    const toIdx = orderedIds.indexOf(targetId);
    if (fromIdx !== -1 && toIdx !== -1) {
      moveItem(fromIdx, toIdx);
    }
    setDraggingId(null);
    setDragOverId(null);
  };

  const handleSave = async () => {
    setNotice(null);
    setError(null);
    setIsSaving(true);
    try {
      const idsToSave = orderedItems.map((item) => item.id);
      const savedIds = onSavePosterOrder
        ? await onSavePosterOrder(idsToSave)
        : (await saveSiteLayout({ posterOrderIds: idsToSave })).posterOrderIds;
      setHasUnsavedChanges(false);
      setOrderedIds(savedIds.length > 0 ? savedIds : idsToSave);
      onPosterOrderSaved(savedIds);
      setNotice('Poster order saved permanently. All users will see this exact arrangement.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save movie poster order.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = async () => {
    setNotice(null);
    setError(null);
    setIsSaving(true);
    try {
      if (onSavePosterOrder) {
        await onSavePosterOrder([]);
      } else {
        await saveSiteLayout({ posterOrderIds: [] });
      }
      setHasUnsavedChanges(false);
      onPosterOrderSaved([]);
      setOrderedIds(videoCatalog.map((item) => item.id));
      setNotice('Poster order reset to default permanently for all users.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset poster order.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-4 rounded-xl border border-[#1f1f1f] bg-[#0a0a0a] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-white">Arrange Movie Posters</h3>
            {hasUnsavedChanges && (
              <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold bg-[#fb923c]/20 text-[#fdba74] border border-[#fb923c]/40">
                Unsaved changes
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[#8e98ad]">
            Drag posters or use the arrow buttons, then click Save Order to make the exact order permanent for all users on Home, Nigerians, and Action.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isSaving}
            onClick={() => void handleReset()}
            className="h-9 px-3 rounded-lg border border-[#2b2b2b] bg-[#141414] hover:bg-[#1f1f1f] disabled:opacity-50 text-xs font-medium text-[#b7c0d1] hover:text-white inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Default</span>
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={() => void handleSave()}
            className="h-9 px-4 rounded-lg bg-[#fb923c] hover:brightness-110 disabled:opacity-60 text-xs font-bold text-[#1f1308] inline-flex items-center gap-1.5"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{isSaving ? 'Saving...' : 'Save Order'}</span>
          </button>
        </div>
      </div>

      {notice && (
        <div role="status" className="rounded-lg border border-[#2a5440] bg-[#162721] px-3 py-2 text-xs text-[#a7f3d0] inline-flex items-center gap-1.5">
          <Check className="w-3.5 h-3.5" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-lg border border-[#ef4444]/40 bg-[#2a151b] px-3 py-2 text-xs text-[#fca5a5]">
          {error}
        </div>
      )}

      {orderedItems.length === 0 ? (
        <p className="py-6 text-center text-xs text-[#7c869a]">No movies or series in the catalog yet.</p>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
          {orderedItems.map((item, idx) => (
            <div
              key={item.id}
              draggable
              onDragStart={() => setDraggingId(item.id)}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragOverId !== item.id) setDragOverId(item.id);
              }}
              onDragLeave={() => {
                if (dragOverId === item.id) setDragOverId(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                handleDropOn(item.id);
              }}
              onDragEnd={() => {
                setDraggingId(null);
                setDragOverId(null);
              }}
              className={`group relative rounded-xl border p-2 transition-colors cursor-grab active:cursor-grabbing ${
                dragOverId === item.id
                  ? 'border-[#fdba74] bg-[#fb923c]/15'
                  : draggingId === item.id
                  ? 'border-[#fb923c]/60 opacity-50 bg-[#141414]'
                  : 'border-[#1f1f1f] bg-[#111111] hover:border-[#3b3b3b]'
              }`}
            >
              <div className="relative aspect-[2/3] w-full overflow-hidden rounded-lg bg-[#050505]">
                <ResilientPosterImage
                  src={item.poster}
                  alt={item.title}
                  loading="lazy"
                  className="w-full h-full object-cover pointer-events-none"
                  fallback={
                    <div className="w-full h-full flex items-center justify-center">
                      <Film className="w-5 h-5 text-[#6d778a]" />
                    </div>
                  }
                />
                <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/80 text-[10px] font-bold text-[#fdba74] tabular-nums">
                  #{idx + 1}
                </span>
                <span className="absolute top-1.5 right-1.5 p-1 rounded bg-black/70 text-white/80">
                  <GripVertical className="w-3 h-3" aria-hidden="true" />
                </span>
                {item.isNew === true && (
                  <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-[#fb923c] text-[#1f1308] text-[9px] font-bold uppercase tracking-wide shadow-sm">
                    NEW
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-[11px] font-semibold text-white truncate">{item.title}</p>
              <div className="mt-1.5 flex items-center justify-between gap-1">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => moveItem(idx, 0)}
                  title="Move to first (#1)"
                  aria-label={`Move ${item.title} to first`}
                  className="h-7 flex-1 rounded bg-[#1b1b1b] hover:bg-[#2a2a2a] disabled:opacity-30 text-[#fdba74] flex items-center justify-center"
                >
                  <ChevronsUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => moveItem(idx, idx - 1)}
                  title="Move earlier"
                  aria-label={`Move ${item.title} earlier`}
                  className="h-7 flex-1 rounded bg-[#1b1b1b] hover:bg-[#2a2a2a] disabled:opacity-30 text-white flex items-center justify-center"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === orderedItems.length - 1}
                  onClick={() => moveItem(idx, idx + 1)}
                  title="Move later"
                  aria-label={`Move ${item.title} later`}
                  className="h-7 flex-1 rounded bg-[#1b1b1b] hover:bg-[#2a2a2a] disabled:opacity-30 text-white flex items-center justify-center"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
              </div>
              {onToggleNew && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void onToggleNew(item, item.isNew !== true)}
                  aria-pressed={item.isNew === true}
                  aria-label={
                    item.isNew === true
                      ? `Remove NEW badge from ${item.title}`
                      : `Mark ${item.title} as NEW`
                  }
                  className={`mt-1.5 h-7 w-full rounded text-[10px] font-bold uppercase tracking-wide border transition-colors ${
                    item.isNew === true
                      ? 'bg-[#fb923c] border-[#fdba74] text-[#1f1308] hover:brightness-110'
                      : 'bg-[#1b1b1b] border-[#2b2b2b] text-[#9aa5ba] hover:text-white hover:border-[#fb923c]/60'
                  }`}
                >
                  {item.isNew === true ? 'Remove NEW' : 'Set NEW'}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
