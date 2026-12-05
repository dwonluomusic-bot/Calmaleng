import crypto from 'node:crypto';
import { PAYMENT_GATEWAYS, type PaymentGatewayCredentials, type PaymentGatewayId } from './src/data/paymentGateways.ts';

export interface GatewayCredentialStore {
  activeGateway: PaymentGatewayId | null;
  credentials: Partial<Record<PaymentGatewayId, PaymentGatewayCredentials>>;
  validatedAt: Partial<Record<PaymentGatewayId, string>>;
}

export interface SignedPaymentOrder {
  version: 1;
  provider: PaymentGatewayId;
  uid: string;
  planId: string;
  planLabel: string;
  amountUgx: number;
  reference: string;
  providerReference?: string;
  issuedAt: number;
}

export interface GatewayPaymentInput {
  provider: PaymentGatewayId;
  credentials: PaymentGatewayCredentials;
  amountUgx: number;
  email: string;
  displayName: string;
  phone?: string;
  network?: 'mtn' | 'airtel';
  reference: string;
  callbackUrl: string;
  ipnUrl: string;
}

export interface GatewayPaymentStart {
  providerReference: string;
  redirectUrl?: string;
  mode: 'redirect' | 'push';
}

export interface GatewayPaymentStatus {
  verified: boolean;
  status: string;
  amount: number | null;
  currency: string | null;
  reference: string | null;
}

const GATEWAY_ROW_PROVIDER = 'pesapal';
const GATEWAY_AAD = Buffer.from('payment-gateway:pesapal:v1');
const GATEWAY_HKDF_INFO = 'calmaleng-pesapal-credentials-v1';
let cachedPesapalIpn: { url: string; base: string; id: string } | null = null;

const GATEWAY_FIELDS: Record<PaymentGatewayId, string[]> = {
  pesapal: ['consumerKey', 'consumerSecret'],
  flutterwave: ['secretKey'],
  mtn: ['subscriptionKey', 'apiUserId', 'apiKey'],
  airtel: ['clientId', 'clientSecret'],
  relworx: ['accountNo', 'apiKey'],
  pawapay: ['apiToken'],
};

const EPHEMERAL_SIGNING_SECRET = crypto.randomBytes(32);
let inMemoryGatewayStore: GatewayCredentialStore = {
  activeGateway: null,
  credentials: {},
  validatedAt: {},
};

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

function getOrderSigningKey(): Buffer {
  const config = getSupabaseServiceConfig();
  const baseSecret = config ? Buffer.from(config.key) : EPHEMERAL_SIGNING_SECRET;
  return Buffer.from(crypto.hkdfSync('sha256', baseSecret, 'calmaleng-payment-order-v1', 'hmac-sha256', 32));
}

function encryptionKey(): Buffer {
  const config = getSupabaseServiceConfig();
  if (!config) throw new Error('Secure payment credential storage is not configured.');
  return Buffer.from(crypto.hkdfSync('sha256', Buffer.from(config.key), GATEWAY_HKDF_INFO, 'aes-256-gcm', 32));
}

