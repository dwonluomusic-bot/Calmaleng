import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  BUILTIN_GATEWAY_DEFINITIONS,
  DEFAULT_CUSTOM_GATEWAY_CONFIG,
  getPaymentGateway,
  isPresetProviderId,
  sanitizeGatewayId,
  type CustomGatewayConfig,
  type GatewayFieldDefinition,
  type PaymentGatewayCredentials,
  type PaymentGatewayDefinition,
  type PaymentGatewayId,
  type PresetProviderId,
} from './src/data/paymentGateways.ts';

export interface GatewayCredentialStore {
  activeGateway: PaymentGatewayId | null;
  credentials: Record<string, PaymentGatewayCredentials>;
  validatedAt: Record<string, string>;
  gateways: PaymentGatewayDefinition[];
}

export interface EncryptedSecretEnvelope {
  id: string;
  algorithm: 'aes-256-gcm';
  iv: string;
  tag: string;
  data: string;
}

export interface SignedPaymentOrder {
  version: 1;
  provider: PaymentGatewayId;
  uid: string;
  planId: string;
  planLabel: string;
  accessType?: string;
  durationMinutes?: number;
  amountUgx: number;
  currency?: string;
  movieId?: string;
  movieTitle?: string;
  reference: string;
  providerReference?: string;
  issuedAt: number;
}

export interface GatewayPaymentInput {
  provider: PaymentGatewayId;
  gateway?: PaymentGatewayDefinition;
  credentials: PaymentGatewayCredentials;
  amountUgx: number;
  currency?: string;
  description?: string;
  email: string;
  displayName: string;
  customerId?: string;
  phone?: string;
  network?: 'mtn' | 'airtel';
  reference: string;
  callbackUrl: string;
  ipnUrl: string;
}

export function normalizePaymentAmount(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error('Enter a valid payment amount greater than 0.');
  }
  const rounded = Math.round(num * 100) / 100;
  if (rounded <= 0) {
    throw new Error('Payment amount must be at least 0.01.');
  }
  return rounded;
}

export function normalizePaymentCurrency(raw: unknown): string {
  const cleaned = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  return /^[A-Z]{3}$/.test(cleaned) ? cleaned : 'UGX';
}

export interface GatewayPaymentStart {
  providerReference: string;
  redirectUrl?: string;
  mode: 'redirect' | 'push';
}

export interface SplitPaymentProgress {
  currentPart: number;
  totalParts: number;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  trancheAmount: number;
  maxTrancheAmount: number;
  completedPaymentIds: string[];
}

export interface SignedSplitPaymentSession {
  version: 1;
  kind: 'split';
  uid: string;
  provider: PaymentGatewayId;
  planId: string;
  planLabel: string;
  accessType?: string;
  durationMinutes?: number;
  totalAmount: number;
  paidAmount: number;
  maxTrancheAmount: number;
  currency: string;
  note?: string;
  movieId?: string;
  movieTitle?: string;
  completedPaymentIds: string[];
  issuedAt: number;
}

export interface GatewayPaymentStatus {
  verified: boolean;
  status: string;
  amount: number | null;
  currency: string | null;
  reference: string | null;
}

export class GatewayAmountLimitError extends Error {
  readonly provider: string;
  constructor(provider: string, message: string) {
    super(message);
    this.name = 'GatewayAmountLimitError';
    this.provider = provider;
  }
}

export function isGatewayAmountLimitError(error: unknown): boolean {
  if (error instanceof GatewayAmountLimitError) return true;
  if (!(error instanceof Error)) return false;
  return /exceed(?:s|ed)?\s+(?:the\s+)?(?:transaction\s+|single\s+)?limit|amount[_\s-]*(?:exceeds|above|over)[_\s-]*limit|limit[_\s-]*exceeded|maximum\s+(?:transaction\s+)?amount/i.test(
    error.message
  );
}

const GATEWAY_ROW_PROVIDER = 'pesapal';
const GATEWAY_AAD = Buffer.from('payment-gateway:pesapal:v1');
const GATEWAY_HKDF_INFO = 'calmaleng-pesapal-credentials-v1';
const GATEWAY_SECRET_AAD = Buffer.from('payment-gateway-secret:v1');
let cachedPesapalIpn: { url: string; base: string; id: string } | null = null;

const GATEWAY_FIELDS: Record<PresetProviderId, string[]> = {
  nardopay: ['apiKey'],
  pesapal: ['consumerKey', 'consumerSecret'],
  flutterwave: ['secretKey'],
  mtn: ['subscriptionKey', 'apiUserId', 'apiKey'],
  airtel: ['clientId', 'clientSecret'],
  relworx: ['accountNo', 'apiKey'],
  pawapay: ['apiToken'],
};

const VAULT_DIR = process.env.VERCEL
  ? path.join('/tmp', 'calmaleng-data')
  : path.resolve(process.cwd(), '.data');
const VAULT_FILE = path.join(VAULT_DIR, 'gateway-secrets.enc.json');
const VAULT_KEY_FILE = path.join(VAULT_DIR, '.gateway-key');

let cachedVaultMasterSecret: Buffer | null = null;

function getSupabaseServiceConfig(): { url: string; key: string } | null {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '').trim();
  if (!url || !key) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost') return null;
    return { url: parsed.origin, key };
  } catch {
    return null;
  }
}

function getLocalVaultMasterSecret(): Buffer {
  const envKey = (process.env.GATEWAY_SECRETS_KEY || '').trim();
  if (envKey) {
    return Buffer.from(envKey, 'utf8');
  }
  if (cachedVaultMasterSecret) {
    return cachedVaultMasterSecret;
  }
  fs.mkdirSync(VAULT_DIR, { recursive: true });
  try {
    if (fs.existsSync(VAULT_KEY_FILE)) {
      const existing = fs.readFileSync(VAULT_KEY_FILE, 'utf8').trim();
      if (existing.length >= 32) {
        cachedVaultMasterSecret = Buffer.from(existing, 'utf8');
        return cachedVaultMasterSecret;
      }
    }
  } catch {
    // Regenerate below if unreadable
  }
  const generated = crypto.randomBytes(32).toString('hex');
  try {
    fs.writeFileSync(VAULT_KEY_FILE, generated, { mode: 0o600 });
  } catch {
    // Keep in-memory fallback when filesystem is read-only
  }
  cachedVaultMasterSecret = Buffer.from(generated, 'utf8');
  return cachedVaultMasterSecret;
}

function getOrderSigningKey(): Buffer {
  const config = getSupabaseServiceConfig();
  const baseSecret = config ? Buffer.from(config.key) : getLocalVaultMasterSecret();
  return Buffer.from(crypto.hkdfSync('sha256', baseSecret, 'calmaleng-payment-order-v1', 'hmac-sha256', 32));
}

function encryptionKey(): Buffer {
  const config = getSupabaseServiceConfig();
  const baseSecret = config ? Buffer.from(config.key) : getLocalVaultMasterSecret();
  return Buffer.from(crypto.hkdfSync('sha256', baseSecret, GATEWAY_HKDF_INFO, 'aes-256-gcm', 32));
}

function encryptStore(store: GatewayCredentialStore): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(GATEWAY_AAD);
  const data = Buffer.concat([cipher.update(JSON.stringify(store), 'utf8'), cipher.final()]);
  return JSON.stringify({
    version: 1,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
  });
}

function normalizeStore(parsed: Partial<GatewayCredentialStore> & { consumerKey?: string; consumerSecret?: string }): GatewayCredentialStore {
  if (parsed.credentials && typeof parsed.credentials === 'object') {
    const credentials = { ...parsed.credentials };
    const validatedAt = { ...(parsed.validatedAt ?? {}) };
    return {
      activeGateway: parsed.activeGateway ?? null,
      credentials,
      validatedAt,
      gateways: Array.isArray(parsed.gateways) ? parsed.gateways : [],
    };
  }
  if (parsed.consumerKey && parsed.consumerSecret) {
    return {
      activeGateway: null,
      credentials: {
        pesapal: { consumerKey: parsed.consumerKey, consumerSecret: parsed.consumerSecret, mode: 'live' },
      },
      validatedAt: {},
      gateways: [],
    };
  }
  return { activeGateway: null, credentials: {}, validatedAt: {}, gateways: [] };
}

function decryptStore(payload: string): GatewayCredentialStore {
  const wrapped = JSON.parse(payload) as { version?: number; iv?: string; tag?: string; data?: string };
  if (wrapped.version !== 1 || !wrapped.iv || !wrapped.tag || !wrapped.data) {
    throw new Error('Stored payment credentials have an unsupported format.');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(wrapped.iv, 'base64'));
  decipher.setAAD(GATEWAY_AAD);
  decipher.setAuthTag(Buffer.from(wrapped.tag, 'base64'));
  const plain = Buffer.concat([decipher.update(Buffer.from(wrapped.data, 'base64')), decipher.final()]).toString('utf8');
  return normalizeStore(JSON.parse(plain) as Partial<GatewayCredentialStore> & { consumerKey?: string; consumerSecret?: string });
}

