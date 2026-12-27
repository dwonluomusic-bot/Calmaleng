import { useCallback, useEffect, useMemo, useState, FormEvent } from 'react';
import { RefreshCw, Check, X, Search, Wallet, Users, ArrowUpRight, Send } from 'lucide-react';
import {
  checkWalletPayoutMtnStatus,
  checkWalletPayoutPesajetStatus,
  fetchAdminWallet,
  reviewAdminWalletPayout,
  sendWalletPayoutViaMtn,
  sendWalletPayoutViaPesajet,
  updateAdminWalletConfig,
  type AdminWalletResponse,
  type WalletPayoutRequest,
} from '../services/walletService';

function formatUgx(amount: number): string {
  return `${Math.round(amount || 0).toLocaleString()} UGX`;
}

function formatDate(ms: number): string {
  if (!ms) return '—';
  try {
    return new Date(ms).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export function AdminWalletPanel() {
  const [data, setData] = useState<AdminWalletResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const [refPct, setRefPct] = useState('10');
  const [agentPct, setAgentPct] = useState('15');
  const [minPayout, setMinPayout] = useState('5000');
  const [savingConfig, setSavingConfig] = useState(false);

  const [payoutRefs, setPayoutRefs] = useState<Record<string, string>>({});
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  const loadWallet = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminWallet();
      setData(res);
      setRefPct(String(res.config.referrerCommissionPct));
      setAgentPct(String(res.config.agentCommissionPct));
      setMinPayout(String(res.config.minPayoutUgx));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load app wallet.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWallet();
  }, [loadWallet]);

  const handleSaveConfig = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSavingConfig(true);
    try {
      const updated = await updateAdminWalletConfig({
        referrerCommissionPct: Math.round(Number(refPct)),
        agentCommissionPct: Math.round(Number(agentPct)),
        minPayoutUgx: Math.round(Number(minPayout)),
      });
      setData((prev) => (prev ? { ...prev, config: updated } : prev));
      setNotice(
        `Saved split rates: ${updated.referrerCommissionPct}% Referrer, ${updated.agentCommissionPct}% Agent, ${updated.minPayoutUgx.toLocaleString()} UGX min payout.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save split settings.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleReviewPayout = async (payout: WalletPayoutRequest, status: 'paid' | 'rejected') => {
    setError(null);
    setNotice(null);
    setReviewingId(payout.id);
    try {
      const reference = (payoutRefs[payout.id] || '').trim();
      await reviewAdminWalletPayout(payout.id, {
        status,
        reference: status === 'paid' ? reference : undefined,
      });
      setNotice(
        status === 'paid'
          ? `Marked payout to ${payout.recipientName} (${formatUgx(payout.amountUgx)}) as Paid.`
          : `Rejected payout request from ${payout.recipientName}.`
      );
      await loadWallet();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update payout status.');
    } finally {
      setReviewingId(null);
    }
  };

  const handleSendViaMtn = async (payout: WalletPayoutRequest) => {
    setError(null);
    setNotice(null);
    setReviewingId(payout.id);
    try {
      const updated = await sendWalletPayoutViaMtn(payout.id);
      setNotice(
        `MTN MoMo transfer initiated for ${payout.recipientName} (${formatUgx(payout.amountUgx)}). Ref: ${updated.mtnReferenceId || 'pending'}. Click Check MTN Status to confirm delivery.`
      );
      await loadWallet();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send MTN MoMo payout.');
      await loadWallet();
    } finally {
      setReviewingId(null);
    }
  };

  const handleCheckMtnStatus = async (payout: WalletPayoutRequest) => {
    setError(null);
    setNotice(null);
    setReviewingId(payout.id);
    try {
      const { result } = await checkWalletPayoutMtnStatus(payout.id);
      if (result.status === 'SUCCESSFUL') {
        setNotice(
          `MTN MoMo confirmed payout to ${payout.recipientName} (${formatUgx(payout.amountUgx)}). Ref: ${result.financialTransactionId || payout.mtnReferenceId}.`
        );
      } else if (result.status === 'FAILED') {
        setError(result.reason || 'MTN MoMo transfer failed.');
      } else {
        setNotice(`MTN MoMo transfer for ${payout.recipientName} is still PENDING. Check again shortly.`);
      }
      await loadWallet();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check MTN MoMo payout status.');
    } finally {
      setReviewingId(null);
    }
  };

  const handleSendViaPesajet = async (payout: WalletPayoutRequest) => {
    setError(null);
    setNotice(null);
    setReviewingId(payout.id);
    try {
      const updated = await sendWalletPayoutViaPesajet(payout.id);
      setNotice(
        `PesaJet transfer initiated for ${payout.recipientName} (${formatUgx(payout.amountUgx)}). Ref: ${updated.pesajetReferenceId || 'pending'}. Click Check PesaJet Status to confirm delivery.`
      );
      await loadWallet();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send PesaJet payout.');
      await loadWallet();
    } finally {
      setReviewingId(null);
    }
  };

  const handleCheckPesajetStatus = async (payout: WalletPayoutRequest) => {
    setError(null);
    setNotice(null);
    setReviewingId(payout.id);
    try {
      const { result } = await checkWalletPayoutPesajetStatus(payout.id);
      if (result.status === 'SUCCESSFUL') {
        setNotice(
          `PesaJet confirmed payout to ${payout.recipientName} (${formatUgx(payout.amountUgx)}). Ref: ${result.financialTransactionId || payout.pesajetReferenceId}.`
        );
      } else if (result.status === 'FAILED') {
        setError(result.reason || 'PesaJet transfer failed.');
      } else {
        setNotice(`PesaJet transfer for ${payout.recipientName} is still PENDING. Check again shortly.`);
      }
      await loadWallet();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check PesaJet payout status.');
    } finally {
      setReviewingId(null);
    }
  };

  const filteredTransactions = useMemo(() => {
    const items = data?.transactions || [];
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (t) =>
        t.payerEmail.toLowerCase().includes(q) ||
        t.planLabel.toLowerCase().includes(q) ||
        t.provider.toLowerCase().includes(q) ||
        (t.recipientEmail || '').toLowerCase().includes(q) ||
        t.recipientRole.toLowerCase().includes(q)
    );
  }, [data?.transactions, search]);

  const ownerRefShare = Math.max(0, 100 - (Math.round(Number(refPct)) || 0));
  const ownerAgentShare = Math.max(0, 100 - (Math.round(Number(agentPct)) || 0));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs text-[#9aa5ba]">
            Real customer payments settle through your active gateway; this wallet tracks verified credits, commission splits, and payout requests.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadWallet()}
          disabled={loading}
          className="h-9 px-3.5 rounded-xl bg-[#161616] hover:bg-[#222222] border border-white/10 text-xs font-medium text-white inline-flex items-center gap-2 transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-[#2a151b] border border-[#ef4444]/40 text-xs text-[#fca5a5] flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-white/70 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-xl bg-[#0e241b] border border-[#34d399]/40 text-xs text-[#a7f3d0] flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-white/70 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className="p-4 rounded-2xl bg-[#111111] border border-[#34d399]/30">
          <div className="flex items-center justify-between text-xs text-[#9aa5ba]">
            <span>App Owner Net Balance</span>
            <Wallet className="w-4 h-4 text-[#34d399]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#34d399] tabular-nums">
            {formatUgx(data?.summary.availableAppUgx || 0)}
          </p>
          <p className="mt-1 text-[11px] text-[#7e89a0] tabular-nums">
            {data?.summary.transactionCount || 0} verified payments
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-[#111111] border border-white/10">
          <div className="flex items-center justify-between text-xs text-[#9aa5ba]">
            <span>Gross Collected</span>
            <ArrowUpRight className="w-4 h-4 text-[#fdba74]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-white tabular-nums">
            {formatUgx(data?.summary.grossCollectedUgx || 0)}
          </p>
          <p className="mt-1 text-[11px] text-[#7e89a0]">Before commission splits</p>
        </div>

        <div className="p-4 rounded-2xl bg-[#111111] border border-white/10">
          <div className="flex items-center justify-between text-xs text-[#9aa5ba]">
            <span>Commissions Owed</span>
            <Users className="w-4 h-4 text-[#38bdf8]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-white tabular-nums">
            {formatUgx(data?.summary.commissionsOwedUgx || 0)}
          </p>
          <p className="mt-1 text-[11px] text-[#7e89a0] tabular-nums">
            Paid out: {formatUgx(data?.summary.commissionsPaidUgx || 0)}
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-[#111111] border border-white/10">
          <div className="flex items-center justify-between text-xs text-[#9aa5ba]">
            <span>Pending Payouts</span>
            <span className="text-[11px] font-semibold text-[#fb923c] tabular-nums">
              {data?.summary.pendingPayoutCount || 0} req
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-[#fb923c] tabular-nums">
            {formatUgx(data?.summary.pendingPayoutUgx || 0)}
          </p>
          <p className="mt-1 text-[11px] text-[#7e89a0]">Awaiting Mobile Money transfer</p>
        </div>
      </div>

      {/* Split Rate Editor */}
      <form
        onSubmit={handleSaveConfig}
        className="p-4 sm:p-5 rounded-2xl bg-[#111111] border border-white/10 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">Commission Split Rules</h2>
            <p className="text-xs text-[#9aa5ba] mt-0.5 tabular-nums">
              Owner keeps {ownerRefShare}% on referred sales · {ownerAgentShare}% on approved agent sales
            </p>
          </div>
          <button
            type="submit"
            disabled={savingConfig}
            className="h-9 px-4 rounded-full bg-[#fb923c] hover:bg-[#fdba74] disabled:opacity-50 text-[#1f1308] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{savingConfig ? 'Saving...' : 'Save Split Rates'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <label className="block space-y-1.5">
            <span className="text-xs text-[#9aa5ba]">Referrer Share (%)</span>
            <input
              type="number"
              min={0}
              max={50}
              step={1}
              value={refPct}
              onChange={(e) => setRefPct(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-black border border-white/15 text-sm text-white tabular-nums focus:outline-none focus:border-[#fb923c]"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs text-[#9aa5ba]">Approved Agent Share (%)</span>
            <input
              type="number"
              min={0}
              max={50}
              step={1}
              value={agentPct}
              onChange={(e) => setAgentPct(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-black border border-white/15 text-sm text-white tabular-nums focus:outline-none focus:border-[#fb923c]"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs text-[#9aa5ba]">Minimum Payout (UGX)</span>
            <input
              type="number"
              min={500}
              max={500000}
              step={500}
              value={minPayout}
              onChange={(e) => setMinPayout(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-black border border-white/15 text-sm text-white tabular-nums focus:outline-none focus:border-[#fb923c]"
            />
          </label>
        </div>
      </form>

      {/* Payout Requests Queue */}
      <div className="p-4 sm:p-5 rounded-2xl bg-[#111111] border border-white/10 space-y-3">
        <h2 className="text-sm font-semibold text-white">Payout Requests</h2>
        {!data || data.payouts.length === 0 ? (
          <p className="text-xs text-[#7e89a0] py-3">
            No payout requests yet. Agents and referrers can request payouts from their Earnings card inside the app.
          </p>
        ) : (
          <div className="space-y-2.5">
            {data.payouts.map((p) => {
              const isBusy = reviewingId === p.id;
              return (
                <div
                  key={p.id}
                  className="p-3.5 rounded-xl bg-black/60 border border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-white">{p.recipientName}</span>
                      <span className="text-xs font-bold text-[#34d399] tabular-nums">
                        {formatUgx(p.amountUgx)}
                      </span>
                      <span className="text-[11px] uppercase tracking-wider text-[#9aa5ba]">
                        · {p.status}
                      </span>
                    </div>
                    <p className="text-xs text-[#9aa5ba] tabular-nums">
                      {p.phoneNumber} · {p.recipientEmail || p.recipientUid} · {formatDate(p.requestedAtMs)}
                      {p.reference ? ` · Ref: ${p.reference}` : ''}
                      {p.pesajetReferenceId && !p.reference ? ` · PesaJet Ref: ${p.pesajetReferenceId}` : ''}
                      {p.mtnReferenceId && !p.reference && !p.pesajetReferenceId ? ` · MTN Ref: ${p.mtnReferenceId}` : ''}
                    </p>
                    {p.disbursementStatus && p.status === 'pending' && (
                      <p
                        className={`text-[11px] ${
                          p.disbursementStatus === 'FAILED' ? 'text-[#fca5a5]' : 'text-[#fde68a]'
                        }`}
                      >
                        {p.pesajetReferenceId ? 'PesaJet Disbursement' : 'MTN Disbursement'}: {p.disbursementStatus}
                        {p.disbursementError ? ` — ${p.disbursementError}` : ''}
                      </p>
                    )}
                  </div>

                  {p.status === 'pending' && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {data.pesajetDisbursementConfigured &&
                        (!p.pesajetReferenceId || p.disbursementStatus === 'FAILED') && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSendViaPesajet(p)}
                            className="h-9 px-3 rounded-lg bg-[#fb923c] hover:bg-[#fdba74] disabled:opacity-50 text-[#1f1308] text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>Send via PesaJet</span>
                          </button>
                        )}
                      {data.pesajetDisbursementConfigured && p.pesajetReferenceId && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleCheckPesajetStatus(p)}
                          className="h-9 px-3 rounded-lg bg-[#161616] hover:bg-[#222222] border border-[#fb923c]/40 disabled:opacity-50 text-[#fdba74] text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                          <span>Check PesaJet Status</span>
                        </button>
                      )}
                      {data.mtnDisbursementConfigured &&
                        (!p.mtnReferenceId || p.disbursementStatus === 'FAILED') && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSendViaMtn(p)}
                            className="h-9 px-3 rounded-lg bg-[#fbbf24] hover:bg-[#fcd34d] disabled:opacity-50 text-[#1f1308] text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>Send via MTN MoMo</span>
                          </button>
                        )}
                      {data.mtnDisbursementConfigured && p.mtnReferenceId && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleCheckMtnStatus(p)}
                          className="h-9 px-3 rounded-lg bg-[#161616] hover:bg-[#222222] border border-[#fbbf24]/40 disabled:opacity-50 text-[#fde68a] text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                          <span>Check MTN Status</span>
                        </button>
                      )}
                      <input
                        type="text"
                        placeholder="MoMo Ref (optional)"
                        value={payoutRefs[p.id] || ''}
                        onChange={(e) =>
                          setPayoutRefs((prev) => ({ ...prev, [p.id]: e.target.value }))
                        }
                        className="h-9 w-40 px-3 rounded-lg bg-[#111111] border border-white/15 text-xs text-white placeholder:text-[#6d778a] focus:outline-none focus:border-[#34d399]"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleReviewPayout(p, 'paid')}
                        className="h-9 px-3 rounded-lg bg-[#34d399] hover:bg-[#6ee7b7] disabled:opacity-50 text-[#052e16] text-xs font-semibold"
                      >
                        Mark Paid
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleReviewPayout(p, 'rejected')}
                        className="h-9 px-3 rounded-lg bg-[#2a151b] hover:bg-[#3f1d27] border border-[#ef4444]/40 disabled:opacity-50 text-[#fca5a5] text-xs font-semibold"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Verified Transaction Ledger */}
      <div className="p-4 sm:p-5 rounded-2xl bg-[#111111] border border-white/10 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-white">Verified Subscription Ledger</h2>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[#6d778a] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search payer, plan, agent..."
              className="w-full h-9 pl-8 pr-3 rounded-xl bg-black border border-white/15 text-xs text-white placeholder:text-[#6d778a] focus:outline-none focus:border-[#fb923c]"
            />
          </div>
        </div>

        {filteredTransactions.length === 0 ? (
          <p className="text-xs text-[#7e89a0] py-4">
            No verified subscription credits yet. Every paid Pesapal / gateway confirmation will appear here automatically with its split breakdown.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-white/10 text-[#8e98ad]">
                  <th className="py-2.5 pr-3 font-medium">Date</th>
                  <th className="py-2.5 pr-3 font-medium">Payer</th>
                  <th className="py-2.5 pr-3 font-medium">Plan</th>
                  <th className="py-2.5 pr-3 font-medium text-right">Gross</th>
                  <th className="py-2.5 pr-3 font-medium">Split</th>
                  <th className="py-2.5 pl-3 font-medium text-right">App Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredTransactions.map((tx) => (
                  <tr key={tx.paymentId} className="text-white/90">
                    <td className="py-2.5 pr-3 whitespace-nowrap text-[#9aa5ba] tabular-nums">
                      {formatDate(tx.createdAtMs)}
                    </td>
                    <td className="py-2.5 pr-3 max-w-[180px] truncate">{tx.payerEmail || tx.payerUid}</td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      {tx.planLabel}
                      {tx.isSplitPayment ? ' (part)' : ''}
                    </td>
                    <td className="py-2.5 pr-3 text-right whitespace-nowrap tabular-nums">
                      {tx.grossAmount.toLocaleString()} {tx.currency}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap text-[#9aa5ba] tabular-nums">
                      {tx.commissionAmount > 0
                        ? `${tx.recipientRole} (${tx.commissionPct}%): ${tx.commissionAmount.toLocaleString()} ${tx.currency}`
                        : '100% App'}
                    </td>
                    <td className="py-2.5 pl-3 text-right whitespace-nowrap font-semibold text-[#34d399] tabular-nums">
                      {tx.ownerAmount.toLocaleString()} {tx.currency}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
