import assert from 'node:assert/strict';
import { after, afterEach, before, describe, it } from 'node:test';
import {
  createSignedPaymentOrder,
  isGatewayPaymentVerified,
  queryGatewayPayment,
  startGatewayPayment,
  testGatewayCredentials,
  verifySignedPaymentOrder,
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
    planId: '1-day',
    planLabel: '1 Day · 4,000 UGX',
    amountUgx: 4000,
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
  });
});

describe('gateway payment initialization', () => {
  it('starts a hosted payment or mobile-money request for each provider', async () => {
    const cases: Array<{ provider: PaymentGatewayId; responses: Response[]; expectedMode: 'redirect' | 'push' }> = [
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
  });
});

describe('gateway payment verification', () => {
  it('checks the provider final status for every gateway', async () => {
    const cases: Array<{ provider: PaymentGatewayId; responses: Response[] }> = [
      { provider: 'pesapal', responses: [json({ token: 'token' }), json({ payment_status_description: 'COMPLETED', status_code: 1, merchant_reference: reference, amount: 4000, currency: 'UGX' })] },
      { provider: 'flutterwave', responses: [json({ status: 'success', data: { status: 'successful', amount: 4000, currency: 'UGX', tx_ref: reference } })] },
      { provider: 'mtn', responses: [json({ access_token: 'token' }), json({ status: 'SUCCESSFUL', amount: '4000', currency: 'UGX', externalId: reference })] },
      { provider: 'airtel', responses: [json({ access_token: 'token' }), json({ data: { transaction: { status: 'TS', amount: 4000, currency: 'UGX', id: reference } } })] },
      { provider: 'relworx', responses: [json({ success: true, request_status: 'SUCCESS', amount: 4000, currency: 'UGX', reference })] },
      { provider: 'pawapay', responses: [json({ depositId: reference, status: 'COMPLETED', amount: '4000', currency: 'UGX' })] },
    ];

    for (const testCase of cases) {
      stubFetch(testCase.responses);
      const result = await queryGatewayPayment(testCase.provider, credentials(testCase.provider), testCase.provider === 'relworx' ? 'provider-ref' : testCase.provider === 'pesapal' ? 'provider-ref' : testCase.provider === 'flutterwave' ? 'tx-id' : testCase.provider === 'pawapay' ? 'deposit-id' : reference);
      assert.equal(result.verified, true, testCase.provider);
      assert.equal(isGatewayPaymentVerified({ ...makeOrder(testCase.provider) }, result), true, testCase.provider);
    }
  });

  it('rejects unverified, wrong-amount, wrong-currency, and mismatched-reference results', () => {
    const order = makeOrder('mtn');
    const complete: GatewayPaymentStatus = { verified: true, status: 'SUCCESSFUL', amount: 4000, currency: 'UGX', reference };
    assert.equal(isGatewayPaymentVerified(order, complete), true);
    assert.equal(isGatewayPaymentVerified(order, { ...complete, amount: 3999 }), false);
    assert.equal(isGatewayPaymentVerified(order, { ...complete, currency: 'KES' }), false);
    assert.equal(isGatewayPaymentVerified(order, { ...complete, reference: 'other' }), false);
    assert.equal(isGatewayPaymentVerified(order, { ...complete, verified: false }), false);
  });

  it('signs order context and rejects tampering or another user', () => {
    const token = createSignedPaymentOrder(makeOrder('mtn'));
    assert.equal(verifySignedPaymentOrder(token, 'user-123').reference, reference);
    assert.throws(() => verifySignedPaymentOrder(token, 'other-user'), /does not belong/i);
    const [payload, signature] = token.split('.');
    assert.throws(() => verifySignedPaymentOrder(`${payload}x.${signature}`, 'user-123'), /Invalid payment order token/i);
  });
});
