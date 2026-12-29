import { auth } from '../firebase';
import { getApiAuthHeaders, getCurrentNeonUser } from './neonAuth';
import type { User } from 'firebase/auth';
import type {
  ActivePaymentGateway,
  PaymentGatewayCredentials,
  PaymentGatewayDefinition,
  PaymentGatewayId,
  PaymentGatewayStatus,
} from '../data/paymentGateways';
import type { PlanAccessType, UgandaPlanId } from './firestoreService';

export interface PaymentGatewayAdminStatus extends PaymentGatewayStatus {
  validatedAt: Partial<Record<PaymentGatewayId, string>>;
  gateways: PaymentGatewayDefinition[];
}

export interface GatewayTestResult {
  valid: boolean;
  initialSetup?: boolean;
  usedSaved?: boolean;
  latencyMs?: number;
  credentialSource?: 'admin' | 'environment' | 'none';
}

export interface PaymentGatewaySetupState {
  unlocked: boolean;
  hasConfiguredGateway: boolean;
  activeGateway: PaymentGatewayId | null;
  gateways: PaymentGatewayDefinition[];
}

export type CheckoutPlanId = UgandaPlanId | 'custom-amount';

export interface ClientSplitPaymentProgress {
  currentPart: number;
  totalParts: number;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  trancheAmount: number;
  maxTrancheAmount: number;
  completedPaymentIds: string[];
}

export interface GatewayPaymentStart {
  provider: PaymentGatewayId;
  providerName: string;
  mode: 'redirect' | 'push';
  redirectUrl: string | null;
  providerReference: string;
  orderToken: string;
  planId: CheckoutPlanId;
  planLabel: string;
  accessType?: PlanAccessType;
  durationMinutes?: number;
  amountUgx: number;
  totalAmount?: number;
  currency?: string;
  isSplitPayment?: boolean;
  splitToken?: string | null;
  splitProgress?: ClientSplitPaymentProgress | null;
  movieId?: string | null;
  movieTitle?: string | null;
}

export interface GatewayPaymentStatus {
  verified: boolean;
  status: string;
  reason?: string | null;
  amount: number | null;
  trancheAmount?: number | null;
  requestedAmount?: number | null;
  totalAmount?: number | null;
  currency: string | null;
  planId: CheckoutPlanId | null;
  planLabel: string | null;
  accessType?: PlanAccessType | null;
  durationMinutes?: number | null;
  paymentId: string | null;
  completedPaymentIds?: string[];
  isSplitPayment?: boolean;
  splitComplete?: boolean;
  nextSplitToken?: string | null;
  splitProgress?: ClientSplitPaymentProgress | null;
  movieId?: string | null;
  movieTitle?: string | null;
  payerPhone?: string | null;
}

async function getCurrentUser(): Promise<User | null> {
  await auth.authStateReady();
  return auth.currentUser;
}

async function fetchWithAuthRetry(
  url: string,
  init: Omit<RequestInit, 'headers'> & { headers?: Record<string, string> },
  unauthenticatedMessage: string
): Promise<Response> {
  const fbUser = await getCurrentUser();
  const neonUser = getCurrentNeonUser();
  if (!fbUser && !neonUser) throw new Error(unauthenticatedMessage);
  const send = async (forceRefresh: boolean) => {
    const authHeaders = await getApiAuthHeaders(forceRefresh);
    return fetch(url, {
      ...init,
      headers: {
        ...(init.headers || {}),
        ...authHeaders,
      },
    });
  };
  const first = await send(false);
  if (first.status !== 401) return first;
  return send(true);
}

async function fetchWithOptionalAuth(
  url: string,
  init: Omit<RequestInit, 'headers'> & { headers?: Record<string, string> }
): Promise<Response> {
  const fbUser = await getCurrentUser();
  const neonUser = getCurrentNeonUser();
  if (!fbUser && !neonUser) {
    return fetch(url, {
      ...init,
      headers: { ...(init.headers || {}) },
    });
  }
  const send = async (forceRefresh: boolean) => {
    const authHeaders = await getApiAuthHeaders(forceRefresh);
    return fetch(url, {
      ...init,
      headers: {
        ...(init.headers || {}),
        ...authHeaders,
      },
    });
  };
  const first = await send(false);
  if (first.status !== 401) return first;
  return send(true);
}

export class PaymentApiError extends Error {
  status: number;
  retryAfterSec?: number;

  constructor(message: string, status: number, retryAfterSec?: number) {
    super(message);
    this.name = 'PaymentApiError';
    this.status = status;
    this.retryAfterSec = retryAfterSec;
  }
}

