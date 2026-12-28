import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Check, Eye, EyeOff, Lock, X } from 'lucide-react';
import type { PaymentGatewayCredentials, PaymentGatewayDefinition } from '../data/paymentGateways';
import {
  BUILTIN_GATEWAY_DEFINITIONS,
  DEFAULT_PAYMENT_GATEWAY_ID,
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
      normalized[field.id] = (draft[field.id] || '').trim();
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
  const availableGateways = useMemo(() => {
    const presets = (gateways || []).filter((item) => item.kind === 'preset');
    return presets.length > 0 ? presets : BUILTIN_GATEWAY_DEFINITIONS;
  }, [gateways]);

  const [selectedGatewayId, setSelectedGatewayId] = useState<string>(
    () =>
      availableGateways.find((item) => item.id === DEFAULT_PAYMENT_GATEWAY_ID)?.id ||
      DEFAULT_PAYMENT_GATEWAY_ID
  );

  const selectedGateway = useMemo(
    () =>
      availableGateways.find((item) => item.id === selectedGatewayId) ||
      availableGateways[0] ||
      BUILTIN_GATEWAY_DEFINITIONS[0],
    [availableGateways, selectedGatewayId]
  );

  const [draft, setDraft] = useState<PaymentGatewayCredentials>(() =>
    buildInitialDraft(selectedGateway)
  );
  const [revealedFields, setRevealedFields] = useState<Record<string, boolean>>({});
  const [busyAction, setBusyAction] = useState<'test' | 'save' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [completedGatewayName, setCompletedGatewayName] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setError(null);
      setNotice(null);
      setBusyAction(null);
      setRevealedFields({});
      setCompletedGatewayName(null);
      setDraft(buildInitialDraft(selectedGateway));
    }
  }, [isOpen, selectedGateway]);

  if (!isOpen) return null;

  const handleSelectGateway = (gatewayId: string) => {
    if (gatewayId === selectedGateway.id) return;
    const next = availableGateways.find((item) => item.id === gatewayId);
    if (!next) return;
    setSelectedGatewayId(next.id);
    setDraft(buildInitialDraft(next));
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

  const isLockedOut = !isUnlocked && !isAdmin && !completedGatewayName;
  const checkoutModeLabel =
    selectedGateway.checkoutMode === 'push' ? 'Mobile money push prompt' : 'Hosted checkout';

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="initial-gateway-setup-title"
    >
      <div
        className="w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-[#0b111c] border border-white/15 p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-bright">
              {isAdmin && !isUnlocked
                ? `Admin Gateway Setup · ${selectedGateway.name}`
                : `First-time setup · ${selectedGateway.name}`}
            </p>
            <h2
              id="initial-gateway-setup-title"
              className="font-display text-xl font-bold text-white mt-1"
            >
              Connect {selectedGateway.name} API
            </h2>
            <p className="text-xs leading-relaxed text-[#8e98ad] mt-1">
              {isAdmin && !isUnlocked
                ? `Validate and automatically activate ${selectedGateway.name} for live checkout.`
                : `PesaJet is the permanent default payment gateway. Add your PesaJet API credentials to enable checkout and lock public setup.`}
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
            <div className="rounded-xl border border-white/10 bg-[#121a28] p-4 flex items-start gap-3">
              <Lock className="w-4 h-4 text-brand-bright shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-white">Setup is locked for visitors</p>
                <p className="text-xs leading-relaxed text-slate-300">
                  {activeGatewayName
                    ? `${activeGatewayName} is currently active. Log in with your admin account to manage payment gateways.`
                    : 'A payment gateway is already configured. Log in with your admin account to manage payment gateways.'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {onOpenLogin && (
                <button
                  type="button"
                  onClick={onOpenLogin}
                  className="flex-1 h-11 px-4 rounded-full bg-brand hover:brightness-110 text-sm font-bold text-brand-foreground whitespace-nowrap"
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
              className="w-full h-11 rounded-full bg-brand hover:brightness-110 text-sm font-bold text-brand-foreground whitespace-nowrap"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-4">
            {availableGateways.length > 1 && (
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Select payment gateway">
                {availableGateways.map((gateway) => {
                  const isActive = gateway.id === selectedGateway.id;
                  return (
                    <button
                      key={gateway.id}
                      type="button"
                      role="radio"
                      aria-checked={isActive}
                      onClick={() => handleSelectGateway(gateway.id)}
                      className={`rounded-xl border p-3 text-left transition-colors ${
                        isActive
                          ? 'border-brand-bright bg-[#162235] text-white'
                          : 'border-[#222b3d] bg-[#0f1622] text-slate-300 hover:border-white/25'
                      }`}
                    >
                      <p className="text-xs font-semibold">{gateway.name}</p>
                      <p className="text-[11px] text-[#8e98ad] mt-0.5 line-clamp-2">
                        {gateway.checkoutMode === 'push' ? 'Mobile money push' : 'Hosted checkout'}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="rounded-xl border border-[#222b3d] bg-[#0f1622] p-4 space-y-3.5">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  {selectedGateway.name} API credentials
                </h3>
                <p className="text-[11px] text-[#8e98ad] mt-0.5">
                  {checkoutModeLabel} · Read-only verification before saving
                </p>
              </div>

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
                          className="h-10 w-full rounded-lg border border-white/15 bg-[#121a28] px-3 text-sm text-white focus:outline-none focus:border-brand-bright"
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
                            value={draft[field.id] || ''}
                            onChange={(e) => {
                              setError(null);
                              setNotice(null);
                              setDraft((curr) => ({ ...curr, [field.id]: e.target.value }));
                            }}
                            className={`h-10 w-full rounded-lg border border-white/15 bg-[#121a28] px-3 ${
                              isPassword ? 'pr-10' : ''
                            } text-sm text-white placeholder-slate-400 focus:outline-none focus:border-brand-bright`}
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
                className="h-10 px-4 rounded-full border border-white/15 bg-[#121a28] hover:border-brand-bright text-xs font-medium text-slate-200 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {busyAction === 'test' ? 'Testing...' : 'Test connection'}
              </button>
              <button
                type="submit"
                disabled={busyAction !== null}
                className="h-10 px-4 rounded-full bg-brand hover:brightness-110 text-xs font-bold text-brand-foreground inline-flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap shrink-0"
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
