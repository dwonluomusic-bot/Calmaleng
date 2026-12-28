import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import express from 'express';
import http from 'node:http';
import {
  applySecurityHeaders,
  createReplayGuard,
  createSecurityShield,
  detectSuspiciousRequest,
  findDangerousObjectKey,
  getAllowedCorsOrigin,
  isCrossSiteMediaLeech,
} from './serverSecurity.ts';

async function withServer(
  setup: (app: express.Express) => void,
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const app = express();
  setup(app);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
}

describe('Server Security Shield', () => {
  it('applies strict security headers while keeping page iframe compatibility', async () => {
    await withServer(
      (app) => {
        app.disable('x-powered-by');
        app.use(applySecurityHeaders);
        app.get('/api/ping', (_req, res) => res.json({ ok: true }));
        app.get('/home', (_req, res) => res.send('ok'));
      },
      async (baseUrl) => {
        const apiRes = await fetch(`${baseUrl}/api/ping`, {
          headers: { 'x-forwarded-proto': 'https' },
        });
        assert.equal(apiRes.status, 200);
        assert.equal(apiRes.headers.get('x-content-type-options'), 'nosniff');
        assert.equal(apiRes.headers.get('x-powered-by'), null);
        assert.equal(
          apiRes.headers.get('content-security-policy'),
          "default-src 'none'; frame-ancestors 'none'"
        );
        assert.match(apiRes.headers.get('strict-transport-security') || '', /max-age=31536000/);

        const pageRes = await fetch(`${baseUrl}/home`);
        assert.equal(pageRes.status, 200);
        assert.equal(
          pageRes.headers.get('content-security-policy'),
          "base-uri 'self'; object-src 'none'"
        );
        assert.equal(pageRes.headers.get('x-frame-options'), null);
      }
    );
  });

  it('immediately blocks path traversal, null bytes, and CMS/hidden probes and bans the IP', async () => {
    const shield = createSecurityShield({ blockDurationMs: 60_000 });
    await withServer(
      (app) => {
        app.use(shield.shieldMiddleware);
        app.get('/api/health', (_req, res) => res.json({ ok: true }));
      },
      async (baseUrl) => {
        const probeRes = await fetch(`${baseUrl}/.env`);
        assert.equal(probeRes.status, 403);
        assert.ok(probeRes.headers.get('retry-after'));

        const followUp = await fetch(`${baseUrl}/api/health`);
        assert.equal(followUp.status, 403);
      }
    );

    assert.ok(detectSuspiciousRequest({ originalUrl: '/api/files/..%2f..%2fetc/passwd' } as express.Request));
    assert.ok(detectSuspiciousRequest({ originalUrl: '/wp-admin/install.php' } as express.Request));
    assert.ok(detectSuspiciousRequest({ originalUrl: '/api/health%00' } as express.Request));
    assert.equal(detectSuspiciousRequest({ originalUrl: '/api/payments/config' } as express.Request), null);
  });

  it('rate-limits payment bursts and blocks abusive clients immediately', async () => {
    const shield = createSecurityShield({ blockDurationMs: 60_000 });
    await withServer(
      (app) => {
        app.use(shield.shieldMiddleware);
        app.post('/api/payments/initialize', (_req, res) => res.json({ ok: true }));
      },
      async (baseUrl) => {
        for (let i = 0; i < 8; i += 1) {
          const okRes = await fetch(`${baseUrl}/api/payments/initialize`, { method: 'POST' });
          assert.equal(okRes.status, 200);
        }
        const limitedRes = await fetch(`${baseUrl}/api/payments/initialize`, { method: 'POST' });
        assert.equal(limitedRes.status, 429);

        const blockedRes = await fetch(`${baseUrl}/api/payments/initialize`, { method: 'POST' });
        assert.equal(blockedRes.status, 403);
      }
    );
  });

  it('allows sustained payment status polling without banning the client IP', async () => {
    const shield = createSecurityShield({ blockDurationMs: 60_000 });
    await withServer(
      (app) => {
        app.use(shield.shieldMiddleware);
        app.post('/api/payments/status', (_req, res) => res.json({ verified: false, status: 'PENDING' }));
      },
      async (baseUrl) => {
        for (let i = 0; i < 60; i += 1) {
          const res = await fetch(`${baseUrl}/api/payments/status`, { method: 'POST' });
          assert.equal(res.status, 200);
        }
      }
    );
  });

  it('blocks repeated unauthorized probes after auth-strike threshold', async () => {
    const shield = createSecurityShield({ authStrikeThreshold: 3, blockDurationMs: 60_000 });
    await withServer(
      (app) => {
        app.use(shield.shieldMiddleware);
        app.get('/api/admin/storage', (_req, res) => res.status(401).json({ error: 'Auth required' }));
      },
      async (baseUrl) => {
        for (let i = 0; i < 3; i += 1) {
          const r = await fetch(`${baseUrl}/api/admin/storage`);
          assert.equal(r.status, 401);
        }
        const banned = await fetch(`${baseUrl}/api/admin/storage`);
        assert.equal(banned.status, 403);
      }
    );
  });

  it('rejects prototype pollution and operator-injection keys in JSON bodies', async () => {
    const shield = createSecurityShield({ blockDurationMs: 60_000 });
    assert.equal(findDangerousObjectKey({ nested: { $where: '1==1' } }), '$where');
    assert.equal(findDangerousObjectKey({ safe: ['a', 'b'] }), null);

    await withServer(
      (app) => {
        app.use(shield.shieldMiddleware);
        app.use(express.json({ limit: '64kb' }));
        app.use(shield.bodyInspectionMiddleware);
        app.post('/api/agent-registrations', (_req, res) => res.json({ ok: true }));
      },
      async (baseUrl) => {
        const evilBody = '{"fullName":"Test","filter":{"$ne":null}}';
        const res = await fetch(`${baseUrl}/api/agent-registrations`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: evilBody,
        });
        assert.equal(res.status, 403);

        const protoBody = '{"__proto__":{"isAdmin":true}}';
        const shield2 = createSecurityShield({ blockDurationMs: 60_000 });
        await withServer(
          (app2) => {
            app2.use(shield2.shieldMiddleware);
            app2.use(express.json({ limit: '64kb' }));
            app2.use(shield2.bodyInspectionMiddleware);
            app2.post('/api/agent-registrations', (_req, res2) => res2.json({ ok: true }));
          },
          async (baseUrl2) => {
            const protoRes = await fetch(`${baseUrl2}/api/agent-registrations`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: protoBody,
            });
            assert.equal(protoRes.status, 403);
          }
        );
      }
    );
  });

  it('blocks cross-site media hotlinking while allowing same-origin and direct playback', () => {
    const evilHotlink = {
      headers: {
        host: 'wanluomovies.example',
        'sec-fetch-site': 'cross-site',
        'sec-fetch-dest': 'video',
      },
      get: (name: string) => (name.toLowerCase() === 'host' ? 'wanluomovies.example' : undefined),
      protocol: 'https',
    } as unknown as express.Request;
    assert.equal(isCrossSiteMediaLeech(evilHotlink), true);

    const evilOrigin = {
      headers: {
        host: 'wanluomovies.example',
        origin: 'https://leecher.evil',
      },
      get: (name: string) => (name.toLowerCase() === 'host' ? 'wanluomovies.example' : undefined),
      protocol: 'https',
    } as unknown as express.Request;
    assert.equal(isCrossSiteMediaLeech(evilOrigin), true);
    assert.equal(getAllowedCorsOrigin(evilOrigin), null);

    const sameOrigin = {
      headers: {
        host: 'wanluomovies.example',
        origin: 'https://wanluomovies.example',
        'sec-fetch-site': 'same-origin',
        'sec-fetch-dest': 'video',
      },
      get: (name: string) => (name.toLowerCase() === 'host' ? 'wanluomovies.example' : undefined),
      protocol: 'https',
    } as unknown as express.Request;
    assert.equal(isCrossSiteMediaLeech(sameOrigin), false);
    assert.equal(getAllowedCorsOrigin(sameOrigin), 'https://wanluomovies.example');
  });

  it('prevents payment receipt replay across different users while permitting idempotent same-user retries', () => {
    const guard = createReplayGuard(100, 60_000);
    assert.equal(guard.claim('pesapal:order-123', 'user-a'), true);
    assert.equal(guard.claim('pesapal:order-123', 'user-a'), true);
    assert.equal(guard.claim('pesapal:order-123', 'user-b'), false);
  });
});
