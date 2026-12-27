import { auth } from '../firebase';

export type WalletRecipientRole = 'agent' | 'referrer' | 'none';
export type WalletPayoutStatus = 'pending' | 'paid' | 'rejected';

export interface WalletConfig {
  referrerCommissionPct: number;
  agentCommissionPct: number;
  minPayoutUgx: number;
  updatedAtMs: number;
  updatedBy: string;
}

export interface WalletTransaction {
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

export interface WalletPayoutRequest {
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

export interface MemberCommissionEntry {
  paymentId: string;
  payerMasked: string;
  planLabel: string;
  grossAmount: number;
  currency: string;
  commissionPct: number;
  commissionAmount: number;
  role: WalletRecipientRole;
  createdAtMs: number;
}

export interface MemberWalletSummary {
  lifetimeEarnedUgx: number;
  pendingPayoutUgx: number;
  paidOutUgx: number;
  availableUgx: number;
  isAgent: boolean;
  commissionPct: number;
  minPayoutUgx: number;
  commissions: MemberCommissionEntry[];
  payouts: WalletPayoutRequest[];
}

export interface AdminWalletRecipientSummary {
  uid: string;
  email: string;
  role: WalletRecipientRole;
  earnedUgx: number;
  paidUgx: number;
  pendingUgx: number;
  availableUgx: number;
}

export interface AdminWalletResponse {
  config: WalletConfig;
  mtnDisbursementConfigured?: boolean;
  pesajetDisbursementConfigured?: boolean;
  summary: {
    grossCollectedUgx: number;
    ownerNetUgx: number;
    totalCommissionsUgx: number;
    commissionsOwedUgx: number;
    commissionsPaidUgx: number;
    pendingPayoutUgx: number;
    pendingPayoutCount: number;
    availableAppUgx: number;
    transactionCount: number;
  };
  transactions: WalletTransaction[];
  payouts: WalletPayoutRequest[];
  recipients: AdminWalletRecipientSummary[];
}

async function getBearerToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in first.');
  return user.getIdToken();
}

export async function fetchMyWallet(): Promise<MemberWalletSummary> {
  const token = await getBearerToken();
  const res = await fetch('/api/wallet/me', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json().catch(() => ({}))) as Partial<MemberWalletSummary> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Unable to load earnings wallet.');
  }
  return {
    lifetimeEarnedUgx: Number(data.lifetimeEarnedUgx) || 0,
    pendingPayoutUgx: Number(data.pendingPayoutUgx) || 0,
    paidOutUgx: Number(data.paidOutUgx) || 0,
    availableUgx: Number(data.availableUgx) || 0,
    isAgent: Boolean(data.isAgent),
    commissionPct: Number(data.commissionPct) || 0,
    minPayoutUgx: Number(data.minPayoutUgx) || 5000,
    commissions: Array.isArray(data.commissions) ? data.commissions : [],
    payouts: Array.isArray(data.payouts) ? data.payouts : [],
  };
}

export async function submitWalletPayoutRequest(params: {
  fullName: string;
  phoneNumber: string;
  amountUgx: number;
}): Promise<MemberWalletSummary> {
  const token = await getBearerToken();
  const res = await fetch('/api/wallet/payout-request', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<MemberWalletSummary> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Unable to submit payout request.');
  }
  return {
    lifetimeEarnedUgx: Number(data.lifetimeEarnedUgx) || 0,
    pendingPayoutUgx: Number(data.pendingPayoutUgx) || 0,
    paidOutUgx: Number(data.paidOutUgx) || 0,
    availableUgx: Number(data.availableUgx) || 0,
    isAgent: Boolean(data.isAgent),
    commissionPct: Number(data.commissionPct) || 0,
    minPayoutUgx: Number(data.minPayoutUgx) || 5000,
    commissions: Array.isArray(data.commissions) ? data.commissions : [],
    payouts: Array.isArray(data.payouts) ? data.payouts : [],
  };
}