export function encryptGatewaySecretEnvelope(
  gatewayId: string,
  credentials: PaymentGatewayCredentials
): EncryptedSecretEnvelope {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(GATEWAY_SECRET_AAD);
  const data = Buffer.concat([cipher.update(JSON.stringify(credentials), 'utf8'), cipher.final()]);
  return {
    id: gatewayId,
    algorithm: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
  };
}

export function decryptGatewaySecretEnvelope(
  envelope: EncryptedSecretEnvelope
): PaymentGatewayCredentials | null {
  try {
    if (envelope.algorithm !== 'aes-256-gcm' || !envelope.iv || !envelope.tag || !envelope.data) {
      return null;
    }
    const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(envelope.iv, 'base64'));
    decipher.setAAD(GATEWAY_SECRET_AAD);
    decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(envelope.data, 'base64')),
      decipher.final(),
    ]).toString('utf8');
    const parsed = JSON.parse(plain) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return Object.fromEntries(
      Object.entries(parsed).filter(([, value]) => typeof value === 'string')
    ) as PaymentGatewayCredentials;
  } catch {
    return null;
  }
}

let memoryStoreFallback: GatewayCredentialStore = {
  activeGateway: null,
  credentials: {},
  validatedAt: {},
  gateways: [],
};

export async function readGatewayStore(): Promise<GatewayCredentialStore> {
  const config = getSupabaseServiceConfig();
  if (!config) {
    try {
      if (fs.existsSync(VAULT_FILE)) {
        const raw = fs.readFileSync(VAULT_FILE, 'utf8');
        if (raw.trim()) {
          const decrypted = decryptStore(raw);
          memoryStoreFallback = decrypted;
          return {
            activeGateway: decrypted.activeGateway,
            credentials: { ...decrypted.credentials },
            validatedAt: { ...decrypted.validatedAt },
            gateways: [...decrypted.gateways],
          };
        }
      }
    } catch {
      // Fall back to in-memory cache if local vault cannot be decrypted
    }
    return {
      activeGateway: memoryStoreFallback.activeGateway,
      credentials: { ...memoryStoreFallback.credentials },
      validatedAt: { ...memoryStoreFallback.validatedAt },
      gateways: [...memoryStoreFallback.gateways],
    };
  }

  const url = new URL('/rest/v1/payment_gateway_secrets', config.url);
  url.searchParams.set('provider', `eq.${GATEWAY_ROW_PROVIDER}`);
  url.searchParams.set('select', 'encrypted_credentials');
  url.searchParams.set('limit', '1');
  const response = await fetch(url, {
    headers: { apikey: config.key, Authorization: `Bearer ${config.key}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error('Unable to read secure payment settings.');
  const rows = (await response.json()) as Array<{ encrypted_credentials?: string }>;
  const payload = rows[0]?.encrypted_credentials;
  return payload ? decryptStore(payload) : { activeGateway: null, credentials: {}, validatedAt: {}, gateways: [] };
}

export async function writeGatewayStore(store: GatewayCredentialStore, updatedBy: string): Promise<void> {
  const normalized: GatewayCredentialStore = {
    activeGateway: store.activeGateway ?? null,
    credentials: { ...store.credentials },
    validatedAt: { ...store.validatedAt },
    gateways: Array.isArray(store.gateways) ? [...store.gateways] : [],
  };
  const config = getSupabaseServiceConfig();
  if (!config) {
    memoryStoreFallback = normalized;
    try {
      fs.mkdirSync(VAULT_DIR, { recursive: true });
      fs.writeFileSync(VAULT_FILE, encryptStore(normalized), { mode: 0o600 });
    } catch {
      // Memory store stays updated even on read-only serverless filesystems
    }
    return;
  }
  const url = new URL('/rest/v1/payment_gateway_secrets?on_conflict=provider', config.url);
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      apikey: config.key,
      Authorization: `Bearer ${config.key}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify({
      provider: GATEWAY_ROW_PROVIDER,
      encrypted_credentials: encryptStore(normalized),
      updated_by: updatedBy,
      updated_at: new Date().toISOString(),
    }),
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error('Unable to save gateway credentials securely.');
}

function isBlockedPrivateHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd')
  ) {
    return true;
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  }
  return !host.includes('.');
}

export function validateGatewayHttpsUrl(rawUrl: unknown, label: string): string {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new Error(`${label} is required.`);
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length > 500) {
    throw new Error(`${label} must be 500 characters or fewer.`);
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`${label} must be a valid https:// URL.`);
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || isBlockedPrivateHostname(parsed.hostname)) {
    throw new Error(`${label} must be a public https:// URL.`);
  }
  return parsed.toString();
}

export function sanitizeGatewayDefinitionInput(
  raw: unknown,
  existingId?: string
): PaymentGatewayDefinition {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Gateway definition is required.');
  }
  const input = raw as Record<string, unknown>;
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 80) : '';
  if (!name) throw new Error('Enter a display name for this payment gateway.');
  const description = typeof input.description === 'string' ? input.description.trim().slice(0, 240) : '';
  const kind = input.kind === 'custom' ? 'custom' : 'preset';
  const id = existingId || sanitizeGatewayId(typeof input.id === 'string' && input.id.trim() ? input.id : name);
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
    throw new Error('Gateway ID may only contain letters, numbers, hyphens, and underscores.');
  }

  if (kind === 'preset') {
    const presetRaw = String(input.presetProvider || '').trim();
    if (!isPresetProviderId(presetRaw)) {
      throw new Error('Choose a valid preset payment provider.');
    }
    const basePreset = getPaymentGateway(presetRaw)!;
    return {
      id,
      name,
      description: description || basePreset.description,
      kind: 'preset',
      presetProvider: presetRaw,
      checkoutMode: basePreset.checkoutMode,
      phoneRequired: basePreset.phoneRequired,
      networks: basePreset.networks,
      fields: basePreset.fields.map((field) => ({ ...field })),
      isBuiltIn: BUILTIN_GATEWAY_DEFINITIONS.some((item) => item.id === id),
    };
  }

  const checkoutMode = input.checkoutMode === 'push' ? 'push' : 'redirect';
  const phoneRequired = Boolean(input.phoneRequired);
  const networks = input.networks === 'mtn-airtel' ? 'mtn-airtel' : 'none';

  const rawFields = Array.isArray(input.fields) ? input.fields : [];
  const seenFieldIds = new Set<string>();
  const fields: GatewayFieldDefinition[] = [];
  for (const item of rawFields.slice(0, 8)) {
    if (!item || typeof item !== 'object') continue;
    const f = item as Record<string, unknown>;
    const rawKey = typeof f.id === 'string' ? f.id.trim() : '';
    const fieldId = rawKey.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 48);
    const label = typeof f.label === 'string' ? f.label.trim().slice(0, 64) : '';
    const type = f.type === 'text' || f.type === 'environment' ? f.type : 'password';
    if (!fieldId || !label || seenFieldIds.has(fieldId)) continue;
    seenFieldIds.add(fieldId);
    fields.push({ id: fieldId, label, type });
  }
  if (fields.length === 0) {
    fields.push({ id: 'apiKey', label: 'API key', type: 'password' });
  }

  const rawCustom = (input.customConfig && typeof input.customConfig === 'object' ? input.customConfig : {}) as Record<string, unknown>;
  const initializeUrl = validateGatewayHttpsUrl(rawCustom.initializeUrl, 'Initialize payment endpoint URL');
  const statusUrl = validateGatewayHttpsUrl(rawCustom.statusUrl, 'Payment status endpoint URL');
  const healthUrlRaw = typeof rawCustom.healthUrl === 'string' ? rawCustom.healthUrl.trim() : '';
  const healthUrl = healthUrlRaw ? validateGatewayHttpsUrl(healthUrlRaw, 'Credential check endpoint URL') : '';
  const statusMethod = rawCustom.statusMethod === 'POST' ? 'POST' : 'GET';
  const authScheme =
    rawCustom.authScheme === 'x-api-key' ||
    rawCustom.authScheme === 'basic' ||
    rawCustom.authScheme === 'custom-header'
      ? rawCustom.authScheme
      : 'bearer';
  const authHeaderName =
    typeof rawCustom.authHeaderName === 'string' ? rawCustom.authHeaderName.trim().slice(0, 64) : '';
  if (authScheme === 'custom-header' && !/^[a-zA-Z0-9-]+$/.test(authHeaderName)) {
    throw new Error('Enter a valid HTTP header name (letters, numbers, and hyphens only).');
  }
  const credentialFieldRaw =
    typeof rawCustom.credentialField === 'string' ? rawCustom.credentialField.trim() : '';
  const credentialField = fields.some((field) => field.id === credentialFieldRaw)
    ? credentialFieldRaw
    : fields[0].id;
  const secondaryRaw =
    typeof rawCustom.secondaryCredentialField === 'string' ? rawCustom.secondaryCredentialField.trim() : '';
  const secondaryCredentialField = fields.some((field) => field.id === secondaryRaw) ? secondaryRaw : '';

  const strPath = (val: unknown, fallback: string) =>
    typeof val === 'string' ? val.trim().slice(0, 120) : fallback;

  const customConfig: CustomGatewayConfig = {
    initializeUrl,
    statusUrl,
    healthUrl,
    statusMethod,
    authScheme,
    authHeaderName: authScheme === 'custom-header' ? authHeaderName : '',
    credentialField,
    secondaryCredentialField,
    redirectUrlPath: strPath(rawCustom.redirectUrlPath, DEFAULT_CUSTOM_GATEWAY_CONFIG.redirectUrlPath),
    referencePath: strPath(rawCustom.referencePath, DEFAULT_CUSTOM_GATEWAY_CONFIG.referencePath),
    statusPath: strPath(rawCustom.statusPath, DEFAULT_CUSTOM_GATEWAY_CONFIG.statusPath),
    successValues:
      strPath(rawCustom.successValues, DEFAULT_CUSTOM_GATEWAY_CONFIG.successValues) ||
      DEFAULT_CUSTOM_GATEWAY_CONFIG.successValues,
    amountPath: strPath(rawCustom.amountPath, DEFAULT_CUSTOM_GATEWAY_CONFIG.amountPath),
    currencyPath: strPath(rawCustom.currencyPath, DEFAULT_CUSTOM_GATEWAY_CONFIG.currencyPath),
  };

  return {
    id,
    name,
    description: description || `${checkoutMode === 'redirect' ? 'Hosted' : 'Mobile-money'} custom payment API.`,
    kind: 'custom',
    presetProvider: 'custom',
    checkoutMode,
    phoneRequired,
    networks,
    fields,
    customConfig,
    isBuiltIn: false,
  };
}

