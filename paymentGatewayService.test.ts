import assert from 'node:assert/strict';
import { after, afterEach, before, describe, it } from 'node:test';
import {
  clearGatewayMaxAmountCache,
  clearNardopayWebhookStatusCache,
  createSignedPaymentOrder,
  createSignedSplitPaymentSession,
  decryptGatewaySecretEnvelope,
  detectNardopayKeyModeHint,
  encryptGatewaySecretEnvelope,
  GatewayAmountLimitError,
  getLastNardopayWebhookSummary,
  hasConfiguredGatewayCredentials,
  isGatewayAmountLimitError,
  isGatewayPaymentVerified,
  isInitialGatewaySetupUnlocked,
  normalizeGatewayCredentials,
  normalizePaymentAmount,
  normalizePaymentCurrency,
  probeAndStartGatewayPayment,
  probeGatewayCredentials,
  queryGatewayPayment,
  recordNardopayWebhookStatus,
  resolveGatewayDefinition,
  sanitizeGatewayDefinitionInput,
  startGatewayPayment,
  testGatewayCredentials,
  verifySignedPaymentOrder,
  verifySignedSplitPaymentSession,
  type GatewayCredentialStore,
  type GatewayPaymentStatus,
} from './paymentGatewayService.ts';
import type { PaymentGatewayId } from './src/data/paymentGateways.ts';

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
  clearNardopayWebhookStatusCache();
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

function credentials(provider: PaymentGatewayId): Record<string, string> {
  const shared = { mode: 'sandbox' };
  if (provider === 'nardopay') return { apiKey: 'np_test_demo_key' };
  if (provider === 'pesapal') return { ...shared, consumerKey: 'key', consumerSecret: 'secret' };
  if (provider === 'flutterwave') return { ...shared, secretKey: 'secret', secretHash: 'hash' };
  if (provider === 'mtn') return { ...shared, subscriptionKey: 'subscription', apiUserId: 'user', apiKey: 'key' };
  if (provider === 'airtel') return { ...shared, clientId: 'client', clientSecret: 'secret' };
  if (provider === 'relworx') return { accountNo: 'account', apiKey: 'key' };
  return { ...shared, apiToken: 'token' };
}

const reference = 'c1da61d0-2c64-4d86-8d91-4ac84b69bb00';

function makeOrder(provider: PaymentGatewayId) {
  return {
    version: 1 as const,
    provider,
    uid: 'user-123',
    planId: '30-mins',
    planLabel: '30 Mins Watching · 1,000 UGX',
    amountUgx: 1000,
    reference,
    issuedAt: Date.now(),
  };
}

