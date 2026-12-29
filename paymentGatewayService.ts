import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {
  BUILTIN_GATEWAY_DEFINITIONS,
  isPresetProviderId,
  slugifyGatewayId,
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
let cachedPesapalIpn: { url: string; base: string; id: string } | null = null;

const GATEWAY_FIELDS: Record<PresetProviderId, string[]> = {
  pesapal: ['consumerKey', 'consumerSecret'],
  airtel: ['clientId', 'clientSecret'],
  mtn: ['apiUser', 'apiKey', 'subscriptionKey'],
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

function isValidGatewayIdFormat(id: string): boolean {
  return /^[a-z0-9][a-z0-9_-]{1,62}$/.test(id);
}

function isBlockedIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (!ip) return true;
  if (ip.startsWith('::ffff:')) {
    return isBlockedIpAddress(ip.slice('::ffff:'.length));
  }
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 0) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (net.isIPv6(ip)) {
    return (
      ip === '::' ||
      ip === '::1' ||
      ip.startsWith('fe8') ||
      ip.startsWith('fe9') ||
      ip.startsWith('fea') ||
      ip.startsWith('feb') ||
      ip.startsWith('fc') ||
      ip.startsWith('fd') ||
      ip.startsWith('ff')
    );
  }
  return true;
}

function isBlockedPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '::' ||
    host === '::1' ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('::ffff:')
  ) {
    return true;
  }
  if (net.isIP(host)) {
    return isBlockedIpAddress(host);
  }
  return !host.includes('.');
}

export async function assertSafeCustomGatewayUrl(rawUrl: string): Promise<URL> {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 500) {
    throw new Error('Gateway endpoint URL must be between 8 and 500 characters.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Enter a valid https:// URL for the gateway endpoint.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Gateway endpoint URLs must use https://.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Gateway endpoint URLs cannot contain embedded credentials.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (isBlockedPrivateHost(host)) {
    throw new Error('Private or local network URLs are not allowed for payment gateways.');
  }
  if (!net.isIP(host)) {
    const records = await dns.lookup(host, { all: true }).catch(() => []);
    if (records.length === 0) {
      throw new Error(`Unable to resolve host "${host}". Check the gateway URL.`);
    }
    for (const record of records) {
      if (isBlockedIpAddress(record.address)) {
        throw new Error('Gateway URL resolves to a restricted network address.');
      }
    }
  }
  return parsed;
}

