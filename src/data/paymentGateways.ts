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

export interface PaymentGatewayDefinition {
  id: string;
  name: string;
  description: string;
  kind: 'preset';
  presetProvider: PresetProviderId;
  checkoutMode: 'redirect' | 'push';
  phoneRequired: boolean;
  networks: 'none';
  fields: GatewayFieldDefinition[];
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
    networks: 'none' as const,
    fields: gateway.fields.map((field) => ({
      id: field.id,
      label: field.label,
      type: field.type,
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

export function isPresetProviderId(value: string): value is PresetProviderId {
  return PAYMENT_GATEWAYS.some((gateway) => gateway.id === value);
}

export function getPaymentGateway(
  id: string,
  _customGateways?: PaymentGatewayDefinition[]
): PaymentGatewayDefinition | undefined {
  return BUILTIN_GATEWAY_DEFINITIONS.find((gateway) => gateway.id === id);
}
