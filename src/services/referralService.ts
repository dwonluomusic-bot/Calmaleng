import { auth } from '../firebase';

export const REFERRAL_TARGET_COUNT = 10;
export const REFERRAL_REWARD_UGX = 10000;

export type ReferralPayoutStatus = 'in_progress' | 'eligible' | 'pending_payout' | 'paid' | 'rejected';

export interface ReferralClaimDetails {
  fullName: string;
  phoneNumber: string;
  requestedAtMs: number;
  reviewedAtMs?: number;
  adminNote?: string;
}

export interface MyReferralSummary {
  code: string;
  verifiedCount: number;
  targetCount: number;
  rewardUgx: number;
  status: ReferralPayoutStatus;
  claim: ReferralClaimDetails | null;
}

export interface AdminReferralRecord {
  uid: string;
  email: string;
  displayName: string;
  code: string;
  verifiedCount: number;
  status: ReferralPayoutStatus;
  createdAtMs: number;
  updatedAtMs: number;
  claim: ReferralClaimDetails | null;
}

export interface AdminReferralsResponse {
  targetCount: number;
  rewardUgx: number;
  totalReferrers: number;
  totalVerifiedReferrals: number;
  pendingPayoutCount: number;
  paidCount: number;
  referrals: AdminReferralRecord[];
}

async function getBearerToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in first.');
  return user.getIdToken();
}

export async function fetchMyReferral(): Promise<MyReferralSummary> {
  const token = await getBearerToken();
  const res = await fetch('/api/referrals/me', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json().catch(() => ({}))) as Partial<MyReferralSummary> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Unable to load referral details.');
  }
  return {
    code: String(data.code || ''),
    verifiedCount: Math.max(0, Number(data.verifiedCount) || 0),
    targetCount: Math.max(1, Number(data.targetCount) || REFERRAL_TARGET_COUNT),
    rewardUgx: Math.max(0, Number(data.rewardUgx) || REFERRAL_REWARD_UGX),
    status: (data.status as ReferralPayoutStatus) || 'in_progress',
    claim: data.claim ?? null,
  };
}

export async function trackReferralCode(refCode: string): Promise<{ ok: boolean; credited: boolean }> {
  const cleanCode = refCode.trim().toUpperCase();
  if (!/^[A-Z0-9]{8}$/.test(cleanCode)) {
    return { ok: false, credited: false };
  }
  const token = await getBearerToken();
  const res = await fetch('/api/referrals/track', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ refCode: cleanCode }),
  });
  if (!res.ok) {
    return { ok: false, credited: false };
  }
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; credited?: boolean };
  return { ok: Boolean(data.ok), credited: Boolean(data.credited) };
}

export async function submitReferralClaim(params: {
  fullName: string;
  phoneNumber: string;
}): Promise<MyReferralSummary> {
  const token = await getBearerToken();
  const res = await fetch('/api/referrals/claim', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<MyReferralSummary> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Unable to submit payout request.');
  }
  return {
    code: String(data.code || ''),
    verifiedCount: Math.max(0, Number(data.verifiedCount) || 0),
    targetCount: Math.max(1, Number(data.targetCount) || REFERRAL_TARGET_COUNT),
    rewardUgx: Math.max(0, Number(data.rewardUgx) || REFERRAL_REWARD_UGX),
    status: (data.status as ReferralPayoutStatus) || 'pending_payout',
    claim: data.claim ?? null,
  };
}

export async function fetchAdminReferrals(): Promise<AdminReferralsResponse> {
  const token = await getBearerToken();
  const res = await fetch('/api/admin/referrals', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json().catch(() => ({}))) as Partial<AdminReferralsResponse> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Unable to load referral payouts.');
  }
  return {
    targetCount: Math.max(1, Number(data.targetCount) || REFERRAL_TARGET_COUNT),
    rewardUgx: Math.max(0, Number(data.rewardUgx) || REFERRAL_REWARD_UGX),
    totalReferrers: Math.max(0, Number(data.totalReferrers) || 0),
    totalVerifiedReferrals: Math.max(0, Number(data.totalVerifiedReferrals) || 0),
    pendingPayoutCount: Math.max(0, Number(data.pendingPayoutCount) || 0),
    paidCount: Math.max(0, Number(data.paidCount) || 0),
    referrals: Array.isArray(data.referrals) ? data.referrals : [],
  };
}

export async function updateAdminReferralStatus(params: {
  uid: string;
  status: 'pending_payout' | 'paid' | 'rejected';
  adminNote?: string;
}): Promise<AdminReferralRecord> {
  const token = await getBearerToken();
  const res = await fetch(`/api/admin/referrals/${encodeURIComponent(params.uid)}/status`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      status: params.status,
      adminNote: params.adminNote || '',
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    record?: AdminReferralRecord;
  };
  if (!res.ok || !data.record) {
    throw new Error(data.error || 'Unable to update referral payout status.');
  }
  return data.record;
}
