import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, afterEach, before, describe, it } from 'node:test';
import {
  assertSafeCustomGatewayUrl,
  clearGatewayMaxAmountCache,
  createSignedPaymentOrder,
  createSignedSplitPaymentSession,
  decryptGatewaySecretEnvelope,
  encryptGatewaySecretEnvelope,
  GatewayAmountLimitError,
  getPesajetResolvedBaseUrl,
  hasConfiguredGatewayCredentials,
  hasMtnDisbursementCredentials,
  hasPesajetDisbursementCredentials,
  initiateMtnDisbursement,
  initiatePesajetDisbursement,
  isGatewayAmountLimitError,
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
  queryMtnDisbursement,
  queryPesajetDisbursement,
  resolveGatewayDefinition,
  startGatewayPayment,
  testGatewayCredentials,
  validateCustomGatewayDefinitionInput,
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

function pesapalCredentials(mode: 'sandbox' | 'live' = 'sandbox'): Record<string, string> {
  return { mode, consumerKey: 'key', consumerSecret: 'secret' };
}

const reference = 'c1da61d0-2c64-4d86-8d91-4ac84b69bb00';

function makeOrder() {
  return {
    version: 1 as const,
    provider: 'pesapal',
    uid: 'user-123',
    planId: '30-mins',
    planLabel: '30 Mins Watching · 1,000 UGX',
    amountUgx: 1000,
    reference,
    issuedAt: Date.now(),
  };
}

describe('Pesapal gateway credentials', () => {
  it('rejects a Pesapal HTTP-200 error envelope with a useful credential message', async () => {
    stubFetch([json({ error: { code: 'invalid_consumer_key_or_secret_provided', message: '' }, status: '500' })]);
    await assert.rejects(
      testGatewayCredentials('pesapal', pesapalCredentials()),
      /rejected the consumer key or secret/i
    );
  });

  it('performs read-only Pesapal token validation and rejects unknown providers', async () => {
    stubFetch([json({ token: 'token' })]);
    const probe = await probeGatewayCredentials('pesapal', pesapalCredentials());
    assert.ok(probe.latencyMs >= 1);

    await assert.rejects(
      testGatewayCredentials('nardopay', { apiKey: 'np_test' }),
      /not supported/i
    );
  });

  it('trims pasted whitespace from Pesapal credentials and defaults environment mode to live', async () => {
    const pesapalDef = resolveGatewayDefinition('pesapal');
    assert.ok(pesapalDef);
    assert.equal(resolveGatewayDefinition('nardopay'), undefined);
    assert.ok(resolveGatewayDefinition('mtn'));

    const normalized = normalizeGatewayCredentials(
      { consumerKey: '  demo-key \n', consumerSecret: '\tdemo-secret  ' },
      pesapalDef
    );
    assert.deepEqual(normalized, {
      consumerKey: 'demo-key',
      consumerSecret: 'demo-secret',
      mode: 'live',
    });

    let requestedUrl = '';
    let requestedBody = '';
    globalThis.fetch = (async (input, init) => {
      requestedUrl = String(input);
      requestedBody = String(init?.body || '');
      return json({ token: 'live-token' });
    }) as typeof fetch;

    await assert.doesNotReject(
      testGatewayCredentials(
        'pesapal',
        { consumerKey: '  demo-key ', consumerSecret: ' demo-secret\n' },
        pesapalDef
      )
    );
    assert.equal(requestedUrl, 'https://pay.pesapal.com/v3/api/Auth/RequestToken');
    assert.deepEqual(JSON.parse(requestedBody), {
      consumer_key: 'demo-key',
      consumer_secret: 'demo-secret',
    });
  });
});

describe('Pesapal checkout initialization', () => {
  it('starts a hosted Pesapal checkout and forwards optional billing phone number', async () => {
    const captured: { submitOrderBody?: { billing_address?: { phone_number?: string } } } = {};
    const responses = [
      json({ token: 'token' }),
      json({ ipn_id: 'ipn-2' }),
      json({ order_tracking_id: 'tracking', redirect_url: 'https://pay.pesapal.com/checkout' }),
    ];
    globalThis.fetch = (async (input, init) => {
      const url = String(input);
      if (url.includes('SubmitOrderRequest') && init?.body) {
        captured.submitOrderBody = JSON.parse(String(init.body));
      }
      return responses.shift()!;
    }) as typeof fetch;

    const result = await startGatewayPayment({
      provider: 'pesapal',
      credentials: pesapalCredentials(),
      amountUgx: 4000,
      email: 'member@calmaleng.net',
      displayName: 'Member User',
      phone: '0772 123 456',
      reference,
      callbackUrl: 'https://app.example/?payment_order=token',
      ipnUrl: 'https://app.example/api/pesapal/ipn?v=2',
    });
    assert.equal(result.mode, 'redirect');
    assert.equal(result.providerReference, 'tracking');
    assert.equal(result.redirectUrl, 'https://pay.pesapal.com/checkout');
    assert.equal(captured.submitOrderBody?.billing_address?.phone_number, '0772123456');
  });

  it('rejects hosted checkout URLs outside the Pesapal domain', async () => {
    stubFetch([
      json({ token: 'token' }),
      json({ ipn_id: 'ipn-unsafe' }),
      json({ order_tracking_id: 'tracking', redirect_url: 'https://attacker.example/pay' }),
    ]);
    await assert.rejects(
      startGatewayPayment({
        provider: 'pesapal',
        credentials: pesapalCredentials(),
        amountUgx: 4000,
        email: 'member@calmaleng.net',
        displayName: 'Member User',
        reference,
        callbackUrl: 'https://app.example/?payment_order=token',
        ipnUrl: 'https://app.example/api/pesapal/ipn?v=unsafe',
      }),
      /unsafe checkout URL/i
    );
  });

  it('supports Pesapal arbitrary positive amounts, decimals, large totals, and currencies', async () => {
    assert.equal(normalizePaymentAmount(50), 50);
    assert.equal(normalizePaymentAmount('12.75'), 12.75);
    assert.equal(normalizePaymentAmount(500000000), 500000000);
    assert.throws(() => normalizePaymentAmount(0), /greater than 0/i);
    assert.throws(() => normalizePaymentAmount(-25), /greater than 0/i);
    assert.equal(normalizePaymentCurrency('usd'), 'USD');
    assert.equal(normalizePaymentCurrency(undefined), 'UGX');

    const scenarios = [
      { amountUgx: 50, currency: 'UGX', description: 'Micro payment' },
      { amountUgx: 12.75, currency: 'USD', description: 'USD custom order' },
      { amountUgx: 500000000, currency: 'UGX', description: 'Large enterprise transfer' },
    ];

    for (const scenario of scenarios) {
      let submittedBody: { amount?: number; currency?: string; description?: string } | undefined;
      const responses = [
        json({ token: 'token' }),
        json({ ipn_id: 'ipn-custom' }),
        json({ order_tracking_id: `track-${scenario.amountUgx}`, redirect_url: 'https://pay.pesapal.com/checkout' }),
      ];
      globalThis.fetch = (async (input, init) => {
        if (String(input).includes('SubmitOrderRequest') && init?.body) {
          submittedBody = JSON.parse(String(init.body));
        }
        return responses.shift()!;
      }) as typeof fetch;

      await startGatewayPayment({
        provider: 'pesapal',
        credentials: pesapalCredentials(),
        amountUgx: scenario.amountUgx,
        currency: scenario.currency,
        description: scenario.description,
        email: 'member@calmaleng.net',
        displayName: 'Member User',
        reference,
        callbackUrl: 'https://app.example/?payment_order=token',
        ipnUrl: `https://app.example/api/pesapal/ipn?v=custom-${scenario.amountUgx}`,
      });
      assert.equal(submittedBody?.amount, scenario.amountUgx);
      assert.equal(submittedBody?.currency, scenario.currency);
      assert.equal(submittedBody?.description, scenario.description);

      stubFetch([
        json({ token: 'token' }),
        json({
          payment_status_description: 'COMPLETED',
          status_code: 1,
          merchant_reference: reference,
          amount: scenario.amountUgx,
          currency: scenario.currency,
        }),
      ]);
      const status = await queryGatewayPayment('pesapal', pesapalCredentials(), `track-${scenario.amountUgx}`);
      const order = {
        ...makeOrder(),
        planId: 'custom-amount',
        planLabel: `${scenario.description} · ${scenario.amountUgx} ${scenario.currency}`,
        amountUgx: scenario.amountUgx,
        currency: scenario.currency,
      };
      const signedToken = createSignedPaymentOrder(order);
      const decoded = verifySignedPaymentOrder(signedToken, 'user-123');
      assert.equal(decoded.amountUgx, scenario.amountUgx);
      assert.equal(decoded.currency, scenario.currency);
      assert.equal(isGatewayPaymentVerified(decoded, status), true);
      assert.equal(
        isGatewayPaymentVerified(decoded, { ...status, amount: Number((scenario.amountUgx - 0.01).toFixed(2)) }),
        false
      );
      assert.equal(
        isGatewayPaymentVerified(decoded, { ...status, currency: scenario.currency === 'USD' ? 'UGX' : 'USD' }),
        false
      );
    }
  });

  it('auto-probes and caches Pesapal single-transaction limits so any excess amount succeeds via split installments', async () => {
    clearGatewayMaxAmountCache();
    const attemptedAmounts: number[] = [];
    let submitOrderCount = 0;

    globalThis.fetch = (async (input, init) => {
      const url = String(input);
      if (url.includes('/api/Auth/RequestToken')) {
        return json({ token: 'pesapal-token' });
      }
      if (url.includes('/api/URLSetup/RegisterIPN')) {
        return json({ ipn_id: 'ipn-limit-test' });
      }
      if (url.includes('/api/Transactions/SubmitOrderRequest')) {
        submitOrderCount += 1;
        const body = JSON.parse(String(init?.body || '{}')) as { amount?: number; id?: string };
        const amt = Number(body.amount || 0);
        attemptedAmounts.push(amt);
        if (amt > 5_000_000) {
          return json(
            {
              error: {
                code: 'amount_exceeds_limit',
                message: 'Transaction amount exceeds limit',
              },
              status: '500',
            },
            400
          );
        }
        return json({
          order_tracking_id: `track-${body.id}-${amt}`,
          redirect_url: 'https://pay.pesapal.com/iframe/PesapalIframe3/Index?OrderTrackingId=test',
        });
      }
      throw new Error(`Unexpected URL in limit test: ${url}`);
    }) as typeof fetch;

    const first = await probeAndStartGatewayPayment({
      provider: 'pesapal',
      credentials: pesapalCredentials(),
      requestedAmount: 20_000_000,
      currency: 'UGX',
      buildAttempt: (trancheAmount) => {
        const ref = `ref-${trancheAmount}`;
        return {
          context: { ref, trancheAmount },
          input: {
            provider: 'pesapal',
            credentials: pesapalCredentials(),
            amountUgx: trancheAmount,
            currency: 'UGX',
            email: 'member@calmaleng.net',
            displayName: 'Member User',
            reference: ref,
            callbackUrl: 'https://app.example/?payment_order=tok',
            ipnUrl: 'https://app.example/api/pesapal/ipn',
          },
        };
      },
    });

    assert.equal(first.wasSplit, true);
    assert.equal(first.requestedAmount, 20_000_000);
    assert.equal(first.trancheAmount, 5_000_000);
    assert.equal(first.maxTrancheAmount, 5_000_000);
    assert.equal(first.context.trancheAmount, 5_000_000);
    assert.equal(first.started.mode, 'redirect');
    assert.deepEqual(attemptedAmounts, [20_000_000, 10_000_000, 5_000_000]);

    const prevSubmitCount = submitOrderCount;
    const second = await probeAndStartGatewayPayment({
      provider: 'pesapal',
      credentials: pesapalCredentials(),
      requestedAmount: 15_000_000,
      currency: 'UGX',
      buildAttempt: (trancheAmount) => ({
        context: { ref: `ref-next-${trancheAmount}`, trancheAmount },
        input: {
          provider: 'pesapal',
          credentials: pesapalCredentials(),
          amountUgx: trancheAmount,
          currency: 'UGX',
          email: 'member@calmaleng.net',
          displayName: 'Member User',
          reference: `ref-next-${trancheAmount}`,
          callbackUrl: 'https://app.example/?payment_order=tok',
          ipnUrl: 'https://app.example/api/pesapal/ipn',
        },
      }),
    });

    assert.equal(second.wasSplit, true);
    assert.equal(second.trancheAmount, 5_000_000);
    assert.equal(submitOrderCount - prevSubmitCount, 1);

    await assert.rejects(
      startGatewayPayment({
        provider: 'pesapal',
        credentials: pesapalCredentials(),
        amountUgx: 9_000_000,
        email: 'member@calmaleng.net',
        displayName: 'Member User',
        reference: 'ref-direct-limit',
        callbackUrl: 'https://app.example/?payment_order=tok',
        ipnUrl: 'https://app.example/api/pesapal/ipn',
      }),
      (err: unknown) => err instanceof GatewayAmountLimitError && isGatewayAmountLimitError(err)
    );
  });

  it('signs and verifies split payment sessions while enforcing ownership and token type separation', () => {
    const splitToken = createSignedSplitPaymentSession({
      uid: 'user-123',
      provider: 'pesapal',
      planId: 'custom-amount',
      planLabel: 'Studio Gear · 20,000,000 UGX',
      totalAmount: 20_000_000,
      paidAmount: 5_000_000,
      maxTrancheAmount: 5_000_000,
      currency: 'UGX',
      note: 'Studio Gear',
      completedPaymentIds: ['pesapal:trk-1'],
      issuedAt: Date.now(),
    });

    const verified = verifySignedSplitPaymentSession(splitToken, 'user-123');
    assert.equal(verified.totalAmount, 20_000_000);
    assert.equal(verified.paidAmount, 5_000_000);
    assert.equal(verified.maxTrancheAmount, 5_000_000);
    assert.deepEqual(verified.completedPaymentIds, ['pesapal:trk-1']);

    assert.throws(() => verifySignedSplitPaymentSession(splitToken, 'other-user'), /does not belong/i);
    const [payload, sig] = splitToken.split('.');
    assert.throws(() => verifySignedSplitPaymentSession(`${payload}a.${sig}`, 'user-123'), /Invalid split payment token/i);

    const regularOrderToken = createSignedPaymentOrder(makeOrder());
    assert.throws(() => verifySignedSplitPaymentSession(regularOrderToken, 'user-123'), /does not belong|Invalid split/i);
  });
});

describe('Pesapal payment verification and vault security', () => {
  it('checks Pesapal final transaction status and rejects mismatched amounts, currencies, or references', async () => {
    stubFetch([
      json({ token: 'token' }),
      json({ payment_status_description: 'COMPLETED', status_code: 1, merchant_reference: reference, amount: 1000, currency: 'UGX' }),
    ]);

    const result = await queryGatewayPayment('pesapal', pesapalCredentials(), 'provider-ref');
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

  it('encrypts and decrypts Pesapal secret envelopes with AES-256-GCM', () => {
    const envelope = encryptGatewaySecretEnvelope('pesapal', {
      consumerKey: 'top-secret-key',
      consumerSecret: 'top-secret-secret',
    });
    assert.equal(envelope.algorithm, 'aes-256-gcm');
    assert.equal(envelope.data.includes('top-secret-key'), false);

    const decrypted = decryptGatewaySecretEnvelope(envelope);
    assert.deepEqual(decrypted, {
      consumerKey: 'top-secret-key',
      consumerSecret: 'top-secret-secret',
    });

    const tampered = { ...envelope, tag: Buffer.from('0000000000000000').toString('base64') };
    assert.equal(decryptGatewaySecretEnvelope(tampered), null);
  });

  it('keeps first-time Pesapal setup unlocked until validated Pesapal credentials or active gateway exist', () => {
    const emptyStore: GatewayCredentialStore = {
      activeGateway: null,
      credentials: {},
      validatedAt: {},
      gateways: [],
    };
    assert.equal(hasConfiguredGatewayCredentials(emptyStore), false);
    assert.equal(isInitialGatewaySetupUnlocked(emptyStore, ''), true);
    assert.equal(isInitialGatewaySetupUnlocked(emptyStore, null), true);
    assert.equal(isInitialGatewaySetupUnlocked(emptyStore, 'pesapal'), false);
    // Stale non-Pesapal IDs in Firestore no longer lock out Pesapal setup
    assert.equal(isInitialGatewaySetupUnlocked(emptyStore, 'nardopay'), true);

    const unvalidatedStore: GatewayCredentialStore = {
      activeGateway: null,
      credentials: { pesapal: { consumerKey: 'k', consumerSecret: 's', mode: 'live' } },
      validatedAt: {},
      gateways: [],
    };
    assert.equal(hasConfiguredGatewayCredentials(unvalidatedStore), false);
    assert.equal(isInitialGatewaySetupUnlocked(unvalidatedStore, ''), true);

    const configuredStore: GatewayCredentialStore = {
      activeGateway: 'pesapal',
      credentials: { pesapal: { consumerKey: 'k', consumerSecret: 's', mode: 'live' } },
      validatedAt: { pesapal: '2026-12-05T12:00:00.000Z' },
      gateways: [],
    };
    assert.equal(hasConfiguredGatewayCredentials(configuredStore), true);
    assert.equal(isInitialGatewaySetupUnlocked(configuredStore, ''), false);

    const airtelStore: GatewayCredentialStore = {
      activeGateway: 'airtel',
      credentials: { airtel: { clientId: 'cid', clientSecret: 'csec', mode: 'live' } },
      validatedAt: { airtel: '2026-12-20T12:00:00.000Z' },
      gateways: [],
    };
    assert.equal(hasConfiguredGatewayCredentials(airtelStore), true);
    assert.equal(isInitialGatewaySetupUnlocked(airtelStore, ''), false);
  });
});

describe('Airtel Money Uganda gateway', () => {
  it('resolves, trims, validates, starts push checkout, and checks transaction status', async () => {
    const airtelDef = resolveGatewayDefinition('airtel');
    assert.ok(airtelDef);
    assert.equal(airtelDef.checkoutMode, 'push');
    assert.equal(airtelDef.phoneRequired, true);

    const normalized = normalizeGatewayCredentials(
      { clientId: '  airtel-id \n', clientSecret: '\tairtel-secret  ' },
      airtelDef
    );
    assert.equal(normalized.clientId, 'airtel-id');
    assert.equal(normalized.clientSecret, 'airtel-secret');
    assert.equal(normalized.mode, 'live');

    let pushBody: {
      subscriber?: { country?: string; currency?: string; msisdn?: string };
      transaction?: { amount?: number; id?: string };
    } = {};
    let pushUrl = '';

    globalThis.fetch = (async (input, init) => {
      const url = String(input);
      if (url.includes('/auth/oauth2/token')) {
        return json({ access_token: 'airtel-access-token' });
      }
      if (url.includes('/merchant/v1/payments/')) {
        pushUrl = url;
        pushBody = JSON.parse(String(init?.body || '{}'));
        return json({
          data: { transaction: { id: 'airtel-txn-001', status: 'Pending' } },
          status: { success: true, message: 'Success.' },
        });
      }
      if (url.includes('/standard/v1/payments/airtel-txn-001')) {
        return json({
          data: { transaction: { id: 'airtel-txn-001', status: 'TS', amount: 5000, currency: 'UGX' } },
          status: { success: true },
        });
      }
      throw new Error(`Unexpected Airtel URL: ${url}`);
    }) as typeof fetch;

    await assert.doesNotReject(testGatewayCredentials('airtel', normalized, airtelDef));

    const started = await startGatewayPayment({
      provider: 'airtel',
      credentials: normalized,
      amountUgx: 5000,
      currency: 'UGX',
      email: 'member@calmaleng.net',
      displayName: 'Member User',
      phone: '0751 234 567',
      reference,
      callbackUrl: 'https://app.example/?payment_order=tok',
      ipnUrl: 'https://app.example/api/ipn',
    });
    assert.equal(pushUrl, 'https://openapi.airtel.africa/merchant/v1/payments/');
    assert.equal(started.mode, 'push');
    assert.equal(started.providerReference, 'airtel-txn-001');
    assert.equal(pushBody.subscriber?.country, 'UG');
    assert.equal(pushBody.subscriber?.currency, 'UGX');
    assert.equal(pushBody.subscriber?.msisdn, '751234567');
    assert.equal(pushBody.transaction?.amount, 5000);

    const status = await queryGatewayPayment('airtel', normalized, 'airtel-txn-001', airtelDef);
    assert.equal(status.verified, true);
    assert.equal(status.status, 'COMPLETED');
    assert.equal(status.amount, 5000);
    assert.equal(status.currency, 'UGX');

    const order = {
      ...makeOrder(),
      provider: 'airtel',
      providerReference: 'airtel-txn-001',
      amountUgx: 5000,
      currency: 'UGX',
    };
    assert.equal(isGatewayPaymentVerified(order, status), true);

    stubFetch([
      json({ access_token: 'airtel-access-token' }),
      json({ data: { transaction: { id: 'airtel-txn-002', status: 'TF' } } }),
    ]);
    const failed = await queryGatewayPayment('airtel', normalized, 'airtel-txn-002', airtelDef);
    assert.equal(failed.verified, false);
    assert.equal(failed.status, 'FAILED');

    stubFetch([
      json({ access_token: 'airtel-access-token' }),
      json({ data: { transaction: { id: 'airtel-txn-003', status: 'TA' } } }),
    ]);
    const pending = await queryGatewayPayment('airtel', normalized, 'airtel-txn-003', airtelDef);
    assert.equal(pending.verified, false);
    assert.equal(pending.status, 'PENDING');
  });

  it('requires a phone number for Airtel Money checkout', async () => {
    await assert.rejects(
      startGatewayPayment({
        provider: 'airtel',
        credentials: { clientId: 'cid', clientSecret: 'csec', mode: 'sandbox' },
        amountUgx: 2000,
        currency: 'UGX',
        email: 'member@calmaleng.net',
        displayName: 'Member User',
        reference,
        callbackUrl: 'https://app.example/?payment_order=tok',
        ipnUrl: 'https://app.example/api/ipn',
      }),
      /phone number/i
    );
  });
});

describe('Custom payment gateways', () => {
  it('validates custom gateway definitions and blocks reserved IDs or insecure URLs', async () => {
    const valid = validateCustomGatewayDefinitionInput({
      name: 'Flutterwave Test',
      description: 'Hosted card & mobile money.',
      checkoutMode: 'redirect',
      phoneRequired: false,
      networks: 'none',
      fields: [
        { id: 'secretKey', label: 'Secret key', type: 'password', optional: false },
        { id: 'mode', label: 'Environment', type: 'environment', optional: false },
      ],
      customConfig: {
        initializeUrl: 'https://api.flutterwave.com/v3/payments',
        statusUrl: 'https://api.flutterwave.com/v3/transactions/{{reference}}/verify',
        healthUrl: '',
        statusMethod: 'GET',
        authScheme: 'bearer',
        authHeaderName: '',
        credentialField: 'secretKey',
        secondaryCredentialField: '',
        redirectUrlPath: 'data.link',
        referencePath: 'data.tx_ref',
        statusPath: 'data.status',
        successValues: 'successful,completed',
        amountPath: 'data.amount',
        currencyPath: 'data.currency',
      },
    });
    assert.equal(valid.id, 'flutterwave-test');
    assert.equal(valid.kind, 'custom');

    assert.throws(
      () =>
        validateCustomGatewayDefinitionInput({
          id: 'pesapal',
          name: 'Spoofed Pesapal',
          checkoutMode: 'redirect',
          phoneRequired: false,
          networks: 'none',
          fields: [{ id: 'secretKey', label: 'Secret', type: 'password' }],
          customConfig: valid.customConfig!,
        }),
      /reserved|already exists/i
    );

    await assert.rejects(assertSafeCustomGatewayUrl('http://api.example.com/pay'), /HTTPS/i);
    await assert.rejects(assertSafeCustomGatewayUrl('https://localhost/pay'), /private|local|blocked/i);
    await assert.rejects(assertSafeCustomGatewayUrl('https://127.0.0.1/pay'), /private|local|blocked/i);
    await assert.rejects(assertSafeCustomGatewayUrl('https://169.254.169.254/latest/meta-data/'), /private|local|blocked/i);
    await assert.rejects(assertSafeCustomGatewayUrl('https://10.0.0.1/internal'), /private|local|blocked/i);
  });

  it('starts and verifies custom redirect and push payments with auth headers', async () => {
    const customDef = validateCustomGatewayDefinitionInput({
      id: 'acme-pay',
      name: 'Acme Pay',
      checkoutMode: 'redirect',
      phoneRequired: false,
      networks: 'mtn-airtel',
      fields: [{ id: 'apiKey', label: 'API key', type: 'password', optional: false }],
      customConfig: {
        initializeUrl: 'https://1.1.1.1/api/v1/init',
        statusUrl: 'https://1.1.1.1/api/v1/status/{{reference}}',
        healthUrl: '',
        statusMethod: 'GET',
        authScheme: 'bearer',
        authHeaderName: '',
        credentialField: 'apiKey',
        secondaryCredentialField: '',
        redirectUrlPath: 'data.checkout_url',
        referencePath: 'data.reference',
        statusPath: 'data.status',
        successValues: 'paid,completed',
        amountPath: 'data.amount',
        currencyPath: 'data.currency',
      },
    });

    let authHeader = '';
    globalThis.fetch = (async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      authHeader = headers.get('authorization') || '';
      if (url.includes('/init')) {
        return json({
          data: {
            reference: 'acme-ref-123',
            checkout_url: 'https://1.1.1.1/checkout/acme-ref-123',
          },
        });
      }
      if (url.includes('/status/acme-ref-123')) {
        return json({
          data: {
            reference: 'acme-ref-123',
            status: 'paid',
            amount: 3000,
            currency: 'UGX',
          },
        });
      }
      throw new Error(`Unexpected custom URL: ${url}`);
    }) as typeof fetch;

    const started = await startGatewayPayment({
      provider: customDef.id,
      gateway: customDef,
      credentials: { apiKey: 'sk_test_123' },
      amountUgx: 3000,
      currency: 'UGX',
      email: 'member@calmaleng.net',
      displayName: 'Member User',
      phone: '0772123456',
      network: 'mtn',
      reference,
      callbackUrl: 'https://app.example/?payment_order=tok',
      ipnUrl: 'https://app.example/api/ipn',
    });
    assert.equal(authHeader, 'Bearer sk_test_123');
    assert.equal(started.mode, 'redirect');
    assert.equal(started.providerReference, 'acme-ref-123');
    assert.equal(started.redirectUrl, 'https://1.1.1.1/checkout/acme-ref-123');

    const status = await queryGatewayPayment(
      customDef.id,
      { apiKey: 'sk_test_123' },
      'acme-ref-123',
      customDef
    );
    assert.equal(status.verified, true);
    assert.equal(status.status, 'PAID');
    assert.equal(status.amount, 3000);
    assert.equal(status.currency, 'UGX');
    assert.equal(status.reference, 'acme-ref-123');
  });
});

describe('MTN MoMo Uganda gateway', () => {
  const mtnCreds = {
    apiUser: '11111111-1111-4111-8111-111111111111',
    apiKey: 'secret-api-key',
    subscriptionKey: 'col-sub-key',
    disbursementSubscriptionKey: 'disb-sub-key',
    mode: 'live',
  };

  it('tests Collection and Disbursement tokens, initiates requesttopay push, and checks status', async () => {
    const def = resolveGatewayDefinition('mtn');
    assert.ok(def);
    assert.equal(def.checkoutMode, 'push');
    assert.equal(def.phoneRequired, true);
    assert.equal(hasMtnDisbursementCredentials(mtnCreds), true);
    assert.equal(hasMtnDisbursementCredentials({ ...mtnCreds, disbursementSubscriptionKey: '' }), false);

    const calls: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
    globalThis.fetch = (async (input, init) => {
      const url = String(input);
      const headers = (init?.headers || {}) as Record<string, string>;
      const body = String(init?.body || '');
      calls.push({ url, headers, body });
      if (url.endsWith('/collection/token/')) return json({ access_token: 'col-tok' });
      if (url.endsWith('/disbursement/token/')) return json({ access_token: 'disb-tok' });
      if (url.endsWith('/collection/v1_0/requesttopay')) return new Response('', { status: 202 });
      if (url.includes('/collection/v1_0/requesttopay/')) {
        return json({
          status: 'SUCCESSFUL',
          amount: '5000',
          currency: 'UGX',
          financialTransactionId: 'mtn-fin-123',
        });
      }
      return json({ error: 'unexpected' }, 500);
    }) as typeof fetch;

    await testGatewayCredentials('mtn', mtnCreds, def);
    assert.equal(calls[0].url, 'https://proxy.momoapi.mtn.com/collection/token/');
    assert.equal(calls[1].url, 'https://proxy.momoapi.mtn.com/disbursement/token/');

    const started = await startGatewayPayment({
      provider: 'mtn',
      credentials: mtnCreds,
      gateway: def,
      amountUgx: 5000,
      currency: 'UGX',
      email: 'viewer@wanluomovies.com',
      displayName: 'Viewer',
      phone: '0772 123 456',
      reference: 'WL-MTN-1',
      callbackUrl: 'https://app.example/',
      ipnUrl: 'https://app.example/api/ipn',
    });
    assert.equal(started.mode, 'push');
    assert.ok(started.providerReference);
    const reqBody = JSON.parse(calls[3].body);
    assert.equal(reqBody.currency, 'UGX');
    assert.equal(reqBody.payer.partyId, '256772123456');
    assert.equal(calls[3].headers['X-Target-Environment'], 'mtnuganda');

    const status = await queryGatewayPayment('mtn', mtnCreds, started.providerReference, def);
    assert.equal(status.verified, true);
    assert.equal(status.status, 'COMPLETED');
    assert.equal(status.amount, 5000);
    assert.equal(status.currency, 'UGX');
    assert.equal(status.reference, 'mtn-fin-123');
  });

  it('uses EUR currency in sandbox mode and rejects unsafe apiBaseUrl overrides', async () => {
    const sandboxCreds = { ...mtnCreds, mode: 'sandbox' };
    let sentBody = '';
    globalThis.fetch = (async (input, init) => {
      const url = String(input);
      if (url.endsWith('/collection/token/')) return json({ access_token: 'sbx-tok' });
      sentBody = String(init?.body || '');
      return new Response('', { status: 202 });
    }) as typeof fetch;

    const started = await startGatewayPayment({
      provider: 'mtn',
      credentials: sandboxCreds,
      amountUgx: 2000,
      currency: 'UGX',
      email: 'viewer@wanluomovies.com',
      displayName: 'Viewer',
      phone: '+256782123456',
      reference: 'WL-SBX-1',
      callbackUrl: 'https://app.example/',
      ipnUrl: 'https://app.example/api/ipn',
    });
    assert.equal(JSON.parse(sentBody).currency, 'EUR');

    globalThis.fetch = (async (input) => {
      const url = String(input);
      if (url.endsWith('/collection/token/')) return json({ access_token: 'sbx-tok' });
      return json({ status: 'SUCCESSFUL', amount: '2000', currency: 'EUR' });
    }) as typeof fetch;
    const status = await queryGatewayPayment('mtn', sandboxCreds, started.providerReference);
    assert.equal(status.currency, 'UGX');
    assert.equal(status.verified, true);

    await assert.rejects(
      testGatewayCredentials('mtn', { ...mtnCreds, apiBaseUrl: 'https://evil.example.com' }),
      /MTN host/i
    );
  });

  it('initiates and checks MTN MoMo Disbursement transfers', async () => {
    let transferBody = '';
    let transferTarget = '';
    globalThis.fetch = (async (input, init) => {
      const url = String(input);
      if (url.endsWith('/disbursement/token/')) return json({ access_token: 'disb-tok' });
      if (url.endsWith('/disbursement/v1_0/transfer')) {
        transferTarget = String((init?.headers as Record<string, string>)['X-Target-Environment'] || '');
        transferBody = String(init?.body || '');
        return new Response('', { status: 202 });
      }
      if (url.includes('/disbursement/v1_0/transfer/')) {
        return json({ status: 'SUCCESSFUL', financialTransactionId: 'disb-fin-99' });
      }
      return json({ error: 'unexpected' }, 500);
    }) as typeof fetch;

    const initRes = await initiateMtnDisbursement(mtnCreds, {
      referenceId: '22222222-2222-4222-8222-222222222222',
      phone: '0783018655',
      amountUgx: 10000,
      externalId: 'payout-1',
    });
    assert.equal(initRes.status, 'PENDING');
    assert.equal(transferTarget, 'mtnuganda');
    assert.equal(JSON.parse(transferBody).payee.partyId, '256783018655');

    const status = await queryMtnDisbursement(mtnCreds, '22222222-2222-4222-8222-222222222222');
    assert.equal(status.status, 'SUCCESSFUL');
    assert.equal(status.financialTransactionId, 'disb-fin-99');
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
