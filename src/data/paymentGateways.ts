export const PAYMENT_GATEWAYS = [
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

export type PaymentGatewayId = (typeof PAYMENT_GATEWAYS)[number]['id'];
export type PaymentGatewayFieldId = (typeof PAYMENT_GATEWAYS)[number]['fields'][number]['id'];
export type PaymentGatewayCredentials = Record<string, string>;

export interface PaymentGatewayStatus {
  activeGateway: PaymentGatewayId | null;
  configured: Partial<Record<PaymentGatewayId, boolean>>;
}

export interface ActivePaymentGateway {
  id: PaymentGatewayId;
  name: string;
  checkoutMode: 'redirect' | 'push';
  phoneRequired: boolean;
  networks: Array<{ id: 'mtn' | 'airtel'; label: string }>;
}

export function getPaymentGateway(id: string) {
  return PAYMENT_GATEWAYS.find((gateway) => gateway.id === id);
}
