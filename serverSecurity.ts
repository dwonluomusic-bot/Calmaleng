import type { NextFunction, Request, Response } from 'express';

export interface SecurityShieldOptions {
  blockDurationMs?: number;
  repeatBlockDurationMs?: number;
  authStrikeWindowMs?: number;
  authStrikeThreshold?: number;
  maxBlockedIps?: number;
  maxRateBuckets?: number;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

interface BlockRecord {
  blockedUntil: number;
  strikes: number;
  reason: string;
}

interface AuthStrikeRecord {
  count: number;
  resetAt: number;
}

interface RateLimitRule {
  id: string;
  maxRequests: number;
  windowMs: number;
  blockOnExceedMs: number;
  skipBlockOnExceed?: boolean;
}

const SUSPICIOUS_PATH_PATTERNS = [
  /\/\.env(?:\.|$)/i,
  /\/\.git(?:\/|$)/i,
  /\/\.svn(?:\/|$)/i,
  /\/\.htaccess$/i,
  /\/\.aws(?:\/|$)/i,
  /\/\.ssh(?:\/|$)/i,
  /\/wp-admin(?:\/|$)/i,
  /\/wp-login\.php$/i,
  /\/wp-content(?:\/|$)/i,
  /\/phpmyadmin(?:\/|$)/i,
  /\/xmlrpc\.php$/i,
  /\/cgi-bin(?:\/|$)/i,
  /\/etc\/passwd$/i,
  /\/actuator(?:\/|$)/i,
  /\/server-status$/i,
];

const FORBIDDEN_JSON_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  '$where',
  '$ne',
  '$gt',
  '$gte',
  '$lt',
  '$lte',
  '$regex',
  '$in',
  '$nin',
  '$or',
  '$and',
]);

export function getClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    const firstHop = xff.split(',')[0]?.trim();
    if (firstHop) return firstHop.slice(0, 64);
  }
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  return String(ip).slice(0, 64);
}

export function detectSuspiciousRequest(req: Request): string | null {
  const rawUrl = req.originalUrl || req.url || '';
  let decodedUrl = rawUrl;
  try {
    decodedUrl = decodeURIComponent(rawUrl);
  } catch {
    decodedUrl = rawUrl;
  }
  const pathOnly = rawUrl.split('?')[0] || '';
  const decodedPathOnly = decodedUrl.split('?')[0] || '';

  if (
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(rawUrl) ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(decodedUrl) ||
    /%00/i.test(rawUrl)
  ) {
    return 'Control character or null-byte injection attempt';
  }

  if (
    /(?:^|[\\/]|%2f|%5c)\.\.(?:[\\/]|%2f|%5c|$)/i.test(rawUrl) ||
    /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(decodedUrl) ||
    /%2e%2e/i.test(rawUrl) ||
    (pathOnly.startsWith('/api/') && (rawUrl.includes('\\') || decodedPathOnly.includes('\\')))
  ) {
    return 'Path traversal probe';
  }

  for (const pattern of SUSPICIOUS_PATH_PATTERNS) {
    if (pattern.test(pathOnly) || pattern.test(decodedPathOnly)) {
      return 'Restricted system or CMS probe';
    }
  }

  return null;
}

export function findDangerousObjectKey(value: unknown, depth = 0): string | null {
  if (depth > 12 || value === null || typeof value !== 'object') {
    return null;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const hit = findDangerousObjectKey(value[i], depth + 1);
      if (hit) return hit;
    }
    return null;
  }

  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (FORBIDDEN_JSON_KEYS.has(key)) {
      return key;
    }
    const hit = findDangerousObjectKey(record[key], depth + 1);
    if (hit) return hit;
  }
  return null;
}

