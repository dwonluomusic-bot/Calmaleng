import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  fetchPesajetDiagnostics,
  type PesajetDiagnostics,
} from '../services/paymentGatewayService';

interface AdminPaymentBackendPanelProps {
  adminUid?: string;
  isRootOwner: boolean;
}

async function copyTextSafe(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below when clipboard permission is denied inside an iframe
    }
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function AdminPaymentBackendPanel({
  isRootOwner,
}: AdminPaymentBackendPanelProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [pesajetDiag, setPesajetDiag] = useState<PesajetDiagnostics | null>(null);
  const [pesajetDiagLoading, setPesajetDiagLoading] = useState(false);
  const [pesajetDiagError, setPesajetDiagError] = useState<string | null>(null);

  const appOrigin = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return window.location.origin.replace(/\/+$/, '');
  }, []);

  const loadPesajetDiagnostics = async () => {
    if (!isRootOwner) return;
    setPesajetDiagLoading(true);
    setPesajetDiagError(null);
    try {
      const data = await fetchPesajetDiagnostics();
      setPesajetDiag(data);
    } catch (err) {
      setPesajetDiagError(
        err instanceof Error ? err.message : 'Unable to load PesaJet diagnostics.'
      );
    } finally {
      setPesajetDiagLoading(false);
    }
  };

  useEffect(() => {
    if (!isRootOwner) return;
    void loadPesajetDiagnostics();
  }, [isRootOwner]);

  const webhookUrl =
    pesajetDiag?.webhookUrl ||
    (appOrigin ? `${appOrigin}/api/pesajet/webhook` : '/api/pesajet/webhook');

  const handleCopy = async (key: string, value: string) => {
    const ok = await copyTextSafe(value);
    if (ok) {
      setCopiedKey(key);
      setCopyError(null);
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 2000);
    } else {
      setCopyError('Copy was blocked by the browser. Select the URL manually and copy it.');
    }
  };

  return (
    <section
      className="border-t border-[#1f1f1f] pt-6 space-y-5"
      aria-labelledby="payment-backend-heading"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="payment-backend-heading" className="text-base font-semibold text-white">
            PesaJet Webhook &amp; Diagnostics
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[#8e98ad]">
            Copy your PesaJet webhook endpoint for instant MTN MoMo and Airtel Money updates and inspect live server readiness.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2a5440] bg-[#162721] px-2.5 py-1 text-[10px] font-medium text-[#a7f3d0]">
          <ShieldCheck className="h-3 w-3" />
          PesaJet Only
        </span>
      </div>

      {copyError && (
        <div
          role="alert"
          className="rounded-xl border border-[#ef4444]/40 bg-[#2a151b] p-3.5 text-xs text-[#fca5a5]"
        >
          {copyError}
        </div>
      )}

      <div className="rounded-xl border border-[#1f1f1f] bg-[#0a0a0a] p-5 space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-white">PesaJet Webhook URL</h3>
          <p className="mt-1 text-xs leading-relaxed text-[#8e98ad]">
            Paste this endpoint into your PesaJet dashboard for instant MTN MoMo &amp; Airtel Money collection and payout updates.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-lg border border-[#1f1f1f] bg-[#050505] p-3">
          <p className="min-w-0 truncate font-mono text-[11px] text-[#fdba74]" title={webhookUrl}>
            {webhookUrl}
          </p>
          <button
            type="button"
            onClick={() => void handleCopy('pesajet-webhook', webhookUrl)}
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-[#2b2b2b] bg-[#141414] hover:bg-[#1e1e1e] px-3 text-[11px] font-medium text-white shrink-0"
          >
            {copiedKey === 'pesajet-webhook' ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#a7f3d0]" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-[#8e98ad]" />
                Copy
              </>
            )}
          </button>
        </div>
      </div>

      {isRootOwner && (
        <div className="rounded-xl border border-[#1f1f1f] bg-[#0a0a0a] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">PesaJet Live Diagnostics</h3>
              <p className="mt-0.5 text-xs text-[#8e98ad]">
                Check live credential status, webhook signing readiness, and recent webhook deliveries.
              </p>
            </div>
            <button
              type="button"
              disabled={pesajetDiagLoading}
              onClick={() => void loadPesajetDiagnostics()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#2b2b2b] bg-[#141414] hover:bg-[#1e1e1e] px-3 text-[11px] font-medium text-white shrink-0 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${pesajetDiagLoading ? 'animate-spin' : ''}`} />
              <span>{pesajetDiagLoading ? 'Checking…' : 'Refresh Diagnostics'}</span>
            </button>
          </div>

          {pesajetDiagError && (
            <div className="rounded-lg border border-rose-500/30 bg-[#25171c] px-3.5 py-2.5 text-xs text-[#fca5a5]">
              {pesajetDiagError}
            </div>
          )}

          {pesajetDiag && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="rounded-lg border border-[#1f1f1f] bg-[#050505] p-3">
                  <p className="text-[10px] uppercase tracking-wider text-[#7c869a]">Credential Source</p>
                  <p
                    className={`mt-1 font-semibold ${
                      pesajetDiag.credentialSource === 'none'
                        ? 'text-[#fca5a5]'
                        : 'text-[#a7f3d0]'
                    }`}
                  >
                    {pesajetDiag.credentialSource === 'admin'
                      ? 'Encrypted Vault'
                      : pesajetDiag.credentialSource === 'environment'
                      ? 'Server Secrets'
                      : 'Missing Live Keys'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#8e98ad]">
                    Mode: <span className="text-white uppercase">{pesajetDiag.mode}</span>
                  </p>
                </div>

                <div className="rounded-lg border border-[#1f1f1f] bg-[#050505] p-3">
                  <p className="text-[10px] uppercase tracking-wider text-[#7c869a]">Webhook Signing Secret</p>
                  <p
                    className={`mt-1 font-semibold ${
                      pesajetDiag.hasWebhookSecret ? 'text-[#a7f3d0]' : 'text-[#fde68a]'
                    }`}
                  >
                    {pesajetDiag.hasWebhookSecret ? 'Configured' : 'Not Configured'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#8e98ad]">
                    {pesajetDiag.hasWebhookSecret
                      ? `${pesajetDiag.cachedEventsCount} event(s) cached`
                      : 'Set PESAJET_WEBHOOK_SECRET for instant webhooks'}
                  </p>
                </div>

                <div className="rounded-lg border border-[#1f1f1f] bg-[#050505] p-3">
                  <p className="text-[10px] uppercase tracking-wider text-[#7c869a]">API Endpoint</p>
                  <p className="mt-1 truncate font-mono text-[11px] text-[#fdba74]" title={pesajetDiag.resolvedBaseUrl}>
                    {pesajetDiag.resolvedBaseUrl}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#8e98ad]">
                    Payouts: {pesajetDiag.disbursementReady ? 'Ready' : 'Keys needed'}
                  </p>
                </div>
              </div>

              {pesajetDiag.baseUrlError && (
                <div className="rounded-lg border border-rose-500/30 bg-[#25171c] px-3.5 py-2.5 text-xs text-[#fca5a5]">
                  {pesajetDiag.baseUrlError}
                </div>
              )}

              {pesajetDiag.credentialSource === 'none' && (
                <div className="rounded-lg border border-amber-500/30 bg-[#241c12] px-3.5 py-2.5 text-xs text-[#fde68a]">
                  No PesaJet API keys are loaded on this server. Add <span className="font-mono">PESAJET_PUBLIC_KEY</span> and{' '}
                  <span className="font-mono">PESAJET_SECRET_KEY</span> (or <span className="font-mono">PESAJET_API_KEY</span>) in server Secrets, or save them under PesaJet Payment Gateway below.
                </div>
              )}

              <div className="rounded-lg border border-[#1f1f1f] bg-[#050505] overflow-hidden">
                <div className="px-3 py-2 border-b border-[#1f1f1f] flex items-center justify-between text-[11px]">
                  <span className="font-medium text-white">Recent PesaJet Webhook Deliveries</span>
                  <span className="text-[#7c869a] tabular-nums">{pesajetDiag.recentWebhooks.length} shown</span>
                </div>
                {pesajetDiag.recentWebhooks.length === 0 ? (
                  <p className="px-3 py-3 text-[11px] text-[#8e98ad]">
                    No PesaJet webhooks received since the server started. Live polling and manual status checks still work even before webhooks arrive.
                  </p>
                ) : (
                  <div className="divide-y divide-[#1a1a1a] max-h-56 overflow-y-auto">
                    {pesajetDiag.recentWebhooks.map((entry, idx) => (
                      <div key={`${entry.receivedAtMs}-${idx}`} className="px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11px]">
                        <div className="min-w-0">
                          <span
                            className={`font-semibold ${
                              entry.accepted ? 'text-[#a7f3d0]' : 'text-[#fca5a5]'
                            }`}
                          >
                            HTTP {entry.httpStatus} · {entry.status}
                          </span>
                          <span className="text-[#8e98ad]"> · {entry.eventType} · Ref {entry.maskedRef}</span>
                          <p className="text-[#cbd5e1] truncate">{entry.reason}</p>
                        </div>
                        <span className="text-[#7c869a] shrink-0 tabular-nums">
                          {new Date(entry.receivedAtMs).toLocaleTimeString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
