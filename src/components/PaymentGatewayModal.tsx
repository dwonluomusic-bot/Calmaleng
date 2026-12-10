import { FormEvent, useEffect, useState } from 'react';
import { Check, Plus, Trash2, X } from 'lucide-react';
import {
  BUILTIN_GATEWAY_DEFINITIONS,
  DEFAULT_CUSTOM_GATEWAY_CONFIG,
  PAYMENT_GATEWAYS,
  type CustomGatewayAuthScheme,
  type CustomGatewayConfig,
  type GatewayFieldDefinition,
  type PaymentGatewayDefinition,
  type PresetProviderId,
} from '../data/paymentGateways';
import type { CreateOrUpdateGatewayInput } from '../services/paymentGatewayService';

interface PaymentGatewayModalProps {
  isOpen: boolean;
  editingGateway: PaymentGatewayDefinition | null;
  onSave: (input: CreateOrUpdateGatewayInput, existingId?: string) => Promise<void>;
  onClose: () => void;
}

const DEFAULT_FIELDS: GatewayFieldDefinition[] = [
  { id: 'apiKey', label: 'API key', type: 'password' },
];

export function PaymentGatewayModal({
  isOpen,
  editingGateway,
  onSave,
  onClose,
}: PaymentGatewayModalProps) {
  const [kind, setKind] = useState<'preset' | 'custom'>('preset');
  const [presetProvider, setPresetProvider] = useState<PresetProviderId>('nardopay');
  const [gatewayId, setGatewayId] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  const [checkoutMode, setCheckoutMode] = useState<'redirect' | 'push'>('redirect');
  const [phoneRequired, setPhoneRequired] = useState(false);
  const [networks, setNetworks] = useState<'none' | 'mtn-airtel'>('none');
  const [fields, setFields] = useState<GatewayFieldDefinition[]>(DEFAULT_FIELDS);
  const [customConfig, setCustomConfig] = useState<CustomGatewayConfig>(DEFAULT_CUSTOM_GATEWAY_CONFIG);
  const [showMapping, setShowMapping] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);
    setIsSubmitting(false);

    if (editingGateway) {
      setKind(editingGateway.kind);
      setPresetProvider(
        editingGateway.presetProvider === 'custom' ? 'nardopay' : editingGateway.presetProvider
      );
      setGatewayId(editingGateway.id);
      setName(editingGateway.name);
      setDescription(editingGateway.description);
      setCheckoutMode(editingGateway.checkoutMode);
      setPhoneRequired(editingGateway.phoneRequired);
      setNetworks(editingGateway.networks);
      setFields(
        editingGateway.fields.length > 0
          ? editingGateway.fields.map((field) => ({ ...field }))
          : [...DEFAULT_FIELDS]
      );
      setCustomConfig(
        editingGateway.customConfig
          ? { ...DEFAULT_CUSTOM_GATEWAY_CONFIG, ...editingGateway.customConfig }
          : { ...DEFAULT_CUSTOM_GATEWAY_CONFIG }
      );
      setShowMapping(false);
      return;
    }

    setKind('preset');
    setPresetProvider('nardopay');
    setGatewayId('');
    setName('');
    setDescription('');
    setCheckoutMode('redirect');
    setPhoneRequired(false);
    setNetworks('none');
    setFields([{ id: 'apiKey', label: 'API key', type: 'password' }]);
    setCustomConfig({ ...DEFAULT_CUSTOM_GATEWAY_CONFIG });
    setShowMapping(false);
  }, [isOpen, editingGateway]);

  if (!isOpen) return null;

  const selectedPresetDef =
    BUILTIN_GATEWAY_DEFINITIONS.find((item) => item.id === presetProvider) ||
    BUILTIN_GATEWAY_DEFINITIONS[0];

  const handlePresetChange = (nextPreset: PresetProviderId) => {
    setPresetProvider(nextPreset);
    setFormError(null);
  };

  const handleAddField = () => {
    if (fields.length >= 8) return;
    const nextIndex = fields.length + 1;
    setFields((prev) => [
      ...prev,
      { id: `field${nextIndex}`, label: `Credential ${nextIndex}`, type: 'password' },
    ]);
  };

  const handleRemoveField = (idx: number) => {
    if (fields.length <= 1) return;
    setFields((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleFieldChange = (
    idx: number,
    patch: Partial<GatewayFieldDefinition>
  ) => {
    setFields((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError('Enter a display name for this payment gateway.');
      return;
    }

    if (kind === 'preset') {
      setIsSubmitting(true);
      try {
        await onSave(
          {
            id: editingGateway ? editingGateway.id : gatewayId.trim() || undefined,
            name: trimmedName,
            description: description.trim(),
            kind: 'preset',
            presetProvider,
          },
          editingGateway?.id
        );
        onClose();
      } catch (err) {
        setFormError(err instanceof Error ? err.message : 'Unable to save payment gateway.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    const cleanedFields = fields
      .map((field) => ({
        id: field.id.trim().replace(/[^a-zA-Z0-9_]/g, ''),
        label: field.label.trim(),
        type: field.type,
      }))
      .filter((field) => field.id && field.label);

    if (cleanedFields.length === 0) {
      setFormError('Add at least one credential field for this custom gateway.');
      return;
    }

    if (!customConfig.initializeUrl.trim() || !customConfig.statusUrl.trim()) {
      setFormError('Enter both the Initialize Payment URL and Payment Status URL.');
      return;
    }

    if (
      customConfig.authScheme === 'custom-header' &&
      !/^[a-zA-Z0-9-]+$/.test(customConfig.authHeaderName.trim())
    ) {
      setFormError('Enter a valid custom HTTP header name (letters, numbers, hyphens).');
      return;
    }

    const primaryFieldId = cleanedFields.some((f) => f.id === customConfig.credentialField)
      ? customConfig.credentialField
      : cleanedFields[0].id;

    const secondaryFieldId = cleanedFields.some(
      (f) => f.id === customConfig.secondaryCredentialField
    )
      ? customConfig.secondaryCredentialField
      : '';

    setIsSubmitting(true);
    try {
      await onSave(
        {
          id: editingGateway ? editingGateway.id : gatewayId.trim() || undefined,
          name: trimmedName,
          description: description.trim(),
          kind: 'custom',
          presetProvider: 'custom',
          checkoutMode,
          phoneRequired,
          networks,
          fields: cleanedFields,
          customConfig: {
            ...customConfig,
            initializeUrl: customConfig.initializeUrl.trim(),
            statusUrl: customConfig.statusUrl.trim(),
            healthUrl: customConfig.healthUrl.trim(),
            authHeaderName:
              customConfig.authScheme === 'custom-header'
                ? customConfig.authHeaderName.trim()
                : '',
            credentialField: primaryFieldId,
            secondaryCredentialField: secondaryFieldId,
          },
        },
        editingGateway?.id
      );
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save payment gateway.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={editingGateway ? 'Edit payment gateway' : 'Add payment gateway'}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg md:max-w-2xl max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-[#131a26] border border-[#242e42] p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-bold text-white">
              {editingGateway ? `Edit ${editingGateway.name}` : 'Add payment gateway'}
            </h3>
            <p className="text-xs text-[#8e98ad] mt-0.5">
              {editingGateway
                ? 'Update gateway settings. Stored API secrets remain encrypted on the server.'
                : 'Add another preset configuration or connect any custom HTTPS payment API.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close gateway modal"
            className="w-9 h-9 rounded-full bg-[#1b2333] text-[#94a3b8] hover:text-white flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {formError && (
          <div className="p-3 rounded-xl bg-[#2a151b] border border-[#ef4444]/40 text-xs text-[#fca5a5]">
            {formError}
          </div>
        )}

        {/* Gateway Type Switcher */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#0f1622] border border-[#222d40]">
          <button
            type="button"
            disabled={Boolean(editingGateway)}
            onClick={() => {
              setKind('preset');
              setFormError(null);
            }}
            className={`h-10 rounded-lg text-xs font-semibold transition-colors ${
              kind === 'preset'
                ? 'bg-[#1c2638] text-white border border-[#2e3c56]'
                : 'text-[#8e98ad] hover:text-white'
            } disabled:opacity-70`}
          >
            Preset provider
          </button>
          <button
            type="button"
            disabled={Boolean(editingGateway)}
            onClick={() => {
              setKind('custom');
              setFormError(null);
            }}
            className={`h-10 rounded-lg text-xs font-semibold transition-colors ${
              kind === 'custom'
                ? 'bg-[#1c2638] text-white border border-[#2e3c56]'
                : 'text-[#8e98ad] hover:text-white'
            } disabled:opacity-70`}
          >
            Custom API gateway
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {kind === 'preset' && (
            <div className="sm:col-span-2 space-y-1.5">
              <label htmlFor="gw-preset-provider" className="text-xs font-medium text-white">
                Provider adapter
              </label>
              <select
                id="gw-preset-provider"
                value={presetProvider}
                onChange={(e) => handlePresetChange(e.target.value as PresetProviderId)}
                className="h-10 w-full rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white focus:outline-none focus:border-[#fb954d]"
              >
                {PAYMENT_GATEWAYS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} ({item.checkoutMode === 'redirect' ? 'Hosted checkout' : 'Mobile-money prompt'})
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-[#7c869a]">
                Required credentials: {selectedPresetDef.fields.map((f) => f.label).join(' · ')}
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="gw-display-name" className="text-xs font-medium text-white">
              Display name
            </label>
            <input
              id="gw-display-name"
              type="text"
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={kind === 'preset' ? `${selectedPresetDef.name} Live 2` : 'e.g. Yo! Payments UG'}
              className="h-10 w-full rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fb954d]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="gw-slug-id" className="text-xs font-medium text-white">
              Gateway ID {editingGateway ? '(locked)' : '(optional)'}
            </label>
            <input
              id="gw-slug-id"
              type="text"
              maxLength={64}
              disabled={Boolean(editingGateway)}
              value={gatewayId}
              onChange={(e) => setGatewayId(e.target.value)}
              placeholder="Auto-generated from name"
              className="h-10 w-full rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fb954d] disabled:opacity-60"
            />
          </div>

          <div className="sm:col-span-2 space-y-1.5">
            <label htmlFor="gw-description" className="text-xs font-medium text-white">
              Description (optional)
            </label>
            <input
              id="gw-description"
              type="text"
              maxLength={240}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                kind === 'preset'
                  ? selectedPresetDef.description
                  : 'Short description shown to admins'
              }
              className="h-10 w-full rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fb954d]"
            />
          </div>
        </div>

        {kind === 'custom' && (
          <div className="space-y-4 pt-2 border-t border-[#1f293b]">
            {/* Checkout behavior */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="gw-checkout-mode" className="text-xs font-medium text-white">
                  Checkout mode
                </label>
                <select
                  id="gw-checkout-mode"
                  value={checkoutMode}
                  onChange={(e) => {
                    const mode = e.target.value === 'push' ? 'push' : 'redirect';
                    setCheckoutMode(mode);
                    if (mode === 'push') setPhoneRequired(true);
                  }}
                  className="h-10 w-full rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white focus:outline-none focus:border-[#fb954d]"
                >
                  <option value="redirect">Hosted redirect checkout</option>
                  <option value="push">Mobile-money prompt (push)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="gw-networks" className="text-xs font-medium text-white">
                  Network selector at checkout
                </label>
                <select
                  id="gw-networks"
                  value={networks}
                  onChange={(e) =>
                    setNetworks(e.target.value === 'mtn-airtel' ? 'mtn-airtel' : 'none')
                  }
                  className="h-10 w-full rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white focus:outline-none focus:border-[#fb954d]"
                >
                  <option value="none">None</option>
                  <option value="mtn-airtel">MTN MoMo &amp; Airtel Money</option>
                </select>
              </div>

              <label className="sm:col-span-2 flex items-center gap-2.5 text-xs text-[#d4d9e4] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={phoneRequired}
                  onChange={(e) => setPhoneRequired(e.target.checked)}
                  className="h-4 w-4 rounded border-[#2a364d] bg-[#0f1622] accent-[#fb954d]"
                />
                <span>Require Uganda mobile number before starting checkout</span>
              </label>
            </div>

            {/* HTTPS Endpoints */}
            <div className="space-y-3 pt-2 border-t border-[#1f293b]">
              <p className="text-xs font-semibold text-white">HTTPS API endpoints</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2 space-y-1.5">
                  <label htmlFor="gw-init-url" className="text-xs font-medium text-white">
                    Initialize payment URL (POST)
                  </label>
                  <input
                    id="gw-init-url"
                    type="url"
                    required
                    value={customConfig.initializeUrl}
                    onChange={(e) =>
                      setCustomConfig((prev) => ({ ...prev, initializeUrl: e.target.value }))
                    }
                    placeholder="https://api.provider.com/v1/payments"
                    className="h-10 w-full rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fb954d]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="gw-status-url" className="text-xs font-medium text-white">
                    Payment status URL
                  </label>
                  <input
                    id="gw-status-url"
                    type="url"
                    required
                    value={customConfig.statusUrl}
                    onChange={(e) =>
                      setCustomConfig((prev) => ({ ...prev, statusUrl: e.target.value }))
                    }
                    placeholder="https://api.provider.com/v1/payments/{reference}"
                    className="h-10 w-full rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fb954d]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="gw-status-method" className="text-xs font-medium text-white">
                    Status request method
                  </label>
                  <select
                    id="gw-status-method"
                    value={customConfig.statusMethod}
                    onChange={(e) =>
                      setCustomConfig((prev) => ({
                        ...prev,
                        statusMethod: e.target.value === 'POST' ? 'POST' : 'GET',
                      }))
                    }
                    className="h-10 w-full rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white focus:outline-none focus:border-[#fb954d]"
                  >
                    <option value="GET">GET</option>
                    <option value="POST">POST</option>
                  </select>
                </div>

                <div className="sm:col-span-2 space-y-1.5">
                  <label htmlFor="gw-health-url" className="text-xs font-medium text-white">
                    Read-only credential check URL (optional GET)
                  </label>
                  <input
                    id="gw-health-url"
                    type="url"
                    value={customConfig.healthUrl}
                    onChange={(e) =>
                      setCustomConfig((prev) => ({ ...prev, healthUrl: e.target.value }))
                    }
                    placeholder="https://api.provider.com/v1/account"
                    className="h-10 w-full rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fb954d]"
                  />
                </div>
              </div>
            </div>

            {/* Authentication */}
            <div className="space-y-3 pt-2 border-t border-[#1f293b]">
              <p className="text-xs font-semibold text-white">API authentication</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="gw-auth-scheme" className="text-xs font-medium text-white">
                    Auth scheme
                  </label>
                  <select
                    id="gw-auth-scheme"
                    value={customConfig.authScheme}
                    onChange={(e) =>
                      setCustomConfig((prev) => ({
                        ...prev,
                        authScheme: e.target.value as CustomGatewayAuthScheme,
                      }))
                    }
                    className="h-10 w-full rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white focus:outline-none focus:border-[#fb954d]"
                  >
                    <option value="bearer">Bearer Token (Authorization: Bearer)</option>
                    <option value="x-api-key">API Key Header (X-API-Key)</option>
                    <option value="basic">HTTP Basic Auth</option>
                    <option value="custom-header">Custom Header</option>
                  </select>
                </div>

                {customConfig.authScheme === 'custom-header' && (
                  <div className="space-y-1.5">
                    <label htmlFor="gw-auth-header" className="text-xs font-medium text-white">
                      Header name
                    </label>
                    <input
                      id="gw-auth-header"
                      type="text"
                      required
                      maxLength={64}
                      value={customConfig.authHeaderName}
                      onChange={(e) =>
                        setCustomConfig((prev) => ({ ...prev, authHeaderName: e.target.value }))
                      }
                      placeholder="X-Merchant-Key"
                      className="h-10 w-full rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fb954d]"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label htmlFor="gw-primary-field" className="text-xs font-medium text-white">
                    Primary secret field
                  </label>
                  <select
                    id="gw-primary-field"
                    value={customConfig.credentialField}
                    onChange={(e) =>
                      setCustomConfig((prev) => ({ ...prev, credentialField: e.target.value }))
                    }
                    className="h-10 w-full rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white focus:outline-none focus:border-[#fb954d]"
                  >
                    {fields
                      .filter((f) => f.id.trim())
                      .map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label || f.id} ({f.id})
                        </option>
                      ))}
                  </select>
                </div>

                {customConfig.authScheme === 'basic' && (
                  <div className="space-y-1.5">
                    <label htmlFor="gw-secondary-field" className="text-xs font-medium text-white">
                      Basic Auth password field
                    </label>
                    <select
                      id="gw-secondary-field"
                      value={customConfig.secondaryCredentialField}
                      onChange={(e) =>
                        setCustomConfig((prev) => ({
                          ...prev,
                          secondaryCredentialField: e.target.value,
                        }))
                      }
                      className="h-10 w-full rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white focus:outline-none focus:border-[#fb954d]"
                    >
                      <option value="">None</option>
                      {fields
                        .filter((f) => f.id.trim())
                        .map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.label || f.id} ({f.id})
                          </option>
                        ))}
                    </select>
                  </div>
                )}
              </div>
            </div>

            {/* Credential Fields Builder */}
            <div className="space-y-2.5 pt-2 border-t border-[#1f293b]">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-white">
                  Credential fields ({fields.length}/8)
                </p>
                {fields.length < 8 && (
                  <button
                    type="button"
                    onClick={handleAddField}
                    className="h-8 px-2.5 rounded-lg bg-[#1a2436] hover:bg-[#233048] text-xs font-medium text-[#fb954d] inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add field</span>
                  </button>
                )}
              </div>
              <div className="space-y-2">
                {fields.map((field, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-xl bg-[#0f1622] border border-[#222d40]"
                  >
                    <input
                      type="text"
                      required
                      maxLength={48}
                      value={field.id}
                      onChange={(e) => handleFieldChange(idx, { id: e.target.value })}
                      placeholder="key (e.g. apiKey)"
                      aria-label={`Field ${idx + 1} key`}
                      className="col-span-4 h-9 px-2.5 rounded-lg bg-[#131a26] border border-[#242d3e] text-xs text-white font-mono"
                    />
                    <input
                      type="text"
                      required
                      maxLength={64}
                      value={field.label}
                      onChange={(e) => handleFieldChange(idx, { label: e.target.value })}
                      placeholder="Display label"
                      aria-label={`Field ${idx + 1} label`}
                      className="col-span-4 h-9 px-2.5 rounded-lg bg-[#131a26] border border-[#242d3e] text-xs text-white"
                    />
                    <select
                      value={field.type}
                      onChange={(e) =>
                        handleFieldChange(idx, {
                          type: e.target.value as GatewayFieldDefinition['type'],
                        })
                      }
                      aria-label={`Field ${idx + 1} type`}
                      className="col-span-3 h-9 px-2 rounded-lg bg-[#131a26] border border-[#242d3e] text-xs text-white"
                    >
                      <option value="password">Secret</option>
                      <option value="text">Text</option>
                      <option value="environment">Env</option>
                    </select>
                    <button
                      type="button"
                      disabled={fields.length <= 1}
                      onClick={() => handleRemoveField(idx)}
                      aria-label={`Remove field ${idx + 1}`}
                      className="col-span-1 h-9 rounded-lg bg-[#25171c] text-[#fca5a5] disabled:opacity-40 flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* JSON Response Path Mapping */}
            <div className="pt-2 border-t border-[#1f293b]">
              <button
                type="button"
                onClick={() => setShowMapping((prev) => !prev)}
                className="text-xs font-medium text-[#8b93f8] hover:text-white"
              >
                {showMapping ? 'Hide JSON response mapping' : 'Customize JSON response mapping'}
              </button>

              {showMapping && (
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-[#0f1622] border border-[#222d40]">
                  <div className="space-y-1">
                    <label htmlFor="gw-map-redirect" className="text-[11px] font-medium text-[#b7c0d1]">
                      Checkout redirect URL path
                    </label>
                    <input
                      id="gw-map-redirect"
                      type="text"
                      maxLength={120}
                      value={customConfig.redirectUrlPath}
                      onChange={(e) =>
                        setCustomConfig((prev) => ({ ...prev, redirectUrlPath: e.target.value }))
                      }
                      placeholder="data.link"
                      className="h-9 w-full rounded-lg border border-[#2a364d] bg-[#131a26] px-2.5 text-xs text-white font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="gw-map-ref" className="text-[11px] font-medium text-[#b7c0d1]">
                      Reference path
                    </label>
                    <input
                      id="gw-map-ref"
                      type="text"
                      maxLength={120}
                      value={customConfig.referencePath}
                      onChange={(e) =>
                        setCustomConfig((prev) => ({ ...prev, referencePath: e.target.value }))
                      }
                      placeholder="data.reference"
                      className="h-9 w-full rounded-lg border border-[#2a364d] bg-[#131a26] px-2.5 text-xs text-white font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="gw-map-status" className="text-[11px] font-medium text-[#b7c0d1]">
                      Status path
                    </label>
                    <input
                      id="gw-map-status"
                      type="text"
                      maxLength={120}
                      value={customConfig.statusPath}
                      onChange={(e) =>
                        setCustomConfig((prev) => ({ ...prev, statusPath: e.target.value }))
                      }
                      placeholder="data.status"
                      className="h-9 w-full rounded-lg border border-[#2a364d] bg-[#131a26] px-2.5 text-xs text-white font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="gw-map-success" className="text-[11px] font-medium text-[#b7c0d1]">
                      Success status values
                    </label>
                    <input
                      id="gw-map-success"
                      type="text"
                      maxLength={120}
                      value={customConfig.successValues}
                      onChange={(e) =>
                        setCustomConfig((prev) => ({ ...prev, successValues: e.target.value }))
                      }
                      placeholder="COMPLETED,SUCCESS,PAID"
                      className="h-9 w-full rounded-lg border border-[#2a364d] bg-[#131a26] px-2.5 text-xs text-white font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="gw-map-amount" className="text-[11px] font-medium text-[#b7c0d1]">
                      Amount path
                    </label>
                    <input
                      id="gw-map-amount"
                      type="text"
                      maxLength={120}
                      value={customConfig.amountPath}
                      onChange={(e) =>
                        setCustomConfig((prev) => ({ ...prev, amountPath: e.target.value }))
                      }
                      placeholder="data.amount"
                      className="h-9 w-full rounded-lg border border-[#2a364d] bg-[#131a26] px-2.5 text-xs text-white font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="gw-map-currency" className="text-[11px] font-medium text-[#b7c0d1]">
                      Currency path
                    </label>
                    <input
                      id="gw-map-currency"
                      type="text"
                      maxLength={120}
                      value={customConfig.currencyPath}
                      onChange={(e) =>
                        setCustomConfig((prev) => ({ ...prev, currencyPath: e.target.value }))
                      }
                      placeholder="data.currency"
                      className="h-9 w-full rounded-lg border border-[#2a364d] bg-[#131a26] px-2.5 text-xs text-white font-mono"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#1f293b]">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-full bg-[#182131] hover:bg-[#212c40] border border-[#2a364d] text-xs font-medium text-[#b7c0d1] whitespace-nowrap"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="h-10 px-5 rounded-full bg-gradient-to-b from-[#fb954d] to-[#fa8a40] hover:from-[#fca161] hover:to-[#fb954d] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Check className="w-4 h-4" />
            <span>{isSubmitting ? 'Saving...' : editingGateway ? 'Save gateway changes' : 'Add payment gateway'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