function getRateLimitRule(method: string, pathname: string): RateLimitRule | null {
  if (!pathname.startsWith('/api/')) {
    return null;
  }

  // Range-based media streams and R2 proxies fire many small chunk/seek requests during playback
  if (
    pathname === '/api/media/proxy-stream' ||
    pathname === '/api/media/proxy-download' ||
    pathname.startsWith('/api/media/r2/')
  ) {
    return null;
  }

  if (
    method === 'POST' &&
    (pathname === '/api/payments/initialize' || pathname === '/api/pesapal/submit-order')
  ) {
    return {
      id: 'payment-init',
      maxRequests: 8,
      windowMs: 120_000,
      blockOnExceedMs: 10 * 60_000,
    };
  }

  if (
    pathname.startsWith('/api/payments/gateway-setup') ||
    (pathname.startsWith('/api/admin/payment-gateways') && method !== 'GET') ||
    (pathname === '/api/admin/payment-backend/test' && method !== 'GET') ||
    (pathname === '/api/admin/pesapal/credentials' && method !== 'GET')
  ) {
    return {
      id: 'gateway-setup',
      maxRequests: 20,
      windowMs: 120_000,
      blockOnExceedMs: 15 * 60_000,
    };
  }

  if (pathname === '/api/payments/status' || pathname === '/api/pesapal/status') {
    return {
      id: 'payment-status',
      maxRequests: 240,
      windowMs: 120_000,
      blockOnExceedMs: 60_000,
      skipBlockOnExceed: true,
    };
  }

  if (
    method === 'POST' &&
    (pathname === '/api/admin/upload' ||
      pathname === '/api/music/upload' ||
      pathname === '/api/admin/r2/upload' ||
      pathname === '/api/music/r2/upload' ||
      pathname === '/api/admin/r2/presign' ||
      pathname === '/api/music/r2/presign')
  ) {
    return {
      id: 'upload',
      maxRequests: 180,
      windowMs: 120_000,
      blockOnExceedMs: 10 * 60_000,
    };
  }

  if (pathname.startsWith('/api/admin/')) {
    return {
      id: 'admin-api',
      maxRequests: 90,
      windowMs: 60_000,
      blockOnExceedMs: 10 * 60_000,
    };
  }

  if (
    pathname === '/api/media/poster-proxy' ||
    pathname === '/api/live-tv/resolve' ||
    pathname === '/api/media/duration' ||
    pathname === '/api/media/download-ticket' ||
    pathname === '/api/media/stream-ticket'
  ) {
    return {
      id: 'proxy-resolve',
      maxRequests: 90,
      windowMs: 60_000,
      blockOnExceedMs: 5 * 60_000,
    };
  }

  if (method === 'POST' && pathname === '/api/agent-registrations') {
    return {
      id: 'agent-write',
      maxRequests: 10,
      windowMs: 300_000,
      blockOnExceedMs: 10 * 60_000,
    };
  }

  return {
    id: 'api-general',
    maxRequests: 240,
    windowMs: 60_000,
    blockOnExceedMs: 5 * 60_000,
  };
}

function isAuthStrikeTarget(pathname: string): boolean {
  return (
    pathname.startsWith('/api/admin/') ||
    pathname.startsWith('/api/payments/gateway-setup') ||
    pathname === '/api/payments/status' ||
    pathname === '/api/payments/initialize' ||
    pathname === '/api/pesapal/submit-order' ||
    pathname === '/api/pesapal/status' ||
    pathname.startsWith('/api/music/') ||
    pathname.startsWith('/api/agent-registrations') ||
    pathname === '/api/site-promotions' ||
    pathname === '/api/agent-movies'
  );
}

export function applySecurityHeaders(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=(), payment=(self)');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');

  const protoHeader = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim();
  if (req.secure || protoHeader === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  if (req.path.startsWith('/api/')) {
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  } else {
    res.setHeader('Content-Security-Policy', "base-uri 'self'; object-src 'none'");
  }

  next();
}