function encryptStore(store: GatewayCredentialStore): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(GATEWAY_AAD);
  const data = Buffer.concat([cipher.update(JSON.stringify(store), 'utf8'), cipher.final()]);
  return JSON.stringify({ version: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') });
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
  const parsed = JSON.parse(plain) as Partial<GatewayCredentialStore> & { consumerKey?: string; consumerSecret?: string };
  if (parsed.credentials && typeof parsed.credentials === 'object') {
    return {
      activeGateway: parsed.activeGateway ?? null,
      credentials: parsed.credentials,
      validatedAt: parsed.validatedAt ?? {},
    };
  }
  if (parsed.consumerKey && parsed.consumerSecret) {
    return {
      activeGateway: null,
      credentials: { pesapal: { consumerKey: parsed.consumerKey, consumerSecret: parsed.consumerSecret, mode: 'live' } },
      validatedAt: {},
    };
  }
  return { activeGateway: null, credentials: {}, validatedAt: {} };
}

export async function readGatewayStore(): Promise<GatewayCredentialStore> {
  const config = getSupabaseServiceConfig();
  if (!config) {
    return {
      activeGateway: inMemoryGatewayStore.activeGateway,
      credentials: { ...inMemoryGatewayStore.credentials },
      validatedAt: { ...inMemoryGatewayStore.validatedAt },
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
  return payload ? decryptStore(payload) : { activeGateway: null, credentials: {}, validatedAt: {} };
}

export async function writeGatewayStore(store: GatewayCredentialStore, updatedBy: string): Promise<void> {
  const config = getSupabaseServiceConfig();
  if (!config) {
    inMemoryGatewayStore = {
      activeGateway: store.activeGateway ?? null,
      credentials: { ...store.credentials },
      validatedAt: { ...store.validatedAt },
    };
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
      encrypted_credentials: encryptStore(store),
      updated_by: updatedBy,
      updated_at: new Date().toISOString(),
    }),
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error('Unable to save gateway credentials securely.');
}

function validateCredentials(provider: PaymentGatewayId, credentials: PaymentGatewayCredentials): void {
  for (const [key, value] of Object.entries(credentials)) {
    if (typeof value !== 'string') throw new Error('Credential values must be text.');
    if (value.length > 2048) throw new Error(`Credential field ${key} is too long.`);
  }
  const missing = GATEWAY_FIELDS[provider].filter((field) => !credentials[field]?.trim());
  if (missing.length) throw new Error('Complete every required credential field.');
  if (credentials.mode && !['live', 'sandbox'].includes(credentials.mode)) {
    throw new Error('Choose either live or sandbox mode.');
  }
}

function safeCheckoutRedirect(provider: PaymentGatewayId, rawUrl: unknown): string {
  if (typeof rawUrl !== 'string') throw new Error(`${provider} did not return a checkout URL.`);
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`${provider} returned an invalid checkout URL.`);
  }
  const host = parsed.hostname.toLowerCase();
  const allowed = provider === 'pesapal'
    ? host === 'pesapal.com' || host.endsWith('.pesapal.com')
    : provider === 'flutterwave' && (host === 'flutterwave.com' || host.endsWith('.flutterwave.com'));
  if (parsed.protocol !== 'https:' || !allowed || parsed.username || parsed.password) {
    throw new Error(`${provider} returned an unsafe checkout URL.`);
  }
  return parsed.toString();
}

function gatewayBase(provider: PaymentGatewayId, mode: string | undefined): string {
  const sandbox = mode === 'sandbox';
  if (provider === 'pesapal') return sandbox ? 'https://cybqa.pesapal.com/pesapalv3' : 'https://pay.pesapal.com/v3';
  if (provider === 'flutterwave') return 'https://api.flutterwave.com';
  if (provider === 'mtn') return sandbox ? 'https://sandbox.momodeveloper.mtn.com' : 'https://proxy.momoapi.mtn.com';
  if (provider === 'airtel') return sandbox ? 'https://openapiuat.airtel.africa' : 'https://openapi.airtel.africa';
  if (provider === 'pawapay') return sandbox ? 'https://api.sandbox.pawapay.io' : 'https://api.pawapay.io';
  return 'https://payments.relworx.com';
}

async function jsonRequest(url: string, init: RequestInit): Promise<{ response: Response; data: Record<string, any> }> {
  const response = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(12000) });
  const text = await response.text();
  let data: Record<string, any> = {};
  try { data = JSON.parse(text) as Record<string, any>; } catch { /* response may be empty */ }
  return { response, data };
}

function providerError(provider: PaymentGatewayId, status: number, data: Record<string, any>): Error {
  const code = data.error?.code || data.code || data.error_code;
  if (provider === 'pesapal' && code === 'invalid_consumer_key_or_secret_provided') {
    return new Error('Pesapal rejected the consumer key or secret. Confirm both keys belong to the selected live or sandbox account.');
  }
  const message = data.error?.message || data.message || data.error_description;
  return new Error(message ? `${provider} request failed: ${String(message).slice(0, 180)}` : `${provider} request failed (HTTP ${status}${code ? `; ${code}` : ''}).`);
}

async function airtelAccessToken(credentials: PaymentGatewayCredentials): Promise<string> {
  const base = gatewayBase('airtel', credentials.mode);
  const { response, data } = await jsonRequest(`${base}/auth/oauth2/token`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: credentials.clientId, client_secret: credentials.clientSecret, grant_type: 'client_credentials' }),
  });
  if (!response.ok || !data.access_token) throw providerError('airtel', response.status, data);
  return String(data.access_token);
}

async function mtnAccessToken(credentials: PaymentGatewayCredentials): Promise<string> {
  const base = gatewayBase('mtn', credentials.mode);
  const basic = Buffer.from(`${credentials.apiUserId}:${credentials.apiKey}`).toString('base64');
  const { response, data } = await jsonRequest(`${base}/collection/token/`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Ocp-Apim-Subscription-Key': credentials.subscriptionKey,
      'X-Target-Environment': credentials.mode === 'sandbox' ? 'sandbox' : 'mtnuganda',
    },
  });
  if (!response.ok || !data.access_token) throw providerError('mtn', response.status, data);
  return String(data.access_token);
}

