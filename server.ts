import { execFile, spawn, type ChildProcessByStdio } from 'child_process';
import dotenv from 'dotenv';
import crypto from 'crypto';
import dns from 'dns/promises';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import http from 'http';
import net from 'net';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import type { ReadableStream as NodeWebReadableStream } from 'stream/web';
import { fileURLToPath } from 'url';
import { promisify } from 'util';
import { registerNeonFirestoreRoutes } from './server/neonFirestoreRoutes.ts';

const execFileAsync = promisify(execFile);
import {
  BUILTIN_GATEWAY_DEFINITIONS,
  DEFAULT_PAYMENT_GATEWAY_ID,
  getPaymentGateway,
  isPresetProviderId,
  type PaymentGatewayCredentials,
  type PaymentGatewayDefinition,
  type PaymentGatewayId,
} from './src/data/paymentGateways.ts';
import {
  createSignedPaymentOrder,
  createSignedSplitPaymentSession,
  decryptGatewaySecretEnvelope,
  encryptGatewaySecretEnvelope,
  getPesajetResolvedBaseUrl,
  hasConfiguredGatewayCredentials,
  hasPesajetDisbursementCredentials,
  initiatePesajetDisbursement,
  isChosenPlanPaymentVerified,
  isGatewayPaymentVerified,
  isInitialGatewaySetupUnlocked,
  normalizeGatewayCredentials,
  normalizePaymentAmount,
  normalizePaymentCurrency,
  normalizeSubscriptionPhone,
  probeAndStartGatewayPayment,
  probeGatewayCredentials,
  queryGatewayPayment,
  queryPesajetDisbursement,
  readGatewayStore,
  resolveGatewayDefinition,
  testGatewayCredentials,
  verifyPesajetWebhookSignature,
  verifySignedPaymentOrder,
  verifySignedSplitPaymentSession,
  writeGatewayStore,
  type EncryptedSecretEnvelope,
  type GatewayCredentialStore,
  type GatewayPaymentStatus,
  type SplitPaymentProgress,
} from './paymentGatewayService.ts';
import {
  applySecurityHeaders,
  createReplayGuard,
  createSecurityShield,
  getAllowedCorsOrigin,
  isCrossSiteMediaLeech,
} from './serverSecurity.ts';

if (!process.env.VERCEL) {
  dotenv.config({ path: '.env.development.local', override: false });
  dotenv.config({ override: false });
}

let resolvedFilename = typeof process !== 'undefined' ? process.cwd() : '';
try {
  if (import.meta.url && import.meta.url.startsWith('file:')) {
    resolvedFilename = fileURLToPath(import.meta.url);
  }
} catch {
  // Keep cwd fallback when bundled without file: import.meta.url
}
const __filename = resolvedFilename;
const __dirname = import.meta.url && import.meta.url.startsWith('file:')
  ? path.dirname(__filename)
  : __filename;

const firebaseProjectId = (
  process.env.FIREBASE_PROJECT_ID ||
  process.env.VITE_FIREBASE_PROJECT_ID ||
  'wanluo-movies-d3c2c'
).trim();
const firebaseApiKey = (
  process.env.FIREBASE_API_KEY ||
  process.env.VITE_FIREBASE_API_KEY ||
  ''
).trim();
const firebaseDatabaseId = (
  process.env.VITE_FIREBASE_DATABASE_ID || '(default)'
).trim();
const allowedFirebaseProjectIds = new Set<string>(
  [firebaseProjectId].filter(Boolean)
);

// Authentication uses Firebase Auth ID token verification (pure Node RS256 cert check, no firebase-admin).

function extractBearerHeaderOnly(input?: string | Request): string | null {
  if (!input) return null;
  if (typeof input === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(input.trim());
    return match ? match[1].trim() || null : null;
  }
  const authHeader = input.headers.authorization;
  if (typeof authHeader === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (match && match[1].trim()) return match[1].trim();
  }
  return null;
}

function extractFirebaseHeaderOnly(input?: string | Request): string | null {
  if (!input || typeof input === 'string') return null;
  const customHeader = input.headers['x-firebase-id-token'];
  const rawCustom = Array.isArray(customHeader) ? customHeader[0] : customHeader;
  if (typeof rawCustom === 'string' && rawCustom.trim()) {
    return rawCustom.trim().replace(/^Bearer\s+/i, '') || null;
  }
  return null;
}

function ensureWritableDir(primaryDir: string, fallbackSubdir: string): string {
  try {
    fs.mkdirSync(primaryDir, { recursive: true });
    return primaryDir;
  } catch {
    const fallback = path.join(os.tmpdir(), fallbackSubdir);
    try {
      fs.mkdirSync(fallback, { recursive: true });
    } catch {
      // Ignore if tmpdir is unavailable; media upload routes will report the write failure explicitly.
    }
    return fallback;
  }
}

const UPLOADS_DIR = ensureWritableDir(
  process.env.VERCEL || process.env.K_SERVICE
    ? path.join(os.tmpdir(), 'calmaleng-uploads')
    : path.resolve(__dirname, 'uploads'),
  'calmaleng-uploads'
);
const CHUNK_STAGING_ROOT = ensureWritableDir(
  path.join(UPLOADS_DIR, '.chunks'),
  'calmaleng-upload-chunks'
);
const R2_CHUNK_STAGING_ROOT = ensureWritableDir(
  path.join(os.tmpdir(), 'calmaleng-r2-chunks'),
  'calmaleng-r2-chunks'
);

const BOOTSTRAPPED_ADMIN_EMAILS = new Set([
  'wanluomovies@gmail.com',
]);
const ALLOWED_VIDEO_EXTS = new Set([
  '.mp4',
  '.webm',
  '.mov',
  '.m4v',
  '.ogg',
  '.ogv',
  '.mkv',
  '.avi',
  '.wmv',
  '.flv',
  '.f4v',
  '.ts',
  '.m2ts',
  '.mts',
  '.mpg',
  '.mpeg',
  '.3gp',
  '.3g2',
  '.vob',
  '.asf',
  '.divx',
]);
const ALLOWED_AUDIO_EXTS = new Set(['.mp3', '.wav', '.aac', '.m4a', '.ogg', '.flac']);
const ALLOWED_IMAGE_EXTS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.jfif',
  '.gif',
  '.avif',
  '.bmp',
  '.ico',
  '.svg',
  '.tif',
  '.tiff',
  '.heic',
  '.heif',
  '.apng',
  '.jp2',
]);
const UNIVERSAL_WEB_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const MAX_VIDEO_BYTES = 500 * 1024 * 1024;
const MAX_R2_PROXY_VIDEO_BYTES = 250 * 1024 * 1024;
const MAX_AUDIO_BYTES = 100 * 1024 * 1024;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_SINGLE_CHUNK_BYTES = 20 * 1024 * 1024;

type PlanAccessType = 'all-movies' | 'per-movie' | 'timed' | 'music-upload';
type UgandaPlanId = string;
type CheckoutPlanId = UgandaPlanId | 'custom-amount';

interface ServerPricingPlan {
  id: string;
  title: string;
  label: string;
  amountUgx: number;
  accessType: PlanAccessType;
  durationMinutes?: number;
}

const DEFAULT_PLAN_CATALOG: Record<
  'watch-4h' | 'single-movie' | 'agent',
  { title: string; amountUgx: number; accessType: PlanAccessType; durationMinutes?: number }
> = {
  'watch-4h': {
    title: 'Watch Only (4h)',
    amountUgx: 1000,
    accessType: 'timed',
    durationMinutes: 240,
  },
  'single-movie': {
    title: 'Per Movie',
    amountUgx: 3500,
    accessType: 'per-movie',
    durationMinutes: 1440,
  },
  agent: {
    title: 'Agent Pass',
    amountUgx: 10000,
    accessType: 'timed',
    durationMinutes: 4320,
  },
};

function getServerDefaultDurationMinutes(planId: string): number {
  if (planId === 'watch-4h') return 240;
  if (planId === 'single-movie' || planId === 'per-movie') return 1440;
  if (planId === 'watch-1-week' || planId === 'all-1-week' || planId === '1-week') return 10080;
  if (planId === '1-day') return 1440;
  if (planId === 'agent' || planId === '3-days') return 4320;
  if (planId === '1-month') return 43200;
  if (planId === '30-mins') return 30;
  return 240;
}

function inferServerPlanAccessType(planId: string, rawAccessType?: unknown): PlanAccessType {
  if (
    rawAccessType === 'all-movies' ||
    rawAccessType === 'per-movie' ||
    rawAccessType === 'timed' ||
    rawAccessType === 'music-upload'
  ) {
    return rawAccessType;
  }
  if (planId === 'single-movie' || planId === 'per-movie') return 'per-movie';
  if (planId === 'music-upload') return 'music-upload';
  if (
    planId === 'watch-4h' ||
    planId === 'agent' ||
    planId === 'watch-1-week' ||
    planId === 'all-1-week' ||
    planId === '1-day' ||
    planId === '3-days' ||
    planId === '1-week' ||
    planId === '1-month' ||
    planId === '30-mins'
  ) {
    return 'timed';
  }
  return 'timed';
}

function formatDisplayAmount(amount: number): string {
  return Number.isInteger(amount)
    ? amount.toLocaleString()
    : amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

interface PendingOrder {
  orderTrackingId: string;
  merchantReference: string;
  uid: string;
  email: string;
  planId: CheckoutPlanId;
  planLabel: string;
  amountUgx: number;
  currency?: string;
  movieId?: string;
  movieTitle?: string;
  status: string;
  createdAt: number;
}

const PESAPAL_PLAN_CODES: Record<string, CheckoutPlanId> = {
  W4: 'watch-4h',
  SM: 'single-movie',
  AG: 'agent',
  W1W: 'watch-1-week',
  W7: 'all-1-week',
  D1: '1-day',
  D3: '3-days',
  W1: '1-week',
  M1: '1-month',
  T: '30-mins',
  P: 'per-movie',
  A: 'all-movies',
  U: 'music-upload',
  M: 'custom-amount',
  C: 'custom-plan',
};

function createPesapalMerchantReference(
  uid: string,
  planId: CheckoutPlanId,
  amountUgx: number,
  currency = 'UGX'
): string {
  const code = Object.entries(PESAPAL_PLAN_CODES).find(([, id]) => id === planId)?.[0] || 'C';
  const minorUnits = Math.max(1, Math.round(normalizePaymentAmount(amountUgx) * 100));
  const safeUid = uid.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 12) || 'guest';
  const safeCurrency = normalizePaymentCurrency(currency);
  return `C2_${safeUid}_${code}_${minorUnits.toString(36)}_${safeCurrency}_${Date.now().toString(36)}`.slice(0, 50);
}

function recoverPesapalOrder(
  merchantReference: string,
  _uid: string
): { planId: CheckoutPlanId; amountUgx: number; currency: string } | null {
  if (merchantReference.startsWith('C2_')) {
    const parts = merchantReference.slice(3).split('_');
    const planCodeIndex = parts.findIndex((p) => Object.hasOwn(PESAPAL_PLAN_CODES, p));
    if (planCodeIndex === -1 || parts.length < planCodeIndex + 3) return null;
    const planCode = parts[planCodeIndex];
    const minorUnits = Number.parseInt(parts[planCodeIndex + 1], 36);
    const currency = parts[planCodeIndex + 2];
    if (!Number.isSafeInteger(minorUnits) || minorUnits < 1 || !/^[A-Z]{3}$/.test(currency)) {
      return null;
    }
    return {
      planId: PESAPAL_PLAN_CODES[planCode],
      amountUgx: Math.round(minorUnits) / 100,
      currency,
    };
  }
  if (!merchantReference.startsWith('C_')) return null;
  const parts = merchantReference.slice(2).split('_');
  if (parts.length < 4) return null;
  const planCodeIndex = parts.findIndex(p => Object.hasOwn(PESAPAL_PLAN_CODES, p));
  if (planCodeIndex === -1 || parts.length < planCodeIndex + 2) return null;
  const planCode = parts[planCodeIndex];
  const amountUgx = Number.parseInt(parts[planCodeIndex + 1], 36);
  if (!Number.isSafeInteger(amountUgx) || amountUgx < 1) {
    return null;
  }
  return { planId: PESAPAL_PLAN_CODES[planCode], amountUgx, currency: 'UGX' };
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  signInProvider?: string;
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

async function assertPublicExternalUrl(rawUrl: string): Promise<URL> {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2000) {
    throw new Error('Invalid external URL.');
  }
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (isBlockedPrivateHostname(host)) {
    throw new Error('Private or local network URLs are not allowed.');
  }
  if (net.isIP(host)) {
    if (isBlockedIpAddress(host)) {
      throw new Error('Private or local network IP addresses are not allowed.');
    }
    return parsed;
  }

  const records = await dns.lookup(host, { all: true }).catch(() => []);
  if (records.length === 0) {
    throw new Error('Unable to resolve the host for this URL.');
  }
  for (const record of records) {
    if (isBlockedIpAddress(record.address)) {
      throw new Error('URL resolves to a restricted network address.');
    }
  }
  return parsed;
}

async function readStreamWithLimit(
  body: globalThis.ReadableStream<Uint8Array> | null,
  maxBytes: number
): Promise<{ buffer: Buffer; truncated: boolean }> {
  if (!body) return { buffer: Buffer.alloc(0), truncated: false };
  const reader = body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  let truncated = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      if (total + value.byteLength > maxBytes) {
        const remaining = maxBytes - total;
        if (remaining > 0) {
          chunks.push(Buffer.from(value.subarray(0, remaining)));
          total += remaining;
        }
        truncated = true;
        await reader.cancel().catch(() => undefined);
        break;
      }
      chunks.push(Buffer.from(value));
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  return { buffer: Buffer.concat(chunks), truncated };
}

async function fetchExternalSafe(
  rawUrl: string,
  options: {
    accept: string;
    maxBytes: number;
    timeoutMs?: number;
    allowTruncateHtml?: boolean;
  }
): Promise<{ status: number; ok: boolean; contentType: string; finalUrl: string; buffer: Buffer }> {
  let currentUrl = rawUrl.trim();
  const cookieJar = new Map<string, string>();
  for (let hop = 0; hop < 6; hop += 1) {
    const validatedUrl = await assertPublicExternalUrl(currentUrl);
    const cookieHeader = Array.from(cookieJar.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
    const upstream = await fetch(validatedUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: {
        Accept: options.accept,
        'Accept-Language': 'en-US,en;q=0.9',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      signal: AbortSignal.timeout(options.timeoutMs ?? 8000),
    });

    const setCookies =
      typeof upstream.headers.getSetCookie === 'function'
        ? upstream.headers.getSetCookie()
        : [];
    for (const rawCookie of setCookies) {
      const pair = rawCookie.split(';')[0]?.trim();
      const eqIdx = pair ? pair.indexOf('=') : -1;
      if (pair && eqIdx > 0) {
        cookieJar.set(pair.slice(0, eqIdx).trim(), pair.slice(eqIdx + 1).trim());
      }
    }

    if (upstream.status >= 300 && upstream.status < 400) {
      const location = upstream.headers.get('location');
      await upstream.body?.cancel().catch(() => undefined);
      if (!location) {
        throw new Error('Upstream redirect missing Location header.');
      }
      currentUrl = new URL(location, validatedUrl).toString();
      continue;
    }

    const contentType = (upstream.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
    const isHtml = contentType.includes('text/html') || contentType.includes('application/xhtml+xml');
    const readLimit = options.allowTruncateHtml && !isHtml ? 65536 : options.maxBytes;
    const { buffer, truncated } = await readStreamWithLimit(upstream.body, readLimit);
    if (truncated && !(options.allowTruncateHtml)) {
      throw new Error('External file exceeds the allowed size limit.');
    }

    return {
      status: upstream.status,
      ok: upstream.ok,
      contentType,
      finalUrl: validatedUrl.toString(),
      buffer,
    };
  }
  throw new Error('Too many redirects from external URL.');
}

const SAFE_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/jfif',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/bmp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'image/apng',
]);

function detectImageContentType(buffer: Buffer, headerMime: string): string | null {
  const normalizedHeader = headerMime.toLowerCase().split(';')[0].trim();
  if (normalizedHeader === 'image/svg+xml' || normalizedHeader.includes('html') || normalizedHeader.includes('xml')) {
    return null;
  }

  const headText = buffer.subarray(0, Math.min(256, buffer.length)).toString('utf8').trimStart().toLowerCase();
  if (headText.startsWith('<svg') || headText.startsWith('<?xml') || headText.startsWith('<!doctype html') || headText.startsWith('<html')) {
    return null;
  }

  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (buffer.length >= 6 && buffer.subarray(0, 4).toString('ascii') === 'GIF8') {
    return 'image/gif';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(4, 8).toString('ascii') === 'ftyp'
  ) {
    const brand = buffer.subarray(8, 12).toString('ascii').toLowerCase();
    if (brand === 'avif' || brand === 'avis') {
      return 'image/avif';
    }
  }
  if (buffer.length >= 2 && buffer[0] === 0x42 && buffer[1] === 0x4d) {
    return 'image/bmp';
  }

  if (SAFE_IMAGE_MIME_TYPES.has(normalizedHeader)) {
    return normalizedHeader === 'image/jfif' || normalizedHeader === 'image/jpg' || normalizedHeader === 'image/pjpeg'
      ? 'image/jpeg'
      : normalizedHeader;
  }

  return null;
}

function isGoogleDriveFolderUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    if (host !== 'drive.google.com' && !host.endsWith('.drive.google.com')) return false;
    return /\/folders?\//i.test(parsed.pathname) || parsed.pathname.toLowerCase() === '/folderview';
  } catch {
    return false;
  }
}

function extractGoogleDriveFileId(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || isGoogleDriveFolderUrl(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    let candidate: string | null = null;
    if (
      host === 'drive.google.com' ||
      host.endsWith('.drive.google.com') ||
      host === 'docs.google.com' ||
      host === 'drive.usercontent.google.com'
    ) {
      const fileMatch = /\/file\/(?:[^/]+\/)*d\/([a-zA-Z0-9_-]+)/.exec(parsed.pathname);
      candidate = fileMatch?.[1] || parsed.searchParams.get('id');
    } else if (/^lh\d+\.googleusercontent\.com$/i.test(host)) {
      const lhMatch = /^\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/.exec(parsed.pathname);
      candidate = lhMatch?.[1] || null;
    }
    if (candidate && /^[a-zA-Z0-9_-]{10,120}$/.test(candidate)) {
      return candidate;
    }
  } catch {
    return null;
  }
  return null;
}

function getGoogleDrivePosterCandidates(fileId: string): string[] {
  const encoded = encodeURIComponent(fileId);
  return [
    `https://drive.google.com/thumbnail?id=${encoded}&sz=w1600`,
    `https://drive.google.com/thumbnail?id=${encoded}&sz=w1000`,
    `https://lh3.googleusercontent.com/d/${encoded}=w1600`,
    `https://drive.usercontent.google.com/download?id=${encoded}&export=view&confirm=t`,
    `https://drive.google.com/uc?export=view&id=${encoded}&confirm=t`,
  ];
}

async function fetchGoogleDriveImage(
  fileId: string,
  timeoutMs = 5500
): Promise<{ buffer: Buffer; detectedMime: string; finalUrl: string; canonicalUrl: string }> {
  const candidates = getGoogleDrivePosterCandidates(fileId);
  let sawLoginWall = false;

  for (const candidateUrl of candidates) {
    try {
      const fetched = await fetchExternalSafe(candidateUrl, {
        accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        maxBytes: MAX_IMAGE_BYTES,
        timeoutMs,
      });
      if (fetched.finalUrl.includes('accounts.google.com')) {
        sawLoginWall = true;
        break;
      }
      if (!fetched.ok) continue;
      const detectedMime = detectImageContentType(fetched.buffer, fetched.contentType);
      if (detectedMime) {
        return {
          buffer: fetched.buffer,
          detectedMime,
          finalUrl: fetched.finalUrl,
          canonicalUrl: candidates[0],
        };
      }
    } catch {
      // Try next Google Drive image endpoint
    }
  }

  if (!sawLoginWall) {
    try {
      const viewPage = await fetchExternalSafe(
        `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`,
        {
          accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
          maxBytes: 512 * 1024,
          timeoutMs,
          allowTruncateHtml: true,
        }
      );
      if (viewPage.finalUrl.includes('accounts.google.com')) {
        sawLoginWall = true;
      } else if (viewPage.ok) {
        const html = viewPage.buffer.toString('utf8');
        const extracted = extractPosterFromHtml(html, viewPage.finalUrl);
        if (
          extracted.posterUrl &&
          !extracted.posterUrl.includes('ssl.gstatic.com/docs/doclist/images/') &&
          !extracted.posterUrl.includes('drive_2020q4')
        ) {
          const imgFetched = await fetchExternalSafe(extracted.posterUrl, {
            accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
            maxBytes: MAX_IMAGE_BYTES,
            timeoutMs,
          });
          if (imgFetched.ok) {
            const detectedMime = detectImageContentType(imgFetched.buffer, imgFetched.contentType);
            if (detectedMime) {
              return {
                buffer: imgFetched.buffer,
                detectedMime,
                finalUrl: imgFetched.finalUrl,
                canonicalUrl: candidates[0],
              };
            }
          }
        }
      }
    } catch {
      // Fall through to descriptive error
    }
  }

  if (sawLoginWall) {
    throw new Error(
      'This Google Drive file is private. In Google Drive, click Share and set General access to "Anyone with the link".'
    );
  }
  throw new Error(
    'Google Drive image could not be loaded. Make sure the file is an image (JPG/PNG/WebP) shared with "Anyone with the link".'
  );
}

function decodeHtmlAttributeEntities(raw: string): string {
  return raw
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .trim();
}

function parseHtmlTagAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([a-zA-Z0-9:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(tag)) !== null) {
    const key = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[key] = decodeHtmlAttributeEntities(val);
  }
  return attrs;
}

function findImageInJsonLd(node: unknown): string | null {
  if (!node) return null;
  if (typeof node === 'string') return node.trim() || null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findImageInJsonLd(item);
      if (found) return found;
    }
    return null;
  }
  if (typeof node === 'object') {
    const rec = node as Record<string, unknown>;
    if ('image' in rec) {
      const found = findImageInJsonLd(rec.image);
      if (found) return found;
    }
    if ('thumbnailUrl' in rec) {
      const found = findImageInJsonLd(rec.thumbnailUrl);
      if (found) return found;
    }
    if ('url' in rec && typeof rec.url === 'string') {
      return rec.url.trim() || null;
    }
    if ('@graph' in rec) {
      const found = findImageInJsonLd(rec['@graph']);
      if (found) return found;
    }
  }
  return null;
}

function extractPosterFromHtml(html: string, baseUrl: string): { posterUrl: string | null; pageTitle: string | null } {
  let ogTitle: string | null = null;
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const rawTitle = titleMatch?.[1] ? decodeHtmlAttributeEntities(titleMatch[1].replace(/\s+/g, ' ')) : null;

  const metaCandidates = new Map<string, string>();
  const metaTagRegex = /<meta\b[^>]*>/gi;
  let metaMatch: RegExpExecArray | null;
  while ((metaMatch = metaTagRegex.exec(html)) !== null) {
    const attrs = parseHtmlTagAttributes(metaMatch[0]);
    const key = (attrs.property || attrs.name || attrs.itemprop || '').toLowerCase();
    const content = attrs.content;
    if (!key || !content) continue;
    if (key === 'og:title' || key === 'twitter:title') {
      ogTitle = ogTitle || content;
    }
    if (!metaCandidates.has(key)) {
      metaCandidates.set(key, content);
    }
  }

  let imageSrcLink: string | null = null;
  const linkTagRegex = /<link\b[^>]*>/gi;
  let linkMatch: RegExpExecArray | null;
  while ((linkMatch = linkTagRegex.exec(html)) !== null) {
    const attrs = parseHtmlTagAttributes(linkMatch[0]);
    const rel = (attrs.rel || '').toLowerCase().split(/\s+/);
    if (rel.includes('image_src') && attrs.href) {
      imageSrcLink = attrs.href;
      break;
    }
  }

  let jsonLdImage: string | null = null;
  const ldJsonRegex = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let ldMatch: RegExpExecArray | null;
  while ((ldMatch = ldJsonRegex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(ldMatch[1]);
      const found = findImageInJsonLd(parsed);
      if (found) {
        jsonLdImage = found;
        break;
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }

  let firstImgSrc: string | null = null;
  const imgTagRegex = /<img\b[^>]*>/gi;
  let imgMatch: RegExpExecArray | null;
  while ((imgMatch = imgTagRegex.exec(html)) !== null) {
    const attrs = parseHtmlTagAttributes(imgMatch[0]);
    const candidate = attrs.src || attrs['data-src'] || '';
    if (!candidate || candidate.startsWith('data:')) continue;
    const lower = candidate.toLowerCase().split('?')[0];
    if (lower.endsWith('.svg') || lower.includes('sprite') || lower.includes('favicon') || lower.includes('logo')) {
      continue;
    }
    firstImgSrc = candidate;
    break;
  }

  const orderedCandidates = [
    metaCandidates.get('og:image:secure_url'),
    metaCandidates.get('og:image'),
    metaCandidates.get('og:image:url'),
    metaCandidates.get('twitter:image:src'),
    metaCandidates.get('twitter:image'),
    metaCandidates.get('image'),
    imageSrcLink,
    jsonLdImage,
    firstImgSrc,
  ];

  for (const rawCandidate of orderedCandidates) {
    if (!rawCandidate) continue;
    try {
      const resolved = new URL(rawCandidate, baseUrl);
      if (resolved.protocol === 'https:' || resolved.protocol === 'http:') {
        return {
          posterUrl: resolved.toString(),
          pageTitle: (ogTitle || rawTitle || '').slice(0, 120) || null,
        };
      }
    } catch {
      // Try next candidate
    }
  }

  return {
    posterUrl: null,
    pageTitle: (ogTitle || rawTitle || '').slice(0, 120) || null,
  };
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
}

async function getPesapalCredentialState(): Promise<PesapalCredentialState> {
  const envKey = (process.env.PESAPAL_CONSUMER_KEY || process.env.API_KEY_4 || '').trim();
  const envSecret = (process.env.PESAPAL_CONSUMER_SECRET || process.env.API_KEY_2_3 || '').trim();
  const envCredentials = envKey && envSecret ? { consumerKey: envKey, consumerSecret: envSecret } : null;
  try {
    const store = await readGatewayStore();
    const adminCredentials = store.credentials.pesapal;
    if (adminCredentials?.consumerKey && adminCredentials.consumerSecret) {
      return {
        credentials: { consumerKey: adminCredentials.consumerKey, consumerSecret: adminCredentials.consumerSecret },
        source: 'admin',
      };
    }
  } catch {
    // Environment credentials remain available when secure admin storage is unavailable.
  }
  return { credentials: envCredentials, source: envCredentials ? 'environment' : 'none' };
}

async function savePesapalCredentials(credentials: PesapalCredentials, updatedBy: string): Promise<void> {
  const store = await readGatewayStore();
  store.credentials.pesapal = { ...credentials, mode: 'live' };
  store.validatedAt.pesapal = new Date().toISOString();
  if (!store.activeGateway) {
    store.activeGateway = DEFAULT_PAYMENT_GATEWAY_ID;
  }
  await writeGatewayStore(store, updatedBy);
}

function getPesajetEnvCredentials(): PaymentGatewayCredentials | null {
  const publicKey = (process.env.PESAJET_PUBLIC_KEY || '').trim();
  const secretKey = (process.env.PESAJET_SECRET_KEY || '').trim();
  const apiKey = (process.env.PESAJET_API_KEY || '').trim();
  if (!publicKey && !secretKey && !apiKey) return null;
  const mode = (process.env.PESAJET_ENV || 'live').trim().toLowerCase() === 'sandbox' ? 'sandbox' : 'live';
  const webhookSecret = (process.env.PESAJET_WEBHOOK_SECRET || '').trim();
  const apiBaseUrl = (process.env.PESAJET_BASE_URL || '').trim();
  return {
    ...(publicKey ? { publicKey } : apiKey ? { publicKey: apiKey } : {}),
    ...(secretKey ? { secretKey } : apiKey ? { secretKey: apiKey } : {}),
    ...(apiKey ? { apiKey } : {}),
    mode,
    ...(webhookSecret ? { webhookSecret } : {}),
    ...(apiBaseUrl ? { apiBaseUrl } : {}),
  };
}

interface PesajetWebhookCacheEntry {
  status: 'COMPLETED' | 'FAILED' | 'PENDING';
  amount: number | null;
  currency: string | null;
  reference: string | null;
  alternateReferences?: string[];
  reason?: string | null;
  receivedAt: number;
}
const pesajetWebhookEvents = new Map<string, PesajetWebhookCacheEntry>();
const MAX_PESAJET_WEBHOOK_EVENTS = 2000;

interface PesajetWebhookDiagEntry {
  receivedAtMs: number;
  accepted: boolean;
  httpStatus: number;
  eventType: string;
  status: string;
  maskedRef: string;
  reason: string;
}
const pesajetWebhookDiagLog: PesajetWebhookDiagEntry[] = [];
const MAX_PESAJET_WEBHOOK_DIAG = 25;

function maskReferenceForDiag(ref: string): string {
  const clean = ref.trim();
  if (!clean) return '—';
  if (clean.length <= 8) return `${clean.slice(0, 2)}***`;
  return `${clean.slice(0, 4)}…${clean.slice(-4)}`;
}

function recordPesajetWebhookDiag(entry: PesajetWebhookDiagEntry): void {
  pesajetWebhookDiagLog.unshift(entry);
  if (pesajetWebhookDiagLog.length > MAX_PESAJET_WEBHOOK_DIAG) {
    pesajetWebhookDiagLog.length = MAX_PESAJET_WEBHOOK_DIAG;
  }
}

function recordPesajetWebhookEvent(key: string, entry: PesajetWebhookCacheEntry): void {
  const cleanKey = key.trim();
  if (!cleanKey) return;
  if (pesajetWebhookEvents.size >= MAX_PESAJET_WEBHOOK_EVENTS) {
    const oldestKey = pesajetWebhookEvents.keys().next().value;
    if (oldestKey) pesajetWebhookEvents.delete(oldestKey);
  }
  pesajetWebhookEvents.set(cleanKey, entry);
}

interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  jurisdiction: 'default' | 'eu' | 'fedramp';
  host: string;
  publicUrl: string | null;
}

const R2_CREDENTIALS_FILE = path.resolve(UPLOADS_DIR, 'r2-credentials.json');

function normalizeR2Jurisdiction(raw?: string | null): 'default' | 'eu' | 'fedramp' {
  const val = (raw || '').trim().toLowerCase();
  if (val === 'eu') return 'eu';
  if (val === 'fedramp') return 'fedramp';
  return 'default';
}

function parseR2AccountIdInput(raw?: string | null): {
  accountId: string;
  inferredJurisdiction?: 'default' | 'eu' | 'fedramp';
} {
  const trimmed = (raw || '').trim();
  if (!trimmed) return { accountId: '' };
  const hostMatch =
    /^(?:https?:\/\/)?([a-zA-Z0-9_-]{8,64})(?:\.(eu|fedramp))?\.r2\.cloudflarestorage\.com(?:\/.*)?$/i.exec(
      trimmed
    );
  if (hostMatch) {
    const jur = hostMatch[2]?.toLowerCase();
    return {
      accountId: hostMatch[1],
      inferredJurisdiction:
        jur === 'eu' ? 'eu' : jur === 'fedramp' ? 'fedramp' : undefined,
    };
  }
  return { accountId: trimmed };
}

function buildR2Host(accountId: string, jurisdiction: 'default' | 'eu' | 'fedramp'): string {
  if (jurisdiction === 'eu') return `${accountId}.eu.r2.cloudflarestorage.com`;
  if (jurisdiction === 'fedramp') return `${accountId}.fedramp.r2.cloudflarestorage.com`;
  return `${accountId}.r2.cloudflarestorage.com`;
}

function loadAdminR2Credentials(): {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  jurisdiction?: string;
  publicUrl: string;
} | null {
  try {
    if (fs.existsSync(R2_CREDENTIALS_FILE)) {
      const data = JSON.parse(fs.readFileSync(R2_CREDENTIALS_FILE, 'utf8'));
      if (data?.accountId && data?.accessKeyId && data?.secretAccessKey && data?.bucket) {
        return data;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function getR2Config(): R2Config | null {
  const adminCreds = loadAdminR2Credentials();
  const parsedAccount = parseR2AccountIdInput(
    adminCreds?.accountId || process.env.R2_ACCOUNT_ID?.trim() || ''
  );
  const accountId = parsedAccount.accountId;
  const accessKeyId = adminCreds?.accessKeyId || process.env.R2_ACCESS_KEY_ID?.trim() || '';
  const secretAccessKey = adminCreds?.secretAccessKey || process.env.R2_SECRET_ACCESS_KEY?.trim() || '';
  const bucket = adminCreds?.bucket || process.env.R2_BUCKET_NAME?.trim() || '';
  const jurisdiction = normalizeR2Jurisdiction(
    adminCreds?.jurisdiction || process.env.R2_JURISDICTION || parsedAccount.inferredJurisdiction
  );
  const rawPublicUrl = adminCreds?.publicUrl || process.env.R2_PUBLIC_URL?.trim() || '';

  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
    return null;
  }
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(accountId)) {
    return null;
  }
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) {
    return null;
  }

  const publicUrl = rawPublicUrl ? validatePaymentBackendUrl(rawPublicUrl) : null;
  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucket,
    jurisdiction,
    host: buildR2Host(accountId, jurisdiction),
    publicUrl,
  };
}

function validateR2ObjectKey(rawKey: string): string | null {
  const cleaned = rawKey.trim().replace(/^\/+/, '');
  if (!cleaned || cleaned.length > 400) return null;
  if (cleaned.includes('..') || cleaned.includes('\\') || /[\x00-\x1f]/.test(cleaned)) {
    return null;
  }
  const segments = cleaned.split('/').filter(Boolean);
  if (segments.length === 0) return null;
  if (segments.some((seg) => !/^[a-zA-Z0-9._ ()-]+$/.test(seg))) {
    return null;
  }
  const ext = path.extname(segments[segments.length - 1]).toLowerCase();
  if (!ALLOWED_VIDEO_EXTS.has(ext) && !ALLOWED_AUDIO_EXTS.has(ext) && !ALLOWED_IMAGE_EXTS.has(ext)) {
    return null;
  }
  return segments.join('/');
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

function inferContentTypeFromExt(ext: string, kind?: 'video' | 'image' | 'audio'): string {
  if (kind === 'audio' && ext === '.ogg') return 'audio/ogg';
  const map: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.m4v': 'video/x-m4v',
    '.ogg': 'video/ogg',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.aac': 'audio/aac',
    '.m4a': 'audio/mp4',
    '.flac': 'audio/flac',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.jfif': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.avif': 'image/avif',
    '.bmp': 'image/bmp',
    '.ico': 'image/x-icon',
    '.svg': 'image/svg+xml',
    '.tif': 'image/tiff',
    '.tiff': 'image/tiff',
    '.heic': 'image/heic',
    '.heif': 'image/heif',
    '.apng': 'image/apng',
    '.jp2': 'image/jp2',
  };
  return map[ext] || 'application/octet-stream';
}

function normalizeMediaContentType(
  rawHeader: unknown,
  ext: string,
  kind?: 'video' | 'image' | 'audio'
): string {
  const raw = String(rawHeader || '').toLowerCase().split(';')[0].trim();
  if (
    !raw ||
    raw === 'application/octet-stream' ||
    raw === 'binary/octet-stream' ||
    raw === 'image/jfif'
  ) {
    return inferContentTypeFromExt(ext, kind);
  }
  return raw;
}

function resolveUploadExtension(rawFilename: string, contentTypeHeader: unknown, mediaKind: string): string {
  const ext = path.extname(rawFilename).toLowerCase();
  if (ext) return ext;
  const mime = String(contentTypeHeader || '').toLowerCase().split(';')[0].trim();
  if (mediaKind === 'image') {
    const map: Record<string, string> = {
      'image/jpeg': '.jpg',
      'image/jpg': '.jpg',
      'image/pjpeg': '.jpg',
      'image/jfif': '.jfif',
      'image/png': '.png',
      'image/webp': '.webp',
      'image/gif': '.gif',
      'image/avif': '.avif',
      'image/bmp': '.bmp',
      'image/x-ms-bmp': '.bmp',
      'image/x-icon': '.ico',
      'image/vnd.microsoft.icon': '.ico',
      'image/svg+xml': '.svg',
      'image/tiff': '.tiff',
      'image/heic': '.heic',
      'image/heif': '.heif',
      'image/apng': '.apng',
      'image/jp2': '.jp2',
    };
    return map[mime] || '';
  }
  if (mediaKind === 'audio') {
    const map: Record<string, string> = {
      'audio/mpeg': '.mp3',
      'audio/mp3': '.mp3',
      'audio/wav': '.wav',
      'audio/x-wav': '.wav',
      'audio/aac': '.aac',
      'audio/mp4': '.m4a',
      'audio/x-m4a': '.m4a',
      'audio/ogg': '.ogg',
      'audio/flac': '.flac',
    };
    return map[mime] || '';
  }
  const videoMap: Record<string, string> = {
    'video/mp4': '.mp4',
    'video/webm': '.webm',
    'video/quicktime': '.mov',
    'video/x-m4v': '.m4v',
    'video/ogg': '.ogg',
    'video/mpeg': '.mpg',
    'video/mpg': '.mpg',
    'video/x-mpeg': '.mpg',
    'video/mp2t': '.ts',
  };
  return videoMap[mime] || '';
}

function detectFileImageSignature(head: Buffer): 'jpeg' | 'png' | 'gif' | 'webp' | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    return 'jpeg';
  }
  if (
    head.length >= 8 &&
    head[0] === 0x89 &&
    head[1] === 0x50 &&
    head[2] === 0x4e &&
    head[3] === 0x47 &&
    head[4] === 0x0d &&
    head[5] === 0x0a &&
    head[6] === 0x1a &&
    head[7] === 0x0a
  ) {
    return 'png';
  }
  if (head.length >= 6 && head.subarray(0, 4).toString('ascii') === 'GIF8') {
    return 'gif';
  }
  if (
    head.length >= 12 &&
    head.subarray(0, 4).toString('ascii') === 'RIFF' &&
    head.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

function shouldKeepOriginalImageFile(head: Buffer, ext: string): boolean {
  const sig = detectFileImageSignature(head);
  if (!sig || !UNIVERSAL_WEB_IMAGE_EXTS.has(ext)) return false;
  if (sig === 'jpeg') return ext === '.jpg' || ext === '.jpeg';
  if (sig === 'png') return ext === '.png';
  if (sig === 'gif') return ext === '.gif';
  if (sig === 'webp') return ext === '.webp';
  return false;
}

function pickConvertedImageExt(sourceExt: string): '.png' | '.jpg' {
  if (
    sourceExt === '.png' ||
    sourceExt === '.webp' ||
    sourceExt === '.svg' ||
    sourceExt === '.ico' ||
    sourceExt === '.apng' ||
    sourceExt === '.tif' ||
    sourceExt === '.tiff'
  ) {
    return '.png';
  }
  return '.jpg';
}

async function convertImageFileToWebFormat(inputPath: string, sourceExt: string): Promise<{
  outputPath: string;
  targetExt: '.png' | '.jpg';
}> {
  const targetExt = pickConvertedImageExt(sourceExt);
  const outputPath = `${inputPath}.converted${targetExt}`;

  const convertArgs =
    targetExt === '.png'
      ? [`${inputPath}[0]`, '-auto-orient', '-thumbnail', '2048x2048>', '-strip', outputPath]
      : [
          `${inputPath}[0]`,
          '-background',
          'white',
          '-alpha',
          'remove',
          '-alpha',
          'off',
          '-auto-orient',
          '-thumbnail',
          '2048x2048>',
          '-strip',
          '-quality',
          '90',
          outputPath,
        ];

  try {
    await execFileAsync('convert', convertArgs, { timeout: 25000 });
    const st = await fs.promises.stat(outputPath).catch(() => null);
    if (st && st.size > 0) {
      return { outputPath, targetExt };
    }
  } catch {
    await fs.promises.unlink(outputPath).catch(() => undefined);
  }

  try {
    await execFileAsync(
      'ffmpeg',
      ['-y', '-i', inputPath, '-frames:v', '1', outputPath],
      { timeout: 25000 }
    );
    const st = await fs.promises.stat(outputPath).catch(() => null);
    if (st && st.size > 0) {
      return { outputPath, targetExt };
    }
  } catch {
    await fs.promises.unlink(outputPath).catch(() => undefined);
  }

  throw new Error('Uploaded image format could not be processed. Please try another image file.');
}

async function normalizeUploadedImageFileOnServer(
  filePath: string,
  ext: string
): Promise<{ path: string; ext: string; size: number }> {
  const handle = await fs.promises.open(filePath, 'r');
  const head = Buffer.alloc(16);
  try {
    await handle.read(head, 0, 16, 0);
  } finally {
    await handle.close();
  }

  if (shouldKeepOriginalImageFile(head, ext)) {
    const st = await fs.promises.stat(filePath);
    return { path: filePath, ext, size: st.size };
  }

  const sig = detectFileImageSignature(head);
  if (sig) {
    const extBySig: Record<'jpeg' | 'png' | 'gif' | 'webp', string> = {
      jpeg: '.jpg',
      png: '.png',
      gif: '.gif',
      webp: '.webp',
    };
    const st = await fs.promises.stat(filePath);
    return { path: filePath, ext: extBySig[sig], size: st.size };
  }

  const converted = await convertImageFileToWebFormat(filePath, ext);
  await fs.promises.unlink(filePath).catch(() => undefined);
  const st = await fs.promises.stat(converted.outputPath);
  return { path: converted.outputPath, ext: converted.targetExt, size: st.size };
}

async function normalizeImageBufferForUpload(
  bodyBuffer: Buffer,
  ext: string,
  contentType: string
): Promise<{ buffer: Buffer; ext: string; contentType: string }> {
  const head = bodyBuffer.subarray(0, Math.min(16, bodyBuffer.length));
  if (shouldKeepOriginalImageFile(head, ext)) {
    return { buffer: bodyBuffer, ext, contentType };
  }
  const sig = detectFileImageSignature(head);
  if (sig) {
    const extBySig: Record<'jpeg' | 'png' | 'gif' | 'webp', string> = {
      jpeg: '.jpg',
      png: '.png',
      gif: '.gif',
      webp: '.webp',
    };
    const nextExt = extBySig[sig];
    return {
      buffer: bodyBuffer,
      ext: nextExt,
      contentType: inferContentTypeFromExt(nextExt, 'image'),
    };
  }

  const tmpDir = os.tmpdir();
  const safeExt = /^[.][a-z0-9]{1,8}$/i.test(ext) ? ext : '.img';
  const tmpInput = path.join(
    tmpDir,
    `img-norm-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`
  );
  let tmpOutput: string | null = null;
  try {
    await fs.promises.writeFile(tmpInput, bodyBuffer);
    const converted = await convertImageFileToWebFormat(tmpInput, safeExt);
    tmpOutput = converted.outputPath;
    const outBuffer = await fs.promises.readFile(converted.outputPath);
    return {
      buffer: outBuffer,
      ext: converted.targetExt,
      contentType: inferContentTypeFromExt(converted.targetExt, 'image'),
    };
  } finally {
    await fs.promises.unlink(tmpInput).catch(() => undefined);
    if (tmpOutput) {
      await fs.promises.unlink(tmpOutput).catch(() => undefined);
    }
  }
}

function sanitizeDownloadFilename(rawRequested: string, fallbackName: string, ext: string): string {
  const cleaned = rawRequested
    .replace(/[/\\:*?"<>|\r\n\x00-\x1f]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  if (!cleaned) return fallbackName;
  return cleaned.toLowerCase().endsWith(ext.toLowerCase()) ? cleaned : `${cleaned}${ext}`;
}

let cachedGoogleCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getGoogleSecureTokenCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedGoogleCerts && now < cachedGoogleCerts.expiresAt) {
    return cachedGoogleCerts.certs;
  }
  const res = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
    { signal: AbortSignal.timeout(5000) }
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch Google public certs (${res.status})`);
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;
  cachedGoogleCerts = {
    certs,
    expiresAt: now + Math.max(60_000, Math.min(maxAgeMs, 24 * 3600 * 1000)),
  };
  return certs;
}

async function verifyFirebaseJwtWithCerts(
  idToken: string
): Promise<VerifiedFirebaseUser | null> {
  if (allowedFirebaseProjectIds.size === 0) {
    console.warn('[auth] JWT verification skipped: no Firebase project ID configured.');
    return null;
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    console.warn('[auth] JWT verification failed: malformed token.');
    return null;
  }
  const [headerB64, payloadB64, sigB64] = parts;

  try {
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      auth_time?: number;
      email?: string;
      email_verified?: boolean;
      name?: string;
      firebase?: {
        sign_in_provider?: string;
      };
    };

    if (header.alg !== 'RS256' || !header.kid) {
      console.warn('[auth] JWT verification failed: unsupported alg or missing kid.');
      return null;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.aud || !allowedFirebaseProjectIds.has(payload.aud)) {
      console.warn(`[auth] JWT verification failed: aud mismatch (${String(payload.aud)}).`);
      return null;
    }
    if (payload.iss !== `https://securetoken.google.com/${payload.aud}`) {
      console.warn(`[auth] JWT verification failed: iss mismatch (${String(payload.iss)}).`);
      return null;
    }
    if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) {
      console.warn('[auth] JWT verification failed: invalid sub.');
      return null;
    }
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 60) {
      console.warn('[auth] JWT verification failed: token expired.');
      return null;
    }
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 600) {
      console.warn('[auth] JWT verification failed: token iat in future.');
      return null;
    }

    let certs = await getGoogleSecureTokenCerts(false);
    let cert = certs[header.kid];
    if (!cert) {
      certs = await getGoogleSecureTokenCerts(true);
      cert = certs[header.kid];
    }
    if (!cert) {
      console.warn(`[auth] JWT verification failed: unknown cert kid (${header.kid}).`);
      return null;
    }

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const validSig = verifier.verify(cert, Buffer.from(sigB64, 'base64url'));
    if (!validSig) {
      console.warn('[auth] JWT verification failed: invalid signature.');
      return null;
    }

    const email = typeof payload.email === 'string' ? payload.email : '';
    const signInProvider =
      typeof payload.firebase?.sign_in_provider === 'string'
        ? payload.firebase.sign_in_provider
        : '';
    return {
      uid: payload.sub,
      email,
      displayName: payload.name || (email ? email.split('@')[0] : 'Member'),
      emailVerified: Boolean(payload.email_verified),
      signInProvider,
    };
  } catch (err) {
    console.warn('[auth] JWT verification error:', err instanceof Error ? err.message : 'unknown');
    return null;
  }
}

function extractSignInProviderFromJwt(idToken: string): string {
  try {
    const parts = idToken.split('.');
    if (parts.length !== 3) return '';
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      firebase?: { sign_in_provider?: string };
    };
    return typeof payload.firebase?.sign_in_provider === 'string'
      ? payload.firebase.sign_in_provider
      : '';
  } catch {
    return '';
  }
}

function extractIdTokenFromInput(input?: string | Request): string | null {
  if (!input) return null;
  if (typeof input === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(input.trim());
    return match ? match[1].trim() || null : null;
  }

  const customHeader = input.headers['x-firebase-id-token'];
  const rawCustom = Array.isArray(customHeader) ? customHeader[0] : customHeader;
  if (typeof rawCustom === 'string' && rawCustom.trim()) {
    const cleaned = rawCustom.trim().replace(/^Bearer\s+/i, '');
    if (cleaned) return cleaned;
  }

  const authHeader = input.headers.authorization;
  if (typeof authHeader === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (match && match[1].trim()) return match[1].trim();
  }
  return null;
}

async function verifyFirebaseIdTokenOnly(
  idToken: string
): Promise<{ user: VerifiedFirebaseUser; idToken: string } | null> {
  if (!idToken) return null;
  if (firebaseApiKey) {
    try {
      const res = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
          signal: AbortSignal.timeout(5000),
        }
      );

      if (res.ok) {
        const data = (await res.json()) as {
          users?: Array<{
            localId?: string;
            email?: string;
            displayName?: string;
            emailVerified?: boolean;
            providerUserInfo?: Array<{ providerId?: string }>;
          }>;
        };
        const user = data.users?.[0];
        if (user?.localId) {
          const email = typeof user.email === 'string' ? user.email : '';
          const jwtProvider = extractSignInProviderFromJwt(idToken);
          const signInProvider =
            jwtProvider ||
            (Array.isArray(user.providerUserInfo) && user.providerUserInfo.length === 0 && !email
              ? 'anonymous'
              : '');
          return {
            idToken,
            user: {
              uid: user.localId,
              email,
              displayName: user.displayName || (email ? email.split('@')[0] : 'Member'),
              emailVerified: Boolean(user.emailVerified),
              signInProvider,
            },
          };
        }
      }
    } catch {
      // Fall through to cryptographic certificate verification
    }
  }

  const jwtUser = await verifyFirebaseJwtWithCerts(idToken);
  if (!jwtUser) return null;
  return { idToken, user: jwtUser };
}

async function verifyFirebaseToken(
  authSource?: string | Request
): Promise<{ user: VerifiedFirebaseUser; idToken: string } | null> {
  const bearerToken = extractBearerHeaderOnly(authSource);
  if (!bearerToken) return null;
  return verifyFirebaseIdTokenOnly(bearerToken);
}

function isServerRootOwner(user: VerifiedFirebaseUser): boolean {
  return (
    user.signInProvider !== 'anonymous' &&
    Boolean(user.emailVerified) &&
    BOOTSTRAPPED_ADMIN_EMAILS.has(user.email.trim().toLowerCase())
  );
}

async function isServerAdmin(user: VerifiedFirebaseUser, idToken: string): Promise<boolean> {
  if (user.signInProvider === 'anonymous') return false;
  if (isServerRootOwner(user)) {
    return true;
  }
  if (!idToken) return false;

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

async function hasActiveMusicUploadPass(uid: string, idToken: string): Promise<boolean> {
  if (!firebaseProjectId || !uid || !idToken) return false;
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseProjectId
    )}/databases/${encodeURIComponent(
      firebaseDatabaseId
    )}/documents/users/${encodeURIComponent(uid)}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return false;
    const docData = (await res.json()) as {
      fields?: {
        musicUploadExpiresAtMs?: { integerValue?: string; doubleValue?: number | string };
      };
    };
    const raw =
      docData.fields?.musicUploadExpiresAtMs?.integerValue ??
      docData.fields?.musicUploadExpiresAtMs?.doubleValue;
    const expiresAtMs = Number(raw);
    return Number.isFinite(expiresAtMs) && expiresAtMs > Date.now();
  } catch {
    return false;
  }
}

function isAgentPlanIdentity(planId?: string | null, planLabel?: string | null): boolean {
  const id = (planId || '').trim().toLowerCase();
  const label = (planLabel || '').trim().toLowerCase();
  if (id === 'agent' || /^agent([_-].*)?$/.test(id)) return true;
  if (label.includes('agent')) return true;
  return false;
}

interface VerifiedAgentSubscriptionEntry {
  uid: string;
  planId: string;
  planLabel: string;
  expiresAtMs: number;
  verifiedAtMs: number;
}

const VERIFIED_AGENT_SUB_DIR = process.env.VERCEL
  ? path.join('/tmp', 'calmaleng-data')
  : path.resolve(process.cwd(), '.data');
const VERIFIED_AGENT_SUB_FILE = path.join(
  VERIFIED_AGENT_SUB_DIR,
  'verified-agent-subscriptions.json'
);
const verifiedAgentSubscriptionsByUid = new Map<string, VerifiedAgentSubscriptionEntry>();
let verifiedAgentSubLoaded = false;
let verifiedAgentSubWriteChain: Promise<unknown> = Promise.resolve();

async function ensureVerifiedAgentSubscriptionsLoaded(): Promise<void> {
  if (verifiedAgentSubLoaded) return;
  verifiedAgentSubLoaded = true;
  try {
    const raw = await fs.promises.readFile(VERIFIED_AGENT_SUB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return;
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as Partial<VerifiedAgentSubscriptionEntry>;
      if (
        typeof entry.uid === 'string' &&
        entry.uid.trim() &&
        typeof entry.planId === 'string' &&
        typeof entry.expiresAtMs === 'number' &&
        Number.isFinite(entry.expiresAtMs) &&
        typeof entry.verifiedAtMs === 'number' &&
        Number.isFinite(entry.verifiedAtMs)
      ) {
        verifiedAgentSubscriptionsByUid.set(entry.uid, {
          uid: entry.uid,
          planId: entry.planId,
          planLabel: typeof entry.planLabel === 'string' ? entry.planLabel : '',
          expiresAtMs: entry.expiresAtMs,
          verifiedAtMs: entry.verifiedAtMs,
        });
      }
    }
  } catch {
    // No persisted verified agent subscriptions yet
  }
}

function computeAgentPlanExpiryMs(
  planId?: string | null,
  accessType?: unknown,
  durationMinutes?: number | null
): number {
  const safePlanId = (planId || 'agent').trim();
  const resolvedAccessType = inferServerPlanAccessType(safePlanId, accessType);
  if (resolvedAccessType === 'all-movies') {
    if (typeof durationMinutes === 'number' && Number.isFinite(durationMinutes) && durationMinutes > 0) {
      return Date.now() + Math.max(1, Math.round(durationMinutes)) * 60 * 1000;
    }
    return 0;
  }
  const mins =
    typeof durationMinutes === 'number' && Number.isFinite(durationMinutes) && durationMinutes > 0
      ? Math.round(durationMinutes)
      : getServerDefaultDurationMinutes(safePlanId);
  return Date.now() + Math.max(1, mins) * 60 * 1000;
}

async function recordVerifiedAgentSubscription(
  uid: string,
  planId?: string | null,
  planLabel?: string | null,
  accessType?: unknown,
  durationMinutes?: number | null
): Promise<void> {
  if (!uid || !isAgentPlanIdentity(planId, planLabel)) return;
  await ensureVerifiedAgentSubscriptionsLoaded();
  const now = Date.now();
  const expiresAtMs = computeAgentPlanExpiryMs(planId, accessType, durationMinutes);
  const entry: VerifiedAgentSubscriptionEntry = {
    uid,
    planId: (planId || 'agent').trim().slice(0, 64),
    planLabel: (planLabel || 'Agent Pass').trim().slice(0, 80),
    expiresAtMs,
    verifiedAtMs: now,
  };
  verifiedAgentSubscriptionsByUid.set(uid, entry);
  const snapshot = Array.from(verifiedAgentSubscriptionsByUid.values());
  verifiedAgentSubWriteChain = verifiedAgentSubWriteChain
    .then(async () => {
      await fs.promises.mkdir(VERIFIED_AGENT_SUB_DIR, { recursive: true });
      const tempPath = `${VERIFIED_AGENT_SUB_FILE}.${process.pid}.${Date.now()}.tmp`;
      await fs.promises.writeFile(tempPath, JSON.stringify(snapshot, null, 2), 'utf8');
      await fs.promises.rename(tempPath, VERIFIED_AGENT_SUB_FILE);
    })
    .catch(() => undefined);
  await verifiedAgentSubWriteChain;
}

interface ServerConfirmedSubscriptionEntry {
  id: string;
  userId: string;
  userEmail: string;
  planId: string;
  planLabel: string;
  amountUgx: number;
  phoneNumber?: string;
  movieId?: string;
  movieTitle?: string;
  expiresAtMs?: number;
  status: 'active' | 'paused' | 'revoked';
  createdAtMs: number;
  updatedAtMs: number;
}

const CONFIRMED_SUBSCRIPTIONS_FILE = path.join(
  VERIFIED_AGENT_SUB_DIR,
  'confirmed-subscriptions.json'
);
const confirmedSubscriptionsById = new Map<string, ServerConfirmedSubscriptionEntry>();
let confirmedSubscriptionsLoaded = false;
let confirmedSubscriptionsWriteChain: Promise<unknown> = Promise.resolve();

async function ensureConfirmedSubscriptionsLoaded(): Promise<void> {
  if (confirmedSubscriptionsLoaded) return;
  confirmedSubscriptionsLoaded = true;
  try {
    const raw = await fs.promises.readFile(CONFIRMED_SUBSCRIPTIONS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return;
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as Partial<ServerConfirmedSubscriptionEntry>;
      if (typeof entry.id !== 'string' || !entry.id.trim()) continue;
      const status: 'active' | 'paused' | 'revoked' =
        entry.status === 'paused' || entry.status === 'revoked' ? entry.status : 'active';
      const createdAtMs =
        typeof entry.createdAtMs === 'number' && Number.isFinite(entry.createdAtMs)
          ? entry.createdAtMs
          : Date.now();
      const updatedAtMs =
        typeof entry.updatedAtMs === 'number' && Number.isFinite(entry.updatedAtMs)
          ? entry.updatedAtMs
          : createdAtMs;
      confirmedSubscriptionsById.set(entry.id.trim(), {
        id: entry.id.trim(),
        userId: typeof entry.userId === 'string' ? entry.userId : '',
        userEmail: typeof entry.userEmail === 'string' ? entry.userEmail : '',
        planId: typeof entry.planId === 'string' ? entry.planId : 'watch-4h',
        planLabel: typeof entry.planLabel === 'string' ? entry.planLabel : 'Subscription Pass',
        amountUgx:
          typeof entry.amountUgx === 'number' && Number.isFinite(entry.amountUgx)
            ? entry.amountUgx
            : 0,
        ...(typeof entry.phoneNumber === 'string' && entry.phoneNumber.trim()
          ? { phoneNumber: entry.phoneNumber.trim().slice(0, 32) }
          : {}),
        ...(typeof entry.movieId === 'string' && entry.movieId.trim()
          ? { movieId: entry.movieId.trim().slice(0, 128) }
          : {}),
        ...(typeof entry.movieTitle === 'string' && entry.movieTitle.trim()
          ? { movieTitle: entry.movieTitle.trim().slice(0, 160) }
          : {}),
        ...(typeof entry.expiresAtMs === 'number' && Number.isFinite(entry.expiresAtMs)
          ? { expiresAtMs: entry.expiresAtMs }
          : {}),
        status,
        createdAtMs,
        updatedAtMs,
      });
    }
  } catch {
    // No confirmed subscriptions persisted yet
  }
}

async function flushConfirmedSubscriptions(): Promise<void> {
  const snapshot = Array.from(confirmedSubscriptionsById.values())
    .sort((a, b) => b.createdAtMs - a.createdAtMs)
    .slice(0, 5000);
  confirmedSubscriptionsWriteChain = confirmedSubscriptionsWriteChain
    .then(async () => {
      await fs.promises.mkdir(VERIFIED_AGENT_SUB_DIR, { recursive: true });
      const tempPath = `${CONFIRMED_SUBSCRIPTIONS_FILE}.${process.pid}.${Date.now()}.tmp`;
      await fs.promises.writeFile(tempPath, JSON.stringify(snapshot, null, 2), 'utf8');
      await fs.promises.rename(tempPath, CONFIRMED_SUBSCRIPTIONS_FILE);
    })
    .catch(() => undefined);
  await confirmedSubscriptionsWriteChain;
}

async function recordServerConfirmedSubscription(input: {
  id: string;
  userId: string;
  userEmail: string;
  planId: string;
  planLabel: string;
  amountUgx: number;
  phoneNumber?: string | null;
  movieId?: string | null;
  movieTitle?: string | null;
  accessType?: unknown;
  durationMinutes?: number | null;
}): Promise<void> {
  const safeId = (input.id || '').trim().slice(0, 128);
  if (!safeId) return;
  await ensureConfirmedSubscriptionsLoaded();
  const existing = confirmedSubscriptionsById.get(safeId);
  const now = Date.now();
  const computedExpiry = computeAgentPlanExpiryMs(
    input.planId,
    input.accessType,
    input.durationMinutes
  );
  const cleanPhone =
    typeof input.phoneNumber === 'string' && input.phoneNumber.trim()
      ? input.phoneNumber.trim().slice(0, 32)
      : existing?.phoneNumber;
  const entry: ServerConfirmedSubscriptionEntry = {
    id: safeId,
    userId: (input.userId || existing?.userId || '').trim().slice(0, 128),
    userEmail: (input.userEmail || existing?.userEmail || '').trim().slice(0, 160),
    planId: (input.planId || existing?.planId || 'watch-4h').trim().slice(0, 64),
    planLabel: (input.planLabel || existing?.planLabel || 'Subscription Pass').trim().slice(0, 120),
    amountUgx:
      Number.isFinite(input.amountUgx) && input.amountUgx >= 0
        ? Math.round(input.amountUgx)
        : existing?.amountUgx ?? 0,
    ...(cleanPhone ? { phoneNumber: cleanPhone } : {}),
    ...(typeof input.movieId === 'string' && input.movieId.trim()
      ? { movieId: input.movieId.trim().slice(0, 128) }
      : existing?.movieId
      ? { movieId: existing.movieId }
      : {}),
    ...(typeof input.movieTitle === 'string' && input.movieTitle.trim()
      ? { movieTitle: input.movieTitle.trim().slice(0, 160) }
      : existing?.movieTitle
      ? { movieTitle: existing.movieTitle }
      : {}),
    ...(existing?.expiresAtMs !== undefined
      ? { expiresAtMs: existing.expiresAtMs }
      : computedExpiry > 0
      ? { expiresAtMs: computedExpiry }
      : {}),
    status: existing?.status ?? 'active',
    createdAtMs: existing?.createdAtMs ?? now,
    updatedAtMs: now,
  };
  confirmedSubscriptionsById.set(safeId, entry);
  await flushConfirmedSubscriptions();
}

async function hasActiveAgentSubscriptionOnServer(
  uid: string,
  idToken: string
): Promise<boolean> {
  if (!uid) return false;
  await ensureVerifiedAgentSubscriptionsLoaded();
  const now = Date.now();
  let firestoreExplicitlyInactiveAfterVerify = false;
  const cached = verifiedAgentSubscriptionsByUid.get(uid);

  if (firebaseProjectId && idToken) {
    try {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseProjectId
      )}/databases/${encodeURIComponent(
        firebaseDatabaseId
      )}/documents/users/${encodeURIComponent(uid)}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${idToken}` },
        signal: AbortSignal.timeout(4000),
      });
      if (res.ok) {
        const docData = (await res.json()) as {
          updateTime?: string;
          fields?: {
            isSubscribed?: { booleanValue?: boolean };
            activePlanId?: { stringValue?: string };
            activePlanLabel?: { stringValue?: string };
            passExpiresAtMs?: { integerValue?: string; doubleValue?: number | string };
            updatedAt?: { timestampValue?: string };
          };
        };
        const isSubscribed = Boolean(docData.fields?.isSubscribed?.booleanValue);
        const activePlanId = docData.fields?.activePlanId?.stringValue || '';
        const activePlanLabel = docData.fields?.activePlanLabel?.stringValue || '';
        const rawExp =
          docData.fields?.passExpiresAtMs?.integerValue ??
          docData.fields?.passExpiresAtMs?.doubleValue;
        const expiresAtMs = rawExp !== undefined ? Number(rawExp) : 0;
        const isUnexpired =
          !Number.isFinite(expiresAtMs) || expiresAtMs === 0 || expiresAtMs > now;
        if (isSubscribed && isAgentPlanIdentity(activePlanId, activePlanLabel) && isUnexpired) {
          return true;
        }
        const fsUpdatedIso = docData.fields?.updatedAt?.timestampValue ?? docData.updateTime;
        const fsUpdatedMs = fsUpdatedIso ? Date.parse(fsUpdatedIso) : NaN;
        if (
          cached &&
          (!isSubscribed || activePlanId === 'none') &&
          Number.isFinite(fsUpdatedMs) &&
          fsUpdatedMs > cached.verifiedAtMs + 5000
        ) {
          firestoreExplicitlyInactiveAfterVerify = true;
        }
      }
    } catch {
      // Fall back to server-verified payment record if Firestore is temporarily unreachable
    }
  }

  if (cached && !firestoreExplicitlyInactiveAfterVerify) {
    return cached.expiresAtMs === 0 || cached.expiresAtMs > now;
  }

  return false;
}

interface ServerStoredPricingPlan {
  id: string;
  label: string;
  priceUgx: number;
  subtitle: string;
  accessType: PlanAccessType;
  durationMinutes?: number;
  tag?: string;
}

interface ServerPricingPlansState {
  hasSaved: boolean;
  plans: ServerStoredPricingPlan[];
  updatedAtMs: number;
}

const PRICING_PLANS_DATA_DIR = process.env.VERCEL
  ? path.join('/tmp', 'calmaleng-data')
  : path.resolve(process.cwd(), '.data');
const PRICING_PLANS_FILE = path.join(PRICING_PLANS_DATA_DIR, 'pricing-plans.json');
let pricingPlanWriteChain: Promise<unknown> = Promise.resolve();

function enqueuePricingPlanOp<T>(fn: () => Promise<T>): Promise<T> {
  const next = pricingPlanWriteChain.then(fn, fn);
  pricingPlanWriteChain = next.catch(() => undefined);
  return next;
}

function buildDefaultStoredPricingPlans(): ServerStoredPricingPlan[] {
  return [
    {
      id: 'watch-4h',
      label: DEFAULT_PLAN_CATALOG['watch-4h'].title,
      priceUgx: DEFAULT_PLAN_CATALOG['watch-4h'].amountUgx,
      subtitle: 'Watch all movies & series for 4 hours (without downloading)',
      accessType: 'timed',
      durationMinutes: DEFAULT_PLAN_CATALOG['watch-4h'].durationMinutes,
    },
    {
      id: 'single-movie',
      label: DEFAULT_PLAN_CATALOG['single-movie'].title,
      priceUgx: DEFAULT_PLAN_CATALOG['single-movie'].amountUgx,
      subtitle: 'Watch & download 1 selected movie for 1 day',
      accessType: 'per-movie',
      durationMinutes: DEFAULT_PLAN_CATALOG['single-movie'].durationMinutes,
    },
    {
      id: 'agent',
      label: DEFAULT_PLAN_CATALOG.agent.title,
      priceUgx: DEFAULT_PLAN_CATALOG.agent.amountUgx,
      subtitle: 'Watch & download all movies & series for 3 days',
      accessType: 'timed',
      durationMinutes: DEFAULT_PLAN_CATALOG.agent.durationMinutes,
    },
  ];
}

function sanitizeServerPricingPlans(raw: unknown): ServerStoredPricingPlan[] | null {
  if (!Array.isArray(raw) || raw.length > 30) return null;
  const seenIds = new Set<string>();
  const plans: ServerStoredPricingPlan[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') return null;
    const item = entry as Record<string, unknown>;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const label = typeof item.label === 'string' ? item.label.trim().slice(0, 60) : '';
    const priceUgx = Number(item.priceUgx);
    if (
      !id ||
      !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/.test(id) ||
      !label ||
      !Number.isInteger(priceUgx) ||
      priceUgx < 1 ||
      priceUgx > 100_000_000
    ) {
      return null;
    }
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const subtitle = typeof item.subtitle === 'string' ? item.subtitle.trim().slice(0, 160) : '';
    const accessType = inferServerPlanAccessType(id, item.accessType);
    const rawDuration = item.durationMinutes === undefined ? undefined : Number(item.durationMinutes);
    const durationMinutes =
      rawDuration !== undefined &&
      Number.isInteger(rawDuration) &&
      rawDuration >= 0 &&
      rawDuration <= 5_256_000
        ? rawDuration
        : accessType === 'timed' || accessType === 'per-movie'
        ? getServerDefaultDurationMinutes(id)
        : undefined;
    const tag = typeof item.tag === 'string' && item.tag.trim() ? item.tag.trim().slice(0, 24) : undefined;
    plans.push({
      id,
      label,
      priceUgx,
      subtitle,
      accessType,
      ...(durationMinutes !== undefined ? { durationMinutes } : {}),
      ...(tag ? { tag } : {}),
    });
  }
  return plans;
}

async function readServerPricingPlans(): Promise<ServerPricingPlansState> {
  try {
    const raw = await fs.promises.readFile(PRICING_PLANS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<ServerPricingPlansState> | null;
    if (!parsed || typeof parsed !== 'object' || !parsed.hasSaved) {
      return { hasSaved: false, plans: [], updatedAtMs: 0 };
    }
    const clean = sanitizeServerPricingPlans(parsed.plans);
    if (!clean) {
      return { hasSaved: false, plans: [], updatedAtMs: 0 };
    }
    return {
      hasSaved: true,
      plans: clean,
      updatedAtMs:
        typeof parsed.updatedAtMs === 'number' && Number.isFinite(parsed.updatedAtMs)
          ? parsed.updatedAtMs
          : 0,
    };
  } catch {
    return { hasSaved: false, plans: [], updatedAtMs: 0 };
  }
}

async function writeServerPricingPlans(plans: ServerStoredPricingPlan[]): Promise<ServerPricingPlansState> {
  const nextState: ServerPricingPlansState = {
    hasSaved: true,
    plans,
    updatedAtMs: Date.now(),
  };
  await fs.promises.mkdir(PRICING_PLANS_DATA_DIR, { recursive: true });
  const tempPath = `${PRICING_PLANS_FILE}.${process.pid}.${Date.now()}.tmp`;
  await fs.promises.writeFile(tempPath, JSON.stringify(nextState, null, 2), 'utf8');
  await fs.promises.rename(tempPath, PRICING_PLANS_FILE);
  return nextState;
}

function buildFirestorePricingPlansField(plans: ServerStoredPricingPlan[]) {
  return {
    arrayValue: {
      values: plans.map((plan) => {
        const fields: Record<string, unknown> = {
          id: { stringValue: plan.id },
          label: { stringValue: plan.label },
          priceUgx: { integerValue: String(plan.priceUgx) },
          subtitle: { stringValue: plan.subtitle || '' },
          accessType: { stringValue: plan.accessType },
        };
        if (plan.durationMinutes !== undefined) {
          fields.durationMinutes = { integerValue: String(plan.durationMinutes) };
        }
        if (plan.tag) {
          fields.tag = { stringValue: plan.tag };
        }
        return { mapValue: { fields } };
      }),
    },
  };
}

async function readFirestorePricingPlans(
  idToken?: string
): Promise<ServerPricingPlansState | null> {
  if (!firebaseProjectId) return null;
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseProjectId
    )}/databases/${encodeURIComponent(
      firebaseDatabaseId
    )}/documents/settings/pricing`;
    const res = await fetch(url, {
      headers: idToken ? { Authorization: `Bearer ${idToken}` } : undefined,
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const docData = (await res.json()) as {
      updateTime?: string;
      fields?: {
        plans?: {
          arrayValue?: {
            values?: Array<{
              mapValue?: {
                fields?: {
                  id?: { stringValue?: string };
                  label?: { stringValue?: string };
                  priceUgx?: { integerValue?: string; doubleValue?: number | string };
                  subtitle?: { stringValue?: string };
                  accessType?: { stringValue?: string };
                  durationMinutes?: { integerValue?: string; doubleValue?: number | string };
                  tag?: { stringValue?: string };
                };
              };
            }>;
          };
        };
        updatedAt?: { timestampValue?: string };
      };
    };
    const rawValues = docData.fields?.plans?.arrayValue?.values;
    if (!Array.isArray(rawValues)) return null;
    const parsedPlans = sanitizeServerPricingPlans(
      rawValues.map((entry) => {
        const f = entry.mapValue?.fields;
        const durationRaw =
          f?.durationMinutes?.integerValue ?? f?.durationMinutes?.doubleValue;
        return {
          id: f?.id?.stringValue ?? '',
          label: f?.label?.stringValue ?? '',
          priceUgx: Number(f?.priceUgx?.integerValue ?? f?.priceUgx?.doubleValue),
          subtitle: f?.subtitle?.stringValue ?? '',
          accessType: f?.accessType?.stringValue,
          ...(durationRaw !== undefined ? { durationMinutes: Number(durationRaw) } : {}),
          ...(f?.tag?.stringValue ? { tag: f.tag.stringValue } : {}),
        };
      })
    );
    if (!parsedPlans || parsedPlans.length === 0) return null;
    const updatedAtIso = docData.fields?.updatedAt?.timestampValue ?? docData.updateTime;
    const updatedAtMs = updatedAtIso ? Date.parse(updatedAtIso) : NaN;
    return {
      hasSaved: true,
      plans: parsedPlans,
      updatedAtMs: Number.isFinite(updatedAtMs) ? updatedAtMs : 0,
    };
  } catch {
    return null;
  }
}

async function writePricingPlansToFirestore(
  plans: ServerStoredPricingPlan[],
  idToken: string
): Promise<{ ok: boolean; status?: number; error?: string }> {
  if (!firebaseProjectId || !idToken) {
    return { ok: false, error: 'Missing Firebase project or admin ID token.' };
  }
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseProjectId
    )}/databases/${encodeURIComponent(
      firebaseDatabaseId
    )}/documents:commit`;
    const docName = `projects/${firebaseProjectId}/databases/${firebaseDatabaseId}/documents/settings/pricing`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: docName,
              fields: {
                plans: buildFirestorePricingPlansField(plans),
              },
            },
            updateMask: {
              fieldPaths: ['plans'],
            },
            updateTransforms: [
              {
                fieldPath: 'updatedAt',
                setToServerValue: 'REQUEST_TIME',
              },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) {
      const errBody = (await res.json().catch(() => null)) as {
        error?: { message?: string; status?: string };
      } | null;
      const detail =
        errBody?.error?.message ||
        errBody?.error?.status ||
        `HTTP ${res.status}`;
      console.error(`[pricing-plans] Firestore sync failed (${res.status}): ${detail}`);
      return { ok: false, status: res.status, error: detail };
    }
    return { ok: true, status: res.status };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach Firestore.';
    console.error('[pricing-plans] Firestore sync error:', message);
    return { ok: false, error: message };
  }
}

async function getLiveUgandaPlanCatalog(
  idToken?: string
): Promise<Record<string, ServerPricingPlan>> {
  const [stored, firestoreState] = await Promise.all([
    readServerPricingPlans(),
    readFirestorePricingPlans(idToken),
  ]);
  const newestPlans =
    firestoreState?.hasSaved &&
    (!stored.hasSaved || firestoreState.updatedAtMs > stored.updatedAtMs)
      ? (() => {
          void enqueuePricingPlanOp(() => writeServerPricingPlans(firestoreState.plans)).catch(
            () => undefined
          );
          return firestoreState;
        })()
      : stored.hasSaved
      ? stored
      : null;

  if (newestPlans) {
    const serverCatalog: Record<string, ServerPricingPlan> = {};
    for (const plan of newestPlans.plans) {
      serverCatalog[plan.id] = {
        id: plan.id,
        title: plan.label,
        label: `${plan.label} · ${plan.priceUgx.toLocaleString()} UGX`.slice(0, 80),
        amountUgx: plan.priceUgx,
        accessType: plan.accessType,
        ...(plan.durationMinutes !== undefined ? { durationMinutes: plan.durationMinutes } : {}),
      };
    }
    return serverCatalog;
  }

  const buildDefaultCatalog = (): Record<string, ServerPricingPlan> => ({
    'watch-4h': {
      id: 'watch-4h',
      title: DEFAULT_PLAN_CATALOG['watch-4h'].title,
      label: `${DEFAULT_PLAN_CATALOG['watch-4h'].title} · ${DEFAULT_PLAN_CATALOG['watch-4h'].amountUgx.toLocaleString()} UGX`,
      amountUgx: DEFAULT_PLAN_CATALOG['watch-4h'].amountUgx,
      accessType: 'timed',
      durationMinutes: DEFAULT_PLAN_CATALOG['watch-4h'].durationMinutes,
    },
    'single-movie': {
      id: 'single-movie',
      title: DEFAULT_PLAN_CATALOG['single-movie'].title,
      label: `${DEFAULT_PLAN_CATALOG['single-movie'].title} · ${DEFAULT_PLAN_CATALOG['single-movie'].amountUgx.toLocaleString()} UGX`,
      amountUgx: DEFAULT_PLAN_CATALOG['single-movie'].amountUgx,
      accessType: 'per-movie',
      durationMinutes: DEFAULT_PLAN_CATALOG['single-movie'].durationMinutes,
    },
    agent: {
      id: 'agent',
      title: DEFAULT_PLAN_CATALOG.agent.title,
      label: `${DEFAULT_PLAN_CATALOG.agent.title} · ${DEFAULT_PLAN_CATALOG.agent.amountUgx.toLocaleString()} UGX`,
      amountUgx: DEFAULT_PLAN_CATALOG.agent.amountUgx,
      accessType: 'timed',
      durationMinutes: DEFAULT_PLAN_CATALOG.agent.durationMinutes,
    },
  });

  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseProjectId
    )}/databases/${encodeURIComponent(
      firebaseDatabaseId
    )}/documents/settings/pricing`;
    const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
    if (!res.ok) return buildDefaultCatalog();

    const docData = (await res.json()) as {
      updateTime?: string;
      fields?: {
        plans?: {
          arrayValue?: {
            values?: Array<{
              mapValue?: {
                fields?: {
                  id?: { stringValue?: string };
                  label?: { stringValue?: string };
                  priceUgx?: { integerValue?: string; doubleValue?: number | string };
                  accessType?: { stringValue?: string };
                  durationMinutes?: { integerValue?: string; doubleValue?: number | string };
                };
              };
            }>;
          };
        };
        thirtyMinsUgx?: { integerValue?: string; doubleValue?: number | string };
        perMovieUgx?: { integerValue?: string; doubleValue?: number | string };
        allMoviesUgx?: { integerValue?: string; doubleValue?: number | string };
        musicUploadUgx?: { integerValue?: string; doubleValue?: number | string };
        updatedAt?: { timestampValue?: string };
      };
    };

    const updatedAtIso = docData.fields?.updatedAt?.timestampValue ?? docData.updateTime;
    const updatedAtMs = updatedAtIso ? Date.parse(updatedAtIso) : NaN;
    const shouldInjectDefaultAgent =
      !Number.isFinite(updatedAtMs) || updatedAtMs < Date.UTC(2026, 11, 11, 22, 15, 0);

    if (docData.fields?.plans?.arrayValue !== undefined) {
      const dynamicCatalog: Record<string, ServerPricingPlan> = {};
      const values = docData.fields.plans.arrayValue.values || [];
      for (const entry of values) {
        const f = entry.mapValue?.fields;
        const id = (f?.id?.stringValue || '').trim();
        const title = (f?.label?.stringValue || '').trim().slice(0, 60);
        const rawAmount = Number(f?.priceUgx?.integerValue ?? f?.priceUgx?.doubleValue);
        if (!id || !title || !Number.isInteger(rawAmount) || rawAmount < 1) continue;
        const accessType = inferServerPlanAccessType(id, f?.accessType?.stringValue);
        const hasDurationField = f?.durationMinutes !== undefined;
        const rawDuration = Number(
          f?.durationMinutes?.integerValue ?? f?.durationMinutes?.doubleValue
        );
        const durationMinutes =
          Number.isInteger(rawDuration) && rawDuration > 0 && rawDuration <= 5256000
            ? rawDuration
            : hasDurationField && rawDuration === 0
            ? 0
            : accessType === 'timed' || accessType === 'per-movie'
            ? getServerDefaultDurationMinutes(id)
            : undefined;
        dynamicCatalog[id] = {
          id,
          title,
          label: `${title} · ${rawAmount.toLocaleString()} UGX`.slice(0, 80),
          amountUgx: rawAmount,
          accessType,
          ...(durationMinutes !== undefined ? { durationMinutes } : {}),
        };
      }
      if (shouldInjectDefaultAgent && Object.keys(dynamicCatalog).length > 0) {
        const existingAgent = Object.values(dynamicCatalog).find(
          (plan) => plan.id === 'agent' || plan.title.toLowerCase().includes('agent')
        );
        if (!existingAgent) {
          dynamicCatalog.agent = buildDefaultCatalog().agent;
        } else if (existingAgent.durationMinutes === 43200) {
          existingAgent.durationMinutes = 4320;
        }
      }
      return dynamicCatalog;
    }

    const isStaleLegacyPerMovie =
      !Number.isFinite(updatedAtMs) || updatedAtMs < Date.UTC(2026, 11, 11, 1, 0, 0);

    const legacyScalarCatalog: Record<string, ServerPricingPlan> = {};
    const scalarConfigs: Array<{
      id: string;
      title: string;
      accessType: PlanAccessType;
      durationMinutes?: number;
      field?: { integerValue?: string; doubleValue?: number | string };
    }> = [
      {
        id: 'watch-4h',
        title: 'Watch Only (4h)',
        accessType: 'timed',
        durationMinutes: 240,
        field: docData.fields?.thirtyMinsUgx,
      },
      {
        id: 'per-movie',
        title: 'Per Movie',
        accessType: 'per-movie',
        durationMinutes: 1440,
        field: docData.fields?.perMovieUgx,
      },
      {
        id: 'agent',
        title: DEFAULT_PLAN_CATALOG.agent.title,
        accessType: DEFAULT_PLAN_CATALOG.agent.accessType,
        durationMinutes: DEFAULT_PLAN_CATALOG.agent.durationMinutes,
        field: docData.fields?.allMoviesUgx,
      },
      {
        id: 'music-upload',
        title: 'Music Upload Pass',
        accessType: 'music-upload',
        field: docData.fields?.musicUploadUgx,
      },
    ];
    for (const cfg of scalarConfigs) {
      let amt = Math.round(Number(cfg.field?.integerValue ?? cfg.field?.doubleValue));
      if (!Number.isInteger(amt) || amt < 1) continue;
      if (cfg.id === 'per-movie' && isStaleLegacyPerMovie) {
        amt = 3500;
      }
      legacyScalarCatalog[cfg.id] = {
        id: cfg.id,
        title: cfg.title,
        label: `${cfg.title} · ${amt.toLocaleString()} UGX`.slice(0, 80),
        amountUgx: amt,
        accessType: cfg.accessType,
        ...(cfg.durationMinutes ? { durationMinutes: cfg.durationMinutes } : {}),
      };
    }
    if (Object.keys(legacyScalarCatalog).length > 0) {
      if (shouldInjectDefaultAgent && !Object.hasOwn(legacyScalarCatalog, 'agent')) {
        legacyScalarCatalog.agent = buildDefaultCatalog().agent;
      }
      return legacyScalarCatalog;
    }

    return buildDefaultCatalog();
  } catch {
    return buildDefaultCatalog();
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
  const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (appUrl && /^https?:\/\//i.test(appUrl) && !appUrl.includes('MY_APP_URL')) {
    return appUrl;
  }
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'wanluomovies.com')
    .split(',')[0]
    .trim();
  return `${proto || 'https'}://${host || 'wanluomovies.com'}`;
}

export async function createServerApp(withFrontend = false, httpServer?: http.Server) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);

  const securityShield = createSecurityShield();
  const paymentReplayGuard = createReplayGuard();

  app.use(applySecurityHeaders);
  app.use(securityShield.shieldMiddleware);

  // Guard /uploads against cross-site video/audio hotlinking while allowing same-origin playback & posters
  app.use('/uploads', (req: Request, res: Response, next: NextFunction) => {
    const ext = path.extname(req.path).toLowerCase();
    const isMediaStreamOrAudio =
      Boolean(ext) &&
      (ALLOWED_VIDEO_EXTS.has(ext) || ALLOWED_AUDIO_EXTS.has(ext));
    if (isMediaStreamOrAudio && isCrossSiteMediaLeech(req)) {
      res.status(403).json({ error: 'Cross-site media hotlinking is not allowed.' });
      return;
    }
    const allowedOrigin = getAllowedCorsOrigin(req);
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Vary', 'Origin');
    }
    if (
      (req.method === 'GET' || req.method === 'HEAD') &&
      (ext === '.mpg' || ext === '.mpeg' || ext === '.m2p' || ext === '.m2v' || ext === '.vob')
    ) {
      const requestedName = decodeURIComponent(req.path).replace(/^\/+/, '');
      const localPath = path.resolve(UPLOADS_DIR, requestedName);
      if (
        localPath.startsWith(UPLOADS_DIR + path.sep) &&
        fs.existsSync(localPath) &&
        fs.statSync(localPath).isFile()
      ) {
        const mp4Name = `${path.basename(localPath, ext)}.mp4`;
        if (req.method === 'HEAD') {
          res.status(200);
          res.setHeader('Content-Type', 'video/mp4');
          res.setHeader('Content-Disposition', `inline; filename="${mp4Name}"`);
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.end();
          return;
        }
        const ffmpegBin = [
          (process.env.FFMPEG_PATH || '').trim(),
          '/usr/bin/ffmpeg',
          '/usr/local/bin/ffmpeg',
          '/bin/ffmpeg',
        ].find((p) => p && fs.existsSync(p)) || 'ffmpeg';
        const ffmpeg = spawn(
          ffmpegBin,
          [
            '-hide_banner',
            '-loglevel',
            'error',
            '-fflags',
            '+genpts',
            '-err_detect',
            'ignore_err',
            '-i',
            localPath,
            '-map',
            '0:v:0',
            '-map',
            '0:a:0?',
            '-vf',
            'scale=trunc(iw/2)*2:trunc(ih/2)*2',
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '24',
            '-pix_fmt',
            'yuv420p',
            '-c:a',
            'aac',
            '-b:a',
            '128k',
            '-ac',
            '2',
            '-movflags',
            'frag_keyframe+empty_moov+default_base_moof',
            '-f',
            'mp4',
            'pipe:1',
          ],
          { stdio: ['ignore', 'pipe', 'ignore'] }
        );
        res.on('close', () => {
          if (!res.writableEnded && !ffmpeg.killed) ffmpeg.kill('SIGKILL');
        });
        let sentHeaders = false;
        ffmpeg.stdout.once('data', (chunk: Buffer) => {
          sentHeaders = true;
          res.status(200);
          res.setHeader('Content-Type', 'video/mp4');
          res.setHeader('Content-Disposition', `inline; filename="${mp4Name}"`);
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Cache-Control', 'private, no-store');
          if (!res.writableEnded) res.write(chunk);
          ffmpeg.stdout.pipe(res);
        });
        ffmpeg.on('error', () => {
          if (!sentHeaders && !res.headersSent) next();
          else if (!res.writableEnded) res.end();
        });
        ffmpeg.on('close', () => {
          if (!sentHeaders && !res.headersSent) next();
          else if (!res.writableEnded) res.end();
        });
        return;
      }
    }
    next();
  });

  // Serve admin-uploaded media files with byte-range support and explicit MIME types (e.g. .jfif, .avif, .bmp, .heic)
  app.use(
    '/uploads',
    express.static(UPLOADS_DIR, {
      maxAge: '7d',
      setHeaders: (res, filePath) => {
        const ext = path.extname(filePath).toLowerCase();
        const base = path.basename(filePath).toLowerCase();
        const inferred = inferContentTypeFromExt(
          ext,
          base.startsWith('audio-') ? 'audio' : undefined
        );
        if (inferred !== 'application/octet-stream') {
          res.setHeader('Content-Type', inferred);
        }
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        res.setHeader('X-Content-Type-Options', 'nosniff');
      },
    })
  );

  app.use('/uploads', (req: Request, res: Response) => {
    const ext = path.extname(req.path).toLowerCase();
    if (ext && ALLOWED_AUDIO_EXTS.has(ext)) {
      res.status(404).json({ error: 'Uploaded audio file not found.' });
      return;
    }
    if (ext && ALLOWED_VIDEO_EXTS.has(ext)) {
      res.status(404).json({ error: 'Uploaded video file not found.' });
      return;
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200" viewBox="0 0 800 1200">
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#101721"/>
          <stop offset="100%" stop-color="#070b09"/>
        </linearGradient>
      </defs>
      <rect width="800" height="1200" fill="url(#bg)"/>
      <circle cx="400" cy="500" r="80" fill="#00e2a1" fill-opacity="0.15"/>
      <path d="M370 460L450 500L370 540V460Z" fill="#00e2a1"/>
      <text x="400" y="660" font-family="system-ui, sans-serif" font-size="32" font-weight="700" fill="#f4f8f6" text-anchor="middle">Wanluomovies</text>
      <text x="400" y="710" font-family="system-ui, sans-serif" font-size="20" fill="#929d97" text-anchor="middle">Media Asset Ready</text>
    </svg>`;
    res.setHeader('Content-Type', 'image/svg+xml');
    const allowedOrigin = getAllowedCorsOrigin(req);
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.status(200).send(svg);
  });

  app.post('/api/auth/firebase-bridge', (_req: Request, res: Response) => {
    res.status(410).json({ error: 'Firebase has been removed from this application.' });
  });

  registerNeonFirestoreRoutes(app, {
    verifyCaller: verifyFirebaseToken,
    isServerRootOwner,
    bootstrappedAdminEmails: BOOTSTRAPPED_ADMIN_EMAILS,
  });

  app.get('/api/media/download/:filename', (req: Request, res: Response) => {
    if (isCrossSiteMediaLeech(req)) {
      res.status(403).json({ error: 'Cross-site media downloads are blocked.' });
      return;
    }
    const rawName = String(req.params.filename || '').trim();
    if (
      !rawName ||
      rawName.startsWith('.') ||
      rawName.includes('..') ||
      rawName.includes('/') ||
      rawName.includes('\\') ||
      /[\x00-\x1f\x7f]/.test(rawName)
    ) {
      res.status(400).json({ error: 'Invalid media filename.' });
      return;
    }
    const resolved = path.resolve(UPLOADS_DIR, rawName);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      const ext = path.extname(rawName).toLowerCase();
      if (ALLOWED_IMAGE_EXTS.has(ext)) {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200" viewBox="0 0 800 1200">
          <defs>
            <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#101721"/>
              <stop offset="100%" stop-color="#070b09"/>
            </linearGradient>
          </defs>
          <rect width="800" height="1200" fill="url(#bg)"/>
          <circle cx="400" cy="500" r="80" fill="#00e2a1" fill-opacity="0.15"/>
          <path d="M370 460L450 500L370 540V460Z" fill="#00e2a1"/>
          <text x="400" y="660" font-family="system-ui, sans-serif" font-size="32" font-weight="700" fill="#f4f8f6" text-anchor="middle">Wanluomovies</text>
          <text x="400" y="710" font-family="system-ui, sans-serif" font-size="20" fill="#929d97" text-anchor="middle">Media Asset Ready</text>
        </svg>`;
        res.setHeader('Content-Type', 'image/svg+xml');
        const allowedOrigin = getAllowedCorsOrigin(req);
        if (allowedOrigin) {
          res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
          res.setHeader('Vary', 'Origin');
        }
        res.status(200).send(svg);
        return;
      }
      res.status(404).json({ error: 'Media file not found.' });
      return;
    }
    const ext = path.extname(rawName);
    const downloadName = sanitizeDownloadFilename(String(req.query.name || ''), rawName, ext);
    res.download(resolved, downloadName);
  });

  app.get('/api/audio/download/:filename', (req: Request, res: Response) => {
    if (isCrossSiteMediaLeech(req)) {
      res.status(403).json({ error: 'Cross-site audio downloads are blocked.' });
      return;
    }
    const rawName = String(req.params.filename || '').trim();
    if (!rawName || !/^[a-zA-Z0-9._-]+\.(mp3|wav|aac|m4a|flac|ogg)$/i.test(rawName)) {
      res.status(400).json({ error: 'Invalid audio filename.' });
      return;
    }
    const candidateDirs = [
      path.join(__dirname, 'public', 'audio'),
      path.join(__dirname, 'dist', 'audio'),
    ];
    let resolvedFile: string | null = null;
    for (const dir of candidateDirs) {
      const candidate = path.resolve(dir, rawName);
      if (candidate.startsWith(dir + path.sep) && fs.existsSync(candidate)) {
        resolvedFile = candidate;
        break;
      }
    }
    if (!resolvedFile) {
      res.status(404).json({ error: 'Audio file not found.' });
      return;
    }
    const ext = path.extname(rawName);
    const downloadName = sanitizeDownloadFilename(String(req.query.name || ''), rawName, ext);
    res.download(resolvedFile, downloadName);
  });

  const DOWNLOAD_TICKET_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

  function getDownloadTicketSigningKey(): Buffer {
    const base =
      (process.env.GATEWAY_SECRETS_KEY || '').trim() ||
      (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '').trim() ||
      firebaseApiKey ||
      DOWNLOAD_TICKET_FALLBACK_SECRET;
    return Buffer.from(
      crypto.hkdfSync('sha256', Buffer.from(base, 'utf8'), 'wanluomovies-download-ticket-v1', 'hmac-sha256', 32)
    );
  }

  interface DownloadTicketPayload {
    uid: string;
    url: string;
    originalUrl?: string;
    mediaKind?: 'video' | 'audio';
    disposition?: 'attachment' | 'inline';
    filename: string;
    contentType: string;
    cookieHeader?: string;
    sourceExt?: string;
    forceTranscodeToMp4?: boolean;
    exp: number;
  }

  function createSignedDownloadTicket(
    payload: Omit<DownloadTicketPayload, 'exp'>,
    ttlMs = 15 * 60 * 1000
  ): string {
    const full: DownloadTicketPayload = {
      ...payload,
      disposition: payload.disposition === 'inline' ? 'inline' : 'attachment',
      exp: Date.now() + ttlMs,
    };
    const encoded = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', getDownloadTicketSigningKey())
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  function verifySignedDownloadTicket(
    rawTicket: string,
    expectedDisposition?: 'attachment' | 'inline'
  ): DownloadTicketPayload | null {
    const parts = rawTicket.split('.');
    if (parts.length !== 2) return null;
    const [encoded, providedSig] = parts;
    if (!encoded || !providedSig) return null;
    const expectedSig = crypto
      .createHmac('sha256', getDownloadTicketSigningKey())
      .update(encoded)
      .digest('base64url');
    const a = Buffer.from(providedSig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }
    try {
      const parsed = JSON.parse(
        Buffer.from(encoded, 'base64url').toString('utf8')
      ) as Partial<DownloadTicketPayload>;
      if (
        !parsed ||
        typeof parsed.uid !== 'string' ||
        typeof parsed.url !== 'string' ||
        typeof parsed.filename !== 'string' ||
        typeof parsed.contentType !== 'string' ||
        typeof parsed.exp !== 'number' ||
        parsed.exp <= Date.now()
      ) {
        return null;
      }
      const disposition: 'attachment' | 'inline' =
        parsed.disposition === 'inline' ? 'inline' : 'attachment';
      if (expectedDisposition && disposition !== expectedDisposition) {
        return null;
      }
      return {
        ...parsed,
        disposition,
      } as DownloadTicketPayload;
    } catch {
      return null;
    }
  }

  function isNonDownloadableStreamUrl(rawUrl: string): boolean {
    try {
      const parsed = new URL(rawUrl.trim());
      const host = parsed.hostname.toLowerCase();
      if (
        host === 'youtube.com' ||
        host === 'www.youtube.com' ||
        host === 'm.youtube.com' ||
        host === 'youtu.be' ||
        host === 'www.youtube-nocookie.com' ||
        host === 'youtube-nocookie.com'
      ) {
        return true;
      }
      if (/\.m3u8$/i.test(decodeURIComponent(parsed.pathname))) {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  function extractGoogleDriveConfirmUrl(html: string, baseUrl: string): string | null {
    const formRegex = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
    let formMatch: RegExpExecArray | null;
    while ((formMatch = formRegex.exec(html)) !== null) {
      const formAttrs = parseHtmlTagAttributes(formMatch[1] || '');
      const action = formAttrs.action || '';
      const isDownloadForm =
        formAttrs.id === 'download-form' ||
        /usercontent\.google\.com\/download|\/uc\b/i.test(action);
      if (!isDownloadForm || !action) continue;
      try {
        const actionUrl = new URL(action, baseUrl);
        const inputRegex = /<input\b[^>]*>/gi;
        let inputMatch: RegExpExecArray | null;
        while ((inputMatch = inputRegex.exec(formMatch[2] || '')) !== null) {
          const attrs = parseHtmlTagAttributes(inputMatch[0]);
          if (attrs.name && attrs.value !== undefined) {
            actionUrl.searchParams.set(attrs.name, attrs.value);
          }
        }
        if (actionUrl.protocol === 'https:' || actionUrl.protocol === 'http:') {
          return actionUrl.toString();
        }
      } catch {
        // Check next form or link pattern
      }
    }

    const anchorRegex = /<a\b([^>]*)>/gi;
    let anchorMatch: RegExpExecArray | null;
    while ((anchorMatch = anchorRegex.exec(html)) !== null) {
      const attrs = parseHtmlTagAttributes(anchorMatch[1] || '');
      if (
        attrs.href &&
        (attrs.id === 'uc-download-link' ||
          /drive\.usercontent\.google\.com\/download\?/i.test(attrs.href) ||
          (/\/uc\b/i.test(attrs.href) && /[?&]confirm=/i.test(attrs.href)))
      ) {
        try {
          const linkUrl = new URL(attrs.href, baseUrl);
          if (linkUrl.protocol === 'https:' || linkUrl.protocol === 'http:') {
            return linkUrl.toString();
          }
        } catch {
          // Ignore malformed href
        }
      }
    }

    const jsonDownloadMatch = /"downloadUrl"\s*:\s*"((?:https?:\\\/\\\/|https?:\/\/)[^"]+)"/i.exec(html);
    if (jsonDownloadMatch?.[1]) {
      try {
        const unescaped = jsonDownloadMatch[1]
          .replace(/\\u003d/gi, '=')
          .replace(/\\u0026/gi, '&')
          .replace(/\\\//g, '/');
        const parsed = new URL(unescaped);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          return parsed.toString();
        }
      } catch {
        // Ignore malformed embedded downloadUrl
      }
    }
    return null;
  }

  function extractDirectVideoUrlFromHtml(html: string, baseUrl: string): string | null {
    const candidates: string[] = [];
    const addCandidate = (raw: string | undefined) => {
      const cleaned = (raw || '')
        .replace(/&amp;/gi, '&')
        .replace(/\\u003d/gi, '=')
        .replace(/\\u0026/gi, '&')
        .replace(/\\\//g, '/')
        .trim();
      if (!cleaned || cleaned.startsWith('data:') || cleaned.startsWith('blob:') || cleaned.startsWith('javascript:')) {
        return;
      }
      candidates.push(cleaned);
    };

    // 1. OpenGraph / Twitter direct video meta tags
    const metaRegex = /<meta\b[^>]*>/gi;
    let metaMatch: RegExpExecArray | null;
    while ((metaMatch = metaRegex.exec(html)) !== null) {
      const attrs = parseHtmlTagAttributes(metaMatch[0]);
      const key = (attrs.property || attrs.name || '').toLowerCase();
      if (
        key === 'og:video:secure_url' ||
        key === 'og:video:url' ||
        key === 'og:video' ||
        key === 'twitter:player:stream'
      ) {
        addCandidate(attrs.content);
      }
    }

    // 2. <video src="..."> and <source src="...">
    const mediaTagRegex = /<(?:video|source)\b[^>]*>/gi;
    let mediaMatch: RegExpExecArray | null;
    while ((mediaMatch = mediaTagRegex.exec(html)) !== null) {
      const attrs = parseHtmlTagAttributes(mediaMatch[0]);
      if (attrs.src) {
        addCandidate(attrs.src);
      }
    }

    // 3. Direct download buttons (e.g., MediaFire #downloadButton) and anchor links to video files
    const anchorRegex = /<a\b[^>]*>/gi;
    let anchorMatch: RegExpExecArray | null;
    while ((anchorMatch = anchorRegex.exec(html)) !== null) {
      const attrs = parseHtmlTagAttributes(anchorMatch[0]);
      if (!attrs.href) continue;
      if (
        attrs.id === 'downloadButton' ||
        /\.(mp4|webm|mkv|mov|m4v|avi|wmv|flv|ts|mpg|mpeg|3gp|ogv)(?:[?#]|$)/i.test(attrs.href)
      ) {
        addCandidate(attrs.href);
      }
    }

    for (const candidate of candidates) {
      try {
        const resolved = new URL(candidate, baseUrl);
        if (resolved.protocol === 'https:' || resolved.protocol === 'http:') {
          return resolved.toString();
        }
      } catch {
        // Skip malformed candidate URL
      }
    }
    return null;
  }

  function extractFilenameFromContentDisposition(contentDisposition: string | null): string | null {
    if (!contentDisposition) return null;
    const utfMatch = /filename\*\s*=\s*(?:UTF-8''|utf-8'')([^";\r\n]+)/i.exec(contentDisposition);
    if (utfMatch?.[1]) {
      try {
        return decodeURIComponent(utfMatch[1].trim());
      } catch {
        return utfMatch[1].trim();
      }
    }
    const quotedMatch = /filename\s*=\s*"([^"\r\n]+)"/i.exec(contentDisposition);
    if (quotedMatch?.[1]) return quotedMatch[1].trim();
    const bareMatch = /filename\s*=\s*([^";\r\n]+)/i.exec(contentDisposition);
    return bareMatch?.[1]?.trim() || null;
  }

  function isMpegMagicBytes(head: Buffer): boolean {
    if (head.length < 4) return false;
    // Exclude standard MP4/MOV ftyp boxes
    if (head.length >= 8 && head.subarray(4, 8).toString('ascii') === 'ftyp') {
      return false;
    }
    // MPEG Program Stream (pack header 0x000001BA) or MPEG Video Elementary Stream (0x000001B3)
    if (head[0] === 0x00 && head[1] === 0x00 && head[2] === 0x01 && (head[3] === 0xba || head[3] === 0xb3)) {
      return true;
    }
    // MPEG Transport Stream (188-byte packets with 0x47 sync byte)
    if (head.length >= 377 && head[0] === 0x47 && head[188] === 0x47 && head[376] === 0x47) {
      return true;
    }
    // M2TS Transport Stream (192-byte packets with 0x47 sync byte at offset 4)
    if (head.length >= 389 && head[4] === 0x47 && head[196] === 0x47 && head[388] === 0x47) {
      return true;
    }
    return false;
  }

  function isMpgExtOrMime(ext: string, contentType: string, filename?: string | null, rawUrl?: string | null): boolean {
    const lowerExt = (ext || '').toLowerCase();
    const lowerMime = (contentType || '').toLowerCase().split(';')[0].trim();
    if (
      lowerExt === '.mpg' ||
      lowerExt === '.mpeg' ||
      lowerExt === '.m2p' ||
      lowerExt === '.m2v' ||
      lowerExt === '.vob' ||
      lowerExt === '.ts' ||
      lowerExt === '.m2ts' ||
      lowerExt === '.mts'
    ) {
      return true;
    }
    if (
      lowerMime === 'video/mpeg' ||
      lowerMime === 'video/mpg' ||
      lowerMime === 'video/x-mpeg' ||
      lowerMime === 'video/x-mpg' ||
      lowerMime === 'video/mpeg2' ||
      lowerMime === 'video/mp2t' ||
      lowerMime === 'video/mp2p'
    ) {
      return true;
    }
    if (filename && /\.(mpg|mpeg|m2p|m2v|vob|m2ts|mts)$/i.test(filename.trim())) {
      return true;
    }
    if (rawUrl && /\.(mpg|mpeg|m2p|m2v|vob)(?:[?#]|$)/i.test(rawUrl.trim())) {
      return true;
    }
    return false;
  }

  function replaceVideoExtWithMp4(rawName: string): string {
    const cleaned = rawName.trim();
    if (!cleaned) return 'wanluomovies-video.mp4';
    if (cleaned.toLowerCase().endsWith('.mp4')) return cleaned;
    const replaced = cleaned.replace(
      /\.(mpg|mpeg|m2p|m2v|vob|ts|m2ts|mts|mkv|avi|wmv|flv|f4v|asf|divx|mov|3gp|3g2)$/i,
      '.mp4'
    );
    return replaced.toLowerCase().endsWith('.mp4') ? replaced : `${replaced}.mp4`;
  }

  function inferDownloadExtFromHeadersAndUrl(
    contentDisposition: string | null,
    resolvedUrl: string,
    contentType: string,
    mediaKind: 'video' | 'audio'
  ): string {
    const cdFilename = extractFilenameFromContentDisposition(contentDisposition);
    if (cdFilename) {
      const ext = path.extname(cdFilename).toLowerCase();
      if (ALLOWED_VIDEO_EXTS.has(ext) || ALLOWED_AUDIO_EXTS.has(ext) || ext === '.mkv') {
        return ext;
      }
    }
    try {
      const parsed = new URL(resolvedUrl);
      const ext = path.extname(decodeURIComponent(parsed.pathname)).toLowerCase();
      if (ALLOWED_VIDEO_EXTS.has(ext) || ALLOWED_AUDIO_EXTS.has(ext) || ext === '.mkv') {
        return ext;
      }
    } catch {
      // Ignore malformed URL
    }
    const mime = contentType.toLowerCase().split(';')[0].trim();
    const mimeToExt: Record<string, string> = {
      'video/mp4': '.mp4',
      'video/webm': '.webm',
      'video/quicktime': '.mov',
      'video/x-m4v': '.m4v',
      'video/x-matroska': '.mkv',
      'video/ogg': '.ogg',
      'video/mpeg': '.mpg',
      'video/mpg': '.mpg',
      'video/x-mpeg': '.mpg',
      'video/x-mpg': '.mpg',
      'video/mpeg2': '.mpg',
      'video/mp2t': '.ts',
      'video/mp2p': '.mpg',
      'video/x-msvideo': '.avi',
      'video/avi': '.avi',
      'video/x-flv': '.flv',
      'video/x-ms-wmv': '.wmv',
      'audio/mpeg': '.mp3',
      'audio/mp3': '.mp3',
      'audio/mp4': '.m4a',
      'audio/aac': '.aac',
      'audio/wav': '.wav',
      'audio/flac': '.flac',
      'audio/ogg': '.ogg',
    };
    return mimeToExt[mime] || (mediaKind === 'audio' ? '.mp3' : '.mp4');
  }

  async function openExternalMediaStream(
    rawUrl: string,
    options: {
      rangeHeader?: string;
      cookieHeader?: string;
      connectTimeoutMs?: number;
      signal?: AbortSignal;
    } = {}
  ): Promise<{
    upstream: globalThis.Response;
    finalUrl: string;
    contentType: string;
    cookieHeader: string;
  }> {
    let currentUrl = rawUrl.trim();
    const cookieJar = new Map<string, string>();
    if (options.cookieHeader) {
      for (const part of options.cookieHeader.split(';')) {
        const idx = part.indexOf('=');
        if (idx > 0) {
          cookieJar.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
        }
      }
    }

    for (let hop = 0; hop < 7; hop += 1) {
      const validatedUrl = await assertPublicExternalUrl(currentUrl);
      const cookieHeader = Array.from(cookieJar.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');

      const headers: Record<string, string> = {
        Accept: '*/*',
        'Accept-Language': 'en-US,en;q=0.9',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      };
      if (options.rangeHeader) headers.Range = options.rangeHeader;
      if (cookieHeader) headers.Cookie = cookieHeader;

      // Timeout only waiting for headers; clear immediately once response starts so long downloads never abort mid-file.
      const connectController = new AbortController();
      const onExternalAbort = () => connectController.abort();
      if (options.signal) {
        if (options.signal.aborted) {
          connectController.abort();
        } else {
          options.signal.addEventListener('abort', onExternalAbort, { once: true });
        }
      }
      const connectTimer = setTimeout(
        () => connectController.abort(),
        options.connectTimeoutMs ?? 20000
      );

      let upstream: globalThis.Response;
      try {
        upstream = await fetch(validatedUrl.toString(), {
          method: 'GET',
          redirect: 'manual',
          headers,
          signal: connectController.signal,
        });
      } finally {
        clearTimeout(connectTimer);
        if (options.signal) {
          options.signal.removeEventListener('abort', onExternalAbort);
        }
      }

      const setCookies =
        typeof upstream.headers.getSetCookie === 'function'
          ? upstream.headers.getSetCookie()
          : [];
      for (const rawCookie of setCookies) {
        const pair = rawCookie.split(';')[0]?.trim();
        const eqIdx = pair ? pair.indexOf('=') : -1;
        if (pair && eqIdx > 0) {
          cookieJar.set(pair.slice(0, eqIdx).trim(), pair.slice(eqIdx + 1).trim());
        }
      }

      if (upstream.status >= 300 && upstream.status < 400) {
        const location = upstream.headers.get('location');
        await upstream.body?.cancel().catch(() => undefined);
        if (!location) {
          throw new Error('Upstream redirect missing Location header.');
        }
        currentUrl = new URL(location, validatedUrl).toString();
        continue;
      }

      const contentType = (upstream.headers.get('content-type') || '')
        .toLowerCase()
        .split(';')[0]
        .trim();
      const mergedCookieHeader = Array.from(cookieJar.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');

      return {
        upstream,
        finalUrl: validatedUrl.toString(),
        contentType,
        cookieHeader: mergedCookieHeader,
      };
    }

    throw new Error('Too many redirects while resolving video file.');
  }

  interface ResolvedExternalDownload {
    resolvedUrl: string;
    contentType: string;
    ext: string;
    cookieHeader?: string;
    originalFilename?: string;
    isMpg?: boolean;
  }

  const resolvedExternalTargetCache = new Map<
    string,
    { data: ResolvedExternalDownload; expiresAt: number }
  >();

  function normalizeExternalDownloadCandidateUrl(rawUrl: string): string {
    try {
      const parsed = new URL(rawUrl.trim());
      const host = parsed.hostname.toLowerCase();
      if (host === 'dropbox.com' || host === 'www.dropbox.com') {
        parsed.searchParams.delete('raw');
        parsed.searchParams.set('dl', '1');
        return parsed.toString();
      }
      if (host === 'pixeldrain.com' || host === 'www.pixeldrain.com') {
        const match = /^\/u\/([a-zA-Z0-9_-]+)/.exec(parsed.pathname);
        if (match?.[1]) {
          return `https://pixeldrain.com/api/file/${encodeURIComponent(match[1])}`;
        }
      }
      if (host === 'onedrive.live.com' || host === '1drv.ms') {
        parsed.searchParams.set('download', '1');
        return parsed.toString();
      }
      return rawUrl.trim();
    } catch {
      return rawUrl.trim();
    }
  }

  async function resolveExternalDownloadTarget(
    rawUrl: string,
    mediaKind: 'video' | 'audio',
    options: { bypassCache?: boolean } = {}
  ): Promise<ResolvedExternalDownload> {
    if (isGoogleDriveFolderUrl(rawUrl)) {
      throw new Error(
        'This title links to a Google Drive folder instead of a direct video file.'
      );
    }
    if (isNonDownloadableStreamUrl(rawUrl)) {
      throw new Error(
        'This title streams via YouTube or HLS and does not have a downloadable video file.'
      );
    }

    const cacheKey = `${mediaKind}:${rawUrl.trim()}`;
    if (!options.bypassCache) {
      const cached = resolvedExternalTargetCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.data;
      }
    }

    const cacheAndReturn = (result: ResolvedExternalDownload): ResolvedExternalDownload => {
      if (resolvedExternalTargetCache.size > 200) {
        const now = Date.now();
        for (const [k, v] of resolvedExternalTargetCache.entries()) {
          if (v.expiresAt <= now) resolvedExternalTargetCache.delete(k);
        }
      }
      resolvedExternalTargetCache.set(cacheKey, {
        data: result,
        expiresAt: Date.now() + 5 * 60 * 1000,
      });
      return result;
    };

    const driveFileId = extractGoogleDriveFileId(rawUrl);
    let driveResourceKey = '';
    if (driveFileId) {
      try {
        driveResourceKey = new URL(rawUrl.trim()).searchParams.get('resourcekey') || '';
      } catch {
        driveResourceKey = '';
      }
    }
    const rkParam = driveResourceKey
      ? `&resourcekey=${encodeURIComponent(driveResourceKey)}`
      : '';
    const candidates = driveFileId
      ? [
          `https://drive.usercontent.google.com/download?id=${encodeURIComponent(driveFileId)}&export=download&confirm=t${rkParam}`,
          `https://drive.google.com/uc?export=download&confirm=t&id=${encodeURIComponent(driveFileId)}${rkParam}`,
        ]
      : [normalizeExternalDownloadCandidateUrl(rawUrl)];

    let lastError = 'Unable to reach video download URL.';
    for (const candidate of candidates) {
      try {
        let probe = await openExternalMediaStream(candidate, {
          rangeHeader: 'bytes=0-0',
          connectTimeoutMs: 12000,
        });

        if (
          probe.upstream.status === 416 ||
          probe.upstream.status === 400 ||
          probe.upstream.status === 403 ||
          probe.upstream.status === 405 ||
          probe.upstream.status === 501
        ) {
          await probe.upstream.body?.cancel().catch(() => undefined);
          probe = await openExternalMediaStream(candidate, { connectTimeoutMs: 12000 });
        }

        if (probe.finalUrl.includes('accounts.google.com')) {
          await probe.upstream.body?.cancel().catch(() => undefined);
          throw new Error(
            'This Google Drive video is private. Ask the admin to share it with "Anyone with the link".'
          );
        }

        if (
          probe.contentType.includes('text/html') ||
          probe.contentType.includes('application/xhtml+xml')
        ) {
          const { buffer } = await readStreamWithLimit(probe.upstream.body, 512 * 1024);
          const html = buffer.toString('utf8');
          if (driveFileId) {
            const confirmedUrl = extractGoogleDriveConfirmUrl(html, probe.finalUrl);
            if (confirmedUrl) {
              let confirmedProbe = await openExternalMediaStream(confirmedUrl, {
                rangeHeader: 'bytes=0-0',
                cookieHeader: probe.cookieHeader,
                connectTimeoutMs: 12000,
              });
              if (
                confirmedProbe.upstream.status === 416 ||
                confirmedProbe.upstream.status === 400 ||
                confirmedProbe.upstream.status === 403 ||
                confirmedProbe.upstream.status === 405 ||
                confirmedProbe.upstream.status === 501
              ) {
                await confirmedProbe.upstream.body?.cancel().catch(() => undefined);
                confirmedProbe = await openExternalMediaStream(confirmedUrl, {
                  cookieHeader: probe.cookieHeader,
                  connectTimeoutMs: 12000,
                });
              }
              if (confirmedProbe.finalUrl.includes('accounts.google.com')) {
                await confirmedProbe.upstream.body?.cancel().catch(() => undefined);
                throw new Error(
                  'This Google Drive video is private. Ask the admin to share it with "Anyone with the link".'
                );
              }
              const confirmedIsHtml =
                confirmedProbe.contentType.includes('text/html') ||
                confirmedProbe.contentType.includes('application/xhtml+xml');
              if (
                (confirmedProbe.upstream.ok || confirmedProbe.upstream.status === 206) &&
                !confirmedIsHtml
              ) {
                const cdName = extractFilenameFromContentDisposition(
                  confirmedProbe.upstream.headers.get('content-disposition')
                );
                let ext = inferDownloadExtFromHeadersAndUrl(
                  confirmedProbe.upstream.headers.get('content-disposition'),
                  confirmedProbe.finalUrl,
                  confirmedProbe.contentType,
                  mediaKind
                );
                let resolvedMime = normalizeMediaContentType(
                  confirmedProbe.contentType,
                  ext,
                  mediaKind
                );
                let isMpg =
                  mediaKind === 'video' &&
                  isMpgExtOrMime(ext, resolvedMime, cdName, rawUrl);
                if (!isMpg && mediaKind === 'video' && confirmedProbe.upstream.body) {
                  const sniff = await readStreamWithLimit(confirmedProbe.upstream.body, 512).catch(
                    () => ({ buffer: Buffer.alloc(0), truncated: false })
                  );
                  if (isMpegMagicBytes(sniff.buffer)) {
                    isMpg = true;
                    ext = '.mpg';
                    resolvedMime = 'video/mpeg';
                  }
                } else {
                  await confirmedProbe.upstream.body?.cancel().catch(() => undefined);
                }
                return cacheAndReturn({
                  resolvedUrl: confirmedProbe.finalUrl,
                  contentType: resolvedMime,
                  ext,
                  isMpg,
                  ...(cdName ? { originalFilename: cdName } : {}),
                  ...(confirmedProbe.cookieHeader
                    ? { cookieHeader: confirmedProbe.cookieHeader }
                    : {}),
                });
              }
              await confirmedProbe.upstream.body?.cancel().catch(() => undefined);
            }
            if (/too many users have viewed or downloaded|quota exceeded/i.test(html)) {
              throw new Error(
                'Google Drive download quota is temporarily full for this file. Please try again later.'
              );
            }
          }
          const extractedVideoUrl =
            !driveFileId ? extractDirectVideoUrlFromHtml(html, probe.finalUrl) : null;
          if (extractedVideoUrl && extractedVideoUrl !== probe.finalUrl) {
            let extractedProbe = await openExternalMediaStream(extractedVideoUrl, {
              rangeHeader: 'bytes=0-0',
              cookieHeader: probe.cookieHeader,
              connectTimeoutMs: 12000,
            });
            if (
              extractedProbe.upstream.status === 416 ||
              extractedProbe.upstream.status === 400 ||
              extractedProbe.upstream.status === 403 ||
              extractedProbe.upstream.status === 405 ||
              extractedProbe.upstream.status === 501
            ) {
              await extractedProbe.upstream.body?.cancel().catch(() => undefined);
              extractedProbe = await openExternalMediaStream(extractedVideoUrl, {
                cookieHeader: probe.cookieHeader,
                connectTimeoutMs: 12000,
              });
            }
            const extractedIsHtml =
              extractedProbe.contentType.includes('text/html') ||
              extractedProbe.contentType.includes('application/xhtml+xml');
            if (
              (extractedProbe.upstream.ok || extractedProbe.upstream.status === 206) &&
              !extractedIsHtml
            ) {
              const cdName = extractFilenameFromContentDisposition(
                extractedProbe.upstream.headers.get('content-disposition')
              );
              let ext = inferDownloadExtFromHeadersAndUrl(
                extractedProbe.upstream.headers.get('content-disposition'),
                extractedProbe.finalUrl,
                extractedProbe.contentType,
                mediaKind
              );
              let resolvedMime = normalizeMediaContentType(
                extractedProbe.contentType,
                ext,
                mediaKind
              );
              let isMpg =
                mediaKind === 'video' &&
                isMpgExtOrMime(ext, resolvedMime, cdName, rawUrl);
              if (!isMpg && mediaKind === 'video' && extractedProbe.upstream.body) {
                const sniff = await readStreamWithLimit(extractedProbe.upstream.body, 512).catch(
                  () => ({ buffer: Buffer.alloc(0), truncated: false })
                );
                if (isMpegMagicBytes(sniff.buffer)) {
                  isMpg = true;
                  ext = '.mpg';
                  resolvedMime = 'video/mpeg';
                }
              } else {
                await extractedProbe.upstream.body?.cancel().catch(() => undefined);
              }
              return cacheAndReturn({
                resolvedUrl: extractedProbe.finalUrl,
                contentType: resolvedMime,
                ext,
                isMpg,
                ...(cdName ? { originalFilename: cdName } : {}),
                ...(extractedProbe.cookieHeader
                  ? { cookieHeader: extractedProbe.cookieHeader }
                  : {}),
              });
            }
            await extractedProbe.upstream.body?.cancel().catch(() => undefined);
          }
          lastError = 'This video link returned a webpage instead of a direct video file.';
          continue;
        }

        if (!probe.upstream.ok && probe.upstream.status !== 206) {
          await probe.upstream.body?.cancel().catch(() => undefined);
          lastError = `Video server returned status ${probe.upstream.status}.`;
          continue;
        }

        if (
          probe.contentType.includes('mpegurl') ||
          probe.contentType.includes('dash+xml')
        ) {
          await probe.upstream.body?.cancel().catch(() => undefined);
          throw new Error(
            'This title uses a streaming playlist and cannot be downloaded as a single video file.'
          );
        }

        const cdName = extractFilenameFromContentDisposition(
          probe.upstream.headers.get('content-disposition')
        );
        let ext = inferDownloadExtFromHeadersAndUrl(
          probe.upstream.headers.get('content-disposition'),
          probe.finalUrl,
          probe.contentType,
          mediaKind
        );
        let resolvedMime = normalizeMediaContentType(probe.contentType, ext, mediaKind);
        let isMpg =
          mediaKind === 'video' &&
          isMpgExtOrMime(ext, resolvedMime, cdName, rawUrl);
        if (!isMpg && mediaKind === 'video' && probe.upstream.body) {
          const sniff = await readStreamWithLimit(probe.upstream.body, 512).catch(
            () => ({ buffer: Buffer.alloc(0), truncated: false })
          );
          if (isMpegMagicBytes(sniff.buffer)) {
            isMpg = true;
            ext = '.mpg';
            resolvedMime = 'video/mpeg';
          }
        } else {
          await probe.upstream.body?.cancel().catch(() => undefined);
        }
        return cacheAndReturn({
          resolvedUrl: probe.finalUrl,
          contentType: resolvedMime,
          ext,
          isMpg,
          ...(cdName ? { originalFilename: cdName } : {}),
          ...(probe.cookieHeader ? { cookieHeader: probe.cookieHeader } : {}),
        });
      } catch (err) {
        lastError = err instanceof Error ? err.message : lastError;
        if (
          lastError.includes('private') ||
          lastError.includes('quota') ||
          lastError.includes('playlist') ||
          lastError.includes('YouTube') ||
          lastError.includes('folder')
        ) {
          throw new Error(lastError);
        }
      }
    }

    throw new Error(lastError);
  }

  app.post(
    '/api/media/download-ticket',
    express.json({ limit: '32kb' }),
    securityShield.bodyInspectionMiddleware,
    async (req: Request, res: Response) => {
      try {
        const authResult = await verifyFirebaseToken(req);
        if (!authResult) {
          res.status(401).json({ error: 'Please log in to download this video.' });
          return;
        }
        if (authResult.user.signInProvider === 'anonymous') {
          res.status(403).json({ error: 'Please log in with Google or email to download.' });
          return;
        }

        const body = (req.body || {}) as {
          url?: unknown;
          filename?: unknown;
          mediaKind?: unknown;
        };
        const rawUrl = typeof body.url === 'string' ? body.url.trim() : '';
        const rawFilename = typeof body.filename === 'string' ? body.filename.trim() : '';
        const mediaKind: 'video' | 'audio' = body.mediaKind === 'audio' ? 'audio' : 'video';

        if (!rawUrl || rawUrl.length > 1500) {
          res.status(400).json({ error: 'A valid media URL is required for download.' });
          return;
        }

        const resolved = await resolveExternalDownloadTarget(rawUrl, mediaKind);
        const convertMpgToMp4 = mediaKind === 'video' && Boolean(resolved.isMpg);
        const outputExt = convertMpgToMp4 ? '.mp4' : resolved.ext;
        const outputMime = convertMpgToMp4 ? 'video/mp4' : resolved.contentType;
        const safeName = sanitizeDownloadFilename(
          convertMpgToMp4 && rawFilename ? replaceVideoExtWithMp4(rawFilename) : rawFilename,
          mediaKind === 'audio' ? `wanluomovies-audio${outputExt}` : `wanluomovies-movie${outputExt}`,
          outputExt
        );
        const driveId = extractGoogleDriveFileId(rawUrl);

        const ticket = createSignedDownloadTicket({
          uid: authResult.user.uid,
          url: resolved.resolvedUrl,
          originalUrl: rawUrl,
          mediaKind,
          disposition: 'attachment',
          filename: safeName,
          contentType: outputMime,
          sourceExt: resolved.ext,
          ...(convertMpgToMp4 ? { forceTranscodeToMp4: true } : {}),
          ...(resolved.cookieHeader && resolved.cookieHeader.length <= 4096
            ? { cookieHeader: resolved.cookieHeader }
            : {}),
        });

        res.json({
          downloadUrl: `/api/media/proxy-download?ticket=${encodeURIComponent(ticket)}`,
          filename: safeName,
          contentType: outputMime,
          convertedToMp4: convertMpgToMp4,
          ...(driveId
            ? {
                mp4Path: `/api/media/drive-mp4/${encodeURIComponent(driveId)}.mp4`,
              }
            : {}),
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to prepare video download.';
        const status =
          message.includes('not allowed') || message.includes('Invalid') || message.includes('folder')
            ? 400
            : message.includes('YouTube') || message.includes('playlist') || message.includes('webpage')
            ? 422
            : 502;
        res.status(status).json({ error: message });
      }
    }
  );

  const NON_NATIVE_BROWSER_VIDEO_EXTS = new Set([
    '.mkv',
    '.avi',
    '.wmv',
    '.flv',
    '.f4v',
    '.ts',
    '.m2ts',
    '.mts',
    '.mpg',
    '.mpeg',
    '.m2p',
    '.m2v',
    '.3gp',
    '.3g2',
    '.vob',
    '.asf',
    '.divx',
    '.mov',
  ]);

  const DRIVE_BOUNDED_CHUNK_BYTES = 4 * 1024 * 1024;

  function parseTotalSizeFromContentRange(contentRange: string | null): number | null {
    if (!contentRange) return null;
    const match = /bytes\s+\d+-\d+\/(\d+)/i.exec(contentRange);
    if (!match) return null;
    const parsed = Number(match[1]);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }

  function isHtmlUpstreamResponse(contentType: string): boolean {
    const ct = (contentType || '').toLowerCase();
    return ct.includes('text/html') || ct.includes('application/xhtml+xml');
  }

  async function openChunkedExternalMediaReadable(
    sourceUrl: string,
    options: {
      cookieHeader?: string;
      connectTimeoutMs?: number;
      signal: AbortSignal;
      startOffset?: number;
    }
  ): Promise<{ stream: Readable; totalSize: number | null; contentType: string } | null> {
    const startOffset = Math.max(0, options.startOffset ?? 0);
    const firstEnd = startOffset + DRIVE_BOUNDED_CHUNK_BYTES - 1;
    let firstResult;
    try {
      firstResult = await openExternalMediaStream(sourceUrl, {
        rangeHeader: `bytes=${startOffset}-${firstEnd}`,
        cookieHeader: options.cookieHeader,
        connectTimeoutMs: options.connectTimeoutMs ?? 35000,
        signal: options.signal,
      });
    } catch {
      return null;
    }
    if (
      isHtmlUpstreamResponse(firstResult.contentType) ||
      (firstResult.upstream.status !== 206 && !firstResult.upstream.ok) ||
      !firstResult.upstream.body
    ) {
      await firstResult.upstream.body?.cancel().catch(() => undefined);
      return null;
    }

    const totalSize = parseTotalSizeFromContentRange(
      firstResult.upstream.headers.get('content-range')
    );
    const contentType = firstResult.contentType || 'video/mp4';

    const out = new (await import('stream')).PassThrough();
    const pump = async () => {
      try {
        let currentStart = startOffset;
        let currentResult: typeof firstResult | null = firstResult;

        while (!options.signal.aborted && !out.destroyed && !out.writableEnded) {
          if (!currentResult) {
            if (totalSize !== null && currentStart >= totalSize) break;
            const nextEnd =
              totalSize !== null
                ? Math.min(currentStart + DRIVE_BOUNDED_CHUNK_BYTES - 1, totalSize - 1)
                : currentStart + DRIVE_BOUNDED_CHUNK_BYTES - 1;
            let fetched = null;
            for (let attempt = 0; attempt < 2; attempt += 1) {
              try {
                const candidate = await openExternalMediaStream(sourceUrl, {
                  rangeHeader: `bytes=${currentStart}-${nextEnd}`,
                  cookieHeader: options.cookieHeader,
                  connectTimeoutMs: options.connectTimeoutMs ?? 35000,
                  signal: options.signal,
                });
                if (
                  !isHtmlUpstreamResponse(candidate.contentType) &&
                  (candidate.upstream.status === 206 || candidate.upstream.ok) &&
                  candidate.upstream.body
                ) {
                  fetched = candidate;
                  break;
                }
                await candidate.upstream.body?.cancel().catch(() => undefined);
              } catch {
                if (options.signal.aborted) return;
              }
            }
            if (!fetched) break;
            currentResult = fetched;
          }

          const body = currentResult.upstream.body;
          if (!body) break;
          const nodeChunk = Readable.fromWeb(body as unknown as NodeWebReadableStream);
          let bytesRead = 0;
          for await (const chunk of nodeChunk) {
            if (options.signal.aborted || out.destroyed || out.writableEnded) {
              nodeChunk.destroy();
              return;
            }
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            bytesRead += buf.length;
            if (!out.write(buf)) {
              await new Promise<void>((resolve) => {
                const onDrain = () => {
                  out.off('close', onClose);
                  resolve();
                };
                const onClose = () => {
                  out.off('drain', onDrain);
                  resolve();
                };
                out.once('drain', onDrain);
                out.once('close', onClose);
              });
            }
          }
          currentResult = null;
          if (bytesRead <= 0) break;
          currentStart += bytesRead;
          if (totalSize !== null && currentStart >= totalSize) break;
        }
        if (!out.destroyed && !out.writableEnded) out.end();
      } catch (err) {
        if (!options.signal.aborted && !out.destroyed) {
          out.destroy(err instanceof Error ? err : new Error('Chunked stream failed'));
        }
      }
    };

    void pump();
    return { stream: out, totalSize, contentType };
  }

  app.post(
    '/api/media/stream-ticket',
    express.json({ limit: '32kb' }),
    securityShield.bodyInspectionMiddleware,
    async (req: Request, res: Response) => {
      try {
        const authResult = await verifyFirebaseToken(req);
        if (!authResult) {
          res.status(401).json({ error: 'Please log in to stream this video.' });
          return;
        }
        if (authResult.user.signInProvider === 'anonymous') {
          res.status(403).json({ error: 'Please log in with Google or email to stream.' });
          return;
        }

        const body = (req.body || {}) as {
          url?: unknown;
          filename?: unknown;
        };
        const rawUrl = typeof body.url === 'string' ? body.url.trim() : '';
        const rawFilename = typeof body.filename === 'string' ? body.filename.trim() : '';

        if (!rawUrl || rawUrl.length > 1500) {
          res.status(400).json({ error: 'A valid media URL is required for streaming.' });
          return;
        }

        const resolved = await resolveExternalDownloadTarget(rawUrl, 'video');
        const resolvedExtLower = (resolved.ext || '').toLowerCase();
        const convertMpgToMp4 =
          Boolean(resolved.isMpg) || NON_NATIVE_BROWSER_VIDEO_EXTS.has(resolvedExtLower);
        const outputExt = convertMpgToMp4 ? '.mp4' : resolved.ext;
        const outputMime = convertMpgToMp4 ? 'video/mp4' : resolved.contentType;
        const safeName = sanitizeDownloadFilename(
          convertMpgToMp4 && rawFilename ? replaceVideoExtWithMp4(rawFilename) : rawFilename,
          `wanluomovies-stream${outputExt}`,
          outputExt
        );
        const driveId = extractGoogleDriveFileId(rawUrl);

        const ticket = createSignedDownloadTicket(
          {
            uid: authResult.user.uid,
            url: resolved.resolvedUrl,
            originalUrl: rawUrl,
            mediaKind: 'video',
            disposition: 'inline',
            filename: safeName,
            contentType: outputMime,
            sourceExt: resolved.ext,
            ...(convertMpgToMp4 ? { forceTranscodeToMp4: true } : {}),
            ...(resolved.cookieHeader && resolved.cookieHeader.length <= 4096
              ? { cookieHeader: resolved.cookieHeader }
              : {}),
          },
          6 * 60 * 60 * 1000
        );

        res.json({
          streamUrl: `/api/media/proxy-stream?ticket=${encodeURIComponent(ticket)}`,
          contentType: outputMime,
          convertedToMp4: convertMpgToMp4,
          ...(driveId
            ? {
                mp4Path: `/api/media/drive-mp4/${encodeURIComponent(driveId)}.mp4`,
              }
            : {}),
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to prepare video stream.';
        const status =
          message.includes('not allowed') || message.includes('Invalid') || message.includes('folder')
            ? 400
            : message.includes('YouTube') || message.includes('playlist') || message.includes('webpage')
            ? 422
            : 502;
        console.warn(`[media/stream-ticket] failed (HTTP ${status}): ${message.slice(0, 180)}`);
        res.status(status).json({ error: message });
      }
    }
  );

  async function handleProxiedMediaRequest(
    req: Request,
    res: Response,
    expectedDisposition: 'attachment' | 'inline'
  ): Promise<void> {
    if (isCrossSiteMediaLeech(req)) {
      res.status(403).json({ error: 'Cross-site media streaming is blocked.' });
      return;
    }

    const streamAbortController = new AbortController();
    let activeNodeStream: Readable | null = null;
    let activeFfmpeg: ChildProcessByStdio<import('stream').Writable, import('stream').Readable, null> | null = null;
    res.on('close', () => {
      if (!res.writableEnded) {
        streamAbortController.abort();
        activeNodeStream?.destroy();
        if (activeFfmpeg && !activeFfmpeg.killed) {
          activeFfmpeg.kill('SIGKILL');
        }
      }
    });

    try {
      const rawTicket = typeof req.query.ticket === 'string' ? req.query.ticket.trim() : '';
      const payload = rawTicket
        ? verifySignedDownloadTicket(rawTicket, expectedDisposition)
        : null;
      if (!payload) {
        res.status(403).json({
          error:
            expectedDisposition === 'inline'
              ? 'Video stream session expired. Please tap Retry Stream.'
              : 'Download link expired or invalid. Please tap Download again.',
        });
        return;
      }

      const wantTranscode =
        payload.mediaKind !== 'audio' &&
        (Boolean(payload.forceTranscodeToMp4) ||
          (expectedDisposition === 'inline' && req.query.transcode === '1'));

      const rangeHeader =
        !wantTranscode &&
        typeof req.headers.range === 'string' &&
        /^bytes=\d*-\d*$/i.test(req.headers.range)
          ? req.headers.range
          : undefined;

      let activeSourceUrl = payload.url;
      let activeCookieHeader = payload.cookieHeader;

      let streamResult = await openExternalMediaStream(activeSourceUrl, {
        rangeHeader,
        cookieHeader: activeCookieHeader,
        connectTimeoutMs: 35000,
        signal: streamAbortController.signal,
      });

      const needsFallbackReResolve =
        (streamResult.contentType.includes('text/html') ||
          streamResult.contentType.includes('application/xhtml+xml') ||
          streamResult.upstream.status === 400 ||
          streamResult.upstream.status === 401 ||
          streamResult.upstream.status === 403 ||
          streamResult.upstream.status === 410) &&
        Boolean(payload.originalUrl);

      if (needsFallbackReResolve && payload.originalUrl) {
        await streamResult.upstream.body?.cancel().catch(() => undefined);
        const refreshed = await resolveExternalDownloadTarget(
          payload.originalUrl,
          payload.mediaKind === 'audio' ? 'audio' : 'video',
          { bypassCache: true }
        );
        activeSourceUrl = refreshed.resolvedUrl;
        activeCookieHeader = refreshed.cookieHeader;
        streamResult = await openExternalMediaStream(activeSourceUrl, {
          rangeHeader,
          cookieHeader: activeCookieHeader,
          connectTimeoutMs: 35000,
          signal: streamAbortController.signal,
        });
      }

      if (streamResult.upstream.status === 416 && rangeHeader) {
        await streamResult.upstream.body?.cancel().catch(() => undefined);
        streamResult = await openExternalMediaStream(activeSourceUrl, {
          cookieHeader: activeCookieHeader,
          connectTimeoutMs: 35000,
          signal: streamAbortController.signal,
        });
      }

      const filenameExtForMime = path.extname(payload.filename || '').toLowerCase();
      const isKnownVideoFile =
        payload.mediaKind !== 'audio' &&
        (ALLOWED_VIDEO_EXTS.has(filenameExtForMime) ||
          (payload.contentType || '').startsWith('video/'));

      const isHtmlResponse =
        streamResult.contentType.includes('text/html') ||
        streamResult.contentType.includes('application/xhtml+xml');
      const isJsonErrorResponse =
        payload.mediaKind !== 'audio' &&
        streamResult.contentType.includes('application/json');
      const isTextPlainNonVideo =
        payload.mediaKind !== 'audio' &&
        streamResult.contentType.includes('text/plain') &&
        !isKnownVideoFile;

      if (isHtmlResponse || isJsonErrorResponse || isTextPlainNonVideo) {
        await streamResult.upstream.body?.cancel().catch(() => undefined);
        // Google Drive may return a quota HTML page on full/open-ended GET while still serving bounded HTTP 206 chunks.
        if (isHtmlResponse && payload.mediaKind !== 'audio' && req.method !== 'HEAD') {
          const openMatch = /^bytes=(\d+)-(\d*)$/i.exec(rangeHeader || '');
          const startByte = openMatch ? Number(openMatch[1]) : 0;
          const requestedEnd = openMatch && openMatch[2] ? Number(openMatch[2]) : null;
          const isForceTranscode =
            wantTranscode ||
            isMpgExtOrMime(
              (payload.sourceExt || path.extname(payload.filename || '')).toLowerCase(),
              payload.contentType || '',
              payload.filename,
              payload.originalUrl
            ) ||
            NON_NATIVE_BROWSER_VIDEO_EXTS.has(
              (payload.sourceExt || path.extname(payload.filename || '')).toLowerCase()
            );
          if (isForceTranscode) {
            const chunked = await openChunkedExternalMediaReadable(activeSourceUrl, {
              cookieHeader: activeCookieHeader,
              connectTimeoutMs: 35000,
              signal: streamAbortController.signal,
            });
            if (chunked) {
              const outName = replaceVideoExtWithMp4(payload.filename);
              const outStar = encodeRfc3986(outName);
              const ffmpeg = spawn(
                resolveServerFfmpegBin(),
                [
                  '-hide_banner',
                  '-loglevel',
                  'error',
                  '-fflags',
                  '+genpts',
                  '-err_detect',
                  'ignore_err',
                  '-analyzeduration',
                  '20M',
                  '-probesize',
                  '20M',
                  '-i',
                  'pipe:0',
                  '-map',
                  '0:v:0',
                  '-map',
                  '0:a:0?',
                  '-vf',
                  'scale=trunc(iw/2)*2:trunc(ih/2)*2',
                  '-c:v',
                  'libx264',
                  '-preset',
                  'veryfast',
                  '-crf',
                  '24',
                  '-pix_fmt',
                  'yuv420p',
                  '-c:a',
                  'aac',
                  '-b:a',
                  '128k',
                  '-ac',
                  '2',
                  '-movflags',
                  'frag_keyframe+empty_moov+default_base_moof',
                  '-f',
                  'mp4',
                  'pipe:1',
                ],
                { stdio: ['pipe', 'pipe', 'ignore'] }
              );
              activeFfmpeg = ffmpeg;
              activeNodeStream = chunked.stream;
              let sentHdr = false;
              ffmpeg.stdin.on('error', () => undefined);
              chunked.stream.on('error', () => {
                if (!ffmpeg.killed) ffmpeg.kill('SIGKILL');
                if (!res.headersSent) res.status(502).end();
                else res.end();
              });
              ffmpeg.stdout.once('data', (firstChunk: Buffer) => {
                if (!sentHdr && !res.headersSent) {
                  sentHdr = true;
                  res.status(200);
                  res.setHeader('Content-Type', 'video/mp4');
                  res.setHeader('X-Content-Type-Options', 'nosniff');
                  res.setHeader('Cache-Control', 'private, no-store');
                  res.setHeader(
                    'Content-Disposition',
                    `${expectedDisposition}; filename="${outName}"; filename*=UTF-8''${outStar}`
                  );
                }
                if (!res.writableEnded) res.write(firstChunk);
                ffmpeg.stdout.pipe(res);
              });
              ffmpeg.on('error', () => {
                chunked.stream.destroy();
                if (!res.headersSent) {
                  res.status(502).json({ error: 'Video conversion tool (ffmpeg) is unavailable.' });
                } else if (!res.writableEnded) res.end();
              });
              ffmpeg.on('close', () => {
                if (!sentHdr && !res.headersSent && !streamAbortController.signal.aborted) {
                  res.status(502).json({ error: 'Unable to convert this video for browser playback.' });
                } else if (!res.writableEnded) res.end();
              });
              chunked.stream.pipe(ffmpeg.stdin);
              return;
            }
          } else {
            const boundedEnd =
              requestedEnd !== null
                ? Math.min(requestedEnd, startByte + DRIVE_BOUNDED_CHUNK_BYTES - 1)
                : startByte + DRIVE_BOUNDED_CHUNK_BYTES - 1;
            const boundedProbe = await openExternalMediaStream(activeSourceUrl, {
              rangeHeader: `bytes=${startByte}-${boundedEnd}`,
              cookieHeader: activeCookieHeader,
              connectTimeoutMs: 35000,
              signal: streamAbortController.signal,
            }).catch(() => null);
            if (
              boundedProbe &&
              !isHtmlUpstreamResponse(boundedProbe.contentType) &&
              (boundedProbe.upstream.status === 206 || boundedProbe.upstream.ok) &&
              boundedProbe.upstream.body
            ) {
              res.status(boundedProbe.upstream.status);
              res.setHeader('Content-Type', payload.contentType || 'video/mp4');
              res.setHeader('X-Content-Type-Options', 'nosniff');
              res.setHeader('Cache-Control', 'private, no-store');
              res.setHeader(
                'Content-Disposition',
                `${expectedDisposition}; filename="${payload.filename}"; filename*=UTF-8''${encodeRfc3986(payload.filename)}`
              );
              const blen = boundedProbe.upstream.headers.get('content-length');
              if (blen) res.setHeader('Content-Length', blen);
              const brange = boundedProbe.upstream.headers.get('content-range');
              if (brange) res.setHeader('Content-Range', brange);
              res.setHeader('Accept-Ranges', 'bytes');
              const bnode = Readable.fromWeb(
                boundedProbe.upstream.body as unknown as NodeWebReadableStream
              );
              activeNodeStream = bnode;
              bnode.on('error', () => {
                if (!res.headersSent) res.status(502).end();
                else res.end();
              });
              bnode.pipe(res);
              return;
            }
            await boundedProbe?.upstream.body?.cancel().catch(() => undefined);
          }
        }
        console.warn(
          `[media/proxy-stream] upstream returned ${streamResult.contentType || 'non-video'} (HTTP ${streamResult.upstream.status}) instead of video`
        );
        res.status(502).json({
          error: isHtmlResponse
            ? 'This video link returned a webpage instead of a direct video file.'
            : `External video source returned ${streamResult.contentType} instead of a video file.`,
        });
        return;
      }

      if (!streamResult.upstream.ok && streamResult.upstream.status !== 206) {
        const upstreamStatus = streamResult.upstream.status;
        await streamResult.upstream.body?.cancel().catch(() => undefined);
        console.warn(`[media/proxy-stream] upstream rejected stream (HTTP ${upstreamStatus})`);
        res.status(upstreamStatus === 404 ? 404 : 502).json({
          error: `External video returned status ${upstreamStatus}.`,
        });
        return;
      }

      const effectiveContentType =
        streamResult.contentType &&
        streamResult.contentType !== 'application/octet-stream' &&
        streamResult.contentType !== 'binary/octet-stream' &&
        !streamResult.contentType.includes('text/plain') &&
        !streamResult.contentType.includes('html')
          ? streamResult.contentType
          : payload.contentType || 'video/mp4';

      const unsupportedBrowserVideoMimes = new Set([
        'video/x-matroska',
        'video/mkv',
        'video/x-msvideo',
        'video/avi',
        'video/x-flv',
        'video/x-ms-wmv',
        'video/mp2t',
        'video/x-ms-asf',
        'video/quicktime',
        'video/mpeg',
        'video/3gpp',
        'video/3gpp2',
        'video/divx',
        'video/x-m4v',
        'video/x-dv',
      ]);
      const filenameExt = (payload.sourceExt || path.extname(payload.filename || '')).toLowerCase();
      const nonNativeVideoExts = new Set([
        '.mkv',
        '.avi',
        '.wmv',
        '.flv',
        '.f4v',
        '.ts',
        '.m2ts',
        '.mts',
        '.mpg',
        '.mpeg',
        '.m2p',
        '.m2v',
        '.3gp',
        '.3g2',
        '.vob',
        '.asf',
        '.divx',
        '.mov',
      ]);
      const isSourceMpg = isMpgExtOrMime(
        filenameExt,
        streamResult.contentType || effectiveContentType,
        payload.filename,
        payload.originalUrl
      );
      const shouldTranscodeToMp4 =
        payload.mediaKind !== 'audio' &&
        req.method !== 'HEAD' &&
        Boolean(streamResult.upstream.body) &&
        (wantTranscode ||
          isSourceMpg ||
          (expectedDisposition === 'inline' &&
            (unsupportedBrowserVideoMimes.has(effectiveContentType) ||
              nonNativeVideoExts.has(filenameExt))));
      const outputFilename = shouldTranscodeToMp4
        ? replaceVideoExtWithMp4(payload.filename)
        : payload.filename;

      const resolveFfmpegBin = (): string | null => {
        const candidates = [
          (process.env.FFMPEG_PATH || '').trim(),
          '/usr/bin/ffmpeg',
          '/usr/local/bin/ffmpeg',
          '/bin/ffmpeg',
        ].filter(Boolean);
        for (const candidate of candidates) {
          try {
            if (fs.existsSync(candidate)) return candidate;
          } catch {
            // Continue checking remaining candidates
          }
        }
        return 'ffmpeg';
      };

      const encodedStar = encodeRfc3986(outputFilename);
      const sendDirectPassthrough = async (targetResult: typeof streamResult) => {
        if (res.headersSent || streamAbortController.signal.aborted) return;
        res.status(targetResult.upstream.status);
        res.setHeader('Content-Type', effectiveContentType || 'video/mp4');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader(
          'Content-Disposition',
          `${expectedDisposition}; filename="${outputFilename}"; filename*=UTF-8''${encodedStar}`
        );
        const passthroughLen = targetResult.upstream.headers.get('content-length');
        if (passthroughLen) res.setHeader('Content-Length', passthroughLen);
        const passthroughRange = targetResult.upstream.headers.get('content-range');
        if (passthroughRange) res.setHeader('Content-Range', passthroughRange);
        res.setHeader(
          'Accept-Ranges',
          targetResult.upstream.headers.get('accept-ranges') || 'bytes'
        );
        if (req.method === 'HEAD' || !targetResult.upstream.body) {
          await targetResult.upstream.body?.cancel().catch(() => undefined);
          res.end();
          return;
        }
        const passthroughStream = Readable.fromWeb(
          targetResult.upstream.body as unknown as NodeWebReadableStream
        );
        activeNodeStream = passthroughStream;
        passthroughStream.on('error', () => {
          if (!res.headersSent) res.status(502).end();
          else res.end();
        });
        passthroughStream.pipe(res);
      };

      if (shouldTranscodeToMp4 && streamResult.upstream.body) {
        const ffmpegBin = resolveFfmpegBin();
        let nodeStream: Readable;
        if (streamResult.upstream.status === 206) {
          await streamResult.upstream.body.cancel().catch(() => undefined);
          const fullAttempt = await openExternalMediaStream(activeSourceUrl, {
            cookieHeader: activeCookieHeader,
            connectTimeoutMs: 35000,
            signal: streamAbortController.signal,
          });
          if (
            fullAttempt.upstream.ok &&
            !isHtmlUpstreamResponse(fullAttempt.contentType) &&
            fullAttempt.upstream.body
          ) {
            nodeStream = Readable.fromWeb(
              fullAttempt.upstream.body as unknown as NodeWebReadableStream
            );
          } else {
            await fullAttempt.upstream.body?.cancel().catch(() => undefined);
            const chunked = await openChunkedExternalMediaReadable(activeSourceUrl, {
              cookieHeader: activeCookieHeader,
              connectTimeoutMs: 35000,
              signal: streamAbortController.signal,
            });
            if (!chunked) {
              res.status(502).json({ error: 'Unable to open video source for transcoding.' });
              return;
            }
            nodeStream = chunked.stream;
          }
        } else {
          nodeStream = Readable.fromWeb(
            streamResult.upstream.body as unknown as NodeWebReadableStream
          );
        }
        activeNodeStream = nodeStream;

        const ffmpeg = spawn(
          ffmpegBin || 'ffmpeg',
          [
            '-hide_banner',
            '-loglevel',
            'error',
            '-fflags',
            '+genpts',
            '-err_detect',
            'ignore_err',
            '-analyzeduration',
            '20M',
            '-probesize',
            '20M',
            '-i',
            'pipe:0',
            '-map',
            '0:v:0',
            '-map',
            '0:a:0?',
            '-vf',
            'scale=trunc(iw/2)*2:trunc(ih/2)*2',
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '24',
            '-pix_fmt',
            'yuv420p',
            '-c:a',
            'aac',
            '-b:a',
            '128k',
            '-ac',
            '2',
            '-movflags',
            'frag_keyframe+empty_moov+default_base_moof',
            '-f',
            'mp4',
            'pipe:1',
          ],
          { stdio: ['pipe', 'pipe', 'ignore'] }
        );
        activeFfmpeg = ffmpeg;

        let sentHeaders = false;
        let fellBackToDirect = false;
        const sendTranscodeHeaders = () => {
          if (sentHeaders || res.headersSent) return;
          sentHeaders = true;
          res.status(200);
          res.setHeader('Content-Type', 'video/mp4');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Cache-Control', 'private, no-store');
          res.setHeader(
            'Content-Disposition',
            `${expectedDisposition}; filename="${outputFilename}"; filename*=UTF-8''${encodedStar}`
          );
        };

        ffmpeg.stdin.on('error', () => {
          // Ignore EPIPE when ffmpeg terminates early after client disconnect
        });
        nodeStream.on('error', () => {
          if (!ffmpeg.killed) ffmpeg.kill('SIGKILL');
          if (!res.headersSent) res.status(502).end();
          else res.end();
        });
        ffmpeg.stdout.once('data', (firstChunk: Buffer) => {
          if (fellBackToDirect) return;
          sendTranscodeHeaders();
          if (!res.writableEnded) res.write(firstChunk);
          ffmpeg.stdout.pipe(res);
        });
        ffmpeg.on('error', (err) => {
          console.warn(`[media/proxy-stream] ffmpeg unavailable (${err.message.slice(0, 120)}); falling back to direct stream`);
          nodeStream.destroy();
          if (!sentHeaders && !res.headersSent && !streamAbortController.signal.aborted) {
            fellBackToDirect = true;
            void openExternalMediaStream(activeSourceUrl, {
              rangeHeader,
              cookieHeader: activeCookieHeader,
              connectTimeoutMs: 35000,
              signal: streamAbortController.signal,
            })
              .then((directResult) => sendDirectPassthrough(directResult))
              .catch(() => {
                if (!res.headersSent) {
                  res.status(502).json({
                    error: 'This video format is not supported directly by your browser. Try Download instead.',
                  });
                }
              });
          } else if (!res.writableEnded) {
            res.end();
          }
        });
        ffmpeg.on('close', (code) => {
          if (fellBackToDirect) return;
          if (!sentHeaders && !res.headersSent && !streamAbortController.signal.aborted) {
            console.warn(`[media/proxy-stream] ffmpeg exited before output (code ${code ?? 'null'})`);
            res.status(502).json({ error: 'Unable to convert this video for browser playback.' });
          } else if (!res.writableEnded) {
            res.end();
          }
        });

        nodeStream.pipe(ffmpeg.stdin);
        return;
      }

      res.status(streamResult.upstream.status);
      res.setHeader('Content-Type', effectiveContentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader(
        'Content-Disposition',
        `${expectedDisposition}; filename="${payload.filename}"; filename*=UTF-8''${encodedStar}`
      );

      const contentLen = streamResult.upstream.headers.get('content-length');
      if (contentLen) res.setHeader('Content-Length', contentLen);
      const contentRange = streamResult.upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      res.setHeader('Accept-Ranges', streamResult.upstream.headers.get('accept-ranges') || 'bytes');

      if (req.method === 'HEAD' || !streamResult.upstream.body) {
        await streamResult.upstream.body?.cancel().catch(() => undefined);
        res.end();
        return;
      }

      const nodeStream = Readable.fromWeb(
        streamResult.upstream.body as unknown as NodeWebReadableStream
      );
      activeNodeStream = nodeStream;
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      nodeStream.pipe(res);
    } catch (err) {
      if (!res.headersSent && !streamAbortController.signal.aborted) {
        const message =
          err instanceof Error
            ? err.message
            : expectedDisposition === 'inline'
            ? 'Video stream failed.'
            : 'Download stream failed.';
        console.warn(`[media/proxy-${expectedDisposition === 'inline' ? 'stream' : 'download'}] error: ${message.slice(0, 180)}`);
        res.status(502).json({ error: message });
      }
    }
  }

  app.get('/api/media/proxy-download', (req: Request, res: Response) => {
    void handleProxiedMediaRequest(req, res, 'attachment');
  });

  app.get('/api/media/proxy-stream', (req: Request, res: Response) => {
    void handleProxiedMediaRequest(req, res, 'inline');
  });

  function resolveServerFfmpegBin(): string {
    const candidates = [
      (process.env.FFMPEG_PATH || '').trim(),
      '/usr/bin/ffmpeg',
      '/usr/local/bin/ffmpeg',
      '/bin/ffmpeg',
    ].filter(Boolean);
    for (const candidate of candidates) {
      try {
        if (fs.existsSync(candidate)) return candidate;
      } catch {
        // Continue checking remaining candidates
      }
    }
    return 'ffmpeg';
  }

  function extractValidatedDriveTarget(req: Request): {
    fileId: string;
    resourceKey: string;
    driveUrl: string;
  } | null {
    const rawParam = typeof req.params.fileIdWithExt === 'string' ? req.params.fileIdWithExt.trim() : '';
    const rawIdQuery = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    const rawUrlQuery = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const rawRkQuery = typeof req.query.resourcekey === 'string' ? req.query.resourcekey.trim() : '';

    let fileId = '';
    let resourceKey = /^[a-zA-Z0-9_-]{4,120}$/.test(rawRkQuery) ? rawRkQuery : '';

    if (rawParam) {
      fileId = rawParam.replace(/\.mp4$/i, '');
    } else if (rawIdQuery) {
      fileId = rawIdQuery.replace(/\.mp4$/i, '');
    } else if (rawUrlQuery) {
      const extracted = extractGoogleDriveFileId(rawUrlQuery);
      if (extracted) {
        fileId = extracted;
        try {
          const parsedRk = new URL(rawUrlQuery).searchParams.get('resourcekey') || '';
          if (!resourceKey && /^[a-zA-Z0-9_-]{4,120}$/.test(parsedRk)) {
            resourceKey = parsedRk;
          }
        } catch {
          // Ignore malformed resourcekey URL
        }
      }
    }

    if (!fileId || !/^[a-zA-Z0-9_-]{10,120}$/.test(fileId)) {
      return null;
    }

    const driveUrl = `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view${
      resourceKey ? `?resourcekey=${encodeURIComponent(resourceKey)}` : ''
    }`;
    return { fileId, resourceKey, driveUrl };
  }

  // Convert any Google Drive file link (especially .mpg/.mpeg) to a permanent playable .mp4 path
  app.post(
    '/api/media/convert-drive-link',
    express.json({ limit: '16kb' }),
    securityShield.bodyInspectionMiddleware,
    async (req: Request, res: Response) => {
      try {
        const authResult = await verifyFirebaseToken(req);
        if (!authResult) {
          res.status(401).json({ error: 'Please log in to convert a Google Drive video link.' });
          return;
        }
        if (authResult.user.signInProvider === 'anonymous') {
          res.status(403).json({ error: 'Please log in with Google or email to convert links.' });
          return;
        }

        const body = (req.body || {}) as { url?: unknown };
        const rawUrl = typeof body.url === 'string' ? body.url.trim() : '';
        if (!rawUrl || rawUrl.length > 1500) {
          res.status(400).json({ error: 'Paste a valid Google Drive video link.' });
          return;
        }
        if (isGoogleDriveFolderUrl(rawUrl)) {
          res.status(400).json({ error: 'That is a Google Drive folder link. Paste a direct video file link.' });
          return;
        }

        const fileId = extractGoogleDriveFileId(rawUrl);
        if (!fileId) {
          res.status(400).json({ error: 'Only Google Drive file links can be converted with this tool.' });
          return;
        }

        let resourceKey = '';
        try {
          const parsedRk = new URL(rawUrl).searchParams.get('resourcekey') || '';
          if (/^[a-zA-Z0-9_-]{4,120}$/.test(parsedRk)) {
            resourceKey = parsedRk;
          }
        } catch {
          resourceKey = '';
        }

        const canonicalDriveUrl = `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view${
          resourceKey ? `?resourcekey=${encodeURIComponent(resourceKey)}` : ''
        }`;
        const resolved = await resolveExternalDownloadTarget(canonicalDriveUrl, 'video', {
          bypassCache: false,
        });

        const mp4Path = `/api/media/drive-mp4/${encodeURIComponent(fileId)}.mp4${
          resourceKey ? `?resourcekey=${encodeURIComponent(resourceKey)}` : ''
        }`;
        const requestBase = resolvePublicOrigin(req);
        const mp4Url = requestBase ? `${requestBase}${mp4Path}` : mp4Path;

        const nonNativeVideoExts = new Set([
          '.mkv',
          '.avi',
          '.wmv',
          '.flv',
          '.f4v',
          '.ts',
          '.m2ts',
          '.mts',
          '.mpg',
          '.mpeg',
          '.m2p',
          '.m2v',
          '.3gp',
          '.3g2',
          '.vob',
          '.asf',
          '.divx',
          '.mov',
        ]);
        const isMpg = Boolean(resolved.isMpg);
        const willTranscodeToMp4 = isMpg || nonNativeVideoExts.has((resolved.ext || '').toLowerCase());

        res.json({
          fileId,
          mp4Path,
          mp4Url,
          originalFilename: resolved.originalFilename || `drive-video${resolved.ext || '.mp4'}`,
          detectedExt: resolved.ext || '.mp4',
          detectedContentType: resolved.contentType || 'video/mp4',
          isMpg,
          willTranscodeToMp4,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to convert Google Drive link.';
        const status =
          message.includes('private') || message.includes('quota')
            ? 502
            : message.includes('folder') || message.includes('Invalid')
            ? 400
            : 502;
        res.status(status).json({ error: message });
      }
    }
  );

  async function handleGoogleDriveMp4Request(req: Request, res: Response): Promise<void> {
    if (isCrossSiteMediaLeech(req)) {
      res.status(403).json({ error: 'Cross-site media streaming is blocked.' });
      return;
    }

    const target = extractValidatedDriveTarget(req);
    if (!target) {
      res.status(400).json({ error: 'Invalid Google Drive video link or file ID.' });
      return;
    }

    const streamAbortController = new AbortController();
    let activeNodeStream: Readable | null = null;
    let activeFfmpeg: ChildProcessByStdio<import('stream').Writable, import('stream').Readable, null> | null = null;
    res.on('close', () => {
      if (!res.writableEnded) {
        streamAbortController.abort();
        activeNodeStream?.destroy();
        if (activeFfmpeg && !activeFfmpeg.killed) {
          activeFfmpeg.kill('SIGKILL');
        }
      }
    });

    const isDownload = req.query.download === '1';
    const disposition: 'attachment' | 'inline' = isDownload ? 'attachment' : 'inline';
    const requestedName = typeof req.query.name === 'string' ? req.query.name.trim() : '';

    try {
      const resolved = await resolveExternalDownloadTarget(target.driveUrl, 'video');
      const outputFilename = sanitizeDownloadFilename(
        requestedName ? replaceVideoExtWithMp4(requestedName) : replaceVideoExtWithMp4(resolved.originalFilename || `wanluomovies-${target.fileId}.mp4`),
        `wanluomovies-${target.fileId}.mp4`,
        '.mp4'
      );
      const encodedStar = encodeRfc3986(outputFilename);

      if (req.method === 'HEAD') {
        res.status(200);
        res.setHeader('Content-Type', 'video/mp4');
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader(
          'Content-Disposition',
          `${disposition}; filename="${outputFilename}"; filename*=UTF-8''${encodedStar}`
        );
        res.end();
        return;
      }

      const nonNativeVideoExts = new Set([
        '.mkv',
        '.avi',
        '.wmv',
        '.flv',
        '.f4v',
        '.ts',
        '.m2ts',
        '.mts',
        '.mpg',
        '.mpeg',
        '.m2p',
        '.m2v',
        '.3gp',
        '.3g2',
        '.vob',
        '.asf',
        '.divx',
        '.mov',
      ]);
      const forceTranscode =
        req.query.transcode === '1' ||
        Boolean(resolved.isMpg) ||
        nonNativeVideoExts.has((resolved.ext || '').toLowerCase());

      const rangeHeader =
        !forceTranscode &&
        typeof req.headers.range === 'string' &&
        /^bytes=\d*-\d*$/i.test(req.headers.range)
          ? req.headers.range
          : undefined;

      let activeSourceUrl = resolved.resolvedUrl;
      let activeCookieHeader = resolved.cookieHeader;

      let streamResult = await openExternalMediaStream(activeSourceUrl, {
        rangeHeader,
        cookieHeader: activeCookieHeader,
        connectTimeoutMs: 35000,
        signal: streamAbortController.signal,
      });

      const needsRefresh =
        streamResult.contentType.includes('text/html') ||
        streamResult.contentType.includes('application/xhtml+xml') ||
        streamResult.upstream.status === 400 ||
        streamResult.upstream.status === 401 ||
        streamResult.upstream.status === 403 ||
        streamResult.upstream.status === 410;

      if (needsRefresh) {
        await streamResult.upstream.body?.cancel().catch(() => undefined);
        const refreshed = await resolveExternalDownloadTarget(target.driveUrl, 'video', {
          bypassCache: true,
        });
        activeSourceUrl = refreshed.resolvedUrl;
        activeCookieHeader = refreshed.cookieHeader;
        streamResult = await openExternalMediaStream(activeSourceUrl, {
          rangeHeader,
          cookieHeader: activeCookieHeader,
          connectTimeoutMs: 35000,
          signal: streamAbortController.signal,
        });
      }

      const startFfmpegTranscode = (sourceNodeStream: Readable) => {
        const ffmpegBin = resolveServerFfmpegBin();
        const ffmpeg = spawn(
          ffmpegBin,
          [
            '-hide_banner',
            '-loglevel',
            'error',
            '-fflags',
            '+genpts',
            '-err_detect',
            'ignore_err',
            '-analyzeduration',
            '20M',
            '-probesize',
            '20M',
            '-i',
            'pipe:0',
            '-map',
            '0:v:0',
            '-map',
            '0:a:0?',
            '-vf',
            'scale=trunc(iw/2)*2:trunc(ih/2)*2',
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '24',
            '-pix_fmt',
            'yuv420p',
            '-c:a',
            'aac',
            '-b:a',
            '128k',
            '-ac',
            '2',
            '-movflags',
            'frag_keyframe+empty_moov+default_base_moof',
            '-f',
            'mp4',
            'pipe:1',
          ],
          { stdio: ['pipe', 'pipe', 'ignore'] }
        );
        activeFfmpeg = ffmpeg;
        activeNodeStream = sourceNodeStream;

        let sentHeaders = false;
        const sendHeaders = () => {
          if (sentHeaders || res.headersSent) return;
          sentHeaders = true;
          res.status(200);
          res.setHeader('Content-Type', 'video/mp4');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Cache-Control', 'private, no-store');
          res.setHeader(
            'Content-Disposition',
            `${disposition}; filename="${outputFilename}"; filename*=UTF-8''${encodedStar}`
          );
        };

        ffmpeg.stdin.on('error', () => undefined);
        sourceNodeStream.on('error', () => {
          if (!ffmpeg.killed) ffmpeg.kill('SIGKILL');
          if (!res.headersSent) res.status(502).end();
          else res.end();
        });
        ffmpeg.stdout.once('data', (firstChunk: Buffer) => {
          sendHeaders();
          if (!res.writableEnded) res.write(firstChunk);
          ffmpeg.stdout.pipe(res);
        });
        ffmpeg.on('error', () => {
          sourceNodeStream.destroy();
          if (!res.headersSent) {
            res.status(502).json({ error: 'Video conversion tool (ffmpeg) is unavailable.' });
          } else if (!res.writableEnded) {
            res.end();
          }
        });
        ffmpeg.on('close', () => {
          if (!sentHeaders && !res.headersSent && !streamAbortController.signal.aborted) {
            res.status(502).json({ error: 'Unable to convert this Google Drive video to MP4.' });
          } else if (!res.writableEnded) {
            res.end();
          }
        });

        sourceNodeStream.pipe(ffmpeg.stdin);
      };

      if (
        streamResult.contentType.includes('text/html') ||
        streamResult.contentType.includes('application/xhtml+xml')
      ) {
        await streamResult.upstream.body?.cancel().catch(() => undefined);
        // Google Drive quota blocks full/open-ended GET requests with HTML while still serving bounded HTTP 206 chunks.
        if (forceTranscode) {
          const chunked = await openChunkedExternalMediaReadable(activeSourceUrl, {
            cookieHeader: activeCookieHeader,
            connectTimeoutMs: 35000,
            signal: streamAbortController.signal,
          });
          if (chunked) {
            startFfmpegTranscode(chunked.stream);
            return;
          }
        } else {
          const openMatch = /^bytes=(\d+)-(\d*)$/i.exec(rangeHeader || '');
          const startByte = openMatch ? Number(openMatch[1]) : 0;
          const requestedEnd = openMatch && openMatch[2] ? Number(openMatch[2]) : null;
          const boundedEnd =
            requestedEnd !== null
              ? Math.min(requestedEnd, startByte + DRIVE_BOUNDED_CHUNK_BYTES - 1)
              : startByte + DRIVE_BOUNDED_CHUNK_BYTES - 1;
          const boundedProbe = await openExternalMediaStream(activeSourceUrl, {
            rangeHeader: `bytes=${startByte}-${boundedEnd}`,
            cookieHeader: activeCookieHeader,
            connectTimeoutMs: 35000,
            signal: streamAbortController.signal,
          }).catch(() => null);
          if (
            boundedProbe &&
            !isHtmlUpstreamResponse(boundedProbe.contentType) &&
            (boundedProbe.upstream.status === 206 || boundedProbe.upstream.ok) &&
            boundedProbe.upstream.body
          ) {
            res.status(boundedProbe.upstream.status);
            res.setHeader(
              'Content-Type',
              boundedProbe.contentType && boundedProbe.contentType.startsWith('video/')
                ? boundedProbe.contentType
                : 'video/mp4'
            );
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Cache-Control', 'private, no-store');
            res.setHeader(
              'Content-Disposition',
              `${disposition}; filename="${outputFilename}"; filename*=UTF-8''${encodedStar}`
            );
            const blen = boundedProbe.upstream.headers.get('content-length');
            if (blen) res.setHeader('Content-Length', blen);
            const brange = boundedProbe.upstream.headers.get('content-range');
            if (brange) res.setHeader('Content-Range', brange);
            res.setHeader('Accept-Ranges', 'bytes');
            const nodeStream = Readable.fromWeb(
              boundedProbe.upstream.body as unknown as NodeWebReadableStream
            );
            activeNodeStream = nodeStream;
            nodeStream.on('error', () => {
              if (!res.headersSent) res.status(502).end();
              else res.end();
            });
            nodeStream.pipe(res);
            return;
          }
          await boundedProbe?.upstream.body?.cancel().catch(() => undefined);
        }
        res.status(502).json({
          error: 'This Google Drive link returned a webpage instead of a video. Make sure it is shared with "Anyone with the link".',
        });
        return;
      }

      if (!streamResult.upstream.ok && streamResult.upstream.status !== 206) {
        const status = streamResult.upstream.status;
        await streamResult.upstream.body?.cancel().catch(() => undefined);
        res.status(status === 404 ? 404 : 502).json({
          error: `Google Drive returned status ${status}.`,
        });
        return;
      }

      if (!streamResult.upstream.body) {
        res.status(502).json({ error: 'Google Drive returned an empty video stream.' });
        return;
      }

      if (forceTranscode) {
        if (streamResult.upstream.status === 206) {
          await streamResult.upstream.body.cancel().catch(() => undefined);
          const fullAttempt = await openExternalMediaStream(activeSourceUrl, {
            cookieHeader: activeCookieHeader,
            connectTimeoutMs: 35000,
            signal: streamAbortController.signal,
          });
          if (
            fullAttempt.upstream.ok &&
            !isHtmlUpstreamResponse(fullAttempt.contentType) &&
            fullAttempt.upstream.body
          ) {
            const nodeStream = Readable.fromWeb(
              fullAttempt.upstream.body as unknown as NodeWebReadableStream
            );
            startFfmpegTranscode(nodeStream);
            return;
          }
          await fullAttempt.upstream.body?.cancel().catch(() => undefined);
          const chunked = await openChunkedExternalMediaReadable(activeSourceUrl, {
            cookieHeader: activeCookieHeader,
            connectTimeoutMs: 35000,
            signal: streamAbortController.signal,
          });
          if (!chunked) {
            res.status(502).json({ error: 'Unable to open Google Drive video for MP4 conversion.' });
            return;
          }
          startFfmpegTranscode(chunked.stream);
          return;
        }
        const nodeStream = Readable.fromWeb(
          streamResult.upstream.body as unknown as NodeWebReadableStream
        );
        startFfmpegTranscode(nodeStream);
        return;
      }

      // Direct passthrough with byte-range seeking for native MP4/WebM Google Drive files
      res.status(streamResult.upstream.status);
      res.setHeader(
        'Content-Type',
        streamResult.contentType && streamResult.contentType.startsWith('video/')
          ? streamResult.contentType
          : 'video/mp4'
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader(
        'Content-Disposition',
        `${disposition}; filename="${outputFilename}"; filename*=UTF-8''${encodedStar}`
      );
      const len = streamResult.upstream.headers.get('content-length');
      if (len) res.setHeader('Content-Length', len);
      const range = streamResult.upstream.headers.get('content-range');
      if (range) res.setHeader('Content-Range', range);
      res.setHeader('Accept-Ranges', streamResult.upstream.headers.get('accept-ranges') || 'bytes');

      const nodeStream = Readable.fromWeb(
        streamResult.upstream.body as unknown as NodeWebReadableStream
      );
      activeNodeStream = nodeStream;
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      nodeStream.pipe(res);
    } catch (err) {
      if (!res.headersSent && !streamAbortController.signal.aborted) {
        const message = err instanceof Error ? err.message : 'Unable to play Google Drive MP4 stream.';
        res.status(502).json({ error: message });
      }
    }
  }

  app.get('/api/media/drive-mp4/:fileIdWithExt', (req: Request, res: Response) => {
    void handleGoogleDriveMp4Request(req, res);
  });

  app.get('/api/media/drive-mp4', (req: Request, res: Response) => {
    void handleGoogleDriveMp4Request(req, res);
  });

  interface ChunkUploadHeaders {
    uploadId: string;
    chunkIndex: number;
    totalChunks: number;
    totalSize: number;
  }

  function parseChunkUploadHeaders(
    req: Request,
    maxBytes: number,
    mediaKind: string,
    isR2Proxy = false
  ): { chunkMeta: ChunkUploadHeaders | null; error?: { status: number; message: string } } {
    const rawUploadId = String(req.headers['x-upload-id'] || '').trim();
    if (!rawUploadId) {
      return { chunkMeta: null };
    }
    if (!/^[a-zA-Z0-9_-]{8,64}$/.test(rawUploadId)) {
      return { chunkMeta: null, error: { status: 400, message: 'Invalid chunk upload session ID.' } };
    }
    const chunkIndex = Number(req.headers['x-chunk-index']);
    const totalChunks = Number(req.headers['x-total-chunks']);
    const totalSize = Number(req.headers['x-total-size']);
    if (
      !Number.isInteger(totalChunks) ||
      totalChunks < 1 ||
      totalChunks > 1000 ||
      !Number.isInteger(chunkIndex) ||
      chunkIndex < 0 ||
      chunkIndex >= totalChunks ||
      !Number.isInteger(totalSize) ||
      totalSize < 1
    ) {
      return { chunkMeta: null, error: { status: 400, message: 'Invalid chunk upload metadata.' } };
    }
    if (totalSize > maxBytes) {
      return {
        chunkMeta: null,
        error: {
          status: 413,
          message:
            mediaKind === 'video'
              ? isR2Proxy
                ? 'Video exceeds the 250 MB proxy upload limit. Enable CORS on your R2 bucket for direct multi-gigabyte uploads.'
                : 'Video exceeds the 500 MB server upload limit.'
              : mediaKind === 'audio'
              ? 'Audio file exceeds the 100 MB upload limit.'
              : 'Image exceeds the 15 MB upload limit.',
        },
      };
    }
    return {
      chunkMeta: {
        uploadId: rawUploadId,
        chunkIndex,
        totalChunks,
        totalSize,
      },
    };
  }

  function cleanupExpiredChunkDirs(rootDir: string) {
    const cutoff = Date.now() - 2 * 60 * 60 * 1000;
    void fs.promises
      .readdir(rootDir, { withFileTypes: true })
      .then(async (entries) => {
        for (const entry of entries) {
          if (!entry.isDirectory()) continue;
          const full = path.resolve(rootDir, entry.name);
          if (!full.startsWith(rootDir + path.sep)) continue;
          const st = await fs.promises.stat(full).catch(() => null);
          if (st && st.mtimeMs < cutoff) {
            await fs.promises.rm(full, { recursive: true, force: true }).catch(() => undefined);
          }
        }
      })
      .catch(() => undefined);
  }

  function resolveScopedChunkDir(
    rootDir: string,
    uid: string,
    scope: string,
    uploadId: string
  ): string | null {
    const scopeHash = crypto
      .createHash('sha256')
      .update(`${uid}:${scope}:${uploadId}`)
      .digest('hex')
      .slice(0, 32);
    const dir = path.resolve(rootDir, scopeHash);
    if (!dir.startsWith(rootDir + path.sep)) return null;
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  function streamRequestToFile(
    req: Request,
    destPath: string,
    maxBytes: number
  ): Promise<{ bytes: number }> {
    return new Promise((resolve, reject) => {
      const writeStream = fs.createWriteStream(destPath);
      let totalBytes = 0;
      let settled = false;

      const fail = (err: Error & { status?: number }) => {
        if (settled) return;
        settled = true;
        writeStream.destroy();
        fs.unlink(destPath, () => undefined);
        reject(err);
      };

      req.on('data', (chunk: Buffer) => {
        if (settled) return;
        totalBytes += chunk.length;
        if (totalBytes > maxBytes) {
          req.destroy();
          const err = new Error('Chunk exceeds upload limit.') as Error & { status?: number };
          err.status = 413;
          fail(err);
          return;
        }
        if (!writeStream.write(chunk)) {
          req.pause();
        }
      });

      writeStream.on('drain', () => {
        if (!settled) req.resume();
      });

      req.on('aborted', () => {
        const err = new Error('Upload request was aborted.') as Error & { status?: number };
        err.status = 499;
        fail(err);
      });

      req.on('error', (reqErr) => {
        const err = new Error(reqErr?.message || 'Upload stream error.') as Error & { status?: number };
        err.status = 400;
        fail(err);
      });

      req.on('end', () => {
        if (!settled) writeStream.end();
      });

      writeStream.on('finish', () => {
        if (settled) return;
        settled = true;
        resolve({ bytes: totalBytes });
      });

      writeStream.on('error', () => {
        const err = new Error('Failed to write upload chunk.') as Error & { status?: number };
        err.status = 500;
        fail(err);
      });

      req.resume();
    });
  }

  async function concatenateChunkPartsToFile(
    stageDir: string,
    totalChunks: number,
    expectedTotalSize: number,
    destPath: string
  ): Promise<number> {
    let totalWritten = 0;
    const partPaths: string[] = [];
    for (let i = 0; i < totalChunks; i += 1) {
      const partPath = path.resolve(stageDir, `part-${i}.bin`);
      if (!partPath.startsWith(stageDir + path.sep) || !fs.existsSync(partPath)) {
        throw new Error('Missing upload chunk; please retry the upload.');
      }
      const stat = await fs.promises.stat(partPath);
      totalWritten += stat.size;
      partPaths.push(partPath);
    }
    if (totalWritten !== expectedTotalSize || totalWritten <= 0) {
      throw new Error('Uploaded chunks do not match expected file size; please retry.');
    }

    const outStream = fs.createWriteStream(destPath);
    try {
      for (const partPath of partPaths) {
        await new Promise<void>((resolve, reject) => {
          const inStream = fs.createReadStream(partPath);
          inStream.on('error', reject);
          outStream.on('error', reject);
          inStream.on('data', (chunk) => {
            if (!outStream.write(chunk)) {
              inStream.pause();
              outStream.once('drain', () => inStream.resume());
            }
          });
          inStream.on('end', () => resolve());
        });
      }
      await new Promise<void>((resolve, reject) => {
        outStream.on('error', reject);
        outStream.end(() => resolve());
      });
      return totalWritten;
    } catch (err) {
      outStream.destroy();
      fs.unlink(destPath, () => undefined);
      throw err;
    }
  }

  async function readChunkPartsBuffer(
    stageDir: string,
    totalChunks: number,
    expectedTotalSize: number
  ): Promise<Buffer> {
    const buffers: Buffer[] = [];
    let totalSize = 0;
    for (let i = 0; i < totalChunks; i += 1) {
      const partPath = path.resolve(stageDir, `part-${i}.bin`);
      if (!partPath.startsWith(stageDir + path.sep) || !fs.existsSync(partPath)) {
        throw new Error('Missing upload chunk; please retry the upload.');
      }
      const partBuf = await fs.promises.readFile(partPath);
      totalSize += partBuf.length;
      buffers.push(partBuf);
    }
    if (totalSize !== expectedTotalSize || totalSize <= 0) {
      throw new Error('Uploaded chunks do not match expected file size; please retry.');
    }
    return Buffer.concat(buffers);
  }

  async function handleLocalServerUpload(
    req: Request,
    res: Response,
    options: { allowMusicUser: boolean }
  ) {
    try {
      req.pause();
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required to upload media.' });
        return;
      }

      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        if (!options.allowMusicUser) {
          res.status(403).json({ error: 'Admin access is required to upload files.' });
          return;
        }
        const hasMusicPass = await hasActiveMusicUploadPass(authResult.user.uid, authResult.idToken);
        if (!hasMusicPass) {
          res.status(403).json({ error: 'An active music upload pass is required to upload songs.' });
          return;
        }
      }

      const mediaKind = String(req.headers['x-media-kind'] || (options.allowMusicUser ? 'audio' : 'video')).toLowerCase();
      if (options.allowMusicUser) {
        if (mediaKind !== 'audio' && mediaKind !== 'image') {
          res.status(400).json({ error: 'Music uploads only support audio files and artwork images.' });
          return;
        }
      } else if (mediaKind !== 'video' && mediaKind !== 'image' && mediaKind !== 'audio') {
        res.status(400).json({ error: 'Media kind must be video, audio, or image.' });
        return;
      }

      const rawHeaderFilename = String(req.headers['x-file-name'] || 'upload').trim();
      let rawFilename = rawHeaderFilename;
      if (req.headers['x-file-name-encoded'] === '1') {
        try {
          rawFilename = decodeURIComponent(rawHeaderFilename);
        } catch {
          rawFilename = rawHeaderFilename;
        }
      }
      let ext = resolveUploadExtension(rawFilename, req.headers['content-type'], mediaKind);
      const rawContentType = String(req.headers['content-type'] || '').toLowerCase().split(';')[0].trim();
      if (mediaKind === 'image' && (!ext || !ALLOWED_IMAGE_EXTS.has(ext))) {
        if (rawContentType.startsWith('image/') || rawContentType === 'application/octet-stream' || !rawContentType) {
          ext = ext && /^[.][a-z0-9]{1,8}$/i.test(ext) ? ext : '.img';
        }
      }
      const allowedExts =
        mediaKind === 'video'
          ? ALLOWED_VIDEO_EXTS
          : mediaKind === 'audio'
          ? ALLOWED_AUDIO_EXTS
          : ALLOWED_IMAGE_EXTS;
      const maxBytes =
        mediaKind === 'video'
          ? MAX_VIDEO_BYTES
          : mediaKind === 'audio'
          ? MAX_AUDIO_BYTES
          : MAX_IMAGE_BYTES;

      if (mediaKind !== 'image' && !allowedExts.has(ext)) {
        res.status(400).json({
          error:
            mediaKind === 'video'
              ? 'Unsupported video format. Use MP4, WebM, MOV, M4V, or OGG.'
              : 'Unsupported audio format. Use MP3, WAV, AAC, M4A, OGG, or FLAC.',
        });
        return;
      }
      if (mediaKind === 'image' && !ext) {
        ext = '.img';
      }

      const { chunkMeta, error: chunkHeaderError } = parseChunkUploadHeaders(req, maxBytes, mediaKind, false);
      if (chunkHeaderError) {
        res.status(chunkHeaderError.status).json({ error: chunkHeaderError.message });
        return;
      }

      const fileToken = `${mediaKind}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
      const uniqueName = `${fileToken}${ext}`;
      const tempPath = path.resolve(UPLOADS_DIR, `.tmp-${uniqueName}`);
      const finalPath = path.resolve(UPLOADS_DIR, uniqueName);
      if (
        !tempPath.startsWith(UPLOADS_DIR + path.sep) ||
        !finalPath.startsWith(UPLOADS_DIR + path.sep)
      ) {
        res.status(400).json({ error: 'Invalid upload path.' });
        return;
      }

      const finalizeUploadedTempFile = async (writtenBytes: number) => {
        if (mediaKind === 'image') {
          const normalized = await normalizeUploadedImageFileOnServer(tempPath, ext);
          const outName = `${fileToken}${normalized.ext}`;
          const outPath = path.resolve(UPLOADS_DIR, outName);
          if (!outPath.startsWith(UPLOADS_DIR + path.sep)) {
            await fs.promises.unlink(normalized.path).catch(() => undefined);
            throw new Error('Invalid finalized upload path.');
          }
          await fs.promises.rename(normalized.path, outPath);
          return {
            url: `/uploads/${outName}`,
            filename: outName,
            size: normalized.size,
          };
        }
        if (mediaKind === 'video') {
          const mpgExts = new Set(['.mpg', '.mpeg', '.m2p', '.m2v', '.vob']);
          let shouldConvertUpload = mpgExts.has(ext.toLowerCase());
          if (!shouldConvertUpload) {
            try {
              const fh = await fs.promises.open(tempPath, 'r');
              try {
                const headBuf = Buffer.alloc(512);
                const { bytesRead } = await fh.read(headBuf, 0, 512, 0);
                shouldConvertUpload = isMpegMagicBytes(headBuf.subarray(0, bytesRead));
              } finally {
                await fh.close();
              }
            } catch {
              // Ignore sniff error and proceed with normal finalize
            }
          }
          if (shouldConvertUpload) {
            const mp4Name = `${fileToken}.mp4`;
            const mp4Path = path.resolve(UPLOADS_DIR, mp4Name);
            if (!mp4Path.startsWith(UPLOADS_DIR + path.sep)) {
              await fs.promises.unlink(tempPath).catch(() => undefined);
              throw new Error('Invalid finalized upload path.');
            }
            const ffmpegBin = resolveServerFfmpegBin();
            await execFileAsync(
              ffmpegBin,
              [
                '-y',
                '-hide_banner',
                '-loglevel',
                'error',
                '-fflags',
                '+genpts',
                '-err_detect',
                'ignore_err',
                '-i',
                tempPath,
                '-map',
                '0:v:0',
                '-map',
                '0:a:0?',
                '-vf',
                'scale=trunc(iw/2)*2:trunc(ih/2)*2',
                '-c:v',
                'libx264',
                '-preset',
                'veryfast',
                '-crf',
                '23',
                '-pix_fmt',
                'yuv420p',
                '-c:a',
                'aac',
                '-b:a',
                '128k',
                '-ac',
                '2',
                '-movflags',
                '+faststart',
                mp4Path,
              ],
              { timeout: 10 * 60 * 1000 }
            );
            await fs.promises.unlink(tempPath).catch(() => undefined);
            const stat = await fs.promises.stat(mp4Path);
            return {
              url: `/uploads/${mp4Name}`,
              filename: mp4Name,
              size: stat.size,
              convertedToMp4: true,
            };
          }
        }
        await fs.promises.rename(tempPath, finalPath);
        return {
          url: `/uploads/${uniqueName}`,
          filename: uniqueName,
          size: writtenBytes,
        };
      };

      if (chunkMeta) {
        if (chunkMeta.chunkIndex === 0) cleanupExpiredChunkDirs(CHUNK_STAGING_ROOT);
        const stageDir = resolveScopedChunkDir(
          CHUNK_STAGING_ROOT,
          authResult.user.uid,
          options.allowMusicUser ? 'music' : 'admin',
          chunkMeta.uploadId
        );
        if (!stageDir) {
          res.status(400).json({ error: 'Invalid chunk staging path.' });
          return;
        }

        const chunkTmp = path.resolve(
          stageDir,
          `.tmp-${chunkMeta.chunkIndex}-${crypto.randomBytes(4).toString('hex')}`
        );
        const partPath = path.resolve(stageDir, `part-${chunkMeta.chunkIndex}.bin`);
        const { bytes: chunkBytes } = await streamRequestToFile(req, chunkTmp, MAX_SINGLE_CHUNK_BYTES);
        if (chunkBytes <= 0) {
          fs.unlink(chunkTmp, () => undefined);
          res.status(400).json({ error: 'Uploaded chunk was empty.' });
          return;
        }
        await fs.promises.rename(chunkTmp, partPath);

        if (chunkMeta.chunkIndex < chunkMeta.totalChunks - 1) {
          res.json({
            chunked: true,
            partial: true,
            chunkIndex: chunkMeta.chunkIndex,
            receivedBytes: chunkBytes,
          });
          return;
        }

        try {
          const assembledSize = await concatenateChunkPartsToFile(
            stageDir,
            chunkMeta.totalChunks,
            chunkMeta.totalSize,
            tempPath
          );
          await fs.promises.rm(stageDir, { recursive: true, force: true }).catch(() => undefined);
          const result = await finalizeUploadedTempFile(assembledSize);
          res.json(result);
          return;
        } catch (assembleErr) {
          await fs.promises.rm(stageDir, { recursive: true, force: true }).catch(() => undefined);
          fs.unlink(tempPath, () => undefined);
          const message =
            assembleErr instanceof Error ? assembleErr.message : 'Failed to assemble uploaded chunks.';
          res.status(400).json({ error: message });
          return;
        }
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
                  ? 'Video exceeds the 500 MB server upload limit.'
                  : mediaKind === 'audio'
                  ? 'Audio file exceeds the 100 MB upload limit.'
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

      req.on('error', () => {
        aborted = true;
        writeStream.destroy();
        cleanupTemp();
      });

      req.on('end', () => {
        if (aborted) return;
        writeStream.end();
      });

      req.resume();

      writeStream.on('finish', () => {
        if (aborted) return;
        if (totalBytes === 0) {
          cleanupTemp();
          if (!res.headersSent) {
            res.status(400).json({ error: 'Uploaded file was empty.' });
          }
          return;
        }
        void finalizeUploadedTempFile(totalBytes)
          .then((result) => {
            if (!res.headersSent) {
              res.json(result);
            }
          })
          .catch((finalizeErr) => {
            cleanupTemp();
            if (!res.headersSent) {
              const message =
                finalizeErr instanceof Error
                  ? finalizeErr.message
                  : 'Failed to finalize uploaded file.';
              res.status(400).json({ error: message });
            }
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
        const status =
          typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
            ? (err as { status: number }).status
            : 500;
        const message = err instanceof Error ? err.message : 'Upload failed.';
        res.status(status === 499 ? 400 : status).json({ error: message });
      }
    }
  }

  app.post('/api/admin/upload', async (req: Request, res: Response) => {
    await handleLocalServerUpload(req, res, { allowMusicUser: false });
  });

  app.post('/api/music/upload', async (req: Request, res: Response) => {
    await handleLocalServerUpload(req, res, { allowMusicUser: true });
  });

  app.get('/api/admin/storage', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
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
        const isAudio = entry.name.startsWith('audio-') || (ALLOWED_AUDIO_EXTS.has(ext) && !ALLOWED_VIDEO_EXTS.has(ext));
        const isVideo = !isAudio && ALLOWED_VIDEO_EXTS.has(ext);
        const isImage = ALLOWED_IMAGE_EXTS.has(ext);
        if (!isVideo && !isAudio && !isImage) continue;

        const fullPath = path.resolve(UPLOADS_DIR, entry.name);
        if (!fullPath.startsWith(UPLOADS_DIR + path.sep)) continue;
        const stat = await fs.promises.stat(fullPath);

        const kind: 'video' | 'image' | 'audio' = isAudio ? 'audio' : isVideo ? 'video' : 'image';

        files.push({
          id: `server-${entry.name.replace(/[^a-zA-Z0-9_-]+/g, '-')}`,
          name: entry.name,
          path: `/uploads/${entry.name}`,
          url: `/uploads/${entry.name}`,
          kind,
          contentType: inferContentTypeFromExt(ext, kind),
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
      const authResult = await verifyFirebaseToken(req);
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
    const rawKeyCandidate = String(req.params[0] || '');
    const extCandidate = path.extname(rawKeyCandidate).toLowerCase();
    const isMediaStreamOrAudio =
      Boolean(extCandidate) &&
      (ALLOWED_VIDEO_EXTS.has(extCandidate) || ALLOWED_AUDIO_EXTS.has(extCandidate));
    if (isMediaStreamOrAudio && isCrossSiteMediaLeech(req)) {
      res.status(403).json({ error: 'Cross-site media streaming is blocked.' });
      return;
    }

    const r2AbortController = new AbortController();
    let activeNodeStream: Readable | null = null;
    res.on('close', () => {
      if (!res.writableEnded) {
        r2AbortController.abort();
        activeNodeStream?.destroy();
      }
    });

    try {
      const config = getR2Config();
      if (!config) {
        res.status(503).json({ error: 'Cloudflare R2 storage is not configured.' });
        return;
      }

      const rawKey = decodeURIComponent(rawKeyCandidate);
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

      const connectTimer = setTimeout(() => r2AbortController.abort(), 25000);
      let upstream: globalThis.Response;
      try {
        upstream = await fetch(signed.url, {
          headers: signed.headers,
          signal: r2AbortController.signal,
        });
      } finally {
        clearTimeout(connectTimer);
      }
      if (!upstream.ok && upstream.status !== 206) {
        await upstream.body?.cancel().catch(() => undefined);
        res.status(upstream.status === 404 ? 404 : 502).json({
          error: upstream.status === 404 ? 'Media object not found in R2.' : 'Failed to stream R2 object.',
        });
        return;
      }

      res.status(upstream.status);
      const ext = path.extname(objectKey).toLowerCase();
      res.setHeader(
        'Content-Type',
        normalizeMediaContentType(upstream.headers.get('content-type'), ext)
      );
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const contentLen = upstream.headers.get('content-length');
      if (contentLen) res.setHeader('Content-Length', contentLen);
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=604800');

      if (req.query.download === '1') {
        const fallbackName = path.basename(objectKey);
        const downloadName = sanitizeDownloadFilename(String(req.query.name || ''), fallbackName, ext);
        const encodedStar = encodeRfc3986(downloadName);
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${downloadName}"; filename*=UTF-8''${encodedStar}`
        );
      }

      if (req.method === 'HEAD' || !upstream.body) {
        await upstream.body?.cancel().catch(() => undefined);
        res.end();
        return;
      }

      const nodeStream = Readable.fromWeb(upstream.body as unknown as NodeWebReadableStream);
      activeNodeStream = nodeStream;
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      nodeStream.pipe(res);
    } catch (err) {
      if (!res.headersSent && !r2AbortController.signal.aborted) {
        const message = err instanceof Error ? err.message : 'R2 stream failed.';
        res.status(500).json({ error: message });
      }
    }
  });

  // SSRF-safe external poster proxy for hotlink-protected image hosts
  app.get('/api/media/poster-proxy', async (req: Request, res: Response) => {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl || rawUrl.length > 1500) {
      res.status(400).json({ error: 'Missing or invalid poster URL.' });
      return;
    }

    try {
      if (isGoogleDriveFolderUrl(rawUrl)) {
        res.status(400).json({
          error:
            'This is a Google Drive folder link. Open the poster image file itself, set sharing to "Anyone with the link", and copy the file link.',
        });
        return;
      }

      const driveFileId = extractGoogleDriveFileId(rawUrl);
      if (driveFileId) {
        const driveImage = await fetchGoogleDriveImage(driveFileId, 5500);
        res.setHeader('Content-Type', driveImage.detectedMime);
        res.setHeader('Content-Length', String(driveImage.buffer.length));
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.send(driveImage.buffer);
        return;
      }

      const fetched = await fetchExternalSafe(rawUrl, {
        accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        maxBytes: MAX_IMAGE_BYTES,
        timeoutMs: 9000,
      });

      if (!fetched.ok) {
        res.status(fetched.status === 404 ? 404 : 502).json({
          error: `External poster returned status ${fetched.status}.`,
        });
        return;
      }

      const detectedMime = detectImageContentType(fetched.buffer, fetched.contentType);
      if (!detectedMime) {
        res.status(415).json({ error: 'URL did not return a supported image format.' });
        return;
      }

      res.setHeader('Content-Type', detectedMime);
      res.setHeader('Content-Length', String(fetched.buffer.length));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(fetched.buffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to fetch external poster.';
      const status =
        message.includes('not allowed') || message.includes('Invalid') || message.includes('resolve')
          ? 400
          : 502;
      res.status(status).json({ error: message });
    }
  });

  // CORS-safe raw binary upload proxy to Cloudflare R2
  async function handleR2RawUpload(
    req: Request,
    res: Response,
    options: { allowMusicUser: boolean }
  ) {
    try {
      req.pause();
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required to upload media to R2.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        if (!options.allowMusicUser) {
          res.status(403).json({ error: 'Admin access is required to upload files to R2.' });
          return;
        }
        const hasMusicPass = await hasActiveMusicUploadPass(authResult.user.uid, authResult.idToken);
        if (!hasMusicPass) {
          res.status(403).json({ error: 'An active music upload pass is required to upload songs.' });
          return;
        }
      }

      const config = getR2Config();
      if (!config) {
        res.status(503).json({
          error:
            'Cloudflare R2 is not configured. Add R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME in Settings -> Secrets.',
        });
        return;
      }

      const mediaKind = String(req.headers['x-media-kind'] || (options.allowMusicUser ? 'audio' : 'video')).toLowerCase();
      if (options.allowMusicUser) {
        if (mediaKind !== 'audio' && mediaKind !== 'image') {
          res.status(400).json({ error: 'Music uploads only support audio files and artwork images.' });
          return;
        }
      } else if (mediaKind !== 'video' && mediaKind !== 'image' && mediaKind !== 'audio') {
        res.status(400).json({ error: 'Media kind must be video, audio, or image.' });
        return;
      }

      const rawHeaderFilename = String(req.headers['x-file-name'] || 'upload').trim();
      let rawFilename = rawHeaderFilename;
      if (req.headers['x-file-name-encoded'] === '1') {
        try {
          rawFilename = decodeURIComponent(rawHeaderFilename);
        } catch {
          rawFilename = rawHeaderFilename;
        }
      }
      let ext = resolveUploadExtension(rawFilename, req.headers['content-type'], mediaKind);
      const rawR2ContentType = String(req.headers['content-type'] || '').toLowerCase().split(';')[0].trim();
      if (mediaKind === 'image' && (!ext || !ALLOWED_IMAGE_EXTS.has(ext))) {
        if (rawR2ContentType.startsWith('image/') || rawR2ContentType === 'application/octet-stream' || !rawR2ContentType) {
          ext = ext && /^[.][a-z0-9]{1,8}$/i.test(ext) ? ext : '.img';
        }
      }
      const allowedExts =
        mediaKind === 'video'
          ? ALLOWED_VIDEO_EXTS
          : mediaKind === 'audio'
          ? ALLOWED_AUDIO_EXTS
          : ALLOWED_IMAGE_EXTS;
      const maxBytes =
        mediaKind === 'video'
          ? MAX_R2_PROXY_VIDEO_BYTES
          : mediaKind === 'audio'
          ? MAX_AUDIO_BYTES
          : MAX_IMAGE_BYTES;

      if (mediaKind !== 'image' && !allowedExts.has(ext)) {
        res.status(400).json({
          error:
            mediaKind === 'video'
              ? 'Unsupported video format. Use MP4, WebM, MOV, M4V, or OGG.'
              : 'Unsupported audio format. Use MP3, WAV, AAC, M4A, OGG, or FLAC.',
        });
        return;
      }
      if (mediaKind === 'image' && !ext) {
        ext = '.img';
      }

      const { chunkMeta, error: chunkHeaderError } = parseChunkUploadHeaders(req, maxBytes, mediaKind, true);
      if (chunkHeaderError) {
        res.status(chunkHeaderError.status).json({ error: chunkHeaderError.message });
        return;
      }

      const requestedKey = String(req.headers['x-r2-key'] || '').trim();
      const folder =
        mediaKind === 'video'
          ? 'media/videos'
          : mediaKind === 'audio'
          ? 'media/audio'
          : 'media/posters';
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

      const uploadNormalizedBufferToR2 = async (rawBuf: Buffer, rawContentTypeHeader: unknown) => {
        const typedKind = mediaKind as 'video' | 'image' | 'audio';
        let finalBuf = rawBuf;
        let finalExt = ext;
        let contentType = normalizeMediaContentType(rawContentTypeHeader, ext, typedKind);
        let targetKey = objectKey;

        if (typedKind === 'image') {
          const normalized = await normalizeImageBufferForUpload(rawBuf, ext, contentType);
          finalBuf = normalized.buffer;
          finalExt = normalized.ext;
          contentType = normalized.contentType;
          if (finalExt !== ext) {
            targetKey = targetKey.replace(/\.[^/.]+$/, '') + finalExt;
          }
        }

        const payloadHash = sha256Hex(finalBuf);
        const signed = buildR2SignedHeaders({
          config,
          method: 'PUT',
          objectKey: targetKey,
          payloadHash,
          extraHeaders: {
            'content-type': contentType,
          },
        });

        const r2Res = await fetch(signed.url, {
          method: 'PUT',
          headers: signed.headers,
          body: new Uint8Array(finalBuf),
        });

        if (!r2Res.ok) {
          const errText = await r2Res.text().catch(() => '');
          res.status(502).json({
            error: `Cloudflare R2 upload failed (${r2Res.status})${errText ? `: ${errText.slice(0, 140)}` : ''}`,
          });
          return;
        }

        res.json({
          url: resolveR2AssetUrl(config, targetKey),
          key: targetKey,
          size: finalBuf.length,
          contentType,
        });
      };

      if (chunkMeta) {
        if (chunkMeta.chunkIndex === 0) cleanupExpiredChunkDirs(R2_CHUNK_STAGING_ROOT);
        const stageDir = resolveScopedChunkDir(
          R2_CHUNK_STAGING_ROOT,
          authResult.user.uid,
          options.allowMusicUser ? 'music-r2' : 'admin-r2',
          chunkMeta.uploadId
        );
        if (!stageDir) {
          res.status(400).json({ error: 'Invalid R2 chunk staging path.' });
          return;
        }

        const chunkTmp = path.resolve(
          stageDir,
          `.tmp-${chunkMeta.chunkIndex}-${crypto.randomBytes(4).toString('hex')}`
        );
        const partPath = path.resolve(stageDir, `part-${chunkMeta.chunkIndex}.bin`);
        const { bytes: chunkBytes } = await streamRequestToFile(req, chunkTmp, MAX_SINGLE_CHUNK_BYTES);
        if (chunkBytes <= 0) {
          fs.unlink(chunkTmp, () => undefined);
          res.status(400).json({ error: 'Uploaded R2 chunk was empty.' });
          return;
        }
        await fs.promises.rename(chunkTmp, partPath);

        if (chunkMeta.chunkIndex < chunkMeta.totalChunks - 1) {
          res.json({
            chunked: true,
            partial: true,
            chunkIndex: chunkMeta.chunkIndex,
            receivedBytes: chunkBytes,
          });
          return;
        }

        try {
          const bodyBuffer = await readChunkPartsBuffer(
            stageDir,
            chunkMeta.totalChunks,
            chunkMeta.totalSize
          );
          await fs.promises.rm(stageDir, { recursive: true, force: true }).catch(() => undefined);
          await uploadNormalizedBufferToR2(bodyBuffer, req.headers['content-type']);
          return;
        } catch (assembleErr) {
          await fs.promises.rm(stageDir, { recursive: true, force: true }).catch(() => undefined);
          const message =
            assembleErr instanceof Error ? assembleErr.message : 'R2 chunk assembly failed.';
          res.status(400).json({ error: message });
          return;
        }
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
                  : mediaKind === 'audio'
                  ? 'Audio file exceeds the 100 MB proxy upload limit.'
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

      req.on('error', () => {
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
          await uploadNormalizedBufferToR2(bodyBuffer, req.headers['content-type']);
        } catch (err) {
          if (!res.headersSent) {
            const message = err instanceof Error ? err.message : 'R2 upload failed.';
            res.status(500).json({ error: message });
          }
        }
      });

      req.resume();
    } catch (err) {
      if (!res.headersSent) {
        const status =
          typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
            ? (err as { status: number }).status
            : 500;
        const message = err instanceof Error ? err.message : 'R2 upload failed.';
        res.status(status === 499 ? 400 : status).json({ error: message });
      }
    }
  }

  app.post('/api/admin/r2/upload', async (req: Request, res: Response) => {
    await handleR2RawUpload(req, res, { allowMusicUser: false });
  });

  app.post('/api/music/r2/upload', async (req: Request, res: Response) => {
    await handleR2RawUpload(req, res, { allowMusicUser: true });
  });

  app.post(
    '/api/pesajet/webhook',
    express.raw({ type: ['application/json', 'application/*+json', 'text/plain'], limit: '128kb' }),
    async (req: Request, res: Response) => {
      try {
        const rawBody = Buffer.isBuffer(req.body)
          ? req.body
          : Buffer.from(typeof req.body === 'string' ? req.body : '');
        if (rawBody.length === 0) {
          res.status(400).json({ error: 'Empty webhook payload.' });
          return;
        }

        let storeCreds: PaymentGatewayCredentials | null = null;
        try {
          const gwStore = await readGatewayStore();
          storeCreds = gwStore.credentials.pesajet || null;
        } catch {
          storeCreds = null;
        }
        const envCreds = getPesajetEnvCredentials();
        const webhookSecret = (
          storeCreds?.webhookSecret ||
          envCreds?.webhookSecret ||
          process.env.PESAJET_WEBHOOK_SECRET ||
          ''
        ).trim();

        const sigHeader =
          req.get('x-pesajet-signature') ||
          req.get('pesajet-signature') ||
          req.get('x-pesajet-hmac-sha256') ||
          req.get('x-webhook-signature') ||
          req.get('x-hub-signature-256') ||
          req.get('x-signature') ||
          req.get('signature') ||
          '';
        const tsHeader =
          req.get('x-pesajet-timestamp') ||
          req.get('x-webhook-timestamp') ||
          req.get('x-timestamp') ||
          '';

        if (!webhookSecret) {
          recordPesajetWebhookDiag({
            receivedAtMs: Date.now(),
            accepted: false,
            httpStatus: 401,
            eventType: 'UNKNOWN',
            status: 'REJECTED',
            maskedRef: '—',
            reason: 'Webhook secret is not configured (set PESAJET_WEBHOOK_SECRET or save it in PesaJet settings).',
          });
          res.status(401).json({ error: 'Webhook signing secret is not configured.' });
          return;
        }

        if (!verifyPesajetWebhookSignature(rawBody, sigHeader, webhookSecret, tsHeader)) {
          const presentSigHeaders = [
            'x-pesajet-signature',
            'pesajet-signature',
            'x-pesajet-hmac-sha256',
            'x-webhook-signature',
            'x-hub-signature-256',
            'x-signature',
            'signature',
            'x-pesajet-timestamp',
            'x-webhook-timestamp',
            'x-timestamp',
          ].filter((name) => Boolean(req.get(name)));
          recordPesajetWebhookDiag({
            receivedAtMs: Date.now(),
            accepted: false,
            httpStatus: 401,
            eventType: 'UNKNOWN',
            status: 'REJECTED',
            maskedRef: '—',
            reason: sigHeader
              ? `Invalid HMAC-SHA256 signature header (saw: ${presentSigHeaders.join(', ') || 'none'}).`
              : `Missing webhook signature header (saw: ${presentSigHeaders.join(', ') || 'none'}).`,
          });
          res.status(401).json({ error: 'Invalid webhook signature.' });
          return;
        }

        let parsed: Record<string, any> = {};
        try {
          const jsonVal = JSON.parse(rawBody.toString('utf8'));
          if (jsonVal && typeof jsonVal === 'object' && !Array.isArray(jsonVal)) {
            parsed = jsonVal as Record<string, any>;
          }
        } catch {
          recordPesajetWebhookDiag({
            receivedAtMs: Date.now(),
            accepted: false,
            httpStatus: 400,
            eventType: 'UNKNOWN',
            status: 'REJECTED',
            maskedRef: '—',
            reason: 'Malformed JSON body.',
          });
          res.status(400).json({ error: 'Malformed webhook JSON payload.' });
          return;
        }

        const dataNode =
          parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)
            ? (parsed.data as Record<string, any>)
            : parsed.result && typeof parsed.result === 'object' && !Array.isArray(parsed.result)
            ? (parsed.result as Record<string, any>)
            : parsed.response && typeof parsed.response === 'object' && !Array.isArray(parsed.response)
            ? (parsed.response as Record<string, any>)
            : parsed.payload && typeof parsed.payload === 'object' && !Array.isArray(parsed.payload)
            ? (parsed.payload as Record<string, any>)
            : parsed;
        const payload =
          dataNode.payment && typeof dataNode.payment === 'object' && !Array.isArray(dataNode.payment)
            ? (dataNode.payment as Record<string, any>)
            : dataNode.transaction && typeof dataNode.transaction === 'object' && !Array.isArray(dataNode.transaction)
            ? (dataNode.transaction as Record<string, any>)
            : dataNode;
        const eventType = String(parsed.event || parsed.type || payload.type || 'COLLECTION').trim().toUpperCase();
        const rawStatus = String(
          payload.status ??
            payload.paymentStatus ??
            payload.payment_status ??
            payload.transactionStatus ??
            payload.transaction_status ??
            payload.state ??
            dataNode.status ??
            parsed.status ??
            ''
        )
          .trim()
          .toUpperCase();
        const status: 'COMPLETED' | 'FAILED' | 'PENDING' = [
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
        ].includes(rawStatus)
          ? 'COMPLETED'
          : [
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
            ].includes(rawStatus)
          ? 'FAILED'
          : 'PENDING';

        const readWebhookRef = (value: unknown): string => {
          if (typeof value === 'string' && value.trim()) return value.trim();
          if (typeof value === 'number' && Number.isFinite(value)) return String(value);
          return '';
        };
        const providerId =
          readWebhookRef(payload.transactionId) ||
          readWebhookRef(payload.transaction_id) ||
          readWebhookRef(payload.id);
        const extRef =
          readWebhookRef(payload.reference) ||
          readWebhookRef(payload.externalReference) ||
          readWebhookRef(payload.external_reference) ||
          readWebhookRef(payload.merchantReference) ||
          readWebhookRef(payload.merchant_reference);
        const providerRef =
          readWebhookRef(payload.providerReference) ||
          readWebhookRef(payload.provider_reference);
        const rawAmountCandidate =
          payload.amount ??
          payload.totalAmount ??
          payload.total_amount ??
          payload.grossAmount ??
          payload.gross_amount ??
          payload.paidAmount ??
          payload.paid_amount ??
          dataNode.amount ??
          dataNode.totalAmount ??
          dataNode.grossAmount ??
          dataNode.paidAmount ??
          parsed.amount;
        const rawAmount =
          typeof rawAmountCandidate === 'string'
            ? rawAmountCandidate.replace(/,/g, '').trim()
            : rawAmountCandidate;
        const amount =
          rawAmount !== undefined && rawAmount !== null && rawAmount !== '' && Number.isFinite(Number(rawAmount))
            ? Number(rawAmount)
            : null;
        const currencyCandidate = payload.currency ?? dataNode.currency ?? parsed.currency;
        const currency =
          typeof currencyCandidate === 'string' && currencyCandidate.trim()
            ? currencyCandidate.trim().toUpperCase()
            : null;

        const readWebhookReason = (): string => {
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
            parsed.message,
            parsed.error,
            parsed.details,
          ];
          const collected: string[] = [];
          const pushText = (raw: unknown) => {
            if (typeof raw === 'string' && raw.trim()) {
              const clean = raw.replace(/[\r\n\t]+/g, ' ').trim();
              if (clean && !collected.some((c) => c.toLowerCase() === clean.toLowerCase())) {
                collected.push(clean);
              }
            } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
              const obj = raw as Record<string, unknown>;
              pushText(obj.message ?? obj.description ?? obj.reason ?? obj.error);
            }
          };
          for (const item of candidates) pushText(item);
          for (const arr of [payload.errors, parsed.errors]) {
            if (Array.isArray(arr)) {
              for (const entry of arr.slice(0, 3)) pushText(entry);
            }
          }
          if (collected.length === 0) return '';
          if (/^[A-Z][A-Z0-9_]{2,48}$/.test(collected[0]) && collected.length > 1) {
            return `${collected[0]} - ${collected[1]}`.slice(0, 220);
          }
          return collected[0].slice(0, 220);
        };
        if (
          eventType.includes('DISBURSEMENT') ||
          eventType.includes('PAYOUT') ||
          String(payload.type || '').toUpperCase() === 'DISBURSEMENT'
        ) {
          if (providerId || extRef) {
            await ensureWalletLoaded();
            const matchedPayout = persistedWallet.payouts.find(
              (p) =>
                (providerId && p.pesajetReferenceId === providerId) ||
                (extRef && (p.id === extRef || p.pesajetReferenceId === extRef))
            );
            if (matchedPayout && matchedPayout.status === 'pending') {
              matchedPayout.disbursementStatus =
                status === 'COMPLETED' ? 'SUCCESSFUL' : status;
              if (status === 'COMPLETED') {
                matchedPayout.status = 'paid';
                matchedPayout.reference = providerRef || providerId || extRef;
                matchedPayout.disbursementError = '';
                matchedPayout.reviewedAtMs = Date.now();
              } else if (status === 'FAILED') {
                const failureText = readWebhookReason();
                matchedPayout.disbursementError = failureText
                  ? failureText.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 220)
                  : 'Transfer failed on PesaJet.';
              }
              await persistWallet();
            }
          }
          recordPesajetWebhookDiag({
            receivedAtMs: Date.now(),
            accepted: true,
            httpStatus: 200,
            eventType,
            status,
            maskedRef: maskReferenceForDiag(extRef || providerId),
            reason: 'Disbursement webhook verified.',
          });
          res.json({ received: true });
          return;
        }

        const rawCollectionReason = status === 'COMPLETED' ? '' : readWebhookReason();
        const collectionReason = rawCollectionReason
          ? rawCollectionReason.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 220)
          : null;
        const altRefs = [extRef, providerId, providerRef].filter(Boolean);
        const entry: PesajetWebhookCacheEntry = {
          status,
          amount,
          currency,
          reference: extRef || providerId || null,
          alternateReferences: [...new Set(altRefs)],
          reason: collectionReason,
          receivedAt: Date.now(),
        };
        if (providerId) recordPesajetWebhookEvent(providerId, entry);
        if (extRef) recordPesajetWebhookEvent(extRef, entry);
        if (providerRef) recordPesajetWebhookEvent(providerRef, entry);

        recordPesajetWebhookDiag({
          receivedAtMs: Date.now(),
          accepted: true,
          httpStatus: 200,
          eventType,
          status,
          maskedRef: maskReferenceForDiag(extRef || providerId),
          reason: collectionReason || 'Collection webhook verified.',
        });
        res.json({ received: true });
      } catch {
        res.status(500).json({ error: 'Unable to process PesaJet webhook.' });
      }
    }
  );

  app.use(express.json({ limit: '512kb' }));
  app.use(securityShield.bodyInspectionMiddleware);

  app.get('/api/admin/r2/credentials', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required.' });
        return;
      }

      const adminCreds = loadAdminR2Credentials();
      const hasEnv = Boolean(
        process.env.R2_ACCOUNT_ID &&
        process.env.R2_ACCESS_KEY_ID &&
        process.env.R2_SECRET_ACCESS_KEY &&
        process.env.R2_BUCKET_NAME
      );
      const hasKeysInEnv = Boolean(
        (adminCreds?.accessKeyId || process.env.R2_ACCESS_KEY_ID?.trim()) &&
        (adminCreds?.secretAccessKey || process.env.R2_SECRET_ACCESS_KEY?.trim())
      );

      res.json({
        configured: Boolean(adminCreds || hasEnv),
        source: adminCreds ? 'admin' : hasEnv ? 'environment' : 'none',
        hasKeysInEnv,
        accountId: adminCreds?.accountId || process.env.R2_ACCOUNT_ID || '',
        bucket: adminCreds?.bucket || process.env.R2_BUCKET_NAME || '',
        publicUrl: adminCreds?.publicUrl || process.env.R2_PUBLIC_URL || '',
      });
    } catch {
      res.status(500).json({ error: 'Unable to check R2 credentials.' });
    }
  });

  app.put('/api/admin/r2/credentials', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required.' });
        return;
      }

      const body = (req.body || {}) as {
        accountId?: unknown;
        accessKeyId?: unknown;
        secretAccessKey?: unknown;
        bucket?: unknown;
        jurisdiction?: unknown;
        publicUrl?: unknown;
      };

      const existingAdminCreds = loadAdminR2Credentials();
      const parsedAccount = parseR2AccountIdInput(
        String(body.accountId || '').trim() ||
          existingAdminCreds?.accountId ||
          process.env.R2_ACCOUNT_ID?.trim() ||
          ''
      );
      const accountId = parsedAccount.accountId;
      const accessKeyId =
        String(body.accessKeyId || '').trim() ||
        existingAdminCreds?.accessKeyId ||
        process.env.R2_ACCESS_KEY_ID?.trim() ||
        '';
      const secretAccessKey =
        String(body.secretAccessKey || '').trim() ||
        existingAdminCreds?.secretAccessKey ||
        process.env.R2_SECRET_ACCESS_KEY?.trim() ||
        '';
      const bucket = String(body.bucket || '').trim();
      const publicUrl = String(body.publicUrl || '').trim();
      const requestedJurisdiction = body.jurisdiction
        ? normalizeR2Jurisdiction(String(body.jurisdiction))
        : parsedAccount.inferredJurisdiction ?? null;

      if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
        res.status(400).json({ error: 'Account ID, Access Key ID, Secret Access Key, and Bucket Name are required.' });
        return;
      }
      if (!/^[a-zA-Z0-9_-]{8,64}$/.test(accountId)) {
        res.status(400).json({ error: 'Invalid Cloudflare Account ID format.' });
        return;
      }
      if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) {
        res.status(400).json({ error: 'Invalid R2 bucket name format.' });
        return;
      }

      const normalizedPublicUrl = publicUrl ? validatePaymentBackendUrl(publicUrl) : null;
      if (publicUrl && !normalizedPublicUrl) {
        res.status(400).json({ error: 'Public CDN Domain URL must be a valid public https:// URL.' });
        return;
      }

      const candidates: Array<'default' | 'eu' | 'fedramp'> = requestedJurisdiction
        ? [requestedJurisdiction]
        : ['default', 'eu'];

      let matchedJurisdiction: 'default' | 'eu' | 'fedramp' = candidates[0];
      let matchedConfig: R2Config | null = null;
      let lastStatus = 0;
      let lastErrText = '';

      for (const jurisdiction of candidates) {
        const testConfig: R2Config = {
          accountId,
          accessKeyId,
          secretAccessKey,
          bucket,
          jurisdiction,
          host: buildR2Host(accountId, jurisdiction),
          publicUrl: normalizedPublicUrl,
        };
        const signed = buildR2SignedHeaders({
          config: testConfig,
          method: 'GET',
          query: { 'list-type': '2', 'max-keys': '1' },
        });
        const testRes = await fetch(signed.url, { headers: signed.headers });
        lastStatus = testRes.status;
        if (testRes.ok) {
          matchedJurisdiction = jurisdiction;
          matchedConfig = testConfig;
          break;
        }
        lastErrText = await testRes.text().catch(() => '');
        if (testRes.status !== 404) {
          break;
        }
      }

      if (!matchedConfig) {
        res.status(400).json({
          error:
            lastStatus === 404
              ? `R2 bucket "${bucket}" was not found. Enter the exact bucket name from your Cloudflare R2 dashboard.`
              : `R2 credential test failed (${lastStatus})${lastErrText ? `: ${lastErrText.slice(0, 120)}` : ''}. Verify your Account ID, Access Key, and Secret Key.`,
        });
        return;
      }

      const payload = {
        accountId,
        accessKeyId,
        secretAccessKey,
        bucket,
        jurisdiction: matchedJurisdiction,
        publicUrl: matchedConfig.publicUrl,
        updatedAt: new Date().toISOString(),
      };

      fs.mkdirSync(path.dirname(R2_CREDENTIALS_FILE), { recursive: true });
      fs.writeFileSync(R2_CREDENTIALS_FILE, JSON.stringify(payload, null, 2), 'utf8');

      res.json({ saved: true, configured: true, source: 'admin', jurisdiction: matchedJurisdiction });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save R2 credentials.';
      res.status(500).json({ error: message });
    }
  });

  app.delete('/api/admin/r2/credentials', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required.' });
        return;
      }

      if (fs.existsSync(R2_CREDENTIALS_FILE)) {
        fs.unlinkSync(R2_CREDENTIALS_FILE);
      }

      const hasEnv = Boolean(
        process.env.R2_ACCOUNT_ID &&
        process.env.R2_ACCESS_KEY_ID &&
        process.env.R2_SECRET_ACCESS_KEY &&
        process.env.R2_BUCKET_NAME
      );

      res.json({
        deleted: true,
        configured: hasEnv,
        source: hasEnv ? 'environment' : 'none',
      });
    } catch {
      res.status(500).json({ error: 'Failed to remove R2 credentials.' });
    }
  });

  app.get('/api/admin/r2/status', async (req: Request, res: Response) => {
    const authResult = await verifyFirebaseToken(req);
    if (!authResult) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
    if (!isAdminCaller) {
      res.status(403).json({ error: 'Admin access is required.' });
      return;
    }

    const config = getR2Config();
    res.json({
      configured: Boolean(config),
      bucket: config?.bucket ?? null,
      hasPublicUrl: Boolean(config?.publicUrl),
      publicUrl: config?.publicUrl ?? null,
    });
  });

  async function handleR2Presign(
    req: Request,
    res: Response,
    options: { allowMusicUser: boolean }
  ) {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required to upload to R2.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        if (!options.allowMusicUser) {
          res.status(403).json({ error: 'Admin access is required to upload to R2.' });
          return;
        }
        const hasMusicPass = await hasActiveMusicUploadPass(authResult.user.uid, authResult.idToken);
        if (!hasMusicPass) {
          res.status(403).json({ error: 'An active music upload pass is required to upload songs.' });
          return;
        }
      }

      const config = getR2Config();
      if (!config) {
        res.status(503).json({
          error:
            'Cloudflare R2 is not configured. Add R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME in Settings -> Secrets.',
        });
        return;
      }

      const body = (req.body || {}) as {
        filename?: unknown;
        kind?: unknown;
        contentType?: unknown;
      };
      const rawFilename = String(body.filename || 'upload').trim();
      const mediaKind = String(body.kind || (options.allowMusicUser ? 'audio' : 'video')).toLowerCase();
      if (options.allowMusicUser) {
        if (mediaKind !== 'audio' && mediaKind !== 'image') {
          res.status(400).json({ error: 'Music uploads only support audio files and artwork images.' });
          return;
        }
      } else if (mediaKind !== 'video' && mediaKind !== 'image' && mediaKind !== 'audio') {
        res.status(400).json({ error: 'Media kind must be video, audio, or image.' });
        return;
      }

      const ext = resolveUploadExtension(rawFilename, body.contentType, mediaKind) || '.jpg';
      const allowedExts =
        mediaKind === 'video'
          ? ALLOWED_VIDEO_EXTS
          : mediaKind === 'audio'
          ? ALLOWED_AUDIO_EXTS
          : ALLOWED_IMAGE_EXTS;
      if (mediaKind !== 'image' && !allowedExts.has(ext)) {
        res.status(400).json({
          error:
            mediaKind === 'video'
              ? 'Unsupported video format. Use MP4, WebM, MOV, M4V, or OGG.'
              : 'Unsupported audio format. Use MP3, WAV, AAC, M4A, OGG, or FLAC.',
        });
        return;
      }

      const folder =
        mediaKind === 'video'
          ? 'media/videos'
          : mediaKind === 'audio'
          ? 'media/audio'
          : 'media/posters';
      const baseSlug = path
        .basename(rawFilename, ext)
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60) || mediaKind;
      const objectKey = `${folder}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${baseSlug}${ext}`;
      const typedKind = mediaKind as 'video' | 'image' | 'audio';
      const contentType = normalizeMediaContentType(body.contentType, ext, typedKind);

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
  }

  app.post('/api/admin/r2/presign', async (req: Request, res: Response) => {
    await handleR2Presign(req, res, { allowMusicUser: false });
  });

  app.get('/api/music/r2/status', async (req: Request, res: Response) => {
    const authResult = await verifyFirebaseToken(req);
    if (!authResult) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
    const hasMusicPass = isAdminCaller
      ? true
      : await hasActiveMusicUploadPass(authResult.user.uid, authResult.idToken);
    if (!hasMusicPass) {
      res.status(403).json({ error: 'Music upload pass required.' });
      return;
    }
    const config = getR2Config();
    res.json({
      configured: Boolean(config),
      bucket: config?.bucket ?? null,
      hasPublicUrl: Boolean(config?.publicUrl),
      publicUrl: config?.publicUrl ?? null,
    });
  });

  app.post('/api/music/r2/presign', async (req: Request, res: Response) => {
    await handleR2Presign(req, res, { allowMusicUser: true });
  });

  app.get('/api/admin/r2/objects', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required to inspect R2 storage.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required to browse R2 storage.' });
        return;
      }

      const config = getR2Config();
      if (!config) {
        res.json({ configured: false, files: [] });
        return;
      }

      const signed = buildR2SignedHeaders({
        config,
        method: 'GET',
        query: {
          'list-type': '2',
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
        kind: 'video' | 'image' | 'audio';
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
        const isAudio = validKey.startsWith('media/audio/') || (ALLOWED_AUDIO_EXTS.has(ext) && !ALLOWED_VIDEO_EXTS.has(ext));
        const isVideo = !isAudio && ALLOWED_VIDEO_EXTS.has(ext);
        const isImage = ALLOWED_IMAGE_EXTS.has(ext);
        if (!isVideo && !isAudio && !isImage) continue;

        const kind: 'video' | 'image' | 'audio' = isAudio ? 'audio' : isVideo ? 'video' : 'image';
        const parsedMs = modStr ? Date.parse(modStr) : Date.now();
        files.push({
          id: `r2-${validKey.replace(/[^a-zA-Z0-9_-]+/g, '-')}`.slice(0, 120),
          name: path.basename(validKey),
          path: validKey,
          url: resolveR2AssetUrl(config, validKey),
          kind,
          contentType: inferContentTypeFromExt(ext, kind),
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
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required to delete R2 objects.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required to delete R2 objects.' });
        return;
      }

      const config = getR2Config();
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

  type FirestoreValue =
    | { stringValue: string }
    | { booleanValue: boolean }
    | { integerValue: string }
    | { nullValue: null }
    | { arrayValue: { values?: FirestoreValue[] } }
    | { mapValue: { fields?: Record<string, FirestoreValue> } };

  const toFirestoreValue = (value: unknown): FirestoreValue => {
    if (value === null || value === undefined) return { nullValue: null };
    if (typeof value === 'boolean') return { booleanValue: value };
    if (typeof value === 'number' && Number.isInteger(value)) return { integerValue: String(value) };
    if (Array.isArray(value)) {
      return { arrayValue: { values: value.map((item) => toFirestoreValue(item)) } };
    }
    if (typeof value === 'object') {
      const fields: Record<string, FirestoreValue> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (v !== undefined) fields[k] = toFirestoreValue(v);
      }
      return { mapValue: { fields } };
    }
    return { stringValue: String(value) };
  };

  const fromFirestoreValue = (value: FirestoreValue | undefined): unknown => {
    if (!value) return undefined;
    if ('stringValue' in value) return value.stringValue;
    if ('booleanValue' in value) return value.booleanValue;
    if ('integerValue' in value) return Number(value.integerValue);
    if ('nullValue' in value) return null;
    if ('arrayValue' in value) {
      return (value.arrayValue.values || []).map((item) => fromFirestoreValue(item));
    }
    if ('mapValue' in value) {
      const result: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value.mapValue.fields || {})) {
        result[k] = fromFirestoreValue(v);
      }
      return result;
    }
    return undefined;
  };

  const firestoreDocPath = (collectionPath: string, docId: string) =>
    `projects/${firebaseProjectId}/databases/${firebaseDatabaseId}/documents/${collectionPath}/${docId}`;

  const firestoreBaseUrl = () =>
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseProjectId
    )}/databases/${encodeURIComponent(firebaseDatabaseId)}`;

  async function firestoreGetDoc(
    _collectionPath: string,
    _docId: string,
    _idToken?: string
  ): Promise<Record<string, unknown> | null> {
    return null;
  }

  async function firestoreListDocs(
    _collectionPath: string,
    _idToken: string
  ): Promise<Array<Record<string, unknown>>> {
    return [];
  }

  async function firestoreCommitWrite(_params: {
    collectionPath: string;
    docId: string;
    fields: Record<string, unknown>;
    timestampFields: string[];
    updateMaskFields?: string[];
    idToken: string;
  }): Promise<void> {
    // Firebase removed — gateway secrets persist in the local encrypted vault / optional Supabase env.
  }

  async function firestoreDeleteDoc(
    _collectionPath: string,
    _docId: string,
    _idToken: string
  ): Promise<void> {
    // Firebase removed.
  }

  async function syncGatewayDocToFirestore(params: {
    gateway: PaymentGatewayDefinition;
    configured: boolean;
    validatedAt: string;
    adminUid: string;
    idToken: string;
  }): Promise<void> {
    const existingDoc = await firestoreGetDoc('payment_gateways', params.gateway.id, params.idToken);
    const mutableFields: Record<string, unknown> = {
      name: params.gateway.name,
      description: params.gateway.description,
      kind: params.gateway.kind,
      presetProvider: params.gateway.presetProvider,
      checkoutMode: params.gateway.checkoutMode,
      phoneRequired: params.gateway.phoneRequired,
      networks: params.gateway.networks,
      fields: params.gateway.fields,
      configured: params.configured,
      validatedAt: params.validatedAt,
      updatedBy: params.adminUid,
    };
    if (params.gateway.kind === 'custom' && params.gateway.customConfig) {
      mutableFields.customConfig = params.gateway.customConfig;
    }

    if (existingDoc) {
      await firestoreCommitWrite({
        collectionPath: 'payment_gateways',
        docId: params.gateway.id,
        fields: mutableFields,
        timestampFields: ['updatedAt'],
        updateMaskFields: Object.keys(mutableFields),
        idToken: params.idToken,
      });
    } else {
      await firestoreCommitWrite({
        collectionPath: 'payment_gateways',
        docId: params.gateway.id,
        fields: {
          id: params.gateway.id,
          ...mutableFields,
          createdBy: params.adminUid,
        },
        timestampFields: ['createdAt', 'updatedAt'],
        idToken: params.idToken,
      });
    }
  }

  async function syncEncryptedSecretToFirestore(params: {
    gatewayId: string;
    credentials: PaymentGatewayCredentials;
    adminUid: string;
    idToken: string;
  }): Promise<void> {
    const envelope = encryptGatewaySecretEnvelope(params.gatewayId, params.credentials);
    const existingDoc = await firestoreGetDoc('payment_gateway_secrets', params.gatewayId, params.idToken);
    const mutableFields = {
      algorithm: envelope.algorithm,
      iv: envelope.iv,
      tag: envelope.tag,
      data: envelope.data,
      updatedBy: params.adminUid,
    };
    await firestoreCommitWrite({
      collectionPath: 'payment_gateway_secrets',
      docId: params.gatewayId,
      fields: existingDoc ? mutableFields : { id: envelope.id, ...mutableFields },
      timestampFields: ['updatedAt'],
      updateMaskFields: existingDoc ? Object.keys(mutableFields) : undefined,
      idToken: params.idToken,
    });
  }

  async function syncActiveGatewaySummaryToFirestore(params: {
    gateway: PaymentGatewayDefinition;
    adminUid: string;
    idToken: string;
  }): Promise<void> {
    const existingDoc = await firestoreGetDoc('settings', 'payment', params.idToken);
    const fields = {
      activeGatewayId: params.gateway.id,
      activeGatewayName: params.gateway.name,
      activeCheckoutMode: params.gateway.checkoutMode,
      activePhoneRequired: params.gateway.phoneRequired,
      activeNetworks: params.gateway.networks,
      updatedBy: params.adminUid,
    };
    await firestoreCommitWrite({
      collectionPath: 'settings',
      docId: 'payment',
      fields,
      timestampFields: ['updatedAt'],
      updateMaskFields: existingDoc ? Object.keys(fields) : undefined,
      idToken: params.idToken,
    });
  }

  async function hydrateGatewayStoreFromFirestore(idToken: string) {
    const store = await readGatewayStore();
    const [fsGateways, fsSecrets, fsPaymentSettings] = await Promise.all([
      firestoreListDocs('payment_gateways', idToken),
      firestoreListDocs('payment_gateway_secrets', idToken),
      firestoreGetDoc('settings', 'payment', idToken),
    ]);

    const mergedGateways: PaymentGatewayDefinition[] = [...BUILTIN_GATEWAY_DEFINITIONS];
    let dirty = false;

    if (store.gateways.length > 0) {
      store.gateways = [];
      dirty = true;
    }

    for (const rawDoc of fsGateways) {
      const id = typeof rawDoc.id === 'string' ? rawDoc.id.trim() : '';
      if (id !== DEFAULT_PAYMENT_GATEWAY_ID) continue;
      const validatedAt = typeof rawDoc.validatedAt === 'string' ? rawDoc.validatedAt : '';
      if (validatedAt && !store.validatedAt[id]) {
        store.validatedAt[id] = validatedAt;
        dirty = true;
      }
    }

    for (const secretDoc of fsSecrets) {
      const id = typeof secretDoc.id === 'string' ? secretDoc.id.trim() : '';
      if (id !== DEFAULT_PAYMENT_GATEWAY_ID || store.credentials[id]) continue;
      if (
        secretDoc.algorithm === 'aes-256-gcm' &&
        typeof secretDoc.iv === 'string' &&
        typeof secretDoc.tag === 'string' &&
        typeof secretDoc.data === 'string'
      ) {
        const decrypted = decryptGatewaySecretEnvelope(secretDoc as unknown as EncryptedSecretEnvelope);
        if (decrypted) {
          store.credentials[id] = decrypted;
          store.validatedAt[id] ||= new Date().toISOString();
          dirty = true;
        }
      }
    }

    if (store.activeGateway !== DEFAULT_PAYMENT_GATEWAY_ID) {
      store.activeGateway = DEFAULT_PAYMENT_GATEWAY_ID;
      dirty = true;
    }

    if (dirty) {
      await writeGatewayStore(store, 'firestore-sync').catch(() => undefined);
    }

    return {
      store,
      allGateways: mergedGateways,
      fsGateways,
      fsSecrets,
      fsPaymentSettings,
    };
  }

  async function reconcileVaultGatewaysToFirestore(params: {
    store: GatewayCredentialStore;
    allGateways: PaymentGatewayDefinition[];
    fsGateways: Array<Record<string, unknown>>;
    fsSecrets: Array<Record<string, unknown>>;
    fsPaymentSettings: Record<string, unknown> | null;
    adminUid: string;
    idToken: string;
  }): Promise<void> {
    const fsGatewayById = new Map<string, Record<string, unknown>>();
    for (const docItem of params.fsGateways) {
      if (typeof docItem.id === 'string' && docItem.id) {
        fsGatewayById.set(docItem.id, docItem);
      }
    }
    const fsSecretIds = new Set(
      params.fsSecrets
        .map((docItem) => (typeof docItem.id === 'string' ? docItem.id : ''))
        .filter(Boolean)
    );

    const tasks: Array<Promise<void>> = [];
    for (const id of Object.keys(params.store.credentials)) {
      const creds = params.store.credentials[id];
      const validatedAt = params.store.validatedAt[id];
      if (!creds || !validatedAt) continue;
      const gatewayDef = resolveGatewayDefinition(id, params.allGateways);
      if (!gatewayDef) continue;

      const fsDoc = fsGatewayById.get(id);
      if (!fsDoc || fsDoc.configured !== true) {
        tasks.push(
          syncGatewayDocToFirestore({
            gateway: gatewayDef,
            configured: true,
            validatedAt,
            adminUid: params.adminUid,
            idToken: params.idToken,
          })
        );
      }
      if (!fsSecretIds.has(id)) {
        tasks.push(
          syncEncryptedSecretToFirestore({
            gatewayId: id,
            credentials: creds,
            adminUid: params.adminUid,
            idToken: params.idToken,
          })
        );
      }
    }

    const activeId = params.store.activeGateway;
    const fsActiveId =
      typeof params.fsPaymentSettings?.activeGatewayId === 'string'
        ? params.fsPaymentSettings.activeGatewayId
        : '';
    if (activeId && activeId !== fsActiveId && params.store.credentials[activeId]) {
      const activeDef = resolveGatewayDefinition(activeId, params.allGateways);
      if (activeDef) {
        tasks.push(
          syncActiveGatewaySummaryToFirestore({
            gateway: activeDef,
            adminUid: params.adminUid,
            idToken: params.idToken,
          })
        );
      }
    }

    if (tasks.length > 0) {
      await Promise.all(tasks).catch(() => undefined);
    }
  }

  function toPublicActiveGateway(details: PaymentGatewayDefinition) {
    const networks =
      details.networks === 'mtn-airtel'
        ? [
            { id: 'mtn', label: 'MTN MoMo' },
            { id: 'airtel', label: 'Airtel Money' },
          ]
        : details.id === 'airtel'
        ? [{ id: 'airtel', label: 'Airtel Money' }]
        : details.id === 'mtn'
        ? [{ id: 'mtn', label: 'MTN MoMo' }]
        : [];
    return {
      id: details.id,
      name: details.name,
      checkoutMode: details.checkoutMode,
      phoneRequired: details.phoneRequired,
      networks,
    };
  }

  app.get('/api/payments/config', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      let activeGateway: PaymentGatewayId | null = null;
      try {
        const store = await readGatewayStore();
        if (
          store.credentials[DEFAULT_PAYMENT_GATEWAY_ID] &&
          store.validatedAt[DEFAULT_PAYMENT_GATEWAY_ID]
        ) {
          activeGateway = DEFAULT_PAYMENT_GATEWAY_ID;
        }
      } catch {
        // Fallback to environment when local vault is unavailable
      }

      if (!activeGateway && getPesajetEnvCredentials()) {
        activeGateway = DEFAULT_PAYMENT_GATEWAY_ID;
      }

      const details = activeGateway
        ? resolveGatewayDefinition(activeGateway)
        : undefined;
      res.json({
        gateway: details ? toPublicActiveGateway(details) : null,
        configured: Boolean(details),
        activeGatewayId: details ? details.id : null,
      });
    } catch (err) {
      console.error(
        '[payments] GET /api/payments/config failed:',
        err instanceof Error ? err.message : err
      );
      if (getPesajetEnvCredentials()) {
        const details = getPaymentGateway(DEFAULT_PAYMENT_GATEWAY_ID);
        res.json({
          gateway: details ? toPublicActiveGateway(details) : null,
          configured: Boolean(details),
          activeGatewayId: details ? details.id : null,
        });
        return;
      }
      res.status(503).json({ error: 'Payment gateway settings are unavailable.' });
    }
  });

  let initialSetupLockQueue: Promise<void> = Promise.resolve();
  async function runWithInitialSetupLock<T>(task: () => Promise<T>): Promise<T> {
    const prev = initialSetupLockQueue;
    let release!: () => void;
    initialSetupLockQueue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      return await task();
    } finally {
      release();
    }
  }

  async function getFirstTimeGatewaySetupState() {
    const [store, fsSettings] = await Promise.all([
      readGatewayStore(),
      firestoreGetDoc('settings', 'payment').catch(() => null),
    ]);
    const rawFsActiveId =
      typeof fsSettings?.activeGatewayId === 'string' ? fsSettings.activeGatewayId.trim() : '';
    const fsActiveId =
      rawFsActiveId === DEFAULT_PAYMENT_GATEWAY_ID ? DEFAULT_PAYMENT_GATEWAY_ID : '';
    const envActiveFallback = getPesajetEnvCredentials() ? DEFAULT_PAYMENT_GATEWAY_ID : '';
    const hasServerCredentials =
      hasConfiguredGatewayCredentials(store) || Boolean(envActiveFallback);
    const unlocked = isInitialGatewaySetupUnlocked(store, fsActiveId || envActiveFallback);
    return {
      unlocked,
      hasConfiguredGateway: hasServerCredentials,
      activeGateway: DEFAULT_PAYMENT_GATEWAY_ID,
      store,
    };
  }

  app.get('/api/payments/gateway-setup-state', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const state = await getFirstTimeGatewaySetupState();
      res.json({
        unlocked: state.unlocked,
        hasConfiguredGateway: state.hasConfiguredGateway,
        activeGateway: state.activeGateway,
        gateways: BUILTIN_GATEWAY_DEFINITIONS,
      });
    } catch {
      res.status(503).json({ error: 'Unable to check payment gateway setup status.' });
    }
  });

  async function resolveGatewayCallerAccess(req: Request) {
    const authResult = await verifyFirebaseToken(req);
    if (!authResult) {
      return { authResult: null, verifiedAdmin: false };
    }
    const verifiedAdmin = isServerRootOwner(authResult.user);
    return { authResult, verifiedAdmin };
  }

  function sendLockedSetupRejection(
    res: Response,
    authResult: { user: VerifiedFirebaseUser; idToken: string } | null
  ) {
    if (!authResult) {
      res.status(401).json({
        error: 'Initial payment gateway setup is locked. Log in as the owner account to update keys.',
      });
      return;
    }
    if (
      !authResult.user.emailVerified &&
      BOOTSTRAPPED_ADMIN_EMAILS.has(authResult.user.email.trim().toLowerCase())
    ) {
      res.status(403).json({
        error:
          'Initial payment gateway setup is locked. Verify your email address (check your inbox or log in with Google) to update payment gateways.',
      });
      return;
    }
    res.status(403).json({
      error: 'Initial payment gateway setup is locked. Owner account access is required.',
    });
  }

  async function requireVerifiedGatewayAdmin(req: Request, res: Response) {
    const authResult = await verifyFirebaseToken(req);
    if (!authResult) {
      res.status(401).json({ error: 'Authentication required.' });
      return null;
    }
    if (!isServerRootOwner(authResult.user)) {
      if (
        !authResult.user.emailVerified &&
        BOOTSTRAPPED_ADMIN_EMAILS.has((authResult.user.email || '').trim().toLowerCase())
      ) {
        res.status(403).json({
          error: 'Verify your email address (check your inbox or log in with Google) to manage payment gateways.',
        });
        return null;
      }
      res.status(403).json({ error: 'Owner account access is required to manage payment gateways.' });
      return null;
    }
    return authResult;
  }

  app.get('/api/admin/payment-gateways', async (req: Request, res: Response) => {
    try {
      const authResult = await requireVerifiedGatewayAdmin(req, res);
      if (!authResult) return;
      let hydrated;
      try {
        hydrated = await hydrateGatewayStoreFromFirestore(authResult.idToken);
        await reconcileVaultGatewaysToFirestore({
          ...hydrated,
          adminUid: authResult.user.uid,
          idToken: authResult.idToken,
        });
      } catch (hydrateErr) {
        console.warn(
          '[gateways] hydration failed, falling back to local store:',
          hydrateErr instanceof Error ? hydrateErr.message : hydrateErr
        );
        const fallbackStore = await readGatewayStore().catch(
          (): GatewayCredentialStore => ({
            activeGateway: null,
            credentials: {},
            validatedAt: {},
            gateways: [],
          })
        );
        hydrated = {
          store: fallbackStore,
          allGateways: [...BUILTIN_GATEWAY_DEFINITIONS, ...fallbackStore.gateways],
          fsGateways: [] as Array<Record<string, unknown>>,
          fsSecrets: [] as Array<Record<string, unknown>>,
          fsPaymentSettings: null as Record<string, unknown> | null,
        };
      }
      const { store, fsGateways, fsSecrets, fsPaymentSettings } = hydrated;
      const allGateways = BUILTIN_GATEWAY_DEFINITIONS;
      const rawFsActiveId =
        typeof fsPaymentSettings?.activeGatewayId === 'string'
          ? fsPaymentSettings.activeGatewayId.trim()
          : '';
      const fsActiveId =
        rawFsActiveId === DEFAULT_PAYMENT_GATEWAY_ID ? DEFAULT_PAYMENT_GATEWAY_ID : '';
      const fsConfiguredIds = new Set(
        fsGateways
          .filter((docItem) => docItem.configured === true && docItem.id === DEFAULT_PAYMENT_GATEWAY_ID)
          .map((docItem) => String(docItem.id))
      );
      const fsSecretIds = new Set(
        fsSecrets
          .filter((docItem) => docItem.id === DEFAULT_PAYMENT_GATEWAY_ID)
          .map((docItem) => String(docItem.id))
      );
      const pesajetEnvCreds = getPesajetEnvCredentials();
      const configured: Record<string, boolean> = {};
      const staleConfigured: string[] = [];
      const validatedAt: Record<string, string> = {};

      for (const gw of allGateways) {
        const isPesajetEnv = Boolean(pesajetEnvCreds);
        const isStoreReady = Boolean(store.credentials[gw.id] && store.validatedAt[gw.id]);
        const isReady = isStoreReady || isPesajetEnv;
        configured[gw.id] = isReady;
        if (store.validatedAt[gw.id]) {
          validatedAt[gw.id] = store.validatedAt[gw.id];
        }
        if (!isReady && (fsConfiguredIds.has(gw.id) || fsSecretIds.has(gw.id) || fsActiveId === gw.id)) {
          staleConfigured.push(gw.id);
        }
      }

      const activeGateway = DEFAULT_PAYMENT_GATEWAY_ID;

      const persistentKeyConfigured = Boolean(
        (process.env.GATEWAY_SECRETS_KEY || '').trim() ||
          ((process.env.SUPABASE_URL || '').trim() &&
            (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '').trim())
      );

      res.json({
        activeGateway,
        configured,
        staleConfigured,
        persistentKeyConfigured,
        validatedAt,
        gateways: allGateways,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to load payment gateway settings.';
      console.error('[gateways] GET /api/admin/payment-gateways failed:', message);
      res.status(503).json({ error: message });
    }
  });

  app.post('/api/admin/payment-gateways', async (req: Request, res: Response) => {
    const authResult = await requireVerifiedGatewayAdmin(req, res);
    if (!authResult) return;
    res.status(400).json({ error: 'Only PesaJet is enabled as a payment gateway.' });
  });

  app.delete('/api/admin/payment-gateways/:provider', async (req: Request, res: Response) => {
    const authResult = await requireVerifiedGatewayAdmin(req, res);
    if (!authResult) return;
    res.status(400).json({ error: 'Only PesaJet is enabled as a payment gateway. Disconnect keys instead.' });
  });

  app.put('/api/admin/payment-gateways/active', async (req: Request, res: Response) => {
    try {
      const authResult = await requireVerifiedGatewayAdmin(req, res);
      if (!authResult) return;
      const provider = String((req.body as { provider?: unknown })?.provider || '').trim();
      if (provider !== DEFAULT_PAYMENT_GATEWAY_ID) {
        res.status(400).json({
          error: 'PesaJet is permanently set as the default payment gateway.',
        });
        return;
      }
      const { store, allGateways } = await hydrateGatewayStoreFromFirestore(authResult.idToken);
      const gatewayDef = resolveGatewayDefinition(provider, allGateways);
      if (!gatewayDef) {
        res.status(400).json({ error: 'Selected payment gateway was not found.' });
        return;
      }
      let credentials =
        store.credentials[provider] && store.validatedAt[provider]
          ? store.credentials[provider]
          : undefined;
      if (!credentials && provider === 'pesajet') {
        const pesajetEnv = getPesajetEnvCredentials();
        if (pesajetEnv) {
          credentials = pesajetEnv;
        }
      }
      if (!credentials) {
        res.status(400).json({ error: `Save and validate ${gatewayDef.name} credentials before activating.` });
        return;
      }
      await testGatewayCredentials(provider, credentials, gatewayDef);
      const validatedAt = new Date().toISOString();
      store.activeGateway = provider;
      if (store.credentials[provider]) {
        store.validatedAt[provider] = validatedAt;
      }
      await writeGatewayStore(store, authResult.user.uid);
      const syncResults = await Promise.allSettled([
        syncGatewayDocToFirestore({
          gateway: gatewayDef,
          configured: true,
          validatedAt,
          adminUid: authResult.user.uid,
          idToken: authResult.idToken,
        }),
        syncActiveGatewaySummaryToFirestore({
          gateway: gatewayDef,
          adminUid: authResult.user.uid,
          idToken: authResult.idToken,
        }),
      ]);
      const failedSyncs = syncResults.filter(
        (result): result is PromiseRejectedResult => result.status === 'rejected'
      );
      if (failedSyncs.length > 0) {
        console.warn(
          `Gateway activation backup sync warning for ${provider}:`,
          failedSyncs.map((f) => (f.reason instanceof Error ? f.reason.message : String(f.reason)))
        );
      }
      res.json({ activeGateway: provider });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to activate payment gateway.';
      res.status(400).json({ error: message });
    }
  });

  app.delete('/api/admin/payment-gateways/:provider/credentials', async (req: Request, res: Response) => {
    try {
      const authResult = await requireVerifiedGatewayAdmin(req, res);
      if (!authResult) return;
      const provider = String(req.params.provider || '').trim();
      const { store, allGateways, fsPaymentSettings } = await hydrateGatewayStoreFromFirestore(
        authResult.idToken
      );
      const gatewayDef = resolveGatewayDefinition(provider, allGateways);
      if (!gatewayDef) {
        res.status(404).json({ error: 'Payment gateway not found.' });
        return;
      }

      delete store.credentials[provider];
      delete store.validatedAt[provider];
      const fsActiveId =
        typeof fsPaymentSettings?.activeGatewayId === 'string'
          ? fsPaymentSettings.activeGatewayId
          : '';
      const wasActive = store.activeGateway === provider || fsActiveId === provider;
      store.activeGateway = DEFAULT_PAYMENT_GATEWAY_ID;

      await writeGatewayStore(store, authResult.user.uid);
      const tasks: Array<Promise<void>> = [
        firestoreDeleteDoc('payment_gateway_secrets', provider, authResult.idToken),
        syncGatewayDocToFirestore({
          gateway: gatewayDef,
          configured: false,
          validatedAt: '',
          adminUid: authResult.user.uid,
          idToken: authResult.idToken,
        }),
      ];

      if (wasActive) {
        const defaultDef = getPaymentGateway(DEFAULT_PAYMENT_GATEWAY_ID);
        if (defaultDef) {
          tasks.push(
            syncActiveGatewaySummaryToFirestore({
              gateway: defaultDef,
              adminUid: authResult.user.uid,
              idToken: authResult.idToken,
            })
          );
        }
      }

      const syncResults = await Promise.allSettled(tasks);
      const failedSyncs = syncResults.filter(
        (result): result is PromiseRejectedResult => result.status === 'rejected'
      );
      if (failedSyncs.length > 0) {
        console.warn(
          `Gateway disconnect backup sync warning for ${provider}:`,
          failedSyncs.map((f) => (f.reason instanceof Error ? f.reason.message : String(f.reason)))
        );
      }
      res.json({
        disconnected: true,
        id: provider,
        activeGateway: store.activeGateway,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to disconnect payment gateway credentials.';
      res.status(400).json({ error: message });
    }
  });

  async function handleGatewayTest(req: Request, res: Response) {
    try {
      const { authResult, verifiedAdmin } = await resolveGatewayCallerAccess(req);
      const body = req.body as { provider?: unknown; credentials?: unknown; useSaved?: unknown };
      const provider = String(body.provider || '').trim() || DEFAULT_PAYMENT_GATEWAY_ID;
      const useSaved = body.useSaved === true;

      if (!verifiedAdmin) {
        const setupState = await getFirstTimeGatewaySetupState();
        if (!setupState.unlocked) {
          sendLockedSetupRejection(res, authResult);
          return;
        }
        if (useSaved) {
          res.status(403).json({ error: 'Verified admin access is required to test saved credentials.' });
          return;
        }
        if (!isPresetProviderId(provider)) {
          res.status(403).json({ error: 'Verified admin access is required for custom payment gateways.' });
          return;
        }
      }

      if (provider !== DEFAULT_PAYMENT_GATEWAY_ID) {
        res.status(400).json({ error: 'Only PesaJet is enabled as a payment gateway.' });
        return;
      }

      const hydrated = verifiedAdmin
        ? await hydrateGatewayStoreFromFirestore(authResult!.idToken)
        : null;
      const gatewayDef = resolveGatewayDefinition(provider, BUILTIN_GATEWAY_DEFINITIONS);
      if (!gatewayDef) {
        res.status(400).json({ error: 'Selected payment gateway configuration is unavailable.' });
        return;
      }

      if (useSaved && hydrated) {
        let savedCredentials = hydrated.store.credentials[provider];
        let credentialSource: 'admin' | 'environment' | 'none' = savedCredentials ? 'admin' : 'none';
        if (!savedCredentials) {
          const pesajetEnvCreds = getPesajetEnvCredentials();
          if (pesajetEnvCreds) {
            savedCredentials = pesajetEnvCreds;
            credentialSource = 'environment';
          }
        }
        if (!savedCredentials) {
          res.status(400).json({ error: `No saved credentials found for ${gatewayDef.name}. Enter your keys first.` });
          return;
        }
        const probe = await probeGatewayCredentials(provider, savedCredentials, gatewayDef);
        res.json({
          valid: true,
          initialSetup: false,
          usedSaved: true,
          latencyMs: probe.latencyMs,
          credentialSource,
        });
        return;
      }

      if (!body.credentials || typeof body.credentials !== 'object' || Array.isArray(body.credentials)) {
        res.status(400).json({ error: `Enter your ${gatewayDef.name} credentials to validate.` });
        return;
      }
      const cleanCredentials = normalizeGatewayCredentials(
        body.credentials as Record<string, string>,
        gatewayDef
      );
      const probe = await probeGatewayCredentials(provider, cleanCredentials, gatewayDef);
      res.json({
        valid: true,
        initialSetup: !verifiedAdmin,
        usedSaved: false,
        latencyMs: probe.latencyMs,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to validate gateway credentials.';
      res.status(400).json({ error: message });
    }
  }

  async function handleGatewaySaveCredentials(req: Request, res: Response) {
    try {
      const { authResult, verifiedAdmin } = await resolveGatewayCallerAccess(req);
      const provider = String(req.params.provider || '').trim() || DEFAULT_PAYMENT_GATEWAY_ID;
      const bodyPayload = req.body as {
        credentials?: unknown;
        activate?: unknown;
        mergeExisting?: unknown;
      };
      const rawCredentials = bodyPayload?.credentials;
      const mergeExistingRequested = bodyPayload?.mergeExisting === true;
      const shouldActivate = bodyPayload?.activate === true;
      if (!rawCredentials || typeof rawCredentials !== 'object' || Array.isArray(rawCredentials)) {
        res.status(400).json({ error: 'Gateway credentials are required.' });
        return;
      }

      if (provider !== DEFAULT_PAYMENT_GATEWAY_ID) {
        res.status(400).json({ error: 'Only PesaJet is enabled as a payment gateway.' });
        return;
      }

      if (verifiedAdmin && authResult) {
        const { store } = await hydrateGatewayStoreFromFirestore(authResult.idToken);
        const gatewayDef = resolveGatewayDefinition(provider, BUILTIN_GATEWAY_DEFINITIONS);
        if (!gatewayDef) {
          res.status(400).json({ error: 'Selected payment gateway configuration is unavailable.' });
          return;
        }
        const incomingNormalized = normalizeGatewayCredentials(
          rawCredentials as Record<string, string>,
          gatewayDef
        );
        let credentials = incomingNormalized;
        if (mergeExistingRequested) {
          const existingBase: PaymentGatewayCredentials = {
            ...(store.credentials[provider] || {}),
          };
          const merged: PaymentGatewayCredentials = { ...existingBase };
          for (const [key, val] of Object.entries(incomingNormalized)) {
            if (typeof val === 'string' && val.trim()) {
              merged[key] = val.trim();
            }
          }
          credentials = normalizeGatewayCredentials(merged, gatewayDef);
        } else if (store.credentials[provider]) {
          for (const field of gatewayDef.fields) {
            if (field.optional && !credentials[field.id] && store.credentials[provider]?.[field.id]) {
              credentials[field.id] = store.credentials[provider][field.id];
            }
          }
        }
        await testGatewayCredentials(provider, credentials, gatewayDef);
        const validatedAt = new Date().toISOString();
        store.credentials[provider] = credentials;
        store.validatedAt[provider] = validatedAt;
        const autoActivated = provider === DEFAULT_PAYMENT_GATEWAY_ID;
        store.activeGateway = DEFAULT_PAYMENT_GATEWAY_ID;
        await writeGatewayStore(store, authResult.user.uid);
        const syncTasks: Array<Promise<void>> = [
          syncGatewayDocToFirestore({
            gateway: gatewayDef,
            configured: true,
            validatedAt,
            adminUid: authResult.user.uid,
            idToken: authResult.idToken,
          }),
          syncEncryptedSecretToFirestore({
            gatewayId: provider,
            credentials,
            adminUid: authResult.user.uid,
            idToken: authResult.idToken,
          }),
        ];
        if (store.activeGateway === provider) {
          syncTasks.push(
            syncActiveGatewaySummaryToFirestore({
              gateway: gatewayDef,
              adminUid: authResult.user.uid,
              idToken: authResult.idToken,
            })
          );
        }
        const syncResults = await Promise.allSettled(syncTasks);
        const failedSyncs = syncResults.filter(
          (result): result is PromiseRejectedResult => result.status === 'rejected'
        );
        let warning: string | undefined;
        if (failedSyncs.length > 0) {
          console.warn(
            `Gateway backup sync warning for ${provider}:`,
            failedSyncs.map((f) => (f.reason instanceof Error ? f.reason.message : String(f.reason)))
          );
          const isPermissionDenied = failedSyncs.some((f) => {
            const msg = f.reason instanceof Error ? f.reason.message : String(f.reason);
            return msg.includes('403') || msg.includes('PERMISSION_DENIED');
          });
          warning = isPermissionDenied
            ? 'Cloud backup sync is disabled. Credentials remain saved and active in the encrypted server vault.'
            : 'Backup sync could not complete right now. Credentials remain saved and active in the encrypted server vault.';
        }
        res.json({
          saved: true,
          configured: true,
          validatedAt,
          activeGateway: store.activeGateway,
          autoActivated,
          unlocked: false,
          ...(warning ? { warning } : {}),
        });
        return;
      }

      if (!isPresetProviderId(provider)) {
        const setupState = await getFirstTimeGatewaySetupState();
        if (!setupState.unlocked) {
          sendLockedSetupRejection(res, authResult);
          return;
        }
        res.status(403).json({ error: 'Verified admin access is required to configure custom payment gateways.' });
        return;
      }

      const gatewayDef = resolveGatewayDefinition(provider, BUILTIN_GATEWAY_DEFINITIONS);
      if (!gatewayDef) {
        res.status(400).json({ error: 'Payment gateway configuration is unavailable.' });
        return;
      }

      const fastState = await getFirstTimeGatewaySetupState();
      if (!fastState.unlocked) {
        sendLockedSetupRejection(res, authResult);
        return;
      }

      const credentials = normalizeGatewayCredentials(
        rawCredentials as Record<string, string>,
        gatewayDef
      );

      const lockOutcome = await runWithInitialSetupLock(async () => {
        const currentState = await getFirstTimeGatewaySetupState();
        if (!currentState.unlocked) {
          return { locked: true as const };
        }
        await testGatewayCredentials(provider, credentials, gatewayDef);
        const validatedAt = new Date().toISOString();
        currentState.store.credentials[provider] = credentials;
        currentState.store.validatedAt[provider] = validatedAt;
        currentState.store.activeGateway = DEFAULT_PAYMENT_GATEWAY_ID;
        await writeGatewayStore(
          currentState.store,
          authResult?.user.uid || 'initial-setup'
        );
        return {
          locked: false as const,
          validatedAt,
          activeGateway: DEFAULT_PAYMENT_GATEWAY_ID,
        };
      });

      if (lockOutcome.locked) {
        sendLockedSetupRejection(res, authResult);
        return;
      }

      res.json({
        saved: true,
        configured: true,
        validatedAt: lockOutcome.validatedAt,
        activeGateway: lockOutcome.activeGateway,
        autoActivated: true,
        unlocked: false,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to save gateway credentials.';
      res.status(400).json({ error: message });
    }
  }

  app.post('/api/payments/gateway-setup/test', handleGatewayTest);
  app.put('/api/payments/gateway-setup/:provider/credentials', handleGatewaySaveCredentials);
  app.post('/api/admin/payment-gateways/test', handleGatewayTest);
  app.put('/api/admin/payment-gateways/:provider/credentials', handleGatewaySaveCredentials);

  app.post('/api/payments/initialize', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Please log in with Google or email to start a payment.' });
        return;
      }
      if (authResult.user.signInProvider === 'anonymous') {
        res.status(403).json({ error: 'Please sign in with Google or email (not guest mode) to start a payment.' });
        return;
      }
      const uid = authResult.user.uid;
      const rawUserEmail = (authResult.user.email || '').trim();
      const email = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(rawUserEmail)
        ? rawUserEmail
        : 'member@wanluomovies.com';
      const displayName = authResult.user.displayName || 'Member User';
      let provider: PaymentGatewayId | null = null;
      let credentials: PaymentGatewayCredentials | null = null;
      let storeGateways: PaymentGatewayDefinition[] = [];

      try {
        const store = await readGatewayStore();
        storeGateways = store.gateways;
        if (
          store.credentials[DEFAULT_PAYMENT_GATEWAY_ID] &&
          store.validatedAt[DEFAULT_PAYMENT_GATEWAY_ID] &&
          resolveGatewayDefinition(DEFAULT_PAYMENT_GATEWAY_ID, store.gateways)
        ) {
          provider = DEFAULT_PAYMENT_GATEWAY_ID;
          credentials = store.credentials[DEFAULT_PAYMENT_GATEWAY_ID];
        }
      } catch {
        // Fallback to environment credentials
      }

      if (!provider || !credentials) {
        const pesajetEnvCreds = getPesajetEnvCredentials();
        if (pesajetEnvCreds) {
          provider = DEFAULT_PAYMENT_GATEWAY_ID;
          credentials = pesajetEnvCreds;
        } else {
          provider = null;
          credentials = null;
        }
      }

      if (!provider || !credentials) {
        res.status(503).json({
          error: 'PesaJet is not configured on this server. Ask the owner to save PesaJet API keys or set PESAJET_PUBLIC_KEY and PESAJET_SECRET_KEY.',
        });
        return;
      }
      const body = req.body as {
        splitToken?: unknown;
        planId?: unknown;
        customAmount?: unknown;
        currency?: unknown;
        note?: unknown;
        description?: unknown;
        phone?: unknown;
        network?: unknown;
        movieId?: unknown;
        movieTitle?: unknown;
      };
      const details = resolveGatewayDefinition(provider, storeGateways);
      if (!details) {
        res.status(503).json({ error: 'Selected payment gateway is unavailable.' });
        return;
      }
      if (details.phoneRequired && !(typeof body.phone === 'string' && body.phone.trim())) {
        res.status(400).json({ error: `Enter your mobile money phone number to pay with ${details.name}.` });
        return;
      }
      const origin = resolvePublicOrigin(req);

      const rawSplitToken = typeof body.splitToken === 'string' ? body.splitToken.trim() : '';
      const existingSplit = rawSplitToken
        ? verifySignedSplitPaymentSession(rawSplitToken, uid)
        : null;
      if (existingSplit && existingSplit.provider !== provider) {
        res.status(400).json({ error: 'Active payment gateway changed during split payment.' });
        return;
      }

      let planId: CheckoutPlanId;
      let currency: string;
      let totalAmount: number;
      let requestedTrancheTarget: number;
      let cleanNote = '';
      let movieId = '';
      let movieTitle = '';
      let resolvedPlanLabel: string;
      let accessType: PlanAccessType | undefined;
      let durationMinutes: number | undefined;

      if (existingSplit) {
        const remainingAmount = Math.max(
          0,
          Math.round((existingSplit.totalAmount - existingSplit.paidAmount) * 100) / 100
        );
        if (remainingAmount <= 0) {
          res.status(400).json({ error: 'This split payment has already been fully paid.' });
          return;
        }
        planId = existingSplit.planId as CheckoutPlanId;
        currency = existingSplit.currency;
        totalAmount = existingSplit.totalAmount;
        requestedTrancheTarget = Math.min(remainingAmount, existingSplit.maxTrancheAmount);
        cleanNote = existingSplit.note || '';
        movieId = existingSplit.movieId || '';
        movieTitle = existingSplit.movieTitle || '';
        resolvedPlanLabel = existingSplit.planLabel;
        accessType = existingSplit.accessType as PlanAccessType | undefined;
        durationMinutes = existingSplit.durationMinutes;
      } else {
        const rawPlanId = String(body.planId || '').trim() as CheckoutPlanId;
        const pricingAuthToken =
          extractBearerHeaderOnly(req) || extractFirebaseHeaderOnly(req) || undefined;
        const planCatalog = await getLiveUgandaPlanCatalog(pricingAuthToken);
        const isCustomAmount = rawPlanId === 'custom-amount';
        const selectedPlan = !isCustomAmount && Object.hasOwn(planCatalog, rawPlanId)
          ? planCatalog[rawPlanId]
          : undefined;
        if (!isCustomAmount && !selectedPlan) {
          res.status(400).json({ error: 'Invalid payment plan selected.' });
          return;
        }
        planId = rawPlanId;
        currency = isCustomAmount ? normalizePaymentCurrency(body.currency) : 'UGX';
        if (isCustomAmount) {
          try {
            totalAmount = normalizePaymentAmount(body.customAmount);
          } catch (err) {
            res.status(400).json({
              error: err instanceof Error ? err.message : 'Enter a valid positive payment amount.',
            });
            return;
          }
        } else {
          totalAmount = selectedPlan!.amountUgx;
          accessType = selectedPlan!.accessType;
          durationMinutes = selectedPlan!.durationMinutes;
        }
        requestedTrancheTarget = totalAmount;

        const rawNote =
          typeof body.note === 'string'
            ? body.note
            : typeof body.description === 'string'
            ? body.description
            : '';
        cleanNote = rawNote.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 48);

        const rawMovieId = typeof body.movieId === 'string' ? body.movieId.trim() : '';
        movieId = /^[a-zA-Z0-9_-]{1,128}$/.test(rawMovieId) ? rawMovieId : '';
        movieTitle =
          typeof body.movieTitle === 'string' ? body.movieTitle.trim().slice(0, 120) : '';
        if (selectedPlan?.accessType === 'per-movie' && !movieId) {
          res.status(400).json({ error: 'Select a movie or series to unlock for Per Movie checkout.' });
          return;
        }
        resolvedPlanLabel = isCustomAmount
          ? `${cleanNote || 'Custom Payment'} · ${formatDisplayAmount(totalAmount)} ${currency}`.slice(0, 80)
          : selectedPlan!.accessType === 'per-movie' && movieTitle
          ? `${selectedPlan!.title} (${movieTitle.slice(0, 36)}) · ${totalAmount.toLocaleString()} UGX`.slice(0, 80)
          : selectedPlan!.label;
      }

      const probeResult = await probeAndStartGatewayPayment({
        provider,
        credentials,
        requestedAmount: requestedTrancheTarget,
        currency,
        buildAttempt: (trancheAmount) => {
          const reference = createPesapalMerchantReference(uid, planId, trancheAmount, currency);
          const payerPhone = normalizeSubscriptionPhone(body.phone);
          const orderClaims = {
            version: 1 as const,
            provider,
            uid,
            planId,
            planLabel: resolvedPlanLabel,
            ...(accessType ? { accessType } : {}),
            ...(durationMinutes ? { durationMinutes } : {}),
            amountUgx: trancheAmount,
            currency,
            ...(movieId ? { movieId } : {}),
            ...(movieTitle ? { movieTitle } : {}),
            ...(payerPhone ? { payerPhone } : {}),
            reference,
            issuedAt: Date.now(),
          };
          const callbackToken = createSignedPaymentOrder(orderClaims);
          const callbackUrl = `${origin}/?payment_gateway=${encodeURIComponent(provider)}&payment_order=${encodeURIComponent(callbackToken)}`;
          const isPartial = existingSplit !== null || trancheAmount < totalAmount;
          const partPrefix = isPartial ? `Part ${existingSplit ? existingSplit.completedPaymentIds.length + 1 : 1}: ` : '';
          const gatewayDescription =
            planId === 'custom-amount'
              ? cleanNote
                ? `${partPrefix}wanluomovies: ${cleanNote}`
                : `${partPrefix}wanluomovies payment (${formatDisplayAmount(trancheAmount)} ${currency})`
              : `${partPrefix}${resolvedPlanLabel}`;
          return {
            context: { orderClaims },
            input: {
              provider,
              gateway: details,
              credentials,
              amountUgx: trancheAmount,
              currency,
              description: gatewayDescription.slice(0, 100),
              email,
              displayName,
              customerId: uid,
              phone: typeof body.phone === 'string' ? body.phone : undefined,
              network:
                body.network === 'airtel'
                  ? 'airtel'
                  : body.network === 'mtn'
                  ? 'mtn'
                  : undefined,
              reference,
              callbackUrl,
              ipnUrl: `${origin}/api/pesajet/webhook`,
            },
          };
        },
      });

      const orderToken = createSignedPaymentOrder({
        ...probeResult.context.orderClaims,
        providerReference: probeResult.started.providerReference,
      });

      const isSplitPayment = Boolean(existingSplit) || probeResult.wasSplit;
      let nextSplitToken: string | null = null;
      let splitProgress: SplitPaymentProgress | null = null;

      if (isSplitPayment) {
        const effectiveMaxTranche = existingSplit
          ? Math.min(existingSplit.maxTrancheAmount, probeResult.trancheAmount)
          : probeResult.maxTrancheAmount ?? probeResult.trancheAmount;
        const paidAmount = existingSplit ? existingSplit.paidAmount : 0;
        const completedPaymentIds = existingSplit ? existingSplit.completedPaymentIds : [];
        const remainingAmount = Math.max(
          0,
          Math.round((totalAmount - paidAmount) * 100) / 100
        );
        const remainingParts = Math.max(
          1,
          Math.ceil(Math.round(remainingAmount * 100) / Math.round(effectiveMaxTranche * 100))
        );
        const currentPart = completedPaymentIds.length + 1;
        const totalParts = completedPaymentIds.length + remainingParts;

        nextSplitToken = createSignedSplitPaymentSession({
          uid,
          provider,
          planId,
          planLabel: resolvedPlanLabel,
          ...(accessType ? { accessType } : {}),
          ...(durationMinutes ? { durationMinutes } : {}),
          totalAmount,
          paidAmount,
          maxTrancheAmount: effectiveMaxTranche,
          currency,
          ...(cleanNote ? { note: cleanNote } : {}),
          ...(movieId ? { movieId } : {}),
          ...(movieTitle ? { movieTitle } : {}),
          completedPaymentIds,
          issuedAt: existingSplit?.issuedAt ?? Date.now(),
        });

        splitProgress = {
          currentPart,
          totalParts,
          totalAmount,
          paidAmount,
          remainingAmount,
          trancheAmount: probeResult.trancheAmount,
          maxTrancheAmount: effectiveMaxTranche,
          completedPaymentIds,
        };
      }

      res.json({
        provider,
        providerName: details.name,
        mode: probeResult.started.mode,
        redirectUrl: probeResult.started.redirectUrl || null,
        providerReference: probeResult.started.providerReference,
        orderToken,
        planId,
        planLabel: resolvedPlanLabel,
        ...(accessType ? { accessType } : {}),
        ...(durationMinutes ? { durationMinutes } : {}),
        amountUgx: probeResult.trancheAmount,
        totalAmount,
        currency,
        isSplitPayment,
        splitToken: nextSplitToken,
        splitProgress,
        movieId: movieId || null,
        movieTitle: movieTitle || null,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to start payment.';
      const statusCode = message.includes('not configured') ? 503 : 502;
      console.error(`[payments/initialize] failed (HTTP ${statusCode}): ${message.slice(0, 240)}`);
      res.status(statusCode).json({ error: message });
    }
  });

  app.post('/api/payments/status', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication is required to verify a payment.' });
        return;
      }
      if (authResult.user.signInProvider === 'anonymous') {
        res.status(403).json({ error: 'Sign in with Google or email to verify a payment.' });
        return;
      }
      const body = req.body as {
        orderToken?: unknown;
        providerReference?: unknown;
        splitToken?: unknown;
      };
      const token = typeof body?.orderToken === 'string' ? body.orderToken : '';
      const order = verifySignedPaymentOrder(token, authResult.user.uid);
      const rawSplitToken = typeof body?.splitToken === 'string' ? body.splitToken.trim() : '';
      const splitSession = rawSplitToken
        ? verifySignedSplitPaymentSession(rawSplitToken, authResult.user.uid)
        : null;
      if (
        splitSession &&
        (splitSession.provider !== order.provider ||
          splitSession.planId !== order.planId ||
          normalizePaymentCurrency(splitSession.currency) !== normalizePaymentCurrency(order.currency))
      ) {
        res.status(403).json({ error: 'Split payment session does not match this transaction.' });
        return;
      }

      const store = await readGatewayStore();
      const gatewayDef = resolveGatewayDefinition(order.provider, store.gateways);
      const rawProviderRef =
        typeof body.providerReference === 'string' && body.providerReference.trim()
          ? body.providerReference.trim()
          : '';
      const providerReference = rawProviderRef || order.providerReference || '';
      if (
        !providerReference ||
        providerReference.length > 256 ||
        providerReference.includes('..') ||
        !/^[a-zA-Z0-9._:-]+$/.test(providerReference)
      ) {
        res.status(400).json({ error: 'A valid payment reference is required.' });
        return;
      }
      if (order.providerReference && providerReference !== order.providerReference) {
        res.status(403).json({ error: 'Payment reference does not match this order.' });
        return;
      }
      let credentials =
        store.credentials[order.provider] && store.validatedAt[order.provider]
          ? store.credentials[order.provider]
          : undefined;
      if (!credentials && order.provider === 'pesajet') {
        credentials = getPesajetEnvCredentials() || undefined;
      }
      if (!credentials) {
        res.status(503).json({ error: `${gatewayDef?.name || 'Payment gateway'} credentials are unavailable.` });
        return;
      }
      const webhookEvent =
        order.provider === 'pesajet'
          ? pesajetWebhookEvents.get(providerReference) || pesajetWebhookEvents.get(order.reference)
          : undefined;
      const webhookCompletedCandidate =
        webhookEvent && webhookEvent.status === 'COMPLETED'
          ? {
              verified: true,
              status: 'COMPLETED',
              amount: webhookEvent.amount,
              currency: webhookEvent.currency,
              reference: webhookEvent.reference,
              alternateReferences: webhookEvent.alternateReferences,
              reason: null as string | null,
            }
          : null;
      const webhookFailedCandidate =
        webhookEvent && webhookEvent.status === 'FAILED'
          ? {
              verified: false,
              status: 'FAILED',
              amount: webhookEvent.amount,
              currency: webhookEvent.currency,
              reference: webhookEvent.reference,
              alternateReferences: webhookEvent.alternateReferences,
              reason: webhookEvent.reason || null,
            }
          : null;
      const verifyOrderStatus = (candidate: GatewayPaymentStatus): boolean =>
        !splitSession && order.planId !== 'custom-amount'
          ? isChosenPlanPaymentVerified(order, candidate)
          : isGatewayPaymentVerified(order, candidate);
      const status =
        webhookCompletedCandidate && verifyOrderStatus(webhookCompletedCandidate)
          ? webhookCompletedCandidate
          : webhookFailedCandidate
          ? webhookFailedCandidate
          : await queryGatewayPayment(
              order.provider,
              credentials,
              providerReference,
              gatewayDef,
              order.reference
            );
      const failureReason =
        status.reason ||
        (status.status === 'FAILED' || webhookEvent?.status === 'FAILED'
          ? webhookEvent?.reason || null
          : null);
      const effectiveStatus =
        !status.verified && status.status === 'PENDING' && webhookEvent?.status === 'FAILED'
          ? 'FAILED'
          : status.status;
      const verified = verifyOrderStatus(status);
      if (
        verified &&
        !splitSession &&
        order.planId !== 'custom-amount' &&
        (status.amount === null ||
          !Number.isFinite(status.amount) ||
          Math.round(status.amount * 100) !== Math.round(order.amountUgx * 100))
      ) {
        console.warn('[payment-verify] Unlocked chosen plan despite amount mismatch:', {
          provider: order.provider,
          planId: order.planId,
          receivedAmount: status.amount,
          expectedAmount: order.amountUgx,
        });
      }
      let effectiveReason = failureReason;
      if (!verified && status.verified) {
        const expectedCurrency = normalizePaymentCurrency(order.currency);
        const receivedCurrency = status.currency?.toUpperCase() || null;
        const candidateRefs = [
          ...(typeof status.reference === 'string' && status.reference.trim()
            ? [status.reference.trim()]
            : []),
          ...(Array.isArray(status.alternateReferences)
            ? status.alternateReferences.filter((r) => typeof r === 'string' && r.trim())
            : []),
        ];
        const amountMatch =
          status.amount !== null &&
          Number.isFinite(status.amount) &&
          Math.round(status.amount * 100) === Math.round(order.amountUgx * 100);
        const currencyMatch = receivedCurrency === expectedCurrency;
        const refMatch =
          candidateRefs.includes(order.reference) ||
          (Boolean(order.providerReference) && candidateRefs.includes(order.providerReference!));
        const mismatchParts: string[] = [];
        if (!amountMatch) {
          mismatchParts.push(`amount (received ${status.amount ?? 'missing'}, expected ${order.amountUgx})`);
        }
        if (!currencyMatch) {
          mismatchParts.push(`currency (received ${receivedCurrency ?? 'missing'}, expected ${expectedCurrency})`);
        }
        if (!refMatch) {
          mismatchParts.push('reference mismatch');
        }
        console.warn('[payment-verify] Provider confirmed payment but order check failed:', {
          provider: order.provider,
          planId: order.planId,
          mismatches: mismatchParts,
        });
        effectiveReason =
          mismatchParts.length > 0
            ? `Payment was confirmed by the provider, but verification failed due to ${mismatchParts.join(', ')}. Please contact support.`
            : 'Payment was confirmed by the provider, but order verification did not match. Please contact support.';
      }
      const paymentId = `payment-${crypto.createHash('sha256').update(`${order.provider}:${order.reference}`).digest('hex').slice(0, 40)}`;
      if (verified) {
        const replayKey = `gateway:${order.provider}:${providerReference}`;
        if (!paymentReplayGuard.claim(replayKey, authResult.user.uid)) {
          res.status(409).json({
            error: 'This payment reference has already been claimed by another account.',
          });
          return;
        }
      }

      if (splitSession) {
        if (!verified) {
          const remainingAmount = Math.max(
            0,
            Math.round((splitSession.totalAmount - splitSession.paidAmount) * 100) / 100
          );
          const remainingParts = remainingAmount > 0
            ? Math.max(
                1,
                Math.ceil(Math.round(remainingAmount * 100) / Math.round(splitSession.maxTrancheAmount * 100))
              )
            : 0;
          res.json({
            verified: false,
            status: effectiveStatus,
            reason: effectiveReason,
            amount: status.amount,
            requestedAmount: order.amountUgx,
            totalAmount: splitSession.totalAmount,
            currency: status.currency || normalizePaymentCurrency(splitSession.currency),
            planId: null,
            planLabel: null,
            paymentId: null,
            isSplitPayment: true,
            splitComplete: false,
            nextSplitToken: rawSplitToken,
            splitProgress: {
              currentPart: splitSession.completedPaymentIds.length + 1,
              totalParts: splitSession.completedPaymentIds.length + remainingParts,
              totalAmount: splitSession.totalAmount,
              paidAmount: splitSession.paidAmount,
              remainingAmount,
              trancheAmount: order.amountUgx,
              maxTrancheAmount: splitSession.maxTrancheAmount,
              completedPaymentIds: splitSession.completedPaymentIds,
            },
            movieId: null,
            movieTitle: null,
          });
          return;
        }

        const alreadyRecorded = splitSession.completedPaymentIds.includes(paymentId);
        const trancheAmount = normalizePaymentAmount(order.amountUgx);
        const nextCompleted = alreadyRecorded
          ? splitSession.completedPaymentIds
          : [...splitSession.completedPaymentIds, paymentId];
        const nextPaidAmount = alreadyRecorded
          ? splitSession.paidAmount
          : Math.min(
              splitSession.totalAmount,
              Math.round((splitSession.paidAmount + trancheAmount) * 100) / 100
            );
        const remainingAmount = Math.max(
          0,
          Math.round((splitSession.totalAmount - nextPaidAmount) * 100) / 100
        );
        const splitComplete = remainingAmount === 0;
        const remainingParts = remainingAmount > 0
          ? Math.max(
              1,
              Math.ceil(Math.round(remainingAmount * 100) / Math.round(splitSession.maxTrancheAmount * 100))
            )
          : 0;
        const totalParts = nextCompleted.length + remainingParts;
        const nextSplitToken = createSignedSplitPaymentSession({
          uid: splitSession.uid,
          provider: splitSession.provider,
          planId: splitSession.planId,
          planLabel: splitSession.planLabel,
          ...(splitSession.accessType ? { accessType: splitSession.accessType } : {}),
          ...(splitSession.durationMinutes ? { durationMinutes: splitSession.durationMinutes } : {}),
          totalAmount: splitSession.totalAmount,
          paidAmount: nextPaidAmount,
          maxTrancheAmount: splitSession.maxTrancheAmount,
          currency: splitSession.currency,
          ...(splitSession.note ? { note: splitSession.note } : {}),
          ...(splitSession.movieId ? { movieId: splitSession.movieId } : {}),
          ...(splitSession.movieTitle ? { movieTitle: splitSession.movieTitle } : {}),
          completedPaymentIds: nextCompleted,
          issuedAt: splitSession.issuedAt,
        });

        if (!alreadyRecorded) {
          await creditVerifiedPaymentToWallet({
            paymentId,
            payerUid: authResult.user.uid,
            payerEmail: authResult.user.email || '',
            planId: splitSession.planId,
            planLabel: splitSession.planLabel,
            provider: order.provider,
            grossAmount: trancheAmount,
            currency: status.currency || normalizePaymentCurrency(splitSession.currency),
            isSplitPayment: true,
          }).catch((err) => {
            console.error('Wallet split credit failed:', err);
          });
        }

        if (splitComplete) {
          await recordVerifiedAgentSubscription(
            authResult.user.uid,
            splitSession.planId,
            splitSession.planLabel,
            splitSession.accessType,
            splitSession.durationMinutes
          );
          await recordServerConfirmedSubscription({
            id: paymentId,
            userId: authResult.user.uid,
            userEmail: authResult.user.email || '',
            planId: splitSession.planId,
            planLabel: splitSession.planLabel,
            amountUgx: splitSession.totalAmount,
            phoneNumber: order.payerPhone || null,
            movieId: splitSession.movieId || null,
            movieTitle: splitSession.movieTitle || null,
            accessType: splitSession.accessType,
            durationMinutes: splitSession.durationMinutes,
          }).catch((err) => {
            console.error('Confirmed split subscription save failed:', err);
          });
        }

        res.json({
          verified: true,
          status: status.status,
          amount: splitComplete ? splitSession.totalAmount : trancheAmount,
          trancheAmount,
          requestedAmount: order.amountUgx,
          totalAmount: splitSession.totalAmount,
          currency: status.currency || normalizePaymentCurrency(splitSession.currency),
          planId: splitSession.planId,
          planLabel: splitSession.planLabel,
          accessType: splitSession.accessType || null,
          durationMinutes: splitSession.durationMinutes ?? null,
          paymentId,
          completedPaymentIds: nextCompleted,
          isSplitPayment: true,
          splitComplete,
          nextSplitToken,
          splitProgress: {
            currentPart: nextCompleted.length,
            totalParts,
            totalAmount: splitSession.totalAmount,
            paidAmount: nextPaidAmount,
            remainingAmount,
            trancheAmount,
            maxTrancheAmount: splitSession.maxTrancheAmount,
            completedPaymentIds: nextCompleted,
          },
          movieId: splitSession.movieId || null,
          movieTitle: splitSession.movieTitle || null,
          payerPhone: order.payerPhone || null,
        });
        return;
      }

      if (verified) {
        const creditedAmount =
          status.amount !== null && Number.isFinite(status.amount) && status.amount > 0
            ? normalizePaymentAmount(status.amount)
            : normalizePaymentAmount(order.amountUgx);
        await creditVerifiedPaymentToWallet({
          paymentId,
          payerUid: authResult.user.uid,
          payerEmail: authResult.user.email || '',
          planId: order.planId,
          planLabel: order.planLabel,
          provider: order.provider,
          grossAmount: creditedAmount,
          currency: status.currency || normalizePaymentCurrency(order.currency),
          isSplitPayment: false,
        }).catch((err) => {
          console.error('Wallet credit failed:', err);
        });
        await recordVerifiedAgentSubscription(
          authResult.user.uid,
          order.planId,
          order.planLabel,
          order.accessType,
          order.durationMinutes
        );
        await recordServerConfirmedSubscription({
          id: paymentId,
          userId: authResult.user.uid,
          userEmail: authResult.user.email || '',
          planId: order.planId,
          planLabel: order.planLabel,
          amountUgx: creditedAmount,
          phoneNumber: order.payerPhone || null,
          movieId: order.movieId || null,
          movieTitle: order.movieTitle || null,
          accessType: order.accessType,
          durationMinutes: order.durationMinutes,
        }).catch((err) => {
          console.error('Confirmed subscription save failed:', err);
        });
      }

      res.json({
        verified,
        status: verified ? status.status : effectiveStatus,
        reason: verified ? null : effectiveReason,
        amount: status.amount,
        requestedAmount: order.amountUgx,
        totalAmount: order.amountUgx,
        currency: status.currency || normalizePaymentCurrency(order.currency),
        planId: verified ? order.planId : null,
        planLabel: verified ? order.planLabel : null,
        accessType: verified ? order.accessType || null : null,
        durationMinutes: verified ? order.durationMinutes ?? null : null,
        paymentId: verified ? paymentId : null,
        isSplitPayment: false,
        splitComplete: verified,
        nextSplitToken: null,
        splitProgress: null,
        movieId: verified ? order.movieId || null : null,
        movieTitle: verified ? order.movieTitle || null : null,
        payerPhone: verified ? order.payerPhone || null : null,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to verify payment status.';
      res.status(message.includes('does not belong') || message.includes('does not match') ? 403 : 400).json({ error: message });
    }
  });

  app.get('/api/admin/subscriptions', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required to view confirmed subscriptions.' });
        return;
      }
      await ensureConfirmedSubscriptionsLoaded();
      const subscriptions = Array.from(confirmedSubscriptionsById.values()).sort(
        (a, b) => b.createdAtMs - a.createdAtMs
      );
      res.json({ subscriptions });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load confirmed subscriptions.',
      });
    }
  });

  app.patch('/api/admin/subscriptions/:id', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required to update subscriptions.' });
        return;
      }
      const targetId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      const rawStatus = (req.body as { status?: unknown } | undefined)?.status;
      if (rawStatus !== 'active' && rawStatus !== 'paused' && rawStatus !== 'revoked') {
        res.status(400).json({ error: 'Invalid subscription status.' });
        return;
      }
      await ensureConfirmedSubscriptionsLoaded();
      const existing = confirmedSubscriptionsById.get(targetId);
      if (!existing) {
        res.status(404).json({ error: 'Subscription not found.' });
        return;
      }
      const updated: ServerConfirmedSubscriptionEntry = {
        ...existing,
        status: rawStatus,
        updatedAtMs: Date.now(),
      };
      confirmedSubscriptionsById.set(targetId, updated);
      await flushConfirmedSubscriptions();
      res.json({ subscription: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to update subscription.',
      });
    }
  });

  app.delete('/api/admin/subscriptions/:id', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required to delete subscriptions.' });
        return;
      }
      const targetId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      await ensureConfirmedSubscriptionsLoaded();
      if (!confirmedSubscriptionsById.has(targetId)) {
        res.status(404).json({ error: 'Subscription not found.' });
        return;
      }
      confirmedSubscriptionsById.delete(targetId);
      await flushConfirmedSubscriptions();
      res.json({ ok: true, id: targetId });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to delete subscription.',
      });
    }
  });

  app.all(
    ['/api/pesapal', '/api/pesapal/*', '/api/admin/pesapal', '/api/admin/pesapal/*'],
    (_req: Request, res: Response) => {
      res.status(410).json({ error: 'This payment gateway has been removed. Use PesaJet.' });
    }
  );


  const liveTvResolveCache = new Map<
    string,
    { embedUrl: string; videoId: string | null; channelId: string | null; expiresAt: number }
  >();

  const LIVE_TV_FALLBACKS: Record<string, { videoId?: string; channelId: string }> = {
    '@ubctvuganda': { videoId: 'cps8q5tq8n8', channelId: 'UCvTflPL_YBQdrHcKFI5xdYg' },
    '@ntvuganda': { videoId: 'v_BwtAA7bAQ', channelId: 'UCwga1dPCqBddbtq5KYRii2g' },
    '@nbstvuganda': { channelId: 'UCMSOrdwslAbPmN4w-Z74iyA' },
    '@babatvuganda': { channelId: 'UCilQ77_bUV7m9fFAmyfB9hQ' },
    '@fortportaltv': { channelId: 'UCQGRawWMS8jno18GFeQ_LgQ' },
    '@bstvuganda': { channelId: 'UCLow3n2YYNrPur6NXfPNlKw' },
    '@urbantvug': { channelId: 'UCqJSBnqDztfYU_Jr2Kh3MZg' },
    '@kktvuganda': { channelId: 'UC2iJDWidGc4emPOpxY8J1LA' },
    '@dreamtvuganda': { channelId: 'UCdYqHXY6ukU5ynQqNfwGnrA' },
    '@alphatvuganda': { channelId: 'UCLY-Dm6G8G1C7N2QheFIumA' },
    '@doxatvuganda': { channelId: 'UCMdRHgEusVNAyo_1hvSvNWQ' },
    '@channel44tvug': { channelId: 'UCkBo_jlEnNb_rNem4MoDCtg' },
    '@salttv': { channelId: 'UCcBQ3sD2vzi61eZNTSUMmtQ' },
    '@bukeddetv': { videoId: 'yoU_fRqEJxo', channelId: '' },
    '@zeeworldofficial': { channelId: 'UC2rGgmxTWI5R1_cgmnyt6rQ' },
    '@starlifeafrica': { channelId: 'UCagD2RaFbRSOrnChJzdIO3w' },
    '@espn': { channelId: 'UCiWLfSweyRNmLpgEHekhoAg' },
    '@espnfc': { channelId: 'UC6c1z7bA__85CIWZ_jpCK-Q' },
    '@natgeo': { channelId: 'UCpVm7bg6pXKo1Pr6k5kxG9A' },
    '@natgeoanimals': { channelId: 'UCDPk9MG2RexnOMGTD-YnSnA' },
    '@discovery': { channelId: 'UCqOoboPm3uhY_YXhvhmL-WA' },
    '@channelstelevision': { channelId: 'UCEXGDNclvmg6RW0vipJYsTQ' },
    '@nickelodeon': { channelId: 'UC5M_h2S8Ldoc9M6f7B-_m6A' },
    '@cbeebies': { channelId: 'UC0fXNmjDoC7ckPyT6qM8Urw' },
    '@channelo': { channelId: 'UC84g8KMFQQH-_SgYz31duIg' },
    '@tbn': { channelId: 'UCq1BLq3MpYj0-77WKQPu5Cg' },
    '@emmanueltv': { channelId: 'UC-YEJTkeSsHXSYEuKcbJLGQ' },
  };

  app.get('/api/live-tv/resolve', async (req: Request, res: Response) => {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl || rawUrl.length > 300) {
      res.status(400).json({ error: 'Missing or invalid live TV URL.' });
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'Invalid URL.' });
      return;
    }

    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol !== 'https:' || (host !== 'www.youtube.com' && host !== 'youtube.com')) {
      res.status(400).json({ error: 'Only official YouTube Live channel URLs can be resolved.' });
      return;
    }

    const handleMatch = /^\/(@[a-zA-Z0-9._-]+)\/live\/?$/i.exec(parsed.pathname);
    const channelMatch = /^\/channel\/(UC[a-zA-Z0-9_-]+)\/live\/?$/i.exec(parsed.pathname);
    if (!handleMatch && !channelMatch) {
      res.status(400).json({ error: 'URL must be a YouTube /@handle/live or /channel/UC.../live endpoint.' });
      return;
    }

    const cacheKey = parsed.pathname.toLowerCase();
    const cached = liveTvResolveCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ embedUrl: cached.embedUrl, videoId: cached.videoId, channelId: cached.channelId });
      return;
    }

    const handleKey = handleMatch ? handleMatch[1].toLowerCase() : '';
    const fallback = LIVE_TV_FALLBACKS[handleKey];
    let videoId: string | null = null;
    let channelId: string | null = channelMatch ? channelMatch[1] : fallback?.channelId || null;

    const ytHeaders = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9',
    };

    try {
      const upstream = await fetch(`https://www.youtube.com${parsed.pathname}`, {
        headers: ytHeaders,
        signal: AbortSignal.timeout(5500),
      });
      if (upstream.ok) {
        const html = await upstream.text();
        // Prefer canonical watch URL or active live player videoDetails rather than arbitrary page JSON IDs
        const canonicalWatchMatch =
          /<link[^>]+rel="canonical"[^>]+href="https:\/\/www\.youtube\.com\/watch\?v=([a-zA-Z0-9_-]{11})"/i.exec(
            html
          );
        const liveDetailsMatch =
          /"videoDetails":\{"videoId":"([a-zA-Z0-9_-]{11})"[\s\S]{0,600}?"isLive":true/.exec(html);
        const liveRendererMatch =
          /"videoId":"([a-zA-Z0-9_-]{11})"[\s\S]{0,400}?"isLiveNow":true/.exec(html);
        if (canonicalWatchMatch?.[1]) {
          videoId = canonicalWatchMatch[1];
        } else if (liveDetailsMatch?.[1]) {
          videoId = liveDetailsMatch[1];
        } else if (liveRendererMatch?.[1]) {
          videoId = liveRendererMatch[1];
        }
        const cidMatch =
          /channel_id=(UC[a-zA-Z0-9_-]+)/.exec(html) ||
          /"externalId":"(UC[a-zA-Z0-9_-]+)"/.exec(html) ||
          /<link[^>]+rel="canonical"[^>]+href="https:\/\/www\.youtube\.com\/channel\/(UC[a-zA-Z0-9_-]+)"/.exec(
            html
          ) ||
          /"browseId":"(UC[a-zA-Z0-9_-]+)"/.exec(html);
        if (cidMatch?.[1]) {
          channelId = cidMatch[1];
        }
      }
    } catch {
      // Use verified fallback below
    }

    if (!channelId && handleMatch?.[1]) {
      try {
        const chPage = await fetch(`https://www.youtube.com/${handleMatch[1]}`, {
          headers: ytHeaders,
          signal: AbortSignal.timeout(4000),
        });
        if (chPage.ok) {
          const chHtml = await chPage.text();
          const chCid =
            /"externalId":"(UC[a-zA-Z0-9_-]+)"/.exec(chHtml) ||
            /channel_id=(UC[a-zA-Z0-9_-]+)/.exec(chHtml) ||
            /"browseId":"(UC[a-zA-Z0-9_-]+)"/.exec(chHtml);
          if (chCid?.[1]) {
            channelId = chCid[1];
          }
        }
      } catch {
        // Ignore lookup error
      }
    }

    if (!videoId && channelId) {
      try {
        const rss = await fetch(
          `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`,
          { signal: AbortSignal.timeout(3000) }
        );
        if (rss.ok) {
          const xml = await rss.text();
          const rssVidMatch = /<yt:videoId>([a-zA-Z0-9_-]{11})<\/yt:videoId>/.exec(xml);
          if (rssVidMatch?.[1]) {
            videoId = rssVidMatch[1];
          }
        }
      } catch {
        // Fall through to live_stream channel embed
      }
    }

    const resolvedVideoId = videoId || fallback?.videoId || null;
    const embedUrl = resolvedVideoId
      ? `https://www.youtube.com/embed/${encodeURIComponent(resolvedVideoId)}?autoplay=1&playsinline=1&rel=0`
      : channelId
      ? `https://www.youtube.com/embed/live_stream?channel=${encodeURIComponent(channelId)}&autoplay=1&playsinline=1`
      : '';

    if (!embedUrl) {
      res.status(404).json({ error: 'Unable to resolve live broadcast stream.' });
      return;
    }

    liveTvResolveCache.set(cacheKey, {
      embedUrl,
      videoId: resolvedVideoId,
      channelId,
      expiresAt: Date.now() + 5 * 60 * 1000,
    });

    res.json({ embedUrl, videoId: resolvedVideoId, channelId });
  });

  const mediaDurationCache = new Map<string, { durationSeconds: number; expiresAt: number }>();

  function parseMp4MvhdDuration(buf: Buffer): number | null {
    const idx = buf.indexOf('mvhd');
    if (idx === -1 || idx + 24 >= buf.length) return null;
    const version = buf[idx + 4];
    if (version === 0) {
      const timescale = buf.readUInt32BE(idx + 16);
      const duration = buf.readUInt32BE(idx + 20);
      return timescale > 0 && duration > 0 ? duration / timescale : null;
    }
    if (version === 1 && idx + 36 < buf.length) {
      const timescale = buf.readUInt32BE(idx + 24);
      const durHi = buf.readUInt32BE(idx + 28);
      const durLo = buf.readUInt32BE(idx + 32);
      const duration = durHi * 4294967296 + durLo;
      return timescale > 0 && duration > 0 ? duration / timescale : null;
    }
    return null;
  }

  function parseMpegPsScrSeconds(buf: Buffer, fromEnd: boolean): number | null {
    const start = fromEnd ? buf.length - 12 : 0;
    const end = fromEnd ? 0 : buf.length - 12;
    for (let i = start; fromEnd ? i >= end : i <= end; i += fromEnd ? -1 : 1) {
      if (buf[i] === 0 && buf[i + 1] === 0 && buf[i + 2] === 1 && buf[i + 3] === 0xba) {
        const b0 = buf[i + 4];
        const b1 = buf[i + 5];
        const b2 = buf[i + 6];
        const b3 = buf[i + 7];
        const b4 = buf[i + 8];
        if ((b0 & 0xc0) === 0x40) {
          const scr =
            ((b0 & 0x38) >>> 3) * 0x40000000 +
            ((b0 & 0x03) << 28) +
            (b1 << 20) +
            ((b2 & 0xf8) << 12) +
            ((b2 & 0x03) << 13) +
            (b3 << 5) +
            ((b4 & 0xf8) >>> 3);
          return scr / 90000;
        }
      }
    }
    return null;
  }

  async function resolveGoogleDriveVideoDuration(fileId: string): Promise<number | null> {
    const downloadUrl = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(
      fileId
    )}&export=download&confirm=t`;

    try {
      const headRes = await fetch(downloadUrl, {
        headers: {
          Range: 'bytes=0-131071',
          'User-Agent': 'Mozilla/5.0',
        },
        signal: AbortSignal.timeout(5000),
      });

      if (headRes.ok || headRes.status === 206) {
        const headBuf = Buffer.from(await headRes.arrayBuffer());
        const mvhdHead = parseMp4MvhdDuration(headBuf);
        if (mvhdHead && Number.isFinite(mvhdHead) && mvhdHead > 0) {
          return mvhdHead;
        }

        const cr = headRes.headers.get('content-range') || '';
        const totalSize = Number(cr.split('/')[1] || 0);
        if (Number.isFinite(totalSize) && totalSize > 131072) {
          const startScr = parseMpegPsScrSeconds(headBuf, false);
          if (startScr !== null) {
            const tailStart = Math.max(0, totalSize - 65536);
            const tailRes = await fetch(downloadUrl, {
              headers: {
                Range: `bytes=${tailStart}-${totalSize - 1}`,
                'User-Agent': 'Mozilla/5.0',
              },
              signal: AbortSignal.timeout(5000),
            });
            if (tailRes.ok || tailRes.status === 206) {
              const tailBuf = Buffer.from(await tailRes.arrayBuffer());
              const endScr = parseMpegPsScrSeconds(tailBuf, true);
              if (endScr !== null && endScr > startScr) {
                return endScr - startScr;
              }
            }
          } else {
            const tailStart = Math.max(0, totalSize - 524288);
            const tailRes = await fetch(downloadUrl, {
              headers: {
                Range: `bytes=${tailStart}-${totalSize - 1}`,
                'User-Agent': 'Mozilla/5.0',
              },
              signal: AbortSignal.timeout(5000),
            });
            if (tailRes.ok || tailRes.status === 206) {
              const tailBuf = Buffer.from(await tailRes.arrayBuffer());
              const mvhdTail = parseMp4MvhdDuration(tailBuf);
              if (mvhdTail && Number.isFinite(mvhdTail) && mvhdTail > 0) {
                return mvhdTail;
              }
            }
          }
        }
      }
    } catch {
      // Fall back to ffprobe below
    }

    try {
      const { stdout } = await execFileAsync(
        'ffprobe',
        [
          '-v',
          'error',
          '-show_entries',
          'format=duration',
          '-of',
          'default=noprint_wrappers=1:nokey=1',
          downloadUrl,
        ],
        { timeout: 8000 }
      );
      const parsed = Number.parseFloat(String(stdout || '').trim());
      if (Number.isFinite(parsed) && parsed > 0) {
        return parsed;
      }
    } catch {
      // Duration metadata unavailable
    }
    return null;
  }

  app.get('/api/media/duration', async (req: Request, res: Response) => {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl || rawUrl.length > 400) {
      res.status(400).json({ error: 'Missing or invalid media URL.' });
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'Invalid URL.' });
      return;
    }

    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol !== 'https:') {
      res.status(400).json({ error: 'Only HTTPS media URLs can be resolved.' });
      return;
    }

    if (host === 'drive.google.com' || host === 'drive.usercontent.google.com') {
      const pathMatch = /^\/file\/d\/([a-zA-Z0-9_-]{10,120})/.exec(parsed.pathname);
      const idParam = parsed.searchParams.get('id') || '';
      const fileId = pathMatch?.[1] || (/^[a-zA-Z0-9_-]{10,120}$/.test(idParam) ? idParam : '');
      if (!fileId) {
        res.status(400).json({ error: 'URL must reference a specific Google Drive file ID.' });
        return;
      }

      const cacheKey = `gdrive:${fileId}`;
      const cached = mediaDurationCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        res.json({ durationSeconds: cached.durationSeconds });
        return;
      }

      const durationSeconds = await resolveGoogleDriveVideoDuration(fileId);
      if (!durationSeconds || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
        res.status(404).json({ error: 'Duration metadata unavailable for this video.' });
        return;
      }

      mediaDurationCache.set(cacheKey, {
        durationSeconds,
        expiresAt: Date.now() + 24 * 60 * 60 * 1000,
      });
      res.json({ durationSeconds });
      return;
    }

    if (
      host !== 'www.youtube.com' &&
      host !== 'youtube.com' &&
      host !== 'm.youtube.com' &&
      host !== 'youtu.be'
    ) {
      res.status(400).json({ error: 'Only YouTube or Google Drive video URLs can be resolved.' });
      return;
    }

    let videoId: string | null = null;
    if (host === 'youtu.be') {
      const m = /^\/([a-zA-Z0-9_-]{11})\/?$/.exec(parsed.pathname);
      videoId = m?.[1] || null;
    } else if (parsed.pathname === '/watch') {
      const v = parsed.searchParams.get('v') || '';
      if (/^[a-zA-Z0-9_-]{11}$/.test(v)) videoId = v;
    } else {
      const m = /^\/(?:shorts|embed)\/([a-zA-Z0-9_-]{11})\/?$/.exec(parsed.pathname);
      videoId = m?.[1] || null;
    }

    if (!videoId) {
      res.status(400).json({ error: 'URL must reference a specific YouTube video ID.' });
      return;
    }

    const cached = mediaDurationCache.get(videoId);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ durationSeconds: cached.durationSeconds });
      return;
    }

    try {
      const upstream = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        signal: AbortSignal.timeout(5500),
      });
      if (!upstream.ok) {
        res.status(404).json({ error: 'Unable to fetch video duration.' });
        return;
      }

      const html = await upstream.text();
      let durationSeconds = 0;
      const lenMatch = /"lengthSeconds":"(\d+)"/.exec(html);
      if (lenMatch?.[1]) {
        durationSeconds = Number(lenMatch[1]);
      } else {
        const msMatch = /"approxDurationMs":"(\d+)"/.exec(html);
        if (msMatch?.[1]) {
          durationSeconds = Math.round(Number(msMatch[1]) / 1000);
        }
      }

      if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
        res.status(404).json({ error: 'Duration metadata unavailable for this video.' });
        return;
      }

      mediaDurationCache.set(videoId, {
        durationSeconds,
        expiresAt: Date.now() + 24 * 60 * 60 * 1000,
      });
      res.json({ durationSeconds });
    } catch {
      res.status(502).json({ error: 'Unable to resolve video duration.' });
    }
  });

  app.post('/api/admin/resolve-poster', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        const hasMusicPass = await hasActiveMusicUploadPass(authResult.user.uid, authResult.idToken);
        if (!hasMusicPass) {
          res.status(403).json({ error: 'Admin or uploader access is required.' });
          return;
        }
      }

      const rawUrl = String((req.body as { url?: unknown } | undefined)?.url || '').trim();
      if (!rawUrl || rawUrl.length > 1500) {
        res.status(400).json({ error: 'Valid external URL is required.' });
        return;
      }

      if (isGoogleDriveFolderUrl(rawUrl)) {
        res.status(400).json({
          error:
            'This is a Google Drive folder link. Open the poster image file itself, set sharing to "Anyone with the link", and copy the file link.',
        });
        return;
      }

      const driveFileId = extractGoogleDriveFileId(rawUrl);
      if (driveFileId) {
        const driveImage = await fetchGoogleDriveImage(driveFileId, 5500);
        res.json({
          posterUrl: driveImage.canonicalUrl,
          sourceType: 'webpage',
          pageTitle: 'Google Drive Image',
        });
        return;
      }

      const fetched = await fetchExternalSafe(rawUrl, {
        accept: 'text/html,application/xhtml+xml,image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        maxBytes: 512 * 1024,
        timeoutMs: 8500,
        allowTruncateHtml: true,
      });

      if (!fetched.ok) {
        res.status(502).json({ error: `External page returned status ${fetched.status}.` });
        return;
      }

      const imageMime = detectImageContentType(fetched.buffer, fetched.contentType);
      if (imageMime) {
        res.json({
          posterUrl: fetched.finalUrl,
          sourceType: 'image',
        });
        return;
      }

      const isHtml =
        fetched.contentType.includes('text/html') ||
        fetched.contentType.includes('application/xhtml+xml') ||
        /^\s*(?:<!doctype\s+html|<html|<head|<meta)/i.test(
          fetched.buffer.subarray(0, 512).toString('utf8')
        );

      if (!isHtml) {
        res.status(415).json({ error: 'URL did not return a poster image or webpage.' });
        return;
      }

      const html = fetched.buffer.toString('utf8');
      const extracted = extractPosterFromHtml(html, fetched.finalUrl);
      if (!extracted.posterUrl) {
        res.status(404).json({ error: 'No poster image metadata was found on that webpage.' });
        return;
      }

      await assertPublicExternalUrl(extracted.posterUrl);
      res.json({
        posterUrl: extracted.posterUrl,
        sourceType: 'webpage',
        ...(extracted.pageTitle ? { pageTitle: extracted.pageTitle } : {}),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to resolve poster URL.';
      const status =
        message.includes('not allowed') || message.includes('Invalid') || message.includes('resolve the host')
          ? 400
          : 502;
      res.status(status).json({ error: message });
    }
  });

  interface ServerAgentRegistrationRecord {
    id: string;
    userId: string;
    userEmail: string;
    fullName: string;
    phone: string;
    location: string;
    businessName: string;
    status: 'pending' | 'approved' | 'rejected';
    createdAtMs: number;
    updatedAtMs: number;
  }

  const AGENT_REG_DATA_DIR = process.env.VERCEL
    ? path.join('/tmp', 'calmaleng-data')
    : path.resolve(process.cwd(), '.data');
  const AGENT_REG_FILE = path.join(AGENT_REG_DATA_DIR, 'agent-registrations.json');
  let agentRegWriteChain: Promise<unknown> = Promise.resolve();

  function enqueueAgentRegOp<T>(fn: () => Promise<T>): Promise<T> {
    const next = agentRegWriteChain.then(fn, fn);
    agentRegWriteChain = next.catch(() => undefined);
    return next;
  }

  async function readServerAgentRegistrations(): Promise<ServerAgentRegistrationRecord[]> {
    try {
      const raw = await fs.promises.readFile(AGENT_REG_FILE, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((item): item is ServerAgentRegistrationRecord => {
        if (!item || typeof item !== 'object') return false;
        const rec = item as Partial<ServerAgentRegistrationRecord>;
        return (
          typeof rec.id === 'string' &&
          /^[a-zA-Z0-9_-]{1,128}$/.test(rec.id) &&
          typeof rec.userId === 'string' &&
          rec.userId.length > 0 &&
          typeof rec.fullName === 'string' &&
          typeof rec.phone === 'string' &&
          typeof rec.location === 'string'
        );
      });
    } catch {
      return [];
    }
  }

  async function writeServerAgentRegistrations(records: ServerAgentRegistrationRecord[]): Promise<void> {
    await fs.promises.mkdir(AGENT_REG_DATA_DIR, { recursive: true });
    const tempPath = `${AGENT_REG_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs.promises.writeFile(tempPath, JSON.stringify(records, null, 2), 'utf8');
    await fs.promises.rename(tempPath, AGENT_REG_FILE);
  }

  app.get('/api/agent-registrations', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (authResult.user.signInProvider === 'anonymous') {
        res.status(403).json({ error: 'Please sign in with Google or email to view registrations.' });
        return;
      }

      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      const allRecords = await readServerAgentRegistrations();
      const visible = isAdminCaller
        ? allRecords
        : allRecords.filter((rec) => rec.userId === authResult.user.uid);
      const sorted = [...visible].sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      res.json({ registrations: sorted.slice(0, 200) });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load agent registrations.',
      });
    }
  });

  app.post('/api/agent-registrations', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Please sign in with Google or email to save your registration.' });
        return;
      }
      if (authResult.user.signInProvider === 'anonymous') {
        res.status(403).json({ error: 'Please sign in with Google or email (not guest mode) to save your registration.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const fullName = typeof body.fullName === 'string' ? body.fullName.trim().slice(0, 120) : '';
      const phone = typeof body.phone === 'string' ? body.phone.trim().slice(0, 32) : '';
      const location = typeof body.location === 'string' ? body.location.trim().slice(0, 120) : '';
      const businessName =
        typeof body.businessName === 'string' ? body.businessName.trim().slice(0, 120) : '';
      const requestedId = typeof body.id === 'string' ? body.id.trim() : '';

      if (!fullName) {
        res.status(400).json({ error: 'Enter your full name to save your agent registration.' });
        return;
      }
      if (phone.length < 7) {
        res.status(400).json({ error: 'Enter a valid Uganda mobile number (e.g. 0771234567).' });
        return;
      }
      if (!location) {
        res.status(400).json({ error: 'Enter your town or district (e.g. Kampala, Gulu, Lira).' });
        return;
      }

      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        const hasAgentSub = await hasActiveAgentSubscriptionOnServer(
          authResult.user.uid,
          authResult.idToken
        );
        if (!hasAgentSub) {
          res.status(403).json({
            error: 'Please subscribe to the Agent Pass first before saving your agent registration.',
            code: 'AGENT_SUBSCRIPTION_REQUIRED',
          });
          return;
        }
      }

      const requestedStatus =
        isAdminCaller &&
        (body.status === 'pending' || body.status === 'approved' || body.status === 'rejected')
          ? body.status
          : 'pending';
      const requestedEmail =
        isAdminCaller && typeof body.userEmail === 'string'
          ? body.userEmail.trim().slice(0, 200)
          : authResult.user.email.slice(0, 200);

      const safeId = /^[a-zA-Z0-9_-]{1,128}$/.test(requestedId)
        ? requestedId
        : `agent-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;

      const result = await enqueueAgentRegOp(async () => {
        const records = await readServerAgentRegistrations();
        const existingIndex = records.findIndex((item) => item.id === safeId);
        const now = Date.now();
        if (existingIndex >= 0) {
          const existing = records[existingIndex];
          if (existing.userId !== authResult.user.uid && !isAdminCaller) {
            return { conflict: true as const };
          }
          const updated: ServerAgentRegistrationRecord = {
            ...existing,
            userEmail: requestedEmail || existing.userEmail,
            fullName,
            phone,
            location,
            businessName,
            ...(isAdminCaller ? { status: requestedStatus } : {}),
            updatedAtMs: now,
          };
          records[existingIndex] = updated;
          await writeServerAgentRegistrations(records);
          return { conflict: false as const, record: updated };
        }

        const created: ServerAgentRegistrationRecord = {
          id: safeId,
          userId: authResult.user.uid,
          userEmail: requestedEmail,
          fullName,
          phone,
          location,
          businessName,
          status: requestedStatus,
          createdAtMs: now,
          updatedAtMs: now,
        };
        records.unshift(created);
        await writeServerAgentRegistrations(records);
        return { conflict: false as const, record: created };
      });

      if (result.conflict) {
        res.status(409).json({ error: 'Registration ID belongs to another user.' });
        return;
      }

      res.status(201).json({ registration: result.record });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to save registration right now.',
      });
    }
  });

  app.patch('/api/agent-registrations/:id', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required.' });
        return;
      }

      const rawId = String(req.params.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(rawId)) {
        res.status(400).json({ error: 'Invalid registration ID.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const hasStatus = body.status !== undefined;
      if (
        hasStatus &&
        body.status !== 'pending' &&
        body.status !== 'approved' &&
        body.status !== 'rejected'
      ) {
        res.status(400).json({ error: 'Status must be pending, approved, or rejected.' });
        return;
      }
      if (body.fullName !== undefined && (typeof body.fullName !== 'string' || !body.fullName.trim())) {
        res.status(400).json({ error: 'Full name cannot be empty.' });
        return;
      }
      if (body.phone !== undefined && (typeof body.phone !== 'string' || body.phone.trim().length < 7)) {
        res.status(400).json({ error: 'Enter a valid Uganda mobile number (minimum 7 characters).' });
        return;
      }
      if (body.location !== undefined && (typeof body.location !== 'string' || !body.location.trim())) {
        res.status(400).json({ error: 'Location cannot be empty.' });
        return;
      }

      const updated = await enqueueAgentRegOp(async () => {
        const records = await readServerAgentRegistrations();
        const idx = records.findIndex((item) => item.id === rawId);
        const now = Date.now();
        if (idx < 0) {
          const fullName = typeof body.fullName === 'string' ? body.fullName.trim().slice(0, 120) : '';
          const phone = typeof body.phone === 'string' ? body.phone.trim().slice(0, 32) : '';
          const location = typeof body.location === 'string' ? body.location.trim().slice(0, 120) : '';
          if (!fullName || phone.length < 7 || !location) {
            return null;
          }
          const created: ServerAgentRegistrationRecord = {
            id: rawId,
            userId: authResult.user.uid,
            userEmail:
              typeof body.userEmail === 'string'
                ? body.userEmail.trim().slice(0, 200)
                : authResult.user.email.slice(0, 200),
            fullName,
            phone,
            location,
            businessName:
              typeof body.businessName === 'string' ? body.businessName.trim().slice(0, 120) : '',
            status:
              body.status === 'approved' || body.status === 'rejected' ? body.status : 'pending',
            createdAtMs: now,
            updatedAtMs: now,
          };
          records.unshift(created);
          await writeServerAgentRegistrations(records);
          return created;
        }
        const existing = records[idx];
        records[idx] = {
          ...existing,
          ...(typeof body.fullName === 'string'
            ? { fullName: body.fullName.trim().slice(0, 120) }
            : {}),
          ...(typeof body.phone === 'string' ? { phone: body.phone.trim().slice(0, 32) } : {}),
          ...(typeof body.location === 'string'
            ? { location: body.location.trim().slice(0, 120) }
            : {}),
          ...(typeof body.businessName === 'string'
            ? { businessName: body.businessName.trim().slice(0, 120) }
            : {}),
          ...(typeof body.userEmail === 'string'
            ? { userEmail: body.userEmail.trim().slice(0, 200) }
            : {}),
          ...(hasStatus
            ? { status: body.status as ServerAgentRegistrationRecord['status'] }
            : {}),
          updatedAtMs: now,
        };
        await writeServerAgentRegistrations(records);
        return records[idx];
      });

      if (!updated) {
        res.status(404).json({ error: 'Registration not found on server.' });
        return;
      }
      res.json({ registration: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to update registration.',
      });
    }
  });

  app.delete('/api/agent-registrations/:id', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required.' });
        return;
      }

      const rawId = String(req.params.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(rawId)) {
        res.status(400).json({ error: 'Invalid registration ID.' });
        return;
      }

      await enqueueAgentRegOp(async () => {
        const records = await readServerAgentRegistrations();
        const next = records.filter((item) => item.id !== rawId);
        if (next.length !== records.length) {
          await writeServerAgentRegistrations(next);
        }
      });

      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to delete registration.',
      });
    }
  });

  // --- Live TV Viewer Phone Numbers ---
  interface ServerLiveTvPhoneRecord {
    id: string;
    userId: string;
    userEmail: string;
    displayName: string;
    phone: string;
    channelId: string;
    channelTitle: string;
    createdAtMs: number;
  }

  const LIVE_TV_PHONES_FILE = path.join(AGENT_REG_DATA_DIR, 'live-tv-phones.json');
  const LIVE_TV_PHONE_REGEX = /^[0-9+()\- ]{7,32}$/;
  const liveTvPhoneRateLimit = new Map<string, { count: number; resetAt: number }>();
  let liveTvPhoneQueue: Promise<unknown> = Promise.resolve();

  function enqueueLiveTvPhoneOp<T>(task: () => Promise<T>): Promise<T> {
    const next = liveTvPhoneQueue.then(task, task);
    liveTvPhoneQueue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  async function readServerLiveTvPhones(): Promise<ServerLiveTvPhoneRecord[]> {
    try {
      const raw = await fs.promises.readFile(LIVE_TV_PHONES_FILE, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((item): item is ServerLiveTvPhoneRecord => {
        if (!item || typeof item !== 'object') return false;
        const rec = item as Partial<ServerLiveTvPhoneRecord>;
        return (
          typeof rec.id === 'string' &&
          /^[a-zA-Z0-9_-]{1,128}$/.test(rec.id) &&
          typeof rec.phone === 'string' &&
          LIVE_TV_PHONE_REGEX.test(rec.phone)
        );
      });
    } catch {
      return [];
    }
  }

  async function writeServerLiveTvPhones(records: ServerLiveTvPhoneRecord[]): Promise<void> {
    await fs.promises.mkdir(AGENT_REG_DATA_DIR, { recursive: true });
    const tempPath = `${LIVE_TV_PHONES_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs.promises.writeFile(tempPath, JSON.stringify(records.slice(0, 1000), null, 2), 'utf8');
    await fs.promises.rename(tempPath, LIVE_TV_PHONES_FILE);
  }

  app.get('/api/live-tv-phones', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required.' });
        return;
      }
      const records = await readServerLiveTvPhones();
      const sorted = [...records].sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      res.json({ entries: sorted.slice(0, 500) });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load Live TV phone numbers.',
      });
    }
  });

  app.post('/api/live-tv-phones', async (req: Request, res: Response) => {
    try {
      const ipKey = String(req.ip || req.socket?.remoteAddress || 'unknown').slice(0, 64);
      const now = Date.now();
      const bucket = liveTvPhoneRateLimit.get(ipKey);
      if (bucket && now < bucket.resetAt) {
        if (bucket.count >= 25) {
          res.status(429).json({ error: 'Too many requests. Please try again in a minute.' });
          return;
        }
        bucket.count += 1;
      } else {
        liveTvPhoneRateLimit.set(ipKey, { count: 1, resetAt: now + 60_000 });
        if (liveTvPhoneRateLimit.size > 1000) {
          for (const [k, v] of liveTvPhoneRateLimit) {
            if (now >= v.resetAt) liveTvPhoneRateLimit.delete(k);
          }
        }
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const rawPhone = typeof body.phone === 'string' ? body.phone.trim() : '';
      const phone = rawPhone.replace(/[\s\-()]+/g, '');
      if (!/^\+256[2347]\d{8}$/.test(phone)) {
        res.status(400).json({
          error: 'Enter a valid Uganda phone number starting with +256 (e.g. +256 771 234 567).',
        });
        return;
      }

      const rawChannelId = typeof body.channelId === 'string' ? body.channelId.trim() : 'live-tv';
      const channelId = rawChannelId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128) || 'live-tv';
      const channelTitle =
        typeof body.channelTitle === 'string' && body.channelTitle.trim()
          ? body.channelTitle.trim().slice(0, 120)
          : 'Live TV';
      const requestedId = typeof body.id === 'string' ? body.id.trim() : '';
      const id = /^[a-zA-Z0-9_-]{1,128}$/.test(requestedId)
        ? requestedId
        : `ltv-${now.toString(36)}-${crypto.randomBytes(3).toString('hex')}`;

      const authResult = await verifyFirebaseToken(req).catch(() => null);
      const isMember = Boolean(authResult && authResult.user.signInProvider !== 'anonymous');
      const userId = isMember && authResult ? authResult.user.uid : 'guest';
      const userEmail = isMember && authResult ? authResult.user.email.slice(0, 200) : '';
      const displayName = isMember && authResult
        ? (authResult.user.displayName || authResult.user.email.split('@')[0] || 'Member').trim().slice(0, 120)
        : 'Guest Viewer';

      const created: ServerLiveTvPhoneRecord = {
        id,
        userId,
        userEmail,
        displayName,
        phone,
        channelId,
        channelTitle,
        createdAtMs: now,
      };

      await enqueueLiveTvPhoneOp(async () => {
        const records = await readServerLiveTvPhones();
        const deduped = records.filter((item) => item.id !== id);
        deduped.unshift(created);
        await writeServerLiveTvPhones(deduped);
      });

      res.status(201).json({ entry: created });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to save phone number right now.',
      });
    }
  });

  app.delete('/api/live-tv-phones/:id', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required.' });
        return;
      }
      const rawId = String(req.params.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(rawId)) {
        res.status(400).json({ error: 'Invalid entry ID.' });
        return;
      }
      await enqueueLiveTvPhoneOp(async () => {
        const records = await readServerLiveTvPhones();
        const next = records.filter((item) => item.id !== rawId);
        if (next.length !== records.length) {
          await writeServerLiveTvPhones(next);
        }
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to delete entry.',
      });
    }
  });

  type ServerFailedPaymentStage = 'start' | 'split' | 'verify';

  interface ServerFailedPaymentRecord {
    id: string;
    userId: string;
    userEmail: string;
    displayName: string;
    phone: string;
    planId: string;
    planLabel: string;
    amount: number;
    currency: string;
    stage: ServerFailedPaymentStage;
    status: string;
    reason: string;
    movieId?: string;
    movieTitle?: string;
    reference?: string;
    createdAtMs: number;
  }

  const FAILED_PAYMENTS_FILE = path.join(AGENT_REG_DATA_DIR, 'failed-payments.json');
  const MAX_FAILED_PAYMENTS = 500;
  const FAILED_PAYMENT_PHONE_REGEX = /^[0-9+()\- ]{7,32}$/;
  const failedPaymentIpRateLimit = new Map<string, { count: number; resetAt: number }>();
  const failedPaymentUserRateLimit = new Map<string, { count: number; resetAt: number }>();
  let failedPaymentQueue: Promise<unknown> = Promise.resolve();

  function enqueueFailedPaymentOp<T>(task: () => Promise<T>): Promise<T> {
    const next = failedPaymentQueue.then(task, task);
    failedPaymentQueue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  function sanitizePlainText(raw: unknown, maxLen: number): string {
    if (typeof raw !== 'string') return '';
    return raw
      .replace(/[\u0000-\u001F\u007F]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen);
  }

  function checkRateBucket(
    map: Map<string, { count: number; resetAt: number }>,
    key: string,
    maxPerMinute: number,
    now: number
  ): boolean {
    const bucket = map.get(key);
    if (bucket && now < bucket.resetAt) {
      if (bucket.count >= maxPerMinute) return false;
      bucket.count += 1;
      return true;
    }
    map.set(key, { count: 1, resetAt: now + 60_000 });
    if (map.size > 1000) {
      for (const [k, v] of map) {
        if (now >= v.resetAt) map.delete(k);
      }
    }
    return true;
  }

  async function readServerFailedPayments(): Promise<ServerFailedPaymentRecord[]> {
    try {
      const raw = await fs.promises.readFile(FAILED_PAYMENTS_FILE, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((item): item is ServerFailedPaymentRecord => {
        if (!item || typeof item !== 'object') return false;
        const rec = item as Partial<ServerFailedPaymentRecord>;
        return typeof rec.id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(rec.id);
      });
    } catch {
      return [];
    }
  }

  async function writeServerFailedPayments(records: ServerFailedPaymentRecord[]): Promise<void> {
    await fs.promises.mkdir(AGENT_REG_DATA_DIR, { recursive: true });
    const tempPath = `${FAILED_PAYMENTS_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs.promises.writeFile(
      tempPath,
      JSON.stringify(records.slice(0, MAX_FAILED_PAYMENTS), null, 2),
      'utf8'
    );
    await fs.promises.rename(tempPath, FAILED_PAYMENTS_FILE);
  }

  app.get('/api/failed-payments', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required.' });
        return;
      }
      const records = await readServerFailedPayments();
      const sorted = [...records].sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      res.json({ entries: sorted.slice(0, MAX_FAILED_PAYMENTS) });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load failed payments.',
      });
    }
  });

  app.post('/api/failed-payments', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (authResult.user.signInProvider === 'anonymous') {
        res.status(403).json({ error: 'Signed-in account required.' });
        return;
      }

      const now = Date.now();
      const ipKey = String(req.ip || req.socket?.remoteAddress || 'unknown').slice(0, 64);
      if (
        !checkRateBucket(failedPaymentIpRateLimit, ipKey, 20, now) ||
        !checkRateBucket(failedPaymentUserRateLimit, authResult.user.uid, 15, now)
      ) {
        res.status(429).json({ error: 'Too many requests. Please try again in a minute.' });
        return;
      }

      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const rawPhone = sanitizePlainText(body.phone, 32);
      const phoneDigits = rawPhone.replace(/\D/g, '').length;
      const phone =
        rawPhone && FAILED_PAYMENT_PHONE_REGEX.test(rawPhone) && phoneDigits >= 7 && phoneDigits <= 15
          ? rawPhone
          : '';

      const rawPlanId = sanitizePlainText(body.planId, 80);
      const planId = rawPlanId.replace(/[^a-zA-Z0-9_-]/g, '-') || 'unknown';
      const planLabel = sanitizePlainText(body.planLabel, 120) || 'Subscription Pass';
      const rawAmount = typeof body.amount === 'number' ? body.amount : Number(body.amount);
      const amount =
        Number.isFinite(rawAmount) && rawAmount >= 0 && rawAmount <= 100_000_000 ? rawAmount : 0;
      const rawCurrency = sanitizePlainText(body.currency, 6)
        .toUpperCase()
        .replace(/[^A-Z]/g, '');
      const currency = rawCurrency.length >= 3 ? rawCurrency : 'UGX';
      const stage: ServerFailedPaymentStage =
        body.stage === 'split' || body.stage === 'verify' ? body.stage : 'start';
      const status =
        sanitizePlainText(body.status, 32)
          .toUpperCase()
          .replace(/[^A-Z0-9_-]/g, '') || 'FAILED';
      const reason = sanitizePlainText(body.reason, 280);
      const rawMovieId = sanitizePlainText(body.movieId, 128).replace(/[^a-zA-Z0-9_-]/g, '-');
      const movieTitle = sanitizePlainText(body.movieTitle, 160);
      const reference = sanitizePlainText(body.reference, 128).replace(/[^a-zA-Z0-9_.:-]/g, '');

      const userId = authResult.user.uid;
      const userEmail = authResult.user.email.slice(0, 200);
      const displayName = (
        authResult.user.displayName ||
        authResult.user.email.split('@')[0] ||
        'Member'
      )
        .trim()
        .slice(0, 120);

      const id = `fpay-${now.toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
      const created: ServerFailedPaymentRecord = {
        id,
        userId,
        userEmail,
        displayName,
        phone,
        planId,
        planLabel,
        amount,
        currency,
        stage,
        status,
        reason,
        ...(rawMovieId ? { movieId: rawMovieId } : {}),
        ...(movieTitle ? { movieTitle } : {}),
        ...(reference ? { reference } : {}),
        createdAtMs: now,
      };

      const saved = await enqueueFailedPaymentOp(async () => {
        const records = await readServerFailedPayments();
        const dedupeWindowMs = 10 * 60_000;
        if (reference) {
          const existingIdx = records.findIndex(
            (item) =>
              item.userId === userId &&
              item.reference === reference &&
              item.stage === stage &&
              item.status === status &&
              now - (item.createdAtMs || 0) < dedupeWindowMs
          );
          if (existingIdx >= 0) {
            const existing = records[existingIdx];
            const updated: ServerFailedPaymentRecord = {
              ...existing,
              phone: phone || existing.phone,
              reason: reason || existing.reason,
              createdAtMs: now,
            };
            records.splice(existingIdx, 1);
            records.unshift(updated);
            await writeServerFailedPayments(records);
            return updated;
          }
        }
        records.unshift(created);
        await writeServerFailedPayments(records);
        return created;
      });

      res.status(201).json({ entry: saved });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to record failed payment.',
      });
    }
  });

  app.delete('/api/failed-payments/:id', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required.' });
        return;
      }
      const rawId = String(req.params.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(rawId)) {
        res.status(400).json({ error: 'Invalid entry ID.' });
        return;
      }
      await enqueueFailedPaymentOp(async () => {
        const records = await readServerFailedPayments();
        const next = records.filter((item) => item.id !== rawId);
        if (next.length !== records.length) {
          await writeServerFailedPayments(next);
        }
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to delete failed payment entry.',
      });
    }
  });

  type ServerAgentReleaseTarget = 'home' | 'nigerian' | 'action';

  interface ServerAgentMovieEpisode {
    number: number;
    title: string;
    duration: string;
    synopsis: string;
    streamUrl?: string;
    downloadUrl?: string;
  }

  interface ServerAgentMovieRecord {
    id: string;
    title: string;
    year: number;
    type: 'movie' | 'series' | 'live-tv' | 'music' | 'short';
    genre: string;
    duration: string;
    rating: string;
    poster: string;
    cast: string[];
    synopsis: string;
    streamUrl?: string;
    downloadUrl?: string;
    episodes?: ServerAgentMovieEpisode[];
    createdAtMs: number;
    updatedAtMs: number;
    agentExclusiveUntilMs?: number;
    agentAutoTargets?: ServerAgentReleaseTarget[];
    isNew?: boolean;
  }

  const AGENT_MOVIES_FILE = path.join(AGENT_REG_DATA_DIR, 'agent-movies.json');
  let agentMovieWriteChain: Promise<unknown> = Promise.resolve();

  function enqueueAgentMovieOp<T>(fn: () => Promise<T>): Promise<T> {
    const next = agentMovieWriteChain.then(fn, fn);
    agentMovieWriteChain = next.catch(() => undefined);
    return next;
  }

  function sanitizeServerAgentMediaUrl(raw: unknown, maxLen = 1000): string {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim().slice(0, maxLen);
    if (!trimmed) return '';
    if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
      return trimmed;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return trimmed;
      }
      return '';
    } catch {
      return '';
    }
  }

  function sanitizeAgentTargets(raw: unknown): ServerAgentReleaseTarget[] | undefined {
    if (!Array.isArray(raw)) return undefined;
    const valid = raw.filter(
      (val): val is ServerAgentReleaseTarget =>
        val === 'home' || val === 'nigerian' || val === 'action'
    );
    return valid.length > 0 ? Array.from(new Set(valid)) : undefined;
  }

  async function readServerAgentMovies(): Promise<ServerAgentMovieRecord[]> {
    try {
      const raw = await fs.promises.readFile(AGENT_MOVIES_FILE, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((item): item is ServerAgentMovieRecord => {
        if (!item || typeof item !== 'object') return false;
        const rec = item as Partial<ServerAgentMovieRecord>;
        return (
          typeof rec.id === 'string' &&
          /^[a-zA-Z0-9_-]{1,128}$/.test(rec.id) &&
          typeof rec.title === 'string' &&
          rec.title.trim().length > 0 &&
          typeof rec.poster === 'string' &&
          rec.poster.trim().length > 0
        );
      });
    } catch {
      return [];
    }
  }

  async function writeServerAgentMovies(records: ServerAgentMovieRecord[]): Promise<void> {
    await fs.promises.mkdir(AGENT_REG_DATA_DIR, { recursive: true });
    const tempPath = `${AGENT_MOVIES_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs.promises.writeFile(tempPath, JSON.stringify(records, null, 2), 'utf8');
    await fs.promises.rename(tempPath, AGENT_MOVIES_FILE);
  }

  app.get('/api/agent-movies', async (_req: Request, res: Response) => {
    try {
      const records = await readServerAgentMovies();
      const sorted = [...records].sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      res.json({ movies: sorted.slice(0, 200) });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load agent movies.',
      });
    }
  });

  app.post('/api/agent-movies', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required to upload on the Agent page.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const rawId = typeof body.id === 'string' ? body.id.trim() : '';
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(rawId)) {
        res.status(400).json({ error: 'A valid movie ID is required.' });
        return;
      }

      const rawTitle = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
      if (!rawTitle) {
        res.status(400).json({ error: 'Title is required.' });
        return;
      }

      const poster = sanitizeServerAgentMediaUrl(body.poster, 500);
      if (!poster) {
        res.status(400).json({ error: 'A valid poster URL (<= 500 chars) is required.' });
        return;
      }

      const rawType = body.type;
      const type: ServerAgentMovieRecord['type'] =
        rawType === 'series' || rawType === 'live-tv' || rawType === 'music' || rawType === 'short'
          ? rawType
          : 'movie';
      const parsedYear = Number(body.year);
      const year = Number.isFinite(parsedYear)
        ? Math.min(2100, Math.max(1900, Math.round(parsedYear)))
        : new Date().getFullYear();
      const genre = ((typeof body.genre === 'string' ? body.genre.trim() : '') || 'Nigerian').slice(0, 40);
      const duration = (
        (typeof body.duration === 'string' ? body.duration.trim() : '') ||
        (type === 'series' ? 'Series' : type === 'short' ? 'Short' : 'Full Movie')
      ).slice(0, 40);
      const rating = ((typeof body.rating === 'string' ? body.rating.trim() : '') || 'PG-13').slice(0, 20);
      const cast = Array.isArray(body.cast)
        ? body.cast
            .filter((entry): entry is string => typeof entry === 'string')
            .map((entry) => entry.trim().slice(0, 80))
            .filter(Boolean)
            .slice(0, 20)
        : [];
      const synopsis = (
        (typeof body.synopsis === 'string' ? body.synopsis.trim() : '') || `${rawTitle} (${year}) · ${genre}`
      ).slice(0, 1000);
      const streamUrl = sanitizeServerAgentMediaUrl(body.streamUrl, 1000);
      const downloadUrl = sanitizeServerAgentMediaUrl(body.downloadUrl, 1000);
      const episodes =
        type === 'series' && Array.isArray(body.episodes)
          ? body.episodes.slice(0, 50).map((ep, idx): ServerAgentMovieEpisode => {
              const epObj = (ep && typeof ep === 'object' ? ep : {}) as Record<string, unknown>;
              const epStream = sanitizeServerAgentMediaUrl(epObj.streamUrl, 1000);
              const epDownload = sanitizeServerAgentMediaUrl(epObj.downloadUrl, 1000);
              return {
                number: Number.isFinite(Number(epObj.number)) ? Number(epObj.number) : idx + 1,
                title: (
                  (typeof epObj.title === 'string' ? epObj.title.trim() : '') || `Episode ${idx + 1}`
                ).slice(0, 120),
                duration: (
                  (typeof epObj.duration === 'string' ? epObj.duration.trim() : '') || '45m'
                ).slice(0, 40),
                synopsis: (typeof epObj.synopsis === 'string' ? epObj.synopsis.trim() : '').slice(0, 500),
                ...(epStream ? { streamUrl: epStream } : {}),
                ...(epDownload ? { downloadUrl: epDownload } : {}),
              };
            })
          : undefined;

      const rawExclusive = body.agentExclusiveUntilMs;
      const agentExclusiveUntilMs =
        typeof rawExclusive === 'number' && Number.isFinite(rawExclusive) && rawExclusive >= 0
          ? Math.round(rawExclusive)
          : undefined;
      const agentAutoTargets = sanitizeAgentTargets(body.agentAutoTargets);
      const isNew = typeof body.isNew === 'boolean' ? body.isNew : undefined;

      const saved = await enqueueAgentMovieOp(async () => {
        const records = await readServerAgentMovies();
        const now = Date.now();
        const idx = records.findIndex((item) => item.id === rawId);
        const existingCreatedAt = idx >= 0 ? records[idx].createdAtMs : now;
        const record: ServerAgentMovieRecord = {
          id: rawId,
          title: rawTitle,
          year,
          type,
          genre,
          duration,
          rating,
          poster,
          cast,
          synopsis,
          ...(streamUrl ? { streamUrl } : {}),
          ...(downloadUrl ? { downloadUrl } : {}),
          ...(episodes && episodes.length > 0 ? { episodes } : {}),
          createdAtMs: existingCreatedAt,
          updatedAtMs: now,
          ...(typeof agentExclusiveUntilMs === 'number' ? { agentExclusiveUntilMs } : {}),
          ...(agentAutoTargets ? { agentAutoTargets } : {}),
          ...(typeof isNew === 'boolean' ? { isNew } : {}),
        };
        if (idx >= 0) {
          records[idx] = record;
        } else {
          records.unshift(record);
        }
        await writeServerAgentMovies(records);
        return record;
      });

      res.status(201).json({ movie: saved });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to save agent movie.',
      });
    }
  });

  app.delete('/api/agent-movies/:id', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required.' });
        return;
      }

      const rawId = String(req.params.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(rawId)) {
        res.status(400).json({ error: 'Invalid movie ID.' });
        return;
      }

      await enqueueAgentMovieOp(async () => {
        const records = await readServerAgentMovies();
        const next = records.filter((item) => item.id !== rawId);
        if (next.length !== records.length) {
          await writeServerAgentMovies(next);
        }
      });

      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to delete agent movie.',
      });
    }
  });

  interface ServerPromoAdRecord {
    id: string;
    title: string;
    subtitle: string;
    imageUrl: string;
    ctaLabel: string;
    linkUrl: string;
    catalogItemId: string;
    placement: 'home-banner' | 'between-sections' | 'welcome';
    active: boolean;
  }

  interface ServerFeaturedSlideRecord {
    id: string;
    title: string;
    subtitle: string;
    posterUrl: string;
    catalogItemId: string;
    linkUrl: string;
    active: boolean;
  }

  interface ServerSitePromotionsState {
    hasSaved: boolean;
    promoAds: ServerPromoAdRecord[];
    featuredSlides: ServerFeaturedSlideRecord[];
    updatedAtMs: number;
  }

  const SITE_PROMOTIONS_FILE = path.join(AGENT_REG_DATA_DIR, 'site-promotions.json');
  let sitePromotionsWriteChain: Promise<unknown> = Promise.resolve();

  function enqueueSitePromotionsOp<T>(fn: () => Promise<T>): Promise<T> {
    const next = sitePromotionsWriteChain.then(fn, fn);
    sitePromotionsWriteChain = next.catch(() => undefined);
    return next;
  }

  function sanitizeServerPromoHttpsUrl(raw: unknown): string {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim().slice(0, 500);
    if (!trimmed) return '';
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) {
        return parsed.toString().slice(0, 500);
      }
      return '';
    } catch {
      return '';
    }
  }

  function sanitizeServerPromoAds(raw: unknown): ServerPromoAdRecord[] {
    if (!Array.isArray(raw)) return [];
    const results: ServerPromoAdRecord[] = [];
    const usedIds = new Set<string>();
    for (let i = 0; i < raw.length && results.length < 20; i += 1) {
      const entry = raw[i];
      if (!entry || typeof entry !== 'object') continue;
      const rec = entry as Partial<ServerPromoAdRecord>;
      const title = typeof rec.title === 'string' ? rec.title.trim().slice(0, 80) : '';
      const imageUrl = sanitizeServerAgentMediaUrl(rec.imageUrl, 500);
      if (!title || !imageUrl) continue;
      const rawId = typeof rec.id === 'string' ? rec.id.trim().replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 64) : '';
      let id = rawId || `ad-${i + 1}`;
      if (usedIds.has(id)) {
        let suffix = 2;
        while (usedIds.has(`${id.slice(0, 56)}-${suffix}`)) suffix += 1;
        id = `${id.slice(0, 56)}-${suffix}`;
      }
      usedIds.add(id);
      const rawCatId = typeof rec.catalogItemId === 'string' ? rec.catalogItemId.trim() : '';
      const catalogItemId = /^[a-zA-Z0-9_-]{1,128}$/.test(rawCatId) ? rawCatId : '';
      const linkUrl = catalogItemId ? '' : sanitizeServerPromoHttpsUrl(rec.linkUrl);
      const placement: ServerPromoAdRecord['placement'] =
        rec.placement === 'between-sections' || rec.placement === 'welcome' ? rec.placement : 'home-banner';
      results.push({
        id,
        title,
        subtitle: typeof rec.subtitle === 'string' ? rec.subtitle.trim().slice(0, 160) : '',
        imageUrl,
        ctaLabel: typeof rec.ctaLabel === 'string' ? rec.ctaLabel.trim().slice(0, 24) : '',
        linkUrl,
        catalogItemId,
        placement,
        active: typeof rec.active === 'boolean' ? rec.active : true,
      });
    }
    return results;
  }

  function sanitizeServerFeaturedSlides(raw: unknown): ServerFeaturedSlideRecord[] {
    if (!Array.isArray(raw)) return [];
    const results: ServerFeaturedSlideRecord[] = [];
    const usedIds = new Set<string>();
    for (let i = 0; i < raw.length && results.length < 20; i += 1) {
      const entry = raw[i];
      if (!entry || typeof entry !== 'object') continue;
      const rec = entry as Partial<ServerFeaturedSlideRecord>;
      const title = typeof rec.title === 'string' ? rec.title.trim().slice(0, 80) : '';
      const posterUrl = sanitizeServerAgentMediaUrl(rec.posterUrl, 500);
      if (!title || !posterUrl) continue;
      const rawId = typeof rec.id === 'string' ? rec.id.trim().replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 64) : '';
      let id = rawId || `feat-${i + 1}`;
      if (usedIds.has(id)) {
        let suffix = 2;
        while (usedIds.has(`${id.slice(0, 56)}-${suffix}`)) suffix += 1;
        id = `${id.slice(0, 56)}-${suffix}`;
      }
      usedIds.add(id);
      const rawCatId = typeof rec.catalogItemId === 'string' ? rec.catalogItemId.trim() : '';
      const catalogItemId = /^[a-zA-Z0-9_-]{1,128}$/.test(rawCatId) ? rawCatId : '';
      const linkUrl = catalogItemId ? '' : sanitizeServerPromoHttpsUrl(rec.linkUrl);
      results.push({
        id,
        title,
        subtitle: typeof rec.subtitle === 'string' ? rec.subtitle.trim().slice(0, 120) : '',
        posterUrl,
        catalogItemId,
        linkUrl,
        active: typeof rec.active === 'boolean' ? rec.active : true,
      });
    }
    return results;
  }

  async function readServerSitePromotions(): Promise<ServerSitePromotionsState> {
    try {
      const raw = await fs.promises.readFile(SITE_PROMOTIONS_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<ServerSitePromotionsState> | null;
      if (!parsed || typeof parsed !== 'object') {
        return { hasSaved: false, promoAds: [], featuredSlides: [], updatedAtMs: 0 };
      }
      return {
        hasSaved: Boolean(parsed.hasSaved),
        promoAds: sanitizeServerPromoAds(parsed.promoAds),
        featuredSlides: sanitizeServerFeaturedSlides(parsed.featuredSlides),
        updatedAtMs: typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : 0,
      };
    } catch {
      return { hasSaved: false, promoAds: [], featuredSlides: [], updatedAtMs: 0 };
    }
  }

  async function writeServerSitePromotions(state: ServerSitePromotionsState): Promise<void> {
    await fs.promises.mkdir(AGENT_REG_DATA_DIR, { recursive: true });
    const tempPath = `${SITE_PROMOTIONS_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs.promises.writeFile(tempPath, JSON.stringify(state, null, 2), 'utf8');
    await fs.promises.rename(tempPath, SITE_PROMOTIONS_FILE);
  }

  app.get('/api/site-promotions', async (_req: Request, res: Response) => {
    try {
      const state = await readServerSitePromotions();
      res.json(state);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load site promotions.',
      });
    }
  });

  app.put('/api/site-promotions', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required to manage ads and featured slides.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const promoAds = sanitizeServerPromoAds(body.promoAds);
      const featuredSlides = sanitizeServerFeaturedSlides(body.featuredSlides);

      const saved = await enqueueSitePromotionsOp(async () => {
        const nextState: ServerSitePromotionsState = {
          hasSaved: true,
          promoAds,
          featuredSlides,
          updatedAtMs: Date.now(),
        };
        await writeServerSitePromotions(nextState);
        return nextState;
      });

      res.json(saved);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to save site promotions.',
      });
    }
  });

  // --- Server-Persisted Site Layout (Poster Order, Scrolling Contacts & Opening Advert Audio) ---
  const SITE_LAYOUT_FILE = path.join(AGENT_REG_DATA_DIR, 'site-layout.json');
  let siteLayoutOpChain: Promise<unknown> = Promise.resolve();

  function enqueueSiteLayoutOp<T>(fn: () => Promise<T>): Promise<T> {
    const next = siteLayoutOpChain.then(fn, fn);
    siteLayoutOpChain = next.catch(() => undefined);
    return next;
  }

  interface ServerScrollingContact {
    name: string;
    phone: string;
  }

  interface ServerSiteLayoutState {
    hasSaved: boolean;
    posterOrderIds: string[];
    scrollingContacts?: ServerScrollingContact[];
    showProducerStrip?: boolean;
    welcomeAudioUrl?: string;
    updatedAtMs: number;
  }

  function sanitizePosterOrderIds(raw: unknown): string[] {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const entry of raw) {
      if (typeof entry !== 'string') continue;
      const trimmed = entry.trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(trimmed) || seen.has(trimmed)) continue;
      seen.add(trimmed);
      out.push(trimmed);
      if (out.length >= 2000) break;
    }
    return out;
  }

  function sanitizeServerScrollingContacts(raw: unknown): ServerScrollingContact[] | undefined {
    if (!Array.isArray(raw)) return undefined;
    const out: ServerScrollingContact[] = [];
    for (const entry of raw) {
      if (!entry || typeof entry !== 'object') continue;
      const rec = entry as Partial<ServerScrollingContact>;
      const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 60) : '';
      const phone = typeof rec.phone === 'string' ? rec.phone.trim().slice(0, 32) : '';
      if (!name || !phone) continue;
      out.push({ name, phone });
      if (out.length >= 10) break;
    }
    return out;
  }

  function sanitizeServerWelcomeAudioUrl(raw: unknown): string | undefined {
    if (typeof raw !== 'string') return undefined;
    const trimmed = raw.trim();
    if (!trimmed || trimmed === '/audio/off') return '/audio/off';
    if (
      (trimmed.startsWith('/uploads/') ||
        trimmed.startsWith('/audio/') ||
        trimmed.startsWith('/images/') ||
        trimmed.startsWith('/assets/') ||
        trimmed.startsWith('/src/assets/') ||
        trimmed.startsWith('/api/media/')) &&
      !/\s/.test(trimmed)
    ) {
      return trimmed.slice(0, 500);
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.toString().slice(0, 500);
      }
    } catch {
      // Invalid URL
    }
    return undefined;
  }

  async function readServerSiteLayout(): Promise<ServerSiteLayoutState> {
    try {
      const raw = await fs.promises.readFile(SITE_LAYOUT_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<ServerSiteLayoutState> | null;
      if (!parsed || typeof parsed !== 'object') {
        return { hasSaved: false, posterOrderIds: [], updatedAtMs: 0 };
      }
      return {
        hasSaved: Boolean(parsed.hasSaved),
        posterOrderIds: sanitizePosterOrderIds(parsed.posterOrderIds),
        scrollingContacts: sanitizeServerScrollingContacts(parsed.scrollingContacts),
        showProducerStrip:
          typeof parsed.showProducerStrip === 'boolean' ? parsed.showProducerStrip : undefined,
        welcomeAudioUrl:
          typeof parsed.welcomeAudioUrl === 'string'
            ? sanitizeServerWelcomeAudioUrl(parsed.welcomeAudioUrl)
            : undefined,
        updatedAtMs: typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : 0,
      };
    } catch {
      return { hasSaved: false, posterOrderIds: [], updatedAtMs: 0 };
    }
  }

  async function writeServerSiteLayout(state: ServerSiteLayoutState): Promise<void> {
    await fs.promises.mkdir(AGENT_REG_DATA_DIR, { recursive: true });
    const tempPath = `${SITE_LAYOUT_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs.promises.writeFile(tempPath, JSON.stringify(state, null, 2), 'utf8');
    await fs.promises.rename(tempPath, SITE_LAYOUT_FILE);
  }

  async function fetchFirestorePosterOrder(): Promise<{
    hasPosterOrder: boolean;
    posterOrderIds: string[];
    updatedAtMs: number;
  } | null> {
    if (!firebaseProjectId) return null;
    try {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseProjectId
      )}/databases/${encodeURIComponent(firebaseDatabaseId)}/documents/settings/appearance`;
      const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
      if (!res.ok) return null;
      const docData = (await res.json()) as {
        updateTime?: string;
        fields?: {
          posterOrderIds?: {
            arrayValue?: {
              values?: Array<{ stringValue?: string }>;
            };
          };
        };
      };
      const field = docData.fields?.posterOrderIds;
      if (!field || !('arrayValue' in field)) return null;
      const rawValues = field.arrayValue?.values ?? [];
      const ids = sanitizePosterOrderIds(
        rawValues
          .map((v) => v?.stringValue)
          .filter((v): v is string => typeof v === 'string')
      );
      const parsedUpdateMs = docData.updateTime ? Date.parse(docData.updateTime) : NaN;
      return {
        hasPosterOrder: true,
        posterOrderIds: ids,
        updatedAtMs: Number.isFinite(parsedUpdateMs) ? parsedUpdateMs : 0,
      };
    } catch {
      return null;
    }
  }

  app.get('/api/site-layout', async (_req: Request, res: Response) => {
    try {
      const [localState, firestoreOrder] = await Promise.all([
        readServerSiteLayout(),
        fetchFirestorePosterOrder(),
      ]);
      if (
        firestoreOrder?.hasPosterOrder &&
        (!localState.hasSaved || firestoreOrder.updatedAtMs >= localState.updatedAtMs)
      ) {
        res.json({
          ...localState,
          hasSaved: true,
          posterOrderIds: firestoreOrder.posterOrderIds,
          updatedAtMs: Math.max(localState.updatedAtMs, firestoreOrder.updatedAtMs),
        });
        return;
      }
      res.json(localState);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load site layout.',
      });
    }
  });

  app.put('/api/site-layout', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required to update site layout settings.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const saved = await enqueueSiteLayoutOp(async () => {
        const current = await readServerSiteLayout();
        const nextState: ServerSiteLayoutState = {
          hasSaved: true,
          posterOrderIds:
            'posterOrderIds' in body
              ? sanitizePosterOrderIds(body.posterOrderIds)
              : current.posterOrderIds,
          scrollingContacts:
            'scrollingContacts' in body
              ? sanitizeServerScrollingContacts(body.scrollingContacts) ?? []
              : current.scrollingContacts,
          showProducerStrip:
            typeof body.showProducerStrip === 'boolean'
              ? body.showProducerStrip
              : current.showProducerStrip,
          welcomeAudioUrl:
            'welcomeAudioUrl' in body
              ? sanitizeServerWelcomeAudioUrl(body.welcomeAudioUrl) ?? '/audio/off'
              : current.welcomeAudioUrl,
          updatedAtMs: Date.now(),
        };
        await writeServerSiteLayout(nextState);
        return nextState;
      });

      res.json(saved);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to save site layout.',
      });
    }
  });

  app.get('/api/pricing-plans', async (req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const authHeader = extractBearerHeaderOnly(req) || extractFirebaseHeaderOnly(req) || undefined;
      const [stored, firestoreState] = await Promise.all([
        readServerPricingPlans(),
        readFirestorePricingPlans(authHeader),
      ]);
      if (
        firestoreState?.hasSaved &&
        (!stored.hasSaved || firestoreState.updatedAtMs > stored.updatedAtMs)
      ) {
        void enqueuePricingPlanOp(() => writeServerPricingPlans(firestoreState.plans)).catch(() => undefined);
        res.json(firestoreState);
        return;
      }
      if (stored.hasSaved) {
        res.json(stored);
        return;
      }
      const fallbackCatalog = await getLiveUgandaPlanCatalog();
      const defaultsById = new Map(buildDefaultStoredPricingPlans().map((p) => [p.id, p]));
      const fallbackPlans = Object.values(fallbackCatalog).map((plan) => {
        const def = defaultsById.get(plan.id);
        return {
          id: plan.id,
          label: plan.title,
          priceUgx: plan.amountUgx,
          subtitle: def?.subtitle || '',
          accessType: plan.accessType,
          ...(plan.durationMinutes !== undefined ? { durationMinutes: plan.durationMinutes } : {}),
          ...(def?.tag ? { tag: def.tag } : {}),
        };
      });
      res.json({
        hasSaved: false,
        plans: fallbackPlans.length > 0 ? fallbackPlans : buildDefaultStoredPricingPlans(),
        updatedAtMs: 0,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load pricing plans.',
      });
    }
  });

  app.put('/api/pricing-plans', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required to update pricing plans.' });
        return;
      }

      const body = (req.body || {}) as { plans?: unknown };
      const cleanPlans = sanitizeServerPricingPlans(body.plans);
      if (!cleanPlans) {
        res.status(400).json({ error: 'Enter valid pricing plan details before saving.' });
        return;
      }

      const saved = await enqueuePricingPlanOp(() => writeServerPricingPlans(cleanPlans));
      const fsResult = await writePricingPlansToFirestore(cleanPlans, authResult.idToken);
      res.json({
        ...saved,
        firestoreSynced: fsResult.ok,
        ...(fsResult.error ? { firestoreError: fsResult.error } : {}),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to save pricing plans.',
      });
    }
  });

  // Persistent site appearance settings (theme, branding, logo, hero, nav, sections, featured, footer, etc.)
  const SITE_APPEARANCE_FILE = path.join(AGENT_REG_DATA_DIR, 'site-appearance.json');
  let siteAppearanceWriteChain: Promise<unknown> = Promise.resolve();
  function enqueueSiteAppearanceOp<T>(fn: () => Promise<T>): Promise<T> {
    const next = siteAppearanceWriteChain.then(fn, fn);
    siteAppearanceWriteChain = next.catch(() => undefined);
    return next;
  }

  interface ServerSiteAppearanceState {
    hasSaved: boolean;
    settings: Record<string, unknown> | null;
    updatedAtMs: number;
  }

  async function readServerSiteAppearance(): Promise<ServerSiteAppearanceState> {
    try {
      const raw = await fs.promises.readFile(SITE_APPEARANCE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<ServerSiteAppearanceState> | null;
      if (!parsed || typeof parsed !== 'object' || !parsed.hasSaved || !parsed.settings || typeof parsed.settings !== 'object' || Array.isArray(parsed.settings)) {
        return { hasSaved: false, settings: null, updatedAtMs: 0 };
      }
      return {
        hasSaved: true,
        settings: parsed.settings,
        updatedAtMs: typeof parsed.updatedAtMs === 'number' && Number.isFinite(parsed.updatedAtMs) ? parsed.updatedAtMs : 0,
      };
    } catch {
      return { hasSaved: false, settings: null, updatedAtMs: 0 };
    }
  }

  async function writeServerSiteAppearance(settings: Record<string, unknown>): Promise<ServerSiteAppearanceState> {
    const nextState: ServerSiteAppearanceState = {
      hasSaved: true,
      settings,
      updatedAtMs: Date.now(),
    };
    await fs.promises.mkdir(AGENT_REG_DATA_DIR, { recursive: true });
    const tempPath = `${SITE_APPEARANCE_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs.promises.writeFile(tempPath, JSON.stringify(nextState, null, 2), 'utf8');
    await fs.promises.rename(tempPath, SITE_APPEARANCE_FILE);
    return nextState;
  }

  app.get('/api/site-appearance', async (_req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const state = await readServerSiteAppearance();
      res.json(state);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load site appearance.',
      });
    }
  });

  app.put('/api/site-appearance', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required to update site appearance.' });
        return;
      }

      const body = (req.body || {}) as { settings?: unknown };
      if (!body.settings || typeof body.settings !== 'object' || Array.isArray(body.settings)) {
        res.status(400).json({ error: 'Valid site appearance settings are required.' });
        return;
      }
      const serialized = JSON.stringify(body.settings);
      if (serialized.length > 480_000) {
        res.status(413).json({ error: 'Site appearance settings payload is too large.' });
        return;
      }

      const saved = await enqueueSiteAppearanceOp(() =>
        writeServerSiteAppearance(body.settings as Record<string, unknown>)
      );
      res.json(saved);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to save site appearance.',
      });
    }
  });

  // Persistent full catalog overrides and delete tombstones (movies, series, live-tv, music)
  const CATALOG_DATA_FILE = path.join(AGENT_REG_DATA_DIR, 'catalog.json');
  let catalogWriteChain: Promise<unknown> = Promise.resolve();
  function enqueueCatalogOp<T>(fn: () => Promise<T>): Promise<T> {
    const next = catalogWriteChain.then(fn, fn);
    catalogWriteChain = next.catch(() => undefined);
    return next;
  }

  interface ServerCatalogState {
    hasSaved: boolean;
    items: Array<Record<string, unknown>>;
    deletedIds: string[];
    updatedAtMs: number;
  }

  const CATALOG_ITEM_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;

  function sanitizeCatalogItemEntry(raw: unknown): Record<string, unknown> | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const item = raw as Record<string, unknown>;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    if (!id || !CATALOG_ITEM_ID_RE.test(id) || !title) return null;
    return {
      ...item,
      id,
      title: title.slice(0, 160),
    };
  }

  async function readServerCatalogState(): Promise<ServerCatalogState> {
    try {
      const raw = await fs.promises.readFile(CATALOG_DATA_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<ServerCatalogState> | null;
      if (!parsed || typeof parsed !== 'object') {
        return { hasSaved: false, items: [], deletedIds: [], updatedAtMs: 0 };
      }
      const items = Array.isArray(parsed.items)
        ? parsed.items
            .map(sanitizeCatalogItemEntry)
            .filter((entry): entry is Record<string, unknown> => entry !== null)
        : [];
      const deletedIds = Array.isArray(parsed.deletedIds)
        ? Array.from(
            new Set(
              parsed.deletedIds.filter(
                (id): id is string => typeof id === 'string' && CATALOG_ITEM_ID_RE.test(id.trim())
              )
            )
          ).slice(0, 2000)
        : [];
      return {
        hasSaved: Boolean(parsed.hasSaved || items.length > 0 || deletedIds.length > 0),
        items,
        deletedIds,
        updatedAtMs: typeof parsed.updatedAtMs === 'number' && Number.isFinite(parsed.updatedAtMs) ? parsed.updatedAtMs : 0,
      };
    } catch {
      return { hasSaved: false, items: [], deletedIds: [], updatedAtMs: 0 };
    }
  }

  async function writeServerCatalogState(
    items: Array<Record<string, unknown>>,
    deletedIds: string[]
  ): Promise<ServerCatalogState> {
    const nextState: ServerCatalogState = {
      hasSaved: true,
      items: items.slice(0, 2000),
      deletedIds: Array.from(new Set(deletedIds)).slice(0, 2000),
      updatedAtMs: Date.now(),
    };
    await fs.promises.mkdir(AGENT_REG_DATA_DIR, { recursive: true });
    const tempPath = `${CATALOG_DATA_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs.promises.writeFile(tempPath, JSON.stringify(nextState, null, 2), 'utf8');
    await fs.promises.rename(tempPath, CATALOG_DATA_FILE);
    return nextState;
  }

  app.get('/api/catalog', async (_req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const state = await readServerCatalogState();
      res.json(state);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load catalog.',
      });
    }
  });

  app.post('/api/catalog/item', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required to modify catalog items.' });
        return;
      }

      const body = (req.body || {}) as { item?: unknown };
      const cleanItem = sanitizeCatalogItemEntry(body.item);
      if (!cleanItem) {
        res.status(400).json({ error: 'A valid catalog item with id and title is required.' });
        return;
      }
      const itemId = String(cleanItem.id);

      const saved = await enqueueCatalogOp(async () => {
        const current = await readServerCatalogState();
        const filtered = current.items.filter((entry) => String(entry.id) !== itemId);
        const nextItems = [cleanItem, ...filtered];
        const nextDeleted = current.deletedIds.filter((id) => id !== itemId);
        return writeServerCatalogState(nextItems, nextDeleted);
      });

      res.json({ ok: true, id: itemId, item: cleanItem, updatedAtMs: saved.updatedAtMs });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to save catalog item.',
      });
    }
  });

  app.put('/api/catalog', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required to update the catalog.' });
        return;
      }

      const body = (req.body || {}) as { items?: unknown; deletedIds?: unknown };
      if (!Array.isArray(body.items)) {
        res.status(400).json({ error: 'Catalog items array is required.' });
        return;
      }
      const cleanItems = body.items
        .map(sanitizeCatalogItemEntry)
        .filter((entry): entry is Record<string, unknown> => entry !== null);
      const nextDeleted = Array.isArray(body.deletedIds)
        ? body.deletedIds
            .filter((id): id is string => typeof id === 'string' && CATALOG_ITEM_ID_RE.test(id.trim()))
            .map((id) => id.trim())
        : null;

      const saved = await enqueueCatalogOp(async () => {
        const current = await readServerCatalogState();
        return writeServerCatalogState(cleanItems, nextDeleted ?? current.deletedIds);
      });
      res.json(saved);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to update catalog.',
      });
    }
  });

  app.delete('/api/catalog/:id', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required to delete catalog items.' });
        return;
      }

      const rawId = String(req.params.id || '').trim();
      if (!CATALOG_ITEM_ID_RE.test(rawId)) {
        res.status(400).json({ error: 'Invalid catalog item ID.' });
        return;
      }

      const saved = await enqueueCatalogOp(async () => {
        const current = await readServerCatalogState();
        const nextItems = current.items.filter((entry) => String(entry.id) !== rawId);
        const nextDeleted = current.deletedIds.includes(rawId)
          ? current.deletedIds
          : [rawId, ...current.deletedIds];
        return writeServerCatalogState(nextItems, nextDeleted);
      });

      res.json({ ok: true, id: rawId, updatedAtMs: saved.updatedAtMs });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to delete catalog item.',
      });
    }
  });

  // Persistent payment backend URL setting
  const PAYMENT_SETTINGS_FILE = path.join(AGENT_REG_DATA_DIR, 'payment-settings.json');
  let paymentSettingsWriteChain: Promise<unknown> = Promise.resolve();
  function enqueuePaymentSettingsOp<T>(fn: () => Promise<T>): Promise<T> {
    const next = paymentSettingsWriteChain.then(fn, fn);
    paymentSettingsWriteChain = next.catch(() => undefined);
    return next;
  }

  interface ServerPaymentSettingsState {
    hasSaved: boolean;
    paymentBackendUrl: string;
    updatedAtMs: number;
  }

  async function readServerPaymentSettings(): Promise<ServerPaymentSettingsState> {
    try {
      const raw = await fs.promises.readFile(PAYMENT_SETTINGS_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<ServerPaymentSettingsState> | null;
      if (!parsed || typeof parsed !== 'object' || !parsed.hasSaved) {
        return { hasSaved: false, paymentBackendUrl: '', updatedAtMs: 0 };
      }
      return {
        hasSaved: true,
        paymentBackendUrl: typeof parsed.paymentBackendUrl === 'string' ? parsed.paymentBackendUrl : '',
        updatedAtMs: typeof parsed.updatedAtMs === 'number' && Number.isFinite(parsed.updatedAtMs) ? parsed.updatedAtMs : 0,
      };
    } catch {
      return { hasSaved: false, paymentBackendUrl: '', updatedAtMs: 0 };
    }
  }

  async function writeServerPaymentSettings(paymentBackendUrl: string): Promise<ServerPaymentSettingsState> {
    const nextState: ServerPaymentSettingsState = {
      hasSaved: true,
      paymentBackendUrl,
      updatedAtMs: Date.now(),
    };
    await fs.promises.mkdir(AGENT_REG_DATA_DIR, { recursive: true });
    const tempPath = `${PAYMENT_SETTINGS_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs.promises.writeFile(tempPath, JSON.stringify(nextState, null, 2), 'utf8');
    await fs.promises.rename(tempPath, PAYMENT_SETTINGS_FILE);
    return nextState;
  }

  app.get('/api/payment-settings', async (_req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json(await readServerPaymentSettings());
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load payment settings.',
      });
    }
  });

  app.put('/api/payment-settings', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required to update payment settings.' });
        return;
      }

      const body = (req.body || {}) as { paymentBackendUrl?: unknown };
      const rawUrl = typeof body.paymentBackendUrl === 'string' ? body.paymentBackendUrl.trim() : '';
      let cleanUrl = '';
      if (rawUrl) {
        try {
          const parsed = new URL(rawUrl);
          if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
            throw new Error('Invalid protocol');
          }
          cleanUrl = rawUrl.slice(0, 300);
        } catch {
          res.status(400).json({ error: 'Enter a valid HTTP/HTTPS payment backend URL.' });
          return;
        }
      }

      const saved = await enqueuePaymentSettingsOp(() => writeServerPaymentSettings(cleanUrl));
      res.json(saved);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to save payment settings.',
      });
    }
  });

  app.get('/robots.txt', (req: Request, res: Response) => {
    const origin = resolvePublicOrigin(req);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(`User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`);
  });

  app.get('/sitemap.xml', (req: Request, res: Response) => {
    const rawOrigin = resolvePublicOrigin(req);
    const origin = rawOrigin.replace(/[&<>"']/g, '');
    const lastMod = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n  <url>\n    <loc>${origin}/</loc>\n    <lastmod>${lastMod}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>1.0</priority>\n    <image:image>\n      <image:loc>${origin}/pwa-512x512.png</image:loc>\n      <image:title>Wanluomovies</image:title>\n    </image:image>\n  </url>\n</urlset>\n`
    );
  });

  app.get('/.well-known/assetlinks.json', (_req: Request, res: Response) => {
    const assetLinksPath = path.join(__dirname, 'public', '.well-known', 'assetlinks.json');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    if (fs.existsSync(assetLinksPath)) {
      res.sendFile(assetLinksPath);
      return;
    }
    res.json([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'com.wanluomovies.app',
          sha256_cert_fingerprints: ['REPLACE_WITH_GOOGLE_PLAY_APP_SIGNING_SHA256_FINGERPRINT'],
        },
      },
    ]);
  });

  // --- Live Viewers & Analytics Tracking ---
  const VIEWER_STATS_FILE = path.join(AGENT_REG_DATA_DIR, 'viewer-stats.json');
  const ACTIVE_VIEWER_WINDOW_MS = 90_000;
  const MAX_ACTIVE_VIEWERS = 5000;
  const ALLOWED_VIEWER_PAGES = new Set([
    'home',
    'movies',
    'series',
    'live-tv',
    'agent',
    'login',
  ]);
  const ALLOWED_WATCHING_TYPES = new Set(['movie', 'series', 'short', 'live-tv']);

  interface ActiveViewerSession {
    sessionId: string;
    publicId: string;
    userId?: string;
    userEmail?: string;
    displayName: string;
    isGuest: boolean;
    page: string;
    watchingId?: string;
    watchingTitle?: string;
    watchingType?: string;
    device: 'Mobile' | 'Tablet' | 'Desktop';
    firstSeenMs: number;
    lastSeenMs: number;
  }

  interface PersistedViewerStats {
    totalUniqueViewers: number;
    totalTitleViews: number;
    daily: Record<string, { uniqueSessions: number; titleViews: number }>;
    topTitles: Record<
      string,
      { id: string; title: string; type: string; views: number; lastViewedMs: number }
    >;
  }

  const activeViewers = new Map<string, ActiveViewerSession>();
  const lastCountedTitleBySession = new Map<string, string>();
  let currentViewerUtcDate = new Date().toISOString().slice(0, 10);
  const todaySeenSessionIds = new Set<string>();
  let persistedViewerStats: PersistedViewerStats = {
    totalUniqueViewers: 0,
    totalTitleViews: 0,
    daily: {},
    topTitles: {},
  };
  let viewerStatsLoaded = false;
  let viewerStatsDirty = false;
  let lastViewerFlushMs = 0;
  let viewerFlushChain: Promise<unknown> = Promise.resolve();

  function hashViewerSessionId(sessionId: string): string {
    return crypto.createHash('sha256').update(sessionId).digest('hex').slice(0, 12);
  }

  function detectViewerDevice(userAgentRaw: unknown): 'Mobile' | 'Tablet' | 'Desktop' {
    const ua = String(userAgentRaw || '').toLowerCase();
    if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/.test(ua)) return 'Tablet';
    if (/mobile|iphone|ipod|android|blackberry|opera mini|iemobile/.test(ua)) return 'Mobile';
    return 'Desktop';
  }

  async function ensureViewerStatsLoaded(): Promise<void> {
    if (viewerStatsLoaded) return;
    viewerStatsLoaded = true;
    try {
      const raw = await fs.promises.readFile(VIEWER_STATS_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedViewerStats> | null;
      if (parsed && typeof parsed === 'object') {
        persistedViewerStats = {
          totalUniqueViewers: Math.max(0, Number(parsed.totalUniqueViewers) || 0),
          totalTitleViews: Math.max(0, Number(parsed.totalTitleViews) || 0),
          daily:
            parsed.daily && typeof parsed.daily === 'object' ? { ...parsed.daily } : {},
          topTitles:
            parsed.topTitles && typeof parsed.topTitles === 'object'
              ? { ...parsed.topTitles }
              : {},
        };
      }
    } catch {
      // Start fresh when no viewer stats file exists yet
    }
  }

  function pruneViewerMemory(nowMs: number): void {
    const utcDate = new Date(nowMs).toISOString().slice(0, 10);
    if (utcDate !== currentViewerUtcDate) {
      currentViewerUtcDate = utcDate;
      todaySeenSessionIds.clear();
    }
    for (const [sid, entry] of activeViewers.entries()) {
      if (nowMs - entry.lastSeenMs > ACTIVE_VIEWER_WINDOW_MS) {
        activeViewers.delete(sid);
        lastCountedTitleBySession.delete(sid);
      }
    }
    const dayKeys = Object.keys(persistedViewerStats.daily).sort();
    while (dayKeys.length > 14) {
      const oldest = dayKeys.shift();
      if (oldest) delete persistedViewerStats.daily[oldest];
    }
    const titleKeys = Object.keys(persistedViewerStats.topTitles);
    if (titleKeys.length > 50) {
      const keep = Object.entries(persistedViewerStats.topTitles)
        .sort(([, a], [, b]) => b.views - a.views || b.lastViewedMs - a.lastViewedMs)
        .slice(0, 50);
      persistedViewerStats.topTitles = Object.fromEntries(keep);
    }
  }

  function scheduleViewerStatsFlush(nowMs: number, force = false): void {
    if (!viewerStatsDirty) return;
    if (!force && nowMs - lastViewerFlushMs < 20_000) return;
    lastViewerFlushMs = nowMs;
    viewerStatsDirty = false;
    const snapshot = JSON.stringify(persistedViewerStats, null, 2);
    viewerFlushChain = viewerFlushChain
      .then(async () => {
        await fs.promises.mkdir(AGENT_REG_DATA_DIR, { recursive: true });
        const tempPath = `${VIEWER_STATS_FILE}.${process.pid}.${Date.now()}.tmp`;
        await fs.promises.writeFile(tempPath, snapshot, 'utf8');
        await fs.promises.rename(tempPath, VIEWER_STATS_FILE);
      })
      .catch(() => {
        viewerStatsDirty = true;
      });
  }

  app.post('/api/viewers/heartbeat', async (req: Request, res: Response) => {
    try {
      await ensureViewerStatsLoaded();
      const body = (req.body || {}) as Record<string, unknown>;
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
      if (!/^[a-zA-Z0-9_-]{8,64}$/.test(sessionId)) {
        res.status(400).json({ error: 'Invalid viewer session ID.' });
        return;
      }

      const nowMs = Date.now();
      pruneViewerMemory(nowMs);

      const rawPage = typeof body.page === 'string' ? body.page.trim().toLowerCase() : 'home';
      const page = ALLOWED_VIEWER_PAGES.has(rawPage) ? rawPage : 'home';

      const watchingIdRaw = typeof body.watchingId === 'string' ? body.watchingId.trim() : '';
      const watchingId = /^[a-zA-Z0-9_-]{1,128}$/.test(watchingIdRaw) ? watchingIdRaw : undefined;
      const watchingTitleRaw =
        typeof body.watchingTitle === 'string' ? body.watchingTitle.trim().slice(0, 120) : '';
      const watchingTitle = watchingId && watchingTitleRaw ? watchingTitleRaw : undefined;
      const watchingTypeRaw =
        typeof body.watchingType === 'string' ? body.watchingType.trim().toLowerCase() : '';
      const watchingType =
        watchingId && ALLOWED_WATCHING_TYPES.has(watchingTypeRaw) ? watchingTypeRaw : undefined;

      let verifiedUser: VerifiedFirebaseUser | null = null;
      const authHeader = String(req.headers.authorization || '');
      if (authHeader.startsWith('Bearer ')) {
        const verified = await verifyFirebaseToken(req).catch(() => null);
        if (verified?.user && verified.user.signInProvider !== 'anonymous') {
          verifiedUser = verified.user;
        }
      }

      const existing = activeViewers.get(sessionId);
      if (!existing && activeViewers.size >= MAX_ACTIVE_VIEWERS) {
        res.json({ ok: true });
        return;
      }

      const publicId = existing?.publicId || hashViewerSessionId(sessionId);
      const isGuest = !verifiedUser;
      const displayName = verifiedUser
        ? (verifiedUser.displayName || verifiedUser.email.split('@')[0] || 'Member').slice(0, 80)
        : `Guest ${publicId.slice(0, 4).toUpperCase()}`;

      const entry: ActiveViewerSession = {
        sessionId,
        publicId,
        userId: verifiedUser?.uid,
        userEmail: verifiedUser?.email,
        displayName,
        isGuest,
        page,
        watchingId,
        watchingTitle,
        watchingType,
        device: existing?.device || detectViewerDevice(req.headers['user-agent']),
        firstSeenMs: existing?.firstSeenMs || nowMs,
        lastSeenMs: nowMs,
      };
      activeViewers.set(sessionId, entry);

      const dayBucket =
        persistedViewerStats.daily[currentViewerUtcDate] ||
        (persistedViewerStats.daily[currentViewerUtcDate] = {
          uniqueSessions: 0,
          titleViews: 0,
        });

      if (!todaySeenSessionIds.has(sessionId)) {
        todaySeenSessionIds.add(sessionId);
        dayBucket.uniqueSessions += 1;
        persistedViewerStats.totalUniqueViewers += 1;
        viewerStatsDirty = true;
      }

      const prevTitleId = lastCountedTitleBySession.get(sessionId);
      if (watchingId && watchingTitle && prevTitleId !== watchingId) {
        lastCountedTitleBySession.set(sessionId, watchingId);
        dayBucket.titleViews += 1;
        persistedViewerStats.totalTitleViews += 1;
        const currTitle = persistedViewerStats.topTitles[watchingId];
        persistedViewerStats.topTitles[watchingId] = {
          id: watchingId,
          title: watchingTitle,
          type: watchingType || currTitle?.type || 'movie',
          views: (currTitle?.views || 0) + 1,
          lastViewedMs: nowMs,
        };
        viewerStatsDirty = true;
      } else if (!watchingId) {
        lastCountedTitleBySession.delete(sessionId);
      }

      scheduleViewerStatsFlush(nowMs);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Unable to record viewer activity.' });
    }
  });

  app.post('/api/viewers/leave', (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
      if (/^[a-zA-Z0-9_-]{8,64}$/.test(sessionId)) {
        activeViewers.delete(sessionId);
        lastCountedTitleBySession.delete(sessionId);
      }
      res.json({ ok: true });
    } catch {
      res.json({ ok: true });
    }
  });

  app.get('/api/admin/viewers', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required to view live viewers.' });
        return;
      }

      await ensureViewerStatsLoaded();
      const nowMs = Date.now();
      pruneViewerMemory(nowMs);
      scheduleViewerStatsFlush(nowMs, false);

      const liveList = Array.from(activeViewers.values()).sort(
        (a, b) => b.lastSeenMs - a.lastSeenMs
      );
      let liveSignedInCount = 0;
      let liveGuestCount = 0;
      let liveWatchingCount = 0;
      const deviceBreakdown = { mobile: 0, tablet: 0, desktop: 0 };

      for (const viewer of liveList) {
        if (viewer.isGuest) liveGuestCount += 1;
        else liveSignedInCount += 1;
        if (viewer.watchingTitle) liveWatchingCount += 1;
        if (viewer.device === 'Mobile') deviceBreakdown.mobile += 1;
        else if (viewer.device === 'Tablet') deviceBreakdown.tablet += 1;
        else deviceBreakdown.desktop += 1;
      }

      const todayBucket = persistedViewerStats.daily[currentViewerUtcDate] || {
        uniqueSessions: 0,
        titleViews: 0,
      };

      const daily = Object.entries(persistedViewerStats.daily)
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-7)
        .map(([date, bucket]) => ({
          date,
          uniqueSessions: bucket.uniqueSessions,
          titleViews: bucket.titleViews,
        }));

      const topTitles = Object.values(persistedViewerStats.topTitles)
        .sort((a, b) => b.views - a.views || b.lastViewedMs - a.lastViewedMs)
        .slice(0, 15);

      res.json({
        liveCount: liveList.length,
        liveSignedInCount,
        liveGuestCount,
        liveWatchingCount,
        todayUniqueViewers: todayBucket.uniqueSessions,
        todayTitleViews: todayBucket.titleViews,
        totalUniqueViewers: persistedViewerStats.totalUniqueViewers,
        totalTitleViews: persistedViewerStats.totalTitleViews,
        deviceBreakdown,
        activeViewers: liveList.slice(0, 150).map((viewer) => ({
          id: viewer.publicId,
          displayName: viewer.displayName,
          userEmail: viewer.userEmail,
          isGuest: viewer.isGuest,
          page: viewer.page,
          watchingId: viewer.watchingId,
          watchingTitle: viewer.watchingTitle,
          watchingType: viewer.watchingType,
          device: viewer.device,
          firstSeenMs: viewer.firstSeenMs,
          lastSeenMs: viewer.lastSeenMs,
        })),
        topTitles,
        daily,
        updatedAtMs: nowMs,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load viewer statistics.',
      });
    }
  });

  // ===== REAL REFERRAL REWARDS & PAYOUT REQUESTS =====
  const REFERRALS_FILE = path.join(AGENT_REG_DATA_DIR, 'referrals.json');
  const REFERRAL_TARGET_COUNT = 10;
  const REFERRAL_REWARD_UGX = 5_000;
  const MAX_REFERRAL_USERS = 10_000;

  type ServerReferralStatus =
    | 'in_progress'
    | 'eligible'
    | 'pending_payout'
    | 'paid'
    | 'rejected';

  interface ServerReferralClaim {
    fullName: string;
    phoneNumber: string;
    requestedAtMs: number;
    reviewedAtMs?: number;
    adminNote?: string;
  }

  interface ServerReferrerRecord {
    uid: string;
    email: string;
    displayName: string;
    code: string;
    referredUids: string[];
    status: ServerReferralStatus;
    claim: ServerReferralClaim | null;
    createdAtMs: number;
    updatedAtMs: number;
  }

  interface PersistedReferralsData {
    referrers: Record<string, ServerReferrerRecord>;
    codeToUid: Record<string, string>;
    referredByUid: Record<string, string>;
  }

  let persistedReferrals: PersistedReferralsData = {
    referrers: {},
    codeToUid: {},
    referredByUid: {},
  };
  let referralsLoaded = false;
  let referralsFlushChain: Promise<unknown> = Promise.resolve();

  function makeReferralCode(uid: string): string {
    const hex = crypto
      .createHash('sha256')
      .update(`wanluomovies-ref-v1:${uid}`)
      .digest('hex');
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 8; i += 1) {
      const byte = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
      out += alphabet[byte % alphabet.length];
    }
    return out;
  }

  function normalizeUgandaPhone(raw: unknown): string | null {
    const digits = String(raw || '').replace(/[\s\-()]+/g, '');
    const match = digits.match(/^(?:\+?256|0)?(7\d{8})$/);
    return match ? `0${match[1]}` : null;
  }

  async function ensureReferralsLoaded(): Promise<void> {
    if (referralsLoaded) return;
    referralsLoaded = true;
    try {
      const raw = await fs.promises.readFile(REFERRALS_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedReferralsData> | null;
      if (parsed && typeof parsed === 'object') {
        persistedReferrals = {
          referrers:
            parsed.referrers && typeof parsed.referrers === 'object' ? { ...parsed.referrers } : {},
          codeToUid:
            parsed.codeToUid && typeof parsed.codeToUid === 'object' ? { ...parsed.codeToUid } : {},
          referredByUid:
            parsed.referredByUid && typeof parsed.referredByUid === 'object'
              ? { ...parsed.referredByUid }
              : {},
        };
      }
    } catch {
      // Start fresh when referrals.json does not exist yet
    }
  }

  async function persistReferrals(): Promise<void> {
    const snapshot = JSON.stringify(persistedReferrals, null, 2);
    const writeTask = referralsFlushChain.then(async () => {
      await fs.promises.mkdir(AGENT_REG_DATA_DIR, { recursive: true });
      const tempPath = `${REFERRALS_FILE}.${process.pid}.${Date.now()}.tmp`;
      await fs.promises.writeFile(tempPath, snapshot, 'utf8');
      await fs.promises.rename(tempPath, REFERRALS_FILE);
    });
    referralsFlushChain = writeTask.catch(() => undefined);
    await writeTask;
  }

  function getOrCreateReferrer(user: VerifiedFirebaseUser, nowMs: number): ServerReferrerRecord {
    const existing = persistedReferrals.referrers[user.uid];
    const displayName = (user.displayName || user.email.split('@')[0] || 'Member').slice(0, 80);
    if (existing) {
      existing.email = user.email || existing.email;
      existing.displayName = displayName || existing.displayName;
      if (!persistedReferrals.codeToUid[existing.code]) {
        persistedReferrals.codeToUid[existing.code] = user.uid;
      }
      if (existing.status === 'in_progress' && existing.referredUids.length >= REFERRAL_TARGET_COUNT) {
        existing.status = 'eligible';
      }
      return existing;
    }

    let code = makeReferralCode(user.uid);
    let attempts = 0;
    while (persistedReferrals.codeToUid[code] && persistedReferrals.codeToUid[code] !== user.uid) {
      attempts += 1;
      code = makeReferralCode(`${user.uid}:${attempts}`);
    }

    const record: ServerReferrerRecord = {
      uid: user.uid,
      email: user.email,
      displayName,
      code,
      referredUids: [],
      status: 'in_progress',
      claim: null,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    };
    persistedReferrals.referrers[user.uid] = record;
    persistedReferrals.codeToUid[code] = user.uid;
    return record;
  }

  function toClientReferralSummary(record: ServerReferrerRecord) {
    return {
      code: record.code,
      verifiedCount: record.referredUids.length,
      targetCount: REFERRAL_TARGET_COUNT,
      rewardUgx: REFERRAL_REWARD_UGX,
      status: record.status,
      claim: record.claim,
    };
  }

  function toAdminReferralRecord(record: ServerReferrerRecord) {
    return {
      uid: record.uid,
      email: record.email,
      displayName: record.displayName,
      code: record.code,
      verifiedCount: record.referredUids.length,
      status: record.status,
      createdAtMs: record.createdAtMs,
      updatedAtMs: record.updatedAtMs,
      claim: record.claim,
    };
  }

  app.get('/api/referrals/me', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult || authResult.user.signInProvider === 'anonymous') {
        res.status(401).json({ error: 'Please sign in to access your referral link.' });
        return;
      }

      await ensureReferralsLoaded();
      const nowMs = Date.now();
      const existed = Boolean(persistedReferrals.referrers[authResult.user.uid]);
      if (!existed && Object.keys(persistedReferrals.referrers).length >= MAX_REFERRAL_USERS) {
        res.status(503).json({ error: 'Referral program capacity reached.' });
        return;
      }

      const record = getOrCreateReferrer(authResult.user, nowMs);
      if (!existed) {
        await persistReferrals();
      }
      res.json(toClientReferralSummary(record));
    } catch {
      res.status(500).json({ error: 'Unable to load referral details.' });
    }
  });

  app.post('/api/referrals/track', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult || authResult.user.signInProvider === 'anonymous') {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const refCode = typeof body.refCode === 'string' ? body.refCode.trim().toUpperCase() : '';
      if (!/^[A-Z0-9]{8}$/.test(refCode)) {
        res.status(400).json({ error: 'Invalid referral code.' });
        return;
      }

      await ensureReferralsLoaded();
      const referredUid = authResult.user.uid;
      if (persistedReferrals.referredByUid[referredUid]) {
        res.json({ ok: true, credited: false });
        return;
      }

      const ownerUid = persistedReferrals.codeToUid[refCode];
      if (!ownerUid || ownerUid === referredUid) {
        res.json({ ok: true, credited: false });
        return;
      }

      const ownerRecord = persistedReferrals.referrers[ownerUid];
      if (!ownerRecord) {
        res.json({ ok: true, credited: false });
        return;
      }

      if (!ownerRecord.referredUids.includes(referredUid)) {
        ownerRecord.referredUids.push(referredUid);
        ownerRecord.updatedAtMs = Date.now();
        if (
          ownerRecord.status === 'in_progress' &&
          ownerRecord.referredUids.length >= REFERRAL_TARGET_COUNT
        ) {
          ownerRecord.status = 'eligible';
        }
        persistedReferrals.referredByUid[referredUid] = ownerUid;
        await persistReferrals();
        res.json({ ok: true, credited: true });
        return;
      }

      res.json({ ok: true, credited: false });
    } catch {
      res.status(500).json({ error: 'Unable to record referral.' });
    }
  });

  app.post('/api/referrals/claim', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult || authResult.user.signInProvider === 'anonymous') {
        res.status(401).json({ error: 'Please sign in to request a payout.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const fullName = typeof body.fullName === 'string' ? body.fullName.trim().slice(0, 80) : '';
      const phoneNumber = normalizeUgandaPhone(body.phoneNumber);

      if (fullName.length < 2) {
        res.status(400).json({ error: 'Enter your full name (at least 2 characters).' });
        return;
      }
      if (!phoneNumber) {
        res.status(400).json({ error: 'Enter a valid Uganda Mobile Money number (e.g. 0771234567).' });
        return;
      }

      await ensureReferralsLoaded();
      const record = persistedReferrals.referrers[authResult.user.uid];
      if (!record || record.referredUids.length < REFERRAL_TARGET_COUNT) {
        res.status(400).json({
          error: `You need ${REFERRAL_TARGET_COUNT} verified referrals before requesting ${REFERRAL_REWARD_UGX.toLocaleString()} UGX.`,
        });
        return;
      }
      if (record.status === 'pending_payout') {
        res.status(409).json({ error: 'A payout request is already pending admin review.' });
        return;
      }
      if (record.status === 'paid') {
        res.status(409).json({ error: 'This referral reward has already been marked as paid.' });
        return;
      }

      const nowMs = Date.now();
      record.claim = {
        fullName,
        phoneNumber,
        requestedAtMs: nowMs,
      };
      record.status = 'pending_payout';
      record.updatedAtMs = nowMs;
      await persistReferrals();

      res.json(toClientReferralSummary(record));
    } catch {
      res.status(500).json({ error: 'Unable to submit payout request.' });
    }
  });

  app.get('/api/admin/referrals', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required.' });
        return;
      }

      await ensureReferralsLoaded();
      const list = Object.values(persistedReferrals.referrers)
        .map(toAdminReferralRecord)
        .sort((a, b) => {
          const priority = (s: ServerReferralStatus) =>
            s === 'pending_payout' ? 0 : s === 'eligible' ? 1 : s === 'paid' ? 2 : 3;
          return priority(a.status) - priority(b.status) || b.verifiedCount - a.verifiedCount || b.updatedAtMs - a.updatedAtMs;
        });

      res.json({
        targetCount: REFERRAL_TARGET_COUNT,
        rewardUgx: REFERRAL_REWARD_UGX,
        totalReferrers: list.length,
        totalVerifiedReferrals: Object.keys(persistedReferrals.referredByUid).length,
        pendingPayoutCount: list.filter((r) => r.status === 'pending_payout').length,
        paidCount: list.filter((r) => r.status === 'paid').length,
        referrals: list,
      });
    } catch {
      res.status(500).json({ error: 'Unable to load referral payouts.' });
    }
  });

  app.post('/api/admin/referrals/:uid/status', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const isAdminCaller = await isServerAdmin(authResult.user, authResult.idToken);
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Admin access is required.' });
        return;
      }

      const targetUid = String(req.params.uid || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid)) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const nextStatus = typeof body.status === 'string' ? body.status.trim() : '';
      if (nextStatus !== 'pending_payout' && nextStatus !== 'paid' && nextStatus !== 'rejected') {
        res.status(400).json({ error: 'Invalid payout status.' });
        return;
      }
      const adminNote =
        typeof body.adminNote === 'string' ? body.adminNote.trim().slice(0, 200) : '';

      await ensureReferralsLoaded();
      const record = persistedReferrals.referrers[targetUid];
      if (!record || !record.claim) {
        res.status(404).json({ error: 'Payout request not found.' });
        return;
      }

      const nowMs = Date.now();
      record.status = nextStatus;
      record.claim.reviewedAtMs = nowMs;
      if (adminNote) {
        record.claim.adminNote = adminNote;
      }
      record.updatedAtMs = nowMs;
      await persistReferrals();

      res.json({ record: toAdminReferralRecord(record) });
    } catch {
      res.status(500).json({ error: 'Unable to update referral payout status.' });
    }
  });

  // ===== APP WALLET & AGENT/REFERRER COMMISSION SPLITS =====
  const WALLET_FILE = path.join(AGENT_REG_DATA_DIR, 'wallet-ledger.json');
  const MAX_WALLET_TRANSACTIONS = 5_000;
  const MAX_WALLET_PAYOUTS = 2_000;

  type WalletRecipientRole = 'agent' | 'referrer' | 'none';
  type WalletPayoutStatus = 'pending' | 'paid' | 'rejected';

  interface ServerWalletConfig {
    referrerCommissionPct: number;
    agentCommissionPct: number;
    minPayoutUgx: number;
    updatedAtMs: number;
    updatedBy: string;
  }

  interface ServerWalletTransaction {
    paymentId: string;
    payerUid: string;
    payerEmail: string;
    planId: string;
    planLabel: string;
    provider: string;
    grossAmount: number;
    currency: string;
    ownerAmount: number;
    commissionAmount: number;
    commissionPct: number;
    recipientUid: string | null;
    recipientEmail: string | null;
    recipientRole: WalletRecipientRole;
    isSplitPayment: boolean;
    createdAtMs: number;
  }

  interface ServerWalletPayoutRequest {
    id: string;
    recipientUid: string;
    recipientEmail: string;
    recipientName: string;
    phoneNumber: string;
    amountUgx: number;
    status: WalletPayoutStatus;
    reference: string;
    adminNote: string;
    requestedAtMs: number;
    reviewedAtMs?: number;
    mtnReferenceId?: string;
    pesajetReferenceId?: string;
    disbursementStatus?: 'PENDING' | 'SUCCESSFUL' | 'FAILED';
    disbursementError?: string;
  }

  interface PersistedWalletData {
    config: ServerWalletConfig;
    transactions: ServerWalletTransaction[];
    payouts: ServerWalletPayoutRequest[];
  }

  let persistedWallet: PersistedWalletData = {
    config: {
      referrerCommissionPct: 10,
      agentCommissionPct: 15,
      minPayoutUgx: 5_000,
      updatedAtMs: 0,
      updatedBy: 'system',
    },
    transactions: [],
    payouts: [],
  };
  let walletLoaded = false;
  let walletFlushChain: Promise<unknown> = Promise.resolve();

  function maskEmailForCommission(email: string): string {
    const clean = (email || '').trim();
    const atIdx = clean.indexOf('@');
    if (atIdx <= 0) return 'Subscriber';
    const local = clean.slice(0, atIdx);
    const domain = clean.slice(atIdx);
    const prefix = local.slice(0, Math.min(2, local.length));
    return `${prefix}***${domain}`;
  }

  function sanitizeWalletConfig(raw?: Partial<ServerWalletConfig>): ServerWalletConfig {
    const refPct = Math.round(Number(raw?.referrerCommissionPct));
    const agentPct = Math.round(Number(raw?.agentCommissionPct));
    const minPayout = Math.round(Number(raw?.minPayoutUgx));
    return {
      referrerCommissionPct: Number.isFinite(refPct) && refPct >= 0 && refPct <= 50 ? refPct : 10,
      agentCommissionPct: Number.isFinite(agentPct) && agentPct >= 0 && agentPct <= 50 ? agentPct : 15,
      minPayoutUgx:
        Number.isFinite(minPayout) && minPayout >= 500 && minPayout <= 500_000
          ? minPayout
          : 5_000,
      updatedAtMs: typeof raw?.updatedAtMs === 'number' ? raw.updatedAtMs : 0,
      updatedBy: typeof raw?.updatedBy === 'string' && raw.updatedBy ? raw.updatedBy : 'system',
    };
  }

  async function ensureWalletLoaded(): Promise<void> {
    if (walletLoaded) return;
    try {
      const raw = await fs.promises.readFile(WALLET_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedWalletData>;
      persistedWallet = {
        config: sanitizeWalletConfig(parsed?.config),
        transactions: Array.isArray(parsed?.transactions) ? parsed.transactions.slice(-MAX_WALLET_TRANSACTIONS) : [],
        payouts: Array.isArray(parsed?.payouts) ? parsed.payouts.slice(-MAX_WALLET_PAYOUTS) : [],
      };
    } catch {
      // Keep clean default wallet store if file doesn't exist yet
    }
    walletLoaded = true;
  }

  function persistWallet(): Promise<void> {
    const writeTask = async () => {
      await fs.promises.mkdir(AGENT_REG_DATA_DIR, { recursive: true });
      const tmpPath = `${WALLET_FILE}.${process.pid}.${Date.now()}.tmp`;
      const snapshot = JSON.stringify(persistedWallet);
      await fs.promises.writeFile(tmpPath, snapshot, 'utf8');
      await fs.promises.rename(tmpPath, WALLET_FILE);
    };
    const next = walletFlushChain.then(writeTask, writeTask);
    walletFlushChain = next.catch(() => undefined);
    return next;
  }

  async function isApprovedAgentUid(uid: string): Promise<boolean> {
    if (!uid) return false;
    try {
      const regs = await readServerAgentRegistrations();
      return regs.some((rec) => rec.userId === uid && rec.status === 'approved');
    } catch {
      return false;
    }
  }

  function computeRecipientBalance(uid: string) {
    let lifetimeEarnedUgx = 0;
    let pendingPayoutUgx = 0;
    let paidOutUgx = 0;
    for (const tx of persistedWallet.transactions) {
      if (tx.recipientUid === uid && tx.currency.toUpperCase() === 'UGX') {
        lifetimeEarnedUgx += tx.commissionAmount;
      }
    }
    for (const p of persistedWallet.payouts) {
      if (p.recipientUid !== uid) continue;
      if (p.status === 'pending') pendingPayoutUgx += p.amountUgx;
      if (p.status === 'paid') paidOutUgx += p.amountUgx;
    }
    const availableUgx = Math.max(0, Math.round(lifetimeEarnedUgx - pendingPayoutUgx - paidOutUgx));
    return {
      lifetimeEarnedUgx: Math.round(lifetimeEarnedUgx),
      pendingPayoutUgx: Math.round(pendingPayoutUgx),
      paidOutUgx: Math.round(paidOutUgx),
      availableUgx,
    };
  }

  async function creditVerifiedPaymentToWallet(params: {
    paymentId: string;
    payerUid: string;
    payerEmail: string;
    planId: string;
    planLabel: string;
    provider: string;
    grossAmount: number;
    currency: string;
    isSplitPayment: boolean;
  }): Promise<void> {
    await Promise.all([ensureWalletLoaded(), ensureReferralsLoaded()]);
    const cleanId = String(params.paymentId || '').trim().slice(0, 128);
    if (!cleanId) return;
    if (persistedWallet.transactions.some((t) => t.paymentId === cleanId)) {
      return;
    }

    const grossAmount = Math.max(0, Math.round(Number(params.grossAmount) * 100) / 100);
    if (grossAmount <= 0) return;

    const referredOwnerUid = persistedReferrals.referredByUid[params.payerUid] || null;
    let recipientUid: string | null = null;
    let recipientEmail: string | null = null;
    let recipientRole: WalletRecipientRole = 'none';
    let commissionPct = 0;

    if (referredOwnerUid && referredOwnerUid !== params.payerUid) {
      const refRecord = persistedReferrals.referrers[referredOwnerUid];
      if (refRecord) {
        recipientUid = referredOwnerUid;
        recipientEmail = refRecord.email || null;
        const isAgent = await isApprovedAgentUid(referredOwnerUid);
        recipientRole = isAgent ? 'agent' : 'referrer';
        commissionPct = isAgent
          ? persistedWallet.config.agentCommissionPct
          : persistedWallet.config.referrerCommissionPct;
      }
    }

    const rawCommission = (grossAmount * commissionPct) / 100;
    const commissionAmount =
      params.currency.toUpperCase() === 'UGX'
        ? Math.min(grossAmount, Math.max(0, Math.round(rawCommission)))
        : Math.min(grossAmount, Math.max(0, Math.round(rawCommission * 100) / 100));
    const ownerAmount = Math.max(0, Math.round((grossAmount - commissionAmount) * 100) / 100);

    persistedWallet.transactions.push({
      paymentId: cleanId,
      payerUid: params.payerUid,
      payerEmail: String(params.payerEmail || '').trim().slice(0, 200),
      planId: String(params.planId || '').trim().slice(0, 64),
      planLabel: String(params.planLabel || params.planId || 'Subscription').trim().slice(0, 80),
      provider: String(params.provider || 'gateway').trim().slice(0, 40),
      grossAmount,
      currency: String(params.currency || 'UGX').trim().toUpperCase().slice(0, 10),
      ownerAmount,
      commissionAmount,
      commissionPct,
      recipientUid,
      recipientEmail,
      recipientRole,
      isSplitPayment: Boolean(params.isSplitPayment),
      createdAtMs: Date.now(),
    });
    if (persistedWallet.transactions.length > MAX_WALLET_TRANSACTIONS) {
      persistedWallet.transactions = persistedWallet.transactions.slice(-MAX_WALLET_TRANSACTIONS);
    }
    await persistWallet();
  }

  async function buildMemberWalletResponse(uid: string) {
    const balances = computeRecipientBalance(uid);
    const isAgent = await isApprovedAgentUid(uid);
    const commissionPct = isAgent
      ? persistedWallet.config.agentCommissionPct
      : persistedWallet.config.referrerCommissionPct;
    const commissions = persistedWallet.transactions
      .filter((t) => t.recipientUid === uid)
      .slice()
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, 100)
      .map((t) => ({
        paymentId: t.paymentId,
        payerMasked: maskEmailForCommission(t.payerEmail),
        planLabel: t.planLabel,
        grossAmount: t.grossAmount,
        currency: t.currency,
        commissionPct: t.commissionPct,
        commissionAmount: t.commissionAmount,
        role: t.recipientRole,
        createdAtMs: t.createdAtMs,
      }));
    const payouts = persistedWallet.payouts
      .filter((p) => p.recipientUid === uid)
      .slice()
      .sort((a, b) => b.requestedAtMs - a.requestedAtMs)
      .slice(0, 50);

    return {
      ...balances,
      isAgent,
      commissionPct,
      minPayoutUgx: persistedWallet.config.minPayoutUgx,
      commissions,
      payouts,
    };
  }

  app.get('/api/wallet/me', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult || authResult.user.signInProvider === 'anonymous') {
        res.status(401).json({ error: 'Please sign in to view your earnings wallet.' });
        return;
      }
      await ensureWalletLoaded();
      res.json(await buildMemberWalletResponse(authResult.user.uid));
    } catch {
      res.status(500).json({ error: 'Unable to load wallet earnings.' });
    }
  });

  app.post('/api/wallet/payout-request', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult || authResult.user.signInProvider === 'anonymous') {
        res.status(401).json({ error: 'Please sign in to request a payout.' });
        return;
      }
      await ensureWalletLoaded();
      const body = (req.body || {}) as Record<string, unknown>;
      const fullName = typeof body.fullName === 'string' ? body.fullName.trim().slice(0, 80) : '';
      const phoneNumber = normalizeUgandaPhone(body.phoneNumber);
      const amountUgx = Math.round(Number(body.amountUgx));

      if (fullName.length < 2) {
        res.status(400).json({ error: 'Enter your full name (at least 2 characters).' });
        return;
      }
      if (!phoneNumber) {
        res.status(400).json({ error: 'Enter a valid Uganda MTN or Airtel phone number.' });
        return;
      }
      const balances = computeRecipientBalance(authResult.user.uid);
      if (!Number.isFinite(amountUgx) || amountUgx < persistedWallet.config.minPayoutUgx) {
        res.status(400).json({
          error: `Minimum payout request is ${persistedWallet.config.minPayoutUgx.toLocaleString()} UGX.`,
        });
        return;
      }
      if (amountUgx > balances.availableUgx) {
        res.status(400).json({
          error: `Requested amount exceeds your available balance (${balances.availableUgx.toLocaleString()} UGX).`,
        });
        return;
      }

      const payoutId = `payout-${crypto.randomBytes(8).toString('hex')}`;
      persistedWallet.payouts.push({
        id: payoutId,
        recipientUid: authResult.user.uid,
        recipientEmail: authResult.user.email || '',
        recipientName: fullName,
        phoneNumber,
        amountUgx,
        status: 'pending',
        reference: '',
        adminNote: '',
        requestedAtMs: Date.now(),
      });
      if (persistedWallet.payouts.length > MAX_WALLET_PAYOUTS) {
        persistedWallet.payouts = persistedWallet.payouts.slice(-MAX_WALLET_PAYOUTS);
      }
      await persistWallet();
      res.status(201).json(await buildMemberWalletResponse(authResult.user.uid));
    } catch {
      res.status(500).json({ error: 'Unable to submit payout request.' });
    }
  });

  app.get('/api/admin/wallet', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (!isServerRootOwner(authResult.user)) {
        res.status(403).json({ error: 'Only the root owner can access the app wallet.' });
        return;
      }
      await ensureWalletLoaded();

      let grossCollectedUgx = 0;
      let ownerNetUgx = 0;
      let totalCommissionsUgx = 0;
      let pendingPayoutUgx = 0;
      let pendingPayoutCount = 0;
      let commissionsPaidUgx = 0;
      const recipientMap = new Map<
        string,
        { uid: string; email: string; role: WalletRecipientRole; earnedUgx: number; paidUgx: number; pendingUgx: number }
      >();

      for (const tx of persistedWallet.transactions) {
        if (tx.currency.toUpperCase() === 'UGX') {
          grossCollectedUgx += tx.grossAmount;
          ownerNetUgx += tx.ownerAmount;
          totalCommissionsUgx += tx.commissionAmount;
        }
        if (tx.recipientUid && tx.currency.toUpperCase() === 'UGX' && tx.commissionAmount > 0) {
          const existing = recipientMap.get(tx.recipientUid) || {
            uid: tx.recipientUid,
            email: tx.recipientEmail || tx.recipientUid,
            role: tx.recipientRole,
            earnedUgx: 0,
            paidUgx: 0,
            pendingUgx: 0,
          };
          existing.earnedUgx += tx.commissionAmount;
          if (tx.recipientRole === 'agent') existing.role = 'agent';
          recipientMap.set(tx.recipientUid, existing);
        }
      }

      for (const p of persistedWallet.payouts) {
        const existing = recipientMap.get(p.recipientUid);
        if (p.status === 'pending') {
          pendingPayoutUgx += p.amountUgx;
          pendingPayoutCount += 1;
          if (existing) existing.pendingUgx += p.amountUgx;
        } else if (p.status === 'paid') {
          commissionsPaidUgx += p.amountUgx;
          if (existing) existing.paidUgx += p.amountUgx;
        }
      }

      const commissionsOwedUgx = Math.max(0, Math.round(totalCommissionsUgx - commissionsPaidUgx));
      const transactions = persistedWallet.transactions
        .slice()
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
        .slice(0, 300);
      const payouts = persistedWallet.payouts
        .slice()
        .sort((a, b) => {
          const rank = (s: WalletPayoutStatus) => (s === 'pending' ? 0 : s === 'paid' ? 1 : 2);
          return rank(a.status) - rank(b.status) || b.requestedAtMs - a.requestedAtMs;
        });

      let pesajetDisbursementConfigured = false;
      try {
        const gwStore = await readGatewayStore();
        const pesajetCreds = gwStore.credentials.pesajet || getPesajetEnvCredentials();
        pesajetDisbursementConfigured = hasPesajetDisbursementCredentials(pesajetCreds);
      } catch {
        pesajetDisbursementConfigured = hasPesajetDisbursementCredentials(getPesajetEnvCredentials());
      }

      res.json({
        config: persistedWallet.config,
        pesajetDisbursementConfigured,
        summary: {
          grossCollectedUgx: Math.round(grossCollectedUgx),
          ownerNetUgx: Math.round(ownerNetUgx),
          totalCommissionsUgx: Math.round(totalCommissionsUgx),
          commissionsOwedUgx,
          commissionsPaidUgx: Math.round(commissionsPaidUgx),
          pendingPayoutUgx: Math.round(pendingPayoutUgx),
          pendingPayoutCount,
          availableAppUgx: Math.max(0, Math.round(ownerNetUgx)),
          transactionCount: persistedWallet.transactions.length,
        },
        transactions,
        payouts,
        recipients: Array.from(recipientMap.values()).map((r) => ({
          ...r,
          earnedUgx: Math.round(r.earnedUgx),
          paidUgx: Math.round(r.paidUgx),
          pendingUgx: Math.round(r.pendingUgx),
          availableUgx: Math.max(0, Math.round(r.earnedUgx - r.paidUgx - r.pendingUgx)),
        })),
      });
    } catch {
      res.status(500).json({ error: 'Unable to load admin wallet summary.' });
    }
  });

  app.put('/api/admin/wallet/config', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (!isServerRootOwner(authResult.user)) {
        res.status(403).json({ error: 'Only the root owner can update commission split settings.' });
        return;
      }
      await ensureWalletLoaded();
      const body = (req.body || {}) as Record<string, unknown>;
      const refPct = Math.round(Number(body.referrerCommissionPct));
      const agentPct = Math.round(Number(body.agentCommissionPct));
      const minPayoutUgx = Math.round(Number(body.minPayoutUgx));

      if (!Number.isFinite(refPct) || refPct < 0 || refPct > 50) {
        res.status(400).json({ error: 'Referrer commission must be between 0% and 50%.' });
        return;
      }
      if (!Number.isFinite(agentPct) || agentPct < 0 || agentPct > 50) {
        res.status(400).json({ error: 'Agent commission must be between 0% and 50%.' });
        return;
      }
      if (!Number.isFinite(minPayoutUgx) || minPayoutUgx < 500 || minPayoutUgx > 500_000) {
        res.status(400).json({ error: 'Minimum payout must be between 500 and 500,000 UGX.' });
        return;
      }

      persistedWallet.config = {
        referrerCommissionPct: refPct,
        agentCommissionPct: agentPct,
        minPayoutUgx,
        updatedAtMs: Date.now(),
        updatedBy: authResult.user.email || authResult.user.uid,
      };
      await persistWallet();
      res.json({ config: persistedWallet.config });
    } catch {
      res.status(500).json({ error: 'Unable to save commission settings.' });
    }
  });

  app.patch('/api/admin/wallet/payouts/:id', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (!isServerRootOwner(authResult.user)) {
        res.status(403).json({ error: 'Only the root owner can review payout requests.' });
        return;
      }
      await ensureWalletLoaded();
      const payoutId = String(req.params.id || '').trim();
      const payout = persistedWallet.payouts.find((p) => p.id === payoutId);
      if (!payout) {
        res.status(404).json({ error: 'Payout request not found.' });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const nextStatus = String(body.status || '').trim();
      if (nextStatus !== 'paid' && nextStatus !== 'rejected') {
        res.status(400).json({ error: 'Status must be "paid" or "rejected".' });
        return;
      }
      if (payout.status !== 'pending' && payout.status !== nextStatus) {
        res.status(409).json({ error: `This payout is already marked ${payout.status}.` });
        return;
      }
      payout.status = nextStatus;
      payout.reference = typeof body.reference === 'string' ? body.reference.trim().slice(0, 100) : payout.reference;
      payout.adminNote = typeof body.adminNote === 'string' ? body.adminNote.trim().slice(0, 200) : payout.adminNote;
      payout.reviewedAtMs = Date.now();
      await persistWallet();
      res.json({ payout });
    } catch {
      res.status(500).json({ error: 'Unable to update payout status.' });
    }
  });


  app.post('/api/admin/wallet/payouts/:id/pesajet-transfer', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (!isServerRootOwner(authResult.user)) {
        res.status(403).json({ error: 'Only the root owner can send PesaJet payouts.' });
        return;
      }
      await ensureWalletLoaded();
      const payoutId = String(req.params.id || '').trim();
      const payout = persistedWallet.payouts.find((p) => p.id === payoutId);
      if (!payout) {
        res.status(404).json({ error: 'Payout request not found.' });
        return;
      }
      if (payout.status !== 'pending') {
        res.status(409).json({ error: `This payout is already ${payout.status}.` });
        return;
      }
      if (payout.pesajetReferenceId && payout.disbursementStatus === 'PENDING') {
        res.status(409).json({
          error: 'A PesaJet transfer is already pending for this payout. Use Check Status instead.',
        });
        return;
      }

      const gwStore = await readGatewayStore();
      const pesajetCreds = gwStore.credentials.pesajet || getPesajetEnvCredentials();
      if (!pesajetCreds || !hasPesajetDisbursementCredentials(pesajetCreds)) {
        res.status(400).json({
          error: 'Add your PesaJet Public and Secret Keys in Admin Settings → Payment gateways or server secrets first.',
        });
        return;
      }

      const idempotencyRef = `pj-payout-${crypto.randomUUID()}`;
      payout.pesajetReferenceId = idempotencyRef;
      payout.disbursementStatus = 'PENDING';
      payout.disbursementError = '';
      await persistWallet();

      try {
        const started = await initiatePesajetDisbursement(pesajetCreds, {
          referenceId: idempotencyRef,
          phone: payout.phoneNumber,
          amountUgx: payout.amountUgx,
          externalId: payout.id,
          note: `Payout for ${payout.recipientName}`,
        });
        payout.pesajetReferenceId = started.referenceId || idempotencyRef;
        await persistWallet();
        res.json({ payout });
      } catch (err) {
        payout.disbursementStatus = 'FAILED';
        payout.disbursementError =
          err instanceof Error ? err.message.slice(0, 220) : 'PesaJet transfer failed.';
        await persistWallet();
        res.status(502).json({ error: payout.disbursementError, payout });
      }
    } catch {
      res.status(500).json({ error: 'Unable to initiate PesaJet payout.' });
    }
  });

  app.post('/api/admin/wallet/payouts/:id/pesajet-status', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (!isServerRootOwner(authResult.user)) {
        res.status(403).json({ error: 'Only the root owner can check PesaJet payout status.' });
        return;
      }
      await ensureWalletLoaded();
      const payoutId = String(req.params.id || '').trim();
      const payout = persistedWallet.payouts.find((p) => p.id === payoutId);
      if (!payout || !payout.pesajetReferenceId) {
        res.status(404).json({ error: 'No PesaJet transfer reference found for this payout.' });
        return;
      }
      const gwStore = await readGatewayStore();
      const pesajetCreds = gwStore.credentials.pesajet || getPesajetEnvCredentials();
      if (!pesajetCreds || !hasPesajetDisbursementCredentials(pesajetCreds)) {
        res.status(400).json({ error: 'PesaJet credentials are not configured.' });
        return;
      }

      const result = await queryPesajetDisbursement(
        pesajetCreds,
        payout.pesajetReferenceId,
        payout.id
      );
      payout.disbursementStatus = result.status;
      if (result.status === 'SUCCESSFUL') {
        payout.status = 'paid';
        payout.reference = result.financialTransactionId || payout.pesajetReferenceId;
        payout.disbursementError = '';
        payout.reviewedAtMs = Date.now();
      } else if (result.status === 'FAILED') {
        payout.disbursementError = result.reason || 'Transfer failed on PesaJet.';
      }
      await persistWallet();
      res.json({ payout, result });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to check PesaJet transfer status.',
      });
    }
  });

  app.post('/api/admin/payment-backend/test', async (req: Request, res: Response) => {
    try {
      const authResult = await verifyFirebaseToken(req);
      if (!authResult) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (!isServerRootOwner(authResult.user)) {
        res.status(403).json({ error: 'Only the root owner can test the payment backend URL.' });
        return;
      }

      const body = (req.body || {}) as { url?: unknown };
      const rawUrl = typeof body.url === 'string' ? body.url : '';
      const safeBaseUrl = validatePaymentBackendUrl(rawUrl);
      if (!safeBaseUrl) {
        res.status(400).json({
          error: 'Enter a valid public https:// payment backend URL with no embedded credentials or private IP address.',
        });
        return;
      }

      const isPesapal = isPesapalHost(safeBaseUrl);
      const startedAt = Date.now();
      const baseWithoutSubmit = safeBaseUrl.replace(/\/submit-order$/, '');
      const probePath = isPesapal ? '/' : '/health';
      const probeUrl = isPesapal ? safeBaseUrl : `${baseWithoutSubmit}/health`;

      let probeRes: globalThis.Response;
      let resolvedPath = probePath;
      try {
        probeRes = await fetch(probeUrl, {
          method: 'GET',
          headers: { Accept: 'application/json, text/plain;q=0.8, */*;q=0.5' },
          redirect: 'manual',
          signal: AbortSignal.timeout(6000),
        });
        if (!isPesapal && (probeRes.status === 404 || probeRes.status === 405)) {
          resolvedPath = '/';
          probeRes = await fetch(baseWithoutSubmit, {
            method: 'HEAD',
            redirect: 'manual',
            signal: AbortSignal.timeout(6000),
          });
        }
      } catch (err) {
        const message =
          err instanceof Error && err.name === 'TimeoutError'
            ? 'Connection timed out after 6 seconds.'
            : 'Could not reach that HTTPS host from the app server.';
        res.json({
          ok: false,
          url: safeBaseUrl,
          isPesapal,
          probePath: resolvedPath,
          httpStatus: null,
          latencyMs: Date.now() - startedAt,
          message,
        });
        return;
      }

      const latencyMs = Date.now() - startedAt;
      const status = probeRes.status;
      const isRedirect = status >= 300 && status < 400;
      const reachable = status >= 200 && status < 500;
      const message = isPesapal
        ? reachable
          ? `Pesapal endpoint is reachable (HTTP ${status}, ${latencyMs} ms).`
          : `Pesapal returned HTTP ${status}. Check the URL and try again.`
        : isRedirect
          ? `Server responded with a redirect (HTTP ${status}). Point directly to the final HTTPS base URL.`
          : reachable
            ? status < 300
              ? `Custom payment backend responded successfully (HTTP ${status}, ${latencyMs} ms).`
              : `Host is reachable (HTTP ${status} on ${resolvedPath}, ${latencyMs} ms). Ensure POST /submit-order and GET /status are enabled.`
            : `Custom payment backend returned HTTP ${status} (${latencyMs} ms).`;

      res.json({
        ok: reachable && !isRedirect,
        url: safeBaseUrl,
        isPesapal,
        probePath: resolvedPath,
        httpStatus: status,
        latencyMs,
        message,
      });
    } catch {
      res.status(500).json({ error: 'Unable to test payment backend URL.' });
    }
  });

  app.get('/api/admin/pesajet/diagnostics', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const authResult = await requireVerifiedGatewayAdmin(req, res);
      if (!authResult) return;

      let storeCreds: PaymentGatewayCredentials | null = null;
      let activeGateway: string | null = DEFAULT_PAYMENT_GATEWAY_ID;
      try {
        const hydrated = await hydrateGatewayStoreFromFirestore(authResult.idToken);
        storeCreds = hydrated.store.credentials.pesajet || null;
        activeGateway = hydrated.store.activeGateway || DEFAULT_PAYMENT_GATEWAY_ID;
      } catch (hydrateErr) {
        console.warn(
          '[pesajet-diagnostics] Firestore hydration failed, falling back to local store:',
          hydrateErr instanceof Error ? hydrateErr.message : hydrateErr
        );
        try {
          const fallbackStore = await readGatewayStore();
          storeCreds = fallbackStore.credentials.pesajet || null;
          activeGateway = fallbackStore.activeGateway || DEFAULT_PAYMENT_GATEWAY_ID;
        } catch {
          storeCreds = null;
        }
      }

      const safeTrim = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
      const envCreds = getPesajetEnvCredentials();
      const effectiveCreds = storeCreds || envCreds;
      const credentialSource: 'admin' | 'environment' | 'none' = storeCreds
        ? 'admin'
        : envCreds
        ? 'environment'
        : 'none';
      const mode = effectiveCreds?.mode === 'sandbox' ? 'sandbox' : 'live';
      const hasPublicKey = Boolean(
        safeTrim(effectiveCreds?.publicKey) || safeTrim(effectiveCreds?.apiKey)
      );
      const hasSecretKey = Boolean(
        safeTrim(effectiveCreds?.secretKey) || safeTrim(effectiveCreds?.apiKey)
      );
      const hasWebhookSecret = Boolean(
        safeTrim(storeCreds?.webhookSecret) ||
          safeTrim(envCreds?.webhookSecret) ||
          safeTrim(process.env.PESAJET_WEBHOOK_SECRET)
      );
      let resolvedBaseUrl = 'https://payments.pesajet.com/api/v1';
      let baseUrlError: string | null = null;
      try {
        resolvedBaseUrl = getPesajetResolvedBaseUrl(
          mode,
          typeof effectiveCreds?.apiBaseUrl === 'string' ? effectiveCreds.apiBaseUrl : undefined
        );
      } catch (err) {
        baseUrlError = err instanceof Error ? err.message : 'Invalid PesaJet base URL.';
      }
      let origin = 'https://wanluomovies.com';
      try {
        origin = resolvePublicOrigin(req);
      } catch {
        origin = 'https://wanluomovies.com';
      }

      const recentWebhooks = pesajetWebhookDiagLog.map((entry) => ({
        receivedAtMs: Number(entry.receivedAtMs) || 0,
        accepted: Boolean(entry.accepted),
        httpStatus: Number(entry.httpStatus) || 0,
        eventType: typeof entry.eventType === 'string' ? entry.eventType : '',
        status: typeof entry.status === 'string' ? entry.status : '',
        maskedRef: typeof entry.maskedRef === 'string' ? entry.maskedRef : '—',
        reason: typeof entry.reason === 'string' ? entry.reason : '',
      }));

      res.json({
        activeGateway,
        credentialSource,
        mode,
        hasPublicKey,
        hasSecretKey,
        hasWebhookSecret,
        disbursementReady: hasPesajetDisbursementCredentials(effectiveCreds),
        resolvedBaseUrl,
        baseUrlError,
        webhookUrl: `${origin}/api/pesajet/webhook`,
        cachedEventsCount: pesajetWebhookEvents.size,
        recentWebhooks,
      });
    } catch (err) {
      console.error(
        '[pesajet-diagnostics] GET /api/admin/pesajet/diagnostics failed:',
        err instanceof Error ? err.stack || err.message : err
      );
      if (!res.headersSent) {
        res.status(500).json({ error: 'Unable to load PesaJet diagnostics.' });
      }
    }
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  const escapeHtmlAttr = (value: string): string =>
    value
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/'/g, '&#39;');

  const resolvePublicShareOrigin = (req: Request): string => {
    const rawForwardedHost = String(req.headers['x-forwarded-host'] || '')
      .split(',')[0]
      .trim();
    const rawHost = rawForwardedHost || String(req.headers.host || '').trim();
    const validHost = /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(rawHost) ? rawHost : '';
    const isLocalHost =
      !validHost ||
      /^localhost(?::\d+)?$/i.test(validHost) ||
      /^127\.0\.0\.1(?::\d+)?$/.test(validHost);

    const envAppUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    if (isLocalHost && envAppUrl && /^https?:\/\//i.test(envAppUrl) && !envAppUrl.includes('MY_APP_URL')) {
      try {
        return new URL(envAppUrl).origin;
      } catch {
        // Fall through to request host
      }
    }

    if (!validHost) return '';

    const rawProto = String(req.headers['x-forwarded-proto'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const protocol = rawProto === 'https' || !isLocalHost ? 'https' : rawProto === 'http' ? 'http' : req.protocol || 'http';
    return `${protocol}://${validHost}`;
  };

  const injectSocialShareMeta = (html: string, req: Request): string => {
    const origin = resolvePublicShareOrigin(req);
    if (!origin) return html;
    const rawPath = (req.path || '/').startsWith('/') ? req.path || '/' : `/${req.path}`;
    const safeCanonical = escapeHtmlAttr(`${origin}${rawPath}`);
    const safeImage = escapeHtmlAttr(`${origin}/pwa-512x512.png`);
    const jsonSafeImage = JSON.stringify(`${origin}/pwa-512x512.png`).slice(1, -1);
    const jsonSafeHomeUrl = JSON.stringify(`${origin}/`).slice(1, -1);

    let updated = html
      .replace(
        /(<link\s+rel=["']image_src["']\s+href=["'])[^"']*(['"]\s*\/?>)/i,
        `$1${safeImage}$2`
      )
      .replace(
        /(<meta\s+property=["']og:url["']\s+content=["'])[^"']*(['"]\s*\/?>)/i,
        `$1${safeCanonical}$2`
      )
      .replace(
        /(<meta\s+property=["']og:image["']\s+content=["'])[^"']*(['"]\s*\/?>)/i,
        `$1${safeImage}$2`
      )
      .replace(
        /(<meta\s+property=["']og:image:secure_url["']\s+content=["'])[^"']*(['"]\s*\/?>)/i,
        `$1${safeImage}$2`
      )
      .replace(
        /(<meta\s+name=["']twitter:image["']\s+content=["'])[^"']*(['"]\s*\/?>)/i,
        `$1${safeImage}$2`
      )
      .replace(/"(image|logo)"\s*:\s*"\/pwa-512x512\.png"/g, `"$1": "${jsonSafeImage}"`)
      .replace(/"url"\s*:\s*"\/"/g, `"url": "${jsonSafeHomeUrl}"`);

    if (/<link\s+rel=["']canonical["']/i.test(updated)) {
      updated = updated.replace(
        /(<link\s+rel=["']canonical["']\s+href=["'])[^"']*(['"]\s*\/?>)/i,
        `$1${safeCanonical}$2`
      );
    } else {
      updated = updated.replace(
        /<\/head>/i,
        `    <link rel="canonical" href="${safeCanonical}" />\n  </head>`
      );
    }

    return updated;
  };

  if (withFrontend && !process.env.VERCEL) {
    const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.join(__dirname, 'dist'));
    if (isProd) {
      app.use(express.static(path.join(__dirname, 'dist'), { index: false }));
      app.get('*', (req: Request, res: Response) => {
        const indexPath = path.join(__dirname, 'dist', 'index.html');
        try {
          const rawHtml = fs.readFileSync(indexPath, 'utf-8');
          res
            .status(200)
            .setHeader('Content-Type', 'text/html; charset=utf-8')
            .end(injectSocialShareMeta(rawHtml, req));
        } catch {
          res.sendFile(indexPath);
        }
      });
    } else {
      app.get('/manifest.webmanifest', (_req: Request, res: Response) => {
        res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.json({
          id: '/',
          name: 'Wanluomovies — Nigerians & Action',
          short_name: 'Wanluomovies',
          description: 'Watch Nigerian movies, action films, series, and live TV with fast mobile streaming and downloads.',
          lang: 'en',
          dir: 'ltr',
          categories: ['entertainment', 'video'],
          prefer_related_applications: false,
          start_url: '/',
          scope: '/',
          display: 'standalone',
          display_override: ['standalone', 'minimal-ui'],
          background_color: '#f0f5fc',
          theme_color: '#f0f5fc',
          orientation: 'any',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
          shortcuts: [
            {
              name: 'Home Catalog',
              short_name: 'Home',
              url: '/',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
          ],
        });
      });

      app.get('/sw.js', (_req: Request, res: Response) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(
          "self.addEventListener('install', () => self.skipWaiting());\nself.addEventListener('activate', () => self.registration.unregister().catch(() => undefined));\n"
        );
      });

      process.env.DISABLE_HMR = 'true';
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          hmr: false,
          ws: httpServer ? { server: httpServer } : false,
          forwardConsole: false,
        },
        appType: 'spa',
      });
      app.use(async (req: Request, res: Response, next: NextFunction) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          next();
          return;
        }
        const reqPath = req.path || '/';
        if (
          reqPath.startsWith('/api/') ||
          reqPath.startsWith('/assets/') ||
          reqPath.startsWith('/images/') ||
          reqPath.startsWith('/audio/') ||
          reqPath.startsWith('/uploads/') ||
          reqPath.startsWith('/@') ||
          reqPath.startsWith('/src/') ||
          reqPath.startsWith('/node_modules/') ||
          (path.extname(reqPath) !== '' && path.extname(reqPath) !== '.html')
        ) {
          next();
          return;
        }
        const accept = String(req.headers.accept || '');
        if (accept && !accept.includes('text/html') && !accept.includes('*/*')) {
          next();
          return;
        }
        try {
          const rawHtml = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf-8');
          const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
          const withMeta = injectSocialShareMeta(transformed, req);
          res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').end(withMeta);
        } catch (err) {
          next(err);
        }
      });
      app.use(vite.middlewares);
    }
  }

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const errObj = err as { status?: unknown; statusCode?: unknown; type?: unknown; message?: unknown };
    const statusNum = Number(errObj?.status ?? errObj?.statusCode ?? 0);
    if (errObj?.type === 'entity.too.large' || statusNum === 413) {
      res.status(413).json({ error: 'Request payload too large.' });
      return;
    }
    if (err instanceof SyntaxError && statusNum === 400) {
      res.status(400).json({ error: 'Malformed JSON request payload.' });
      return;
    }
    const safeMsg = err instanceof Error ? err.message.slice(0, 160) : 'Unknown error';
    console.error(`[server] unhandled error on ${req.method} ${req.path}: ${safeMsg}`);
    res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}

function resolveListenPort(): number {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--port' && args[i + 1]) {
      const parsed = Number(args[i + 1]);
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    } else if (arg.startsWith('--port=')) {
      const parsed = Number(arg.slice('--port='.length));
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    }
  }
  return Number(process.env.PORT) || 3000;
}

async function startServer() {
  const httpServer = http.createServer();
  // Allow long-running movie streams and live transcodes of any file size
  httpServer.requestTimeout = 0;
  httpServer.timeout = 0;
  const app = await createServerApp(true, httpServer);
  httpServer.on('request', app);
  const port = resolveListenPort();
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

if (!process.env.VERCEL && import.meta.url && process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  void startServer();
}
