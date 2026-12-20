import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Gift, RefreshCw, Search, X } from 'lucide-react';
import {
  fetchAdminReferrals,
  updateAdminReferralStatus,
  type AdminReferralRecord,
  type AdminReferralsResponse,
  type ReferralPayoutStatus,
} from '../services/referralService';

const STATUS_BADGE: Record<ReferralPayoutStatus, { label: string; className: string }> = {
  in_progress: {
    label: 'In Progress',
    className: 'bg-[#1f2937] text-[#cbd5e1] border-[#334155]',
  },
  eligible: {
    label: 'Eligible (10/10)',
    className: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
  },
  pending_payout: {
    label: 'Pending Payout',
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
  },
  paid: {
    label: 'Paid',
    className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
  },
  rejected: {
    label: 'Rejected',
    className: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
  },
};

export function AdminReferralsPanel() {
  const [data, setData] = useState<AdminReferralsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | ReferralPayoutStatus>('all');
  const [busyUid, setBusyUid] = useState<string | null>(null);

  const loadReferrals = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const next = await fetchAdminReferrals();
      setData(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load referrals.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReferrals();
  }, [loadReferrals]);

  const handleUpdateStatus = async (
    record: AdminReferralRecord,
    status: 'paid' | 'rejected' | 'pending_payout'
  ) => {
    setBusyUid(record.uid);
    setError('');
    try {
      const updated = await updateAdminReferralStatus({
        uid: record.uid,
        status,
      });
      setData((prev) => {
        if (!prev) return prev;
        const referrals = prev.referrals.map((r) => (r.uid === updated.uid ? updated : r));
        return {
          ...prev,
          referrals,
          pendingPayoutCount: referrals.filter((r) => r.status === 'pending_payout').length,
          paidCount: referrals.filter((r) => r.status === 'paid').length,
        };
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update payout status.');
    } finally {
      setBusyUid(null);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.referrals || []).filter((item) => {
      if (filter !== 'all' && item.status !== filter) return false;
      if (!q) return true;
      return (
        item.displayName.toLowerCase().includes(q) ||
        item.email.toLowerCase().includes(q) ||
        item.code.toLowerCase().includes(q) ||
        (item.claim?.phoneNumber || '').toLowerCase().includes(q) ||
        (item.claim?.fullName || '').toLowerCase().includes(q)
      );
    });
  }, [data?.referrals, filter, search]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-[#27190f] border border-[#4a311f] p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#9aa5ba]">Referrers</p>
          <p className="mt-1 text-2xl font-bold text-white tabular-nums">
            {data?.totalReferrers ?? 0}
          </p>
        </div>
        <div className="rounded-2xl bg-[#27190f] border border-[#4a311f] p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#9aa5ba]">Verified Sign-ups</p>
          <p className="mt-1 text-2xl font-bold text-[#fdba74] tabular-nums">
            {data?.totalVerifiedReferrals ?? 0}
          </p>
        </div>
        <div className="rounded-2xl bg-[#27190f] border border-[#4a311f] p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#9aa5ba]">Pending Payouts</p>
          <p className="mt-1 text-2xl font-bold text-amber-300 tabular-nums">
            {data?.pendingPayoutCount ?? 0}
          </p>
        </div>
        <div className="rounded-2xl bg-[#27190f] border border-[#4a311f] p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#9aa5ba]">Paid Rewards</p>
          <p className="mt-1 text-2xl font-bold text-emerald-300 tabular-nums">
            {data?.paidCount ?? 0}
          </p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative max-w-sm w-full">
          <Search className="w-4 h-4 text-[#6d778a] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search referrer, code, phone..."
            className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#332114] border border-[#4a311f] text-sm text-white placeholder:text-[#8e98ad] focus:outline-none focus:border-[#fb923c]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as 'all' | ReferralPayoutStatus)}
            className="h-10 px-3 rounded-xl bg-[#332114] border border-[#4a311f] text-xs font-medium text-white focus:outline-none focus:border-[#fb923c]"
          >
            <option value="all">All Statuses</option>
            <option value="pending_payout">Pending Payout</option>
            <option value="eligible">Eligible (10/10)</option>
            <option value="in_progress">In Progress</option>
            <option value="paid">Paid</option>
            <option value="rejected">Rejected</option>
          </select>

          <button
            type="button"
            onClick={() => void loadReferrals()}
            disabled={loading}
            className="inline-flex h-10 items-center gap-1.5 px-3 rounded-xl bg-[#332114] border border-[#4a311f] text-xs font-medium text-white hover:bg-[#4a311f] disabled:opacity-60 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-500/35 px-3 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      <div className="rounded-2xl bg-[#27190f] border border-[#4a311f] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#332114] text-[#9aa5ba] uppercase tracking-wider text-[11px]">
              <tr>
                <th className="px-4 py-3">Member</th>
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3">Referrals</th>
                <th className="px-4 py-3">Payout Details</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#4a311f]/70">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[#9aa5ba]">
                    <Gift className="w-5 h-5 mx-auto mb-1.5 opacity-60" />
                    {loading ? 'Loading referral activity…' : 'No referral records yet.'}
                  </td>
                </tr>
              ) : (
                filtered.map((item) => {
                  const badge = STATUS_BADGE[item.status] || STATUS_BADGE.in_progress;
                  const isBusy = busyUid === item.uid;
                  return (
                    <tr key={item.uid} className="hover:bg-[#332114]/50">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-white">{item.displayName}</p>
                        <p className="text-[11px] text-[#9aa5ba]">{item.email}</p>
                      </td>
                      <td className="px-4 py-3 font-mono text-[#fdba74]">{item.code}</td>
                      <td className="px-4 py-3 font-semibold text-white tabular-nums">
                        {item.verifiedCount} / {data?.targetCount ?? 10}
                      </td>
                      <td className="px-4 py-3">
                        {item.claim ? (
                          <div>
                            <p className="text-white font-medium">{item.claim.fullName}</p>
                            <p className="text-[11px] text-[#fdba74] tabular-nums">
                              {item.claim.phoneNumber}
                            </p>
                          </div>
                        ) : (
                          <span className="text-[#6d778a]">Not requested</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {item.claim && (
                          <div className="inline-flex items-center gap-1.5">
                            {item.status !== 'paid' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleUpdateStatus(item, 'paid')}
                                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-600/35 disabled:opacity-50 text-[11px] font-semibold"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Mark Paid
                              </button>
                            )}
                            {item.status === 'pending_payout' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleUpdateStatus(item, 'rejected')}
                                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-rose-600/20 border border-rose-500/40 text-rose-300 hover:bg-rose-600/35 disabled:opacity-50 text-[11px] font-semibold"
                              >
                                <X className="w-3.5 h-3.5" />
                                Reject
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <p className="text-[11px] text-[#9aa5ba]">
        Send {(data?.rewardUgx ?? 10000).toLocaleString()} UGX via Mobile Money manually before clicking Mark Paid.
      </p>
    </div>
  );
}
