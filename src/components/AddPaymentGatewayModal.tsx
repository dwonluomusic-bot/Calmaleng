import { FormEvent, useState } from 'react';
import { Plus, Trash2, X, Check } from 'lucide-react';
import {
  CUSTOM_GATEWAY_TEMPLATES,
  slugifyGatewayId,
  type CustomGatewayConfig,
  type GatewayFieldDefinition,
  type PaymentGatewayDefinition,
} from '../data/paymentGateways';
import { createCustomPaymentGateway } from '../services/paymentGatewayService';

interface AddPaymentGatewayModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (gateway: PaymentGatewayDefinition, gateways: PaymentGatewayDefinition[]) => void;
}

const DEFAULT_TEMPLATE = CUSTOM_GATEWAY_TEMPLATES[0];

export function AddPaymentGatewayModal({
  isOpen,
  onClose,
  onCreated,
}: AddPaymentGatewayModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [checkoutMode, setCheckoutMode] = useState<'redirect' | 'push'>(
    DEFAULT_TEMPLATE.draft.checkoutMode
  );
  const [phoneRequired, setPhoneRequired] = useState(DEFAULT_TEMPLATE.draft.phoneRequired);
  const [networks, setNetworks] = useState<'none' | 'mtn-airtel'>(
    DEFAULT_TEMPLATE.draft.networks
  );
  const [fields, setFields] = useState<GatewayFieldDefinition[]>(
    DEFAULT_TEMPLATE.draft.fields.map((f) => ({ ...f }))
  );
  const [customConfig, setCustomConfig] = useState<CustomGatewayConfig>({
    ...DEFAULT_TEMPLATE.draft.customConfig,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const applyTemplate = (templateId: string) => {
    const tpl = CUSTOM_GATEWAY_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    setError(null);
    setCheckoutMode(tpl.draft.checkoutMode);
    setPhoneRequired(tpl.draft.phoneRequired);
    setNetworks(tpl.draft.networks);
    setFields(tpl.draft.fields.map((f) => ({ ...f })));
    setCustomConfig({ ...tpl.draft.customConfig });
  };

  const updateField = (index: number, patch: Partial<GatewayFieldDefinition>) => {
    setFields((prev) => prev.map((f, i) => (i === index ? { ...f, ...patch } : f)));
  };

  const addField = () => {
    if (fields.length >= 8) return;
    setFields((prev) => [
      ...prev,
      { id: `field${prev.length + 1}`, label: `Credential ${prev.length + 1}`, type: 'text', optional: false },
    ]);
  };

  const removeField = (index: number) => {
    if (fields.length <= 1) return;
    const removed = fields[index];
    const next = fields.filter((_, i) => i !== index);
    setFields(next);
    setCustomConfig((cfg) => ({
      ...cfg,
      credentialField:
        cfg.credentialField === removed.id ? next[0]?.id || '' : cfg.credentialField,
      secondaryCredentialField:
        cfg.secondaryCredentialField === removed.id ? '' : cfg.secondaryCredentialField,
    }));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanName = name.trim();
    if (!cleanName) {
      setError('Enter a name for this payment gateway.');
      return;
    }
    const id = slugifyGatewayId(cleanName);
    if (!id) {
      setError('Gateway name must include letters or numbers.');
      return;
    }
    setBusy(true);
    try {
      const result = await createCustomPaymentGateway({
        id,
        name: cleanName,
        description: description.trim(),
        checkoutMode,
        phoneRequired: checkoutMode === 'push' ? true : phoneRequired,
        networks,
        fields,
        customConfig,
      });
      setName('');
      setDescription('');
      onCreated(result.gateway, result.gateways);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add payment gateway.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-gateway-modal-title"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-[#0a0a0a] border border-[#2b2b2b] p-5 sm:p-6 space-y-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="add-gateway-modal-title" className="text-base font-bold text-white">
              Add payment gateway
            </h3>
            <p className="mt-0.5 text-xs text-[#8e98ad]">
              Connect any HTTPS payment API (Flutterwave, MTN MoMo, Relworx, pawaPay, or custom). Secrets are added and encrypted in the next step.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close add gateway dialog"
            className="w-9 h-9 rounded-full bg-[#141414] border border-[#2b2b2b] text-[#94a3b8] hover:text-white flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#8e98ad]">
            Quick template
          </p>
          <div className="grid gap-2 sm:grid-cols-3">
            {CUSTOM_GATEWAY_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => applyTemplate(tpl.id)}
                className="text-left rounded-xl border border-[#222222] bg-[#050505] hover:border-[#fdba74]/60 p-3 transition-colors"
              >
                <p className="text-xs font-semibold text-white">{tpl.label}</p>
                <p className="mt-0.5 text-[10px] leading-snug text-[#7c869a]">{tpl.description}</p>
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="custom-gw-name" className="text-xs font-medium text-white">
              Gateway name
            </label>
            <input
              id="custom-gw-name"
              type="text"
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. MTN MoMo, Flutterwave, Relworx"
              className="h-10 w-full rounded-lg border border-[#2b2b2b] bg-[#050505] px-3 text-sm text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="custom-gw-mode" className="text-xs font-medium text-white">
              Checkout flow
            </label>
            <select
              id="custom-gw-mode"
              value={checkoutMode}
              onChange={(e) => {
                const mode = e.target.value === 'push' ? 'push' : 'redirect';
                setCheckoutMode(mode);
                if (mode === 'push') setPhoneRequired(true);
              }}
              className="h-10 w-full rounded-lg border border-[#2b2b2b] bg-[#050505] px-3 text-sm text-white focus:outline-none focus:border-[#fdba74]"
            >
              <option value="redirect">Hosted checkout URL (Redirect)</option>
              <option value="push">Mobile money PIN prompt (Push)</option>
            </select>
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <label htmlFor="custom-gw-desc" className="text-xs font-medium text-white">
              Description (optional)
            </label>
            <input
              id="custom-gw-desc"
              type="text"
              maxLength={240}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short description shown in Admin Settings"
              className="h-10 w-full rounded-lg border border-[#2b2b2b] bg-[#050505] px-3 text-sm text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="custom-gw-networks" className="text-xs font-medium text-white">
              Mobile money networks
            </label>
            <select
              id="custom-gw-networks"
              value={networks}
              onChange={(e) =>
                setNetworks(e.target.value === 'mtn-airtel' ? 'mtn-airtel' : 'none')
              }
              className="h-10 w-full rounded-lg border border-[#2b2b2b] bg-[#050505] px-3 text-sm text-white focus:outline-none focus:border-[#fdba74]"
            >
              <option value="none">None / handled by gateway</option>
              <option value="mtn-airtel">MTN MoMo &amp; Airtel Money selector</option>
            </select>
          </div>

          <label className="flex items-center gap-2.5 self-end h-10 px-3 rounded-lg border border-[#2b2b2b] bg-[#050505] text-xs text-white cursor-pointer">
            <input
              type="checkbox"
              checked={checkoutMode === 'push' ? true : phoneRequired}
              disabled={checkoutMode === 'push'}
              onChange={(e) => setPhoneRequired(e.target.checked)}
              className="accent-[#fb923c]"
            />
            Require customer phone number
          </label>
        </div>

        <div className="space-y-3 border-t border-[#1f1f1f] pt-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold text-white">Credential fields</h4>
              <p className="text-[11px] text-[#7c869a]">Define the API keys this gateway requires.</p>
            </div>
            <button
              type="button"
              onClick={addField}
              disabled={fields.length >= 8}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-[#2b2b2b] bg-[#141414] hover:border-[#fdba74] px-3 text-[11px] font-medium text-white disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              Add field
            </button>
          </div>

          <div className="space-y-2">
            {fields.map((field, index) => (
              <div key={index} className="grid gap-2 sm:grid-cols-[1fr_1.2fr_120px_auto] items-center">
                <input
                  type="text"
                  required
                  value={field.id}
                  onChange={(e) =>
                    updateField(index, {
                      id: e.target.value.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 48),
                    })
                  }
                  placeholder="fieldKey"
                  className="h-9 rounded-lg border border-[#2b2b2b] bg-[#050505] px-2.5 text-xs text-white focus:outline-none focus:border-[#fdba74]"
                />
                <input
                  type="text"
                  required
                  value={field.label}
                  onChange={(e) => updateField(index, { label: e.target.value })}
                  placeholder="Label (e.g. Secret key)"
                  className="h-9 rounded-lg border border-[#2b2b2b] bg-[#050505] px-2.5 text-xs text-white focus:outline-none focus:border-[#fdba74]"
                />
                <select
                  value={field.type}
                  onChange={(e) =>
                    updateField(index, {
                      type: e.target.value as GatewayFieldDefinition['type'],
                    })
                  }
                  className="h-9 rounded-lg border border-[#2b2b2b] bg-[#050505] px-2 text-xs text-white focus:outline-none focus:border-[#fdba74]"
                >
                  <option value="password">Secret</option>
                  <option value="text">Text</option>
                  <option value="environment">Live / Sandbox</option>
                </select>
                <button
                  type="button"
                  disabled={fields.length <= 1}
                  onClick={() => removeField(index)}
                  aria-label="Remove credential field"
                  className="w-9 h-9 rounded-lg border border-[#2b2b2b] bg-[#050505] hover:border-[#ef4444]/50 text-[#94a3b8] hover:text-[#fca5a5] flex items-center justify-center disabled:opacity-40"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-3 border-t border-[#1f1f1f] pt-4">
          <h4 className="text-xs font-semibold text-white">API endpoints &amp; authentication</h4>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1 sm:col-span-2">
              <label htmlFor="custom-gw-init-url" className="text-[11px] font-medium text-[#d4d9e4]">
                Initialize payment URL (HTTPS POST)
              </label>
              <input
                id="custom-gw-init-url"
                type="url"
                required
                value={customConfig.initializeUrl}
                onChange={(e) =>
                  setCustomConfig((cfg) => ({ ...cfg, initializeUrl: e.target.value }))
                }
                placeholder="https://api.provider.com/v1/payments"
                className="h-9 w-full rounded-lg border border-[#2b2b2b] bg-[#050505] px-3 text-xs text-white focus:outline-none focus:border-[#fdba74]"
              />
            </div>

            <div className="space-y-1 sm:col-span-2">
              <label htmlFor="custom-gw-status-url" className="text-[11px] font-medium text-[#d4d9e4]">
                Verify status URL (use {'{{reference}}'} placeholder)
              </label>
              <input
                id="custom-gw-status-url"
                type="url"
                required
                value={customConfig.statusUrl}
                onChange={(e) =>
                  setCustomConfig((cfg) => ({ ...cfg, statusUrl: e.target.value }))
                }
                placeholder="https://api.provider.com/v1/payments/{{reference}}"
                className="h-9 w-full rounded-lg border border-[#2b2b2b] bg-[#050505] px-3 text-xs text-white focus:outline-none focus:border-[#fdba74]"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="custom-gw-health-url" className="text-[11px] font-medium text-[#d4d9e4]">
                Health check URL (optional HTTPS GET)
              </label>
              <input
                id="custom-gw-health-url"
                type="url"
                value={customConfig.healthUrl}
                onChange={(e) =>
                  setCustomConfig((cfg) => ({ ...cfg, healthUrl: e.target.value }))
                }
                placeholder="https://api.provider.com/v1/me"
                className="h-9 w-full rounded-lg border border-[#2b2b2b] bg-[#050505] px-3 text-xs text-white focus:outline-none focus:border-[#fdba74]"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="custom-gw-status-method" className="text-[11px] font-medium text-[#d4d9e4]">
                Status HTTP method
              </label>
              <select
                id="custom-gw-status-method"
                value={customConfig.statusMethod}
                onChange={(e) =>
                  setCustomConfig((cfg) => ({
                    ...cfg,
                    statusMethod: e.target.value === 'POST' ? 'POST' : 'GET',
                  }))
                }
                className="h-9 w-full rounded-lg border border-[#2b2b2b] bg-[#050505] px-3 text-xs text-white focus:outline-none focus:border-[#fdba74]"
              >
                <option value="GET">GET</option>
                <option value="POST">POST</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="custom-gw-auth-scheme" className="text-[11px] font-medium text-[#d4d9e4]">
                Auth scheme
              </label>
              <select
                id="custom-gw-auth-scheme"
                value={customConfig.authScheme}
                onChange={(e) =>
                  setCustomConfig((cfg) => ({
                    ...cfg,
                    authScheme: e.target.value as CustomGatewayConfig['authScheme'],
                  }))
                }
                className="h-9 w-full rounded-lg border border-[#2b2b2b] bg-[#050505] px-3 text-xs text-white focus:outline-none focus:border-[#fdba74]"
              >
                <option value="bearer">Bearer Token</option>
                <option value="x-api-key">X-API-Key Header</option>
                <option value="basic">HTTP Basic (Primary:Secondary)</option>
                <option value="custom-header">Custom Header</option>
              </select>
            </div>

            {customConfig.authScheme === 'custom-header' ? (
              <div className="space-y-1">
                <label htmlFor="custom-gw-auth-header" className="text-[11px] font-medium text-[#d4d9e4]">
                  Custom header name
                </label>
                <input
                  id="custom-gw-auth-header"
                  type="text"
                  required
                  value={customConfig.authHeaderName}
                  onChange={(e) =>
                    setCustomConfig((cfg) => ({ ...cfg, authHeaderName: e.target.value }))
                  }
                  placeholder="e.g. X-Merchant-Key"
                  className="h-9 w-full rounded-lg border border-[#2b2b2b] bg-[#050505] px-3 text-xs text-white focus:outline-none focus:border-[#fdba74]"
                />
              </div>
            ) : (
              <div className="space-y-1">
                <label htmlFor="custom-gw-cred-field" className="text-[11px] font-medium text-[#d4d9e4]">
                  Primary auth field
                </label>
                <select
                  id="custom-gw-cred-field"
                  value={customConfig.credentialField}
                  onChange={(e) =>
                    setCustomConfig((cfg) => ({ ...cfg, credentialField: e.target.value }))
                  }
                  className="h-9 w-full rounded-lg border border-[#2b2b2b] bg-[#050505] px-3 text-xs text-white focus:outline-none focus:border-[#fdba74]"
                >
                  {fields.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label} ({f.id})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {customConfig.authScheme === 'custom-header' && (
              <div className="space-y-1">
                <label htmlFor="custom-gw-cred-field-2" className="text-[11px] font-medium text-[#d4d9e4]">
                  Primary auth field
                </label>
                <select
                  id="custom-gw-cred-field-2"
                  value={customConfig.credentialField}
                  onChange={(e) =>
                    setCustomConfig((cfg) => ({ ...cfg, credentialField: e.target.value }))
                  }
                  className="h-9 w-full rounded-lg border border-[#2b2b2b] bg-[#050505] px-3 text-xs text-white focus:outline-none focus:border-[#fdba74]"
                >
                  {fields.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label} ({f.id})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="space-y-1">
              <label htmlFor="custom-gw-sec-field" className="text-[11px] font-medium text-[#d4d9e4]">
                Secondary auth field (optional)
              </label>
              <select
                id="custom-gw-sec-field"
                value={customConfig.secondaryCredentialField}
                onChange={(e) =>
                  setCustomConfig((cfg) => ({ ...cfg, secondaryCredentialField: e.target.value }))
                }
                className="h-9 w-full rounded-lg border border-[#2b2b2b] bg-[#050505] px-3 text-xs text-white focus:outline-none focus:border-[#fdba74]"
              >
                <option value="">None</option>
                {fields.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label} ({f.id})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="space-y-3 border-t border-[#1f1f1f] pt-4">
          <h4 className="text-xs font-semibold text-white">Response JSON mapping</h4>
          <div className="grid gap-3 sm:grid-cols-2">
            {checkoutMode === 'redirect' && (
              <div className="space-y-1">
                <label className="text-[11px] text-[#d4d9e4]">Redirect URL path</label>
                <input
                  type="text"
                  value={customConfig.redirectUrlPath}
                  onChange={(e) =>
                    setCustomConfig((cfg) => ({ ...cfg, redirectUrlPath: e.target.value }))
                  }
                  placeholder="data.checkout_url"
                  className="h-9 w-full rounded-lg border border-[#2b2b2b] bg-[#050505] px-3 text-xs text-white"
                />
              </div>
            )}
            <div className="space-y-1">
              <label className="text-[11px] text-[#d4d9e4]">Reference path</label>
              <input
                type="text"
                value={customConfig.referencePath}
                onChange={(e) =>
                  setCustomConfig((cfg) => ({ ...cfg, referencePath: e.target.value }))
                }
                placeholder="data.reference"
                className="h-9 w-full rounded-lg border border-[#2b2b2b] bg-[#050505] px-3 text-xs text-white"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-[#d4d9e4]">Status path</label>
              <input
                type="text"
                value={customConfig.statusPath}
                onChange={(e) =>
                  setCustomConfig((cfg) => ({ ...cfg, statusPath: e.target.value }))
                }
                placeholder="data.status"
                className="h-9 w-full rounded-lg border border-[#2b2b2b] bg-[#050505] px-3 text-xs text-white"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-[#d4d9e4]">Success values (comma-separated)</label>
              <input
                type="text"
                value={customConfig.successValues}
                onChange={(e) =>
                  setCustomConfig((cfg) => ({ ...cfg, successValues: e.target.value }))
                }
                placeholder="completed,success,paid"
                className="h-9 w-full rounded-lg border border-[#2b2b2b] bg-[#050505] px-3 text-xs text-white"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-[#d4d9e4]">Amount path</label>
              <input
                type="text"
                value={customConfig.amountPath}
                onChange={(e) =>
                  setCustomConfig((cfg) => ({ ...cfg, amountPath: e.target.value }))
                }
                placeholder="data.amount"
                className="h-9 w-full rounded-lg border border-[#2b2b2b] bg-[#050505] px-3 text-xs text-white"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-[#d4d9e4]">Currency path</label>
              <input
                type="text"
                value={customConfig.currencyPath}
                onChange={(e) =>
                  setCustomConfig((cfg) => ({ ...cfg, currencyPath: e.target.value }))
                }
                placeholder="data.currency"
                className="h-9 w-full rounded-lg border border-[#2b2b2b] bg-[#050505] px-3 text-xs text-white"
              />
            </div>
          </div>
        </div>

        {error && (
          <div role="alert" className="rounded-xl border border-[#ef4444]/40 bg-[#2a151b] p-3 text-xs text-[#fca5a5]">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#1f1f1f] pt-3">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-full border border-[#2b2b2b] bg-[#141414] hover:border-[#4b5563] text-xs font-medium text-[#d4d9e4]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#fb923c] hover:brightness-110 px-5 text-xs font-semibold text-[#1f1308] disabled:opacity-60"
          >
            <Check className="w-4 h-4" />
            {busy ? 'Adding...' : 'Add payment gateway'}
          </button>
        </div>
      </form>
    </div>
  );
}