export function validateCustomGatewayDefinitionInput(
  raw: Record<string, unknown>,
  existingCustomGateways: PaymentGatewayDefinition[] = []
): PaymentGatewayDefinition {
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (name.length < 1 || name.length > 80) {
    throw new Error('Enter a gateway name (1–80 characters).');
  }
  const description = typeof raw.description === 'string' ? raw.description.trim().slice(0, 240) : '';
  const requestedId = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().toLowerCase() : slugifyGatewayId(name);
  if (!isValidGatewayIdFormat(requestedId)) {
    throw new Error('Gateway ID must start with a letter or number and contain only lowercase letters, numbers, hyphens, or underscores.');
  }
  if (isPresetProviderId(requestedId) || requestedId === 'custom') {
    throw new Error(`"${requestedId}" is reserved for a built-in provider. Choose a different name or ID.`);
  }
  const checkoutMode = raw.checkoutMode === 'push' ? 'push' : 'redirect';
  const phoneRequired = raw.phoneRequired === true || checkoutMode === 'push';
  const networks = raw.networks === 'mtn-airtel' ? 'mtn-airtel' : 'none';

  const rawFields = Array.isArray(raw.fields) ? raw.fields : [];
  const fields: GatewayFieldDefinition[] = [];
  const seenFieldIds = new Set<string>();
  for (const item of rawFields.slice(0, 8)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawFid = typeof rec.id === 'string' ? rec.id.trim() : '';
    const fid = rawFid.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 48);
    const label = typeof rec.label === 'string' ? rec.label.trim().slice(0, 64) : '';
    const type =
      rec.type === 'password' || rec.type === 'environment' || rec.type === 'text' ? rec.type : 'text';
    if (!fid || !label || seenFieldIds.has(fid)) continue;
    seenFieldIds.add(fid);
    fields.push({ id: fid, label, type, optional: rec.optional === true });
  }
  if (fields.length === 0) {
    throw new Error('Add at least one credential field for this gateway.');
  }

  const rawCfg = (raw.customConfig && typeof raw.customConfig === 'object' ? raw.customConfig : {}) as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const initializeUrl = str(rawCfg.initializeUrl, 500);
  const statusUrl = str(rawCfg.statusUrl, 500);
  const healthUrl = str(rawCfg.healthUrl, 500);
  const statusMethod = rawCfg.statusMethod === 'POST' ? 'POST' : 'GET';
  const authScheme =
    rawCfg.authScheme === 'x-api-key' ||
    rawCfg.authScheme === 'basic' ||
    rawCfg.authScheme === 'custom-header' ||
    rawCfg.authScheme === 'bearer'
      ? rawCfg.authScheme
      : 'bearer';
  const authHeaderName = str(rawCfg.authHeaderName, 64);
  const credentialField = str(rawCfg.credentialField, 64);
  const secondaryCredentialField = str(rawCfg.secondaryCredentialField, 64);

  if (!/^https:\/\/[^\s]+$/.test(initializeUrl) || initializeUrl.length < 8) {
    throw new Error('Initialize URL must be a valid https:// URL.');
  }
  if (!/^https:\/\/[^\s]+$/.test(statusUrl) || statusUrl.length < 8) {
    throw new Error('Status check URL must be a valid https:// URL.');
  }
  if (healthUrl && !/^https:\/\/[^\s]+$/.test(healthUrl)) {
    throw new Error('Health check URL must be blank or a valid https:// URL.');
  }
  if (authScheme === 'custom-header' && !/^[a-zA-Z0-9-]{2,64}$/.test(authHeaderName)) {
    throw new Error('Enter a valid HTTP header name (e.g. X-Merchant-Key) for custom header auth.');
  }
  if (!credentialField || !fields.some((f) => f.id === credentialField)) {
    throw new Error('Select a valid primary credential field.');
  }
  if (secondaryCredentialField && !fields.some((f) => f.id === secondaryCredentialField)) {
    throw new Error('Selected secondary credential field does not exist in this gateway.');
  }

  const customConfig: CustomGatewayConfig = {
    initializeUrl,
    statusUrl,
    healthUrl,
    statusMethod,
    authScheme,
    authHeaderName,
    credentialField,
    secondaryCredentialField,
    redirectUrlPath: str(rawCfg.redirectUrlPath, 120),
    referencePath: str(rawCfg.referencePath, 120),
    statusPath: str(rawCfg.statusPath, 120),
    successValues: str(rawCfg.successValues, 120) || 'completed,success,successful,paid',
    amountPath: str(rawCfg.amountPath, 120),
    currencyPath: str(rawCfg.currencyPath, 120),
  };

  if (existingCustomGateways.some((g) => g.id === requestedId && g.kind !== 'custom')) {
    throw new Error('Cannot overwrite a built-in payment gateway.');
  }

  return {
    id: requestedId,
    name,
    description: description || `${checkoutMode === 'push' ? 'Mobile money push' : 'Hosted checkout'} via ${name}.`,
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

function sanitizeStoredCustomGateway(raw: unknown): PaymentGatewayDefinition | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  if (rec.kind !== 'custom') return null;
  try {
    return validateCustomGatewayDefinitionInput(rec);
  } catch {
    return null;
  }
}