export function isCrossSiteMediaLeech(req: Request): boolean {
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
  const secFetchDest = String(req.headers['sec-fetch-dest'] || '').trim().toLowerCase();
  if (secFetchSite === 'cross-site' && (secFetchDest === 'video' || secFetchDest === 'audio' || secFetchDest === 'empty')) {
    return true;
  }

  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (!originHeader || originHeader === 'null') {
    return false;
  }

  try {
    const reqOrigin = new URL(originHeader).origin.toLowerCase();
    const hostHeader =
      (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim() ||
      req.get('host') ||
      '';
    const proto =
      (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim() ||
      req.protocol ||
      'https';
    if (hostHeader) {
      const sameOrigin = `${proto}://${hostHeader}`.toLowerCase();
      if (reqOrigin === sameOrigin) return false;
      const altOrigin = `${proto === 'https' ? 'http' : 'https'}://${hostHeader}`.toLowerCase();
      if (reqOrigin === altOrigin) return false;
    }

    const appUrl = process.env.APP_URL?.trim();
    if (appUrl && /^https?:\/\//i.test(appUrl)) {
      if (reqOrigin === new URL(appUrl).origin.toLowerCase()) {
        return false;
      }
    }

    return true;
  } catch {
    return false;
  }
}

export function getAllowedCorsOrigin(req: Request): string | null {
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (!originHeader || originHeader === 'null') return null;
  try {
    const parsedOrigin = new URL(originHeader).origin;
    const hostHeader =
      (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim() ||
      req.get('host') ||
      '';
    const proto =
      (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim() ||
      req.protocol ||
      'https';
    if (hostHeader) {
      const expected = `${proto}://${hostHeader}`.toLowerCase();
      const alt = `${proto === 'https' ? 'http' : 'https'}://${hostHeader}`.toLowerCase();
      if (parsedOrigin.toLowerCase() === expected || parsedOrigin.toLowerCase() === alt) {
        return parsedOrigin;
      }
    }
    const appUrl = process.env.APP_URL?.trim();
    if (appUrl && /^https?:\/\//i.test(appUrl)) {
      if (parsedOrigin.toLowerCase() === new URL(appUrl).origin.toLowerCase()) {
        return parsedOrigin;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function createSecurityShield(options: SecurityShieldOptions = {}) {
  const blockDurationMs = options.blockDurationMs ?? 15 * 60_000;
  const repeatBlockDurationMs = options.repeatBlockDurationMs ?? 60 * 60_000;
  const authStrikeWindowMs = options.authStrikeWindowMs ?? 5 * 60_000;
  const authStrikeThreshold = options.authStrikeThreshold ?? 8;
  const maxBlockedIps = options.maxBlockedIps ?? 5000;
  const maxRateBuckets = options.maxRateBuckets ?? 10000;

  const blockedIps = new Map<string, BlockRecord>();
  const rateBuckets = new Map<string, RateBucket>();
  const authStrikes = new Map<string, AuthStrikeRecord>();

  function pruneMap<K, V extends { blockedUntil?: number; resetAt?: number }>(
    map: Map<K, V>,
    maxSize: number,
    now: number
  ): void {
    if (map.size <= maxSize) return;
    for (const [key, val] of map.entries()) {
      const exp = val.blockedUntil ?? val.resetAt ?? 0;
      if (exp <= now) {
        map.delete(key);
      }
      if (map.size <= maxSize) return;
    }
    while (map.size > maxSize) {
      const oldestKey = map.keys().next().value;
      if (oldestKey === undefined) break;
      map.delete(oldestKey);
    }
  }

  function blockIp(ip: string, reason: string, durationMs = blockDurationMs): BlockRecord {
    const now = Date.now();
    const prev = blockedIps.get(ip);
    const strikes = (prev?.strikes ?? 0) + 1;
    const effectiveDuration = strikes > 1 ? Math.max(durationMs, repeatBlockDurationMs) : durationMs;
    const record: BlockRecord = {
      blockedUntil: now + effectiveDuration,
      strikes,
      reason,
    };
    blockedIps.set(ip, record);
    pruneMap(blockedIps, maxBlockedIps, now);
    return record;
  }

  function recordAuthStrike(ip: string): void {
    const now = Date.now();
    const existing = authStrikes.get(ip);
    if (!existing || existing.resetAt <= now) {
      authStrikes.set(ip, { count: 1, resetAt: now + authStrikeWindowMs });
      pruneMap(authStrikes, maxBlockedIps, now);
      return;
    }
    existing.count += 1;
    if (existing.count >= authStrikeThreshold) {
      authStrikes.delete(ip);
      blockIp(ip, 'Repeated unauthorized access attempts');
    }
  }

  function shieldMiddleware(req: Request, res: Response, next: NextFunction): void {
    const ip = getClientIp(req);
    const now = Date.now();

    const activeBlock = blockedIps.get(ip);
    if (activeBlock) {
      if (activeBlock.blockedUntil > now) {
        const retryAfterSec = Math.max(1, Math.ceil((activeBlock.blockedUntil - now) / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        res.status(403).json({
          error: 'Access temporarily blocked due to suspicious or excessive activity.',
        });
        return;
      }
      if (now - activeBlock.blockedUntil > repeatBlockDurationMs) {
        blockedIps.delete(ip);
      }
    }

    const suspiciousReason = detectSuspiciousRequest(req);
    if (suspiciousReason) {
      const record = blockIp(ip, suspiciousReason);
      const retryAfterSec = Math.max(1, Math.ceil((record.blockedUntil - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(403).json({
        error: 'Request blocked by security policy.',
      });
      return;
    }

    const rule = getRateLimitRule(req.method.toUpperCase(), req.path);
    if (rule) {
      const bucketKey = `${rule.id}:${ip}`;
      const existing = rateBuckets.get(bucketKey);
      if (!existing || existing.resetAt <= now) {
        rateBuckets.set(bucketKey, { count: 1, resetAt: now + rule.windowMs });
        pruneMap(rateBuckets, maxRateBuckets, now);
      } else {
        existing.count += 1;
        if (existing.count > rule.maxRequests) {
          if (rule.skipBlockOnExceed) {
            const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
            res.setHeader('Retry-After', String(retryAfterSec));
            res.status(429).json({
              error: 'Too many status checks right now. Retrying shortly.',
            });
            return;
          }
          const record = blockIp(ip, `Rate limit exceeded (${rule.id})`, rule.blockOnExceedMs);
          const retryAfterSec = Math.max(1, Math.ceil((record.blockedUntil - now) / 1000));
          res.setHeader('Retry-After', String(retryAfterSec));
          res.status(429).json({
            error: 'Too many requests detected. Access has been temporarily restricted.',
          });
          return;
        }
      }
    }

    if (isAuthStrikeTarget(req.path)) {
      res.on('finish', () => {
        if (res.statusCode === 401 || res.statusCode === 403) {
          recordAuthStrike(ip);
        }
      });
    }

    next();
  }

  function bodyInspectionMiddleware(req: Request, res: Response, next: NextFunction): void {
    if (req.body && typeof req.body === 'object') {
      const dangerousKey = findDangerousObjectKey(req.body);
      if (dangerousKey) {
        const ip = getClientIp(req);
        const record = blockIp(ip, `Dangerous payload key (${dangerousKey})`);
        const retryAfterSec = Math.max(1, Math.ceil((record.blockedUntil - Date.now()) / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        res.status(403).json({ error: 'Invalid request payload rejected by security policy.' });
        return;
      }
    }
    next();
  }

  return {
    shieldMiddleware,
    bodyInspectionMiddleware,
    blockIp,
    recordAuthStrike,
    isBlocked: (ip: string) => {
      const entry = blockedIps.get(ip);
      return Boolean(entry && entry.blockedUntil > Date.now());
    },
  };
}

export function createReplayGuard(maxEntries = 10_000, ttlMs = 24 * 60 * 60_000) {
  const seen = new Map<string, { uid: string; expiresAt: number }>();

  function prune(now: number): void {
    if (seen.size <= maxEntries) return;
    for (const [key, entry] of seen.entries()) {
      if (entry.expiresAt <= now) {
        seen.delete(key);
      }
      if (seen.size <= maxEntries) return;
    }
    while (seen.size > maxEntries) {
      const oldest = seen.keys().next().value;
      if (oldest === undefined) break;
      seen.delete(oldest);
    }
  }

  return {
    /**
     * Records a verified payment receipt for `uid`. Returns false if the same key
     * was already claimed by a different user (replay attack). Same-user idempotent
     * retries within TTL remain allowed.
     */
    claim(receiptKey: string, uid: string): boolean {
      const now = Date.now();
      const existing = seen.get(receiptKey);
      if (existing && existing.expiresAt > now) {
        return existing.uid === uid;
      }
      seen.set(receiptKey, { uid, expiresAt: now + ttlMs });
      prune(now);
      return true;
    },
  };
}
