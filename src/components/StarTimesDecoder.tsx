import { useMemo, useState, type FormEvent } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Play,
  Radio,
  RotateCcw,
  Search,
} from 'lucide-react';
import type { CatalogItem } from '../data/catalog';
import {
  getStarTimesChannelNumber,
  STARTIMES_CATEGORIES,
  STARTIMES_CHANNEL_META,
} from '../data/startimesChannels';
import { ResilientPosterImage } from './ResilientPosterImage';

interface StarTimesDecoderProps {
  channels: CatalogItem[];
  searchQuery?: string;
  onSelectChannel: (channel: CatalogItem) => void;
}

export function StarTimesDecoder({
  channels,
  searchQuery = '',
  onSelectChannel,
}: StarTimesDecoderProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [localSearch, setLocalSearch] = useState('');
  const [dialValue, setDialValue] = useState('');
  const [dialNotice, setDialNotice] = useState<string | null>(null);
  const [tunedId, setTunedId] = useState<string | null>(null);

  const sortedChannels = useMemo(() => {
    return [...channels].sort((a, b) => {
      const diff = getStarTimesChannelNumber(a) - getStarTimesChannelNumber(b);
      if (diff !== 0) return diff;
      return a.title.localeCompare(b.title);
    });
  }, [channels]);

  const tunedChannel = useMemo(() => {
    if (sortedChannels.length === 0) return null;
    if (tunedId) {
      const found = sortedChannels.find((ch) => ch.id === tunedId);
      if (found) return found;
    }
    return sortedChannels[0];
  }, [sortedChannels, tunedId]);

  const tunedIndex = useMemo(() => {
    if (!tunedChannel) return 0;
    const idx = sortedChannels.findIndex((ch) => ch.id === tunedChannel.id);
    return idx >= 0 ? idx : 0;
  }, [sortedChannels, tunedChannel]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    counts.set('All', sortedChannels.length);
    for (const ch of sortedChannels) {
      counts.set(ch.genre, (counts.get(ch.genre) ?? 0) + 1);
    }
    return counts;
  }, [sortedChannels]);

  const effectiveQuery = (localSearch || searchQuery).trim().toLowerCase();

  const visibleChannels = useMemo(() => {
    return sortedChannels.filter((ch) => {
      if (selectedCategory !== 'All' && ch.genre !== selectedCategory) return false;
      if (!effectiveQuery) return true;
      const chNum = String(getStarTimesChannelNumber(ch));
      return (
        ch.title.toLowerCase().includes(effectiveQuery) ||
        chNum.includes(effectiveQuery) ||
        ch.genre.toLowerCase().includes(effectiveQuery) ||
        ch.synopsis.toLowerCase().includes(effectiveQuery) ||
        ch.cast.some((tag) => tag.toLowerCase().includes(effectiveQuery))
      );
    });
  }, [sortedChannels, selectedCategory, effectiveQuery]);

  const handleDialSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = dialValue.trim().replace(/\D/g, '');
    if (!cleaned) return;
    const num = Number(cleaned);
    const match = sortedChannels.find((ch) => getStarTimesChannelNumber(ch) === num);
    if (!match) {
      setDialNotice(`CH ${num} not found`);
      return;
    }
    setDialNotice(null);
    setTunedId(match.id);
    onSelectChannel(match);
  };

  const handleStepChannel = (delta: -1 | 1) => {
    if (sortedChannels.length === 0) return;
    const nextIdx = (tunedIndex + delta + sortedChannels.length) % sortedChannels.length;
    const next = sortedChannels[nextIdx];
    setTunedId(next.id);
    setDialNotice(null);
  };

  const tunedNumber = tunedChannel ? getStarTimesChannelNumber(tunedChannel) : 101;
  const tunedMeta = tunedChannel ? STARTIMES_CHANNEL_META[tunedChannel.id] : undefined;

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-4 sm:px-6 sm:py-6 pb-24 lg:pb-12">
      {/* Live Tv Receiver Console */}
      <section
        aria-label="Live Tv"
        className="rounded-2xl glass-panel-strong text-foreground overflow-hidden"
      >
        <div className="h-1 w-full bg-gradient-to-r from-[var(--brand-ink)] via-[var(--brand)] to-[var(--brand-secondary)]" />
        <div className="p-4 sm:p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          {/* Brand + Tuned Readout */}
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-xl bg-surface-strong border border-brand/35 p-1 flex items-center justify-center shrink-0 shadow-sm">
              <img
                src="/images/startimes-icon.png"
                alt="Live Tv"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-foreground">
                  Live Tv
                </h1>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-600/30 dark:border-emerald-400/30 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400 animate-pulse" />
                  {sortedChannels.length} Live Channels
                </span>
              </div>
              {tunedChannel ? (
                <p className="mt-1 text-xs sm:text-sm text-muted truncate tabular-nums">
                  <span className="font-bold text-brand-ink">CH {tunedNumber}</span>
                  {' · '}
                  <span className="font-semibold text-foreground">{tunedChannel.title}</span>
                  <span> · {tunedChannel.genre}</span>
                  {tunedMeta?.region ? <span> · {tunedMeta.region}</span> : null}
                </p>
              ) : (
                <p className="mt-1 text-xs text-muted">Free live East African & international TV</p>
              )}
            </div>
          </div>

          {/* Remote Controls & Dialer */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-xl bg-surface border border-subtle p-1">
              <button
                type="button"
                onClick={() => handleStepChannel(-1)}
                aria-label="Previous channel"
                className="h-9 px-2.5 rounded-lg text-muted hover:text-foreground hover:bg-surface-hover transition-colors inline-flex items-center gap-1 text-xs font-semibold"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                <span>CH-</span>
              </button>
              <span className="px-2.5 text-xs font-mono font-bold text-brand-ink tabular-nums border-x border-subtle">
                {String(tunedNumber).padStart(3, '0')}
              </span>
              <button
                type="button"
                onClick={() => handleStepChannel(1)}
                aria-label="Next channel"
                className="h-9 px-2.5 rounded-lg text-muted hover:text-foreground hover:bg-surface-hover transition-colors inline-flex items-center gap-1 text-xs font-semibold"
              >
                <span>CH+</span>
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleDialSubmit} className="inline-flex items-center rounded-xl bg-surface border border-subtle p-1">
              <label htmlFor="startimes-dial" className="sr-only">
                Jump to channel number
              </label>
              <input
                id="startimes-dial"
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={dialValue}
                onChange={(e) => {
                  setDialValue(e.target.value.replace(/\D/g, ''));
                  if (dialNotice) setDialNotice(null);
                }}
                placeholder="CH #"
                className="h-9 w-16 bg-transparent px-2 text-center font-mono text-xs font-bold text-foreground placeholder:text-muted focus:outline-none tabular-nums"
              />
              <button
                type="submit"
                className="h-9 px-3 rounded-lg bg-surface-strong hover:bg-surface-hover border border-subtle text-xs font-semibold text-foreground transition-colors"
              >
                Go
              </button>
            </form>

            {tunedChannel && (
              <button
                type="button"
                onClick={() => onSelectChannel(tunedChannel)}
                className="h-11 px-4 rounded-xl bg-brand hover:brightness-110 text-brand-foreground text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors shadow-sm"
              >
                <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                <span>Watch CH {tunedNumber}</span>
              </button>
            )}
          </div>
        </div>

        {/* Search & Feedback Row */}
        <div className="px-4 pb-4 sm:px-5 flex flex-col sm:flex-row sm:items-center gap-2.5 border-t border-subtle pt-3">
          <div className="relative flex-1 max-w-md">
            <Search
              className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder="Search Live Tv channel, number, or genre..."
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-surface-strong border border-subtle text-xs sm:text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-brand/60"
            />
          </div>
          {dialNotice ? (
            <p className="text-xs font-semibold text-brand-ink">{dialNotice}</p>
          ) : (
            <p className="text-[11px] text-muted tabular-nums">
              Showing {visibleChannels.length} of {sortedChannels.length} channels · Tap any channel to watch live free
            </p>
          )}
        </div>
      </section>

      {/* Bouquet Category Filter Strip */}
      <div className="mt-4 flex items-center gap-2 overflow-x-auto pb-2" role="tablist" aria-label="Live Tv channel categories">
        {STARTIMES_CATEGORIES.map((category) => {
          const count = categoryCounts.get(category) ?? 0;
          if (category !== 'All' && count === 0) return null;
          const active = selectedCategory === category;
          return (
            <button
              key={category}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSelectedCategory(category)}
              className={`h-9 shrink-0 rounded-full border px-3.5 text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
                active
                  ? 'border-brand bg-brand/20 text-brand-ink shadow-sm'
                  : 'border-subtle bg-surface text-foreground hover:border-brand/50 hover:bg-surface-hover'
              }`}
            >
              {category === 'All' && (
                <Radio className={`w-3.5 h-3.5 ${active ? 'text-brand-ink' : 'text-brand'}`} aria-hidden="true" />
              )}
              <span>{category === 'All' ? 'All Channels' : category}</span>
              <span className={`tabular-nums text-[10px] ${active ? 'text-brand-ink' : 'text-muted'}`}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Channel List */}
      {visibleChannels.length === 0 ? (
        <div className="mt-6 rounded-2xl glass-panel px-6 py-12 text-center">
          <p className="text-sm font-semibold text-foreground">No Live Tv channels match your filter.</p>
          <button
            type="button"
            onClick={() => {
              setSelectedCategory('All');
              setLocalSearch('');
              setDialNotice(null);
            }}
            className="mt-3 h-10 px-4 rounded-full bg-surface-strong hover:bg-surface-hover border border-subtle text-xs font-semibold text-foreground inline-flex items-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset channel filters</span>
          </button>
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-2" role="list" aria-label="Live Tv channels">
          {visibleChannels.map((channel) => {
            const chNum = getStarTimesChannelNumber(channel);
            const meta = STARTIMES_CHANNEL_META[channel.id];
            const isTuned = tunedChannel?.id === channel.id;
            const accent = meta?.accent || '#fb923c';
            const monogram = meta?.monogram || channel.title.slice(0, 4).toUpperCase();
            const bgFrom = meta?.bgFrom || '#332114';
            const bgTo = meta?.bgTo || '#1f140c';
            const rawPoster = (channel.poster || '').trim();
            const hasCustomPoster =
              Boolean(rawPoster) && !rawPoster.toLowerCase().startsWith('data:image/svg+xml');
            const monogramFallback = (
              <>
                <div
                  className="absolute inset-x-0 top-0 h-1"
                  style={{ backgroundColor: accent }}
                />
                <span className="text-sm sm:text-base font-black tracking-tight text-white drop-shadow group-hover:scale-105 transition-transform truncate">
                  {monogram}
                </span>
              </>
            );

            return (
              <button
                key={channel.id}
                type="button"
                role="listitem"
                onClick={() => {
                  setTunedId(channel.id);
                  setDialNotice(null);
                  onSelectChannel(channel);
                }}
                aria-label={`Watch Live Tv Channel ${chNum} ${channel.title} live`}
                className={`group flex w-full items-center gap-3 sm:gap-4 rounded-xl border glass-panel px-2.5 py-2 sm:px-3 sm:py-2.5 text-left transition-all duration-150 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                  isTuned
                    ? 'border-brand ring-1 ring-brand/40'
                    : 'border-glass-edge hover:border-brand/50'
                }`}
              >
                <div
                  className="relative h-12 w-20 sm:h-14 sm:w-24 shrink-0 overflow-hidden rounded-lg flex items-center justify-center border border-white/10"
                  style={{
                    background: `linear-gradient(135deg, ${bgFrom} 0%, ${bgTo} 100%)`,
                  }}
                >
                  {hasCustomPoster ? (
                    <ResilientPosterImage
                      src={rawPoster}
                      alt={channel.title}
                      loading="lazy"
                      className="w-full h-full object-contain bg-[#140e0a] group-hover:scale-105 transition-transform duration-200"
                      fallback={monogramFallback}
                    />
                  ) : (
                    monogramFallback
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="shrink-0 inline-flex items-center rounded bg-[#1f140c]/85 border border-white/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums">
                      CH {chNum}
                    </span>
                    <h2 className="text-sm sm:text-[15px] font-bold text-foreground truncate group-hover:text-brand-ink transition-colors">
                      {channel.title}
                    </h2>
                  </div>
                  <p className="mt-1 text-[11px] sm:text-xs text-muted truncate tabular-nums">
                    {channel.genre}
                    {meta?.region ? ` · ${meta.region}` : ''}
                    {' · Free Live'}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
                  <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-brand/15 border border-brand/35 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-brand-ink">
                    <span className="w-1.5 h-1.5 rounded-full bg-brand animate-pulse" />
                    Live
                  </span>
                  <span className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full bg-brand text-brand-foreground shadow-sm transition-transform group-hover:scale-105">
                    <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-current ml-0.5" aria-hidden="true" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </main>
  );
}
