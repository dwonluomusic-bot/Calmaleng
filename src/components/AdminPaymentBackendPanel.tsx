import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Globe,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Wifi,
  X,
} from 'lucide-react';
import { getApiAuthHeaders } from '../services/neonAuth';
import {
  DEFAULT_PAYMENT_BACKEND_URL,
  adminUpdatePaymentSettings,
  sanitizeHttpsBackendUrl,
  subscribeToPaymentSettings,
} from '../services/firestoreService';
import {
  fetchPesajetDiagnostics,
  type PesajetDiagnostics,
} from '../services/paymentGatewayService';

interface AdminPaymentBackendPanelProps {
  adminUid: string;
  isRootOwner: boolean;
}

interface BackendTestResult {
  ok: boolean;
  url: string;
  isPesapal: boolean;
  probePath: string;
  httpStatus: number | null;
  latencyMs: number;
  message: string;
}

function isPesapalUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'pay.pesapal.com' || host === 'cybqa.pesapal.com' || host.endsWith('.pesapal.com');
  } catch {
    return false;
  }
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
  adminUid,
  isRootOwner,
}: AdminPaymentBackendPanelProps) {
  const [savedUrl, setSavedUrl] = useState<string>(DEFAULT_PAYMENT_BACKEND_URL);
  const [draftUrl, setDraftUrl] = useState<string>(DEFAULT_PAYMENT_BACKEND_URL);
  const hasEditedRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<BackendTestResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showContract, setShowContract] = useState(false);
  const [pesajetDiag, setPesajetDiag] = useState<PesajetDiagnostics | null>(null);
  const [pesajetDiagLoading, setPesajetDiagLoading] = useState(false);
  const [pesajetDiagError, setPesajetDiagError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeToPaymentSettings(
      (nextUrl) => {
        setSavedUrl(nextUrl);
        if (!hasEditedRef.current) {
          setDraftUrl(nextUrl);
        }
      },
      () => {
        setError('Unable to load the current payment backend URL.');
      }
    );
    return () => unsubscribe();
  }, []);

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

  const webhookRows = useMemo(
    () => [
      {
        key: 'pesajet-webhook',
        label: 'PesaJet Webhook URL',
        description: 'Paste into your PesaJet dashboard for instant MTN & Airtel collection and payout updates.',
        value: pesajetDiag?.webhookUrl || (appOrigin ? `${appOrigin}/api/pesajet/webhook` : '/api/pesajet/webhook'),
      },
      {
        key: 'ipn',
        label: 'Pesapal IPN / Webhook URL',
        description: 'Send payment status callbacks from your backend or Pesapal here.',
        value: appOrigin ? `${appOrigin}/api/pesapal/ipn` : '/api/pesapal/ipn',
      },
      {
        key: 'callback',
        label: 'Subscription Callback URL',
        description: 'Redirect URL after checkout completes.',
        value: appOrigin ? `${appOrigin}/?pesapal_callback=1` : '/?pesapal_callback=1',
      },
      {
        key: 'active-backend',
        label: 'Active Payment Backend URL',
        description: 'Current HTTPS endpoint saved in your database.',
        value: savedUrl,
      },
    ],
    [appOrigin, savedUrl, pesajetDiag?.webhookUrl]
  );

  const isCustomActive = !isPesapalUrl(savedUrl);
  const normalizedDraft = draftUrl.trim().replace(/\/+$/, '');
  const isDirty = normalizedDraft !== savedUrl.replace(/\/+$/, '');
  const isDefaultUrl = normalizedDraft === DEFAULT_PAYMENT_BACKEND_URL;

  const handleCopy = async (key: string, value: string) => {
    const ok = await copyTextSafe(value);
    if (ok) {
      setCopiedKey(key);
      setError(null);
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 2000);
    } else {
      setError('Copy was blocked by the browser. Select the URL manually and copy it.');
    }
  };

  const handleTestUrl = async () => {
    setError(null);
    setNotice(null);
    setTestResult(null);

    if (!isRootOwner) {
      setError('Only the root owner can test the payment backend URL.');
      return;
    }

    const safeUrl = sanitizeHttpsBackendUrl(draftUrl);
    if (!safeUrl) {
      setError('Enter a valid public https:// backend URL (no localhost, private IPs, or embedded credentials).');
      return;
    }

    setTesting(true);
    try {
      const authHeaders = await getApiAuthHeaders(false);
      if (!authHeaders.Authorization) {
        throw new Error('Please sign in again to test the payment backend URL.');
      }
      const response = await fetch('/api/admin/payment-backend/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({ url: safeUrl }),
      });
      const data = (await response.json()) as Partial<BackendTestResult> & { error?: string };
      if (!response.ok) {
        throw new Error(data.error || 'Could not test payment backend URL.');
      }
      setTestResult({
        ok: Boolean(data.ok),
        url: data.url || safeUrl,
        isPesapal: Boolean(data.isPesapal),
        probePath: data.probePath || '/',
        httpStatus: typeof data.httpStatus === 'number' ? data.httpStatus : null,
        latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : 0,
        message: data.message || 'Check complete.',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to test payment backend URL.');
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!isRootOwner) {
      setError('Only the root owner can update the payment backend URL.');
      return;
    }

    const trimmed = draftUrl.trim();
    const safeUrl = trimmed ? sanitizeHttpsBackendUrl(trimmed) : '';
    if (trimmed && !safeUrl) {
      setError('Enter a valid public https:// backend URL (no localhost, private IPs, or embedded credentials).');
      return;
    }

    const nextStored = safeUrl || DEFAULT_PAYMENT_BACKEND_URL;
    setSaving(true);
    try {
      await adminUpdatePaymentSettings(safeUrl, adminUid);
      hasEditedRef.current = false;
      setSavedUrl(nextStored);
      setDraftUrl(nextStored);
      setNotice(
        isPesapalUrl(nextStored)
          ? 'Payment backend URL saved (Pesapal endpoint active).'
          : 'Custom HTTPS payment backend URL saved. New checkouts will route through your server.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save payment backend URL.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefault = async () => {
    setError(null);
    setNotice(null);
    setTestResult(null);

    if (!isRootOwner) {
      setError('Only the root owner can reset the payment backend URL.');
      return;
    }

    setSaving(true);
    try {
      await adminUpdatePaymentSettings('', adminUid);
      hasEditedRef.current = false;
      setSavedUrl(DEFAULT_PAYMENT_BACKEND_URL);
      setDraftUrl(DEFAULT_PAYMENT_BACKEND_URL);
      setNotice(`Reset to default Pesapal backend (${DEFAULT_PAYMENT_BACKEND_URL}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset payment backend URL.');
    } finally {
      setSaving(false);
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
            Payment Backend &amp; Webhooks
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[#8e98ad]">
            Connect your own HTTPS payment backend server URL and copy the webhook endpoints required for live checkout updates.
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-medium ${
            isCustomActive
              ? 'border-[#2a5440] bg-[#162721] text-[#a7f3d0]'
              : 'border-[#2b2b2b] bg-[#121212] text-[#8e98ad]'
          }`}
        >
          <Globe className="h-3 w-3" />
          {isCustomActive ? 'Custom HTTPS Backend' : 'Pesapal Default'}
        </span>
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-[#2a5440] bg-[#162721] p-3.5 text-xs text-[#a7f3d0] flex items-center justify-between gap-3"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[#a7f3d0]/80 hover:text-[#a7f3d0] shrink-0"
            aria-label="Dismiss payment backend notice"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#ef4444]/40 bg-[#2a151b] p-3.5 text-xs text-[#fca5a5] flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-white/70 hover:text-white shrink-0"
            aria-label="Dismiss payment backend error"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {testResult && (
        <div
          role="status"
          className={`rounded-xl border p-3.5 text-xs flex items-start justify-between gap-3 ${
            testResult.ok
              ? 'border-[#2a5440] bg-[#162721] text-[#a7f3d0]'
              : 'border-[#fdba74]/40 bg-[#21180d] text-[#fde68a]'
          }`}
        >
          <div className="space-y-0.5">
            <p className="font-semibold">
              {testResult.ok ? 'Backend Reachable' : 'Connection Check Warning'}
            </p>
            <p className="opacity-90">{testResult.message}</p>
          </div>
          <button
            type="button"
            onClick={() => setTestResult(null)}
            className="opacity-75 hover:opacity-100 shrink-0"
            aria-label="Dismiss test result"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <form
        onSubmit={handleSave}
        className="rounded-xl border border-[#1f1f1f] bg-[#0a0a0a] p-5 space-y-4"
      >
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="payment-backend-url" className="text-xs font-medium text-white">
              HTTPS Payment Backend Base URL
            </label>
            <span className="inline-flex items-center gap-1 text-[10px] text-[#8e98ad]">
              <ShieldCheck className="h-3 w-3 text-[#a7f3d0]" />
              Public HTTPS only · Owner locked
            </span>
          </div>
          <div className="flex items-center gap-2">
            <input
              id="payment-backend-url"
              type="url"
              value={draftUrl}
              disabled={!isRootOwner || saving}
              onChange={(e) => {
                hasEditedRef.current = true;
                setDraftUrl(e.target.value);
                setTestResult(null);
              }}
              placeholder="https://payments.yourdomain.com"
              className="h-10 w-full rounded-lg border border-[#2b2b2b] bg-[#0a0a0a] px-3 font-mono text-xs text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74] disabled:opacity-60"
            />
            <button
              type="button"
              onClick={() => void handleCopy('draft-backend', normalizedDraft || savedUrl)}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#2b2b2b] bg-[#141414] hover:bg-[#1e1e1e] px-3 text-xs font-medium text-white shrink-0"
              aria-label="Copy backend URL"
            >
              {copiedKey === 'draft-backend' ? (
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
          <p className="text-[11px] leading-relaxed text-[#8e98ad]">
            Enter the base HTTPS URL of your payment server without a trailing slash (leave blank or reset to use{' '}
            <span className="font-mono text-[#cbd5e1]">{DEFAULT_PAYMENT_BACKEND_URL}</span>).
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1f1f1f] pt-3">
          <button
            type="button"
            disabled={!isRootOwner || saving || testing || (isDefaultUrl && !isCustomActive)}
            onClick={() => void handleResetDefault()}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#2b2b2b] bg-[#141414] hover:bg-[#1e1e1e] px-3.5 text-xs font-medium text-[#cbd5e1] disabled:opacity-45"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset to Pesapal Default
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!isRootOwner || testing || saving || !normalizedDraft}
              onClick={() => void handleTestUrl()}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#2b2b2b] bg-[#141414] hover:bg-[#1e1e1e] px-4 text-xs font-medium text-white disabled:opacity-50"
            >
              {testing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Wifi className="h-3.5 w-3.5 text-[#fdba74]" />
              )}
              {testing ? 'Testing...' : 'Test URL'}
            </button>
            <button
              type="submit"
              disabled={!isRootOwner || saving || testing || (!isDirty && Boolean(savedUrl))}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-gradient-to-b from-[#fb923c] to-[#fdba74] hover:from-[#f97316] hover:to-[#fdba74] px-4 text-xs font-semibold text-[#1f1308] disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              {saving ? 'Saving...' : 'Save Backend URL'}
            </button>
          </div>
        </div>
      </form>

      <div className="rounded-xl border border-[#1f1f1f] bg-[#0a0a0a] p-5 space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-white">App Callback &amp; Webhook URLs</h3>
          <p className="mt-1 text-xs leading-relaxed text-[#8e98ad]">
            Paste these endpoints into your payment server or provider dashboard. URLs reflect your current app address—update them when pointing to a different production domain.
          </p>
        </div>

        <div className="divide-y divide-[#1f1f1f] rounded-lg border border-[#1f1f1f] bg-[#050505]">
          {webhookRows.map((row) => (
            <div
              key={row.key}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs font-medium text-white">{row.label}</p>
                <p className="text-[11px] text-[#8e98ad]">{row.description}</p>
                <p className="truncate font-mono text-[11px] text-[#fdba74]" title={row.value}>
                  {row.value}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopy(row.key, row.value)}
                className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-[#2b2b2b] bg-[#141414] hover:bg-[#1e1e1e] px-3 text-[11px] font-medium text-white shrink-0"
              >
                {copiedKey === row.key ? (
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
          ))}
        </div>

        <div className="pt-1">
          <button
            type="button"
            onClick={() => setShowContract((curr) => !curr)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#cbd5e1] hover:text-white"
            aria-expanded={showContract}
          >
            {showContract ? (
              <ChevronUp className="h-3.5 w-3.5 text-[#fdba74]" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-[#fdba74]" />
            )}
            Custom backend endpoint contract
          </button>

          {showContract && (
            <div className="mt-3 space-y-2 rounded-lg border border-[#1f1f1f] bg-[#050505] p-3.5 text-[11px] leading-relaxed text-[#8e98ad]">
              <p>
                <span className="font-mono text-white">POST {'{baseUrl}'}/submit-order</span>{' '}
                — accepts <span className="font-mono text-[#cbd5e1]">merchantReference, planId, planLabel, amountUgx, currency, userId, userEmail, phone, callbackUrl, ipnUrl</span> and returns{' '}
                <span className="font-mono text-[#cbd5e1]">orderTrackingId, merchantReference, redirectUrl</span>.
              </p>
              <p>
                <span className="font-mono text-white">GET {'{baseUrl}'}/status?orderTrackingId=...</span>{' '}
                — returns <span className="font-mono text-[#cbd5e1]">verified, status, amount, currency, merchantReference, paymentMethod, confirmationCode</span>.
              </p>
              <p>
                <span className="font-mono text-white">GET {'{baseUrl}'}/health</span>{' '}
                — optional endpoint used by the <span className="text-white">Test URL</span> button above.
              </p>
            </div>
          )}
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
                  <span className="font-mono">PESAJET_SECRET_KEY</span> (or <span className="font-mono">PESAJET_API_KEY</span>) in server Secrets, or save them under Payment Gateways.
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