function normalizeStore(parsed: Partial<GatewayCredentialStore> & { consumerKey?: string; consumerSecret?: string }): GatewayCredentialStore {
  if (parsed.credentials && typeof parsed.credentials === 'object') {
    const credentials: Record<string, PaymentGatewayCredentials> = {};
    for (const [id, creds] of Object.entries(parsed.credentials)) {
      if (!isValidGatewayIdFormat(id) || !creds || typeof creds !== 'object' || Array.isArray(creds)) continue;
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
      for (const [id, ts] of Object.entries(parsed.validatedAt)) {
        if (isValidGatewayIdFormat(id) && typeof ts === 'string' && ts.trim()) {
          validatedAt[id] = ts.trim();
        }
      }
    }
    const gateways: PaymentGatewayDefinition[] = [];
    const seenIds = new Set<string>();
    if (Array.isArray(parsed.gateways)) {
      for (const gw of parsed.gateways) {
        const clean = sanitizeStoredCustomGateway(gw);
        if (clean && !seenIds.has(clean.id)) {
          seenIds.add(clean.id);
          gateways.push(clean);
        }
      }
    }
    const activeGateway =
      typeof parsed.activeGateway === 'string' && isValidGatewayIdFormat(parsed.activeGateway)
        ? parsed.activeGateway
        : null;
    return { activeGateway, credentials, validatedAt, gateways };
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
  for (const id of Object.keys(store.credentials)) {
    if (store.credentials[id] && store.validatedAt[id]) {
      return true;
    }
  }
  return false;
}

export function isInitialGatewaySetupUnlocked(
  store: GatewayCredentialStore,
  firestoreActiveGatewayId?: string | null
): boolean {
  if (hasConfiguredGatewayCredentials(store)) return false;
  if (typeof firestoreActiveGatewayId === 'string') {
    const clean = firestoreActiveGatewayId.trim();
    if (clean === 'pesapal' || clean === 'airtel' || clean === 'mtn' || clean === 'pesajet') {
      return false;
    }
    if (store.gateways.some((g) => g.id === clean)) {
      return false;
    }
  }
  return true;
}

export function resolveGatewayDefinition(
  providerId: string,
  extraGateways?: PaymentGatewayDefinition[]
): PaymentGatewayDefinition | undefined {
  return (
    BUILTIN_GATEWAY_DEFINITIONS.find((gateway) => gateway.id === providerId) ||
    extraGateways?.find((gateway) => gateway.id === providerId)
  );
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
  gatewayDef?: PaymentGatewayDefinition
): void {
  const isCustom = gatewayDef?.kind === 'custom' && Boolean(gatewayDef.customConfig);
  if (!isPresetProviderId(provider) && !isCustom) {
    throw new Error('This payment gateway is not supported.');
  }
  for (const [key, value] of Object.entries(credentials)) {
    if (typeof value !== 'string') throw new Error('Credential values must be text.');
    if (value.length > 2048) throw new Error(`Credential field ${key} is too long.`);
  }
  if (isCustom && gatewayDef) {
    const missing = gatewayDef.fields.filter(
      (field) => field.type !== 'environment' && !field.optional && !credentials[field.id]?.trim()
    );
    if (missing.length) {
      throw new Error(`Complete required credential field: ${missing[0].label}.`);
    }
  } else if (isPresetProviderId(provider)) {
    const requiredFields = GATEWAY_FIELDS[provider];
    const missing = requiredFields.filter((field) => !credentials[field]?.trim());
    if (missing.length) throw new Error('Complete every required credential field.');
  }
  if (credentials.mode && !['live', 'sandbox'].includes(credentials.mode)) {
    throw new Error('Choose either live or sandbox mode.');
  }
}

function safeCheckoutRedirect(
  provider: PaymentGatewayId,
  rawUrl: unknown,
  gatewayDef?: PaymentGatewayDefinition
): string {
  if (typeof rawUrl !== 'string') throw new Error(`${provider} did not return a checkout URL.`);
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`${provider} returned an invalid checkout URL.`);
  }
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new Error(`${provider} returned an unsafe checkout URL.`);
  }
  if (provider === 'pesapal') {
    const allowed = host === 'pesapal.com' || host.endsWith('.pesapal.com');
    if (!allowed) {
      throw new Error(`${provider} returned an unsafe checkout URL.`);
    }
  } else if (gatewayDef?.kind === 'custom' && isBlockedPrivateHost(host)) {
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

function airtelBase(mode: string | undefined): string {
  return mode === 'sandbox' ? 'https://openapiuat.airtel.africa' : 'https://openapi.airtel.africa';
}

function normalizeAirtelCountry(raw: string | undefined): string {
  const cleaned = (raw || 'UG').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(cleaned) ? cleaned : 'UG';
}

function normalizeAirtelMsisdn(phone: string, country: string): string {
  const digits = phone.replace(/\D/g, '');
  if (country === 'UG') {
    if (/^256(7\d{8}|39\d{7})$/.test(digits)) return digits.slice(3);
    if (/^0(7\d{8}|39\d{7})$/.test(digits)) return digits.slice(1);
    if (/^(7\d{8}|39\d{7})$/.test(digits)) return digits;
    throw new Error('Enter a valid Airtel Money Uganda phone number (e.g. 0751 234 567 or 0701 234 567).');
  }
  if (digits.length < 7 || digits.length > 15) {
    throw new Error('Enter a valid mobile money phone number.');
  }
  return digits.replace(/^0+/, '');
}

async function airtelAccessToken(credentials: PaymentGatewayCredentials): Promise<string> {
  const base = airtelBase(credentials.mode);
  const { response, data } = await jsonRequest(`${base}/auth/oauth2/token`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      grant_type: 'client_credentials',
    }),
  });
  const token = data.access_token || data.data?.access_token;
  if (!response.ok || !token) {
    throw providerError('airtel', response.status, data);
  }
  return String(token);
}

function mtnBase(mode: string | undefined, apiBaseUrl: string | undefined): string {
  const override = (apiBaseUrl || '').trim().replace(/\/+$/, '');
  if (override) {
    let parsed: URL;
    try {
      parsed = new URL(override);
    } catch {
      throw new Error('MTN MoMo API Base URL override must be a valid https:// URL.');
    }
    const host = parsed.hostname.toLowerCase();
    const isAllowedHost =
      host === 'mtn.com' ||
      host.endsWith('.mtn.com') ||
      host === 'momo.africa' ||
      host.endsWith('.momo.africa');
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || !isAllowedHost) {
      throw new Error('MTN MoMo API Base URL override must be an https:// MTN host (*.mtn.com or *.momo.africa).');
    }
    return override;
  }
  return mode === 'sandbox' ? 'https://sandbox.momodeveloper.mtn.com' : 'https://proxy.momoapi.mtn.com';
}

