import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  BUILTIN_GATEWAY_DEFINITIONS,
  DEFAULT_PAYMENT_GATEWAY_ID,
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
  payerPhone?: string;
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

export function normalizeSubscriptionPhone(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return undefined;
  const digits = cleaned.replace(/\D/g, '');
  if (/^0(7\d{8}|39\d{7})$/.test(digits)) return `+256${digits.slice(1)}`;
  if (/^256(7\d{8}|39\d{7})$/.test(digits)) return `+${digits}`;
  if (/^(7\d{8}|39\d{7})$/.test(digits)) return `+256${digits}`;
  if (cleaned.length >= 7 && cleaned.length <= 32 && /^[0-9+()\- ]{7,32}$/.test(cleaned)) {
    return cleaned;
  }
  return undefined;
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
  alternateReferences?: string[];
  reason?: string | null;
}

function parseFlexibleAmount(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/,/g, '').trim();
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function sanitizeFailureReason(raw: unknown): string | null {
  if (typeof raw === 'string') {
    const clean = raw.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
    if (!clean || clean.startsWith('<') || clean.startsWith('{') || clean.startsWith('[')) {
      return null;
    }
    return clean.slice(0, 220);
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    return (
      sanitizeFailureReason(obj.message) ||
      sanitizeFailureReason(obj.description) ||
      sanitizeFailureReason(obj.reason) ||
      sanitizeFailureReason(obj.error) ||
      sanitizeFailureReason(obj.code)
    );
  }
  return null;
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

const GATEWAY_FIELDS: Record<PresetProviderId, string[]> = {
  pesajet: ['publicKey', 'secretKey'],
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
  try {
    fs.mkdirSync(VAULT_DIR, { recursive: true });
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
    fs.mkdirSync(VAULT_DIR, { recursive: true });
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
    const credentials: Record<string, PaymentGatewayCredentials> = {};
    for (const [id, creds] of Object.entries(parsed.credentials)) {
      if (id !== DEFAULT_PAYMENT_GATEWAY_ID || !creds || typeof creds !== 'object' || Array.isArray(creds)) continue;
      const cleanCreds: PaymentGatewayCredentials = {};
      for (const [k, v] of Object.entries(creds)) {
        if (typeof v === 'string') cleanCreds[k] = v;
      }
      if (Object.keys(cleanCreds).length > 0) {
        credentials[id] = cleanCreds;
      }
    }
    const validatedAt: Record<string, string> = {};
    if (parsed.validatedAt && typeof parsed.validatedAt === 'object') {
      const ts = parsed.validatedAt[DEFAULT_PAYMENT_GATEWAY_ID];
      if (typeof ts === 'string' && ts.trim()) {
        validatedAt[DEFAULT_PAYMENT_GATEWAY_ID] = ts.trim();
      }
    }
    const activeGateway =
      parsed.activeGateway === DEFAULT_PAYMENT_GATEWAY_ID ||
      Boolean(credentials[DEFAULT_PAYMENT_GATEWAY_ID] && validatedAt[DEFAULT_PAYMENT_GATEWAY_ID])
        ? DEFAULT_PAYMENT_GATEWAY_ID
        : null;
    return { activeGateway, credentials, validatedAt, gateways: [] };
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
            gateways: decrypted.gateways.map((g) => ({ ...g })),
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
      gateways: memoryStoreFallback.gateways.map((g) => ({ ...g })),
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
  const normalized = normalizeStore(store);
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
  return Boolean(
    store.credentials[DEFAULT_PAYMENT_GATEWAY_ID] &&
      store.validatedAt[DEFAULT_PAYMENT_GATEWAY_ID]
  );
}

export function isInitialGatewaySetupUnlocked(
  store: GatewayCredentialStore,
  firestoreActiveGatewayId?: string | null
): boolean {
  if (hasConfiguredGatewayCredentials(store)) return false;
  if (typeof firestoreActiveGatewayId === 'string') {
    const clean = firestoreActiveGatewayId.trim();
    if (clean === DEFAULT_PAYMENT_GATEWAY_ID) {
      return false;
    }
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
  credentials: PaymentGatewayCredentials,
  _gatewayDef?: PaymentGatewayDefinition
): void {
  if (!isPresetProviderId(provider)) {
    throw new Error('This payment gateway is not supported. Only PesaJet is enabled.');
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
  const messageArrayString = Array.isArray(data.message)
    ? data.message
        .map((item) => (typeof item === 'string' ? item.trim() : ''))
        .filter(Boolean)
        .join('; ')
    : '';
  const detailedMessage = rawMessageString || messageArrayString;
  const isGenericHttpErrorPhrase =
    /^(bad request|unauthorized|forbidden|not found|internal server error|conflict|unprocessable entity)$/i.test(
      rawErrorString
    );
  const combinedErrorAndMessage =
    rawErrorString &&
    detailedMessage &&
    rawErrorString !== detailedMessage &&
    /^[A-Z0-9_:-]+$/.test(rawErrorString)
      ? `${rawErrorString} (${detailedMessage})`
      : '';
  const message =
    data.error?.message ||
    combinedErrorAndMessage ||
    (isGenericHttpErrorPhrase && detailedMessage ? detailedMessage : '') ||
    detailedMessage ||
    rawErrorString ||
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

export function getPesajetResolvedBaseUrl(
  mode: string | undefined,
  apiBaseUrl: string | undefined
): string {
  return pesajetBase(mode, apiBaseUrl);
}

function pesajetBase(_mode: string | undefined, apiBaseUrl: string | undefined): string {
  const override = (apiBaseUrl || '').trim().replace(/\/+$/, '');
  if (override) {
    let parsed: URL;
    try {
      parsed = new URL(override);
    } catch {
      throw new Error('PesaJet API Base URL override must be a valid https:// URL.');
    }
    const host = parsed.hostname.toLowerCase();
    const isAllowedHost = host === 'pesajet.com' || host.endsWith('.pesajet.com');
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || !isAllowedHost) {
      throw new Error('PesaJet API Base URL override must be an https:// PesaJet host (*.pesajet.com).');
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (!cleanPath || cleanPath === '/') {
      return host === 'api.pesajet.com' ? `${parsed.origin}/v1` : `${parsed.origin}/api/v1`;
    }
    return `${parsed.origin}${cleanPath}`;
  }
  return 'https://payments.pesajet.com/api/v1';
}

function normalizePesajetUgandaPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (/^256(7\d{8}|39\d{7})$/.test(digits)) return `+${digits}`;
  if (/^0(7\d{8}|39\d{7})$/.test(digits)) return `+256${digits.slice(1)}`;
  if (/^(7\d{8}|39\d{7})$/.test(digits)) return `+256${digits}`;
  throw new Error('Enter a valid Uganda MTN or Airtel phone number (e.g. 0771 234 567 or 0751 234 567).');
}

function sanitizePesajetDescription(raw: string | undefined, fallback: string): string {
  const ascii = String(raw || '')
    .replace(/[\u00B7\u2022\u2013\u2014:|/]+/g, ' - ')
    .replace(/[^a-zA-Z0-9 -]/g, ' ')
    .replace(/\s*-\s*-\s*/g, ' - ')
    .replace(/\s+/g, ' ')
    .replace(/^[-\s]+|[-\s]+$/g, '')
    .trim();
  if (!ascii) return fallback;
  return ascii.slice(0, 80).trim() || fallback;
}

function safePesajetCallbackUrl(rawUrl: string | undefined): string | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function extractPesajetReason(
  payload: Record<string, any>,
  rootData?: Record<string, any>
): string | null {
  const candidates: unknown[] = [
    payload.failureReason,
    payload.failure_reason,
    payload.reason,
    payload.statusMessage,
    payload.status_message,
    payload.errorDetails,
    payload.details,
    payload.message,
    payload.error,
    rootData?.message,
    rootData?.error,
    rootData?.details,
  ];
  const collected: string[] = [];
  for (const raw of candidates) {
    const clean = sanitizeFailureReason(raw);
    if (clean && !collected.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      collected.push(clean);
    }
  }
  const errorArrays = [payload.errors, rootData?.errors];
  for (const arr of errorArrays) {
    if (!Array.isArray(arr)) continue;
    for (const item of arr.slice(0, 3)) {
      const clean = sanitizeFailureReason(item);
      if (clean && !collected.some((c) => c.toLowerCase() === clean.toLowerCase())) {
        collected.push(clean);
      }
    }
  }
  if (collected.length === 0) return null;
  const first = collected[0];
  const isBareCode = /^[A-Z][A-Z0-9_]{2,48}$/.test(first);
  if (isBareCode && collected.length > 1) {
    return `${first} - ${collected[1]}`.slice(0, 220);
  }
  return first;
}

function resolvePesajetNetwork(phone: string, network?: string): 'mtn' | 'airtel' {
  const digits = phone.replace(/\D/g, '');
  const localPrefix = digits.startsWith('256')
    ? digits.slice(3, 5)
    : digits.startsWith('0')
    ? digits.slice(1, 3)
    : digits.slice(0, 2);
  if (['70', '74', '75'].includes(localPrefix)) return 'airtel';
  if (['76', '77', '78', '79', '39'].includes(localPrefix)) return 'mtn';
  if (network === 'mtn' || network === 'airtel') return network;
  return 'mtn';
}

function pesajetApiKeyCandidates(
  credentials: PaymentGatewayCredentials,
  preferSecretKey = false
): string[] {
  const publicKey = (credentials.publicKey || '').trim();
  const secretKey = (credentials.secretKey || '').trim();
  const apiKey = (credentials.apiKey || '').trim();
  const keys = (preferSecretKey ? [secretKey, apiKey, publicKey] : [publicKey, secretKey, apiKey]).filter(Boolean);
  return [...new Set(keys)];
}

function pesajetHeaders(
  credentials: PaymentGatewayCredentials,
  extra?: Record<string, string>,
  apiKeyOverride?: string,
  authStyle: 'x-api-key' | 'bearer' = 'x-api-key'
): Record<string, string> {
  const apiKey = (apiKeyOverride ?? pesajetApiKeyCandidates(credentials)[0] ?? '').trim();
  if (!apiKey) {
    throw new Error('PesaJet API key is required.');
  }
  const authHeader: Record<string, string> =
    authStyle === 'bearer'
      ? { Authorization: `Bearer ${apiKey}` }
      : { 'X-API-Key': apiKey };
  return {
    ...authHeader,
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...extra,
  };
}

async function pesajetRequest(
  credentials: PaymentGatewayCredentials,
  url: string,
  init: Omit<RequestInit, 'headers'> & { headers?: Record<string, string> },
  options?: { preferSecretKey?: boolean }
): Promise<{ response: Response; data: Record<string, any> }> {
  const candidates = pesajetApiKeyCandidates(credentials, options?.preferSecretKey === true);
  if (candidates.length === 0) {
    throw new Error('PesaJet API key is required.');
  }
  const attempts: Array<{ key: string; style: 'x-api-key' | 'bearer' }> = [];
  for (const key of candidates) {
    attempts.push({ key, style: 'x-api-key' });
  }
  for (const key of candidates) {
    attempts.push({ key, style: 'bearer' });
  }

  let lastResult = await jsonRequest(url, {
    ...init,
    headers: pesajetHeaders(credentials, init.headers, attempts[0].key, attempts[0].style),
  });
  if (lastResult.response.status !== 401 && lastResult.response.status !== 403) {
    return lastResult;
  }
  for (let i = 1; i < attempts.length; i += 1) {
    const attempt = attempts[i];
    const nextResult = await jsonRequest(url, {
      ...init,
      headers: pesajetHeaders(credentials, init.headers, attempt.key, attempt.style),
    });
    lastResult = nextResult;
    if (nextResult.response.status !== 401 && nextResult.response.status !== 403) {
      return nextResult;
    }
  }
  return lastResult;
}

export function hasPesajetDisbursementCredentials(
  credentials: PaymentGatewayCredentials | null | undefined
): boolean {
  if (!credentials) return false;
  return Boolean(credentials.secretKey?.trim() || credentials.apiKey?.trim());
}

function timingSafeHexEquals(receivedHex: string, expectedHex: string): boolean {
  try {
    const a = Buffer.from(receivedHex, 'hex');
    const b = Buffer.from(expectedHex, 'hex');
    return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function verifyPesajetWebhookSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  webhookSecret: string | undefined,
  timestampHeader?: string | undefined
): boolean {
  const secret = (webhookSecret || '').trim();
  if (!secret) return false;

  const rawText = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
  let sigCandidate = (signatureHeader || '').trim();
  let sdkCanonicalPayload: string | null = null;
  try {
    const parsed = JSON.parse(rawText);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      if (!sigCandidate && typeof parsed.signature === 'string') {
        sigCandidate = parsed.signature.trim();
      }
      const { signature: _omitted, ...cleanPayload } = parsed as Record<string, unknown>;
      sdkCanonicalPayload = JSON.stringify(cleanPayload);
    }
  } catch {
    sdkCanonicalPayload = null;
  }

  let headerTimestamp = (timestampHeader || '').trim();
  const hexCandidates: string[] = [];

  if (sigCandidate.includes('=') && /[,;]/.test(sigCandidate)) {
    const parts = sigCandidate.split(/[,;]/);
    for (const part of parts) {
      const eq = part.indexOf('=');
      if (eq === -1) continue;
      const k = part.slice(0, eq).trim().toLowerCase();
      const v = part.slice(eq + 1).trim();
      if (k === 't' || k === 'timestamp') {
        if (!headerTimestamp && /^\d{9,16}$/.test(v)) headerTimestamp = v;
      } else if ((k === 'v1' || k === 'sha256' || k === 'sig' || k === 'signature') && /^[a-fA-F0-9]{64}$/.test(v)) {
        hexCandidates.push(v.toLowerCase());
      }
    }
  } else {
    const normalizedSig = sigCandidate.replace(/^(sha256|hmac-sha256)=/i, '').trim().toLowerCase();
    if (/^[a-f0-9]{64}$/.test(normalizedSig)) {
      hexCandidates.push(normalizedSig);
    }
  }

  if (hexCandidates.length === 0) return false;

  const payloadsToCheck: Array<Buffer | string> = [rawBody];
  if (sdkCanonicalPayload !== null) {
    payloadsToCheck.push(sdkCanonicalPayload);
  }
  if (headerTimestamp && /^\d{9,16}$/.test(headerTimestamp)) {
    payloadsToCheck.push(`${headerTimestamp}.${rawText}`);
  }

  for (const payload of payloadsToCheck) {
    const expectedHex = crypto.createHmac('sha256', secret).update(payload).digest('hex').toLowerCase();
    for (const candidate of hexCandidates) {
      if (timingSafeHexEquals(candidate, expectedHex)) return true;
    }
  }
  return false;
}

function mapPesajetStatus(rawStatus: unknown): {
  verified: boolean;
  status: 'COMPLETED' | 'FAILED' | 'PENDING';
} {
  const upper = String(rawStatus || '').trim().toUpperCase();
  if (
    [
      'SUCCESS',
      'SUCCEEDED',
      'SUCCESSFUL',
      'COMPLETED',
      'COMPLETE',
      'CONFIRMED',
      'APPROVED',
      'VERIFIED',
      'PAID',
      'SETTLED',
      'TS',
    ].includes(upper)
  ) {
    return { verified: true, status: 'COMPLETED' };
  }
  if (
    [
      'FAILED',
      'FAILURE',
      'DECLINED',
      'REJECTED',
      'CANCELLED',
      'CANCELED',
      'UNSUCCESSFUL',
      'ABORTED',
      'ERROR',
      'VOIDED',
      'EXPIRED',
      'TIMEOUT',
      'TF',
      'REVERSED',
      'INSUFFICIENT_FUNDS',
      'INSUFFICIENT_BALANCE',
      'LOW_BALANCE',
      'NOT_ENOUGH_FUNDS',
    ].includes(upper)
  ) {
    return { verified: false, status: 'FAILED' };
  }
  return { verified: false, status: 'PENDING' };
}

function extractPesajetPayload(data: Record<string, any>): Record<string, any> {
  for (const key of ['data', 'result', 'response', 'payload'] as const) {
    const candidate = data[key];
    if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
      const inner = candidate as Record<string, any>;
      if (inner.payment && typeof inner.payment === 'object' && !Array.isArray(inner.payment)) {
        return inner.payment as Record<string, any>;
      }
      if (inner.transaction && typeof inner.transaction === 'object' && !Array.isArray(inner.transaction)) {
        return inner.transaction as Record<string, any>;
      }
      return inner;
    }
  }
  if (data.payment && typeof data.payment === 'object' && !Array.isArray(data.payment)) {
    return data.payment as Record<string, any>;
  }
  if (data.transaction && typeof data.transaction === 'object' && !Array.isArray(data.transaction)) {
    return data.transaction as Record<string, any>;
  }
  return data;
}

function collectPesajetReferences(
  payload: Record<string, any>,
  fallback: string
): string[] {
  const rawList = [
    payload.reference,
    payload.externalReference,
    payload.external_reference,
    payload.merchantReference,
    payload.merchant_reference,
    payload.transactionId,
    payload.transaction_id,
    payload.id,
    payload.providerReference,
    payload.provider_reference,
    fallback,
  ];
  const unique: string[] = [];
  for (const item of rawList) {
    if (typeof item === 'string' && item.trim()) {
      const clean = item.trim();
      if (!unique.includes(clean)) unique.push(clean);
    } else if (typeof item === 'number' && Number.isFinite(item)) {
      const clean = String(item);
      if (!unique.includes(clean)) unique.push(clean);
    }
  }
  return unique;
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
  validateCredentials(provider, cleanCredentials, resolved);
  const base = pesajetBase(cleanCredentials.mode, cleanCredentials.apiBaseUrl);
  const { response, data } = await pesajetRequest(
    cleanCredentials,
    `${base}/payments/preview?amount=1000&provider=mtn&type=COLLECTION`,
    { method: 'GET' }
  );
  if (response.ok) {
    return;
  }
  if (response.status === 400 || response.status === 404 || response.status === 405) {
    const probe = await pesajetRequest(
      cleanCredentials,
      `${base}/payments/00000000-0000-0000-0000-000000000000`,
      { method: 'GET' }
    );
    const isJsonResponse = typeof probe.data._rawErrorText !== 'string';
    if (probe.response.ok || (probe.response.status === 404 && isJsonResponse)) {
      return;
    }
    if (probe.response.status === 401 || probe.response.status === 403 || probe.response.status >= 500) {
      throw providerError('PesaJet', probe.response.status, probe.data);
    }
  }
  if (response.status === 401 || response.status === 403) {
    const detail = sanitizeFailureReason(data.message) || sanitizeFailureReason(data.error);
    throw new Error(
      `PesaJet rejected the API keys (HTTP ${response.status})${detail ? `: ${detail}` : ''}. Verify your live Public/Secret keys and API Base URL.`
    );
  }
  throw providerError('PesaJet', response.status, data);
}

function toAlphanumericTransactionRef(raw: string, fallbackPrefix: string, maxLen = 64): string {
  const safePrefix = fallbackPrefix.replace(/[^a-zA-Z0-9]/g, '') || 'TX';
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, maxLen);
  if (cleaned) return cleaned;
  return `${safePrefix}${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`.slice(0, maxLen);
}

function doesStatusMatchOrderReference(order: SignedPaymentOrder, status: GatewayPaymentStatus): boolean {
  const candidateRefs = new Set<string>();
  if (typeof status.reference === 'string' && status.reference.trim()) {
    candidateRefs.add(status.reference.trim());
  }
  if (Array.isArray(status.alternateReferences)) {
    for (const ref of status.alternateReferences) {
      if (typeof ref === 'string' && ref.trim()) candidateRefs.add(ref.trim());
    }
  }
  if (candidateRefs.has(order.reference)) return true;
  if (order.providerReference && candidateRefs.has(order.providerReference)) return true;
  if (order.provider === DEFAULT_PAYMENT_GATEWAY_ID) {
    const normalizedOrderRef = String(order.reference || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 64);
    if (normalizedOrderRef.length >= 6 && candidateRefs.has(normalizedOrderRef)) {
      return true;
    }
  }
  return false;
}

export async function startGatewayPayment(input: GatewayPaymentInput): Promise<GatewayPaymentStart> {
  const { provider, credentials, phone, network, reference, ipnUrl } = input;
  if (!isPresetProviderId(provider)) {
    throw new Error('This payment gateway is not supported. Only PesaJet is enabled.');
  }
  const amountValue = normalizePaymentAmount(input.amountUgx);
  const currency = normalizePaymentCurrency(input.currency);
  const description = (input.description || `wanluomovies ${amountValue} ${currency} payment`)
    .trim()
    .slice(0, 100);
  const mode = credentials.mode;

  if (!phone || !phone.trim()) {
    throw new Error('Enter your MTN MoMo or Airtel Money phone number to approve payment.');
  }
  const phoneNumber = normalizePesajetUgandaPhone(phone);
  const resolvedNetwork = resolvePesajetNetwork(phone, network);
  const base = pesajetBase(mode, credentials.apiBaseUrl);
  const externalRef = toAlphanumericTransactionRef(reference, 'PJ', 64);
  const safeDescription = sanitizePesajetDescription(description, 'Wanluomovies payment');
  const safeCallbackUrl = safePesajetCallbackUrl(ipnUrl);
  const { response, data } = await pesajetRequest(credentials, `${base}/payments`, {
    method: 'POST',
    headers: {
      'Idempotency-Key': externalRef,
    },
    body: JSON.stringify({
      type: 'COLLECTION',
      amount: Math.round(amountValue),
      currency,
      phoneNumber,
      provider: resolvedNetwork,
      reference: externalRef,
      description: safeDescription,
      ...(safeCallbackUrl ? { metadata: { callbackUrl: safeCallbackUrl } } : {}),
    }),
  });
  if (!response.ok) {
    throw providerError('PesaJet', response.status, data);
  }
  const payload = extractPesajetPayload(data);
  const providerRefRaw =
    payload.transactionId ?? payload.id ?? payload.transaction_id ?? payload.reference ?? externalRef;
  const providerReference = String(providerRefRaw || externalRef).trim();
  return {
    providerReference,
    mode: 'push',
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
  _gatewayDef?: PaymentGatewayDefinition,
  fallbackReference?: string
): Promise<GatewayPaymentStatus> {
  if (!isPresetProviderId(provider)) {
    throw new Error('This payment gateway is not supported. Only PesaJet is enabled.');
  }

  const base = pesajetBase(credentials.mode, credentials.apiBaseUrl);
  const lookupRefs = [providerReference];
  if (fallbackReference && fallbackReference.trim() && fallbackReference.trim() !== providerReference.trim()) {
    lookupRefs.push(fallbackReference.trim());
  }
  let response: Response | null = null;
  let data: Record<string, any> = {};
  let matchedLookupRef = providerReference;
  for (const ref of lookupRefs) {
    const attempt = await pesajetRequest(
      credentials,
      `${base}/payments/${encodeURIComponent(ref)}`,
      { method: 'GET' }
    );
    response = attempt.response;
    data = attempt.data;
    matchedLookupRef = ref;
    if (attempt.response.ok || ![404, 409].includes(attempt.response.status)) {
      break;
    }
  }
  if (!response || !response.ok) {
    if (response && [404, 409].includes(response.status)) {
      return { verified: false, status: 'PENDING', amount: null, currency: null, reference: null };
    }
    throw providerError('PesaJet', response?.status ?? 502, data);
  }
  const payload = extractPesajetPayload(data);
  const mapped = mapPesajetStatus(
    payload.status ??
      payload.paymentStatus ??
      payload.payment_status ??
      payload.transactionStatus ??
      payload.transaction_status ??
      payload.state ??
      data.status
  );
  const parsedAmount = parseFlexibleAmount(
    payload.amount ??
      payload.totalAmount ??
      payload.total_amount ??
      payload.grossAmount ??
      payload.gross_amount ??
      payload.paidAmount ??
      payload.paid_amount ??
      data.amount ??
      data.totalAmount ??
      data.grossAmount ??
      data.paidAmount
  );
  const rawCurrency =
    typeof payload.currency === 'string' && payload.currency.trim()
      ? payload.currency.trim().toUpperCase()
      : typeof data.currency === 'string' && data.currency.trim()
      ? data.currency.trim().toUpperCase()
      : 'UGX';
  const allRefs = collectPesajetReferences(payload, matchedLookupRef);
  const refOut = allRefs[0] || providerReference;
  const pesajetReason = mapped.verified ? null : extractPesajetReason(payload, data);
  return {
    verified: mapped.verified,
    status: mapped.status,
    amount: parsedAmount,
    currency: rawCurrency,
    reference: refOut,
    ...(allRefs.length > 0 ? { alternateReferences: allRefs } : {}),
    ...(pesajetReason ? { reason: pesajetReason } : {}),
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
    (order.payerPhone !== undefined &&
      (typeof order.payerPhone !== 'string' ||
        order.payerPhone.length < 7 ||
        order.payerPhone.length > 32 ||
        !/^[0-9+()\- ]{7,32}$/.test(order.payerPhone))) ||
    Date.now() - order.issuedAt > 3 * 24 * 60 * 60 * 1000
  ) {
    throw new Error('Payment order is expired or does not belong to this account.');
  }
  return order;
}

export function isGatewayPaymentVerified(order: SignedPaymentOrder, status: GatewayPaymentStatus): boolean {
  const expectedCurrency = normalizePaymentCurrency(order.currency);
  const matchesReference = doesStatusMatchOrderReference(order, status);
  return (
    status.verified &&
    status.amount !== null &&
    Number.isFinite(status.amount) &&
    Math.round(status.amount * 100) === Math.round(order.amountUgx * 100) &&
    status.currency?.toUpperCase() === expectedCurrency &&
    matchesReference
  );
}

/**
 * Verifies a payment against a server-signed chosen plan order (movie purchase or subscription).
 * Allows amount differences (e.g. fees, rounding, or omitted amount in gateway response) and
 * omitted currency while strictly requiring provider confirmation, matching reference, and
 * matching explicit currency. Custom-amount orders stay strict.
 */
export function isChosenPlanPaymentVerified(
  order: SignedPaymentOrder,
  status: GatewayPaymentStatus
): boolean {
  if (order.planId === 'custom-amount') {
    return isGatewayPaymentVerified(order, status);
  }
  const expectedCurrency = normalizePaymentCurrency(order.currency);
  const matchesReference = doesStatusMatchOrderReference(order, status);
  const receivedCurrency = status.currency?.trim().toUpperCase() || '';
  const matchesCurrency = !receivedCurrency || receivedCurrency === expectedCurrency;
  return status.verified && matchesReference && matchesCurrency;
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

export async function initiatePesajetDisbursement(
  credentials: PaymentGatewayCredentials,
  params: {
    referenceId: string;
    phone: string;
    amountUgx: number;
    externalId: string;
    note?: string;
  }
): Promise<{ referenceId: string; status: 'PENDING' }> {
  const phoneNumber = normalizePesajetUgandaPhone(params.phone);
  const resolvedNetwork = resolvePesajetNetwork(params.phone);
  const cleanAmount = Math.round(Number(params.amountUgx));
  if (!Number.isFinite(cleanAmount) || cleanAmount < 100) {
    throw new Error('Disbursement amount must be at least 100 UGX.');
  }
  const base = pesajetBase(credentials.mode, credentials.apiBaseUrl);
  const reference = toAlphanumericTransactionRef(params.externalId || params.referenceId, 'PJD', 64);
  const idempotencyKey = toAlphanumericTransactionRef(params.referenceId, 'PJD', 64);
  const { response, data } = await pesajetRequest(
    credentials,
    `${base}/payments`,
    {
      method: 'POST',
      headers: {
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({
        type: 'DISBURSEMENT',
        amount: cleanAmount,
        currency: 'UGX',
        phoneNumber,
        provider: resolvedNetwork,
        reference,
        description: sanitizePesajetDescription(params.note, 'Wanluomovies commission payout'),
      }),
    },
    { preferSecretKey: true }
  );
  if (!response.ok) {
    throw providerError('PesaJet Disbursement', response.status, data);
  }
  const payload = extractPesajetPayload(data);
  const providerRef = String(payload.transactionId ?? payload.id ?? payload.reference ?? reference).trim();
  return { referenceId: providerRef || params.referenceId, status: 'PENDING' };
}

export async function queryPesajetDisbursement(
  credentials: PaymentGatewayCredentials,
  referenceId: string,
  fallbackReferenceId?: string
): Promise<{
  status: 'SUCCESSFUL' | 'FAILED' | 'PENDING';
  financialTransactionId: string;
  reason: string;
}> {
  const base = pesajetBase(credentials.mode, credentials.apiBaseUrl);
  const refs = [referenceId];
  if (fallbackReferenceId && fallbackReferenceId.trim() && fallbackReferenceId.trim() !== referenceId.trim()) {
    refs.push(fallbackReferenceId.trim());
  }
  let response: Response | null = null;
  let data: Record<string, any> = {};
  for (const ref of refs) {
    const attempt = await pesajetRequest(
      credentials,
      `${base}/payments/${encodeURIComponent(ref)}`,
      { method: 'GET' },
      { preferSecretKey: true }
    );
    response = attempt.response;
    data = attempt.data;
    if (attempt.response.ok || ![404, 409].includes(attempt.response.status)) {
      break;
    }
  }
  if (!response || !response.ok) {
    if (response && [404, 409].includes(response.status)) {
      return { status: 'PENDING', financialTransactionId: '', reason: '' };
    }
    throw providerError('PesaJet Disbursement', response?.status ?? 502, data);
  }
  const payload = extractPesajetPayload(data);
  const mapped = mapPesajetStatus(
    payload.status ?? payload.paymentStatus ?? payload.transactionStatus
  );
  const status: 'SUCCESSFUL' | 'FAILED' | 'PENDING' =
    mapped.status === 'COMPLETED' ? 'SUCCESSFUL' : mapped.status;
  const finTxId =
    typeof payload.providerReference === 'string' && payload.providerReference.trim()
      ? payload.providerReference.trim()
      : typeof payload.reference === 'string' && payload.reference.trim()
      ? payload.reference.trim()
      : typeof payload.transactionId === 'string' && payload.transactionId.trim()
      ? payload.transactionId.trim()
      : typeof payload.id === 'string' && payload.id.trim()
      ? payload.id.trim()
      : '';
  const reason = extractPesajetReason(payload, data) || '';
  return { status, financialTransactionId: finTxId, reason };
}