function getAllGatewayDefinitions(extraGateways?: PaymentGatewayDefinition[]): PaymentGatewayDefinition[] {
  const merged = new Map<string, PaymentGatewayDefinition>();
  for (const gateway of BUILTIN_GATEWAY_DEFINITIONS) {
    merged.set(gateway.id, gateway);
  }
  for (const gateway of extraGateways || []) {
    merged.set(gateway.id, gateway);
  }
  return Array.from(merged.values());
}

export function hasConfiguredGatewayCredentials(store: GatewayCredentialStore): boolean {
  return Object.keys(store.credentials).some(
    (id) => Boolean(store.credentials[id] && store.validatedAt[id])
  );
}

export function isInitialGatewaySetupUnlocked(
  store: GatewayCredentialStore,
  firestoreActiveGatewayId?: string | null
): boolean {
  if (hasConfiguredGatewayCredentials(store)) return false;
  if (typeof firestoreActiveGatewayId === 'string' && firestoreActiveGatewayId.trim()) {
    return false;
  }
  return true;
}

export function resolveGatewayDefinition(
  providerId: string,
  extraGateways?: PaymentGatewayDefinition[]
): PaymentGatewayDefinition | undefined {
  return getAllGatewayDefinitions(extraGateways).find((gateway) => gateway.id === providerId);
}

export function sanitizeNardopayApiKey(raw?: string): string {
  return (raw || '')
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/^Bearer\s+/i, '')
    .trim();
}

export function normalizeGatewayCredentials(
  credentials: PaymentGatewayCredentials,
  gatewayDef?: PaymentGatewayDefinition
): PaymentGatewayCredentials {
  const normalized: PaymentGatewayCredentials = {};
  for (const [key, value] of Object.entries(credentials)) {
    if (typeof value === 'string') {
      normalized[key] = value.trim();
    }
  }
  const isNardopay =
    gatewayDef?.id === 'nardopay' ||
    (gatewayDef?.kind === 'preset' && gatewayDef.presetProvider === 'nardopay');
  if (isNardopay || (typeof normalized.apiKey === 'string' && /^["'`]?Bearer\s+np_/i.test(normalized.apiKey))) {
    if (typeof normalized.apiKey === 'string') {
      normalized.apiKey = sanitizeNardopayApiKey(normalized.apiKey);
    }
    if (typeof normalized.webhookSecret === 'string') {
      normalized.webhookSecret = normalized.webhookSecret
        .trim()
        .replace(/^["'`]+|["'`]+$/g, '')
        .trim();
    }
  }
  const hasEnvField = gatewayDef?.fields.some((field) => field.type === 'environment');
  if (hasEnvField && !normalized.mode) {
    normalized.mode = 'live';
  }
  return normalized;
}

function validateCredentials(
  provider: PaymentGatewayId,
  credentials: PaymentGatewayCredentials,
  gatewayDef?: PaymentGatewayDefinition
): void {
  for (const [key, value] of Object.entries(credentials)) {
    if (typeof value !== 'string') throw new Error('Credential values must be text.');
    if (value.length > 2048) throw new Error(`Credential field ${key} is too long.`);
  }
  const resolved = gatewayDef || resolveGatewayDefinition(provider);
  const requiredFields =
    resolved && resolved.kind === 'custom'
      ? resolved.fields.filter((field) => field.type !== 'environment').map((field) => field.id)
      : resolved && resolved.kind === 'preset' && isPresetProviderId(resolved.presetProvider)
      ? GATEWAY_FIELDS[resolved.presetProvider]
      : isPresetProviderId(provider)
      ? GATEWAY_FIELDS[provider]
      : [];

  const missing = requiredFields.filter((field) => !credentials[field]?.trim());
  if (missing.length) throw new Error('Complete every required credential field.');
  if (credentials.mode && !['live', 'sandbox'].includes(credentials.mode)) {
    throw new Error('Choose either live or sandbox mode.');
  }
}

function safeCheckoutRedirect(provider: PaymentGatewayId, rawUrl: unknown, gatewayDef?: PaymentGatewayDefinition): string {
  if (typeof rawUrl !== 'string') throw new Error(`${provider} did not return a checkout URL.`);
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`${provider} returned an invalid checkout URL.`);
  }
  const host = parsed.hostname.toLowerCase();
  const preset = gatewayDef?.kind === 'preset' ? gatewayDef.presetProvider : provider;
  const allowed =
    preset === 'nardopay'
      ? host === 'nardopay.com' || host.endsWith('.nardopay.com')
      : preset === 'pesapal'
      ? host === 'pesapal.com' || host.endsWith('.pesapal.com')
      : preset === 'flutterwave'
      ? host === 'flutterwave.com' || host.endsWith('.flutterwave.com')
      : gatewayDef?.kind === 'custom' && !isBlockedPrivateHostname(host);
  if (parsed.protocol !== 'https:' || !allowed || parsed.username || parsed.password) {
    throw new Error(`${provider} returned an unsafe checkout URL.`);
  }
  return parsed.toString();
}

function gatewayBase(provider: PresetProviderId, mode: string | undefined): string {
  const sandbox = mode === 'sandbox';
  if (provider === 'nardopay') {
    return (
      process.env.NARDOPAY_BASE_URL ||
      'https://mczqwqsvumfsneoknlep.supabase.co/functions/v1'
    ).replace(/\/+$/, '');
  }
  if (provider === 'pesapal') return sandbox ? 'https://cybqa.pesapal.com/pesapalv3' : 'https://pay.pesapal.com/v3';
  if (provider === 'flutterwave') return 'https://api.flutterwave.com';
  if (provider === 'mtn') return sandbox ? 'https://sandbox.momodeveloper.mtn.com' : 'https://proxy.momoapi.mtn.com';
  if (provider === 'airtel') return sandbox ? 'https://openapiuat.airtel.africa' : 'https://openapi.airtel.africa';
  if (provider === 'pawapay') return sandbox ? 'https://api.sandbox.pawapay.io' : 'https://api.pawapay.io';
  return 'https://payments.relworx.com';
}

async function jsonRequest(url: string, init: RequestInit): Promise<{ response: Response; data: Record<string, any> }> {
  const response = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(12000) });
  const text = await response.text();
  let data: Record<string, any> = {};
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      data = parsed as Record<string, any>;
    }
  } catch {
    const trimmed = text.trim();
    if (!response.ok && trimmed) {
      data = { _rawErrorText: trimmed.slice(0, 240) };
    }
  }
  return { response, data };
}

