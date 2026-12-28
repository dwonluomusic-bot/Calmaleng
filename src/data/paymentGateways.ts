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
  {
    id: 'pesapal',
    name: 'Pesapal',
    description: 'Hosted card and mobile-money checkout (MTN MoMo, Airtel Money & cards).',
    checkoutMode: 'redirect',
    phoneRequired: false,
    networks: 'none',
    fields: [
      { id: 'consumerKey', label: 'Consumer key', type: 'text', optional: false },
      { id: 'consumerSecret', label: 'Consumer secret', type: 'password', optional: false },
      { id: 'mode', label: 'Environment', type: 'environment', optional: false },
    ],
  },
  {
    id: 'airtel',
    name: 'Airtel Money',
    description: 'Direct Airtel Money Uganda mobile-money prompt (PIN push to phone).',
    checkoutMode: 'push',
    phoneRequired: true,
    networks: 'none',
    fields: [
      { id: 'clientId', label: 'Client ID', type: 'text', optional: false },
      { id: 'clientSecret', label: 'Client secret', type: 'password', optional: false },
      { id: 'country', label: 'Country code (default UG)', type: 'text', optional: true },
      { id: 'currency', label: 'Currency (default UGX)', type: 'text', optional: true },
      { id: 'mode', label: 'Environment', type: 'environment', optional: false },
    ],
  },
  {
    id: 'mtn',
    name: 'MTN MoMo',
    description: 'Direct MTN MoMo Uganda PIN push for subscriptions and Mobile Money payouts.',
    checkoutMode: 'push',
    phoneRequired: true,
    networks: 'none',
    fields: [
      { id: 'apiUser', label: 'Collection API User (UUID)', type: 'text', optional: false },
      { id: 'apiKey', label: 'Collection API Key', type: 'password', optional: false },
      { id: 'subscriptionKey', label: 'Collection Subscription Key (Primary)', type: 'password', optional: false },
      { id: 'disbursementSubscriptionKey', label: 'Disbursement Subscription Key (optional)', type: 'password', optional: true },
      { id: 'disbursementApiUser', label: 'Disbursement API User (optional)', type: 'text', optional: true },
      { id: 'disbursementApiKey', label: 'Disbursement API Key (optional)', type: 'password', optional: true },
      { id: 'targetEnvironment', label: 'Target environment (default mtnuganda)', type: 'text', optional: true },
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

export const CUSTOM_GATEWAY_TEMPLATES: Array<{
  id: string;
  label: string;
  description: string;
  draft: Omit<CreateCustomGatewayInput, 'id' | 'name' | 'description'>;
}> = [
  {
    id: 'hosted-bearer',
    label: 'Hosted Redirect (Bearer API)',
    description: 'For providers returning a hosted checkout URL using a Bearer secret key.',
    draft: {
      checkoutMode: 'redirect',
      phoneRequired: false,
      networks: 'none',
      fields: [
        { id: 'secretKey', label: 'Secret API key', type: 'password', optional: false },
        { id: 'publicKey', label: 'Public key (optional)', type: 'text', optional: true },
        { id: 'mode', label: 'Environment', type: 'environment', optional: false },
      ],
      customConfig: {
        initializeUrl: 'https://api.yourprovider.com/v1/payments',
        statusUrl: 'https://api.yourprovider.com/v1/payments/{{reference}}',
        healthUrl: '',
        statusMethod: 'GET',
        authScheme: 'bearer',
        authHeaderName: '',
        credentialField: 'secretKey',
        secondaryCredentialField: 'publicKey',
        redirectUrlPath: 'data.checkout_url',
        referencePath: 'data.reference',
        statusPath: 'data.status',
        successValues: 'completed,success,successful,paid',
        amountPath: 'data.amount',
        currencyPath: 'data.currency',
      },
    },
  },
  {
    id: 'momo-push',
    label: 'Mobile Money Push (API Key)',
    description: 'For MTN / Airtel push APIs that prompt the customer phone directly.',
    draft: {
      checkoutMode: 'push',
      phoneRequired: true,
      networks: 'mtn-airtel',
      fields: [
        { id: 'apiKey', label: 'API key', type: 'password', optional: false },
        { id: 'accountNo', label: 'Account / Merchant ID', type: 'text', optional: false },
        { id: 'mode', label: 'Environment', type: 'environment', optional: false },
      ],
      customConfig: {
        initializeUrl: 'https://api.yourprovider.com/v1/collect',
        statusUrl: 'https://api.yourprovider.com/v1/transactions/{{reference}}',
        healthUrl: '',
        statusMethod: 'GET',
        authScheme: 'bearer',
        authHeaderName: '',
        credentialField: 'apiKey',
        secondaryCredentialField: 'accountNo',
        redirectUrlPath: '',
        referencePath: 'data.reference',
        statusPath: 'data.status',
        successValues: 'completed,success,successful,paid,ts',
        amountPath: 'data.amount',
        currencyPath: 'data.currency',
      },
    },
  },
  {
    id: 'basic-auth',
    label: 'Basic Auth API',
    description: 'For providers authenticating with API Key + Secret via HTTP Basic auth.',
    draft: {
      checkoutMode: 'redirect',
      phoneRequired: false,
      networks: 'none',
      fields: [
        { id: 'apiKey', label: 'API key / Username', type: 'text', optional: false },
        { id: 'apiSecret', label: 'API secret / Password', type: 'password', optional: false },
        { id: 'mode', label: 'Environment', type: 'environment', optional: false },
      ],
      customConfig: {
        initializeUrl: 'https://api.yourprovider.com/v1/checkout',
        statusUrl: 'https://api.yourprovider.com/v1/status/{{reference}}',
        healthUrl: '',
        statusMethod: 'GET',
        authScheme: 'basic',
        authHeaderName: '',
        credentialField: 'apiKey',
        secondaryCredentialField: 'apiSecret',
        redirectUrlPath: 'checkout_url',
        referencePath: 'reference',
        statusPath: 'status',
        successValues: 'completed,success,successful,paid',
        amountPath: 'amount',
        currencyPath: 'currency',
      },
    },
  },
];
