export const PAYMENT_GATEWAYS = [
  {
    id: 'nardopay',
    name: 'NardoPay',
    description: 'Hosted checkout supporting Uganda mobile money (MTN MoMo, Airtel Money) and cards.',
    checkoutMode: 'redirect',
    phoneRequired: false,
    fields: [
      { id: 'apiKey', label: 'API key', type: 'password' },
      { id: 'webhookSecret', label: 'Webhook signing secret (optional)', type: 'password', optional: true },
    ],
  },
  {
    id: 'pesapal',
    name: 'Pesapal',
    description: 'Hosted card and mobile-money checkout.',
    checkoutMode: 'redirect',
    phoneRequired: false,
    fields: [
      { id: 'consumerKey', label: 'Consumer key', type: 'text' },
      { id: 'consumerSecret', label: 'Consumer secret', type: 'password' },
      { id: 'mode', label: 'Environment', type: 'environment' },
    ],
  },
  {
    id: 'flutterwave',
    name: 'Flutterwave',
    description: 'Hosted checkout supporting Uganda mobile money.',
    checkoutMode: 'redirect',
    phoneRequired: false,
    fields: [
      { id: 'secretKey', label: 'Secret key', type: 'password' },
      { id: 'mode', label: 'Environment', type: 'environment' },
    ],
  },
  {
    id: 'mtn',
    name: 'MTN MoMo',
    description: 'Request-to-pay prompt sent to the customer’s MTN phone.',
    checkoutMode: 'push',
    phoneRequired: true,
    fields: [
      { id: 'subscriptionKey', label: 'Collections subscription key', type: 'password' },
      { id: 'apiUserId', label: 'API user ID', type: 'text' },
      { id: 'apiKey', label: 'API key', type: 'password' },
      { id: 'mode', label: 'Environment', type: 'environment' },
    ],
  },
  {
    id: 'airtel',
    name: 'Airtel Money',
    description: 'Payment prompt sent to the customer’s Airtel phone.',
    checkoutMode: 'push',
    phoneRequired: true,
    fields: [
      { id: 'clientId', label: 'Client ID', type: 'text' },
      { id: 'clientSecret', label: 'Client secret', type: 'password' },
      { id: 'mode', label: 'Environment', type: 'environment' },
    ],
  },
  {
    id: 'relworx',
    name: 'Relworx',
    description: 'Mobile-money payment request for Uganda.',
    checkoutMode: 'push',
    phoneRequired: true,
    fields: [
      { id: 'accountNo', label: 'Account number', type: 'text' },
      { id: 'apiKey', label: 'API key', type: 'password' },
    ],
  },
  {
    id: 'pawapay',
    name: 'PawaPay',
    description: 'Mobile-money deposits via MTN MoMo or Airtel Money.',
    checkoutMode: 'push',
    phoneRequired: true,
    fields: [
      { id: 'apiToken', label: 'API token', type: 'password' },
      { id: 'mode', label: 'Environment', type: 'environment' },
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

export type CustomGatewayAuthScheme = 'bearer' | 'x-api-key' | 'basic' | 'custom-header';

export interface CustomGatewayConfig {
  initializeUrl: string;
  statusUrl: string;
  healthUrl: string;
  statusMethod: 'GET' | 'POST';
  authScheme: CustomGatewayAuthScheme;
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

export const DEFAULT_CUSTOM_GATEWAY_CONFIG: CustomGatewayConfig = {
  initializeUrl: '',
  statusUrl: '',
  healthUrl: '',
  statusMethod: 'GET',
  authScheme: 'bearer',
  authHeaderName: '',
  credentialField: 'apiKey',
  secondaryCredentialField: '',
  redirectUrlPath: 'data.link',
  referencePath: 'data.reference',
  statusPath: 'data.status',
  successValues: 'COMPLETED,SUCCESS,SUCCESSFUL,PAID',
  amountPath: 'data.amount',
  currencyPath: 'data.currency',
};

export const BUILTIN_GATEWAY_DEFINITIONS: PaymentGatewayDefinition[] = PAYMENT_GATEWAYS.map(
  (gateway) => ({
    id: gateway.id,
    name: gateway.name,
    description: gateway.description,
    kind: 'preset' as const,
    presetProvider: gateway.id,
    checkoutMode: gateway.checkoutMode,
    phoneRequired: gateway.phoneRequired,
    networks:
      gateway.id === 'pawapay' || gateway.id === 'nardopay'
        ? ('mtn-airtel' as const)
        : ('none' as const),
    fields: gateway.fields.map((field) => ({
      id: field.id,
      label: field.label,
      type: field.type,
      ...('optional' in field && field.optional ? { optional: true } : {}),
    })),
    isBuiltIn: true,
  })
);

export interface NardopayDiagnostics {
  configured: boolean;
  credentialSource: 'admin' | 'environment' | 'none';
  keyModeHint: 'live' | 'test' | 'custom' | null;
  webhookUrl: string;
  webhookSecretConfigured: boolean;
  webhookSecretSource: 'admin' | 'environment' | 'none';
  lastWebhookAt: string | null;
  lastWebhookStatus: string | null;
  lastWebhookReference: string | null;
}

export interface PaymentGatewayStatus {
  activeGateway: PaymentGatewayId | null;
  configured: Record<string, boolean>;
  staleConfigured?: string[];
  persistentKeyConfigured?: boolean;
  gateways?: PaymentGatewayDefinition[];
  nardopayDiagnostics?: NardopayDiagnostics;
}

export interface ActivePaymentGateway {
  id: PaymentGatewayId;
  name: string;
  checkoutMode: 'redirect' | 'push';
  phoneRequired: boolean;
  networks: Array<{ id: 'mtn' | 'airtel'; label: string }>;
}

export function isPresetProviderId(value: string): value is PresetProviderId {
  return PAYMENT_GATEWAYS.some((gateway) => gateway.id === value);
}

export function sanitizeGatewayId(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || `gateway-${Date.now().toString(36)}`;
}

export function getPaymentGateway(
  id: string,
  customGateways?: PaymentGatewayDefinition[]
): PaymentGatewayDefinition | undefined {
  if (customGateways) {
    const matched = customGateways.find((gateway) => gateway.id === id);
    if (matched) return matched;
  }
  return BUILTIN_GATEWAY_DEFINITIONS.find((gateway) => gateway.id === id);
}
