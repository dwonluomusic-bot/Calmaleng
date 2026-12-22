import { useMemo, useState } from 'react';
import { Check, Copy, Phone, Radio, RefreshCw, Search, Trash2 } from 'lucide-react';
import type { LiveTvPhoneRecord } from '../services/liveTvPhoneService';

interface AdminLiveTvPhonesPanelProps {
  entries: LiveTvPhoneRecord[];
  loading?: boolean;
  onRefresh?: () => Promise<void> | void;
  onDelete: (entry: LiveTvPhoneRecord) => Promise<void> | void;
}

export function AdminLiveTvPhonesPanel({
  entries,
  loading = false,
  onRefresh,
  onDelete,
}: AdminLiveTvPhonesPanelProps) {
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const uniquePhoneCount = useMemo(() => {
    const set = new Set<string>();
    for (const item of entries) {
      const normalized = item.phone.replace(/\D/g, '');
      if (normalized) set.add(normalized);
    }
    return set.size;
  }, [entries]);

  const guestCount = useMemo(
    () => entries.filter((item) => !item.userId || item.userId === 'guest').length,
    [entries]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (item) =>
        item.phone.toLowerCase().includes(q) ||
        item.channelTitle.toLowerCase().includes(q) ||
        item.displayName.toLowerCase().includes(q) ||
        item.userEmail.toLowerCase().includes(q)
    );
  }, [entries, search]);

  const handleCopy = (item: LiveTvPhoneRecord) => {
    void navigator.clipboard?.writeText(item.phone).then(() => {
      setCopiedId(item.id);
      window.setTimeout(() => {
        setCopiedId((curr) => (curr === item.id ? null : curr));
      }, 1800);
    });
  };

  const handleDelete = async (item: LiveTvPhoneRecord) => {
    setDeletingId(item.id);
    try {
      await onDelete(item);
    } finally {
      setDeletingId((curr) => (curr === item.id ? null : curr));
    }
  };

  return (
    <div className="space-y-4">
      {/* KPI Row */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl bg-[#0a0a0a] border border-[#1f1f1f] p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#9aa5ba]">Total Entries</p>
          <p className="mt-1 text-2xl font-bold text-white tabular-nums">{entries.length}</p>
        </div>
        <div className="rounded-2xl bg-[#0a0a0a] border border-[#1f1f1f] p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#9aa5ba]">Unique Numbers</p>
          <p className="mt-1 text-2xl font-bold text-[#fdba74] tabular-nums">{uniquePhoneCount}</p>
        </div>
        <div className="rounded-2xl bg-[#0a0a0a] border border-[#1f1f1f] p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#9aa5ba]">Guest Viewers</p>
          <p className="mt-1 text-2xl font-bold text-white tabular-nums">{guestCount}</p>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative max-w-sm w-full">
          <Search className="w-4 h-4 text-[#6d778a] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by phone, channel, name, or email..."
            className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#0a0a0a] border border-[#222222] text-xs text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74]"
          />
        </div>

        {onRefresh && (
          <button
            type="button"
            disabled={loading}
            onClick={() => void onRefresh()}
            className="h-9 px-3.5 rounded-xl bg-[#0a0a0a] border border-[#1f1f1f] hover:border-[#fdba74] text-xs font-medium text-white inline-flex items-center gap-1.5 self-start sm:self-auto disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        )}
      </div>

      {/* Table */}
      <div className="rounded-xl bg-[#0a0a0a] border border-[#1f1f1f] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0a0a0a] text-[#7c869a] border-b border-[#1f1f1f]">
              <tr>
                <th className="py-2.5 px-4 font-medium">Viewer</th>
                <th className="py-2.5 px-4 font-medium">Phone Number</th>
                <th className="py-2.5 px-4 font-medium">Channel</th>
                <th className="py-2.5 px-4 font-medium">Submitted</th>
                <th className="py-2.5 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1c1c1c]">
              {filtered.map((item) => {
                const isGuest = !item.userId || item.userId === 'guest';
                const dateLabel = item.createdAtMs
                  ? new Date(item.createdAtMs).toLocaleString()
                  : 'Just now';
                return (
                  <tr key={item.id} className="hover:bg-[#141414]/60">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-white">
                        {item.displayName || (isGuest ? 'Guest Viewer' : 'Member')}
                      </p>
                      <p className="text-[11px] text-[#7c869a]">
                        {item.userEmail || (isGuest ? 'Not signed in' : 'Signed-in member')}
                      </p>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <a
                          href={`tel:${item.phone.replace(/\s+/g, '')}`}
                          className="inline-flex items-center gap-1.5 font-medium text-[#fed7aa] hover:underline tabular-nums"
                        >
                          <Phone className="w-3.5 h-3.5 shrink-0" />
                          <span>{item.phone}</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => handleCopy(item)}
                          className="p-1 rounded-md text-[#7c869a] hover:text-white hover:bg-[#1f1f1f] transition-colors"
                          title="Copy phone number"
                          aria-label={`Copy ${item.phone}`}
                        >
                          {copiedId === item.id ? (
                            <Check className="w-3.5 h-3.5 text-[#34d399]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span className="inline-flex items-center gap-1.5 text-white font-medium">
                        <Radio className="w-3.5 h-3.5 text-[#fb923c] shrink-0" />
                        <span className="truncate max-w-[180px]">{item.channelTitle}</span>
                      </span>
                    </td>
                    <td className="py-3 px-4 text-[#9aa5ba] tabular-nums whitespace-nowrap">
                      {dateLabel}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        disabled={deletingId === item.id}
                        onClick={() => void handleDelete(item)}
                        aria-label={`Delete phone entry ${item.phone}`}
                        className="p-1.5 rounded-lg text-[#9aa5ba] hover:text-rose-400 hover:bg-rose-500/10 transition-colors disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}

              {filtered.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-10 px-4 text-center text-[#7c869a]">
                    {search.trim()
                      ? 'No Live Tv phone numbers match your search.'
                      : 'No Live Tv phone numbers submitted yet.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