function readDotPath(obj: unknown, dotPath: string): unknown {
  if (!dotPath.trim()) return undefined;
  const parts = dotPath.split('.').map((part) => part.trim()).filter(Boolean);
  let cur: unknown = obj;
  for (const part of parts) {
    if (!cur || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function buildCustomAuthHeaders(
  config: CustomGatewayConfig,
  credentials: PaymentGatewayCredentials
): Record<string, string> {
  const primary = credentials[config.credentialField] || '';
  const secondary = config.secondaryCredentialField ? credentials[config.secondaryCredentialField] || '' : '';
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (config.authScheme === 'bearer') {
    headers.Authorization = `Bearer ${primary}`;
  } else if (config.authScheme === 'x-api-key') {
    headers['X-API-Key'] = primary;
  } else if (config.authScheme === 'basic') {
    headers.Authorization = `Basic ${Buffer.from(`${primary}:${secondary}`).toString('base64')}`;
  } else if (config.authScheme === 'custom-header' && config.authHeaderName) {
    headers[config.authHeaderName] = primary;
  }
  return headers;
}

function providerError(provider: string, status: number, data: Record<string, any>): Error {
  const code = data.error?.code || data.code || data.error_code;
  if (provider === 'pesapal' && code === 'invalid_consumer_key_or_secret_provided') {
    return new Error('Pesapal rejected the consumer key or secret. Confirm both keys belong to the selected live or sandbox account.');
  }
  const errorArrayMessage = Array.isArray(data.errors)
    ? data.errors
        .map((item) =>
          typeof item === 'string'
            ? item
            : item && typeof item === 'object' && typeof item.message === 'string'
            ? item.message
            : ''
        )
        .filter(Boolean)
        .join('; ')
    : '';
  const rawErrorString = typeof data.error === 'string' ? data.error.trim() : '';
  const rawMessageString = typeof data.message === 'string' ? data.message.trim() : '';
  const combinedErrorAndMessage =
    rawErrorString &&
    rawMessageString &&
    rawErrorString !== rawMessageString &&
    /^[A-Z0-9_:-]+$/.test(rawErrorString)
      ? `${rawErrorString} (${rawMessageString})`
      : '';
  const message =
    data.error?.message ||
    combinedErrorAndMessage ||
    rawErrorString ||
    rawMessageString ||
    data.error_description ||
    data.details ||
    errorArrayMessage ||
    (typeof data._rawErrorText === 'string' ? data._rawErrorText : '');
  const safeMessage = message ? String(message).replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  const formatted = safeMessage
    ? `${provider} request failed (HTTP ${status}): ${safeMessage}`
    : `${provider} request failed (HTTP ${status}${code ? `; ${code}` : ''}).`;
  const combined = `${String(code || '')} ${safeMessage}`;
  if (
    /exceed(?:s|ed)?\s+(?:the\s+)?(?:transaction\s+|single\s+)?limit|amount[_\s-]*(?:exceeds|above|over)[_\s-]*limit|limit[_\s-]*exceeded|maximum\s+(?:transaction\s+)?amount/i.test(
      combined
    )
  ) {
    return new GatewayAmountLimitError(provider, formatted);
  }
  return new Error(formatted);
}

async function airtelAccessToken(credentials: PaymentGatewayCredentials): Promise<string> {
  const base = gatewayBase('airtel', credentials.mode);
  const { response, data } = await jsonRequest(`${base}/auth/oauth2/token`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      grant_type: 'client_credentials',
    }),
  });
  if (!response.ok || !data.access_token) throw providerError('airtel', response.status, data);
  return String(data.access_token);
}

async function mtnAccessToken(credentials: PaymentGatewayCredentials): Promise<string> {
  const base = gatewayBase('mtn', credentials.mode);
  const basic = Buffer.from(`${credentials.apiUserId}:${credentials.apiKey}`).toString('base64');
  const targetEnv =
    credentials.targetEnvironment?.trim() ||
    (credentials.mode === 'sandbox' ? 'sandbox' : 'mtnuganda');
  const { response, data } = await jsonRequest(`${base}/collection/token/`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      Accept: 'application/json',
      'Ocp-Apim-Subscription-Key': credentials.subscriptionKey,
      'X-Target-Environment': targetEnv,
    },
  });
  if (!response.ok || !data.access_token) throw providerError('mtn', response.status, data);
  return String(data.access_token);
}

async function pesapalAccessToken(credentials: PaymentGatewayCredentials): Promise<string> {
  const base = gatewayBase('pesapal', credentials.mode);
  const { response, data } = await jsonRequest(`${base}/api/Auth/RequestToken`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ consumer_key: credentials.consumerKey, consumer_secret: credentials.consumerSecret }),
  });
  if (!response.ok || !data.token) throw providerError('pesapal', response.status, data);
  return String(data.token);
}

export function detectNardopayKeyModeHint(apiKey?: string): 'live' | 'test' | 'custom' | null {
  const trimmed = (apiKey || '').trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('np_live_')) return 'live';
  if (trimmed.startsWith('np_test_')) return 'test';
  return 'custom';
}

export async function probeGatewayCredentials(
  provider: PaymentGatewayId,
  credentials: PaymentGatewayCredentials,
  gatewayDef?: PaymentGatewayDefinition
): Promise<{
  latencyMs: number;
  keyModeHint: 'live' | 'test' | 'custom' | null;
}> {
  const resolved = gatewayDef || resolveGatewayDefinition(provider);
  const isNardopay =
    provider === 'nardopay' ||
    (resolved?.kind === 'preset' && resolved.presetProvider === 'nardopay');
  const cleanCredentials = normalizeGatewayCredentials(credentials, resolved);
  const startedAt = Date.now();
  await testGatewayCredentials(provider, cleanCredentials, resolved);
  const latencyMs = Math.max(1, Date.now() - startedAt);
  return {
    latencyMs,
    keyModeHint: isNardopay ? detectNardopayKeyModeHint(cleanCredentials.apiKey) : null,
  };
}

export async function testGatewayCredentials(
  provider: PaymentGatewayId,
  credentials: PaymentGatewayCredentials,
  gatewayDef?: PaymentGatewayDefinition
): Promise<void> {
  const resolved = gatewayDef || resolveGatewayDefinition(provider);
  const cleanCredentials = normalizeGatewayCredentials(credentials, resolved);
  validateCredentials(provider, cleanCredentials, resolved);

  if (resolved?.kind === 'custom' && resolved.customConfig) {
    const cfg = resolved.customConfig;
    validateGatewayHttpsUrl(cfg.initializeUrl, 'Initialize payment endpoint URL');
    validateGatewayHttpsUrl(cfg.statusUrl, 'Payment status endpoint URL');
    const authHeaders = buildCustomAuthHeaders(cfg, cleanCredentials);
    if (cfg.healthUrl) {
      const safeHealth = validateGatewayHttpsUrl(cfg.healthUrl, 'Credential check endpoint URL');
      const { response, data } = await jsonRequest(safeHealth, {
        method: 'GET',
        headers: authHeaders,
      });
      if (response.status === 401 || response.status === 403 || response.status >= 500 || !response.ok) {
        throw providerError(resolved.name, response.status, data);
      }
      return;
    }

    if (cfg.statusMethod === 'GET') {
      const probeRef = `check-${crypto.randomUUID()}`;
      const probeUrl = validateGatewayHttpsUrl(
        cfg.statusUrl
          .replace(/\{reference\}/gi, encodeURIComponent(probeRef))
          .replace(/\{providerReference\}/gi, encodeURIComponent(probeRef)),
        'Payment status endpoint URL'
      );
      const { response, data } = await jsonRequest(probeUrl, {
        method: 'GET',
        headers: authHeaders,
      });
      if (response.status === 401 || response.status === 403 || response.status >= 500) {
        throw providerError(resolved.name, response.status, data);
      }
    }
    return;
  }

  const preset: PresetProviderId =
    resolved?.kind === 'preset' && isPresetProviderId(resolved.presetProvider)
      ? resolved.presetProvider
      : isPresetProviderId(provider)
      ? provider
      : (() => {
          throw new Error('Choose a supported payment gateway.');
        })();

  if (preset === 'nardopay') {
    const base = gatewayBase(preset, cleanCredentials.mode);
    const apiKey = sanitizeNardopayApiKey(cleanCredentials.apiKey);
    const probeRef = `cs_credential_check_${crypto.randomUUID()}`;
    const { response, data } = await jsonRequest(
      `${base}/create-checkout-session?id=${encodeURIComponent(probeRef)}`,
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: 'application/json',
        },
      }
    );
    const bodyCode = String(data.code || data.error?.code || '').toUpperCase();
    const bodyMessage = String(data.message || data.error?.message || data.error || '');
    const isMissingFunction =
      response.status === 404 &&
      (bodyCode === 'NOT_FOUND' || /function.*not found|requested function was not found/i.test(bodyMessage));
    if (
      response.status === 401 ||
      response.status === 403 ||
      response.status >= 500 ||
      isMissingFunction
    ) {
      throw providerError(preset, response.status, data);
    }
    return;
  }
  if (preset === 'pesapal') {
    await pesapalAccessToken(cleanCredentials);
    return;
  }
  if (preset === 'mtn') {
    await mtnAccessToken(cleanCredentials);
    return;
  }
  if (preset === 'airtel') {
    await airtelAccessToken(cleanCredentials);
    return;
  }
  if (preset === 'flutterwave') {
    const base = gatewayBase(preset, cleanCredentials.mode);
    const { response, data } = await jsonRequest(`${base}/v3/balances/UGX`, {
      headers: { Authorization: `Bearer ${cleanCredentials.secretKey}`, Accept: 'application/json' },
    });
    if (!response.ok || data.status !== 'success') throw providerError(preset, response.status, data);
    return;
  }
  if (preset === 'pawapay') {
    const base = gatewayBase(preset, cleanCredentials.mode);
    const { response, data } = await jsonRequest(`${base}/v2/wallet-balances`, {
      headers: { Authorization: `Bearer ${cleanCredentials.apiToken}`, Accept: 'application/json' },
    });
    if (!response.ok) throw providerError(preset, response.status, data);
    return;
  }
  const base = gatewayBase(preset, cleanCredentials.mode);
  const probeRef = `credential-check-${crypto.randomUUID()}`;
  const url = new URL('/api/mobile-money/check-request-status', base);
  url.searchParams.set('internal_reference', probeRef);
  url.searchParams.set('account_no', cleanCredentials.accountNo);
  const { response, data } = await jsonRequest(url.toString(), {
    headers: { Authorization: `Bearer ${cleanCredentials.apiKey}`, Accept: 'application/json' },
  });
  if (response.status === 401 || response.status === 403) throw providerError(preset, response.status, data);
}