function mtnTargetEnvironment(mode: string | undefined, customTarget: string | undefined): string {
  if (mode === 'sandbox') return 'sandbox';
  const cleaned = (customTarget || '').trim();
  return cleaned && /^[a-z0-9_-]{2,40}$/i.test(cleaned) ? cleaned : 'mtnuganda';
}

function mtnCurrencyForMode(mode: string | undefined, requestedCurrency: string): string {
  // MTN MoMo Sandbox only accepts EUR test currency; live mtnuganda uses UGX.
  if (mode === 'sandbox') return 'EUR';
  return normalizePaymentCurrency(requestedCurrency || 'UGX');
}

function normalizeMtnUgandaMsisdn(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (/^256(7\d{8}|39\d{7})$/.test(digits)) return digits;
  if (/^0(7\d{8}|39\d{7})$/.test(digits)) return `256${digits.slice(1)}`;
  if (/^(7\d{8}|39\d{7})$/.test(digits)) return `256${digits}`;
  throw new Error('Enter a valid MTN MoMo Uganda phone number (e.g. 0771 234 567 or 0781 234 567).');
}

export function hasMtnDisbursementCredentials(credentials: PaymentGatewayCredentials | null | undefined): boolean {
  if (!credentials) return false;
  const subKey = (credentials.disbursementSubscriptionKey || '').trim();
  const apiUser = (credentials.disbursementApiUser || credentials.apiUser || '').trim();
  const apiKey = (credentials.disbursementApiKey || credentials.apiKey || '').trim();
  return Boolean(subKey && apiUser && apiKey);
}

async function mtnAccessToken(
  product: 'collection' | 'disbursement',
  credentials: PaymentGatewayCredentials
): Promise<string> {
  const base = mtnBase(credentials.mode, credentials.apiBaseUrl);
  const apiUser =
    product === 'disbursement'
      ? (credentials.disbursementApiUser || credentials.apiUser || '').trim()
      : (credentials.apiUser || '').trim();
  const apiKey =
    product === 'disbursement'
      ? (credentials.disbursementApiKey || credentials.apiKey || '').trim()
      : (credentials.apiKey || '').trim();
  const subscriptionKey =
    product === 'disbursement'
      ? (credentials.disbursementSubscriptionKey || '').trim()
      : (credentials.subscriptionKey || '').trim();

  if (!apiUser || !apiKey || !subscriptionKey) {
    throw new Error(
      product === 'disbursement'
        ? 'Add your MTN MoMo Disbursement Subscription Key in Admin Settings → Payment gateways first.'
        : 'Complete MTN MoMo Collection API User, API Key, and Subscription Key.'
    );
  }

  const basic = Buffer.from(`${apiUser}:${apiKey}`, 'utf8').toString('base64');
  const { response, data } = await jsonRequest(`${base}/${product}/token/`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Ocp-Apim-Subscription-Key': subscriptionKey,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
  });
  const token = data.access_token;
  if (!response.ok || !token) {
    const label = product === 'disbursement' ? 'MTN MoMo Disbursement' : 'MTN MoMo Collection';
    throw providerError(label, response.status, data);
  }
  return String(token);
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