async function readJson<T>(response: Response, fallback: string): Promise<T> {
  const rawText = await response.text().catch(() => '');
  let data: (T & { error?: string; message?: string }) | null = null;
  if (rawText.trim()) {
    try {
      const parsed = JSON.parse(rawText) as unknown;
      if (parsed && typeof parsed === 'object') {
        data = parsed as T & { error?: string; message?: string };
      }
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const rawRetry = response.headers.get('Retry-After');
    const parsedRetry = rawRetry ? Number.parseInt(rawRetry, 10) : NaN;
    const apiMsg =
      data && typeof data.error === 'string' && data.error.trim()
        ? data.error.trim()
        : data && typeof data.message === 'string' && data.message.trim()
        ? data.message.trim()
        : '';
    const trimmedRaw = rawText.trim();
    const isHtml = /^<!doctype|^<html|<body|<head/i.test(trimmedRaw);
    const plainHint =
      !apiMsg && trimmedRaw && !isHtml
        ? trimmedRaw.replace(/\s+/g, ' ').slice(0, 120)
        : '';
    const message =
      apiMsg ||
      (plainHint
        ? `${fallback} (HTTP ${response.status}: ${plainHint})`
        : `${fallback} (HTTP ${response.status})`);
    throw new PaymentApiError(
      message,
      response.status,
      Number.isFinite(parsedRetry) && parsedRetry > 0 ? parsedRetry : undefined
    );
  }
  if (!data || typeof data !== 'object') {
    throw new PaymentApiError(`${fallback} (Invalid server response)`, response.status);
  }
  return data;
}

export async function fetchPaymentGatewayAdminStatus(): Promise<PaymentGatewayAdminStatus> {
  const response = await fetchWithAuthRetry(
    '/api/admin/payment-gateways',
    {},
    'Log in as an admin to manage payment gateways.'
  );
  return readJson<PaymentGatewayAdminStatus>(response, 'Unable to load gateway settings.');
}

export async function fetchPaymentGatewaySetupState(): Promise<PaymentGatewaySetupState> {
  const response = await fetch('/api/payments/gateway-setup-state', { cache: 'no-store' });
  return readJson<PaymentGatewaySetupState>(
    response,
    'Unable to check payment gateway setup state.'
  );
}

export async function testPaymentGatewayCredentials(
  provider: PaymentGatewayId,
  credentials: PaymentGatewayCredentials
): Promise<GatewayTestResult> {
  const user = await getCurrentUser();
  const endpoint = user
    ? '/api/admin/payment-gateways/test'
    : '/api/payments/gateway-setup/test';
  const response = await fetchWithOptionalAuth(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider, credentials }),
  });
  return readJson<GatewayTestResult>(response, 'Unable to validate gateway credentials.');
}

export async function testSavedPaymentGatewayCredentials(
  provider: PaymentGatewayId
): Promise<GatewayTestResult> {
  const response = await fetchWithAuthRetry(
    '/api/admin/payment-gateways/test',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider, useSaved: true }),
    },
    'Log in as an admin to test saved payment gateways.'
  );
  return readJson<GatewayTestResult>(response, 'Unable to validate saved gateway credentials.');
}

export async function savePaymentGatewayCredentials(
  provider: PaymentGatewayId,
  credentials: PaymentGatewayCredentials,
  options?: { activate?: boolean; mergeExisting?: boolean }
): Promise<{
  saved: boolean;
  configured: boolean;
  validatedAt: string;
  activeGateway?: PaymentGatewayId | null;
  autoActivated?: boolean;
  unlocked?: boolean;
  warning?: string;
}> {
  const user = await getCurrentUser();
  const endpoint = user
    ? `/api/admin/payment-gateways/${encodeURIComponent(provider)}/credentials`
    : `/api/payments/gateway-setup/${encodeURIComponent(provider)}/credentials`;
  const response = await fetchWithOptionalAuth(endpoint, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      credentials,
      ...(options?.activate ? { activate: true } : {}),
      ...(options?.mergeExisting ? { mergeExisting: true } : {}),
    }),
  });
  return readJson(response, 'Unable to save gateway credentials.');
}

export async function activatePaymentGateway(provider: PaymentGatewayId): Promise<void> {
  const response = await fetchWithAuthRetry(
    '/api/admin/payment-gateways/active',
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider }),
    },
    'Log in as an admin to manage payment gateways.'
  );
  await readJson(response, 'Unable to activate payment gateway.');
}