function mobileMsisdn(raw?: string): string {
  const digits = (raw || '').replace(/[^0-9]/g, '');
  const normalized = digits.startsWith('256') ? digits : digits.startsWith('0') ? `256${digits.slice(1)}` : `256${digits}`;
  if (!/^256[0-9]{9}$/.test(normalized)) throw new Error('Enter a valid Uganda mobile number, such as 0772 123 456.');
  return normalized;
}

function airtelLocalMsisdn(msisdn: string): string {
  return msisdn.slice(3);
}

async function registerPesapalIpn(token: string, ipnUrl: string, base: string): Promise<string> {
  if (cachedPesapalIpn?.url === ipnUrl && cachedPesapalIpn.base === base) return cachedPesapalIpn.id;
  const { response, data } = await jsonRequest(`${base}/api/URLSetup/RegisterIPN`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: ipnUrl, ipn_notification_type: 'POST' }),
  });
  if (!response.ok || !data.ipn_id) throw providerError('pesapal', response.status, data);
  cachedPesapalIpn = { url: ipnUrl, base, id: String(data.ipn_id) };
  return cachedPesapalIpn.id;
}

export async function startGatewayPayment(input: GatewayPaymentInput): Promise<GatewayPaymentStart> {
  const { provider, gateway, credentials, email, displayName, phone, reference, callbackUrl, ipnUrl } = input;
  const amountValue = normalizePaymentAmount(input.amountUgx);
  const currency = normalizePaymentCurrency(input.currency);
  const description = (input.description || `wanluomovies ${amountValue} ${currency} payment`)
    .trim()
    .slice(0, 100);
  const resolved = gateway || resolveGatewayDefinition(provider);

  if (resolved?.kind === 'custom' && resolved.customConfig) {
    const cfg = resolved.customConfig;
    const initUrl = validateGatewayHttpsUrl(cfg.initializeUrl, 'Initialize payment endpoint URL');
    const authHeaders = buildCustomAuthHeaders(cfg, credentials);
    const msisdn = resolved.phoneRequired ? mobileMsisdn(phone) : undefined;
    const { response, data } = await jsonRequest(initUrl, {
      method: 'POST',
      headers: {
        ...authHeaders,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        reference,
        amount: amountValue,
        currency,
        description,
        email,
        customerName: displayName,
        phone: msisdn,
        network: input.network,
        callbackUrl,
        ipnUrl,
      }),
    });
    if (!response.ok) throw providerError(resolved.name, response.status, data);
    const rawRef = readDotPath(data, cfg.referencePath);
    const providerReference = typeof rawRef === 'string' && rawRef.trim() ? rawRef.trim() : reference;
    if (resolved.checkoutMode === 'redirect') {
      const rawRedirect = readDotPath(data, cfg.redirectUrlPath);
      return {
        providerReference,
        redirectUrl: safeCheckoutRedirect(provider, rawRedirect, resolved),
        mode: 'redirect',
      };
    }
    return { providerReference, mode: 'push' };
  }

  const preset: PresetProviderId =
    resolved?.kind === 'preset' && isPresetProviderId(resolved.presetProvider)
      ? resolved.presetProvider
      : isPresetProviderId(provider)
      ? provider
      : (() => {
          throw new Error('The active payment gateway is unavailable.');
        })();

  const amount = String(amountValue);
  const mode = credentials.mode;

  const cleanPhoneNumber = (phone || '').trim().replace(/[^\d+]/g, '').slice(0, 20);

  if (preset === 'nardopay') {
    const base = gatewayBase(preset, mode);
    const apiKey = sanitizeNardopayApiKey(credentials.apiKey);
    const e164Phone = cleanPhoneNumber ? `+${mobileMsisdn(cleanPhoneNumber)}` : undefined;
    const mappedNetwork =
      input.network === 'mtn'
        ? 'MTN_MOMO'
        : input.network === 'airtel'
        ? 'AIRTEL_MONEY'
        : undefined;
    const checkoutEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((email || '').trim())
      ? email.trim()
      : 'guest@wanluomovies.com';
    const checkoutName = (displayName || '').trim() || 'Member User';
    const nardopayWebhookUrl = (() => {
      try {
        const parsed = new URL(ipnUrl);
        if (parsed.protocol === 'https:' && !isBlockedPrivateHostname(parsed.hostname)) {
          parsed.pathname = '/api/nardopay/webhook';
          parsed.search = '';
          return parsed.toString();
        }
      } catch {
        // Ignore invalid webhook URL in dev environments
      }
      return undefined;
    })();
    const metadataPayload = {
      reference,
      ...(e164Phone ? { phone: e164Phone } : {}),
      ...(mappedNetwork ? { network: mappedNetwork, payment_method: 'mobile_money' } : {}),
    };
    const { response, data } = await jsonRequest(`${base}/create-payment-link-api`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        link_type: 'payment',
        amount_mode: 'fixed',
        amount: amountValue,
        currency,
        product_name: description,
        title: description,
        description,
        redirect_url: callbackUrl,
        cancel_url: callbackUrl,
        ...(nardopayWebhookUrl ? { webhook_url: nardopayWebhookUrl } : {}),
        metadata: metadataPayload,
      }),
    });
    const inner = (data.data && typeof data.data === 'object' ? data.data : data) as Record<string, any>;
    const linkCode =
      inner.link_code ||
      data.link_code ||
      inner.id ||
      data.id ||
      inner.payment_link_id ||
      data.payment_link_id;
    const rawCheckoutUrl =
      inner.checkout_url ||
      data.checkout_url ||
      inner.url ||
      data.url ||
      (linkCode ? `https://nardopay.com/p/${encodeURIComponent(String(linkCode))}?pay=1` : undefined);
    const fallbackProviderRef = String(linkCode || inner.reference || data.reference || reference);
    if (!response.ok || !rawCheckoutUrl) {
      throw providerError(preset, response.status, data);
    }
    const safeFallbackUrl = safeCheckoutRedirect(preset, rawCheckoutUrl, resolved);

    if (linkCode) {
      try {
        const { response: sessionRes, data: sessionData } = await jsonRequest(
          `${base}/create-checkout-session`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${apiKey}`,
              Accept: 'application/json',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              link_code: String(linkCode),
              customer: {
                email: checkoutEmail,
                name: checkoutName,
                ...(e164Phone ? { phone: e164Phone } : {}),
              },
              client_reference_id: reference,
              ...(input.customerId ? { customer_id: input.customerId } : {}),
              metadata: metadataPayload,
              success_url: callbackUrl,
              cancel_url: callbackUrl,
            }),
          }
        );
        const sessionInner = (
          sessionData.data && typeof sessionData.data === 'object' ? sessionData.data : sessionData
        ) as Record<string, any>;
        const rawSessionUrl = sessionInner.url || sessionData.url || sessionInner.checkout_url || sessionData.checkout_url;
        const sessionId = sessionInner.id || sessionData.id;
        if (sessionRes.ok && rawSessionUrl) {
          return {
            providerReference: String(sessionId || fallbackProviderRef),
            redirectUrl: safeCheckoutRedirect(preset, rawSessionUrl, resolved),
            mode: 'redirect',
          };
        }
      } catch (sessionErr) {
        if (sessionErr instanceof Error && /unsafe checkout URL|invalid checkout URL/i.test(sessionErr.message)) {
          throw sessionErr;
        }
        // Fall back to direct payment link URL if checkout session endpoint is unavailable
      }
    }

    return {
      providerReference: fallbackProviderRef,
      redirectUrl: safeFallbackUrl,
      mode: 'redirect',
    };
  }

  if (preset === 'pesapal') {
    const base = gatewayBase(preset, mode);
    const token = await pesapalAccessToken(credentials);
    const notificationId = await registerPesapalIpn(token, ipnUrl, base);
    const names = displayName.trim().split(/\s+/);
    const { response, data } = await jsonRequest(`${base}/api/Transactions/SubmitOrderRequest`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: reference,
        currency,
        amount: amountValue,
        description,
        callback_url: callbackUrl,
        notification_id: notificationId,
        billing_address: {
          email_address: email,
          ...(cleanPhoneNumber ? { phone_number: cleanPhoneNumber } : {}),
          country_code: 'UG',
          first_name: names[0] || 'Member',
          last_name: names.slice(1).join(' ') || 'User',
          city: 'Kampala',
        },
      }),
    });
    if (!response.ok || !data.order_tracking_id || !data.redirect_url) throw providerError(preset, response.status, data);
    return {
      providerReference: String(data.order_tracking_id),
      redirectUrl: safeCheckoutRedirect(preset, data.redirect_url, resolved),
      mode: 'redirect',
    };
  }

  if (preset === 'flutterwave') {
    const base = gatewayBase(preset, mode);
    const { response, data } = await jsonRequest(`${base}/v3/payments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${credentials.secretKey}`, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tx_ref: reference,
        amount,
        currency,
        redirect_url: callbackUrl,
        customer: {
          email,
          ...(cleanPhoneNumber ? { phonenumber: cleanPhoneNumber } : {}),
        },
        payment_options: 'mobilemoneyuganda',
      }),
    });
    if (!response.ok || data.status !== 'success' || !data.data?.link) throw providerError(preset, response.status, data);
    return {
      providerReference: reference,
      redirectUrl: safeCheckoutRedirect(preset, data.data.link, resolved),
      mode: 'redirect',
    };
  }

  const msisdn = mobileMsisdn(phone);
  if (preset === 'mtn') {
    const localPrefix = msisdn.slice(3, 5);
    if (['70', '75', '74', '20'].includes(localPrefix)) {
      throw new Error('Enter an MTN Uganda number (077, 078, 076, or 039) for MTN MoMo.');
    }
    const base = gatewayBase(preset, mode);
    const accessToken = await mtnAccessToken(credentials);
    const referenceId = crypto.randomUUID();
    const targetEnv =
      credentials.targetEnvironment?.trim() ||
      (mode === 'sandbox' ? 'sandbox' : 'mtnuganda');
    const cleanMtnNote =
      description
        .replace(/[^\w\s.,:-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 160) || 'Wanluomovies access pass';
    const { response, data } = await jsonRequest(`${base}/collection/v1_0/requesttopay`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
        'Ocp-Apim-Subscription-Key': credentials.subscriptionKey,
        'X-Target-Environment': targetEnv,
        'X-Reference-Id': referenceId,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount,
        currency,
        externalId: reference,
        payer: { partyIdType: 'MSISDN', partyId: msisdn },
        payerMessage: cleanMtnNote,
        payeeNote: cleanMtnNote,
      }),
    });
    if (response.status !== 202 && !response.ok) throw providerError(preset, response.status, data);
    return { providerReference: referenceId, mode: 'push' };
  }

  if (preset === 'airtel') {
    const base = gatewayBase(preset, mode);
    const accessToken = await airtelAccessToken(credentials);
    const transactionId = reference;
    const { response, data } = await jsonRequest(`${base}/merchant/v1/payments/`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'X-Country': 'UG',
        'X-Currency': currency,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        reference,
        subscriber: { country: 'UG', currency, msisdn: airtelLocalMsisdn(msisdn) },
        transaction: { amount: amountValue, country: 'UG', currency, id: transactionId },
      }),
    });
    if (!response.ok || data.status?.success === false) throw providerError(preset, response.status, data);
    return { providerReference: transactionId, mode: 'push' };
  }

  if (preset === 'relworx') {
    const base = gatewayBase(preset, mode);
    const { response, data } = await jsonRequest(`${base}/api/mobile-money/request-payment`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${credentials.apiKey}`, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ account_no: credentials.accountNo, reference, msisdn, currency, amount: amountValue }),
    });
    const providerReference = data.internal_reference || data.internalReference;
    if (!response.ok || !providerReference) throw providerError(preset, response.status, data);
    return { providerReference: String(providerReference), mode: 'push' };
  }

  const base = gatewayBase(preset, mode);
  if (input.network !== 'mtn' && input.network !== 'airtel') {
    throw new Error('Choose MTN MoMo or Airtel Money for PawaPay.');
  }
  const depositId = reference;
  const providerCode = input.network === 'mtn' ? 'MTN_MOMO_UGA' : 'AIRTEL_OAPI_UGA';
  const { response, data } = await jsonRequest(`${base}/v2/deposits`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${credentials.apiToken}`, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      depositId,
      amount,
      currency,
      payer: { type: 'MMO', accountDetails: { phoneNumber: msisdn, provider: providerCode } },
    }),
  });
  if (!response.ok) throw providerError(preset, response.status, data);
  return { providerReference: depositId, mode: 'push' };
}

const STANDARD_TRANCHE_CANDIDATES = [
  50_000_000,
  10_000_000,
  5_000_000,
  2_500_000,
  1_000_000,
  500_000,
  250_000,
  100_000,
  50_000,
  10_000,
  5_000,
  1_000,
  500,
  100,
  50,
  10,
  5,
  1,
  0.5,
  0.1,
  0.01,
];

const cachedGatewayMaxAmounts = new Map<string, number>();

export function clearGatewayMaxAmountCache(): void {
  cachedGatewayMaxAmounts.clear();
}

function getGatewayLimitCacheKey(
  provider: PaymentGatewayId,
  currency: string,
  credentials: PaymentGatewayCredentials
): string {
  const credHash = crypto
    .createHash('sha256')
    .update(JSON.stringify(credentials))
    .digest('hex')
    .slice(0, 12);
  return `${provider}:${currency}:${credentials.mode || 'live'}:${credHash}`;
}

export async function probeAndStartGatewayPayment<TContext = unknown>(options: {
  provider: PaymentGatewayId;
  credentials: PaymentGatewayCredentials;
  requestedAmount: number;
  currency?: string;
  buildAttempt: (trancheAmount: number) => { input: GatewayPaymentInput; context: TContext };
}): Promise<{
  started: GatewayPaymentStart;
  context: TContext;
  requestedAmount: number;
  trancheAmount: number;
  maxTrancheAmount: number | null;
  wasSplit: boolean;
}> {
  const requestedAmount = normalizePaymentAmount(options.requestedAmount);
  const currency = normalizePaymentCurrency(options.currency);
  const cacheKey = getGatewayLimitCacheKey(options.provider, currency, options.credentials);
  const cachedMax = cachedGatewayMaxAmounts.get(cacheKey);

  if (cachedMax && cachedMax > 0 && cachedMax < requestedAmount) {
    const attempt = options.buildAttempt(cachedMax);
    try {
      const started = await startGatewayPayment(attempt.input);
      return {
        started,
        context: attempt.context,
        requestedAmount,
        trancheAmount: cachedMax,
        maxTrancheAmount: cachedMax,
        wasSplit: true,
      };
    } catch (err) {
      if (!isGatewayAmountLimitError(err)) throw err;
      cachedGatewayMaxAmounts.delete(cacheKey);
    }
  }

  const initialAttempt = options.buildAttempt(requestedAmount);
  try {
    const started = await startGatewayPayment(initialAttempt.input);
    return {
      started,
      context: initialAttempt.context,
      requestedAmount,
      trancheAmount: requestedAmount,
      maxTrancheAmount: null,
      wasSplit: false,
    };
  } catch (err) {
    if (!isGatewayAmountLimitError(err)) throw err;

    const candidates: number[] = [];
    for (const candidate of STANDARD_TRANCHE_CANDIDATES) {
      if (candidate < requestedAmount && (!cachedMax || candidate < cachedMax)) {
        candidates.push(candidate);
      }
    }
    const halved = Math.round((requestedAmount / 2) * 100) / 100;
    if (halved >= 0.01 && halved < requestedAmount && !candidates.includes(halved)) {
      const firstStandard = candidates[0] ?? 0;
      if (halved > firstStandard) {
        candidates.unshift(halved);
      }
    }

    let lastLimitError: unknown = err;
    for (const candidate of candidates.slice(0, 14)) {
      const attempt = options.buildAttempt(candidate);
      try {
        const started = await startGatewayPayment(attempt.input);
        cachedGatewayMaxAmounts.set(cacheKey, candidate);
        return {
          started,
          context: attempt.context,
          requestedAmount,
          trancheAmount: candidate,
          maxTrancheAmount: candidate,
          wasSplit: true,
        };
      } catch (probeErr) {
        if (!isGatewayAmountLimitError(probeErr)) {
          throw probeErr;
        }
        lastLimitError = probeErr;
      }
    }
    throw lastLimitError;
  }
}

export interface NardopayWebhookSummary {
  receivedAt: string;
  status: string;
  reference: string | null;
}

const nardopayWebhookStatusCache = new Map<string, GatewayPaymentStatus>();
let lastNardopayWebhookSummary: NardopayWebhookSummary | null = null;

export function clearNardopayWebhookStatusCache(): void {
  nardopayWebhookStatusCache.clear();
  lastNardopayWebhookSummary = null;
}

export function getLastNardopayWebhookSummary(): NardopayWebhookSummary | null {
  return lastNardopayWebhookSummary;
}

export function recordNardopayWebhookStatus(payload: Record<string, any>): GatewayPaymentStatus {
  const normalized = normalizedStatus('nardopay', payload);
  const record = (payload.transaction || payload.data || payload) as Record<string, any>;
  const keys = [
    normalized.reference,
    record.id,
    record.transaction_id,
    record.session_id,
    record.checkout_session_id,
    record.payment_link_id,
    record.link_code,
    record.client_reference_id,
    record.reference,
    record.metadata?.reference,
    payload.id,
    payload.transaction_id,
    payload.session_id,
    payload.checkout_session_id,
    payload.payment_link_id,
    payload.link_code,
    payload.reference,
  ]
    .map((val) => (typeof val === 'string' || typeof val === 'number' ? String(val).trim() : ''))
    .filter(Boolean);

  for (const key of keys) {
    nardopayWebhookStatusCache.set(key, normalized);
  }
  lastNardopayWebhookSummary = {
    receivedAt: new Date().toISOString(),
    status: normalized.status,
    reference: normalized.reference || keys[0] || null,
  };
  return normalized;
}

function normalizedStatus(provider: PresetProviderId, data: Record<string, any>): GatewayPaymentStatus {
  if (provider === 'nardopay') {
    const record = (data.transaction || data.data || data) as Record<string, any>;
    const rawStatus = String(
      record.status ||
        record.payment_status ||
        data.status ||
        data.payment_status ||
        data.event ||
        'PENDING'
    ).trim();
    const upper = rawStatus.toUpperCase();
    const isCompletedEvent =
      upper === 'PAYMENT.COMPLETED' ||
      upper === 'CHECKOUT.COMPLETED' ||
      upper === 'PAYMENT.SUCCEEDED' ||
      upper === 'CHARGE.SUCCEEDED';
    const verified =
      isCompletedEvent || ['COMPLETED', 'PAID', 'SUCCESS', 'SUCCESSFUL'].includes(upper);
    const normalized =
      isCompletedEvent || upper === 'PAID' || upper === 'COMPLETED'
        ? 'COMPLETED'
        : upper || 'PENDING';
    const rawAmount = record.amount ?? record.amount_total ?? data.amount ?? data.amount_total;
    const rawCurrency = record.currency ?? data.currency ?? null;
    const ref =
      record.reference ||
      record.client_reference_id ||
      record.metadata?.reference ||
      record.payment_link_id ||
      record.link_code ||
      data.reference ||
      data.client_reference_id ||
      null;
    return {
      verified,
      status: normalized,
      amount:
        rawAmount !== undefined && rawAmount !== null && Number.isFinite(Number(rawAmount))
          ? Number(rawAmount)
          : null,
      currency:
        typeof rawCurrency === 'string' && rawCurrency.trim()
          ? rawCurrency.trim().toUpperCase()
          : null,
      reference: ref ? String(ref) : null,
    };
  }
  if (provider === 'flutterwave') {
    const result = data.data || {};
    return {
      verified: result.status === 'successful',
      status: String(result.status || 'PENDING').toUpperCase(),
      amount: Number.isFinite(Number(result.amount)) ? Number(result.amount) : null,
      currency: result.currency || null,
      reference: result.tx_ref || null,
    };
  }
  if (provider === 'mtn') {
    return {
      verified: data.status === 'SUCCESSFUL',
      status: String(data.status || 'PENDING').toUpperCase(),
      amount: Number.isFinite(Number(data.amount)) ? Number(data.amount) : null,
      currency: data.currency || null,
      reference: data.externalId || null,
    };
  }
  if (provider === 'airtel') {
    const txn = data.data?.transaction || data.transaction || {};
    return {
      verified: txn.status === 'TS',
      status: String(txn.status || 'TIP').toUpperCase(),
      amount: Number.isFinite(Number(txn.amount)) ? Number(txn.amount) : null,
      currency: txn.currency || 'UGX',
      reference: txn.id || txn.reference || null,
    };
  }
  if (provider === 'relworx') {
    const status = String(data.request_status || data.status || '').toUpperCase();
    const verified = Boolean(data.success) && ['SUCCESS', 'SUCCESSFUL', 'COMPLETED'].includes(status);
    return {
      verified,
      status: status || 'PENDING',
      amount: Number.isFinite(Number(data.amount)) ? Number(data.amount) : null,
      currency: data.currency || null,
      reference: data.reference || data.customer_reference || null,
    };
  }
  if (provider === 'pawapay') {
    const record = data.data || data;
    const status = String(record.status || '').toUpperCase();
    return {
      verified: status === 'COMPLETED',
      status: status || 'PENDING',
      amount: Number.isFinite(Number(record.amount)) ? Number(record.amount) : null,
      currency: record.currency || null,
      reference: record.depositId || record.deposit_id || null,
    };
  }
  const description = String(data.payment_status_description || '').toUpperCase();
  return {
    verified: data.status_code === 1 || description === 'COMPLETED',
    status: description || 'PENDING',
    amount: Number.isFinite(Number(data.amount)) ? Number(data.amount) : null,
    currency: data.currency || null,
    reference: data.merchant_reference || null,
  };
}

export async function queryGatewayPayment(
  provider: PaymentGatewayId,
  credentials: PaymentGatewayCredentials,
  providerReference: string,
  gatewayDef?: PaymentGatewayDefinition
): Promise<GatewayPaymentStatus> {
  const resolved = gatewayDef || resolveGatewayDefinition(provider);

  if (resolved?.kind === 'custom' && resolved.customConfig) {
    const cfg = resolved.customConfig;
    const authHeaders = buildCustomAuthHeaders(cfg, credentials);
    const hasTemplate = /\{(reference|providerReference)\}/i.test(cfg.statusUrl);
    let targetUrl = cfg.statusUrl
      .replace(/\{reference\}/gi, encodeURIComponent(providerReference))
      .replace(/\{providerReference\}/gi, encodeURIComponent(providerReference));
    if (cfg.statusMethod === 'GET' && !hasTemplate) {
      const parsed = new URL(targetUrl);
      parsed.searchParams.set('reference', providerReference);
      targetUrl = parsed.toString();
    }
    const safeStatusUrl = validateGatewayHttpsUrl(targetUrl, 'Payment status endpoint URL');
    const { response, data } = await jsonRequest(safeStatusUrl, {
      method: cfg.statusMethod,
      headers:
        cfg.statusMethod === 'POST'
          ? { ...authHeaders, 'Content-Type': 'application/json' }
          : authHeaders,
      body:
        cfg.statusMethod === 'POST'
          ? JSON.stringify({ providerReference, reference: providerReference })
          : undefined,
    });
    if (!response.ok) {
      if ([404, 409].includes(response.status)) {
        return { verified: false, status: 'PENDING', amount: null, currency: null, reference: null };
      }
      throw providerError(resolved.name, response.status, data);
    }
    const rawStatus = String(readDotPath(data, cfg.statusPath) ?? 'PENDING').trim().toUpperCase();
    const successSet = new Set(
      cfg.successValues
        .split(',')
        .map((item) => item.trim().toUpperCase())
        .filter(Boolean)
    );
    const rawAmount = readDotPath(data, cfg.amountPath);
    const amount = Number.isFinite(Number(rawAmount)) ? Number(rawAmount) : null;
    const rawCurrency = readDotPath(data, cfg.currencyPath);
    const currency = typeof rawCurrency === 'string' && rawCurrency.trim() ? rawCurrency.trim().toUpperCase() : null;
    const rawRef = readDotPath(data, cfg.referencePath);
    const reference = typeof rawRef === 'string' && rawRef.trim() ? rawRef.trim() : null;
    return {
      verified: successSet.has(rawStatus),
      status: rawStatus || 'PENDING',
      amount,
      currency,
      reference,
    };
  }

  const preset: PresetProviderId =
    resolved?.kind === 'preset' && isPresetProviderId(resolved.presetProvider)
      ? resolved.presetProvider
      : isPresetProviderId(provider)
      ? provider
      : (() => {
          throw new Error('The active payment gateway is unavailable.');
        })();

  let response: Response;
  let data: Record<string, any>;
  if (preset === 'nardopay') {
    const cached = nardopayWebhookStatusCache.get(providerReference);
    if (cached?.verified) {
      return cached;
    }
    const base = gatewayBase(preset, credentials.mode);
    const statusBase = (process.env.NARDOPAY_STATUS_URL || '').trim().replace(/\/+$/, '');
    const apiKey = sanitizeNardopayApiKey(credentials.apiKey);
    const authHeaders = {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
    };
    if (providerReference.startsWith('cs_')) {
      ({ response, data } = await jsonRequest(
        `${base}/create-checkout-session?id=${encodeURIComponent(providerReference)}`,
        { headers: authHeaders }
      ));
      const hasInlineAmount =
        data.amount !== undefined ||
        data.amount_total !== undefined ||
        data.transaction?.amount !== undefined ||
        data.data?.amount !== undefined;
      if (response.ok && data.transaction_id && !hasInlineAmount) {
        const txLookup = await jsonRequest(
          `${statusBase || base}/get-transaction?id=${encodeURIComponent(String(data.transaction_id))}`,
          { headers: authHeaders }
        ).catch(() => null);
        if (txLookup?.response.ok) {
          data = {
            ...txLookup.data,
            client_reference_id: txLookup.data.client_reference_id ?? data.client_reference_id,
            metadata: txLookup.data.metadata ?? data.metadata,
          };
        }
      }
    } else {
      ({ response, data } = await jsonRequest(
        `${statusBase || base}/get-transaction?id=${encodeURIComponent(providerReference)}`,
        { headers: authHeaders }
      ));
      const bodyCode = String(data.code || data.error?.code || '').toUpperCase();
      const bodyMessage = String(data.message || data.error?.message || data.error || '');
      const isMissingFunction =
        response.status === 404 &&
        (bodyCode === 'NOT_FOUND' ||
          /function.*not found|requested function was not found/i.test(bodyMessage));
      if (isMissingFunction) {
        ({ response, data } = await jsonRequest(
          `${base}/payment-status?payment_link_id=${encodeURIComponent(providerReference)}`,
          { headers: authHeaders }
        ));
      }
    }
    if (!response.ok) {
      if ([404, 409].includes(response.status)) {
        return (
          cached || {
            verified: false,
            status: 'PENDING',
            amount: null,
            currency: null,
            reference: null,
          }
        );
      }
      throw providerError(preset, response.status, data);
    }
    return normalizedStatus(preset, data);
  }
  if (preset === 'pesapal') {
    const base = gatewayBase(preset, credentials.mode);
    const token = await pesapalAccessToken(credentials);
    ({ response, data } = await jsonRequest(
      `${base}/api/Transactions/GetTransactionStatus?orderTrackingId=${encodeURIComponent(providerReference)}`,
      { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }
    ));
  } else if (preset === 'flutterwave') {
    const base = gatewayBase(preset, credentials.mode);
    ({ response, data } = await jsonRequest(
      `${base}/v3/transactions/${encodeURIComponent(providerReference)}/verify`,
      { headers: { Authorization: `Bearer ${credentials.secretKey}`, Accept: 'application/json' } }
    ));
  } else if (preset === 'mtn') {
    const base = gatewayBase(preset, credentials.mode);
    const token = await mtnAccessToken(credentials);
    const targetEnv =
      credentials.targetEnvironment?.trim() ||
      (credentials.mode === 'sandbox' ? 'sandbox' : 'mtnuganda');
    ({ response, data } = await jsonRequest(
      `${base}/collection/v1_0/requesttopay/${encodeURIComponent(providerReference)}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'Ocp-Apim-Subscription-Key': credentials.subscriptionKey,
          'X-Target-Environment': targetEnv,
        },
      }
    ));
  } else if (preset === 'airtel') {
    const base = gatewayBase(preset, credentials.mode);
    const token = await airtelAccessToken(credentials);
    ({ response, data } = await jsonRequest(
      `${base}/standard/v1/payments/${encodeURIComponent(providerReference)}`,
      { headers: { Authorization: `Bearer ${token}`, 'X-Country': 'UG', 'X-Currency': 'UGX', Accept: 'application/json' } }
    ));
  } else if (preset === 'relworx') {
    const url = new URL('/api/mobile-money/check-request-status', gatewayBase(preset, credentials.mode));
    url.searchParams.set('internal_reference', providerReference);
    url.searchParams.set('account_no', credentials.accountNo);
    ({ response, data } = await jsonRequest(url.toString(), {
      headers: { Authorization: `Bearer ${credentials.apiKey}`, Accept: 'application/json' },
    }));
  } else {
    const base = gatewayBase(preset, credentials.mode);
    ({ response, data } = await jsonRequest(`${base}/v2/deposits/${encodeURIComponent(providerReference)}`, {
      headers: { Authorization: `Bearer ${credentials.apiToken}`, Accept: 'application/json' },
    }));
  }
  if (!response.ok) {
    if ([404, 409].includes(response.status)) {
      return { verified: false, status: 'PENDING', amount: null, currency: null, reference: null };
    }
    throw providerError(preset, response.status, data);
  }
  return normalizedStatus(preset, data);
}