function safeDotPathGet(obj: unknown, pathExpr: string): unknown {
  const clean = pathExpr.trim();
  if (!clean) return undefined;
  const parts = clean.split('.').filter(Boolean);
  let current: unknown = obj;
  for (const part of parts) {
    if (part === '__proto__' || part === 'constructor' || part === 'prototype') {
      return undefined;
    }
    if (current === null || typeof current !== 'object') return undefined;
    if (!Object.prototype.hasOwnProperty.call(current, part)) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function buildCustomAuthHeaders(
  cfg: CustomGatewayConfig,
  credentials: PaymentGatewayCredentials
): Record<string, string> {
  const primary = (credentials[cfg.credentialField] || '').trim();
  const secondary = cfg.secondaryCredentialField ? (credentials[cfg.secondaryCredentialField] || '').trim() : '';
  if (!primary) throw new Error('Primary gateway credential is missing.');

  if (cfg.authScheme === 'x-api-key') {
    return { 'X-API-Key': primary };
  }
  if (cfg.authScheme === 'basic') {
    const encoded = Buffer.from(`${primary}:${secondary}`, 'utf8').toString('base64');
    return { Authorization: `Basic ${encoded}` };
  }
  if (cfg.authScheme === 'custom-header') {
    const headerName = cfg.authHeaderName.trim();
    if (!/^[a-zA-Z0-9-]{2,64}$/.test(headerName)) {
      throw new Error('Custom authentication header name is invalid.');
    }
    return { [headerName]: primary };
  }
  return { Authorization: `Bearer ${primary}` };
}

async function customGatewayJsonRequest(
  rawUrl: string,
  init: RequestInit
): Promise<{ response: Response; data: Record<string, any> }> {
  const validated = await assertSafeCustomGatewayUrl(rawUrl);
  const response = await fetch(validated.toString(), {
    ...init,
    redirect: 'manual',
    signal: init.signal ?? AbortSignal.timeout(12000),
  });
  if (response.status >= 300 && response.status < 400) {
    throw new Error('Custom gateway endpoint must not redirect to another URL.');
  }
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

async function testCustomGatewayCredentials(
  gatewayDef: PaymentGatewayDefinition,
  credentials: PaymentGatewayCredentials
): Promise<void> {
  const cfg = gatewayDef.customConfig;
  if (!cfg) throw new Error('Custom gateway configuration is missing.');
  const authHeaders = buildCustomAuthHeaders(cfg, credentials);
  await assertSafeCustomGatewayUrl(cfg.initializeUrl);
  await assertSafeCustomGatewayUrl(cfg.statusUrl.replaceAll('{{reference}}', 'health-check-probe'));

  if (cfg.healthUrl) {
    const { response, data } = await customGatewayJsonRequest(cfg.healthUrl, {
      method: 'GET',
      headers: { Accept: 'application/json', ...authHeaders },
    });
    if (response.status === 401 || response.status === 403 || response.status >= 500) {
      throw providerError(gatewayDef.name, response.status, data);
    }
  }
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
  if (provider === 'pesapal') {
    await pesapalAccessToken(cleanCredentials);
    return;
  }
  if (provider === 'airtel') {
    await airtelAccessToken(cleanCredentials);
    return;
  }
  if (provider === 'mtn') {
    await mtnAccessToken('collection', cleanCredentials);
    if (cleanCredentials.disbursementSubscriptionKey?.trim()) {
      await mtnAccessToken('disbursement', cleanCredentials);
    }
    return;
  }
  if (provider === 'pesajet') {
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
  if (resolved?.kind === 'custom') {
    await testCustomGatewayCredentials(resolved, cleanCredentials);
    return;
  }
  throw new Error('This payment gateway is not supported.');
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
  if (order.provider === 'airtel' || order.provider === 'pesajet') {
    const maxLen = order.provider === 'airtel' ? 32 : 64;
    const normalizedOrderRef = String(order.reference || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, maxLen);
    if (normalizedOrderRef.length >= 6 && candidateRefs.has(normalizedOrderRef)) {
      return true;
    }
  }
  return false;
}

export async function startGatewayPayment(input: GatewayPaymentInput): Promise<GatewayPaymentStart> {
  const { provider, gateway, credentials, email, displayName, phone, network, reference, callbackUrl, ipnUrl } = input;
  const resolved = gateway || resolveGatewayDefinition(provider);
  const isCustom = resolved?.kind === 'custom' && Boolean(resolved.customConfig);
  if (!isPresetProviderId(provider) && !isCustom) {
    throw new Error('This payment gateway is not supported.');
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

  if (provider === 'airtel') {
    const country = normalizeAirtelCountry(credentials.country);
    const airtelCurrency = normalizePaymentCurrency(credentials.currency || currency);
    if (!phone || !phone.trim()) {
      throw new Error('Enter your Airtel Money phone number to approve payment.');
    }
    const msisdn = normalizeAirtelMsisdn(phone, country);
    const base = airtelBase(mode);
    const token = await airtelAccessToken(credentials);
    const txnId = toAlphanumericTransactionRef(reference, 'WL', 32);
    const { response, data } = await jsonRequest(`${base}/merchant/v1/payments/`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Country': country,
        'X-Currency': airtelCurrency,
      },
      body: JSON.stringify({
        reference: description.slice(0, 64),
        subscriber: {
          country,
          currency: airtelCurrency,
          msisdn,
        },
        transaction: {
          amount: amountValue,
          country,
          currency: airtelCurrency,
          id: txnId,
        },
      }),
    });
    const statusObj = (data.status && typeof data.status === 'object' ? data.status : {}) as Record<string, unknown>;
    const success = statusObj.success !== false;
    const providerTxId =
      typeof data.data?.transaction?.id === 'string' && data.data.transaction.id.trim()
        ? data.data.transaction.id.trim()
        : txnId;
    if (!response.ok || !success) {
      const msg =
        typeof statusObj.message === 'string' && statusObj.message.trim()
          ? statusObj.message.trim()
          : '';
      throw providerError('airtel', response.status, msg ? { ...data, message: msg } : data);
    }
    return {
      providerReference: providerTxId,
      mode: 'push',
    };
  }

  if (provider === 'mtn') {
    if (!phone || !phone.trim()) {
      throw new Error('Enter your MTN MoMo phone number to approve payment.');
    }
    const msisdn = normalizeMtnUgandaMsisdn(phone);
    const mtnCurrency = mtnCurrencyForMode(mode, currency);
    const base = mtnBase(mode, credentials.apiBaseUrl);
    const targetEnv = mtnTargetEnvironment(mode, credentials.targetEnvironment);
    const token = await mtnAccessToken('collection', credentials);
    const referenceId = crypto.randomUUID();
    const externalId = reference.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || referenceId;
    const { response, data } = await jsonRequest(`${base}/collection/v1_0/requesttopay`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Reference-Id': referenceId,
        'X-Target-Environment': targetEnv,
        'Ocp-Apim-Subscription-Key': (credentials.subscriptionKey || '').trim(),
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: String(Math.round(amountValue)),
        currency: mtnCurrency,
        externalId,
        payer: {
          partyIdType: 'MSISDN',
          partyId: msisdn,
        },
        payerMessage: description.slice(0, 80) || 'Subscription payment',
        payeeNote: externalId.slice(0, 80),
      }),
    });
    if (response.status !== 202 && !response.ok) {
      throw providerError('MTN MoMo', response.status, data);
    }
    return {
      providerReference: referenceId,
      mode: 'push',
    };
  }

  if (provider === 'pesajet') {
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

  if (isCustom && resolved?.customConfig) {
    const cfg = resolved.customConfig;
    const authHeaders = buildCustomAuthHeaders(cfg, credentials);
    const { response, data } = await customGatewayJsonRequest(cfg.initializeUrl, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify({
        reference,
        amount: amountValue,
        currency,
        description,
        email,
        name: displayName,
        ...(cleanPhoneNumber ? { phone: cleanPhoneNumber, msisdn: cleanPhoneNumber } : {}),
        ...(network ? { network } : {}),
        callback_url: callbackUrl,
        webhook_url: ipnUrl,
      }),
    });
    if (!response.ok) {
      throw providerError(resolved.name, response.status, data);
    }
    const rawRef = cfg.referencePath ? safeDotPathGet(data, cfg.referencePath) : undefined;
    const providerReference =
      typeof rawRef === 'string' && rawRef.trim()
        ? rawRef.trim()
        : typeof rawRef === 'number'
        ? String(rawRef)
        : reference;

    if (resolved.checkoutMode === 'redirect') {
      const rawRedirect = cfg.redirectUrlPath ? safeDotPathGet(data, cfg.redirectUrlPath) : undefined;
      return {
        providerReference,
        redirectUrl: safeCheckoutRedirect(resolved.name, rawRedirect, resolved),
        mode: 'redirect',
      };
    }
    return {
      providerReference,
      mode: 'push',
    };
  }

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
    redirectUrl: safeCheckoutRedirect(provider, data.redirect_url, resolved),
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
  gatewayDef?: PaymentGatewayDefinition,
  fallbackReference?: string
): Promise<GatewayPaymentStatus> {
  const resolved = gatewayDef || resolveGatewayDefinition(provider);
  const isCustom = resolved?.kind === 'custom' && Boolean(resolved.customConfig);
  if (!isPresetProviderId(provider) && !isCustom) {
    throw new Error('This payment gateway is not supported.');
  }

  if (provider === 'airtel') {
    const country = normalizeAirtelCountry(credentials.country);
    const currency = normalizePaymentCurrency(credentials.currency);
    const base = airtelBase(credentials.mode);
    const token = await airtelAccessToken(credentials);
    const { response, data } = await jsonRequest(
      `${base}/standard/v1/payments/${encodeURIComponent(providerReference)}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'X-Country': country,
          'X-Currency': currency,
        },
      }
    );
    if (!response.ok) {
      if ([404, 409].includes(response.status)) {
        return { verified: false, status: 'PENDING', amount: null, currency: null, reference: null };
      }
      throw providerError('airtel', response.status, data);
    }
    const tx = (data.data?.transaction && typeof data.data.transaction === 'object'
      ? data.data.transaction
      : {}) as Record<string, unknown>;
    const rawStatus = String(tx.status || '').toUpperCase();
    const mappedStatus =
      rawStatus === 'TS'
        ? 'COMPLETED'
        : rawStatus === 'TF'
        ? 'FAILED'
        : rawStatus === 'TA' || rawStatus === 'TIP' || !rawStatus
        ? 'PENDING'
        : rawStatus;
    const rawAmount = tx.amount;
    const parsedAmount = rawAmount !== undefined && rawAmount !== null ? Number(rawAmount) : null;
    const txId = typeof tx.id === 'string' && tx.id.trim() ? tx.id.trim() : providerReference;
    const airtelReason =
      rawStatus === 'TS'
        ? null
        : sanitizeFailureReason(tx.message) ||
          sanitizeFailureReason(
            data.status && typeof data.status === 'object'
              ? (data.status as Record<string, unknown>).message
              : null
          );
    return {
      verified: rawStatus === 'TS',
      status: mappedStatus,
      amount: parsedAmount !== null && Number.isFinite(parsedAmount) ? parsedAmount : null,
      currency: typeof tx.currency === 'string' && tx.currency.trim() ? tx.currency.trim().toUpperCase() : currency,
      reference: txId,
      ...(airtelReason ? { reason: airtelReason } : {}),
    };
  }

  if (provider === 'mtn') {
    const base = mtnBase(credentials.mode, credentials.apiBaseUrl);
    const targetEnv = mtnTargetEnvironment(credentials.mode, credentials.targetEnvironment);
    const token = await mtnAccessToken('collection', credentials);
    const { response, data } = await jsonRequest(
      `${base}/collection/v1_0/requesttopay/${encodeURIComponent(providerReference)}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Target-Environment': targetEnv,
          'Ocp-Apim-Subscription-Key': (credentials.subscriptionKey || '').trim(),
          Accept: 'application/json',
        },
      }
    );
    if (!response.ok) {
      if ([404, 409].includes(response.status)) {
        return { verified: false, status: 'PENDING', amount: null, currency: null, reference: null };
      }
      throw providerError('MTN MoMo', response.status, data);
    }
    const rawStatus = String(data.status || '').toUpperCase();
    const mappedStatus =
      rawStatus === 'SUCCESSFUL'
        ? 'COMPLETED'
        : rawStatus === 'FAILED' || rawStatus === 'REJECTED' || rawStatus === 'TIMEOUT'
        ? 'FAILED'
        : 'PENDING';
    const parsedAmount = data.amount !== undefined && data.amount !== null ? Number(data.amount) : null;
    const rawCurrency = typeof data.currency === 'string' && data.currency.trim() ? data.currency.trim().toUpperCase() : 'UGX';
    // In sandbox mode MTN returns EUR even when app plan is UGX; normalize match check by keeping rawCurrency when live.
    const reportedCurrency = credentials.mode === 'sandbox' && rawCurrency === 'EUR' ? 'UGX' : rawCurrency;
    const refOut =
      typeof data.financialTransactionId === 'string' && data.financialTransactionId.trim()
        ? data.financialTransactionId.trim()
        : providerReference;
    const mtnReason =
      rawStatus === 'SUCCESSFUL' ? null : sanitizeFailureReason(data.reason);
    return {
      verified: rawStatus === 'SUCCESSFUL',
      status: mappedStatus,
      amount: parsedAmount !== null && Number.isFinite(parsedAmount) ? parsedAmount : null,
      currency: reportedCurrency,
      reference: refOut,
      ...(mtnReason ? { reason: mtnReason } : {}),
    };
  }

  if (provider === 'pesajet') {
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

  if (isCustom && resolved?.customConfig) {
    const cfg = resolved.customConfig;
    const authHeaders = buildCustomAuthHeaders(cfg, credentials);
    const url = cfg.statusUrl.includes('{{reference}}')
      ? cfg.statusUrl.replaceAll('{{reference}}', encodeURIComponent(providerReference))
      : cfg.statusUrl;
    const init: RequestInit =
      cfg.statusMethod === 'POST'
        ? {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
              ...authHeaders,
            },
            body: JSON.stringify({ reference: providerReference }),
          }
        : {
            method: 'GET',
            headers: { Accept: 'application/json', ...authHeaders },
          };
    const { response, data } = await customGatewayJsonRequest(url, init);
    if (!response.ok) {
      if ([404, 409].includes(response.status)) {
        return { verified: false, status: 'PENDING', amount: null, currency: null, reference: null };
      }
      throw providerError(resolved.name, response.status, data);
    }
    const rawStatus = cfg.statusPath ? safeDotPathGet(data, cfg.statusPath) : undefined;
    const statusText = String(rawStatus || 'PENDING').trim().toUpperCase();
    const successSet = new Set(
      cfg.successValues
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
    );
    const rawAmount = cfg.amountPath ? safeDotPathGet(data, cfg.amountPath) : undefined;
    const numAmount = rawAmount !== undefined && rawAmount !== null ? Number(rawAmount) : null;
    const rawCurrency = cfg.currencyPath ? safeDotPathGet(data, cfg.currencyPath) : undefined;
    const rawRef = cfg.referencePath ? safeDotPathGet(data, cfg.referencePath) : undefined;
    const customVerified = successSet.has(statusText);
    const customReason = customVerified
      ? null
      : sanitizeFailureReason(data.reason) ||
        sanitizeFailureReason(data.failureReason) ||
        sanitizeFailureReason(data.message) ||
        sanitizeFailureReason(data.error);
    return {
      verified: customVerified,
      status: statusText || 'PENDING',
      amount: numAmount !== null && Number.isFinite(numAmount) ? numAmount : null,
      currency: typeof rawCurrency === 'string' && rawCurrency.trim() ? rawCurrency.trim().toUpperCase() : null,
      reference: typeof rawRef === 'string' && rawRef.trim() ? rawRef.trim() : typeof rawRef === 'number' ? String(rawRef) : null,
      ...(customReason ? { reason: customReason } : {}),
    };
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
  const pesapalVerified = data.status_code === 1 || description === 'COMPLETED';
  const pesapalReason = pesapalVerified
    ? null
    : sanitizeFailureReason(data.description) ||
      sanitizeFailureReason(data.error?.message) ||
      sanitizeFailureReason(data.payment_status_description);
  return {
    verified: pesapalVerified,
    status: description || 'PENDING',
    amount: Number.isFinite(Number(data.amount)) ? Number(data.amount) : null,
    currency: data.currency || null,
    reference: data.merchant_reference || null,
    ...(pesapalReason ? { reason: pesapalReason } : {}),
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

export async function initiateMtnDisbursement(
  credentials: PaymentGatewayCredentials,
  params: {
    referenceId: string;
    phone: string;
    amountUgx: number;
    externalId: string;
    note?: string;
  }
): Promise<{ referenceId: string; status: 'PENDING' }> {
  const msisdn = normalizeMtnUgandaMsisdn(params.phone);
  const cleanAmount = Math.round(Number(params.amountUgx));
  if (!Number.isFinite(cleanAmount) || cleanAmount < 100) {
    throw new Error('Disbursement amount must be at least 100 UGX.');
  }
  const currency = mtnCurrencyForMode(credentials.mode, 'UGX');
  const base = mtnBase(credentials.mode, credentials.apiBaseUrl);
  const targetEnv = mtnTargetEnvironment(credentials.mode, credentials.targetEnvironment);
  const token = await mtnAccessToken('disbursement', credentials);
  const { response, data } = await jsonRequest(`${base}/disbursement/v1_0/transfer`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'X-Reference-Id': params.referenceId,
      'X-Target-Environment': targetEnv,
      'Ocp-Apim-Subscription-Key': (credentials.disbursementSubscriptionKey || '').trim(),
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: String(cleanAmount),
      currency,
      externalId: params.externalId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || params.referenceId,
      payee: {
        partyIdType: 'MSISDN',
        partyId: msisdn,
      },
      payerMessage: (params.note || 'Commission payout').slice(0, 80),
      payeeNote: (params.note || 'Wanluomovies payout').slice(0, 80),
    }),
  });
  if (response.status !== 202 && !response.ok) {
    throw providerError('MTN MoMo Disbursement', response.status, data);
  }
  return { referenceId: params.referenceId, status: 'PENDING' };
}

