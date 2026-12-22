import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  BUILTIN_GATEWAY_DEFINITIONS,
  isPresetProviderId,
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
  pesapal: ['consumerKey', 'consumerSecret'],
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
    const pesapalCreds = parsed.credentials.pesapal;
    const pesapalValidated = parsed.validatedAt?.pesapal;
    return {
      activeGateway: parsed.activeGateway === 'pesapal' ? 'pesapal' : null,
      credentials: pesapalCreds ? { pesapal: { ...pesapalCreds } } : {},
      validatedAt: pesapalValidated ? { pesapal: pesapalValidated } : {},
      gateways: [],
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
            gateways: [],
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
      gateways: [],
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
    activeGateway: store.activeGateway === 'pesapal' ? 'pesapal' : null,
    credentials: store.credentials.pesapal ? { pesapal: { ...store.credentials.pesapal } } : {},
    validatedAt: store.validatedAt.pesapal ? { pesapal: store.validatedAt.pesapal } : {},
    gateways: [],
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

export function hasConfiguredGatewayCredentials(store: GatewayCredentialStore): boolean {
  return Boolean(store.credentials.pesapal && store.validatedAt.pesapal);
}

export function isInitialGatewaySetupUnlocked(
  store: GatewayCredentialStore,
  firestoreActiveGatewayId?: string | null
): boolean {
  if (hasConfiguredGatewayCredentials(store)) return false;
  if (typeof firestoreActiveGatewayId === 'string' && firestoreActiveGatewayId.trim() === 'pesapal') {
    return false;
  }
  return true;
}

export function resolveGatewayDefinition(
  providerId: string,
  _extraGateways?: PaymentGatewayDefinition[]
): PaymentGatewayDefinition | undefined {
  return BUILTIN_GATEWAY_DEFINITIONS.find((gateway) => gateway.id === providerId);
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
  const hasEnvField = gatewayDef?.fields.some((field) => field.type === 'environment') ?? true;
  if (hasEnvField && !normalized.mode) {
    normalized.mode = 'live';
  }
  return normalized;
}

function validateCredentials(
  provider: PaymentGatewayId,
  credentials: PaymentGatewayCredentials
): void {
  if (!isPresetProviderId(provider)) {
    throw new Error('Only Pesapal payment gateway is supported.');
  }
  for (const [key, value] of Object.entries(credentials)) {
    if (typeof value !== 'string') throw new Error('Credential values must be text.');
    if (value.length > 2048) throw new Error(`Credential field ${key} is too long.`);
  }
  const requiredFields = GATEWAY_FIELDS[provider];
  const missing = requiredFields.filter((field) => !credentials[field]?.trim());
  if (missing.length) throw new Error('Complete every required credential field.');
  if (credentials.mode && !['live', 'sandbox'].includes(credentials.mode)) {
    throw new Error('Choose either live or sandbox mode.');
  }
}

function safeCheckoutRedirect(provider: PaymentGatewayId, rawUrl: unknown): string {
  if (typeof rawUrl !== 'string') throw new Error(`${provider} did not return a checkout URL.`);
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`${provider} returned an invalid checkout URL.`);
  }
  const host = parsed.hostname.toLowerCase();
  const allowed = host === 'pesapal.com' || host.endsWith('.pesapal.com');
  if (parsed.protocol !== 'https:' || !allowed || parsed.username || parsed.password) {
    throw new Error(`${provider} returned an unsafe checkout URL.`);
  }
  return parsed.toString();
}

function pesapalBase(mode: string | undefined): string {
  return mode === 'sandbox' ? 'https://cybqa.pesapal.com/pesapalv3' : 'https://pay.pesapal.com/v3';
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

async function pesapalAccessToken(credentials: PaymentGatewayCredentials): Promise<string> {
  const base = pesapalBase(credentials.mode);
  const { response, data } = await jsonRequest(`${base}/api/Auth/RequestToken`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ consumer_key: credentials.consumerKey, consumer_secret: credentials.consumerSecret }),
  });
  if (!response.ok || !data.token) throw providerError('pesapal', response.status, data);
  return String(data.token);
}

export async function probeGatewayCredentials(
  provider: PaymentGatewayId,
  credentials: PaymentGatewayCredentials,
  gatewayDef?: PaymentGatewayDefinition
): Promise<{ latencyMs: number }> {
  const resolved = gatewayDef || resolveGatewayDefinition(provider);
  const cleanCredentials = normalizeGatewayCredentials(credentials, resolved);
  const startedAt = Date.now();
  await testGatewayCredentials(provider, cleanCredentials, resolved);
  return { latencyMs: Math.max(1, Date.now() - startedAt) };
}

export async function testGatewayCredentials(
  provider: PaymentGatewayId,
  credentials: PaymentGatewayCredentials,
  gatewayDef?: PaymentGatewayDefinition
): Promise<void> {
  const resolved = gatewayDef || resolveGatewayDefinition(provider);
  const cleanCredentials = normalizeGatewayCredentials(credentials, resolved);
  validateCredentials(provider, cleanCredentials);
  await pesapalAccessToken(cleanCredentials);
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
  const { provider, credentials, email, displayName, phone, reference, callbackUrl, ipnUrl } = input;
  if (!isPresetProviderId(provider)) {
    throw new Error('Only Pesapal payment gateway is supported.');
  }
  const amountValue = normalizePaymentAmount(input.amountUgx);
  const currency = normalizePaymentCurrency(input.currency);
  const description = (input.description || `wanluomovies ${amountValue} ${currency} payment`)
    .trim()
    .slice(0, 100);
  const mode = credentials.mode;
  const rawPhoneDigits = (phone || '').trim().replace(/\D/g, '').slice(0, 20);
  const cleanPhoneNumber = /^256(7\d{8}|39\d{7})$/.test(rawPhoneDigits)
    ? `0${rawPhoneDigits.slice(3)}`
    : /^(7\d{8}|39\d{7})$/.test(rawPhoneDigits)
    ? `0${rawPhoneDigits}`
    : rawPhoneDigits;

  const base = pesapalBase(mode);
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
  if (!response.ok || !data.order_tracking_id || !data.redirect_url) {
    throw providerError(provider, response.status, data);
  }
  return {
    providerReference: String(data.order_tracking_id),
    redirectUrl: safeCheckoutRedirect(provider, data.redirect_url),
    mode: 'redirect',
  };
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

export async function queryGatewayPayment(
  provider: PaymentGatewayId,
  credentials: PaymentGatewayCredentials,
  providerReference: string,
  _gatewayDef?: PaymentGatewayDefinition
): Promise<GatewayPaymentStatus> {
  if (!isPresetProviderId(provider)) {
    throw new Error('Only Pesapal payment gateway is supported.');
  }
  const base = pesapalBase(credentials.mode);
  const token = await pesapalAccessToken(credentials);
  const { response, data } = await jsonRequest(
    `${base}/api/Transactions/GetTransactionStatus?orderTrackingId=${encodeURIComponent(providerReference)}`,
    { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }
  );
  if (!response.ok) {
    if ([404, 409].includes(response.status)) {
      return { verified: false, status: 'PENDING', amount: null, currency: null, reference: null };
    }
    throw providerError(provider, response.status, data);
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
