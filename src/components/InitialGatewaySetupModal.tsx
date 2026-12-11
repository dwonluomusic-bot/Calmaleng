import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Check, Copy, Eye, EyeOff, Lock, X } from 'lucide-react';
import {
  BUILTIN_GATEWAY_DEFINITIONS,
  type PaymentGatewayCredentials,
  type PaymentGatewayDefinition,
  type PaymentGatewayId,
} from '../data/paymentGateways';
import {
  savePaymentGatewayCredentials,
  testPaymentGatewayCredentials,
} from '../services/paymentGatewayService';

interface InitialGatewaySetupModalProps {
  isOpen: boolean;
  isUnlocked: boolean;
  isAdmin?: boolean;
  activeGatewayName?: string | null;
  gateways?: PaymentGatewayDefinition[];
  onOpenLogin?: () => void;
  onSetupComplete: () => Promise<void> | void;
  onClose: () => void;
}

function buildInitialDraft(gateway: PaymentGatewayDefinition): PaymentGatewayCredentials {
  const hasEnvField = gateway.fields.some((field) => field.type === 'environment');
  return hasEnvField ? { mode: 'live' } : {};
}

function normalizeDraft(
  gateway: PaymentGatewayDefinition,
  draft: PaymentGatewayCredentials
): PaymentGatewayCredentials {
  const normalized: PaymentGatewayCredentials = {};
  for (const field of gateway.fields) {
    if (field.type === 'environment') {
      normalized[field.id] = draft[field.id] === 'sandbox' ? 'sandbox' : 'live';
    } else {
      let value = (draft[field.id] || '').trim();
      if (field.id === 'apiKey' && (gateway.id === 'nardopay' || /^bearer\s+/i.test(value))) {
        value = value.replace(/^bearer\s+/i, '').trim();
      }
      normalized[field.id] = value;
    }
  }
  return normalized;
}

