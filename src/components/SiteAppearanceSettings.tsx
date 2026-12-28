import { FormEvent, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Check, GripVertical, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import {
  DEFAULT_SITE_APPEARANCE,
  MAX_NAVIGATION_ITEMS,
  NavigationActionType,
  NavigationIconId,
  NavigationItem,
  PublicNavigationStyle,
  SITE_FONT_PRESETS,
  SiteAppearanceSettings as AppearanceSettings,
  SiteFontStyle,
  sanitizeNavigationHttpsUrl,
  sanitizeNavigationId,
  syncNavigationLabelsFromItems,
} from '../data/siteAppearance';
import { NAVIGATION_ICON_OPTIONS, NavigationIcon } from './NavigationIcon';

interface SiteAppearanceSettingsProps {
  settings: AppearanceSettings;
  availableGenres?: string[];
  onSave: (settings: AppearanceSettings) => Promise<void>;
}

const ACTION_OPTIONS: { value: NavigationActionType; label: string; hint: string }[] = [
  { value: 'home', label: 'All Catalog', hint: 'Shows all Nigerians & Action' },
  { value: 'movies', label: 'Nigerians', hint: 'Filters to Nigerians' },
  { value: 'series', label: 'Action', hint: 'Filters to Action' },
  { value: 'live-tv', label: 'Live Tv', hint: 'Opens Live Tv channels' },
  { value: 'agent', label: 'Agents', hint: 'Opens the Agents portal page' },
  { value: 'genre', label: 'Genre / Category', hint: 'Filters catalog by a genre' },
  { value: 'watchlist', label: 'My Saved List', hint: 'Shows user watchlist' },
  { value: 'login', label: 'Profile / Login', hint: 'Opens profile & sign-in modal' },
  { value: 'subscribe', label: 'Subscribe / Plans', hint: 'Opens pass checkout modal' },
  { value: 'external-url', label: 'External Link', hint: 'Opens an https:// link' },
];

const DEFAULT_ICON_FOR_ACTION: Record<NavigationActionType, NavigationIconId> = {
  home: 'home',
  movies: 'movies',
  series: 'series',
  'live-tv': 'live-tv',
  agent: 'music',
  genre: 'folder',
  watchlist: 'bookmark',
  login: 'login',
  subscribe: 'star',
  'external-url': 'external-link',
};

function describeAction(item: NavigationItem): string {
  const base = ACTION_OPTIONS.find((opt) => opt.value === item.actionType)?.label || item.actionType;
  if (item.actionType === 'genre' && item.genreFilter) {
    return `${base} · ${item.genreFilter}`;
  }
  if (
    (item.actionType === 'home' ||
      item.actionType === 'movies' ||
      item.actionType === 'series' ||
      item.actionType === 'live-tv') &&
    item.genreFilter
  ) {
    return `${base} · ${item.genreFilter}`;
  }
  if (item.actionType === 'external-url' && item.url) {
    return item.url.replace(/^https:\/\//i, '');
  }
  return base;
}

export function SiteAppearanceSettings({
  settings,
  availableGenres = [],
  onSave,
}: SiteAppearanceSettingsProps) {
  const [draft, setDraft] = useState<AppearanceSettings>(settings);
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [openIconPickerForId, setOpenIconPickerForId] = useState<string | null>(null);
  const [editingDetailsId, setEditingDetailsId] = useState<string | null>(null);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newIcon, setNewIcon] = useState<NavigationIconId>('flame');
  const [newActionType, setNewActionType] = useState<NavigationActionType>('genre');
  const [newGenreFilter, setNewGenreFilter] = useState('');
  const [newUrl, setNewUrl] = useState('');

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const items = draft.navigationItems;
  const canAddMore = items.length < MAX_NAVIGATION_ITEMS;

  const updateItems = (nextItems: NavigationItem[]) => {
    setNotice(null);
    setError(null);
    setDraft((current) => ({
      ...current,
      navigationItems: nextItems,
      navigationLabels: syncNavigationLabelsFromItems(nextItems, current.navigationLabels),
    }));
  };

  const handleRenameItem = (id: string, value: string) => {
    updateItems(items.map((item) => (item.id === id ? { ...item, label: value } : item)));
  };

  const handleChangeIcon = (id: string, icon: NavigationIconId) => {
    updateItems(items.map((item) => (item.id === id ? { ...item, icon } : item)));
    setOpenIconPickerForId(null);
  };

  const handleChangeItemAction = (id: string, actionType: NavigationActionType) => {
    updateItems(
      items.map((item) => {
        if (item.id !== id) return item;
        const next: NavigationItem = {
          ...item,
          actionType,
        };
        if (actionType !== 'external-url') {
          delete next.url;
        }
        if (
          actionType !== 'genre' &&
          actionType !== 'home' &&
          actionType !== 'movies' &&
          actionType !== 'series' &&
          actionType !== 'live-tv'
        ) {
          delete next.genreFilter;
        }
        return next;
      })
    );
  };

  const handleChangeItemGenre = (id: string, genreFilter: string) => {
    updateItems(
      items.map((item) =>
        item.id === id
          ? { ...item, genreFilter: genreFilter.slice(0, 40) }
          : item
      )
    );
  };

  const handleChangeItemUrl = (id: string, url: string) => {
    updateItems(
      items.map((item) =>
        item.id === id
          ? { ...item, url: url.slice(0, 500) }
          : item
      )
    );
  };

  const handleMoveItem = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= items.length) return;
    const next = [...items];
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    updateItems(next);
  };

  const handleReorderItem = (fromIndex: number, toIndex: number) => {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= items.length ||
      toIndex >= items.length
    ) {
      return;
    }
    const next = [...items];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    updateItems(next);
  };

  const handleDeleteItem = (id: string) => {
    if (items.length <= 1) {
      setError('Keep at least 1 button in the bottom navigation bar.');
      return;
    }
    updateItems(items.filter((item) => item.id !== id));
    if (openIconPickerForId === id) setOpenIconPickerForId(null);
    if (editingDetailsId === id) setEditingDetailsId(null);
  };

  const handleAddButton = () => {
    setError(null);
    setNotice(null);
    if (!canAddMore) {
      setError(`Maximum of ${MAX_NAVIGATION_ITEMS} bottom navigation buttons reached.`);
      return;
    }
    const trimmedLabel = newLabel.trim().slice(0, 24);
    if (!trimmedLabel) {
      setError('Enter a name for the new navigation button.');
      return;
    }

    if (newActionType === 'genre' && !newGenreFilter.trim()) {
      setError('Enter or select a genre name for this navigation button.');
      return;
    }

    let safeUrl: string | undefined;
    if (newActionType === 'external-url') {
      const validated = sanitizeNavigationHttpsUrl(newUrl);
      if (!validated) {
        setError('External links must be valid https:// URLs.');
        return;
      }
      safeUrl = validated;
    }

    const baseId = sanitizeNavigationId(trimmedLabel, items.length);
    const usedIds = new Set(items.map((item) => item.id));
    let uniqueId = baseId;
    let suffix = 2;
    while (usedIds.has(uniqueId)) {
      uniqueId = `${baseId.slice(0, 56)}-${suffix}`;
      suffix += 1;
    }

    const createdItem: NavigationItem = {
      id: uniqueId,
      label: trimmedLabel,
      icon: newIcon,
      actionType: newActionType,
      ...(newGenreFilter.trim() &&
      (newActionType === 'genre' ||
        newActionType === 'home' ||
        newActionType === 'movies' ||
        newActionType === 'series' ||
        newActionType === 'live-tv')
        ? { genreFilter: newGenreFilter.trim().slice(0, 40) }
        : {}),
      ...(safeUrl ? { url: safeUrl } : {}),
    };

    updateItems([...items, createdItem]);
    setNewLabel('');
    setNewGenreFilter('');
    setNewUrl('');
    setNewIcon('flame');
    setNewActionType('genre');
    setIsAddOpen(false);
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice(null);
    setError(null);

    if (items.length === 0) {
      setError('Add at least 1 navigation button before saving.');
      return;
    }

    const cleanedItems: NavigationItem[] = [];
    for (const item of items) {
      const label = item.label.trim().slice(0, 24);
      if (!label) {
        setError('Every navigation button must have a name.');
        return;
      }
      if (item.actionType === 'genre' && !(item.genreFilter || '').trim()) {
        setError(`Enter a genre filter for "${label}" or change its destination.`);
        return;
      }
      let url: string | undefined;
      if (item.actionType === 'external-url') {
        const validated = sanitizeNavigationHttpsUrl(item.url);
        if (!validated) {
          setError(`"${label}" needs a valid https:// link.`);
          return;
        }
        url = validated;
      }
      cleanedItems.push({
        id: item.id,
        label,
        icon: item.icon,
        actionType: item.actionType,
        ...(item.genreFilter?.trim() ? { genreFilter: item.genreFilter.trim().slice(0, 40) } : {}),
        ...(url ? { url } : {}),
      });
    }

    setIsSaving(true);
    try {
      await onSave({
        ...draft,
        navigationItems: cleanedItems,
        navigationLabels: syncNavigationLabelsFromItems(cleanedItems, draft.navigationLabels),
      });
      setNotice('Bottom navigation saved for all visitors.');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save navigation settings.');
    } finally {
      setIsSaving(false);
    }
  };

  const resetDraft = async () => {
    const resetSettings: AppearanceSettings = {
      ...settings,
      navigationLabels: { ...DEFAULT_SITE_APPEARANCE.navigationLabels },
      navigationItems: [...DEFAULT_SITE_APPEARANCE.navigationItems],
      navigationStyle: DEFAULT_SITE_APPEARANCE.navigationStyle,
      fontStyle: DEFAULT_SITE_APPEARANCE.fontStyle,
    };
    setDraft(resetSettings);
    setOpenIconPickerForId(null);
    setEditingDetailsId(null);
    setIsAddOpen(false);
    setNotice(null);
    setError(null);
    setIsSaving(true);
    try {
      await onSave(resetSettings);
      setNotice('Default bottom navigation and typography restored.');
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : 'Defaults loaded locally, but saving failed.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="max-w-4xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">Navigation menu (Desktop sidebar &amp; Mobile bar)</h2>
          <p className="mt-1 text-sm leading-relaxed text-[#8e98ad]">
            Add, rename, choose icons, reorder, or remove buttons shown in both the desktop left sidebar and mobile bottom bar.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setError(null);
            setNotice(null);
            setIsAddOpen((open) => !open);
          }}
          disabled={!canAddMore && !isAddOpen}
          className="h-10 px-4 rounded-full bg-[#fb923c] disabled:opacity-50 text-[#1f1308] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-opacity"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>{isAddOpen ? 'Close new button' : `Add navigation (${items.length}/${MAX_NAVIGATION_ITEMS})`}</span>
        </button>
      </div>

      {notice && (
        <p role="status" className="rounded-xl border border-[#2a5440] bg-[#162721] p-3.5 text-sm text-[#a7f3d0]">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl border border-[#6b2d39] bg-[#2a151b] p-3.5 text-sm text-[#ffedd5]">
          {error}
        </p>
      )}

      {/* Live Preview */}
      <section className="rounded-xl border border-[#4a311f] bg-[#332114] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">Live bottom bar preview</h3>
            <p className="text-xs text-[#7c869a]">
              {items.length <= 6
                ? `${items.length} evenly spaced buttons`
                : items.length <= 8
                ? `${items.length} buttons · compact single-row fit on mobile`
                : `${items.length} buttons · horizontal swipe strip on mobile`}
            </p>
          </div>
          <div className="flex items-center gap-1.5 rounded-lg bg-[#291a0f] p-1 border border-[#1f385c]">
            {(['bar', 'floating'] as PublicNavigationStyle[]).map((styleOption) => (
              <button
                key={styleOption}
                type="button"
                onClick={() => {
                  setNotice(null);
                  setDraft((curr) => ({ ...curr, navigationStyle: styleOption }));
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
                  draft.navigationStyle === styleOption
                    ? 'bg-[#4a311f] text-white'
                    : 'text-[#8e98ad] hover:text-white'
                }`}
              >
                {styleOption}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-[#1f385c] bg-[#1f140c] p-3">
          <div
            className={`mx-auto ${
              draft.navigationStyle === 'floating'
                ? items.length >= 7 && items.length <= 8
                  ? 'max-w-2xl rounded-full border border-white/10 bg-[#0c1210] px-1 sm:px-2 py-1 shadow-xl'
                  : 'max-w-xl rounded-full border border-white/10 bg-[#0c1210] px-2 py-1 shadow-xl'
                : 'w-full max-w-3xl border-t border-white/10 pt-1'
            }`}
          >
            <div
              className={
                items.length <= 8
                  ? items.length >= 7
                    ? 'grid gap-0 sm:gap-1'
                    : 'grid gap-1'
                  : 'flex items-center gap-1 overflow-x-auto'
              }
              style={
                items.length <= 8
                  ? { gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }
                  : undefined
              }
            >
              {items.map((item, idx) => {
                const isDensePreview = items.length >= 7 && items.length <= 8;
                return (
                  <div
                    key={item.id}
                    className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full py-1 text-center ${
                      items.length > 8
                        ? 'min-w-[74px] shrink-0 px-2'
                        : isDensePreview
                        ? 'min-w-0 px-[1px] sm:px-1.5'
                        : 'min-w-0 px-2'
                    } ${
                      idx === 0
                        ? draft.navigationStyle === 'floating'
                          ? 'bg-[#381519] text-[#ef4444]'
                          : 'text-[#ef4444]'
                        : 'text-[#7c869a]'
                    }`}
                  >
                    <NavigationIcon icon={item.icon} className="w-4 h-4 shrink-0" />
                    <span
                      className={`w-full truncate font-medium leading-none ${
                        isDensePreview
                          ? 'text-[9px] sm:text-[11px] tracking-[-0.025em] sm:tracking-normal'
                          : 'text-[11px]'
                      }`}
                    >
                      {item.label.trim() || 'Untitled'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Add Navigation Button Drawer */}
      {isAddOpen && (
        <section className="rounded-xl border border-[#fdba74]/40 bg-[#332114] p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white">Add navigation button</h3>
              <p className="text-xs text-[#7c869a]">Create a new bottom bar shortcut for your visitors.</p>
            </div>
            <button
              type="button"
              onClick={() => setIsAddOpen(false)}
              aria-label="Close add navigation form"
              className="h-8 w-8 rounded-full bg-[#1a2232] text-[#9aa5ba] hover:text-white flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
              <span>Button name</span>
              <input
                type="text"
                maxLength={24}
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="e.g. Uganda, Trending, Saved"
                className="h-10 rounded-lg border border-[#6b472d] bg-[#291a0f] px-3 text-sm text-white placeholder-[#6d778a] outline-none focus:border-[#fdba74]"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
              <span>Destination when tapped</span>
              <select
                value={newActionType}
                onChange={(e) => {
                  const nextAction = e.target.value as NavigationActionType;
                  setNewActionType(nextAction);
                  setNewIcon(DEFAULT_ICON_FOR_ACTION[nextAction]);
                }}
                className="h-10 rounded-lg border border-[#6b472d] bg-[#291a0f] px-3 text-sm text-white outline-none focus:border-[#fdba74]"
              >
                {ACTION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label} — {opt.hint}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {(newActionType === 'genre' ||
            newActionType === 'home' ||
            newActionType === 'movies' ||
            newActionType === 'series' ||
            newActionType === 'live-tv') && (
            <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
              <span>
                {newActionType === 'genre'
                  ? 'Genre or category filter'
                  : 'Optional genre filter (leave blank for all)'}
              </span>
              <input
                type="text"
                maxLength={40}
                list="admin-nav-genre-options"
                value={newGenreFilter}
                onChange={(e) => setNewGenreFilter(e.target.value)}
                placeholder="e.g. Action, Nigeria, Uganda, Comedy"
                className="h-10 rounded-lg border border-[#6b472d] bg-[#291a0f] px-3 text-sm text-white placeholder-[#6d778a] outline-none focus:border-[#fdba74]"
              />
            </label>
          )}

          {newActionType === 'external-url' && (
            <label className="flex flex-col gap-1.5 text-xs font-medium text-[#b7c0d1]">
              <span>External HTTPS URL</span>
              <input
                type="url"
                maxLength={500}
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                placeholder="https://example.com"
                className="h-10 rounded-lg border border-[#6b472d] bg-[#291a0f] px-3 text-sm text-white placeholder-[#6d778a] outline-none focus:border-[#fdba74]"
              />
            </label>
          )}

          <div className="space-y-2">
            <span className="block text-xs font-medium text-[#b7c0d1]">Choose icon</span>
            <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
              {NAVIGATION_ICON_OPTIONS.map((opt) => {
                const selected = newIcon === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setNewIcon(opt.id)}
                    className={`h-11 px-2 rounded-lg border flex flex-col items-center justify-center gap-0.5 text-[10px] transition-colors ${
                      selected
                        ? 'border-[#fdba74] bg-[#fb923c]/15 text-[#fdba74]'
                        : 'border-[#5c3d26] bg-[#291a0f] text-[#9aa5ba] hover:text-white'
                    }`}
                  >
                    <NavigationIcon icon={opt.id} className="w-4 h-4" />
                    <span className="truncate w-full text-center">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setIsAddOpen(false)}
              className="h-9 px-4 rounded-full border border-[#6b472d] bg-[#2c1e14] text-xs font-medium text-[#b7c0d1] hover:text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleAddButton}
              className="h-9 px-4 rounded-full bg-[#ef4444] text-xs font-semibold text-white hover:opacity-90 inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add button</span>
            </button>
          </div>
        </section>
      )}

      <datalist id="admin-nav-genre-options">
        {availableGenres.map((genre) => (
          <option key={genre} value={genre} />
        ))}
      </datalist>

      {/* Ordered Navigation Buttons */}
      <section className="rounded-xl border border-[#4a311f] bg-[#332114] p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">Navigation buttons ({items.length})</h3>
            <p className="mt-0.5 text-xs text-[#7c869a]">
              Drag the grip handle or use arrows to arrange navigation order, rename any label, pick an icon, or delete buttons.
            </p>
          </div>
        </div>

        <div className="divide-y divide-[#4a311f]">
          {items.map((item, index) => {
            const isIconOpen = openIconPickerForId === item.id;
            const isDetailsOpen = editingDetailsId === item.id;
            const isDragTarget = dragOverIndex === index && draggedIndex !== null && draggedIndex !== index;
            return (
              <div
                key={item.id}
                draggable
                onDragStart={(e) => {
                  setDraggedIndex(index);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', String(index));
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverIndex !== index) {
                    setDragOverIndex(index);
                  }
                }}
                onDragLeave={() => {
                  if (dragOverIndex === index) {
                    setDragOverIndex(null);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const fromRaw = e.dataTransfer.getData('text/plain');
                  const fromIdx = draggedIndex ?? (fromRaw ? Number(fromRaw) : -1);
                  handleReorderItem(fromIdx, index);
                  setDraggedIndex(null);
                  setDragOverIndex(null);
                }}
                onDragEnd={() => {
                  setDraggedIndex(null);
                  setDragOverIndex(null);
                }}
                className={`py-3 first:pt-1 last:pb-1 space-y-2.5 transition-colors rounded-lg ${
                  draggedIndex === index ? 'opacity-50' : ''
                } ${isDragTarget ? 'ring-1 ring-[#fdba74] bg-[#fb923c]/10 px-2' : ''}`}
              >
                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    title="Drag to reorder"
                    aria-hidden="true"
                    className="cursor-grab active:cursor-grabbing text-[#7c869a] hover:text-white shrink-0"
                  >
                    <GripVertical className="w-4 h-4" />
                  </span>
                  <span className="w-5 text-xs font-mono tabular-nums text-[#6d778a] text-center shrink-0">
                    {index + 1}
                  </span>

                  <button
                    type="button"
                    onClick={() =>
                      setOpenIconPickerForId((curr) => (curr === item.id ? null : item.id))
                    }
                    title="Change icon"
                    aria-label={`Change icon for ${item.label || 'button'}`}
                    aria-expanded={isIconOpen}
                    className={`h-10 w-10 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                      isIconOpen
                        ? 'border-[#fdba74] bg-[#fb923c]/15 text-[#fdba74]'
                        : 'border-[#6b472d] bg-[#291a0f] text-white hover:border-[#825c42]'
                    }`}
                  >
                    <NavigationIcon icon={item.icon} className="w-4 h-4" />
                  </button>

                  <div className="flex-1 min-w-[150px]">
                    <input
                      type="text"
                      required
                      maxLength={24}
                      aria-label={`Button name ${index + 1}`}
                      value={item.label}
                      onChange={(e) => handleRenameItem(item.id, e.target.value)}
                      className="h-10 w-full rounded-lg border border-[#6b472d] bg-[#291a0f] px-3 text-sm text-white outline-none transition-colors focus:border-[#fdba74]"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setEditingDetailsId((curr) => (curr === item.id ? null : item.id))
                    }
                    className={`h-10 px-3 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      isDetailsOpen
                        ? 'border-[#fdba74] bg-[#fb923c]/15 text-[#fdba74]'
                        : 'border-[#6b472d] bg-[#291a0f] text-[#9aa5ba] hover:text-white'
                    }`}
                  >
                    {describeAction(item)}
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleMoveItem(index, -1)}
                      disabled={index === 0}
                      aria-label={`Move ${item.label || 'button'} left`}
                      title="Move earlier"
                      className="h-10 w-9 rounded-lg border border-[#6b472d] bg-[#291a0f] text-[#b7c0d1] hover:text-white disabled:opacity-35 flex items-center justify-center"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveItem(index, 1)}
                      disabled={index === items.length - 1}
                      aria-label={`Move ${item.label || 'button'} right`}
                      title="Move later"
                      className="h-10 w-9 rounded-lg border border-[#6b472d] bg-[#291a0f] text-[#b7c0d1] hover:text-white disabled:opacity-35 flex items-center justify-center"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteItem(item.id)}
                      disabled={items.length <= 1}
                      aria-label={`Delete ${item.label || 'button'}`}
                      title={items.length <= 1 ? 'At least 1 button is required' : 'Delete button'}
                      className="h-10 w-9 rounded-lg border border-[#4a232b] bg-[#25171c] text-[#fca5a5] hover:bg-[#3a1f26] disabled:opacity-35 flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {isIconOpen && (
                  <div className="pl-7 pt-1">
                    <div className="rounded-lg border border-[#5c3d26] bg-[#291a0f] p-2.5">
                      <p className="mb-2 text-[11px] font-medium text-[#8e98ad]">
                        Pick an icon for {item.label || 'this button'}
                      </p>
                      <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
                        {NAVIGATION_ICON_OPTIONS.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => handleChangeIcon(item.id, opt.id)}
                            className={`h-10 px-1.5 rounded-md border flex flex-col items-center justify-center gap-0.5 text-[10px] transition-colors ${
                              item.icon === opt.id
                                ? 'border-[#fdba74] bg-[#fb923c]/15 text-[#fdba74]'
                                : 'border-[#4a311f] bg-[#332114] text-[#9aa5ba] hover:text-white'
                            }`}
                          >
                            <NavigationIcon icon={opt.id} className="w-4 h-4" />
                            <span className="truncate w-full text-center">{opt.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {isDetailsOpen && (
                  <div className="pl-7 pt-1">
                    <div className="rounded-lg border border-[#5c3d26] bg-[#291a0f] p-3 grid gap-3 sm:grid-cols-2">
                      <label className="flex flex-col gap-1 text-xs font-medium text-[#b7c0d1]">
                        <span>Destination</span>
                        <select
                          value={item.actionType}
                          onChange={(e) =>
                            handleChangeItemAction(item.id, e.target.value as NavigationActionType)
                          }
                          className="h-9 rounded-lg border border-[#6b472d] bg-[#332114] px-2.5 text-xs text-white outline-none focus:border-[#fdba74]"
                        >
                          {ACTION_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      {(item.actionType === 'genre' ||
                        item.actionType === 'home' ||
                        item.actionType === 'movies' ||
                        item.actionType === 'series' ||
                        item.actionType === 'live-tv') && (
                        <label className="flex flex-col gap-1 text-xs font-medium text-[#b7c0d1]">
                          <span>
                            {item.actionType === 'genre' ? 'Genre filter' : 'Optional genre filter'}
                          </span>
                          <input
                            type="text"
                            maxLength={40}
                            list="admin-nav-genre-options"
                            value={item.genreFilter || ''}
                            onChange={(e) => handleChangeItemGenre(item.id, e.target.value)}
                            placeholder="All genres"
                            className="h-9 rounded-lg border border-[#6b472d] bg-[#332114] px-2.5 text-xs text-white placeholder-[#6d778a] outline-none focus:border-[#fdba74]"
                          />
                        </label>
                      )}

                      {item.actionType === 'external-url' && (
                        <label className="flex flex-col gap-1 text-xs font-medium text-[#b7c0d1]">
                          <span>HTTPS URL</span>
                          <input
                            type="url"
                            maxLength={500}
                            value={item.url || ''}
                            onChange={(e) => handleChangeItemUrl(item.id, e.target.value)}
                            placeholder="https://example.com"
                            className="h-9 rounded-lg border border-[#6b472d] bg-[#332114] px-2.5 text-xs text-white placeholder-[#6d778a] outline-none focus:border-[#fdba74]"
                          />
                        </label>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Typography Preset */}
      <section className="rounded-xl border border-[#4a311f] bg-[#332114] p-4 sm:p-5">
        <div className="mb-3">
          <h3 className="text-sm font-semibold text-white">Typography preset</h3>
          <p className="mt-0.5 text-xs text-[#7c869a]">Choose the display and body font pairing used across the app.</p>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-3">
          {(Object.keys(SITE_FONT_PRESETS) as SiteFontStyle[]).map((fontKey) => {
            const preset = SITE_FONT_PRESETS[fontKey];
            const active = draft.fontStyle === fontKey;
            return (
              <button
                key={fontKey}
                type="button"
                onClick={() => {
                  setNotice(null);
                  setDraft((curr) => ({ ...curr, fontStyle: fontKey }));
                }}
                className={`rounded-lg border p-3 text-left transition-colors ${
                  active
                    ? 'border-[#fdba74] bg-[#fb923c]/15 text-white'
                    : 'border-[#5c3d26] bg-[#291a0f] text-[#9aa5ba] hover:text-white'
                }`}
              >
                <p className="text-sm font-semibold text-white">{preset.label}</p>
                <p className="mt-0.5 text-[11px] text-[#7c869a] truncate">{preset.display}</p>
              </button>
            );
          })}
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          disabled={isSaving}
          onClick={() => void resetDraft()}
          className="inline-flex h-10 items-center gap-2 rounded-full border border-[#6b472d] bg-[#2c1e14] px-4 text-sm font-medium text-[#b7c0d1] transition-colors hover:bg-[#3d2a1c] hover:text-white disabled:opacity-60"
        >
          <RotateCcw className="size-4" aria-hidden="true" />
          <span>Reset defaults</span>
        </button>
        <button
          type="submit"
          disabled={isSaving}
          className="inline-flex h-10 items-center gap-2 rounded-full bg-[#ef4444] px-5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-60"
        >
          <Check className="size-4" aria-hidden="true" />
          <span>{isSaving ? 'Saving…' : 'Save navigation'}</span>
        </button>
      </div>
    </form>
  );
}