export async function disconnectPaymentGatewayCredentials(
  provider: PaymentGatewayId
): Promise<void> {
  const response = await fetchWithAuthRetry(
    `/api/admin/payment-gateways/${encodeURIComponent(provider)}/credentials`,
    {
      method: 'DELETE',
    },
    'Log in as an admin to manage payment gateways.'
  );
  await readJson(response, 'Unable to disconnect payment gateway credentials.');
}

export async function createCustomPaymentGateway(payload: {
  id?: string;
  name: string;
  description?: string;
  checkoutMode: 'redirect' | 'push';
  phoneRequired: boolean;
  networks: 'none' | 'mtn-airtel';
  fields: PaymentGatewayDefinition['fields'];
  customConfig: NonNullable<PaymentGatewayDefinition['customConfig']>;
}): Promise<{ gateway: PaymentGatewayDefinition; gateways: PaymentGatewayDefinition[] }> {
  const response = await fetchWithAuthRetry(
    '/api/admin/payment-gateways',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    'Log in as an admin to add a payment gateway.'
  );
  return readJson<{ gateway: PaymentGatewayDefinition; gateways: PaymentGatewayDefinition[] }>(
    response,
    'Unable to add payment gateway.'
  );
}

export async function deleteCustomPaymentGateway(
  provider: PaymentGatewayId
): Promise<{ deleted: boolean; id: string; activeGateway: PaymentGatewayId | null }> {
  const response = await fetchWithAuthRetry(
    `/api/admin/payment-gateways/${encodeURIComponent(provider)}`,
    {
      method: 'DELETE',
    },
    'Log in as an admin to remove a payment gateway.'
  );
  return readJson<{ deleted: boolean; id: string; activeGateway: PaymentGatewayId | null }>(
    response,
    'Unable to remove payment gateway.'
  );
}

export async function fetchActivePaymentGateway(): Promise<ActivePaymentGateway | null> {
  const response = await fetch('/api/payments/config', { cache: 'no-store' });
  const data = await readJson<{ gateway?: ActivePaymentGateway | null }>(
    response,
    'Payment settings are unavailable.'
  );
  if (!Object.prototype.hasOwnProperty.call(data, 'gateway')) {
    throw new Error('Payment settings are unavailable.');
  }
  return data.gateway ?? null;
}

export async function startPaymentGatewayCheckout(
  planId: CheckoutPlanId,
  details: {
    phone?: string;
    network?: string;
    movieId?: string;
    movieTitle?: string;
    customAmount?: number;
    currency?: string;
    note?: string;
    splitToken?: string;
  }
): Promise<GatewayPaymentStart> {
  const response = await fetchWithAuthRetry(
    '/api/payments/initialize',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ planId, ...details }),
    },
    'Please log in before starting a payment.'
  );
  return readJson<GatewayPaymentStart>(response, 'Unable to start payment.');
}

export async function verifyPaymentGatewayCheckout(
  orderToken: string,
  providerReference?: string,
  splitToken?: string
): Promise<GatewayPaymentStatus> {
  const response = await fetchWithAuthRetry(
    '/api/payments/status',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orderToken,
        providerReference,
        ...(splitToken ? { splitToken } : {}),
      }),
    },
    'Log in to verify this payment.'
  );
  return readJson<GatewayPaymentStatus>(response, 'Unable to verify payment status.');
}

export interface PendingPaymentState {
  token: string;
  providerReference?: string;
  phone?: string;
  redirectUrl?: string;
  movieId?: string;
  movieTitle?: string;
  planId?: CheckoutPlanId;
  splitToken?: string;
  uid?: string;
  createdAtMs: number;
}

const PENDING_PAYMENT_SESSION_KEY = 'calmaleng-pending-payment';
const PENDING_PAYMENT_TTL_MS = 30 * 60 * 1000;

function getPendingPaymentLocalKey(uid: string): string {
  return `calmaleng-pending-payment-v1:${uid}`;
}

