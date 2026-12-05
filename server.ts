import 'dotenv/config';
import crypto from 'crypto';
import express, { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import type { ReadableStream as NodeWebReadableStream } from 'stream/web';
import { fileURLToPath } from 'url';
const firebaseProjectId = process.env.VITE_FIREBASE_PROJECT_ID || '';
const firebaseApiKey = process.env.VITE_FIREBASE_API_KEY || '';
const firebaseDatabaseId = process.env.VITE_FIREBASE_DATABASE_ID || '(default)';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const UPLOADS_DIR = process.env.VERCEL
  ? path.join('/tmp', 'calmaleng-uploads')
  : path.resolve(__dirname, 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const BOOTSTRAPPED_ADMIN_EMAIL = 'dwonluomusic@gmail.com';
const ALLOWED_VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.ogg']);
const ALLOWED_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const MAX_VIDEO_BYTES = 250 * 1024 * 1024;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

type UgandaPlanId = '1-day' | '3-days' | '1-week' | '1-month';

const DEFAULT_PLAN_CATALOG: Record<UgandaPlanId, { title: string; amountUgx: number }> = {
  '1-day': { title: '1 Day', amountUgx: 4000 },
  '3-days': { title: '3 Days', amountUgx: 6000 },
  '1-week': { title: '1 Week', amountUgx: 20000 },
  '1-month': { title: '1 Month', amountUgx: 50000 },
};

interface PendingOrder {
  orderTrackingId: string;
  merchantReference: string;
  uid: string;
  email: string;
  planId: UgandaPlanId;
  planLabel: string;
  amountUgx: number;
  status: string;
  createdAt: number;
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
}

const pendingOrders = new Map<string, PendingOrder>();
let cachedIpnId: string | null = null;
let cachedIpnUrl: string | null = null;
let cachedIpnBaseUrl: string | null = null;

function getPesapalBaseUrl(): string {
  const envMode = (process.env.PESAPAL_ENV || 'live').toLowerCase();
  return envMode === 'sandbox'
    ? 'https://cybqa.pesapal.com/pesapalv3'
    : 'https://pay.pesapal.com/v3';
}

function isBlockedPrivateHostname(hostname: string): boolean {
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

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
    return false;
  }

  return !host.includes('.');
}

function validatePaymentBackendUrl(rawUrl?: string | null): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 500) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (isBlockedPrivateHostname(parsed.hostname)) return null;
    return trimmed.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

function isPesapalHost(urlStr: string): boolean {
  try {
    const host = new URL(urlStr).hostname.toLowerCase();
    return host === 'pay.pesapal.com' || host === 'cybqa.pesapal.com' || host.endsWith('.pesapal.com');
  } catch {
    return false;
  }
}

