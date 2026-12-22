import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Phone,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import type { FailedPaymentRecord } from '../services/failedPaymentService';

interface AdminFailedPaymentsPanelProps {
  entries: FailedPaymentRecord[];
  loading?: boolean;
  error?: string | null;
  onRefresh?: () => Promise<void> | void;
  onDelete: (entry: FailedPaymentRecord) => Promise<void> | void;
}

const STAGE_LABELS: Record<FailedPaymentRecord['stage'], string> = {
  start: 'Checkout Start',
  split: 'Split Installment',
  verify: 'Payment Verification',
};

function sanitizeTelHref(phone: string): string {
  return phone.replace(/[^0-9+]/g, '');
}

export function AdminFailedPaymentsPanel({
  entries,
  loading = false,
  error = null,
  onRefresh,
  onDelete,
}: AdminFailedPaymentsPanelProps) {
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

  const totalUgxAmount = useMemo(() => {
    return entries.reduce((sum, item) => {
      if ((item.currency || 'UGX').toUpperCase() === 'UGX') {
        return sum + (Number.isFinite(item.amount) ? item.amount : 0);
      }
      return sum;
    }, 0);
  }, [entries]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((item) => {
      return (
        item.phone.toLowerCase().includes(q) ||
        item.displayName.toLowerCase().includes(q) ||
        item.userEmail.toLowerCase().includes(q) ||
        item.planLabel.toLowerCase().includes(q) ||
        item.planId.toLowerCase().includes(q) ||
        item.status.toLowerCase().includes(q) ||
        item.reason.toLowerCase().includes(q) ||
        (item.movieTitle || '').toLowerCase().includes(q) ||
        (item.reference || '').toLowerCase().includes(q)
      );
    });
  }, [entries, search]);

  const handleCopy = (item: FailedPaymentRecord) => {
    if (!item.phone) return;
    void navigator.clipboard?.writeText(item.phone).then(() => {
      setCopiedId(item.id);
      window.setTimeout(() => {
        setCopiedId((curr) => (curr === item.id ? null : curr));
      }, 1800);
    });
  };

  const handleDelete = async (item: FailedPaymentRecord) => {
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
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl bg-[#0a0a0a] border border-[#1f1f1f] p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#9aa5ba]">Failed Attempts</p>
          <p className="mt-1 text-2xl font-bold text-[#fca5a5] tabular-nums">{entries.length}</p>
        </div>
        <div className="rounded-2xl bg-[#0a0a0a] border border-[#1f1f1f] p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#9aa5ba]">Unique Numbers</p>
          <p className="mt-1 text-2xl font-bold text-[#fdba74] tabular-nums">{uniquePhoneCount}</p>
        </div>
        <div className="rounded-2xl bg-[#0a0a0a] border border-[#1f1f1f] p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#9aa5ba]">Unresolved (UGX)</p>
          <p className="mt-1 text-2xl font-bold text-white tabular-nums">
            {totalUgxAmount.toLocaleString()}
          </p>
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
            placeholder="Search phone, user, plan, status, or reason..."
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

      {error && (
        <div className="rounded-xl bg-[#25171c] border border-rose-500/30 px-4 py-3 text-xs text-[#fca5a5] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Table */}
      <div className="rounded-xl bg-[#0a0a0a] border border-[#1f1f1f] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0a0a0a] text-[#7c869a] border-b border-[#1f1f1f]">
              <tr>
                <th className="py-2.5 px-4 font-medium">User</th>
                <th className="py-2.5 px-4 font-medium">Phone Number</th>
                <th className="py-2.5 px-4 font-medium">Plan &amp; Amount</th>
                <th className="py-2.5 px-4 font-medium">Status &amp; Reason</th>
                <th className="py-2.5 px-4 font-medium">Time</th>
                <th className="py-2.5 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1c1c1c]">
              {filtered.map((item) => {
                const dateLabel = item.createdAtMs
                  ? new Date(item.createdAtMs).toLocaleString()
                  : 'Just now';
                const telHref = sanitizeTelHref(item.phone);
                const formattedAmount =
                  item.amount > 0
                    ? `${item.amount.toLocaleString()} ${item.currency || 'UGX'}`
                    : '—';

                return (
                  <tr key={item.id} className="hover:bg-[#141414]/60 align-top">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-white">{item.displayName || 'Member'}</p>
                      <p className="text-[11px] text-[#7c869a] break-all">
                        {item.userEmail || 'No email'}
                      </p>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {item.phone && telHref ? (
                        <div className="flex items-center gap-1.5">
                          <a
                            href={`tel:${telHref}`}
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
                      ) : (
                        <span className="text-[#6d778a]">Not provided</span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-white">{item.planLabel}</p>
                      <p className="text-[11px] text-[#9aa5ba] tabular-nums">{formattedAmount}</p>
                      {item.movieTitle && (
                        <p className="text-[11px] text-[#7c869a] mt-0.5 truncate max-w-[180px]">
                          Title: {item.movieTitle}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 max-w-[260px]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-[#fca5a5]">
                          {item.status || 'FAILED'}
                        </span>
                        <span className="text-[11px] text-[#6d778a]">
                          · {STAGE_LABELS[item.stage] || 'Checkout'}
                        </span>
                      </div>
                      {item.reason && (
                        <p className="text-[11px] text-[#b7c0d1] mt-1 leading-snug break-words">
                          {item.reason}
                        </p>
                      )}
                      {item.reference && (
                        <p className="text-[10px] text-[#6d778a] mt-1 font-mono truncate max-w-[220px]">
                          Ref: {item.reference}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-[#9aa5ba] tabular-nums whitespace-nowrap">
                      {dateLabel}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        disabled={deletingId === item.id}
                        onClick={() => void handleDelete(item)}
                        aria-label={`Delete failed payment entry for ${item.phone || item.userEmail || 'user'}`}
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
                  <td colSpan={6} className="py-10 px-4 text-center text-[#7c869a]">
                    {loading
                      ? 'Loading failed payment attempts...'
                      : search.trim()
                        ? 'No failed payment attempts match your search.'
                        : 'No failed subscription payment attempts recorded yet.'}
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
