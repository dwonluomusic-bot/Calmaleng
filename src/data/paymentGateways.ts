export const DEFAULT_PAYMENT_GATEWAY_ID = 'pesajet' as const;

export const PAYMENT_GATEWAYS = [
  {
    id: 'pesajet',
    name: 'PesaJet',
    description: 'Unified East African mobile money API for MTN MoMo & Airtel Money collections and payouts.',
    checkoutMode: 'push',
    phoneRequired: true,
    networks: 'mtn-airtel',
    fields: [
      { id: 'publicKey', label: 'Public Key (pk_...)', type: 'text', optional: false },
      { id: 'secretKey', label: 'Secret Key (sk_...)', type: 'password', optional: false },
      { id: 'webhookSecret', label: 'Webhook Signing Secret (optional)', type: 'password', optional: true },
      { id: 'apiBaseUrl', label: 'API Base URL override (optional)', type: 'text', optional: true },
      { id: 'mode', label: 'Environment', type: 'environment', optional: false },
    ],
  },
] as const;

export type PresetProviderId = (typeof PAYMENT_GATEWAYS)[number]['id'];
export type PaymentGatewayId = string;
export type PaymentGatewayFieldId = string;
export type PaymentGatewayCredentials = Record<string, string>;

export interface GatewayFieldDefinition {
  id: string;
  label: string;
  type: 'text' | 'password' | 'environment';
  optional?: boolean;
}

export interface CustomGatewayConfig {
  initializeUrl: string;
  statusUrl: string;
  healthUrl: string;
  statusMethod: 'GET' | 'POST';
  authScheme: 'bearer' | 'x-api-key' | 'basic' | 'custom-header';
  authHeaderName: string;
  credentialField: string;
  secondaryCredentialField: string;
  redirectUrlPath: string;
  referencePath: string;
  statusPath: string;
  successValues: string;
  amountPath: string;
  currencyPath: string;
}

export interface PaymentGatewayDefinition {
  id: string;
  name: string;
  description: string;
  kind: 'preset' | 'custom';
  presetProvider: PresetProviderId | 'custom';
  checkoutMode: 'redirect' | 'push';
  phoneRequired: boolean;
  networks: 'none' | 'mtn-airtel';
  fields: GatewayFieldDefinition[];
  customConfig?: CustomGatewayConfig;
  isBuiltIn?: boolean;
}

export const BUILTIN_GATEWAY_DEFINITIONS: PaymentGatewayDefinition[] = PAYMENT_GATEWAYS.map(
  (gateway) => ({
    id: gateway.id,
    name: gateway.name,
    description: gateway.description,
    kind: 'preset' as const,
    presetProvider: gateway.id,
    checkoutMode: gateway.checkoutMode,
    phoneRequired: gateway.phoneRequired,
    networks: gateway.networks,
    fields: gateway.fields.map((field) => ({
      id: field.id,
      label: field.label,
      type: field.type,
      optional: field.optional,
    })),
    isBuiltIn: true,
  })
);

export interface PaymentGatewayStatus {
  activeGateway: PaymentGatewayId | null;
  configured: Record<string, boolean>;
  staleConfigured?: string[];
  persistentKeyConfigured?: boolean;
  gateways?: PaymentGatewayDefinition[];
}

export interface ActivePaymentGateway {
  id: PaymentGatewayId;
  name: string;
  checkoutMode: 'redirect' | 'push';
  phoneRequired: boolean;
  networks: Array<{ id: string; label: string }>;
}

export interface CreateCustomGatewayInput {
  id?: string;
  name: string;
  description?: string;
  checkoutMode: 'redirect' | 'push';
  phoneRequired: boolean;
  networks: 'none' | 'mtn-airtel';
  fields: GatewayFieldDefinition[];
  customConfig: CustomGatewayConfig;
}

export function isPresetProviderId(value: string): value is PresetProviderId {
  return PAYMENT_GATEWAYS.some((gateway) => gateway.id === value);
}

export function getPaymentGateway(
  id: string,
  customGateways?: PaymentGatewayDefinition[]
): PaymentGatewayDefinition | undefined {
  return (
    BUILTIN_GATEWAY_DEFINITIONS.find((gateway) => gateway.id === id) ||
    customGateways?.find((gateway) => gateway.id === id)
  );
}

export function slugifyGatewayId(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