async function getLivePaymentBackendUrl(): Promise<string> {
  const fallback = getPesapalBaseUrl();
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseProjectId
    )}/databases/${encodeURIComponent(
      firebaseDatabaseId
    )}/documents/settings/payment`;
    const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
    if (!res.ok) return fallback;

    const docData = (await res.json()) as {
      fields?: {
        paymentBackendUrl?: { stringValue?: string };
      };
    };

    const configured = validatePaymentBackendUrl(docData.fields?.paymentBackendUrl?.stringValue);
    return configured || fallback;
  } catch {
    return fallback;
  }
}

interface PesapalCredentials {
  consumerKey: string;
  consumerSecret: string;
}

interface PesapalCredentialState {
  credentials: PesapalCredentials | null;
  source: 'admin' | 'environment' | 'none';
  expiresAt: number;
}

let cachedPesapalCredentialState: PesapalCredentialState | null = null;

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

function getCredentialEncryptionKey(): Buffer {
  const { key } = getSupabaseServiceConfig() || {};
  if (!key) throw new Error('Secure payment credential storage is not configured.');
  return Buffer.from(
    crypto.hkdfSync('sha256', Buffer.from(key), 'calmaleng-pesapal-credentials-v1', 'aes-256-gcm', 32)
  );
}

function encryptPesapalCredentials(credentials: PesapalCredentials): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getCredentialEncryptionKey(), iv);
  cipher.setAAD(Buffer.from('payment-gateway:pesapal:v1'));
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(credentials), 'utf8'),
    cipher.final(),
  ]);
  return JSON.stringify({
    version: 1,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: encrypted.toString('base64'),
  });
}

function decryptPesapalCredentials(payload: string): PesapalCredentials {
  const value = JSON.parse(payload) as {
    version?: number;
    iv?: string;
    tag?: string;
    data?: string;
  };
  if (value.version !== 1 || !value.iv || !value.tag || !value.data) {
    throw new Error('Stored Pesapal credentials have an unsupported format.');
  }
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getCredentialEncryptionKey(),
    Buffer.from(value.iv, 'base64')
  );
  decipher.setAAD(Buffer.from('payment-gateway:pesapal:v1'));
  decipher.setAuthTag(Buffer.from(value.tag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(value.data, 'base64')),
    decipher.final(),
  ]).toString('utf8');
  const credentials = JSON.parse(decrypted) as Partial<PesapalCredentials>;
  if (!credentials.consumerKey || !credentials.consumerSecret) {
    throw new Error('Stored Pesapal credentials are incomplete.');
  }
  return {
    consumerKey: credentials.consumerKey,
    consumerSecret: credentials.consumerSecret,
  };
}

async function readStoredPesapalCredentials(): Promise<PesapalCredentials | null> {
  const config = getSupabaseServiceConfig();
  if (!config) return null;
  const url = new URL('/rest/v1/payment_gateway_secrets', config.url);
  url.searchParams.set('provider', 'eq.pesapal');
  url.searchParams.set('select', 'encrypted_credentials');
  url.searchParams.set('limit', '1');
  const response = await fetch(url, {
    headers: {
      apikey: config.key,
      Authorization: `Bearer ${config.key}`,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok) throw new Error('Unable to read secure payment settings.');
  const rows = (await response.json()) as Array<{ encrypted_credentials?: string }>;
  const payload = rows[0]?.encrypted_credentials;
  return typeof payload === 'string' ? decryptPesapalCredentials(payload) : null;
}

async function getPesapalCredentialState(): Promise<PesapalCredentialState> {
  if (cachedPesapalCredentialState && cachedPesapalCredentialState.expiresAt > Date.now()) {
    return cachedPesapalCredentialState;
  }

  const envKey = (process.env.PESAPAL_CONSUMER_KEY || process.env.API_KEY_4 || '').trim();
  const envSecret = (process.env.PESAPAL_CONSUMER_SECRET || process.env.API_KEY_2_3 || '').trim();
  const envCredentials = envKey && envSecret
    ? { consumerKey: envKey, consumerSecret: envSecret }
    : null;

  try {
    const adminCredentials = await readStoredPesapalCredentials();
    cachedPesapalCredentialState = {
      credentials: adminCredentials || envCredentials,
      source: adminCredentials ? 'admin' : envCredentials ? 'environment' : 'none',
      expiresAt: Date.now() + 30_000,
    };
  } catch {
    cachedPesapalCredentialState = {
      credentials: envCredentials,
      source: envCredentials ? 'environment' : 'none',
      expiresAt: Date.now() + 5_000,
    };
  }
  return cachedPesapalCredentialState;
}

async function savePesapalCredentials(credentials: PesapalCredentials, updatedBy: string): Promise<void> {
  const config = getSupabaseServiceConfig();
  if (!config) throw new Error('Secure payment credential storage is not configured.');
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
      provider: 'pesapal',
      encrypted_credentials: encryptPesapalCredentials(credentials),
      updated_by: updatedBy,
      updated_at: new Date().toISOString(),
    }),
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error('Unable to save Pesapal credentials securely.');
  cachedPesapalCredentialState = {
    credentials,
    source: 'admin',
    expiresAt: Date.now() + 30_000,
  };
}

interface R2Credentials {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  publicUrl: string | null;
}

interface R2CredentialState {
  credentials: R2Credentials | null;
  source: 'admin' | 'environment' | 'none';
  expiresAt: number;
}

let cachedR2CredentialState: R2CredentialState | null = null;

function encryptR2Credentials(credentials: R2Credentials): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getCredentialEncryptionKey(), iv);
  cipher.setAAD(Buffer.from('payment-gateway:cloudflare-r2:v1'));
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(credentials), 'utf8'),
    cipher.final(),
  ]);
  return JSON.stringify({
    version: 1,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: encrypted.toString('base64'),
  });
}

function decryptR2Credentials(payload: string): R2Credentials {
  const value = JSON.parse(payload) as {
    version?: number;
    iv?: string;
    tag?: string;
    data?: string;
  };
  if (value.version !== 1 || !value.iv || !value.tag || !value.data) {
    throw new Error('Stored Cloudflare R2 credentials have an unsupported format.');
  }
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getCredentialEncryptionKey(),
    Buffer.from(value.iv, 'base64')
  );
  decipher.setAAD(Buffer.from('payment-gateway:cloudflare-r2:v1'));
  decipher.setAuthTag(Buffer.from(value.tag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(value.data, 'base64')),
    decipher.final(),
  ]).toString('utf8');
  const credentials = JSON.parse(decrypted) as Partial<R2Credentials>;
  if (
    !credentials.accountId ||
    !credentials.accessKeyId ||
    !credentials.secretAccessKey ||
    !credentials.bucket
  ) {
    throw new Error('Stored Cloudflare R2 credentials are incomplete.');
  }
  return {
    accountId: credentials.accountId,
    accessKeyId: credentials.accessKeyId,
    secretAccessKey: credentials.secretAccessKey,
    bucket: credentials.bucket,
    publicUrl: credentials.publicUrl || null,
  };
}

async function readStoredR2Credentials(): Promise<R2Credentials | null> {
  const config = getSupabaseServiceConfig();
  if (!config) return null;
  const url = new URL('/rest/v1/payment_gateway_secrets', config.url);
  url.searchParams.set('provider', 'eq.cloudflare-r2');
  url.searchParams.set('select', 'encrypted_credentials');
  url.searchParams.set('limit', '1');
  const response = await fetch(url, {
    headers: {
      apikey: config.key,
      Authorization: `Bearer ${config.key}`,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok) throw new Error('Unable to read secure Cloudflare settings.');
  const rows = (await response.json()) as Array<{ encrypted_credentials?: string }>;
  const payload = rows[0]?.encrypted_credentials;
  return typeof payload === 'string' ? decryptR2Credentials(payload) : null;
}

async function getR2CredentialState(): Promise<R2CredentialState> {
  if (cachedR2CredentialState && cachedR2CredentialState.expiresAt > Date.now()) {
    return cachedR2CredentialState;
  }

  const envAccountId = process.env.R2_ACCOUNT_ID?.trim() || '';
  const envAccessKeyId = process.env.R2_ACCESS_KEY_ID?.trim() || '';
  const envSecretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim() || '';
  const envBucket = process.env.R2_BUCKET_NAME?.trim() || '';
  const rawPublicUrl = process.env.R2_PUBLIC_URL?.trim() || '';
  const envCredentials = envAccountId && envAccessKeyId && envSecretAccessKey && envBucket
    ? {
        accountId: envAccountId,
        accessKeyId: envAccessKeyId,
        secretAccessKey: envSecretAccessKey,
        bucket: envBucket,
        publicUrl: rawPublicUrl ? validatePaymentBackendUrl(rawPublicUrl) : null,
      }
    : null;

  try {
    const adminCredentials = await readStoredR2Credentials();
    cachedR2CredentialState = {
      credentials: adminCredentials || envCredentials,
      source: adminCredentials ? 'admin' : envCredentials ? 'environment' : 'none',
      expiresAt: Date.now() + 30_000,
    };
  } catch {
    cachedR2CredentialState = {
      credentials: envCredentials,
      source: envCredentials ? 'environment' : 'none',
      expiresAt: Date.now() + 5_000,
    };
  }
  return cachedR2CredentialState;
}

async function saveR2Credentials(credentials: R2Credentials, updatedBy: string): Promise<void> {
  const config = getSupabaseServiceConfig();
  if (!config) throw new Error('Secure Cloudflare credential storage is not configured.');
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
      provider: 'cloudflare-r2',
      encrypted_credentials: encryptR2Credentials(credentials),
      updated_by: updatedBy,
      updated_at: new Date().toISOString(),
    }),
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error('Unable to save Cloudflare credentials securely.');
  cachedR2CredentialState = {
    credentials,
    source: 'admin',
    expiresAt: Date.now() + 30_000,
  };
}

async function deleteStoredR2Credentials(): Promise<void> {
  const config = getSupabaseServiceConfig();
  if (!config) throw new Error('Secure Cloudflare credential storage is not configured.');
  const url = new URL('/rest/v1/payment_gateway_secrets', config.url);
  url.searchParams.set('provider', 'eq.cloudflare-r2');
  const response = await fetch(url, {
    method: 'DELETE',
    headers: {
      apikey: config.key,
      Authorization: `Bearer ${config.key}`,
      Prefer: 'return=minimal',
    },
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error('Unable to remove stored Cloudflare credentials.');
  cachedR2CredentialState = null;
}

interface R2Config extends R2Credentials {
  host: string;
  source: 'admin' | 'environment';
}

function validateR2Credentials(credentials: R2Credentials): boolean {
  return Boolean(
    /^[a-zA-Z0-9_-]{8,64}$/.test(credentials.accountId) &&
    credentials.accessKeyId.length > 0 &&
    credentials.accessKeyId.length <= 512 &&
    credentials.secretAccessKey.length > 0 &&
    credentials.secretAccessKey.length <= 512 &&
    /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(credentials.bucket) &&
    (!credentials.publicUrl || validatePaymentBackendUrl(credentials.publicUrl))
  );
}

async function getR2Config(): Promise<R2Config | null> {
  const state = await getR2CredentialState();
  const credentials = state.credentials;
  if (!credentials || !validateR2Credentials(credentials)) return null;
  return {
    ...credentials,
    host: `${credentials.accountId}.r2.cloudflarestorage.com`,
    source: state.source === 'none' ? 'environment' : state.source,
  };
}

function validateR2ObjectKey(rawKey: string): string | null {
  const cleaned = rawKey.trim().replace(/^\/+/, '');
  if (!cleaned || cleaned.length > 400) return null;
  if (cleaned.includes('..') || cleaned.includes('\\') || /[\x00-\x1f]/.test(cleaned)) {
    return null;
  }
  if (!cleaned.startsWith('media/videos/') && !cleaned.startsWith('media/posters/')) {
    return null;
  }
  const filename = cleaned.split('/').pop() || '';
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
    return null;
  }
  return cleaned;
}

function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function encodeR2Path(rawPath: string): string {
  return rawPath
    .split('/')
    .map((seg) => encodeRfc3986(seg))
    .join('/');
}

function sha256Hex(data: string | Buffer): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: string | Buffer, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function getSigV4Dates(now = new Date()): { amzDate: string; dateStamp: string } {
  const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

function deriveR2SigningKey(secretAccessKey: string, dateStamp: string): Buffer {
  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, 'auto');
  const kService = hmacSha256(kRegion, 's3');
  return hmacSha256(kService, 'aws4_request');
}

function buildR2SignedHeaders(params: {
  config: R2Config;
  method: 'GET' | 'PUT' | 'DELETE' | 'HEAD';
  objectKey?: string;
  query?: Record<string, string>;
  payloadHash?: string;
  extraHeaders?: Record<string, string>;
}): { url: string; headers: Record<string, string> } {
  const {
    config,
    method,
    objectKey = '',
    query = {},
    payloadHash = 'UNSIGNED-PAYLOAD',
    extraHeaders = {},
  } = params;
  const { amzDate, dateStamp } = getSigV4Dates();
  const rawUriPath = objectKey ? `${config.bucket}/${objectKey}` : config.bucket;
  const canonicalUri = `/${encodeR2Path(rawUriPath)}`;

  const queryPairs = Object.entries(query)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`);
  const canonicalQuery = queryPairs.join('&');

  const baseHeaders: Record<string, string> = {
    host: config.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };

  for (const [k, v] of Object.entries(extraHeaders)) {
    if (v) {
      baseHeaders[k.toLowerCase()] = v.trim();
    }
  }

  const sortedHeaderKeys = Object.keys(baseHeaders).sort();
  const canonicalHeaders = sortedHeaderKeys
    .map((k) => `${k}:${baseHeaders[k]}\n`)
    .join('');
  const signedHeaders = sortedHeaderKeys.join(';');

  const canonicalRequest = [
    method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/auto/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = deriveR2SigningKey(config.secretAccessKey, dateStamp);
  const signature = crypto
    .createHmac('sha256', signingKey)
    .update(stringToSign)
    .digest('hex');

  const headers: Record<string, string> = {
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    Authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
  for (const [k, v] of Object.entries(extraHeaders)) {
    if (v) headers[k] = v;
  }

  const url = `https://${config.host}${canonicalUri}${canonicalQuery ? `?${canonicalQuery}` : ''}`;
  return { url, headers };
}

function createR2PresignedPutUrl(
  config: R2Config,
  objectKey: string,
  expiresSeconds = 900
): string {
  const { amzDate, dateStamp } = getSigV4Dates();
  const credentialScope = `${dateStamp}/auto/s3/aws4_request`;
  const canonicalUri = `/${encodeR2Path(`${config.bucket}/${objectKey}`)}`;

  const queryParams: Record<string, string> = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${config.accessKeyId}/${credentialScope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expiresSeconds),
    'X-Amz-SignedHeaders': 'host',
  };

  const canonicalQuery = Object.entries(queryParams)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .join('&');

  const canonicalHeaders = `host:${config.host}\n`;
  const canonicalRequest = [
    'PUT',
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = deriveR2SigningKey(config.secretAccessKey, dateStamp);
  const signature = crypto
    .createHmac('sha256', signingKey)
    .update(stringToSign)
    .digest('hex');

  return `https://${config.host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

function resolveR2AssetUrl(config: R2Config, objectKey: string): string {
  if (config.publicUrl) {
    return `${config.publicUrl}/${encodeR2Path(objectKey)}`;
  }
  return `/api/media/r2/${encodeR2Path(objectKey)}`;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function inferContentTypeFromExt(ext: string): string {
  const map: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.m4v': 'video/x-m4v',
    '.ogg': 'video/ogg',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
  };
  return map[ext] || 'application/octet-stream';
}

async function verifyFirebaseToken(
  authHeader?: string
): Promise<{ user: VerifiedFirebaseUser; idToken: string } | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) return null;

  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    }
  );

  if (!res.ok) return null;
  const data = (await res.json()) as {
    users?: Array<{
      localId?: string;
      email?: string;
      displayName?: string;
      emailVerified?: boolean;
    }>;
  };
  const user = data.users?.[0];
  if (!user?.localId || !user.email) return null;
  return {
    idToken,
    user: {
      uid: user.localId,
      email: user.email,
      displayName: user.displayName || user.email.split('@')[0] || 'Member',
      emailVerified: Boolean(user.emailVerified),
    },
  };
}

async function isServerAdmin(user: VerifiedFirebaseUser, idToken: string): Promise<boolean> {
  if (!user.emailVerified) return false;
  if (user.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) return true;

  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseProjectId
    )}/databases/${encodeURIComponent(
      firebaseDatabaseId
    )}/documents/admins/${encodeURIComponent(user.uid)}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(4000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function getLiveUgandaPlanCatalog(): Promise<
  Record<UgandaPlanId, { label: string; amountUgx: number }>
> {
  const buildResult = (amounts: Record<UgandaPlanId, number>) => ({
    '1-day': {
      label: `${DEFAULT_PLAN_CATALOG['1-day'].title} · ${amounts['1-day'].toLocaleString()} UGX`,
      amountUgx: amounts['1-day'],
    },
    '3-days': {
      label: `${DEFAULT_PLAN_CATALOG['3-days'].title} · ${amounts['3-days'].toLocaleString()} UGX`,
      amountUgx: amounts['3-days'],
    },
    '1-week': {
      label: `${DEFAULT_PLAN_CATALOG['1-week'].title} · ${amounts['1-week'].toLocaleString()} UGX`,
      amountUgx: amounts['1-week'],
    },
    '1-month': {
      label: `${DEFAULT_PLAN_CATALOG['1-month'].title} · ${amounts['1-month'].toLocaleString()} UGX`,
      amountUgx: amounts['1-month'],
    },
  });

  const fallbackAmounts: Record<UgandaPlanId, number> = {
    '1-day': DEFAULT_PLAN_CATALOG['1-day'].amountUgx,
    '3-days': DEFAULT_PLAN_CATALOG['3-days'].amountUgx,
    '1-week': DEFAULT_PLAN_CATALOG['1-week'].amountUgx,
    '1-month': DEFAULT_PLAN_CATALOG['1-month'].amountUgx,
  };

  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseProjectId
    )}/databases/${encodeURIComponent(
      firebaseDatabaseId
    )}/documents/settings/pricing`;
    const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
    if (!res.ok) return buildResult(fallbackAmounts);

    const docData = (await res.json()) as {
      fields?: {
        oneDayUgx?: { integerValue?: string };
        threeDaysUgx?: { integerValue?: string };
        oneWeekUgx?: { integerValue?: string };
        oneMonthUgx?: { integerValue?: string };
      };
    };

    const parseUgx = (raw: string | undefined, fallback: number): number => {
      const n = Number(raw);
      return Number.isInteger(n) && n >= 100 && n <= 100000000 ? n : fallback;
    };

    return buildResult({
      '1-day': parseUgx(docData.fields?.oneDayUgx?.integerValue, fallbackAmounts['1-day']),
      '3-days': parseUgx(docData.fields?.threeDaysUgx?.integerValue, fallbackAmounts['3-days']),
      '1-week': parseUgx(docData.fields?.oneWeekUgx?.integerValue, fallbackAmounts['1-week']),
      '1-month': parseUgx(docData.fields?.oneMonthUgx?.integerValue, fallbackAmounts['1-month']),
    });
  } catch {
    return buildResult(fallbackAmounts);
  }
}