export function savePendingPaymentState(
  state: Omit<PendingPaymentState, 'createdAtMs'> & { createdAtMs?: number }
): void {
  if (typeof window === 'undefined') return;
  const payload: PendingPaymentState = {
    token: state.token,
    ...(state.providerReference ? { providerReference: state.providerReference } : {}),
    ...(state.phone ? { phone: state.phone } : {}),
    ...(state.redirectUrl ? { redirectUrl: state.redirectUrl } : {}),
    ...(state.movieId ? { movieId: state.movieId } : {}),
    ...(state.movieTitle ? { movieTitle: state.movieTitle } : {}),
    ...(state.planId ? { planId: state.planId } : {}),
    ...(state.splitToken ? { splitToken: state.splitToken } : {}),
    ...(state.uid ? { uid: state.uid } : {}),
    createdAtMs: state.createdAtMs ?? Date.now(),
  };
  const serialized = JSON.stringify(payload);
  try {
    window.sessionStorage.setItem(PENDING_PAYMENT_SESSION_KEY, serialized);
  } catch {
    // Ignore storage quota errors
  }
  if (payload.uid) {
    try {
      window.localStorage.setItem(getPendingPaymentLocalKey(payload.uid), serialized);
    } catch {
      // Ignore storage quota errors
    }
  }
}

export function readPendingPaymentState(uid: string): PendingPaymentState | null {
  if (typeof window === 'undefined' || !uid) return null;
  const now = Date.now();
  const candidates: (string | null)[] = [];
  try {
    candidates.push(window.sessionStorage.getItem(PENDING_PAYMENT_SESSION_KEY));
  } catch {
    // Ignore storage errors
  }
  try {
    candidates.push(window.localStorage.getItem(getPendingPaymentLocalKey(uid)));
  } catch {
    // Ignore storage errors
  }
  for (const raw of candidates) {
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as Partial<PendingPaymentState>;
      if (!parsed || typeof parsed.token !== 'string' || !parsed.token.trim()) continue;
      if (parsed.uid && parsed.uid !== uid) continue;
      const createdAtMs =
        typeof parsed.createdAtMs === 'number' && Number.isFinite(parsed.createdAtMs)
          ? parsed.createdAtMs
          : now;
      if (now - createdAtMs > PENDING_PAYMENT_TTL_MS) {
        clearPendingPaymentState(uid);
        return null;
      }
      return {
        token: parsed.token.trim(),
        ...(typeof parsed.providerReference === 'string' && parsed.providerReference.trim()
          ? { providerReference: parsed.providerReference.trim() }
          : {}),
        ...(typeof parsed.phone === 'string' ? { phone: parsed.phone } : {}),
        ...(typeof parsed.redirectUrl === 'string' && parsed.redirectUrl.trim()
          ? { redirectUrl: parsed.redirectUrl.trim() }
          : {}),
        ...(typeof parsed.movieId === 'string' && parsed.movieId.trim()
          ? { movieId: parsed.movieId.trim() }
          : {}),
        ...(typeof parsed.movieTitle === 'string' && parsed.movieTitle.trim()
          ? { movieTitle: parsed.movieTitle.trim() }
          : {}),
        ...(typeof parsed.planId === 'string' && parsed.planId.trim()
          ? { planId: parsed.planId.trim() }
          : {}),
        ...(typeof parsed.splitToken === 'string' && parsed.splitToken.trim()
          ? { splitToken: parsed.splitToken.trim() }
          : {}),
        uid: parsed.uid || uid,
        createdAtMs,
      };
    } catch {
      // Ignore malformed JSON
    }
  }
  return null;
}

export function clearPendingPaymentState(uid?: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(PENDING_PAYMENT_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
  if (uid) {
    try {
      window.localStorage.removeItem(getPendingPaymentLocalKey(uid));
    } catch {
      // Ignore storage errors
    }
  }
}

export interface PesajetWebhookDiagEntry {
  receivedAtMs: number;
  accepted: boolean;
  httpStatus: number;
  eventType: string;
  status: string;
  maskedRef: string;
  reason: string;
}

export interface PesajetDiagnostics {
  activeGateway: string | null;
  credentialSource: 'admin' | 'environment' | 'none';
  mode: 'live' | 'sandbox';
  hasPublicKey: boolean;
  hasSecretKey: boolean;
  hasWebhookSecret: boolean;
  disbursementReady: boolean;
  resolvedBaseUrl: string;
  baseUrlError: string | null;
  webhookUrl: string;
  cachedEventsCount: number;
  recentWebhooks: PesajetWebhookDiagEntry[];
}

export async function fetchPesajetDiagnostics(): Promise<PesajetDiagnostics> {
  const response = await fetchWithAuthRetry(
    '/api/admin/pesajet/diagnostics',
    { method: 'GET', cache: 'no-store' },
    'Owner sign-in is required to view PesaJet diagnostics.'
  );
  return readJson<PesajetDiagnostics>(response, 'Unable to load PesaJet diagnostics.');
}