async function pesapalAccessToken(credentials: PaymentGatewayCredentials): Promise<string> {
  const base = gatewayBase('pesapal', credentials.mode);
  const { response, data } = await jsonRequest(`${base}/api/Auth/RequestToken`, {
    method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ consumer_key: credentials.consumerKey, consumer_secret: credentials.consumerSecret }),
  });
  if (!response.ok || !data.token) throw providerError('pesapal', response.status, data);
  return String(data.token);
}

export async function testGatewayCredentials(provider: PaymentGatewayId, credentials: PaymentGatewayCredentials): Promise<void> {
  validateCredentials(provider, credentials);
  if (provider === 'pesapal') {
    await pesapalAccessToken(credentials);
    return;
  }
  if (provider === 'mtn') {
    await mtnAccessToken(credentials);
    return;
  }
  if (provider === 'airtel') {
    await airtelAccessToken(credentials);
    return;
  }
  if (provider === 'flutterwave') {
    const base = gatewayBase(provider, credentials.mode);
    const { response, data } = await jsonRequest(`${base}/v3/balances/UGX`, {
      headers: { Authorization: `Bearer ${credentials.secretKey}`, Accept: 'application/json' },
    });
    if (!response.ok || data.status !== 'success') throw providerError(provider, response.status, data);
    return;
  }
  if (provider === 'pawapay') {
    const base = gatewayBase(provider, credentials.mode);
    const { response, data } = await jsonRequest(`${base}/v2/wallet-balances`, {
      headers: { Authorization: `Bearer ${credentials.apiToken}`, Accept: 'application/json' },
    });
    if (!response.ok) throw providerError(provider, response.status, data);
    return;
  }
  const base = gatewayBase(provider, credentials.mode);
  const probeRef = `credential-check-${crypto.randomUUID()}`;
  const url = new URL('/api/mobile-money/check-request-status', base);
  url.searchParams.set('internal_reference', probeRef);
  url.searchParams.set('account_no', credentials.accountNo);
  const { response, data } = await jsonRequest(url.toString(), {
    headers: { Authorization: `Bearer ${credentials.apiKey}`, Accept: 'application/json' },
  });
  if (response.status === 401 || response.status === 403) throw providerError(provider, response.status, data);
}

function mobileMsisdn(raw?: string): string {
  const digits = (raw || '').replace(/[^0-9]/g, '');
  const normalized = digits.startsWith('256') ? digits : digits.startsWith('0') ? `256${digits.slice(1)}` : `256${digits}`;
  if (!/^256[0-9]{9}$/.test(normalized)) throw new Error('Enter a valid Uganda mobile number, such as 0772 123 456.');
  return normalized;
}