async function requestPesapalToken(baseUrl: string): Promise<string> {
  const { credentials: creds } = await getPesapalCredentialState();
  if (!creds) {
    throw new Error(
      'Pesapal API credentials are not configured. Set PESAPAL_CONSUMER_KEY and PESAPAL_CONSUMER_SECRET, or provide API_KEY_4 and API_KEY_2_3.'
    );
  }

  const res = await fetch(`${baseUrl}/api/Auth/RequestToken`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      consumer_key: creds.consumerKey,
      consumer_secret: creds.consumerSecret,
    }),
  });

  const data = (await res.json()) as {
    token?: string;
    error?: { message?: string; code?: string };
    message?: string;
  };

  if (!res.ok || !data.token) {
    throw new Error(
      data.error?.message || data.message || `Pesapal auth failed (${res.status})`
    );
  }

  return data.token;
}

async function ensureIpnRegistered(
  token: string,
  origin: string,
  baseUrl: string
): Promise<string> {
  const ipnUrl = `${origin}/api/pesapal/ipn`;
  if (cachedIpnId && cachedIpnUrl === ipnUrl && cachedIpnBaseUrl === baseUrl) {
    return cachedIpnId;
  }

  const res = await fetch(`${baseUrl}/api/URLSetup/RegisterIPN`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      url: ipnUrl,
      ipn_notification_type: 'POST',
    }),
  });

  const data = (await res.json()) as {
    ipn_id?: string;
    error?: { message?: string };
    message?: string;
  };

  if (!res.ok || !data.ipn_id) {
    throw new Error(
      data.error?.message || data.message || `Failed to register Pesapal IPN (${res.status})`
    );
  }

  cachedIpnId = data.ipn_id;
  cachedIpnUrl = ipnUrl;
  cachedIpnBaseUrl = baseUrl;
  return data.ipn_id;
}