export function InitialGatewaySetupModal({
  isOpen,
  isUnlocked,
  isAdmin = false,
  activeGatewayName = null,
  gateways,
  onOpenLogin,
  onSetupComplete,
  onClose,
}: InitialGatewaySetupModalProps) {
  const availableGateways = useMemo(
    () => (gateways && gateways.length > 0 ? gateways : BUILTIN_GATEWAY_DEFINITIONS),
    [gateways]
  );

  const [selectedId, setSelectedId] = useState<PaymentGatewayId>('nardopay');
  const [draft, setDraft] = useState<PaymentGatewayCredentials>(() =>
    buildInitialDraft(BUILTIN_GATEWAY_DEFINITIONS[0])
  );
  const [revealedFields, setRevealedFields] = useState<Record<string, boolean>>({});
  const [busyAction, setBusyAction] = useState<'test' | 'save' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [completedGatewayName, setCompletedGatewayName] = useState<string | null>(null);
  const [webhookCopied, setWebhookCopied] = useState(false);

  const selectedGateway = useMemo(
    () => availableGateways.find((item) => item.id === selectedId) || availableGateways[0],
    [availableGateways, selectedId]
  );

  const nardoPayWebhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/nardopay/webhook`
      : '/api/nardopay/webhook';

  useEffect(() => {
    if (!isOpen) {
      setError(null);
      setNotice(null);
      setBusyAction(null);
      setRevealedFields({});
      setCompletedGatewayName(null);
      setWebhookCopied(false);
      setDraft(buildInitialDraft(selectedGateway));
    }
  }, [isOpen, selectedGateway]);

  if (!isOpen) return null;

  const handleSelectGateway = (gateway: PaymentGatewayDefinition) => {
    setSelectedId(gateway.id);
    setDraft(buildInitialDraft(gateway));
    setRevealedFields({});
    setError(null);
    setNotice(null);
  };

  const validateMissingField = () => {
    const normalized = normalizeDraft(selectedGateway, draft);
    const missing = selectedGateway.fields.find(
      (field) => field.type !== 'environment' && !field.optional && !normalized[field.id]
    );
    return { normalized, missing };
  };

  const handleTest = async () => {
    setError(null);
    setNotice(null);
    const { normalized, missing } = validateMissingField();
    if (missing) {
      setError(`Enter ${missing.label} before testing connection.`);
      return;
    }
    setBusyAction('test');
    try {
      await testPaymentGatewayCredentials(selectedGateway.id, normalized);
      setNotice(`${selectedGateway.name} credentials passed the read-only API check.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to validate gateway credentials.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const { normalized, missing } = validateMissingField();
    if (missing) {
      setError(`Enter ${missing.label} before saving.`);
      return;
    }
    setBusyAction('save');
    try {
      await savePaymentGatewayCredentials(selectedGateway.id, normalized, { activate: true });
      setDraft(buildInitialDraft(selectedGateway));
      setRevealedFields({});
      setCompletedGatewayName(selectedGateway.name);
      setNotice(
        `${selectedGateway.name} credentials verified, encrypted on the server, and activated for live checkout.`
      );
      await onSetupComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save gateway credentials.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyWebhookUrl = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(nardoPayWebhookUrl);
        setWebhookCopied(true);
        window.setTimeout(() => setWebhookCopied(false), 2000);
      }
    } catch {
      // Ignore clipboard permission denials
    }
  };

  const isLockedOut = !isUnlocked && !isAdmin && !completedGatewayName;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="initial-gateway-setup-title"
    >
      <div
        className="w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-[#131a26] border border-[#242e42] p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#fb954d]">
              {isAdmin && !isUnlocked ? 'Admin Gateway Setup · Built-in providers' : 'First-time setup · Built-in gateways'}
            </p>
            <h2
              id="initial-gateway-setup-title"
              className="font-display text-xl font-bold text-white mt-1"
            >
              Connect Payment Gateway API
            </h2>
            <p className="text-xs leading-relaxed text-[#8e98ad] mt-1">
              {isAdmin && !isUnlocked
                ? 'Validate and activate your NardoPay or other built-in gateway API credentials for live checkout.'
                : 'Add your payment provider’s API credentials without logging in. Once verified and saved, public setup locks automatically.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payment gateway setup"
            className="w-10 h-10 rounded-full bg-[#1b2333] hover:bg-[#242f45] text-[#94a3b8] hover:text-white flex items-center justify-center transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isLockedOut ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#2a364d] bg-[#0f1622] p-4 flex items-start gap-3">
              <Lock className="w-4 h-4 text-[#fb954d] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-white">Setup is locked for visitors</p>
                <p className="text-xs leading-relaxed text-[#9aa5ba]">
                  {activeGatewayName
                    ? `${activeGatewayName} is currently active. Log in with your admin account to connect or switch to NardoPay.`
                    : 'A payment gateway is already configured. Log in with your admin account to connect or switch gateways.'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {onOpenLogin && (
                <button
                  type="button"
                  onClick={onOpenLogin}
                  className="flex-1 h-11 px-4 rounded-full bg-gradient-to-b from-[#fb954d] to-[#fa8a40] hover:from-[#fca161] hover:to-[#fb954d] text-sm font-semibold text-white whitespace-nowrap"
                >
                  Log in as Admin
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="flex-1 h-11 px-4 rounded-full bg-[#1b2333] hover:bg-[#253045] border border-[#2f3541] text-sm font-medium text-white whitespace-nowrap"
              >
                Close
              </button>
            </div>
          </div>
        ) : completedGatewayName ? (
          <div className="space-y-4">
            <div
              role="status"
              className="rounded-xl border border-[#2a5440] bg-[#162721] p-4 space-y-1.5"
            >
              <p className="text-sm font-semibold text-[#a7f3d0]">
                {completedGatewayName} is active for checkout
              </p>
              <p className="text-xs leading-relaxed text-[#b7e4cf]">
                {notice}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full h-11 rounded-full bg-gradient-to-b from-[#fb954d] to-[#fa8a40] hover:from-[#fca161] hover:to-[#fb954d] text-sm font-semibold text-white whitespace-nowrap"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {availableGateways.map((gateway) => {
                const active = gateway.id === selectedGateway.id;
                const modeLabel =
                  gateway.checkoutMode === 'redirect' ? 'Hosted' : 'Mobile money';
                return (
                  <button
                    key={gateway.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleSelectGateway(gateway)}
                    className={`p-3 rounded-xl border text-left transition-colors min-h-[64px] ${
                      active
                        ? 'border-[#fb954d] bg-[#1b2436]'
                        : 'border-[#222b3d] bg-[#0f1622] hover:border-[#34415a]'
                    }`}
                  >
                    <p className="text-xs font-semibold text-white truncate">{gateway.name}</p>
                    <p className="text-[11px] text-[#7c869a] mt-0.5 truncate">{modeLabel}</p>
                  </button>
                );
              })}
            </div>

            <div className="rounded-xl border border-[#222b3d] bg-[#0f1622] p-4 space-y-3.5">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  {selectedGateway.name} API credentials
                </h3>
                <p className="text-[11px] text-[#8e98ad] mt-0.5">
                  Preset · {selectedGateway.checkoutMode === 'redirect' ? 'Hosted checkout' : 'Mobile-money prompt'} · Read-only verification before saving
                </p>
              </div>

              {selectedGateway.id === 'nardopay' && (
                <div className="rounded-lg border border-[#2a364d] bg-[#131a26] p-3 space-y-2 text-[11px] leading-relaxed text-[#b7c0d1]">
                  <p className="font-semibold text-white">
                    Get your NardoPay Live API key (dwonluomovies@gmail.com)
                  </p>
                  <ol className="list-decimal list-inside space-y-1 text-[#9aa5ba]">
                    <li>
                      Sign in on <span className="text-white font-medium">nardopay.com</span> with{' '}
                      <span className="text-white font-medium">dwonluomovies@gmail.com</span>.
                    </li>
                    <li>
                      Open <span className="text-white font-medium">Dashboard → Developer Tools → API Keys</span> and copy your <span className="text-white font-medium">Live API Key</span>.
                    </li>
                    <li>
                      Paste only the key below (leave Webhook signing secret blank if optional) and click <span className="text-white font-medium">Test connection</span>.
                    </li>
                  </ol>
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#1f293b]">
                    <span className="truncate text-[10px] text-[#8e98ad]">
                      Webhook URL: {nardoPayWebhookUrl}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyWebhookUrl()}
                      className="inline-flex items-center gap-1 rounded-md border border-[#2a364d] bg-[#0f1622] px-2 py-1 text-[10px] font-medium text-white hover:border-[#fb954d] shrink-0"
                    >
                      <Copy className="w-3 h-3" aria-hidden="true" />
                      <span>{webhookCopied ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                {selectedGateway.fields.map((field) => {
                  const isPassword = field.type === 'password';
                  const isRevealed = Boolean(revealedFields[field.id]);
                  return (
                    <div key={field.id} className="space-y-1.5">
                      <label
                        htmlFor={`initial-gw-${selectedGateway.id}-${field.id}`}
                        className="text-xs font-medium text-white"
                      >
                        {field.label}
                      </label>
                      {field.type === 'environment' ? (
                        <select
                          id={`initial-gw-${selectedGateway.id}-${field.id}`}
                          value={draft[field.id] || 'live'}
                          onChange={(e) => {
                            setError(null);
                            setNotice(null);
                            setDraft((curr) => ({ ...curr, [field.id]: e.target.value }));
                          }}
                          className="h-10 w-full rounded-lg border border-[#2a364d] bg-[#131a26] px-3 text-sm text-white focus:outline-none focus:border-[#fb954d]"
                        >
                          <option value="live">Live</option>
                          <option value="sandbox">Sandbox</option>
                        </select>
                      ) : (
                        <div className="relative">
                          <input
                            id={`initial-gw-${selectedGateway.id}-${field.id}`}
                            type={isPassword && !isRevealed ? 'password' : 'text'}
                            autoComplete="off"
                            maxLength={512}
                            required={!field.optional}
                            placeholder={
                              selectedGateway.id === 'nardopay' && field.id === 'apiKey'
                                ? 'np_live_...'
                                : undefined
                            }
                            value={draft[field.id] || ''}
                            onChange={(e) => {
                              setError(null);
                              setNotice(null);
                              setDraft((curr) => ({ ...curr, [field.id]: e.target.value }));
                            }}
                            className={`h-10 w-full rounded-lg border border-[#2a364d] bg-[#131a26] px-3 ${
                              isPassword ? 'pr-10' : ''
                            } text-sm text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fb954d]`}
                          />
                          {isPassword && (
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedFields((prev) => ({
                                  ...prev,
                                  [field.id]: !prev[field.id],
                                }))
                              }
                              aria-label={isRevealed ? `Hide ${field.label}` : `Show ${field.label}`}
                              className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-md text-[#7c869a] hover:text-white flex items-center justify-center"
                            >
                              {isRevealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-[#ef4444]/40 bg-[#2a151b] p-3 text-xs text-[#fca5a5]"
              >
                {error}
              </div>
            )}

            {notice && (
              <div
                role="status"
                className="rounded-xl border border-[#2a5440] bg-[#162721] p-3 text-xs text-[#a7f3d0]"
              >
                {notice}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1f293b]">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleTest()}
                className="h-10 px-4 rounded-full border border-[#2a364d] bg-[#0f1622] hover:border-[#fb954d] text-xs font-medium text-[#d4d9e4] disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {busyAction === 'test' ? 'Testing...' : 'Test connection'}
              </button>
              <button
                type="submit"
                disabled={busyAction !== null}
                className="h-10 px-4 rounded-full bg-gradient-to-b from-[#fb954d] to-[#fa8a40] hover:from-[#fca161] hover:to-[#fb954d] text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Check className="w-4 h-4" />
                <span>{busyAction === 'save' ? 'Validating...' : 'Validate and save'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