function airtelLocalMsisdn(msisdn: string): string {
  return msisdn.slice(3);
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

export async function startGatewayPayment(input: GatewayPaymentInput): Promise<GatewayPaymentStart> {
  const { provider, credentials, amountUgx, email, displayName, phone, reference, callbackUrl, ipnUrl } = input;
  const amount = String(amountUgx);
  const mode = credentials.mode;

  if (provider === 'pesapal') {
    const base = gatewayBase(provider, mode);
    const token = await pesapalAccessToken(credentials);
    const notificationId = await registerPesapalIpn(token, ipnUrl, base);
    const names = displayName.trim().split(/\s+/);
    const { response, data } = await jsonRequest(`${base}/api/Transactions/SubmitOrderRequest`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: reference, currency: 'UGX', amount: amountUgx, description: `Calmaleng ${amountUgx} UGX pass`, callback_url: callbackUrl, notification_id: notificationId,
        billing_address: { email_address: email, country_code: 'UG', first_name: names[0] || 'Member', last_name: names.slice(1).join(' ') || 'User', city: 'Kampala' },
      }),
    });
    if (!response.ok || !data.order_tracking_id || !data.redirect_url) throw providerError(provider, response.status, data);
    return { providerReference: String(data.order_tracking_id), redirectUrl: safeCheckoutRedirect(provider, data.redirect_url), mode: 'redirect' };
  }

  if (provider === 'flutterwave') {
    const base = gatewayBase(provider, mode);
    const { response, data } = await jsonRequest(`${base}/v3/payments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${credentials.secretKey}`, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ tx_ref: reference, amount, currency: 'UGX', redirect_url: callbackUrl, customer: { email }, payment_options: 'mobilemoneyuganda' }),
    });
    if (!response.ok || data.status !== 'success' || !data.data?.link) throw providerError(provider, response.status, data);
    return { providerReference: reference, redirectUrl: safeCheckoutRedirect(provider, data.data.link), mode: 'redirect' };
  }

  const msisdn = mobileMsisdn(phone);
  if (provider === 'mtn') {
    const base = gatewayBase(provider, mode);
    const accessToken = await mtnAccessToken(credentials);
    const referenceId = crypto.randomUUID();
    const { response, data } = await jsonRequest(`${base}/collection/v1_0/requesttopay`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`, 'Ocp-Apim-Subscription-Key': credentials.subscriptionKey,
        'X-Target-Environment': mode === 'sandbox' ? 'sandbox' : 'mtnuganda',         'X-Reference-Id': referenceId,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ amount, currency: 'UGX', externalId: reference, payer: { partyIdType: 'MSISDN', partyId: msisdn }, payerMessage: 'Calmaleng access pass', payeeNote: 'Calmaleng access pass' }),
    });
    if (response.status !== 202 && !response.ok) throw providerError(provider, response.status, data);
    return { providerReference: referenceId, mode: 'push' };
  }

  if (provider === 'airtel') {
    const base = gatewayBase(provider, mode);
    const accessToken = await airtelAccessToken(credentials);
    const transactionId = reference;
    const { response, data } = await jsonRequest(`${base}/merchant/v1/payments/`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'X-Country': 'UG', 'X-Currency': 'UGX', Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reference,
        subscriber: { country: 'UG', currency: 'UGX', msisdn: airtelLocalMsisdn(msisdn) },
        transaction: { amount: amountUgx, country: 'UG', currency: 'UGX', id: transactionId },
      }),
    });
    if (!response.ok || data.status?.success === false) throw providerError(provider, response.status, data);
    return { providerReference: transactionId, mode: 'push' };
  }

  if (provider === 'relworx') {
    const base = gatewayBase(provider, mode);
    const { response, data } = await jsonRequest(`${base}/api/mobile-money/request-payment`, {
      method: 'POST', headers: { Authorization: `Bearer ${credentials.apiKey}`, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ account_no: credentials.accountNo, reference, msisdn, currency: 'UGX', amount: amountUgx }),
    });
    const providerReference = data.internal_reference || data.internalReference;
    if (!response.ok || !providerReference) throw providerError(provider, response.status, data);
    return { providerReference: String(providerReference), mode: 'push' };
  }

  const base = gatewayBase(provider, mode);
  if (input.network !== 'mtn' && input.network !== 'airtel') throw new Error('Choose MTN MoMo or Airtel Money for PawaPay.');
  const depositId = reference;
  const providerCode = input.network === 'mtn' ? 'MTN_MOMO_UGA' : 'AIRTEL_OAPI_UGA';
  const { response, data } = await jsonRequest(`${base}/v2/deposits`, {
    method: 'POST', headers: { Authorization: `Bearer ${credentials.apiToken}`, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ depositId, amount, currency: 'UGX', payer: { type: 'MMO', accountDetails: { phoneNumber: msisdn, provider: providerCode } } }),
  });
  if (!response.ok) throw providerError(provider, response.status, data);
  return { providerReference: depositId, mode: 'push' };
}

function normalizedStatus(provider: PaymentGatewayId, data: Record<string, any>): GatewayPaymentStatus {
  if (provider === 'flutterwave') {
    const result = data.data || {};
    return { verified: result.status === 'successful', status: String(result.status || 'PENDING').toUpperCase(), amount: Number.isFinite(Number(result.amount)) ? Number(result.amount) : null, currency: result.currency || null, reference: result.tx_ref || null };
  }
  if (provider === 'mtn') {
    return { verified: data.status === 'SUCCESSFUL', status: String(data.status || 'PENDING').toUpperCase(), amount: Number.isFinite(Number(data.amount)) ? Number(data.amount) : null, currency: data.currency || null, reference: data.externalId || null };
  }
  if (provider === 'airtel') {
    const txn = data.data?.transaction || data.transaction || {};
    return { verified: txn.status === 'TS', status: String(txn.status || 'TIP').toUpperCase(), amount: Number.isFinite(Number(txn.amount)) ? Number(txn.amount) : null, currency: txn.currency || 'UGX', reference: txn.id || txn.reference || null };
  }
  if (provider === 'relworx') {
    const status = String(data.request_status || data.status || '').toUpperCase();
    const verified = Boolean(data.success) && ['SUCCESS', 'SUCCESSFUL', 'COMPLETED'].includes(status);
    return { verified, status: status || 'PENDING', amount: Number.isFinite(Number(data.amount)) ? Number(data.amount) : null, currency: data.currency || null, reference: data.reference || data.customer_reference || null };
  }
  if (provider === 'pawapay') {
    const record = data.data || data;
    const status = String(record.status || '').toUpperCase();
    return { verified: status === 'COMPLETED', status: status || 'PENDING', amount: Number.isFinite(Number(record.amount)) ? Number(record.amount) : null, currency: record.currency || null, reference: record.depositId || record.deposit_id || null };
  }
  const description = String(data.payment_status_description || '').toUpperCase();
  return { verified: data.status_code === 1 || description === 'COMPLETED', status: description || 'PENDING', amount: Number.isFinite(Number(data.amount)) ? Number(data.amount) : null, currency: data.currency || null, reference: data.merchant_reference || null };
}

export async function queryGatewayPayment(provider: PaymentGatewayId, credentials: PaymentGatewayCredentials, providerReference: string): Promise<GatewayPaymentStatus> {
  let response: Response;
  let data: Record<string, any>;
  if (provider === 'pesapal') {
    const base = gatewayBase(provider, credentials.mode);
    const token = await pesapalAccessToken(credentials);
    ({ response, data } = await jsonRequest(`${base}/api/Transactions/GetTransactionStatus?orderTrackingId=${encodeURIComponent(providerReference)}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }));
  } else if (provider === 'flutterwave') {
    const base = gatewayBase(provider, credentials.mode);
    ({ response, data } = await jsonRequest(`${base}/v3/transactions/${encodeURIComponent(providerReference)}/verify`, { headers: { Authorization: `Bearer ${credentials.secretKey}`, Accept: 'application/json' } }));
  } else if (provider === 'mtn') {
    const base = gatewayBase(provider, credentials.mode);
    const token = await mtnAccessToken(credentials);
    ({ response, data } = await jsonRequest(`${base}/collection/v1_0/requesttopay/${encodeURIComponent(providerReference)}`, { headers: { Authorization: `Bearer ${token}`, 'Ocp-Apim-Subscription-Key': credentials.subscriptionKey, 'X-Target-Environment': credentials.mode === 'sandbox' ? 'sandbox' : 'mtnuganda' } }));
  } else if (provider === 'airtel') {
    const base = gatewayBase(provider, credentials.mode);
    const token = await airtelAccessToken(credentials);
    ({ response, data } = await jsonRequest(`${base}/standard/v1/payments/${encodeURIComponent(providerReference)}`, { headers: { Authorization: `Bearer ${token}`, 'X-Country': 'UG', 'X-Currency': 'UGX', Accept: 'application/json' } }));
  } else if (provider === 'relworx') {
    const url = new URL('/api/mobile-money/check-request-status', gatewayBase(provider, credentials.mode));
    url.searchParams.set('internal_reference', providerReference);
    url.searchParams.set('account_no', credentials.accountNo);
    ({ response, data } = await jsonRequest(url.toString(), { headers: { Authorization: `Bearer ${credentials.apiKey}`, Accept: 'application/json' } }));
  } else {
    const base = gatewayBase(provider, credentials.mode);
    ({ response, data } = await jsonRequest(`${base}/v2/deposits/${encodeURIComponent(providerReference)}`, { headers: { Authorization: `Bearer ${credentials.apiToken}`, Accept: 'application/json' } }));
  }
  if (!response.ok) {
    if ([404, 409].includes(response.status)) return { verified: false, status: 'PENDING', amount: null, currency: null, reference: null };
    throw providerError(provider, response.status, data);
  }
  return normalizedStatus(provider, data);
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
  try { received = Buffer.from(signature, 'base64url'); } catch { throw new Error('Invalid payment order token.'); }
  if (received.length !== expected.length || !crypto.timingSafeEqual(received, expected)) throw new Error('Invalid payment order token.');
  let order: SignedPaymentOrder;
  try { order = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as SignedPaymentOrder; } catch { throw new Error('Invalid payment order token.'); }
  if (order.version !== 1 || order.uid !== uid || !PAYMENT_GATEWAYS.some((gateway) => gateway.id === order.provider) || !Number.isInteger(order.amountUgx) || order.amountUgx < 100 || Date.now() - order.issuedAt > 3 * 24 * 60 * 60 * 1000) {
    throw new Error('Payment order is expired or does not belong to this account.');
  }
  return order;
}

export function isGatewayPaymentVerified(order: SignedPaymentOrder, status: GatewayPaymentStatus): boolean {
  return status.verified && status.amount === order.amountUgx && status.currency?.toUpperCase() === 'UGX' && status.reference === order.reference;
}
