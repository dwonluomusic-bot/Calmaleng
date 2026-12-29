import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, afterEach, before, describe, it } from 'node:test';
import {
  clearGatewayMaxAmountCache,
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
  queryGatewayPayment,
  queryPesajetDisbursement,
  resolveGatewayDefinition,
  startGatewayPayment,
  testGatewayCredentials,
  verifyPesajetWebhookSignature,
  verifySignedPaymentOrder,
  verifySignedSplitPaymentSession,
  type GatewayCredentialStore,
  type GatewayPaymentStatus,
} from './paymentGatewayService.ts';

const originalFetch = globalThis.fetch;
const originalSupabaseUrl = process.env.SUPABASE_URL;
const originalSupabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

before(() => {
  process.env.SUPABASE_URL = 'https://gateway-test.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'payment-test-key';
});

after(() => {
  globalThis.fetch = originalFetch;
  if (originalSupabaseUrl === undefined) delete process.env.SUPABASE_URL;
  else process.env.SUPABASE_URL = originalSupabaseUrl;
  if (originalSupabaseKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  else process.env.SUPABASE_SERVICE_ROLE_KEY = originalSupabaseKey;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  clearGatewayMaxAmountCache();
});

function stubFetch(responses: Response[]) {
  const pending = [...responses];
  globalThis.fetch = (async () => {
    const response = pending.shift();
    if (!response) throw new Error('Unexpected provider request in test.');
    return response;
  }) as typeof fetch;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function pesajetTestCredentials(mode: 'sandbox' | 'live' = 'live'): Record<string, string> {
  return {
    mode,
    publicKey: 'pk_test_example',
    secretKey: 'sk_test_example',
    webhookSecret: 'whsec_test_example',
  };
}

const reference = 'c1da61d02c644d868d914ac84b69bb00';

function makeOrder() {
  return {
    version: 1 as const,
    provider: 'pesajet',
    uid: 'user-123',
    planId: '30-mins',
    planLabel: '30 Mins Watching · 1,000 UGX',
    amountUgx: 1000,
    reference,
    issuedAt: Date.now(),
  };
}

describe('PesaJet-only gateway enforcement', () => {
  it('resolves only pesajet and rejects removed or unknown providers', async () => {
    const pesajetDef = resolveGatewayDefinition('pesajet');
    assert.ok(pesajetDef);
    assert.equal(resolveGatewayDefinition('pesapal'), undefined);
    assert.equal(resolveGatewayDefinition('airtel'), undefined);
    assert.equal(resolveGatewayDefinition('mtn'), undefined);
    assert.equal(resolveGatewayDefinition('nardopay'), undefined);

    for (const removed of ['pesapal', 'airtel', 'mtn', 'nardopay']) {
      await assert.rejects(
        testGatewayCredentials(removed, { apiKey: 'test' }),
        /only pesajet|not supported/i
      );
      await assert.rejects(
        startGatewayPayment({
          provider: removed,
          credentials: { apiKey: 'test' },
          amountUgx: 1000,
          email: 'member@calmaleng.net',
          displayName: 'Member User',
          phone: '0772123456',
          reference,
          callbackUrl: 'https://app.example/?payment_order=token',
          ipnUrl: 'https://app.example/api/pesajet/webhook',
        }),
        /only pesajet|not supported/i
      );
    }
  });

  it('trims pasted whitespace from PesaJet credentials and defaults mode to live', () => {
    const pesajetDef = resolveGatewayDefinition('pesajet');
    assert.ok(pesajetDef);
    const normalized = normalizeGatewayCredentials(
      { publicKey: '  pk_demo \n', secretKey: '\tsk_demo  ' },
      pesajetDef
    );
    assert.deepEqual(normalized, {
      publicKey: 'pk_demo',
      secretKey: 'sk_demo',
      mode: 'live',
    });
  });

  it('normalizes positive amounts, decimals, large totals, and currencies', () => {
    assert.equal(normalizePaymentAmount(50), 50);
    assert.equal(normalizePaymentAmount('12.75'), 12.75);
    assert.equal(normalizePaymentAmount(500000000), 500000000);
    assert.throws(() => normalizePaymentAmount(0), /greater than 0/i);
    assert.throws(() => normalizePaymentAmount(-25), /greater than 0/i);
    assert.equal(normalizePaymentCurrency('usd'), 'USD');
    assert.equal(normalizePaymentCurrency(undefined), 'UGX');
  });

  it('signs and verifies split payment sessions while enforcing ownership and token type separation', () => {
    const splitToken = createSignedSplitPaymentSession({
      uid: 'user-123',
      provider: 'pesajet',
      planId: 'custom-amount',
      planLabel: 'Studio Gear · 20,000,000 UGX',
      totalAmount: 20_000_000,
      paidAmount: 5_000_000,
      maxTrancheAmount: 5_000_000,
      currency: 'UGX',
      note: 'Studio Gear',
      completedPaymentIds: ['pesajet:pj_1'],
      issuedAt: Date.now(),
    });

    const verified = verifySignedSplitPaymentSession(splitToken, 'user-123');
    assert.equal(verified.totalAmount, 20_000_000);
    assert.equal(verified.paidAmount, 5_000_000);
    assert.equal(verified.maxTrancheAmount, 5_000_000);
    assert.deepEqual(verified.completedPaymentIds, ['pesajet:pj_1']);

    assert.throws(() => verifySignedSplitPaymentSession(splitToken, 'other-user'), /does not belong/i);
    const [payload, sig] = splitToken.split('.');
    assert.throws(() => verifySignedSplitPaymentSession(`${payload}a.${sig}`, 'user-123'), /Invalid split payment token/i);

    const regularOrderToken = createSignedPaymentOrder(makeOrder());
    assert.throws(() => verifySignedSplitPaymentSession(regularOrderToken, 'user-123'), /does not belong|Invalid split/i);
  });
});

describe('PesaJet payment verification and vault security', () => {
  it('checks PesaJet final transaction status and rejects mismatched amounts, currencies, or references', async () => {
    stubFetch([
      json({
        transactionId: 'pj_ref_1',
        reference,
        status: 'COMPLETED',
        amount: 1000,
        currency: 'UGX',
      }),
    ]);

    const result = await queryGatewayPayment('pesajet', pesajetTestCredentials(), 'pj_ref_1');
    assert.equal(result.verified, true);
    assert.equal(isGatewayPaymentVerified(makeOrder(), result), true);

    const complete: GatewayPaymentStatus = { verified: true, status: 'COMPLETED', amount: 1000, currency: 'UGX', reference };
    assert.equal(isGatewayPaymentVerified(makeOrder(), { ...complete, amount: 999 }), false);
    assert.equal(isGatewayPaymentVerified(makeOrder(), { ...complete, currency: 'KES' }), false);
    assert.equal(isGatewayPaymentVerified(makeOrder(), { ...complete, reference: 'other' }), false);
    assert.equal(isGatewayPaymentVerified(makeOrder(), { ...complete, verified: false }), false);
  });

  it('unlocks chosen plan orders even when reported amount differs or is omitted, while guarding ref, currency, status, and custom amounts', () => {
    const planOrder = makeOrder();
    const complete: GatewayPaymentStatus = { verified: true, status: 'COMPLETED', amount: 1000, currency: 'UGX', reference };

    // Chosen plan allows differing or missing amount and omitted currency
    assert.equal(isChosenPlanPaymentVerified(planOrder, { ...complete, amount: 970 }), true);
    assert.equal(isChosenPlanPaymentVerified(planOrder, { ...complete, amount: 1050 }), true);
    assert.equal(isChosenPlanPaymentVerified(planOrder, { ...complete, amount: null }), true);
    assert.equal(isChosenPlanPaymentVerified(planOrder, { ...complete, amount: 970, currency: null }), true);

    // Still strictly rejects wrong explicit currency, wrong reference, or unconfirmed status
    assert.equal(isChosenPlanPaymentVerified(planOrder, { ...complete, currency: 'KES' }), false);
    assert.equal(isChosenPlanPaymentVerified(planOrder, { ...complete, reference: 'other' }), false);
    assert.equal(isChosenPlanPaymentVerified(planOrder, { ...complete, verified: false }), false);

    // Custom-amount orders stay strict on exact amount
    const customOrder = { ...planOrder, planId: 'custom-amount' };
    assert.equal(isChosenPlanPaymentVerified(customOrder, { ...complete, amount: 970 }), false);
    assert.equal(isChosenPlanPaymentVerified(customOrder, complete), true);
  });

  it('signs order context including per-movie metadata and rejects tampering or another user', () => {
    const token = createSignedPaymentOrder({
      ...makeOrder(),
      planId: 'per-movie',
      planLabel: 'Per Movie (Hard Target) · 15,000 UGX',
      amountUgx: 15000,
      movieId: 'hard-target',
      movieTitle: 'Hard Target',
    });
    const decoded = verifySignedPaymentOrder(token, 'user-123');
    assert.equal(decoded.reference, reference);
    assert.equal(decoded.movieId, 'hard-target');
    assert.equal(decoded.movieTitle, 'Hard Target');
    assert.throws(() => verifySignedPaymentOrder(token, 'other-user'), /does not belong/i);
    const [payload, signature] = token.split('.');
    assert.throws(() => verifySignedPaymentOrder(`${payload}x.${signature}`, 'user-123'), /Invalid payment order token/i);
  });

  it('encrypts and decrypts PesaJet secret envelopes with AES-256-GCM', () => {
    const envelope = encryptGatewaySecretEnvelope('pesajet', {
      publicKey: 'pk_secret_value',
      secretKey: 'sk_secret_value',
    });
    assert.equal(envelope.algorithm, 'aes-256-gcm');
    assert.equal(envelope.data.includes('sk_secret_value'), false);

    const decrypted = decryptGatewaySecretEnvelope(envelope);
    assert.deepEqual(decrypted, {
      publicKey: 'pk_secret_value',
      secretKey: 'sk_secret_value',
    });

    const tampered = { ...envelope, tag: Buffer.from('0000000000000000').toString('base64') };
    assert.equal(decryptGatewaySecretEnvelope(tampered), null);
  });

  it('keeps first-time setup unlocked until PesaJet is configured or active', () => {
    const emptyStore: GatewayCredentialStore = {
      activeGateway: null,
      credentials: {},
      validatedAt: {},
      gateways: [],
    };
    assert.equal(hasConfiguredGatewayCredentials(emptyStore), false);
    assert.equal(isInitialGatewaySetupUnlocked(emptyStore, ''), true);
    assert.equal(isInitialGatewaySetupUnlocked(emptyStore, 'pesapal'), true);
    assert.equal(isInitialGatewaySetupUnlocked(emptyStore, 'pesajet'), false);

    const unvalidatedStore: GatewayCredentialStore = {
      activeGateway: null,
      credentials: { pesajet: { publicKey: 'pk', secretKey: 'sk', mode: 'live' } },
      validatedAt: {},
      gateways: [],
    };
    assert.equal(hasConfiguredGatewayCredentials(unvalidatedStore), false);
    assert.equal(isInitialGatewaySetupUnlocked(unvalidatedStore, ''), true);

    const removedGatewayStore: GatewayCredentialStore = {
      activeGateway: 'airtel',
      credentials: { airtel: { clientId: 'cid', clientSecret: 'csec', mode: 'live' } },
      validatedAt: { airtel: '2026-12-20T12:00:00.000Z' },
      gateways: [],
    };
    assert.equal(hasConfiguredGatewayCredentials(removedGatewayStore), false);
    assert.equal(isInitialGatewaySetupUnlocked(removedGatewayStore, 'airtel'), true);

    const configuredStore: GatewayCredentialStore = {
      activeGateway: 'pesajet',
      credentials: { pesajet: { publicKey: 'pk', secretKey: 'sk', mode: 'live' } },
      validatedAt: { pesajet: '2026-12-20T12:00:00.000Z' },
      gateways: [],
    };
    assert.equal(hasConfiguredGatewayCredentials(configuredStore), true);
    assert.equal(isInitialGatewaySetupUnlocked(configuredStore, ''), false);
  });
});


describe('PesaJet gateway integration', () => {
  const pesajetCreds = {
    mode: 'live',
    publicKey: 'pk_test_example',
    secretKey: 'sk_test_example',
    webhookSecret: 'whsec_test_example',
  };

  it('registers PesaJet definition, rejects non-PesaJet base URL overrides, and locks initial setup', async () => {
    const def = resolveGatewayDefinition('pesajet');
    assert.ok(def);
    assert.equal(def.checkoutMode, 'push');
    assert.equal(def.networks, 'mtn-airtel');
    assert.equal(hasPesajetDisbursementCredentials(pesajetCreds), true);
    assert.equal(hasPesajetDisbursementCredentials({ publicKey: 'pk_only' }), false);

    const emptyStore: GatewayCredentialStore = {
      activeGateway: null,
      credentials: {},
      validatedAt: {},
      gateways: [],
    };
    assert.equal(isInitialGatewaySetupUnlocked(emptyStore, 'pesajet'), false);

    await assert.rejects(
      testGatewayCredentials('pesajet', { ...pesajetCreds, apiBaseUrl: 'https://evil.example.com' }),
      /PesaJet host/i
    );

    let previewUrl = '';
    const seenKeys: string[] = [];
    globalThis.fetch = (async (input, init) => {
      previewUrl = String(input);
      const headers = (init?.headers || {}) as Record<string, string>;
      seenKeys.push(String(headers['X-API-Key'] || ''));
      if (headers['X-API-Key'] === 'pk_test_example') {
        return json({ statusCode: 401, message: 'Invalid API key' }, 401);
      }
      return json({ amount: 1000, totalFee: 30, netAmount: 970 }, 200);
    }) as typeof fetch;
    await assert.doesNotReject(testGatewayCredentials('pesajet', pesajetCreds));
    assert.equal(
      previewUrl,
      'https://payments.pesajet.com/api/v1/payments/preview?amount=1000&provider=mtn&type=COLLECTION'
    );
    assert.deepEqual(seenKeys, ['pk_test_example', 'sk_test_example']);

    const probeUrls: string[] = [];
    globalThis.fetch = (async (input) => {
      const url = String(input);
      probeUrls.push(url);
      if (url.includes('/payments/preview')) {
        return json({ statusCode: 400, message: ['provider must be valid'], error: 'Bad Request' }, 400);
      }
      if (url.includes('/payments/00000000-0000-0000-0000-000000000000')) {
        return json({ statusCode: 404, message: 'Transaction not found', error: 'Not Found' }, 404);
      }
      return json({ error: 'unexpected' }, 500);
    }) as typeof fetch;
    await assert.doesNotReject(testGatewayCredentials('pesajet', pesajetCreds));
    assert.equal(probeUrls.length, 2);

    globalThis.fetch = (async () =>
      json({ statusCode: 400, message: ['amount must be >= 500'], error: 'Bad Request' }, 400)) as typeof fetch;
    await assert.rejects(
      testGatewayCredentials('pesajet', pesajetCreds),
      /amount must be >= 500/i
    );
  });

  it('starts PesaJet collection push with normalized Uganda E.164 phone and checks status', async () => {
    let reqUrl = '';
    let reqApiKey = '';
    let reqBody: Record<string, unknown> = {};
    globalThis.fetch = (async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/payments') && init?.method === 'POST') {
        reqUrl = url;
        reqApiKey = String((init?.headers as Record<string, string>)?.['X-API-Key'] || '');
        reqBody = JSON.parse(String(init?.body || '{}'));
        return json({ transactionId: 'pj_tx_123', status: 'PENDING' }, 201);
      }
      if (url.endsWith('/api/v1/payments/pj_tx_123')) {
        return json({
          transactionId: 'pj_tx_123',
          reference: 'order-ref-1',
          status: 'COMPLETED',
          amount: 3500,
          currency: 'UGX',
        });
      }
      return json({ error: 'unexpected' }, 500);
    }) as typeof fetch;

    const started = await startGatewayPayment({
      provider: 'pesajet',
      credentials: pesajetCreds,
      amountUgx: 3500,
      currency: 'UGX',
      email: 'member@example.com',
      displayName: 'Member User',
      phone: '0751 234 567',
      reference: 'order-ref-1',
      callbackUrl: 'https://app.example/?payment_order=t',
      ipnUrl: 'https://app.example/api/pesajet/webhook',
    });
    assert.equal(started.mode, 'push');
    assert.equal(started.providerReference, 'pj_tx_123');
    assert.equal(reqUrl, 'https://payments.pesajet.com/api/v1/payments');
    assert.equal(reqApiKey, 'pk_test_example');
    assert.equal(reqBody.type, 'COLLECTION');
    assert.equal(reqBody.phoneNumber, '+256751234567');
    assert.equal(reqBody.provider, 'airtel');
    assert.equal(reqBody.amount, 3500);

    const status = await queryGatewayPayment('pesajet', pesajetCreds, 'pj_tx_123');
    assert.equal(status.verified, true);
    assert.equal(status.status, 'COMPLETED');
    assert.equal(status.amount, 3500);
    assert.equal(status.currency, 'UGX');
    assert.equal(status.reference, 'order-ref-1');
  });

  it('surfaces sanitized failure reasons and handles REVERSED on PesaJet collection status', async () => {
    globalThis.fetch = (async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/payments/pj_tx_fail')) {
        return json({
          transactionId: 'pj_tx_fail',
          reference: 'order-ref-fail',
          status: 'FAILED',
          failureReason: 'Insufficient funds\non wallet',
          amount: 3500,
          currency: 'UGX',
        });
      }
      if (url.endsWith('/api/v1/payments/pj_tx_rev')) {
        return json({
          transactionId: 'pj_tx_rev',
          reference: 'order-ref-rev',
          status: 'REVERSED',
          amount: 3500,
          currency: 'UGX',
        });
      }
      return json({ error: 'unexpected' }, 500);
    }) as typeof fetch;

    const failed = await queryGatewayPayment('pesajet', pesajetCreds, 'pj_tx_fail');
    assert.equal(failed.verified, false);
    assert.equal(failed.status, 'FAILED');
    assert.equal(failed.reason, 'Insufficient funds on wallet');

    const reversed = await queryGatewayPayment('pesajet', pesajetCreds, 'pj_tx_rev');
    assert.equal(reversed.verified, false);
    assert.equal(reversed.status, 'FAILED');
  });

  it('initiates and checks PesaJet disbursements', async () => {
    let bodySent: Record<string, unknown> = {};
    globalThis.fetch = (async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/payments') && init?.method === 'POST') {
        bodySent = JSON.parse(String(init?.body || '{}'));
        return json({ transactionId: 'pj_disb_1', status: 'PENDING' }, 201);
      }
      if (url.endsWith('/api/v1/payments/pj_disb_1')) {
        return json({
          transactionId: 'pj_disb_1',
          status: 'COMPLETED',
          providerReference: 'momo-fin-42',
        });
      }
      return json({ error: 'unexpected' }, 500);
    }) as typeof fetch;

    const initRes = await initiatePesajetDisbursement(pesajetCreds, {
      referenceId: 'pj-payout-1',
      phone: '0772123456',
      amountUgx: 15000,
      externalId: 'payout-9',
    });
    assert.equal(initRes.referenceId, 'pj_disb_1');
    assert.equal(bodySent.type, 'DISBURSEMENT');
    assert.equal(bodySent.phoneNumber, '+256772123456');
    assert.equal(bodySent.provider, 'mtn');
    assert.match(String(bodySent.reference), /^[a-zA-Z0-9]{1,80}$/);
    assert.equal(bodySent.reference, 'payout9');

    const status = await queryPesajetDisbursement(pesajetCreds, 'pj_disb_1');
    assert.equal(status.status, 'SUCCESSFUL');
    assert.equal(status.financialTransactionId, 'momo-fin-42');
  });

  it('strips underscores and hyphens from PesaJet/Airtel references and verifies normalized echoes', async () => {
    let sentRef = '';
    let sentIdempotencyKey = '';
    globalThis.fetch = (async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/payments') && init?.method === 'POST') {
        const headers = (init?.headers || {}) as Record<string, string>;
        const body = JSON.parse(String(init?.body || '{}'));
        sentIdempotencyKey = String(headers['Idempotency-Key'] || '');
        sentRef = String(body.reference || '');
        return json({ transactionId: 'pj_tx_alnum', status: 'PENDING' }, 201);
      }
      return json({ error: 'unexpected' }, 500);
    }) as typeof fetch;

    const rawRef = 'C2_uid-123_P_10a_UGX_abc123';
    const expectedNormalized = 'C2uid123P10aUGXabc123';

    await startGatewayPayment({
      provider: 'pesajet',
      credentials: pesajetCreds,
      amountUgx: 5000,
      currency: 'UGX',
      email: 'member@example.com',
      displayName: 'Member User',
      phone: '0751234567',
      reference: rawRef,
      callbackUrl: 'https://app.example/?payment_order=t',
      ipnUrl: 'https://app.example/api/pesajet/webhook',
    });

    assert.equal(sentRef, expectedNormalized);
    assert.equal(sentIdempotencyKey, expectedNormalized);
    assert.match(sentRef, /^[a-zA-Z0-9]{1,80}$/);
    assert.match(sentIdempotencyKey, /^[a-zA-Z0-9]{1,80}$/);

    const order = {
      version: 1 as const,
      uid: 'uid-123',
      provider: 'pesajet',
      planId: 'weekly',
      planLabel: 'Weekly Pass',
      amountUgx: 5000,
      currency: 'UGX',
      reference: rawRef,
      providerReference: 'pj_tx_different',
      issuedAt: Date.now(),
    };
    const echoedStatus = {
      verified: true,
      status: 'COMPLETED',
      amount: 5000,
      currency: 'UGX',
      reference: expectedNormalized,
    };
    assert.equal(isGatewayPaymentVerified(order, echoedStatus), true);
    assert.equal(isChosenPlanPaymentVerified(order, echoedStatus), true);

    const unrelatedStatus = { ...echoedStatus, reference: 'SOMEOTHERREF999' };
    assert.equal(isGatewayPaymentVerified(order, unrelatedStatus), false);
    assert.equal(isChosenPlanPaymentVerified(order, unrelatedStatus), false);

    // Non-Airtel/PesaJet providers must still require exact reference match
    const pesapalOrder = { ...order, provider: 'pesapal' };
    assert.equal(isGatewayPaymentVerified(pesapalOrder, echoedStatus), false);
    assert.equal(isChosenPlanPaymentVerified(pesapalOrder, echoedStatus), false);
  });

  it('verifies HMAC-SHA256 PesaJet webhook signatures using timing-safe comparison', () => {
    const raw = Buffer.from(JSON.stringify({ event: 'payment.completed', transactionId: 'pj_1' }));
    const validSig = crypto.createHmac('sha256', 'whsec_test_example').update(raw).digest('hex');
    assert.equal(verifyPesajetWebhookSignature(raw, validSig, 'whsec_test_example'), true);
    assert.equal(verifyPesajetWebhookSignature(raw, `sha256=${validSig}`, 'whsec_test_example'), true);

    const payloadNoSig = { event: 'payment.completed', transactionId: 'pj_2' };
    const sdkSig = crypto
      .createHmac('sha256', 'whsec_test_example')
      .update(JSON.stringify(payloadNoSig))
      .digest('hex');
    const embeddedRaw = Buffer.from(JSON.stringify({ ...payloadNoSig, signature: sdkSig }));
    assert.equal(verifyPesajetWebhookSignature(embeddedRaw, undefined, 'whsec_test_example'), true);

    assert.equal(verifyPesajetWebhookSignature(raw, '0'.repeat(64), 'whsec_test_example'), false);
    assert.equal(verifyPesajetWebhookSignature(raw, validSig, ''), false);
  });

  it('resolves PesaJet base URLs safely and maps api.pesajet.com to /v1', () => {
    assert.equal(getPesajetResolvedBaseUrl('live', ''), 'https://payments.pesajet.com/api/v1');
    assert.equal(getPesajetResolvedBaseUrl('sandbox', ''), 'https://payments.pesajet.com/api/v1');
    assert.equal(
      getPesajetResolvedBaseUrl('sandbox', 'https://sandbox.pesajet.com'),
      'https://sandbox.pesajet.com/api/v1'
    );
    assert.equal(
      getPesajetResolvedBaseUrl('live', 'https://api.pesajet.com'),
      'https://api.pesajet.com/v1'
    );
    assert.equal(
      getPesajetResolvedBaseUrl('live', 'https://api.pesajet.com/'),
      'https://api.pesajet.com/v1'
    );
    assert.equal(
      getPesajetResolvedBaseUrl('live', 'https://payments.pesajet.com'),
      'https://payments.pesajet.com/api/v1'
    );
    assert.equal(
      getPesajetResolvedBaseUrl('live', 'https://payments.pesajet.com/custom/v2/'),
      'https://payments.pesajet.com/custom/v2'
    );
    assert.throws(() => getPesajetResolvedBaseUrl('live', 'http://api.pesajet.com'));
    assert.throws(() => getPesajetResolvedBaseUrl('live', 'https://evil.example.com/api/v1'));
  });

  it('retries PesaJet auth with Authorization: Bearer on 401 and accepts single apiKey', async () => {
    const seenAuth: Array<{ xApiKey: string | null; bearer: string | null }> = [];
    globalThis.fetch = (async (_input, init) => {
      const headers = new Headers(init?.headers);
      const xApiKey = headers.get('X-API-Key');
      const bearer = headers.get('Authorization');
      seenAuth.push({ xApiKey, bearer });
      if (bearer === 'Bearer pk_single_only') {
        return json({ transactionId: 'pj_single_1', status: 'COMPLETED', amount: 3500, currency: 'UGX', reference: 'ref-single' });
      }
      return json({ message: 'Unauthorized' }, 401);
    }) as typeof fetch;

    const singleCreds = {
      mode: 'live' as const,
      apiKey: 'pk_single_only',
    };
    assert.equal(hasPesajetDisbursementCredentials(singleCreds), true);

    const status = await queryGatewayPayment('pesajet', singleCreds, 'pj_single_1');
    assert.equal(status.verified, true);
    assert.equal(status.status, 'COMPLETED');
    assert.equal(seenAuth.some((h) => h.xApiKey === 'pk_single_only'), true);
    assert.equal(seenAuth.some((h) => h.bearer === 'Bearer pk_single_only'), true);
  });

  it('unwraps nested PesaJet payment envelopes, parses comma amounts, and verifies fallback/alternate references', async () => {
    const requestedUrls: string[] = [];
    globalThis.fetch = (async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.endsWith('/api/v1/payments/pj_missing')) {
        return json({ error: 'Not found' }, 404);
      }
      if (url.endsWith('/api/v1/payments/order-fallback-9')) {
        return json({
          data: {
            payment: {
              id: 'pj_real_9',
              paymentStatus: 'SUCCESSFUL',
              amount: '3,500.00',
              currency: 'UGX',
              merchant_reference: 'order-fallback-9',
              provider_reference: 'momo-999',
            },
          },
        });
      }
      return json({ error: 'unexpected' }, 500);
    }) as typeof fetch;

    const status = await queryGatewayPayment(
      'pesajet',
      pesajetCreds,
      'pj_missing',
      undefined,
      'order-fallback-9'
    );
    assert.equal(status.verified, true);
    assert.equal(status.status, 'COMPLETED');
    assert.equal(status.amount, 3500);
    assert.equal(status.currency, 'UGX');
    assert.equal(requestedUrls.some((u) => u.endsWith('/pj_missing')), true);
    assert.equal(requestedUrls.some((u) => u.endsWith('/order-fallback-9')), true);
    assert.equal(status.alternateReferences?.includes('order-fallback-9'), true);
    assert.equal(status.alternateReferences?.includes('momo-999'), true);
    assert.equal(
      isGatewayPaymentVerified(
        {
          version: 1,
          provider: 'pesajet',
          uid: 'user-9',
          planId: 'monthly',
          planLabel: 'Monthly',
          amountUgx: 3500,
          currency: 'UGX',
          reference: 'order-fallback-9',
          issuedAt: Date.now(),
        },
        status
      ),
      true
    );
  });

  it('verifies hmac-sha256=, timestamped t=...,v1=..., and separate timestamp header PesaJet webhook signatures', () => {
    const raw = Buffer.from(JSON.stringify({ event: 'payment.completed', reference: 'ref-ts' }));
    const secret = 'whsec_timestamp_test';
    const rawHex = crypto.createHmac('sha256', secret).update(raw).digest('hex');
    assert.equal(verifyPesajetWebhookSignature(raw, `hmac-sha256=${rawHex}`, secret), true);

    const ts = '1735300000';
    const tsHex = crypto
      .createHmac('sha256', secret)
      .update(`${ts}.${raw.toString('utf8')}`)
      .digest('hex');
    assert.equal(verifyPesajetWebhookSignature(raw, `t=${ts},v1=${tsHex}`, secret), true);
    assert.equal(verifyPesajetWebhookSignature(raw, tsHex, secret, ts), true);
    assert.equal(verifyPesajetWebhookSignature(raw, `t=${ts},v1=${'a'.repeat(64)}`, secret), false);
    assert.equal(verifyPesajetWebhookSignature(raw, `t=${ts},v1=${tsHex}`, ''), false);
  });

  it('supports fallback reference lookup and sanitized failure reasons on PesaJet disbursements', async () => {
    globalThis.fetch = (async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/payments/pj_disb_missing')) {
        return json({ message: 'Not found' }, 404);
      }
      if (url.endsWith('/api/v1/payments/payout-fb-7')) {
        return json({
          data: {
            transaction: {
              transactionId: 'pj_disb_7',
              transactionStatus: 'FAILED',
              failure_reason: 'Recipient wallet\nlimit exceeded',
            },
          },
        });
      }
      return json({ error: 'unexpected' }, 500);
    }) as typeof fetch;

    const status = await queryPesajetDisbursement(pesajetCreds, 'pj_disb_missing', 'payout-fb-7');
    assert.equal(status.status, 'FAILED');
    assert.equal(status.reason, 'Recipient wallet limit exceeded');
  });

  it('falls back to dummy UUID probe when testGatewayCredentials hits 405 on PesaJet', async () => {
    const urls: string[] = [];
    globalThis.fetch = (async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('/api/v1/payments/preview')) {
        return json({ message: 'Method not allowed' }, 405);
      }
      if (url.includes('/api/v1/payments/00000000-0000-0000-0000-000000000000')) {
        return json({ message: 'Transaction not found' }, 404);
      }
      return json({ message: 'unexpected' }, 500);
    }) as typeof fetch;

    await assert.doesNotReject(testGatewayCredentials('pesajet', pesajetCreds));
    assert.equal(urls.some((u) => u.includes('00000000-0000-0000-0000-000000000000')), true);
  });

  it('auto-corrects PesaJet provider from Uganda phone prefix even when caller passes a mismatched network', async () => {
    const sentProviders: string[] = [];
    globalThis.fetch = (async (_input, init) => {
      const body = JSON.parse(String(init?.body || '{}')) as { provider?: string };
      sentProviders.push(String(body.provider || ''));
      return json({ transactionId: `pj_net_${sentProviders.length}`, status: 'PENDING' }, 201);
    }) as typeof fetch;

    await startGatewayPayment({
      provider: 'pesajet',
      credentials: pesajetCreds,
      amountUgx: 3500,
      currency: 'UGX',
      description: 'Test Airtel',
      email: 'a@example.com',
      displayName: 'User A',
      phone: '0751234567',
      network: 'mtn',
      reference: 'ref-airtel-override',
      callbackUrl: 'https://example.com/cb',
      ipnUrl: 'https://example.com/api/pesajet/webhook',
    });

    await startGatewayPayment({
      provider: 'pesajet',
      credentials: pesajetCreds,
      amountUgx: 3500,
      currency: 'UGX',
      description: 'Test MTN',
      email: 'b@example.com',
      displayName: 'User B',
      phone: '0772123456',
      network: 'airtel',
      reference: 'ref-mtn-override',
      callbackUrl: 'https://example.com/cb',
      ipnUrl: 'https://example.com/api/pesajet/webhook',
    });

    assert.deepEqual(sentProviders, ['airtel', 'mtn']);
  });

  it('sends PesaJet secretKey before publicKey on disbursement requests', async () => {
    const seenKeys: string[] = [];
    globalThis.fetch = (async (_input, init) => {
      const headers = new Headers(init?.headers);
      seenKeys.push(headers.get('X-API-Key') || '');
      return json({ transactionId: 'pj_disb_secret_first', status: 'PENDING' }, 201);
    }) as typeof fetch;

    await initiatePesajetDisbursement(pesajetCreds, {
      referenceId: 'pj-secret-first-1',
      phone: '0772123456',
      amountUgx: 10000,
      externalId: 'payout-secret-1',
    });

    assert.equal(seenKeys[0], 'sk_test_example');
  });

  it('sanitizes non-ASCII PesaJet descriptions, omits non-HTTPS callbackUrl, and keeps VALIDATION_ERROR details', async () => {
    let sentBody: Record<string, unknown> = {};
    globalThis.fetch = (async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/payments') && init?.method === 'POST') {
        sentBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
        return json({ transactionId: 'pj_val_1', status: 'PENDING' }, 201);
      }
      if (url.endsWith('/api/v1/payments/pj_val_1')) {
        return json({
          transactionId: 'pj_val_1',
          reference: 'ref-val-1',
          status: 'FAILED',
          failureReason: 'VALIDATION_ERROR',
          message: 'Phone number format is invalid',
        });
      }
      return json({ error: 'unexpected' }, 500);
    }) as typeof fetch;

    await startGatewayPayment({
      provider: 'pesajet',
      credentials: pesajetCreds,
      amountUgx: 1000,
      currency: 'UGX',
      description: "Single Movie (Tom's Part 1) · 1,000 UGX",
      email: 'val@example.com',
      displayName: 'User Val',
      phone: '0772123456',
      reference: 'ref-val-1',
      callbackUrl: 'http://localhost:3000/cb',
      ipnUrl: 'http://127.0.0.1:3000/api/pesajet/webhook',
    });

    assert.match(String(sentBody.description || ''), /^[a-zA-Z0-9 -]+$/);
    assert.equal(String(sentBody.description || '').includes('·'), false);
    assert.equal(sentBody.metadata, undefined);

    const status = await queryGatewayPayment('pesajet', pesajetCreds, 'pj_val_1');
    assert.equal(status.status, 'FAILED');
    assert.equal(status.reason, 'VALIDATION_ERROR - Phone number format is invalid');
  });

  it('normalizes and preserves payerPhone inside signed payment orders and rejects invalid phones', () => {
    assert.equal(normalizeSubscriptionPhone('0771234567'), '+256771234567');
    assert.equal(normalizeSubscriptionPhone('771234567'), '+256771234567');
    assert.equal(normalizeSubscriptionPhone('256751234567'), '+256751234567');
    assert.equal(normalizeSubscriptionPhone('+256 781 234 567'), '+256781234567');
    assert.equal(normalizeSubscriptionPhone('abc-not-a-phone'), undefined);

    const token = createSignedPaymentOrder({
      version: 1,
      provider: 'pesajet',
      uid: 'user-phone-1',
      planId: 'all-movies',
      planLabel: 'All Movies Pass',
      amountUgx: 5000,
      currency: 'UGX',
      payerPhone: normalizeSubscriptionPhone('0771234567'),
      reference: 'ref-phone-1',
      issuedAt: Date.now(),
    });
    const verified = verifySignedPaymentOrder(token, 'user-phone-1');
    assert.equal(verified.payerPhone, '+256771234567');

    const badToken = createSignedPaymentOrder({
      version: 1,
      provider: 'pesajet',
      uid: 'user-phone-1',
      planId: 'all-movies',
      planLabel: 'All Movies Pass',
      amountUgx: 5000,
      currency: 'UGX',
      payerPhone: 'invalid<script>',
      reference: 'ref-phone-2',
      issuedAt: Date.now(),
    });
    assert.throws(() => verifySignedPaymentOrder(badToken, 'user-phone-1'), /expired|belong/i);
  });
});