export function createSignedPaymentOrder(order: SignedPaymentOrder): string {
  const payload = Buffer.from(JSON.stringify(order)).toString('base64url');
  const key = getOrderSigningKey();
  const signature = crypto.createHmac('sha256', key).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

export function verifySignedPaymentOrder(token: string, uid: string): SignedPaymentOrder {
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra) throw new Error('Invalid payment order token.');
  const key = getOrderSigningKey();
  const expected = crypto.createHmac('sha256', key).update(payload).digest();
  let received: Buffer;
  try {
    received = Buffer.from(signature, 'base64url');
  } catch {
    throw new Error('Invalid payment order token.');
  }
  if (received.length !== expected.length || !crypto.timingSafeEqual(received, expected)) {
    throw new Error('Invalid payment order token.');
  }
  let order: SignedPaymentOrder;
  try {
    order = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as SignedPaymentOrder;
  } catch {
    throw new Error('Invalid payment order token.');
  }
  if (
    order.version !== 1 ||
    (order.uid !== uid && !order.uid.startsWith('guest_')) ||
    typeof order.provider !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(order.provider) ||
    typeof order.amountUgx !== 'number' ||
    !Number.isFinite(order.amountUgx) ||
    order.amountUgx <= 0 ||
    (order.currency !== undefined &&
      (typeof order.currency !== 'string' || !/^[A-Z]{3}$/.test(order.currency))) ||
    Date.now() - order.issuedAt > 3 * 24 * 60 * 60 * 1000
  ) {
    throw new Error('Payment order is expired or does not belong to this account.');
  }
  return order;
}

