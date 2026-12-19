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
      {/* StarTimes Decoder Receiver Console */}
      <section
        aria-label="StarTimes Live TV Decoder"
        className="rounded-2xl bg-[#0b192c] text-white border border-white/10 shadow-xl overflow-hidden"
      >
        <div className="h-1 w-full bg-gradient-to-r from-[#eab308] via-[#facc15] to-[#eab308]" />
        <div className="p-4 sm:p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          {/* Brand + Tuned Readout */}
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-xl bg-[#112240] border border-[#facc15]/25 p-1 flex items-center justify-center shrink-0 shadow-lg shadow-black/30">
              <img
                src="/images/startimes-icon.png"
                alt="StarTimes"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-white">
                  StarTimes Decoder
                </h1>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  {sortedChannels.length} Live Channels
                </span>
              </div>
              {tunedChannel ? (
                <p className="mt-1 text-xs sm:text-sm text-slate-300 truncate tabular-nums">
                  <span className="font-bold text-[#facc15]">CH {tunedNumber}</span>
                  {' · '}
                  <span className="font-semibold text-white">{tunedChannel.title}</span>
                  <span className="text-slate-400"> · {tunedChannel.genre}</span>
                  {tunedMeta?.region ? <span className="text-slate-400"> · {tunedMeta.region}</span> : null}
                </p>
              ) : (
                <p className="mt-1 text-xs text-slate-400">Free live East African & international TV</p>
              )}
            </div>
          </div>

          {/* Remote Controls & Dialer */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-xl bg-[#112240] border border-white/10 p-1">
              <button
                type="button"
                onClick={() => handleStepChannel(-1)}
                aria-label="Previous channel"
                className="h-9 px-2.5 rounded-lg text-slate-300 hover:text-white hover:bg-[#1a3154] transition-colors inline-flex items-center gap-1 text-xs font-semibold"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                <span>CH-</span>
              </button>
              <span className="px-2.5 text-xs font-mono font-bold text-[#facc15] tabular-nums border-x border-white/10">
                {String(tunedNumber).padStart(3, '0')}
              </span>
              <button
                type="button"
                onClick={() => handleStepChannel(1)}
                aria-label="Next channel"
                className="h-9 px-2.5 rounded-lg text-slate-300 hover:text-white hover:bg-[#1a3154] transition-colors inline-flex items-center gap-1 text-xs font-semibold"
              >
                <span>CH+</span>
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleDialSubmit} className="inline-flex items-center rounded-xl bg-[#112240] border border-white/10 p-1">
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
                className="h-9 w-16 bg-transparent px-2 text-center font-mono text-xs font-bold text-white placeholder:text-slate-400 focus:outline-none tabular-nums"
              />
              <button
                type="submit"
                className="h-9 px-3 rounded-lg bg-white/10 hover:bg-[#1a3154] text-xs font-semibold text-white transition-colors"
              >
                Go
              </button>
            </form>

            {tunedChannel && (
              <button
                type="button"
                onClick={() => onSelectChannel(tunedChannel)}
                className="h-11 px-4 rounded-xl bg-[#eab308] hover:bg-[#facc15] text-[#0b192c] text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors shadow-md shadow-black/30"
              >
                <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                <span>Watch CH {tunedNumber}</span>
              </button>
            )}
          </div>
        </div>

        {/* Search & Feedback Row */}
        <div className="px-4 pb-4 sm:px-5 flex flex-col sm:flex-row sm:items-center gap-2.5 border-t border-white/10 pt-3">
          <div className="relative flex-1 max-w-md">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder="Search StarTimes channel, number, or genre..."
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#112240] border border-white/10 text-xs sm:text-sm text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#facc15]/60"
            />
          </div>
          {dialNotice ? (
            <p className="text-xs font-medium text-[#facc15]">{dialNotice}</p>
          ) : (
            <p className="text-[11px] text-slate-400 tabular-nums">
              Showing {visibleChannels.length} of {sortedChannels.length} channels · Tap any channel to watch live free
            </p>
          )}
        </div>
      </section>

      {/* Bouquet Category Filter Strip */}
      <div className="mt-4 flex items-center gap-2 overflow-x-auto pb-2" role="tablist" aria-label="StarTimes channel categories">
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
                  ? 'border-[#0b192c] bg-[#0b192c] text-[#facc15] shadow-sm'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-[#0b192c]/40 hover:text-[#0b192c]'
              }`}
            >
              {category === 'All' && (
                <Radio className={`w-3.5 h-3.5 ${active ? 'text-[#facc15]' : 'text-[#b45309]'}`} aria-hidden="true" />
              )}
              <span>{category === 'All' ? 'All Channels' : category}</span>
              <span className={`tabular-nums text-[10px] ${active ? 'text-white/80' : 'text-slate-400'}`}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Channel Grid */}
      {visibleChannels.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 px-6 py-12 text-center">
          <p className="text-sm font-semibold text-slate-800">No StarTimes channels match your filter.</p>
          <button
            type="button"
            onClick={() => {
              setSelectedCategory('All');
              setLocalSearch('');
              setDialNotice(null);
            }}
            className="mt-3 h-10 px-4 rounded-full bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset channel filters</span>
          </button>
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 sm:gap-4">
          {visibleChannels.map((channel) => {
            const chNum = getStarTimesChannelNumber(channel);
            const meta = STARTIMES_CHANNEL_META[channel.id];
            const isTuned = tunedChannel?.id === channel.id;
            const accent = meta?.accent || '#eab308';
            const monogram = meta?.monogram || channel.title.slice(0, 4).toUpperCase();
            const bgFrom = meta?.bgFrom || '#112240';
            const bgTo = meta?.bgTo || '#0b192c';

            return (
              <button
                key={channel.id}
                type="button"
                onClick={() => {
                  setTunedId(channel.id);
                  setDialNotice(null);
                  onSelectChannel(channel);
                }}
                aria-label={`Watch StarTimes Channel ${chNum} ${channel.title} live`}
                className={`group text-left rounded-xl border bg-white p-2 shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[#eab308] ${
                  isTuned
                    ? 'border-[#eab308] ring-1 ring-[#eab308]/40'
                    : 'border-slate-200/90 hover:border-[#0b192c]/30'
                }`}
              >
                <div
                  className="relative aspect-[16/10] w-full overflow-hidden rounded-lg flex flex-col items-center justify-center px-2"
                  style={{
                    background: `linear-gradient(135deg, ${bgFrom} 0%, ${bgTo} 100%)`,
                  }}
                >
                  <div
                    className="absolute inset-x-0 top-0 h-1"
                    style={{ backgroundColor: accent }}
                  />
                  <div className="absolute left-2 top-2 inline-flex items-center rounded bg-[#0b192c]/80 border border-white/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums">
                    CH {chNum}
                  </div>
                  <div className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-[#eab308] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[#0b192c] shadow">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#0b192c] animate-pulse" />
                    Live
                  </div>
                  <span className="text-2xl sm:text-3xl font-black tracking-tight text-white drop-shadow group-hover:scale-105 transition-transform">
                    {monogram}
                  </span>
                  {meta?.region && (
                    <span className="mt-1 text-[9px] font-bold uppercase tracking-wider text-white/70">
                      {meta.region}
                    </span>
                  )}
                  <div className="absolute inset-0 bg-[#0b192c]/0 group-hover:bg-[#0b192c]/25 transition-colors flex items-center justify-center">
                    <span className="opacity-0 group-hover:opacity-100 transition-opacity w-9 h-9 rounded-full bg-[#eab308] text-[#0b192c] flex items-center justify-center shadow-lg">
                      <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
                    </span>
                  </div>
                </div>

                <div className="mt-2 px-0.5 pb-0.5">
                  <h2 className="text-xs sm:text-[13px] font-bold text-slate-900 truncate group-hover:text-[#0b192c] transition-colors">
                    {channel.title}
                  </h2>
                  <p className="mt-0.5 text-[10.5px] text-slate-500 truncate tabular-nums">
                    {channel.genre} · Free Live
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </main>
  );
}