export async function queryMtnDisbursement(
  credentials: PaymentGatewayCredentials,
  referenceId: string
): Promise<{
  status: 'SUCCESSFUL' | 'FAILED' | 'PENDING';
  financialTransactionId: string;
  reason: string;
}> {
  const base = mtnBase(credentials.mode, credentials.apiBaseUrl);
  const targetEnv = mtnTargetEnvironment(credentials.mode, credentials.targetEnvironment);
  const token = await mtnAccessToken('disbursement', credentials);
  const { response, data } = await jsonRequest(
    `${base}/disbursement/v1_0/transfer/${encodeURIComponent(referenceId)}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Target-Environment': targetEnv,
        'Ocp-Apim-Subscription-Key': (credentials.disbursementSubscriptionKey || '').trim(),
        Accept: 'application/json',
      },
    }
  );
  if (!response.ok) {
    if ([404, 409].includes(response.status)) {
      return { status: 'PENDING', financialTransactionId: '', reason: '' };
    }
    throw providerError('MTN MoMo Disbursement', response.status, data);
  }
  const raw = String(data.status || '').toUpperCase();
  const status =
    raw === 'SUCCESSFUL'
      ? 'SUCCESSFUL'
      : raw === 'FAILED' || raw === 'REJECTED' || raw === 'TIMEOUT'
      ? 'FAILED'
      : 'PENDING';
  const finTxId =
    typeof data.financialTransactionId === 'string' ? data.financialTransactionId.trim() : '';
  const reason =
    typeof data.reason === 'string'
      ? data.reason
      : data.reason && typeof data.reason === 'object' && typeof data.reason.message === 'string'
      ? data.reason.message
      : '';
  return { status, financialTransactionId: finTxId, reason };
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