export function isGatewayPaymentVerified(order: SignedPaymentOrder, status: GatewayPaymentStatus): boolean {
  const expectedCurrency = normalizePaymentCurrency(order.currency);
  const matchesReference =
    status.reference === order.reference ||
    (Boolean(order.providerReference) && status.reference === order.providerReference);
  return (
    status.verified &&
    status.amount !== null &&
    Number.isFinite(status.amount) &&
    Math.round(status.amount * 100) === Math.round(order.amountUgx * 100) &&
    status.currency?.toUpperCase() === expectedCurrency &&
    matchesReference
  );
}

export function createSignedSplitPaymentSession(
  session: Omit<SignedSplitPaymentSession, 'version' | 'kind'>
): string {
  const fullSession: SignedSplitPaymentSession = {
    version: 1,
    kind: 'split',
    ...session,
  };
  const payload = Buffer.from(JSON.stringify(fullSession)).toString('base64url');
  const key = getOrderSigningKey();
  const signature = crypto.createHmac('sha256', key).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

export function verifySignedSplitPaymentSession(token: string, uid: string): SignedSplitPaymentSession {
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra) throw new Error('Invalid split payment token.');
  const key = getOrderSigningKey();
  const expected = crypto.createHmac('sha256', key).update(payload).digest();
  let received: Buffer;
  try {
    received = Buffer.from(signature, 'base64url');
  } catch {
    throw new Error('Invalid split payment token.');
  }
  if (received.length !== expected.length || !crypto.timingSafeEqual(received, expected)) {
    throw new Error('Invalid split payment token.');
  }
  let session: SignedSplitPaymentSession;
  try {
    session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as SignedSplitPaymentSession;
  } catch {
    throw new Error('Invalid split payment token.');
  }
  if (
    session.version !== 1 ||
    session.kind !== 'split' ||
    (session.uid !== uid && !session.uid.startsWith('guest_')) ||
    typeof session.provider !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(session.provider) ||
    typeof session.totalAmount !== 'number' ||
    !Number.isFinite(session.totalAmount) ||
    session.totalAmount <= 0 ||
    typeof session.paidAmount !== 'number' ||
    !Number.isFinite(session.paidAmount) ||
    session.paidAmount < 0 ||
    typeof session.maxTrancheAmount !== 'number' ||
    !Number.isFinite(session.maxTrancheAmount) ||
    session.maxTrancheAmount <= 0 ||
    typeof session.currency !== 'string' ||
    !/^[A-Z]{3}$/.test(session.currency) ||
    !Array.isArray(session.completedPaymentIds) ||
    Date.now() - session.issuedAt > 3 * 24 * 60 * 60 * 1000
  ) {
    throw new Error('Split payment session is expired or does not belong to this account.');
  }
  return session;
}

