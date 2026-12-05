import { auth } from '../firebase';
import type { User } from 'firebase/auth';
import type {
  ActivePaymentGateway,
  PaymentGatewayCredentials,
  PaymentGatewayId,
  PaymentGatewayStatus,
} from '../data/paymentGateways';
import type { UgandaPlanId } from './firestoreService';

export interface PaymentGatewayAdminStatus extends PaymentGatewayStatus {
  validatedAt: Partial<Record<PaymentGatewayId, string>>;
}

export interface GatewayPaymentStart {
  provider: PaymentGatewayId;
  providerName: string;
  mode: 'redirect' | 'push';
  redirectUrl: string | null;
  providerReference: string;
  orderToken: string;
  planId: UgandaPlanId;
  planLabel: string;
  amountUgx: number;
}

export interface GatewayPaymentStatus {
  verified: boolean;
  status: string;
  amount: number | null;
  currency: string | null;
  planId: UgandaPlanId | null;
  planLabel: string | null;
  paymentId: string | null;
}

async function getCurrentUser(): Promise<User | null> {
  const user = auth.currentUser;
  if (user) return user;
  return new Promise((resolve) => {
    const unsubscribe = auth.onAuthStateChanged((u) => {
      unsubscribe();
      resolve(u);
    });
    setTimeout(() => {
      unsubscribe();
      resolve(null);
    }, 1500);
  });
}

async function adminHeaders(): Promise<HeadersInit> {
  const user = await getCurrentUser();
  if (!user) throw new Error('Sign in as an admin to manage payment gateways.');
  return { Authorization: `Bearer ${await user.getIdToken()}` };
}

async function readJson<T>(response: Response, fallback: string): Promise<T> {
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || fallback);
  return data;
}

export async function fetchPaymentGatewayAdminStatus(): Promise<PaymentGatewayAdminStatus> {
  const response = await fetch('/api/admin/payment-gateways', { headers: await adminHeaders() });
  return readJson<PaymentGatewayAdminStatus>(response, 'Unable to load gateway settings.');
}

export async function savePaymentGatewayCredentials(
  provider: PaymentGatewayId,
  credentials: PaymentGatewayCredentials
): Promise<{ saved: boolean; configured: boolean; validatedAt: string }> {
  const response = await fetch(`/api/admin/payment-gateways/${provider}/credentials`, {
    method: 'PUT',
    headers: { ...(await adminHeaders()), 'Content-Type': 'application/json' },
    body: JSON.stringify({ credentials }),
  });
  return readJson(response, 'Unable to save gateway credentials.');
}

export async function activatePaymentGateway(provider: PaymentGatewayId): Promise<void> {
  const response = await fetch('/api/admin/payment-gateways/active', {
    method: 'PUT',
    headers: { ...(await adminHeaders()), 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider }),
  });
  await readJson(response, 'Unable to activate payment gateway.');
}

export async function fetchActivePaymentGateway(): Promise<ActivePaymentGateway | null> {
  const response = await fetch('/api/payments/config');
  const data = await readJson<{ gateway: ActivePaymentGateway | null }>(response, 'Payment settings are unavailable.');
  return data.gateway;
}

export async function startPaymentGatewayCheckout(
  planId: UgandaPlanId,
  details: { phone?: string; network?: 'mtn' | 'airtel' }
): Promise<GatewayPaymentStart> {
  const user = await getCurrentUser();
  if (!user) throw new Error('Sign in before starting checkout.');
  const response = await fetch('/api/payments/initialize', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${await user.getIdToken()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ planId, ...details }),
  });
  return readJson<GatewayPaymentStart>(response, 'Unable to start payment.');
}

export async function verifyPaymentGatewayCheckout(
  orderToken: string,
  providerReference?: string
): Promise<GatewayPaymentStatus> {
  const user = await getCurrentUser();
  if (!user) throw new Error('Sign in to verify this payment.');
  const response = await fetch('/api/payments/status', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${await user.getIdToken()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ orderToken, providerReference }),
  });
  return readJson<GatewayPaymentStatus>(response, 'Unable to verify payment status.');
}
