import { useCallback, useEffect, useState, FormEvent } from 'react';
import { Wallet, RefreshCw, ArrowUpRight, Check } from 'lucide-react';
import {
  fetchMyWallet,
  submitWalletPayoutRequest,
  type MemberWalletSummary,
} from '../services/walletService';

function formatUgx(amount: number): string {
  return `${Math.round(amount || 0).toLocaleString()} UGX`;
}

export function MemberEarningsCard({ variant = 'dark' }: { variant?: 'dark' | 'light' }) {
  const [wallet, setWallet] = useState<MemberWalletSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [fullName, setFullName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchMyWallet();
      setWallet(res);
      setAmountInput((prev) => (prev ? prev : res.availableUgx >= res.minPayoutUgx ? String(res.availableUgx) : ''));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load earnings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRequestPayout = async (e: FormEvent) => {
    e.preventDefault();
    if (!wallet || submitting) return;
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const updated = await submitWalletPayoutRequest({
        fullName: fullName.trim(),
        phoneNumber: phoneNumber.trim(),
        amountUgx: Math.round(Number(amountInput)),
      });
      setWallet(updated);
      setAmountInput('');
      setNotice('Payout request submitted! The owner will review and send via Mobile Money.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit payout request.');
    } finally {
      setSubmitting(false);
    }
  };

  const isLight = variant === 'light';
  const cardCls = isLight
    ? 'rounded-2xl border border-slate-200 bg-white/90 text-slate-900 p-4 space-y-4 shadow-sm'
    : 'rounded-2xl border border-white/10 bg-[#141418] text-white p-4 sm:p-5 space-y-4';
  const subTextCls = isLight ? 'text-slate-600' : 'text-[#9aa5ba]';
  const tileCls = isLight
    ? 'rounded-xl bg-slate-50 border border-slate-200/80 p-3'
    : 'rounded-xl bg-black/50 border border-white/10 p-3';
  const inputCls = isLight
    ? 'w-full h-9 px-3 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-amber-500'
    : 'w-full h-9 px-3 rounded-lg bg-black border border-white/15 text-xs text-white placeholder:text-[#6d778a] focus:outline-none focus:border-[#fb923c]';

  const canRequest = Boolean(wallet && wallet.availableUgx >= wallet.minPayoutUgx);

  return (
    <div className={cardCls}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Wallet className="w-4 h-4 text-[#34d399] shrink-0" />
          <div className="min-w-0">
            <h3 className="text-sm font-bold truncate">My Commission Wallet</h3>
            <p className={`text-[11px] ${subTextCls}`}>
              {wallet
                ? `${wallet.isAgent ? 'Approved Agent' : 'Referrer'} rate: ${wallet.commissionPct}% per paid subscriber`
                : 'Earn automatically on every paid referral'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className={`h-8 w-8 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
            isLight
              ? 'border-slate-200 hover:bg-slate-100 text-slate-700'
              : 'border-white/10 hover:bg-white/10 text-zinc-200'
          }`}
          aria-label="Refresh earnings"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {error && (
        <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
          {error}
        </p>
      )}
      {notice && (
        <p className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-lg px-3 py-2 flex items-center gap-1.5">
          <Check className="w-3.5 h-3.5 shrink-0" />
          <span>{notice}</span>
        </p>
      )}

      <div className="grid grid-cols-3 gap-2.5">
        <div className={tileCls}>
          <p className={`text-[10px] uppercase tracking-wider ${subTextCls}`}>Available</p>
          <p className="mt-1 text-sm sm:text-base font-bold text-[#10b981] tabular-nums">
            {formatUgx(wallet?.availableUgx || 0)}
          </p>
        </div>
        <div className={tileCls}>
          <p className={`text-[10px] uppercase tracking-wider ${subTextCls}`}>Earned</p>
          <p className="mt-1 text-sm sm:text-base font-bold tabular-nums">
            {formatUgx(wallet?.lifetimeEarnedUgx || 0)}
          </p>
        </div>
        <div className={tileCls}>
          <p className={`text-[10px] uppercase tracking-wider ${subTextCls}`}>Pending</p>
          <p className="mt-1 text-sm sm:text-base font-bold text-[#f59e0b] tabular-nums">
            {formatUgx(wallet?.pendingPayoutUgx || 0)}
          </p>
        </div>
      </div>

      {canRequest ? (
        <form onSubmit={handleRequestPayout} className="space-y-2.5 pt-1">
          <p className={`text-xs font-medium ${subTextCls}`}>
            Request Mobile Money Payout (min {formatUgx(wallet?.minPayoutUgx || 5000)})
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              required
              placeholder="Full name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className={inputCls}
            />
            <input
              type="tel"
              required
              placeholder="MTN/Airtel phone"
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              className={inputCls}
            />
            <input
              type="number"
              required
              min={wallet?.minPayoutUgx || 5000}
              max={wallet?.availableUgx || 0}
              placeholder="Amount UGX"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className={`${inputCls} tabular-nums`}
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="h-9 px-4 rounded-full bg-[#fb923c] hover:bg-[#fdba74] disabled:opacity-50 text-[#1f1308] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <ArrowUpRight className="w-3.5 h-3.5" />
            <span>{submitting ? 'Submitting...' : 'Request Payout'}</span>
          </button>
        </form>
      ) : (
        <p className={`text-[11px] ${subTextCls}`}>
          Share your referral link. Once your balance reaches{' '}
          <strong className="tabular-nums">{formatUgx(wallet?.minPayoutUgx || 5000)}</strong>, you can request a Mobile Money payout right here.
        </p>
      )}

      {wallet && wallet.commissions.length > 0 && (
        <div className="space-y-1.5 pt-2 border-t border-white/10">
          <p className={`text-[11px] font-semibold uppercase tracking-wider ${subTextCls}`}>
            Recent Commissions
          </p>
          <div className="space-y-1 max-h-36 overflow-y-auto">
            {wallet.commissions.slice(0, 8).map((c) => (
              <div
                key={c.paymentId}
                className="flex items-center justify-between text-xs py-1 gap-2"
              >
                <span className={`truncate ${subTextCls}`}>
                  {c.payerMasked} · {c.planLabel} ({c.commissionPct}%)
                </span>
                <span className="font-semibold text-[#10b981] whitespace-nowrap tabular-nums">
                  +{c.commissionAmount.toLocaleString()} {c.currency}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