function resolvePublicOrigin(req: Request): string {
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && /^https?:\/\//i.test(appUrl) && !appUrl.includes('MY_APP_URL')) {
    return appUrl.replace(/\/+$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol;
  const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.get('host');
  return `${proto}://${host}`;
}

export async function createServerApp(withFrontend = false) {
  const app = express();
  app.set('trust proxy', true);

  // Serve admin-uploaded media files with byte-range support
  app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '7d' }));

  app.get('/api/media/download/:filename', (req: Request, res: Response) => {
    const rawName = String(req.params.filename || '').trim();
    if (!rawName || !/^[a-zA-Z0-9._-]+$/.test(rawName)) {
      res.status(400).json({ error: 'Invalid media filename.' });
      return;
    }
    const resolved = path.resolve(UPLOADS_DIR, rawName);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Media file not found.' });
      return;
    }
    const requestedTitle = String(req.query.name || rawName)
      .replace(/[^a-zA-Z0-9._ -]+/g, '')
      .trim()
      .slice(0, 80);
    const ext = path.extname(rawName);
    const downloadName = requestedTitle
      ? requestedTitle.endsWith(ext)
        ? requestedTitle
        : `${requestedTitle}${ext}`
      : rawName;
    res.download(resolved, downloadName);
  });

  app.post('/api/admin/upload', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req.headers.authorization);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required to upload media.' });
        return;
      }

      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required to upload files.' });
        return;
      }

      const mediaKind = String(req.headers['x-media-kind'] || 'video').toLowerCase();
      if (mediaKind !== 'video' && mediaKind !== 'image') {
        res.status(400).json({ error: 'Media kind must be video or image.' });
        return;
      }

      const rawFilename = String(req.headers['x-file-name'] || 'upload').trim();
      const ext = path.extname(rawFilename).toLowerCase();
      const allowedExts = mediaKind === 'video' ? ALLOWED_VIDEO_EXTS : ALLOWED_IMAGE_EXTS;
      const maxBytes = mediaKind === 'video' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;

      if (!allowedExts.has(ext)) {
        res.status(400).json({
          error:
            mediaKind === 'video'
              ? 'Unsupported video format. Use MP4, WebM, MOV, M4V, or OGG.'
              : 'Unsupported image format. Use JPG, PNG, or WebP.',
        });
        return;
      }

      const uniqueName = `${mediaKind}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
      const tempPath = path.resolve(UPLOADS_DIR, `.tmp-${uniqueName}`);
      const finalPath = path.resolve(UPLOADS_DIR, uniqueName);
      if (
        !tempPath.startsWith(UPLOADS_DIR + path.sep) ||
        !finalPath.startsWith(UPLOADS_DIR + path.sep)
      ) {
        res.status(400).json({ error: 'Invalid upload path.' });
        return;
      }

      const writeStream = fs.createWriteStream(tempPath);
      let totalBytes = 0;
      let aborted = false;

      const cleanupTemp = () => {
        fs.unlink(tempPath, () => undefined);
      };

      req.on('data', (chunk: Buffer) => {
        if (aborted) return;
        totalBytes += chunk.length;
        if (totalBytes > maxBytes) {
          aborted = true;
          writeStream.destroy();
          cleanupTemp();
          req.destroy();
          if (!res.headersSent) {
            res.status(413).json({
              error:
                mediaKind === 'video'
                  ? 'Video exceeds the 250 MB upload limit.'
                  : 'Image exceeds the 15 MB upload limit.',
            });
          }
          return;
        }
        if (!writeStream.write(chunk)) {
          req.pause();
        }
      });

      writeStream.on('drain', () => {
        if (!aborted) req.resume();
      });

      req.on('aborted', () => {
        aborted = true;
        writeStream.destroy();
        cleanupTemp();
      });

      req.on('end', () => {
        if (aborted) return;
        writeStream.end();
      });

      writeStream.on('finish', () => {
        if (aborted) return;
        if (totalBytes === 0) {
          cleanupTemp();
          if (!res.headersSent) {
            res.status(400).json({ error: 'Uploaded file was empty.' });
          }
          return;
        }
        fs.rename(tempPath, finalPath, (renameErr) => {
          if (renameErr) {
            cleanupTemp();
            if (!res.headersSent) {
              res.status(500).json({ error: 'Failed to finalize uploaded file.' });
            }
            return;
          }
          res.json({
            url: `/uploads/${uniqueName}`,
            filename: uniqueName,
            size: totalBytes,
          });
        });
      });

      writeStream.on('error', () => {
        aborted = true;
        cleanupTemp();
        if (!res.headersSent) {
          res.status(500).json({ error: 'Failed to store uploaded file.' });
        }
      });
    } catch (err) {
      if (!res.headersSent) {
        const message = err instanceof Error ? err.message : 'Upload failed.';
        res.status(500).json({ error: message });
      }
    }
  });

  app.get('/api/admin/storage', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req.headers.authorization);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required to inspect storage.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required to browse storage.' });
        return;
      }

      const entries = await fs.promises.readdir(UPLOADS_DIR, { withFileTypes: true });
      const files = [];

      for (const entry of entries) {
        if (!entry.isFile() || entry.name.startsWith('.')) continue;
        const ext = path.extname(entry.name).toLowerCase();
        const isVideo = ALLOWED_VIDEO_EXTS.has(ext);
        const isImage = ALLOWED_IMAGE_EXTS.has(ext);
        if (!isVideo && !isImage) continue;

        const fullPath = path.resolve(UPLOADS_DIR, entry.name);
        if (!fullPath.startsWith(UPLOADS_DIR + path.sep)) continue;
        const stat = await fs.promises.stat(fullPath);

        const contentTypeMap: Record<string, string> = {
          '.mp4': 'video/mp4',
          '.webm': 'video/webm',
          '.mov': 'video/quicktime',
          '.m4v': 'video/x-m4v',
          '.ogg': 'video/ogg',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.png': 'image/png',
          '.webp': 'image/webp',
        };

        files.push({
          id: `server-${entry.name.replace(/[^a-zA-Z0-9_-]+/g, '-')}`,
          name: entry.name,
          path: `/uploads/${entry.name}`,
          url: `/uploads/${entry.name}`,
          kind: isVideo ? 'video' : 'image',
          contentType: contentTypeMap[ext] || 'application/octet-stream',
          sizeBytes: stat.size,
          provider: 'server',
          createdAtMs: stat.mtimeMs,
        });
      }

      files.sort((a, b) => b.createdAtMs - a.createdAtMs);
      res.json({ files });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to list server uploads.';
      res.status(500).json({ error: message });
    }
  });

  app.delete('/api/admin/storage/:filename', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req.headers.authorization);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required to delete media.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required to delete files.' });
        return;
      }

      const rawName = String(req.params.filename || '').trim();
      if (!rawName || rawName.startsWith('.') || !/^[a-zA-Z0-9._-]+$/.test(rawName)) {
        res.status(400).json({ error: 'Invalid media filename.' });
        return;
      }

      const resolved = path.resolve(UPLOADS_DIR, rawName);
      if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
        res.status(400).json({ error: 'Invalid storage path.' });
        return;
      }

      if (!fs.existsSync(resolved)) {
        res.status(404).json({ error: 'File not found in server storage.' });
        return;
      }

      await fs.promises.unlink(resolved);
      res.json({ deleted: true, filename: rawName });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to delete server file.';
      res.status(500).json({ error: message });
    }
  });

  // Stream or download Cloudflare R2 objects with byte-range support
  app.get('/api/media/r2/*', async (req: Request, res: Response) => {
    try {
      const config = await getR2Config();
      if (!config) {
        res.status(503).json({ error: 'Cloudflare R2 storage is not configured.' });
        return;
      }

      const rawKey = decodeURIComponent(String(req.params[0] || ''));
      const objectKey = validateR2ObjectKey(rawKey);
      if (!objectKey) {
        res.status(400).json({ error: 'Invalid R2 object key.' });
        return;
      }

      const extraHeaders: Record<string, string> = {};
      if (typeof req.headers.range === 'string' && /^bytes=\d*-\d*$/i.test(req.headers.range)) {
        extraHeaders.range = req.headers.range;
      }

      const signed = buildR2SignedHeaders({
        config,
        method: 'GET',
        objectKey,
        extraHeaders,
      });

      const upstream = await fetch(signed.url, { headers: signed.headers });
      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status === 404 ? 404 : 502).json({
          error: upstream.status === 404 ? 'Media object not found in R2.' : 'Failed to stream R2 object.',
        });
        return;
      }

      res.status(upstream.status);
      const ext = path.extname(objectKey).toLowerCase();
      res.setHeader(
        'Content-Type',
        upstream.headers.get('content-type') || inferContentTypeFromExt(ext)
      );
      const contentLen = upstream.headers.get('content-length');
      if (contentLen) res.setHeader('Content-Length', contentLen);
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=604800');

      if (req.query.download === '1') {
        const fallbackName = path.basename(objectKey);
        const requested = String(req.query.name || fallbackName)
          .replace(/[^a-zA-Z0-9._ -]+/g, '')
          .trim()
          .slice(0, 80);
        const downloadName = requested
          ? requested.endsWith(ext)
            ? requested
            : `${requested}${ext}`
          : fallbackName;
        res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
      }

      if (!upstream.body) {
        res.end();
        return;
      }

      const nodeStream = Readable.fromWeb(upstream.body as unknown as NodeWebReadableStream);
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      nodeStream.pipe(res);
    } catch (err) {
      if (!res.headersSent) {
        const message = err instanceof Error ? err.message : 'R2 stream failed.';
        res.status(500).json({ error: message });
      }
    }
  });

  // CORS-safe raw binary upload proxy to Cloudflare R2
  app.post('/api/admin/r2/upload', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req.headers.authorization);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required to upload media to R2.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required to upload files to R2.' });
        return;
      }

      const config = await getR2Config();
      if (!config) {
        res.status(503).json({
          error:
            'Cloudflare R2 is not configured. Connect it from Admin Dashboard > Storage.',
        });
        return;
      }

      const mediaKind = String(req.headers['x-media-kind'] || 'video').toLowerCase();
      if (mediaKind !== 'video' && mediaKind !== 'image') {
        res.status(400).json({ error: 'Media kind must be video or image.' });
        return;
      }

      const rawFilename = String(req.headers['x-file-name'] || 'upload').trim();
      const ext = path.extname(rawFilename).toLowerCase();
      const allowedExts = mediaKind === 'video' ? ALLOWED_VIDEO_EXTS : ALLOWED_IMAGE_EXTS;
      const maxBytes = mediaKind === 'video' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;

      if (!allowedExts.has(ext)) {
        res.status(400).json({
          error:
            mediaKind === 'video'
              ? 'Unsupported video format. Use MP4, WebM, MOV, M4V, or OGG.'
              : 'Unsupported image format. Use JPG, PNG, or WebP.',
        });
        return;
      }

      const requestedKey = String(req.headers['x-r2-key'] || '').trim();
      const folder = mediaKind === 'video' ? 'media/videos' : 'media/posters';
      const baseSlug = path
        .basename(rawFilename, ext)
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60) || mediaKind;
      const generatedKey = `${folder}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${baseSlug}${ext}`;
      const objectKey = requestedKey ? validateR2ObjectKey(requestedKey) : generatedKey;

      if (!objectKey) {
        res.status(400).json({ error: 'Invalid R2 object key.' });
        return;
      }

      const chunks: Buffer[] = [];
      let totalBytes = 0;
      let aborted = false;

      req.on('data', (chunk: Buffer) => {
        if (aborted) return;
        totalBytes += chunk.length;
        if (totalBytes > maxBytes) {
          aborted = true;
          req.destroy();
          if (!res.headersSent) {
            res.status(413).json({
              error:
                mediaKind === 'video'
                  ? 'Video exceeds the 250 MB proxy upload limit. Enable CORS on your R2 bucket for direct multi-gigabyte uploads.'
                  : 'Image exceeds the 15 MB upload limit.',
            });
          }
          return;
        }
        chunks.push(chunk);
      });

      req.on('aborted', () => {
        aborted = true;
      });

      req.on('end', async () => {
        if (aborted) return;
        if (totalBytes === 0) {
          res.status(400).json({ error: 'Uploaded file was empty.' });
          return;
        }

        try {
          const bodyBuffer = Buffer.concat(chunks);
          const contentType =
            String(req.headers['content-type'] || '').trim() || inferContentTypeFromExt(ext);
          const payloadHash = sha256Hex(bodyBuffer);

          const signed = buildR2SignedHeaders({
            config,
            method: 'PUT',
            objectKey,
            payloadHash,
            extraHeaders: {
              'content-type': contentType,
            },
          });

          const r2Res = await fetch(signed.url, {
            method: 'PUT',
            headers: signed.headers,
            body: bodyBuffer,
          });

          if (!r2Res.ok) {
            const errText = await r2Res.text().catch(() => '');
            res.status(502).json({
              error: `Cloudflare R2 upload failed (${r2Res.status})${errText ? `: ${errText.slice(0, 140)}` : ''}`,
            });
            return;
          }

          res.json({
            url: resolveR2AssetUrl(config, objectKey),
            key: objectKey,
            size: totalBytes,
            contentType,
          });
        } catch (err) {
          if (!res.headersSent) {
            const message = err instanceof Error ? err.message : 'R2 upload failed.';
            res.status(500).json({ error: message });
          }
        }
      });
    } catch (err) {
      if (!res.headersSent) {
        const message = err instanceof Error ? err.message : 'R2 upload failed.';
        res.status(500).json({ error: message });
      }
    }
  });

  app.use(express.json());

  app.put('/api/admin/r2/credentials', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req.headers.authorization);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (!(await isServerAdmin(authResult.user, authResult.idToken))) {
        res.status(403).json({ error: 'Admin access is required.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const accountId = typeof body.accountId === 'string' ? body.accountId.trim() : '';
      const accessKeyId = typeof body.accessKeyId === 'string' ? body.accessKeyId.trim() : '';
      const secretAccessKey = typeof body.secretAccessKey === 'string' ? body.secretAccessKey.trim() : '';
      const bucket = typeof body.bucket === 'string' ? body.bucket.trim() : '';
      const rawPublicUrl = typeof body.publicUrl === 'string' ? body.publicUrl.trim() : '';
      const publicUrl = rawPublicUrl ? validatePaymentBackendUrl(rawPublicUrl) : null;
      const credentials: R2Credentials = {
        accountId,
        accessKeyId,
        secretAccessKey,
        bucket,
        publicUrl,
      };

      if (
        !validateR2Credentials(credentials) ||
        (rawPublicUrl && !publicUrl)
      ) {
        res.status(400).json({
          error: 'Check the Cloudflare account ID, access key, secret, bucket name, and optional HTTPS public URL.',
        });
        return;
      }

      await saveR2Credentials(credentials, authResult.user.uid);
      const config = await getR2Config();
      res.json({
        configured: Boolean(config),
        bucket: config?.bucket ?? null,
        hasPublicUrl: Boolean(config?.publicUrl),
        publicUrl: config?.publicUrl ?? null,
        source: config?.source ?? 'none',
      });
    } catch {
      res.status(503).json({ error: 'Unable to securely save Cloudflare R2 credentials.' });
    }
  });

  app.delete('/api/admin/r2/credentials', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req.headers.authorization);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (!(await isServerAdmin(authResult.user, authResult.idToken))) {
        res.status(403).json({ error: 'Admin access is required.' });
        return;
      }

      await deleteStoredR2Credentials();
      const config = await getR2Config();
      res.json({
        configured: Boolean(config),
        bucket: config?.bucket ?? null,
        hasPublicUrl: Boolean(config?.publicUrl),
        publicUrl: config?.publicUrl ?? null,
        source: config?.source ?? 'none',
      });
    } catch {
      res.status(503).json({ error: 'Unable to remove stored Cloudflare R2 credentials.' });
    }
  });

  app.get('/api/admin/r2/status', async (req: Request, res: Response) => {
    const authResult = await verifyFirebaseToken(req.headers.authorization);
    if (!authResult) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
    if (!isAdminCaller) {
      res.status(403).json({ error: 'Admin access is required.' });
      return;
    }

    const config = await getR2Config();
    res.json({
      configured: Boolean(config),
      bucket: config?.bucket ?? null,
      hasPublicUrl: Boolean(config?.publicUrl),
      publicUrl: config?.publicUrl ?? null,
      source: config?.source ?? 'none',
    });
  });

  app.post('/api/admin/r2/presign', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req.headers.authorization);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required to upload to R2.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required to upload to R2.' });
        return;
      }

      const config = await getR2Config();
      if (!config) {
        res.status(503).json({
          error:
            'Cloudflare R2 is not configured. Connect it from Admin Dashboard > Storage.',
        });
        return;
      }

      const body = (req.body || {}) as {
        filename?: unknown;
        kind?: unknown;
        contentType?: unknown;
      };
      const rawFilename = String(body.filename || 'upload').trim();
      const mediaKind = String(body.kind || 'video').toLowerCase();
      if (mediaKind !== 'video' && mediaKind !== 'image') {
        res.status(400).json({ error: 'Media kind must be video or image.' });
        return;
      }

      const ext = path.extname(rawFilename).toLowerCase();
      const allowedExts = mediaKind === 'video' ? ALLOWED_VIDEO_EXTS : ALLOWED_IMAGE_EXTS;
      if (!allowedExts.has(ext)) {
        res.status(400).json({
          error:
            mediaKind === 'video'
              ? 'Unsupported video format. Use MP4, WebM, MOV, M4V, or OGG.'
              : 'Unsupported image format. Use JPG, PNG, or WebP.',
        });
        return;
      }

      const folder = mediaKind === 'video' ? 'media/videos' : 'media/posters';
      const baseSlug = path
        .basename(rawFilename, ext)
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60) || mediaKind;
      const objectKey = `${folder}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${baseSlug}${ext}`;
      const contentType =
        (typeof body.contentType === 'string' && body.contentType.trim()) ||
        inferContentTypeFromExt(ext);

      const uploadUrl = createR2PresignedPutUrl(config, objectKey, 900);
      res.json({
        uploadUrl,
        objectKey,
        publicUrl: resolveR2AssetUrl(config, objectKey),
        contentType,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to presign R2 upload.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/admin/r2/objects', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req.headers.authorization);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required to inspect R2 storage.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required to browse R2 storage.' });
        return;
      }

      const config = await getR2Config();
      if (!config) {
        res.json({ configured: false, files: [] });
        return;
      }

      const signed = buildR2SignedHeaders({
        config,
        method: 'GET',
        query: {
          'list-type': '2',
          prefix: 'media/',
        },
      });

      const r2Res = await fetch(signed.url, { headers: signed.headers });
      if (!r2Res.ok) {
        const errBody = await r2Res.text().catch(() => '');
        res.status(502).json({
          error: `Unable to list Cloudflare R2 bucket (${r2Res.status})${errBody ? `: ${errBody.slice(0, 140)}` : ''}`,
        });
        return;
      }

      const xml = await r2Res.text();
      const contentsMatches = xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g);
      const files: Array<{
        id: string;
        name: string;
        path: string;
        url: string;
        kind: 'video' | 'image';
        contentType: string;
        sizeBytes: number;
        provider: 'r2';
        createdAtMs: number;
      }> = [];

      for (const match of contentsMatches) {
        const block = match[1];
        const keyRaw = /<Key>([\s\S]*?)<\/Key>/.exec(block)?.[1];
        if (!keyRaw) continue;
        const key = decodeXmlEntities(keyRaw).trim();
        const validKey = validateR2ObjectKey(key);
        if (!validKey) continue;

        const sizeStr = /<Size>(\d+)<\/Size>/.exec(block)?.[1] || '0';
        const modStr = /<LastModified>([\s\S]*?)<\/LastModified>/.exec(block)?.[1] || '';
        const ext = path.extname(validKey).toLowerCase();
        const isVideo = ALLOWED_VIDEO_EXTS.has(ext);
        const isImage = ALLOWED_IMAGE_EXTS.has(ext);
        if (!isVideo && !isImage) continue;

        const parsedMs = modStr ? Date.parse(modStr) : Date.now();
        files.push({
          id: `r2-${validKey.replace(/[^a-zA-Z0-9_-]+/g, '-')}`.slice(0, 120),
          name: path.basename(validKey),
          path: validKey,
          url: resolveR2AssetUrl(config, validKey),
          kind: isVideo ? 'video' : 'image',
          contentType: inferContentTypeFromExt(ext),
          sizeBytes: Number(sizeStr) || 0,
          provider: 'r2',
          createdAtMs: Number.isFinite(parsedMs) ? parsedMs : Date.now(),
        });
      }

      files.sort((a, b) => b.createdAtMs - a.createdAtMs);
      res.json({ configured: true, files });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to list R2 objects.';
      res.status(500).json({ error: message });
    }
  });

  app.delete('/api/admin/r2/object', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req.headers.authorization);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required to delete R2 objects.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required to delete R2 objects.' });
        return;
      }

      const config = await getR2Config();
      if (!config) {
        res.status(503).json({ error: 'Cloudflare R2 is not configured.' });
        return;
      }

      const rawKey = String(
        (req.body as { key?: unknown } | undefined)?.key || req.query.key || ''
      );
      const objectKey = validateR2ObjectKey(rawKey);
      if (!objectKey) {
        res.status(400).json({ error: 'Valid R2 object key is required.' });
        return;
      }

      const signed = buildR2SignedHeaders({
        config,
        method: 'DELETE',
        objectKey,
      });

      const r2Res = await fetch(signed.url, {
        method: 'DELETE',
        headers: signed.headers,
      });
      if (!r2Res.ok && r2Res.status !== 404) {
        res.status(502).json({ error: `Failed to delete R2 object (${r2Res.status}).` });
        return;
      }

      res.json({ deleted: true, key: objectKey });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to delete R2 object.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/pesapal/config-status', async (_req: Request, res: Response) => {
    const credentialState = await getPesapalCredentialState();
    const backendUrl = await getLivePaymentBackendUrl();
    const isCustomBackend = !isPesapalHost(backendUrl);
    res.json({
      configured: Boolean(credentialState.credentials) || isCustomBackend,
      env: (process.env.PESAPAL_ENV || 'live').toLowerCase(),
      backendUrl,
      isCustomBackend,
    });
  });

  app.get('/api/admin/pesapal/credentials', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req.headers.authorization);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (!(await isServerAdmin(authResult.user, authResult.idToken))) {
        res.status(403).json({ error: 'Admin access is required.' });
        return;
      }
      const state = await getPesapalCredentialState();
      res.json({ configured: Boolean(state.credentials), source: state.source });
    } catch {
      res.status(503).json({ error: 'Unable to read Pesapal credential status.' });
    }
  });

  app.put('/api/admin/pesapal/credentials', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req.headers.authorization);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (!(await isServerAdmin(authResult.user, authResult.idToken))) {
        res.status(403).json({ error: 'Admin access is required.' });
        return;
      }

      const body = req.body as { consumerKey?: unknown; consumerSecret?: unknown };
      const consumerKey = typeof body?.consumerKey === 'string' ? body.consumerKey.trim() : '';
      const consumerSecret = typeof body?.consumerSecret === 'string' ? body.consumerSecret.trim() : '';
      if (!consumerKey || !consumerSecret || consumerKey.length > 512 || consumerSecret.length > 512) {
        res.status(400).json({ error: 'Enter both Pesapal keys (maximum 512 characters each).' });
        return;
      }

      await savePesapalCredentials({ consumerKey, consumerSecret }, authResult.user.uid);
      res.json({ configured: true, source: 'admin' });
    } catch {
      res.status(503).json({ error: 'Unable to save Pesapal credentials securely.' });
    }
  });

  app.post('/api/pesapal/submit-order', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req.headers.authorization);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required to initiate checkout.' });
        return;
      }
      const user = authResult.user;

      const planCatalog = await getLiveUgandaPlanCatalog();
      const rawPlanId = String((req.body as { planId?: unknown })?.planId ?? '');
      if (!(rawPlanId in planCatalog)) {
        res.status(400).json({ error: 'Invalid Uganda subscription plan selected.' });
        return;
      }
      const planId = rawPlanId as UgandaPlanId;
      const plan = planCatalog[planId];

      const origin = resolvePublicOrigin(req);
      const merchantReference = `CALM-${user.uid.slice(0, 6)}-${Date.now()}`;
      const callbackUrl = `${origin}/?pesapal_callback=1&plan=${encodeURIComponent(planId)}`;
      const backendUrl = await getLivePaymentBackendUrl();

      if (!isPesapalHost(backendUrl)) {
        const submitEndpoint = backendUrl.endsWith('/submit-order')
          ? backendUrl
          : `${backendUrl}/submit-order`;
        const customRes = await fetch(submitEndpoint, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            merchantReference,
            planId,
            planLabel: plan.label,
            amountUgx: plan.amountUgx,
            currency: 'UGX',
            userId: user.uid,
            userEmail: user.email,
            callbackUrl,
            ipnUrl: `${origin}/api/pesapal/ipn`,
          }),
          signal: AbortSignal.timeout(10000),
        });

        const customData = (await customRes.json()) as {
          orderTrackingId?: string;
          order_tracking_id?: string;
          merchantReference?: string;
          merchant_reference?: string;
          redirectUrl?: string;
          redirect_url?: string;
          error?: string | { message?: string };
          message?: string;
        };

        const trackingId = customData.orderTrackingId || customData.order_tracking_id;
        const redirectUrl = customData.redirectUrl || customData.redirect_url;
        const validRedirect =
          typeof redirectUrl === 'string' && /^https?:\/\//i.test(redirectUrl);

        if (!customRes.ok || !trackingId || !validRedirect) {
          const errMsg =
            typeof customData.error === 'string'
              ? customData.error
              : customData.error?.message || customData.message || 'Custom payment backend error.';
          res.status(502).json({ error: errMsg });
          return;
        }

        const resolvedMerchantRef =
          customData.merchantReference || customData.merchant_reference || merchantReference;
        pendingOrders.set(trackingId, {
          orderTrackingId: trackingId,
          merchantReference: resolvedMerchantRef,
          uid: user.uid,
          email: user.email,
          planId,
          planLabel: plan.label,
          amountUgx: plan.amountUgx,
          status: 'PENDING',
          createdAt: Date.now(),
        });

        res.json({
          orderTrackingId: trackingId,
          merchantReference: resolvedMerchantRef,
          redirectUrl,
          planId,
          planLabel: plan.label,
          amountUgx: plan.amountUgx,
        });
        return;
      }

      const token = await requestPesapalToken(backendUrl);
      const notificationId = await ensureIpnRegistered(token, origin, backendUrl);

      const nameParts = user.displayName.trim().split(/\s+/);
      const firstName = nameParts[0] || 'Member';
      const lastName = nameParts.slice(1).join(' ') || 'User';

      const orderRes = await fetch(`${backendUrl}/api/Transactions/SubmitOrderRequest`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          id: merchantReference,
          currency: 'UGX',
          amount: plan.amountUgx,
          description: `wanluomovies ${plan.label}`,
          callback_url: callbackUrl,
          notification_id: notificationId,
          billing_address: {
            email_address: user.email,
            country_code: 'UG',
            first_name: firstName.slice(0, 50),
            middle_name: '',
            last_name: lastName.slice(0, 50),
            line_1: '',
            line_2: '',
            city: 'Kampala',
            state: '',
            postal_code: '',
            zip_code: '',
          },
        }),
      });

      const orderData = (await orderRes.json()) as {
        order_tracking_id?: string;
        merchant_reference?: string;
        redirect_url?: string;
        error?: { message?: string };
        message?: string;
      };

      if (!orderRes.ok || !orderData.redirect_url || !orderData.order_tracking_id) {
        res.status(502).json({
          error:
            orderData.error?.message ||
            orderData.message ||
            'Failed to initialize Pesapal order.',
        });
        return;
      }

      pendingOrders.set(orderData.order_tracking_id, {
        orderTrackingId: orderData.order_tracking_id,
        merchantReference: orderData.merchant_reference || merchantReference,
        uid: user.uid,
        email: user.email,
        planId,
        planLabel: plan.label,
        amountUgx: plan.amountUgx,
        status: 'PENDING',
        createdAt: Date.now(),
      });

      res.json({
        orderTrackingId: orderData.order_tracking_id,
        merchantReference: orderData.merchant_reference || merchantReference,
        redirectUrl: orderData.redirect_url,
        planId,
        planLabel: plan.label,
        amountUgx: plan.amountUgx,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Pesapal checkout error.';
      const status = message.includes('not configured') ? 503 : 500;
      res.status(status).json({ error: message });
    }
  });

  app.get('/api/pesapal/status', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req.headers.authorization);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required to verify payment status.' });
        return;
      }
      const user = authResult.user;

      const orderTrackingId = String(req.query.orderTrackingId || '').trim();
      if (!orderTrackingId || !/^[a-zA-Z0-9\-_]+$/.test(orderTrackingId)) {
        res.status(400).json({ error: 'Valid orderTrackingId is required.' });
        return;
      }

      const existingOrder = pendingOrders.get(orderTrackingId);
      if (existingOrder && existingOrder.uid !== user.uid) {
        res.status(403).json({ error: 'Order does not belong to the signed-in user.' });
        return;
      }

      const backendUrl = await getLivePaymentBackendUrl();

      if (!isPesapalHost(backendUrl)) {
        const customBase = backendUrl.replace(/\/submit-order$/, '');
        const customStatusRes = await fetch(
          `${customBase}/status?orderTrackingId=${encodeURIComponent(orderTrackingId)}`,
          {
            method: 'GET',
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(8000),
          }
        );

        const customStatusData = (await customStatusRes.json()) as {
          verified?: boolean;
          status?: string;
          statusCode?: number;
          paymentMethod?: string | null;
          confirmationCode?: string | null;
          amount?: number | null;
          currency?: string;
          error?: string | { message?: string };
        };

        if (!customStatusRes.ok) {
          const errMsg =
            typeof customStatusData.error === 'string'
              ? customStatusData.error
              : customStatusData.error?.message || 'Unable to verify payment backend status.';
          res.status(502).json({ error: errMsg });
          return;
        }

        const verified = Boolean(customStatusData.verified);
        const statusText = (
          customStatusData.status || (verified ? 'COMPLETED' : 'PENDING')
        ).toUpperCase();

        if (existingOrder) {
          existingOrder.status = statusText;
        }

        res.json({
          verified,
          status: statusText,
          statusCode: customStatusData.statusCode ?? (verified ? 1 : 0),
          paymentMethod: customStatusData.paymentMethod || null,
          confirmationCode: customStatusData.confirmationCode || null,
          amount: customStatusData.amount ?? existingOrder?.amountUgx ?? null,
          currency: customStatusData.currency || 'UGX',
          planId: existingOrder?.planId || null,
          planLabel: existingOrder?.planLabel || null,
        });
        return;
      }

      const token = await requestPesapalToken(backendUrl);
      const statusRes = await fetch(
        `${backendUrl}/api/Transactions/GetTransactionStatus?orderTrackingId=${encodeURIComponent(orderTrackingId)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
        }
      );

      const statusData = (await statusRes.json()) as {
        payment_status_description?: string;
        status_code?: number;
        payment_method?: string;
        confirmation_code?: string;
        amount?: number;
        currency?: string;
        merchant_reference?: string;
        error?: { message?: string };
      };

      if (!statusRes.ok) {
        res.status(502).json({
          error: statusData.error?.message || 'Unable to fetch Pesapal transaction status.',
        });
        return;
      }

      const desc = (statusData.payment_status_description || '').toUpperCase();
      const verified = statusData.status_code === 1 || desc === 'COMPLETED';

      if (existingOrder) {
        existingOrder.status = desc || (verified ? 'COMPLETED' : 'PENDING');
      }

      res.json({
        verified,
        status: desc || 'PENDING',
        statusCode: statusData.status_code ?? 0,
        paymentMethod: statusData.payment_method || null,
        confirmationCode: statusData.confirmation_code || null,
        amount: statusData.amount ?? existingOrder?.amountUgx ?? null,
        currency: statusData.currency || 'UGX',
        planId: existingOrder?.planId || null,
        planLabel: existingOrder?.planLabel || null,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Status check failed.';
      res.status(500).json({ error: message });
    }
  });

  app.all('/api/pesapal/ipn', async (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const orderTrackingId = String(
      body.OrderTrackingId || req.query.OrderTrackingId || ''
    ).trim();
    const merchantRef = String(
      body.OrderMerchantReference || req.query.OrderMerchantReference || ''
    ).trim();
    const notificationType = String(
      body.OrderNotificationType || req.query.OrderNotificationType || 'IPNCHANGE'
    ).trim();

    if (orderTrackingId && /^[a-zA-Z0-9\-_]+$/.test(orderTrackingId)) {
      try {
        const backendUrl = await getLivePaymentBackendUrl();
        if (isPesapalHost(backendUrl)) {
          const token = await requestPesapalToken(backendUrl);
          const statusRes = await fetch(
            `${backendUrl}/api/Transactions/GetTransactionStatus?orderTrackingId=${encodeURIComponent(orderTrackingId)}`,
            {
              method: 'GET',
              headers: {
                Authorization: `Bearer ${token}`,
                Accept: 'application/json',
                'Content-Type': 'application/json',
              },
            }
          );
          if (statusRes.ok) {
            const statusData = (await statusRes.json()) as {
              payment_status_description?: string;
              status_code?: number;
            };
            const order = pendingOrders.get(orderTrackingId);
            if (order) {
              order.status =
                statusData.payment_status_description ||
                (statusData.status_code === 1 ? 'COMPLETED' : 'PENDING');
            }
          }
        }
      } catch {
        // Acknowledge IPN receipt cleanly
      }
    }

    res.json({
      orderNotificationType: notificationType,
      orderTrackingId,
      orderMerchantReference: merchantRef,
      status: 200,
    });
  });

  if (withFrontend) {
    const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.join(__dirname, 'dist'));
    if (isProd) {
      app.use(express.static(path.join(__dirname, 'dist')));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(__dirname, 'dist', 'index.html'));
      });
    } else {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    }
  }

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({ error: message });
  });

  return app;
}

async function startServer() {
  const app = await createServerApp(true);
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  void startServer();
}