export async function fetchAdminWallet(): Promise<AdminWalletResponse> {
  const token = await getBearerToken();
  const res = await fetch('/api/admin/wallet', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json().catch(() => ({}))) as Partial<AdminWalletResponse> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Unable to load app wallet.');
  }
  return data as AdminWalletResponse;
}

export async function updateAdminWalletConfig(params: {
  referrerCommissionPct: number;
  agentCommissionPct: number;
  minPayoutUgx: number;
}): Promise<WalletConfig> {
  const token = await getBearerToken();
  const res = await fetch('/api/admin/wallet/config', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as { config?: WalletConfig; error?: string };
  if (!res.ok || !data.config) {
    throw new Error(data.error || 'Unable to save commission settings.');
  }
  return data.config;
}

export async function reviewAdminWalletPayout(
  payoutId: string,
  params: { status: 'paid' | 'rejected'; reference?: string; adminNote?: string }
): Promise<WalletPayoutRequest> {
  const token = await getBearerToken();
  const res = await fetch(`/api/admin/wallet/payouts/${encodeURIComponent(payoutId)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    payout?: WalletPayoutRequest;
    error?: string;
  };
  if (!res.ok || !data.payout) {
    throw new Error(data.error || 'Unable to update payout status.');
  }
  return data.payout;
}

export async function sendWalletPayoutViaMtn(payoutId: string): Promise<WalletPayoutRequest> {
  const token = await getBearerToken();
  const res = await fetch(`/api/admin/wallet/payouts/${encodeURIComponent(payoutId)}/mtn-transfer`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json().catch(() => ({}))) as {
    payout?: WalletPayoutRequest;
    error?: string;
  };
  if (!res.ok || !data.payout) {
    throw new Error(data.error || 'Unable to send MTN MoMo payout.');
  }
  return data.payout;
}

export async function checkWalletPayoutMtnStatus(payoutId: string): Promise<{
  payout: WalletPayoutRequest;
  result: { status: 'SUCCESSFUL' | 'FAILED' | 'PENDING'; financialTransactionId: string; reason: string };
}> {
  const token = await getBearerToken();
  const res = await fetch(`/api/admin/wallet/payouts/${encodeURIComponent(payoutId)}/mtn-status`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json().catch(() => ({}))) as {
    payout?: WalletPayoutRequest;
    result?: { status: 'SUCCESSFUL' | 'FAILED' | 'PENDING'; financialTransactionId: string; reason: string };
    error?: string;
  };
  if (!res.ok || !data.payout || !data.result) {
    throw new Error(data.error || 'Unable to check MTN MoMo payout status.');
  }
  return { payout: data.payout, result: data.result };
}

export async function sendWalletPayoutViaPesajet(payoutId: string): Promise<WalletPayoutRequest> {
  const token = await getBearerToken();
  const res = await fetch(`/api/admin/wallet/payouts/${encodeURIComponent(payoutId)}/pesajet-transfer`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json().catch(() => ({}))) as {
    payout?: WalletPayoutRequest;
    error?: string;
  };
  if (!res.ok || !data.payout) {
    throw new Error(data.error || 'Unable to send PesaJet payout.');
  }
  return data.payout;
}

export async function checkWalletPayoutPesajetStatus(payoutId: string): Promise<{
  payout: WalletPayoutRequest;
  result: { status: 'SUCCESSFUL' | 'FAILED' | 'PENDING'; financialTransactionId: string; reason: string };
}> {
  const token = await getBearerToken();
  const res = await fetch(`/api/admin/wallet/payouts/${encodeURIComponent(payoutId)}/pesajet-status`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json().catch(() => ({}))) as {
    payout?: WalletPayoutRequest;
    result?: { status: 'SUCCESSFUL' | 'FAILED' | 'PENDING'; financialTransactionId: string; reason: string };
    error?: string;
  };
  if (!res.ok || !data.payout || !data.result) {
    throw new Error(data.error || 'Unable to check PesaJet payout status.');
  }
  return { payout: data.payout, result: data.result };
}