describe('payment gateway credentials', () => {
  it('rejects a Pesapal HTTP-200 error envelope with a useful credential message', async () => {
    stubFetch([json({ error: { code: 'invalid_consumer_key_or_secret_provided', message: '' }, status: '500' })]);
    await assert.rejects(
      testGatewayCredentials('pesapal', credentials('pesapal')),
      /rejected the consumer key or secret/i
    );
  });

  it('performs read-only credential checks for all supported providers', async () => {
    const cases: Array<{ provider: PaymentGatewayId; responses: Response[] }> = [
      {
        provider: 'nardopay',
        responses: [json({ error: 'NOT_FOUND', message: 'No checkout session with that id on this account.' }, 404)],
      },
      { provider: 'pesapal', responses: [json({ token: 'token' })] },
      { provider: 'flutterwave', responses: [json({ status: 'success', data: { currency: 'UGX' } })] },
      { provider: 'mtn', responses: [json({ access_token: 'token' })] },
      { provider: 'airtel', responses: [json({ access_token: 'token' })] },
      { provider: 'relworx', responses: [json({ success: false }, 404)] },
      { provider: 'pawapay', responses: [json({ balances: [] })] },
    ];
    for (const testCase of cases) {
      stubFetch(testCase.responses);
      await assert.doesNotReject(testGatewayCredentials(testCase.provider, credentials(testCase.provider)));
    }

    let nardopayProbeUrl = '';
    let nardopayProbeAuth = '';
    globalThis.fetch = (async (input, init) => {
      nardopayProbeUrl = String(input);
      nardopayProbeAuth = String((init?.headers as Record<string, string> | undefined)?.Authorization || '');
      return json({ error: 'UNAUTHORIZED', message: 'Invalid API key.' }, 401);
    }) as typeof fetch;
    await assert.rejects(
      testGatewayCredentials('nardopay', { apiKey: '  "Bearer np_live_bad_key"  ' }),
      /nardopay request failed \(HTTP 401\): UNAUTHORIZED \(Invalid API key\.\)/i
    );
    assert.match(nardopayProbeUrl, /\/create-checkout-session\?id=cs_credential_check_/);
    assert.equal(nardopayProbeAuth, 'Bearer np_live_bad_key');

    stubFetch([json({ error: 'Unauthorized' }, 401)]);
    await assert.rejects(
      testGatewayCredentials('relworx', credentials('relworx')),
      /request failed \(HTTP 401\)/i
    );

    stubFetch([json({ code: 'NOT_FOUND', message: 'Requested function was not found' }, 404)]);
    await assert.rejects(
      testGatewayCredentials('nardopay', credentials('nardopay')),
      /Requested function was not found/i
    );
  });

  it('probes NardoPay key mode hints and measures latency', async () => {
    assert.equal(detectNardopayKeyModeHint('np_live_abc'), 'live');
    assert.equal(detectNardopayKeyModeHint('np_test_abc'), 'test');
    assert.equal(detectNardopayKeyModeHint('custom_abc'), 'custom');
    assert.equal(detectNardopayKeyModeHint(''), null);

    stubFetch([json({ error: 'NOT_FOUND', message: 'No checkout session with that id on this account.' }, 404)]);
    const probe = await probeGatewayCredentials('nardopay', { apiKey: 'np_live_sample_key' });
    assert.equal(probe.keyModeHint, 'live');
    assert.ok(probe.latencyMs >= 1);
  });

  it('trims pasted whitespace from credentials and defaults environment mode to live', async () => {
    const nardopayDef = resolveGatewayDefinition('nardopay');
    assert.deepEqual(
      normalizeGatewayCredentials(
        { apiKey: ' "Bearer np_live_trimmed_123" ', webhookSecret: " 'whsec_abc' " },
        nardopayDef
      ),
      {
        apiKey: 'np_live_trimmed_123',
        webhookSecret: 'whsec_abc',
      }
    );

    const pesapalDef = resolveGatewayDefinition('pesapal');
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

describe('gateway payment initialization', () => {
  it('starts a hosted payment or mobile-money request for each provider', async () => {
    const cases: Array<{ provider: PaymentGatewayId; responses: Response[]; expectedMode: 'redirect' | 'push' }> = [
      {
        provider: 'nardopay',
        responses: [
          json({ data: { link_code: 'np_code_123', url: 'https://nardopay.com/p/np_code_123?pay=1' } }),
          json({ id: 'cs_session_123', url: 'https://nardopay.com/p/np_code_123?pay=1&cs=cs_session_123' }),
        ],
        expectedMode: 'redirect',
      },
      { provider: 'pesapal', responses: [json({ token: 'token' }), json({ ipn_id: 'ipn' }), json({ order_tracking_id: 'tracking', redirect_url: 'https://pay.pesapal.com/checkout' })], expectedMode: 'redirect' },
      { provider: 'flutterwave', responses: [json({ status: 'success', data: { link: 'https://checkout.flutterwave.com/pay' } })], expectedMode: 'redirect' },
      { provider: 'mtn', responses: [json({ access_token: 'token' }), new Response(null, { status: 202 })], expectedMode: 'push' },
      { provider: 'airtel', responses: [json({ access_token: 'token' }), json({ status: { success: true } })], expectedMode: 'push' },
      { provider: 'relworx', responses: [json({ internal_reference: 'relworx-ref' })], expectedMode: 'push' },
      { provider: 'pawapay', responses: [json({ status: 'ACCEPTED' })], expectedMode: 'push' },
    ];

    for (const testCase of cases) {
      stubFetch(testCase.responses);
      const result = await startGatewayPayment({
        provider: testCase.provider,
        credentials: credentials(testCase.provider),
        amountUgx: 4000,
        email: 'member@calmaleng.net',
        displayName: 'Member User',
        phone: '0772 123 456',
        network: 'mtn',
        reference,
        callbackUrl: 'https://app.example/?payment_order=token',
        ipnUrl: 'https://app.example/api/pesapal/ipn',
      });
      assert.equal(result.mode, testCase.expectedMode);
      assert.ok(result.providerReference.length > 0);
      if (result.mode === 'redirect') assert.match(result.redirectUrl || '', /^https:\/\//);
    }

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

    await startGatewayPayment({
      provider: 'pesapal',
      credentials: credentials('pesapal'),
      amountUgx: 4000,
      email: 'member@calmaleng.net',
      displayName: 'Member User',
      phone: '0772 123 456',
      reference,
      callbackUrl: 'https://app.example/?payment_order=token',
      ipnUrl: 'https://app.example/api/pesapal/ipn?v=2',
    });
    assert.equal(captured.submitOrderBody?.billing_address?.phone_number, '0772123456');
  });

  it('validates MTN Uganda prefixes and forwards X-Target-Environment, Accept, and sanitized MTN MoMo notes', async () => {
    await assert.rejects(
      startGatewayPayment({
        provider: 'mtn',
        credentials: { ...credentials('mtn'), mode: 'live', targetEnvironment: 'mtnuganda' },
        amountUgx: 5000,
        email: 'member@calmaleng.net',
        displayName: 'Member User',
        phone: '0751 234 567',
        reference,
        callbackUrl: 'https://app.example/?payment_order=token',
        ipnUrl: 'https://app.example/api/pesapal/ipn',
      }),
      /Enter an MTN Uganda number/i
    );

    const calls: Array<{ url: string; headers: Record<string, string>; body?: Record<string, any> }> = [];
    const responses = [
      json({ access_token: 'mtn-live-token' }),
      new Response(null, { status: 202 }),
      json({ access_token: 'mtn-live-token' }),
      json({ status: 'SUCCESSFUL', amount: '5000', currency: 'UGX', externalId: reference }),
    ];
    globalThis.fetch = (async (input, init) => {
      calls.push({
        url: String(input),
        headers: (init?.headers as Record<string, string>) || {},
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      return responses.shift()!;
    }) as typeof fetch;

    const liveCreds = {
      ...credentials('mtn'),
      mode: 'live',
      targetEnvironment: 'mtnuganda',
    };
    const started = await startGatewayPayment({
      provider: 'mtn',
      credentials: liveCreds,
      amountUgx: 5000,
      description: '!!!',
      email: 'member@calmaleng.net',
      displayName: 'Member User',
      phone: '0771 234 567',
      reference,
      callbackUrl: 'https://app.example/?payment_order=token',
      ipnUrl: 'https://app.example/api/pesapal/ipn',
    });
    assert.equal(started.mode, 'push');
    assert.match(calls[0].url, /^https:\/\/proxy\.momoapi\.mtn\.com\/collection\/token\/$/);
    assert.equal(calls[0].headers['X-Target-Environment'], 'mtnuganda');
    assert.equal(calls[0].headers.Accept, 'application/json');
    assert.match(calls[1].url, /^https:\/\/proxy\.momoapi\.mtn\.com\/collection\/v1_0\/requesttopay$/);
    assert.equal(calls[1].headers['X-Target-Environment'], 'mtnuganda');
    assert.equal(calls[1].headers.Accept, 'application/json');
    assert.equal(calls[1].headers['X-Reference-Id'], started.providerReference);
    assert.equal(calls[1].body?.payer?.partyId, '256771234567');
    assert.equal(calls[1].body?.payerMessage, 'Wanluomovies access pass');
    assert.equal(calls[1].body?.payeeNote, 'Wanluomovies access pass');

    const queried = await queryGatewayPayment('mtn', liveCreds, started.providerReference);
    assert.equal(queried.verified, true);
    assert.equal(calls[3].headers['X-Target-Environment'], 'mtnuganda');
    assert.equal(calls[3].headers.Accept, 'application/json');
  });

  it('rejects hosted checkout URLs outside the provider domain', async () => {
    stubFetch([json({ status: 'success', data: { link: 'https://attacker.example/pay' } })]);
    await assert.rejects(
      startGatewayPayment({
        provider: 'flutterwave',
        credentials: credentials('flutterwave'),
        amountUgx: 4000,
        email: 'member@calmaleng.net',
        displayName: 'Member User',
        reference,
        callbackUrl: 'https://app.example/?payment_order=token',
        ipnUrl: 'https://app.example/api/pesapal/ipn',
      }),
      /unsafe checkout URL/i
    );
    stubFetch([json({ data: { link_code: 'np_unsafe', checkout_url: 'https://attacker.example/pay' } })]);
    await assert.rejects(
      startGatewayPayment({
        provider: 'nardopay',
        credentials: credentials('nardopay'),
        amountUgx: 4000,
        email: 'member@calmaleng.net',
        displayName: 'Member User',
        reference,
        callbackUrl: 'https://app.example/?payment_order=token',
        ipnUrl: 'https://app.example/api/pesapal/ipn',
      }),
      /unsafe checkout URL/i
    );
  });

  it('creates fixed UGX NardoPay checkout sessions with locked customer email so checkout never prompts for email', async () => {
    const calls: Array<{ url: string; body: Record<string, any> }> = [];
    const responses = [
      json({ data: { link_code: 'np_ug_123' } }),
      json({
        id: 'cs_locked_123',
        url: 'https://nardopay.com/p/np_ug_123?pay=1&cs=cs_locked_123',
        status: 'open',
      }),
    ];
    globalThis.fetch = (async (input, init) => {
      calls.push({
        url: String(input),
        body: JSON.parse(String(init?.body || '{}')),
      });
      return responses.shift()!;
    }) as typeof fetch;

    const started = await startGatewayPayment({
      provider: 'nardopay',
      credentials: credentials('nardopay'),
      amountUgx: 15000,
      currency: 'UGX',
      email: 'member@calmaleng.net',
      displayName: 'Member User',
      customerId: 'user-123',
      phone: '0772 123 456',
      network: 'mtn',
      reference,
      callbackUrl: 'https://app.example/?payment_gateway=nardopay&payment_order=tok',
      ipnUrl: 'https://app.example/api/pesapal/ipn',
    });

    assert.equal(calls.length, 2);
    assert.match(calls[0].url, /\/create-payment-link-api$/);
    assert.equal(calls[0].body.link_type, 'payment');
    assert.equal(calls[0].body.amount_mode, 'fixed');
    assert.equal(calls[0].body.product_name, 'wanluomovies 15000 UGX payment');
    assert.equal(calls[0].body.amount, 15000);
    assert.equal(calls[0].body.currency, 'UGX');
    assert.equal(calls[0].body.metadata?.reference, reference);
    assert.equal(calls[0].body.metadata?.network, 'MTN_MOMO');

    assert.match(calls[1].url, /\/create-checkout-session$/);
    assert.equal(calls[1].body.link_code, 'np_ug_123');
    assert.equal(calls[1].body.customer?.email, 'member@calmaleng.net');
    assert.equal(calls[1].body.customer?.name, 'Member User');
    assert.equal(calls[1].body.customer?.phone, '+256772123456');
    assert.equal(calls[1].body.client_reference_id, reference);
    assert.equal(calls[1].body.customer_id, 'user-123');
    assert.equal(calls[1].body.success_url, 'https://app.example/?payment_gateway=nardopay&payment_order=tok');

    assert.equal(started.mode, 'redirect');
    assert.equal(started.providerReference, 'cs_locked_123');
    assert.equal(started.redirectUrl, 'https://nardopay.com/p/np_ug_123?pay=1&cs=cs_locked_123');

    // Falls back to link URL if checkout session endpoint is unavailable, and synthesizes valid email if missing
    let fallbackSessionBody: Record<string, any> = {};
    const fallbackResponses = [
      json({ data: { link_code: 'np_ug_fallback' } }),
      json({ code: 'NOT_FOUND', message: 'Not found' }, 404),
    ];
    globalThis.fetch = (async (input, init) => {
      if (String(input).includes('create-checkout-session')) {
        fallbackSessionBody = JSON.parse(String(init?.body || '{}'));
      }
      return fallbackResponses.shift()!;
    }) as typeof fetch;

    const fallbackStarted = await startGatewayPayment({
      provider: 'nardopay',
      credentials: credentials('nardopay'),
      amountUgx: 5000,
      currency: 'UGX',
      email: '',
      displayName: '',
      reference,
      callbackUrl: 'https://app.example/?payment_gateway=nardopay&payment_order=tok',
      ipnUrl: 'https://app.example/api/pesapal/ipn',
    });
    assert.equal(fallbackSessionBody.customer?.email, 'guest@wanluomovies.com');
    assert.equal(fallbackStarted.providerReference, 'np_ug_fallback');
    assert.equal(fallbackStarted.redirectUrl, 'https://nardopay.com/p/np_ug_fallback?pay=1');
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
        credentials: credentials('pesapal'),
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
      const status = await queryGatewayPayment('pesapal', credentials('pesapal'), `track-${scenario.amountUgx}`);
      const order = {
        ...makeOrder('pesapal'),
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
      credentials: credentials('pesapal'),
      requestedAmount: 20_000_000,
      currency: 'UGX',
      buildAttempt: (trancheAmount) => {
        const ref = `ref-${trancheAmount}`;
        return {
          context: { ref, trancheAmount },
          input: {
            provider: 'pesapal',
            credentials: credentials('pesapal'),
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

    // Second request for the remaining 15,000,000 hits cached 5,000,000 directly without re-failing probes
    const prevSubmitCount = submitOrderCount;
    const second = await probeAndStartGatewayPayment({
      provider: 'pesapal',
      credentials: credentials('pesapal'),
      requestedAmount: 15_000_000,
      currency: 'UGX',
      buildAttempt: (trancheAmount) => ({
        context: { ref: `ref-next-${trancheAmount}`, trancheAmount },
        input: {
          provider: 'pesapal',
          credentials: credentials('pesapal'),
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

    // Limit errors are also flagged cleanly as GatewayAmountLimitError on direct calls
    await assert.rejects(
      startGatewayPayment({
        provider: 'pesapal',
        credentials: credentials('pesapal'),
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

    const regularOrderToken = createSignedPaymentOrder(makeOrder('pesapal'));
    assert.throws(() => verifySignedSplitPaymentSession(regularOrderToken, 'user-123'), /does not belong|Invalid split/i);
  });
});

describe('gateway payment verification', () => {
  it('checks the provider final status for every gateway', async () => {
    const cases: Array<{ provider: PaymentGatewayId; responses: Response[] }> = [
      { provider: 'nardopay', responses: [json({ transaction: { status: 'COMPLETED', amount: 4000, currency: 'UGX', reference } })] },
      { provider: 'pesapal', responses: [json({ token: 'token' }), json({ payment_status_description: 'COMPLETED', status_code: 1, merchant_reference: reference, amount: 4000, currency: 'UGX' })] },
      { provider: 'flutterwave', responses: [json({ status: 'success', data: { status: 'successful', amount: 4000, currency: 'UGX', tx_ref: reference } })] },
      { provider: 'mtn', responses: [json({ access_token: 'token' }), json({ status: 'SUCCESSFUL', amount: '4000', currency: 'UGX', externalId: reference })] },
      { provider: 'airtel', responses: [json({ access_token: 'token' }), json({ data: { transaction: { status: 'TS', amount: 4000, currency: 'UGX', id: reference } } })] },
      { provider: 'relworx', responses: [json({ success: true, request_status: 'SUCCESS', amount: 4000, currency: 'UGX', reference })] },
      { provider: 'pawapay', responses: [json({ depositId: reference, status: 'COMPLETED', amount: '4000', currency: 'UGX' })] },
    ];

    for (const testCase of cases) {
      stubFetch(testCase.responses);
      const result = await queryGatewayPayment(
        testCase.provider,
        credentials(testCase.provider),
        testCase.provider === 'relworx' || testCase.provider === 'pesapal' || testCase.provider === 'nardopay'
          ? 'provider-ref'
          : testCase.provider === 'flutterwave'
          ? 'tx-id'
          : testCase.provider === 'pawapay'
          ? 'deposit-id'
          : reference
      );
      assert.equal(result.verified, true, testCase.provider);
      assert.equal(isGatewayPaymentVerified({ ...makeOrder(testCase.provider), amountUgx: 4000 }, result), true, testCase.provider);
    }
  });

  it('supports NardoPay cs_ polling, payment-status fallback, and webhook cache resolution', async () => {
    let csUrl = '';
    globalThis.fetch = (async (input) => {
      csUrl = String(input);
      return json({ status: 'PAID', amount: 5000, currency: 'UGX', metadata: { reference } });
    }) as typeof fetch;

    const csStatus = await queryGatewayPayment('nardopay', credentials('nardopay'), 'cs_session_99');
    assert.match(csUrl, /\/create-checkout-session\?id=cs_session_99$/);
    assert.equal(csStatus.verified, true);
    assert.equal(csStatus.status, 'COMPLETED');

    const csEnrichUrls: string[] = [];
    const csEnrichResponses = [
      json({ id: 'cs_session_tx', status: 'completed', transaction_id: 'tx_np_99', client_reference_id: reference }),
      json({ transaction: { status: 'COMPLETED', amount: 15000, currency: 'UGX' } }),
    ];
    globalThis.fetch = (async (input) => {
      csEnrichUrls.push(String(input));
      return csEnrichResponses.shift()!;
    }) as typeof fetch;
    const enrichedStatus = await queryGatewayPayment('nardopay', credentials('nardopay'), 'cs_session_tx');
    assert.equal(csEnrichUrls.length, 2);
    assert.match(csEnrichUrls[0], /\/create-checkout-session\?id=cs_session_tx$/);
    assert.match(csEnrichUrls[1], /\/get-transaction\?id=tx_np_99$/);
    assert.equal(enrichedStatus.verified, true);
    assert.equal(enrichedStatus.amount, 15000);
    assert.equal(enrichedStatus.currency, 'UGX');
    assert.equal(enrichedStatus.reference, reference);

    const requestedUrls: string[] = [];
    const fallbackResponses = [
      json({ code: 'NOT_FOUND', message: 'Requested function was not found' }, 404),
      json({ status: 'COMPLETED', amount: 5000, currency: 'UGX', link_code: 'np_link_fallback', reference }),
    ];
    globalThis.fetch = (async (input) => {
      requestedUrls.push(String(input));
      return fallbackResponses.shift()!;
    }) as typeof fetch;

    const fallbackStatus = await queryGatewayPayment('nardopay', credentials('nardopay'), 'np_link_fallback');
    assert.equal(requestedUrls.length, 2);
    assert.match(requestedUrls[0], /\/get-transaction\?id=np_link_fallback$/);
    assert.match(requestedUrls[1], /\/payment-status\?payment_link_id=np_link_fallback$/);
    assert.equal(fallbackStatus.verified, true);

    recordNardopayWebhookStatus({
      event: 'payment.completed',
      data: {
        link_code: 'np_cached_ref',
        status: 'COMPLETED',
        amount: 2500,
        currency: 'UGX',
        metadata: { reference },
      },
    });
    const summary = getLastNardopayWebhookSummary();
    assert.equal(summary?.status, 'COMPLETED');
    assert.equal(summary?.reference, reference);

    globalThis.fetch = (async () => {
      throw new Error('Should not fetch when verified webhook cache matches');
    }) as typeof fetch;
    const cachedResult = await queryGatewayPayment('nardopay', credentials('nardopay'), 'np_cached_ref');
    assert.equal(cachedResult.verified, true);
    assert.equal(cachedResult.amount, 2500);
    assert.equal(cachedResult.reference, reference);
  });

  it('rejects unverified, wrong-amount, wrong-currency, and mismatched-reference results', () => {
    const order = makeOrder('mtn');
    const complete: GatewayPaymentStatus = { verified: true, status: 'SUCCESSFUL', amount: 1000, currency: 'UGX', reference };
    assert.equal(isGatewayPaymentVerified(order, complete), true);
    assert.equal(isGatewayPaymentVerified(order, { ...complete, amount: 999 }), false);
    assert.equal(isGatewayPaymentVerified(order, { ...complete, currency: 'KES' }), false);
    assert.equal(isGatewayPaymentVerified(order, { ...complete, reference: 'other' }), false);
    assert.equal(isGatewayPaymentVerified(order, { ...complete, verified: false }), false);
  });

  it('signs order context including per-movie metadata and rejects tampering or another user', () => {
    const token = createSignedPaymentOrder({
      ...makeOrder('mtn'),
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
});

describe('custom and additional payment gateways', () => {
  it('blocks non-HTTPS and private network SSRF endpoint URLs', () => {
    const badUrls = [
      'http://payments.example.com/init',
      'https://localhost/init',
      'https://127.0.0.1/init',
      'https://169.254.169.254/latest/meta-data',
      'https://10.0.0.5/init',
      'https://192.168.1.1/init',
    ];
    for (const url of badUrls) {
      assert.throws(
        () =>
          sanitizeGatewayDefinitionInput({
            name: 'Unsafe Gateway',
            kind: 'custom',
            customConfig: {
              initializeUrl: url,
              statusUrl: 'https://payments.example.com/status/{reference}',
            },
          }),
        /public https:\/\/ URL/i
      );
    }
  });

  it('sanitizes and resolves preset aliases and custom HTTPS gateways', () => {
    const presetAlias = sanitizeGatewayDefinitionInput({
      name: 'Pesapal Backup',
      kind: 'preset',
      presetProvider: 'pesapal',
    });
    assert.equal(presetAlias.id, 'pesapal-backup');
    assert.equal(presetAlias.kind, 'preset');
    assert.equal(presetAlias.presetProvider, 'pesapal');
    assert.equal(resolveGatewayDefinition('pesapal-backup', [presetAlias])?.name, 'Pesapal Backup');

    const customGateway = sanitizeGatewayDefinitionInput({
      name: 'Yo Uganda API',
      kind: 'custom',
      checkoutMode: 'redirect',
      phoneRequired: false,
      fields: [{ id: 'apiKey', label: 'API Key', type: 'password' }],
      customConfig: {
        initializeUrl: 'https://payments.example.com/v1/checkout',
        statusUrl: 'https://payments.example.com/v1/status/{reference}',
        healthUrl: 'https://payments.example.com/v1/health',
        statusMethod: 'GET',
        authScheme: 'x-api-key',
        credentialField: 'apiKey',
        redirectUrlPath: 'data.checkoutUrl',
        referencePath: 'data.ref',
        statusPath: 'data.state',
        successValues: 'PAID,COMPLETED',
        amountPath: 'data.amount',
        currencyPath: 'data.currency',
      },
    });
    assert.equal(customGateway.id, 'yo-uganda-api');
    assert.equal(customGateway.customConfig?.authScheme, 'x-api-key');
  });

  it('validates credentials, initiates redirect checkout, and verifies custom API payments', async () => {
    const customGateway = sanitizeGatewayDefinitionInput({
      name: 'EastPay UG',
      kind: 'custom',
      checkoutMode: 'redirect',
      phoneRequired: false,
      fields: [{ id: 'apiKey', label: 'API Key', type: 'password' }],
      customConfig: {
        initializeUrl: 'https://api.eastpay.example/v1/init',
        statusUrl: 'https://api.eastpay.example/v1/status/{reference}',
        healthUrl: 'https://api.eastpay.example/v1/ping',
        statusMethod: 'GET',
        authScheme: 'bearer',
        credentialField: 'apiKey',
        redirectUrlPath: 'data.link',
        referencePath: 'data.reference',
        statusPath: 'data.status',
        successValues: 'PAID,SUCCESS',
        amountPath: 'data.amount',
        currencyPath: 'data.currency',
      },
    });

    stubFetch([json({ ok: true })]);
    await assert.doesNotReject(
      testGatewayCredentials(customGateway.id, { apiKey: 'secret-token' }, customGateway)
    );

    stubFetch([
      json({
        data: {
          link: 'https://checkout.eastpay.example/pay/123',
          reference,
        },
      }),
    ]);
    const started = await startGatewayPayment({
      provider: customGateway.id,
      gateway: customGateway,
      credentials: { apiKey: 'secret-token' },
      amountUgx: 4000,
      email: 'member@calmaleng.net',
      displayName: 'Member User',
      reference,
      callbackUrl: 'https://app.example/?payment_gateway=eastpay-ug&payment_order=tok',
      ipnUrl: 'https://app.example/api/pesapal/ipn',
    });
    assert.equal(started.mode, 'redirect');
    assert.equal(started.redirectUrl, 'https://checkout.eastpay.example/pay/123');
    assert.equal(started.providerReference, reference);

    stubFetch([
      json({
        data: {
          status: 'PAID',
          amount: 4000,
          currency: 'UGX',
          reference,
        },
      }),
    ]);
    const queried = await queryGatewayPayment(
      customGateway.id,
      { apiKey: 'secret-token' },
      reference,
      customGateway
    );
    assert.equal(queried.verified, true);
    assert.equal(isGatewayPaymentVerified({ ...makeOrder(customGateway.id), amountUgx: 4000 }, queried), true);
  });

  it('encrypts and decrypts gateway secret envelopes with AES-256-GCM', () => {
    const envelope = encryptGatewaySecretEnvelope('eastpay-ug', { apiKey: 'top-secret-key' });
    assert.equal(envelope.algorithm, 'aes-256-gcm');
    assert.equal(envelope.data.includes('top-secret-key'), false);

    const decrypted = decryptGatewaySecretEnvelope(envelope);
    assert.deepEqual(decrypted, { apiKey: 'top-secret-key' });

    const tampered = { ...envelope, tag: Buffer.from('0000000000000000').toString('base64') };
    assert.equal(decryptGatewaySecretEnvelope(tampered), null);
  });

  it('keeps first-time setup unlocked until validated credentials or Firestore active gateway exist', () => {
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

    const nardopayStore: GatewayCredentialStore = {
      activeGateway: 'nardopay',
      credentials: { nardopay: { apiKey: 'np_live_sample' } },
      validatedAt: { nardopay: '2026-12-05T12:00:00.000Z' },
      gateways: [],
    };
    assert.equal(hasConfiguredGatewayCredentials(nardopayStore), true);
    assert.equal(isInitialGatewaySetupUnlocked(nardopayStore, ''), false);
    assert.equal(isInitialGatewaySetupUnlocked(emptyStore, 'nardopay'), false);
  });
});

