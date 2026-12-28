import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X, Check, Clock, Film, ArrowLeft, Zap, Star, Crown, Play, ExternalLink, AlertCircle, Smartphone, Loader2 } from 'lucide-react';
import { User } from 'firebase/auth';
import { CatalogItem } from '../data/catalog';
import {
  isWatchOnlyPlan,
  PlanAccessType,
  PricingPlan,
  UgandaPlanId,
} from '../services/firestoreService';
import type { ActivePaymentGateway } from '../data/paymentGateways';
import {
  clearPendingPaymentState,
  PaymentApiError,
  readPendingPaymentState,
  savePendingPaymentState,
  startPaymentGatewayCheckout,
  verifyPaymentGatewayCheckout,
  type CheckoutPlanId,
  type ClientSplitPaymentProgress,
} from '../services/paymentGatewayService';
import { reportFailedPayment } from '../services/failedPaymentService';
import { extractPartCode } from '../utils/mediaPart';
import {
  classifyPaymentFailure,
  isInsufficientBalanceFailure,
  type PaymentFailureNotice,
} from '../utils/paymentFailure';

export interface ConfirmedCustomPaymentReceipt {
  amount: number;
  currency: string;
  planLabel: string;
  paymentId: string;
  completedPaymentIds?: string[];
  planId?: CheckoutPlanId;
  accessType?: PlanAccessType;
  durationMinutes?: number;
  movieId?: string;
  movieTitle?: string;
  phoneNumber?: string;
}

export interface AutoStartCheckoutDraft {
  planId: CheckoutPlanId;
  customAmount?: number;
  currency?: string;
  note?: string;
}

function formatAmountText(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '0';
  return Number.isInteger(amount)
    ? amount.toLocaleString()
    : amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function readSavedPhone(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem('calmaleng-saved-phone') || '';
  } catch {
    return '';
  }
}

function savePhone(value: string): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = value.trim();
    if (trimmed) {
      window.localStorage.setItem('calmaleng-saved-phone', trimmed);
    } else {
      window.localStorage.removeItem('calmaleng-saved-phone');
    }
  } catch {
    // Ignore storage quota / private mode errors
  }
}

function stripUgandaCountryCode(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('256') && digits.length > 3) {
    digits = digits.slice(3);
  }
  if (digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return digits.slice(0, 9);
}

function normalizeUgandaPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (/^0(7\d{8}|39\d{7})$/.test(digits)) return `256${digits.slice(1)}`;
  if (/^256(7\d{8}|39\d{7})$/.test(digits)) return digits;
  if (/^(7\d{8}|39\d{7})$/.test(digits)) return `256${digits}`;
  return null;
}

function formatLocalClipboardPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (/^256(7\d{8}|39\d{7})$/.test(digits)) return `0${digits.slice(3)}`;
  if (/^(7\d{8}|39\d{7})$/.test(digits)) return `0${digits}`;
  return digits;
}

function detectUgandaNetwork(raw: string): 'mtn' | 'airtel' | undefined {
  const digits = raw.replace(/\D/g, '');
  const localPrefix = digits.startsWith('256')
    ? digits.slice(3, 5)
    : digits.startsWith('0')
    ? digits.slice(1, 3)
    : digits.slice(0, 2);
  if (['70', '74', '75'].includes(localPrefix)) return 'airtel';
  if (['76', '77', '78', '79', '39'].includes(localPrefix)) return 'mtn';
  return undefined;
}


async function copyTextToClipboard(text: string): Promise<boolean> {
  const value = text.trim();
  if (!value || typeof window === 'undefined') return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function formatCountdown(msRemaining: number): string {
  const totalSeconds = Math.max(0, Math.floor(msRemaining / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (days > 0) {
    return `${days}d ${hours}h`;
  }
  if (hours > 0) {
    return `${hours}h ${mins.toString().padStart(2, '0')}m`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

const PLAN_BENEFITS = [
  'Unlimited movie streaming',
  'HD quality videos',
  'Direct device movie downloads',
  'No ads interruption',
  'Access to all TV series',
  'Early access to new releases',
] as const;

function getPlanIcon(plan: PricingPlan, index: number, totalCount: number) {
  if (plan.accessType === 'per-movie') return Film;
  if (plan.accessType === 'music-upload') return Film;
  if (
    plan.id === 'agent' ||
    plan.accessType === 'all-movies' ||
    (totalCount >= 4 && index >= Math.max(2, totalCount - 2))
  ) {
    return Crown;
  }
  if (plan.tag || index >= 2) return Star;
  return Zap;
}

interface SubscribeModalProps {
  isOpen: boolean;
  isAdmin?: boolean;
  hasFullCatalogPass: boolean;
  hasActiveTimedPass: boolean;
  isWatchOnlyTimedPass?: boolean;
  passExpiresAtMs: number;
  hasMusicUploadPass?: boolean;
  musicUploadExpiresAtMs?: number;
  unlockedMovies: string[];
  nowMs: number;
  catalogItems: CatalogItem[];
  targetMovie: { id: string; title: string } | null;
  preferredPlan?: CheckoutPlanId | null;
  user: User | null;
  activePlanLabel: string | null;
  pricingPlans: PricingPlan[];
  activeGateway: ActivePaymentGateway | null;
  isGatewayLoading: boolean;
  gatewayError: string | null;
  isGatewaySetupUnlocked?: boolean;
  autoStartDraft?: AutoStartCheckoutDraft | null;
  externalReceipt?: ConfirmedCustomPaymentReceipt | null;
  externalFailure?: PaymentFailureNotice | null;
  onConsumeAutoStart?: () => void;
  onDismissReceipt?: () => void;
  onDismissFailure?: () => void;
  onRedirectPollActiveChange?: (active: boolean) => void;
  onOpenGatewaySetup?: () => void;
  onActivate: (
    planId: UgandaPlanId,
    planLabel: string,
    amountUgx: number,
    paymentId: string,
    options?: {
      movieId?: string;
      movieTitle?: string;
      accessType?: PlanAccessType;
      durationMinutes?: number;
      phoneNumber?: string;
    }
  ) => Promise<void>;
  onCancelPlan: () => Promise<void>;
  onRequireAuth: (
    draft: AutoStartCheckoutDraft,
    movie?: { id: string; title: string } | null
  ) => void;
  onWatchNow?: (
    receipt: ConfirmedCustomPaymentReceipt,
    options?: { autoUnlocked?: boolean }
  ) => void;
  onClose: () => void;
}

export function SubscribeModal({
  isOpen,
  isAdmin = false,
  hasFullCatalogPass,
  hasActiveTimedPass,
  isWatchOnlyTimedPass = false,
  passExpiresAtMs,
  hasMusicUploadPass = false,
  musicUploadExpiresAtMs = 0,
  unlockedMovies,
  nowMs,
  catalogItems,
  targetMovie,
  preferredPlan,
  user,
  activePlanLabel,
  pricingPlans,
  activeGateway,
  isGatewayLoading,
  gatewayError,
  isGatewaySetupUnlocked,
  autoStartDraft,
  externalReceipt,
  externalFailure,
  onConsumeAutoStart,
  onDismissReceipt,
  onDismissFailure,
  onRedirectPollActiveChange,
  onOpenGatewaySetup,
  onActivate,
  onCancelPlan,
  onRequireAuth,
  onWatchNow,
  onClose,
}: SubscribeModalProps) {
  const plans = pricingPlans.filter((p) => p.accessType !== 'music-upload');

  const [selectedPlan, setSelectedPlan] = useState<UgandaPlanId>(() => {
    const defaultPlan =
      plans.find((p) => Boolean(p.tag)) ??
      plans.find((p) => p.accessType === 'all-movies') ??
      plans[0];
    return defaultPlan?.id ?? '';
  });
  const [modalStep, setModalStep] = useState<'plans' | 'phone'>('plans');
  const [confirmedReceipt, setConfirmedReceipt] = useState<ConfirmedCustomPaymentReceipt | null>(null);
  const [phone, setPhone] = useState(() => stripUgandaCountryCode(readSavedPhone()));
  const [selectedNetwork, setSelectedNetwork] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [isIframeLoaded, setIsIframeLoaded] = useState(false);
  const [iframeTimedOut, setIframeTimedOut] = useState(false);
  const [error, setError] = useState('');
  const [insufficientBalanceNotice, setInsufficientBalanceNotice] = useState<{
    title: string;
    message: string;
  } | null>(null);
  const [orderToken, setOrderToken] = useState<string | null>(null);
  const [providerReference, setProviderReference] = useState<string | undefined>(undefined);
  const [splitProgress, setSplitProgress] = useState<ClientSplitPaymentProgress | null>(null);
  const [isAdvancingSplit, setIsAdvancingSplit] = useState(false);
  const [isAwaitingPushConfirmation, setIsAwaitingPushConfirmation] = useState(false);
  const [pushWaitStartedAtMs, setPushWaitStartedAtMs] = useState<number | null>(null);
  const [pushWaitNowMs, setPushWaitNowMs] = useState<number>(() => Date.now());
  const [isManualChecking, setIsManualChecking] = useState(false);
  const wasOpenRef = useRef(false);
  const pollControllerRef = useRef<AbortController | null>(null);
  const pollOrderTokenRef = useRef<string | null>(null);
  const splitTokenRef = useRef<string | null>(null);
  const activePlanIdRef = useRef<CheckoutPlanId>('single-movie');
  const phoneRef = useRef(phone);
  const selectedNetworkRef = useRef(selectedNetwork);
  const targetMovieRef = useRef(targetMovie);
  const resolvedSelectedMovieRef = useRef<{ id: string; title: string } | null>(null);
  const onActivateRef = useRef(onActivate);
  const onWatchNowRef = useRef(onWatchNow);
  const plansRef = useRef(plans);
  const catalogItemsRef = useRef(catalogItems);
  const providerReferenceRef = useRef(providerReference);
  const inFlightVerifyRef = useRef<{
    token: string;
    reference: string | undefined;
    promise: Promise<boolean>;
  } | null>(null);
  const completedTokensRef = useRef<Set<string>>(new Set());
  phoneRef.current = phone;
  selectedNetworkRef.current = selectedNetwork;
  targetMovieRef.current = targetMovie;
  onActivateRef.current = onActivate;
  onWatchNowRef.current = onWatchNow;
  plansRef.current = plans;
  catalogItemsRef.current = catalogItems;
  providerReferenceRef.current = providerReference;

  useEffect(() => {
    const networks = activeGateway?.networks || [];
    if (networks.length === 0) {
      setSelectedNetwork('');
      return;
    }
    if (!networks.some((item) => item.id === selectedNetwork)) {
      setSelectedNetwork(networks[0].id);
    }
  }, [activeGateway?.id, activeGateway?.networks, selectedNetwork]);

  const userUidRef = useRef<string | undefined>(user?.uid);
  userUidRef.current = user?.uid;
  const prevUserUidRef = useRef<string | undefined>(user?.uid);

  const clearPendingCheckoutState = useCallback((options?: { forgetPending?: boolean }) => {
    const forgetPending = options?.forgetPending !== false;
    pollControllerRef.current?.abort();
    pollControllerRef.current = null;
    pollOrderTokenRef.current = null;
    inFlightVerifyRef.current = null;
    splitTokenRef.current = null;
    setSplitProgress(null);
    setIsAdvancingSplit(false);
    setIsAwaitingPushConfirmation(false);
    setPushWaitStartedAtMs(null);
    setIsManualChecking(false);
    setCheckoutUrl(null);
    setIsIframeLoaded(false);
    setIframeTimedOut(false);
    setOrderToken(null);
    setProviderReference(undefined);
    providerReferenceRef.current = undefined;
    setError('');
    setInsufficientBalanceNotice(null);
    if (forgetPending) {
      clearPendingPaymentState(userUidRef.current);
    }
  }, []);

  useEffect(() => {
    if (!isOpen || !isAwaitingPushConfirmation || !pushWaitStartedAtMs) return;
    setPushWaitNowMs(Date.now());
    const timer = window.setInterval(() => {
      setPushWaitNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isOpen, isAwaitingPushConfirmation, pushWaitStartedAtMs]);

  useEffect(() => {
    if (!checkoutUrl || isIframeLoaded) {
      setIframeTimedOut(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setIframeTimedOut(true);
    }, 10000);
    return () => window.clearTimeout(timer);
  }, [checkoutUrl, isIframeLoaded]);

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      completedTokensRef.current.clear();
      clearPendingCheckoutState({ forgetPending: false });
      setConfirmedReceipt(null);
      setModalStep('plans');
      return;
    }
    if (externalReceipt) {
      clearPendingCheckoutState({ forgetPending: false });
      setConfirmedReceipt(externalReceipt);
      wasOpenRef.current = true;
      return;
    }
    const pickDefaultPlanId = (): string => {
      if (targetMovie) {
        const perMovie = plans.find((p) => p.accessType === 'per-movie');
        if (perMovie) return perMovie.id;
      }
      return (
        plans.find((p) => Boolean(p.tag)) ??
        plans.find((p) => p.accessType === 'all-movies') ??
        plans[0]
      )?.id ?? '';
    };

    const draftPlanId =
      autoStartDraft && autoStartDraft.planId !== 'custom-amount' ? autoStartDraft.planId : null;
    const preferredPlanId =
      preferredPlan && preferredPlan !== 'custom-amount' ? preferredPlan : null;

    if (externalFailure && externalFailure.isInsufficientBalance) {
      const failurePlanId =
        externalFailure.planId && plans.some((p) => p.id === externalFailure.planId)
          ? externalFailure.planId
          : preferredPlanId && plans.some((p) => p.id === preferredPlanId)
          ? preferredPlanId
          : pickDefaultPlanId();
      if (failurePlanId) {
        setSelectedPlan(failurePlanId);
      }
      if (externalFailure.phone) {
        setPhone(stripUgandaCountryCode(externalFailure.phone));
      }
      setError('');
      setInsufficientBalanceNotice({
        title: externalFailure.title,
        message: externalFailure.message,
      });
      setModalStep('phone');
    } else if (draftPlanId && plans.some((p) => p.id === draftPlanId)) {
      setSelectedPlan(draftPlanId);
      setModalStep('phone');
      onConsumeAutoStart?.();
    } else if (!wasOpenRef.current) {
      if (preferredPlanId && plans.some((p) => p.id === preferredPlanId)) {
        setSelectedPlan(preferredPlanId);
        setModalStep('phone');
      } else {
        setSelectedPlan(pickDefaultPlanId());
        setModalStep('plans');
      }
      if (autoStartDraft) {
        onConsumeAutoStart?.();
      }
    }
    wasOpenRef.current = true;
  }, [
    isOpen,
    autoStartDraft,
    externalReceipt,
    externalFailure,
    targetMovie,
    preferredPlan,
    plans,
    onConsumeAutoStart,
    clearPendingCheckoutState,
  ]);

  useEffect(() => {
    const prevUid = prevUserUidRef.current;
    const nextUid = user?.uid;
    prevUserUidRef.current = nextUid;
    completedTokensRef.current.clear();
    if (prevUid && prevUid !== nextUid) {
      clearPendingPaymentState(prevUid);
      clearPendingCheckoutState({ forgetPending: false });
    } else if (!nextUid) {
      clearPendingCheckoutState({ forgetPending: false });
    }
  }, [user?.uid, clearPendingCheckoutState]);

  const resolvedSelectedMovie = useMemo(() => {
    if (targetMovie) return targetMovie;
    const paidTitles = catalogItems.filter((item) => item.type !== 'live-tv' && item.type !== 'music');
    const candidate = paidTitles.find((item) => !unlockedMovies.includes(item.id)) ?? paidTitles[0];
    return candidate ? { id: candidate.id, title: candidate.title } : null;
  }, [catalogItems, targetMovie, unlockedMovies]);
  resolvedSelectedMovieRef.current = resolvedSelectedMovie;

  const checkPendingPayment = useCallback(
    async (
      token: string,
      reference: string | undefined,
      signal: AbortSignal
    ): Promise<boolean> => {
      if (signal.aborted || completedTokensRef.current.has(token)) {
        return completedTokensRef.current.has(token);
      }

      const existing = inFlightVerifyRef.current;
      if (existing && existing.token === token) {
        if (existing.reference === reference) {
          return existing.promise;
        }
        try {
          const prevComplete = await existing.promise;
          if (prevComplete || signal.aborted || completedTokensRef.current.has(token)) {
            return prevComplete || completedTokensRef.current.has(token);
          }
        } catch {
          if (signal.aborted) return false;
        }
      }

      const run = (async (): Promise<boolean> => {
        const result = await verifyPaymentGatewayCheckout(
          token,
          reference,
          splitTokenRef.current || undefined
        );
        if (signal.aborted) return false;
        if (
          result.verified &&
          result.planId &&
          result.planLabel &&
          result.paymentId
        ) {
          completedTokensRef.current.add(token);

          if (result.isSplitPayment && !result.splitComplete && result.nextSplitToken) {
            pollControllerRef.current?.abort();
            pollControllerRef.current = null;
            pollOrderTokenRef.current = null;
            splitTokenRef.current = result.nextSplitToken;
            setSplitProgress(result.splitProgress || null);
            setIsAdvancingSplit(true);
            setError('');

            try {
              const rawSplitPhone = phoneRef.current.trim();
              const localSplitPhone = rawSplitPhone
                ? formatLocalClipboardPhone(rawSplitPhone)
                : '';
              if (localSplitPhone) {
                void copyTextToClipboard(localSplitPhone);
              }
              const nextPayment = await startPaymentGatewayCheckout(activePlanIdRef.current, {
                splitToken: result.nextSplitToken,
                phone: localSplitPhone || undefined,
                network:
                  (localSplitPhone ? detectUgandaNetwork(localSplitPhone) : undefined) ||
                  selectedNetworkRef.current ||
                  undefined,
              });
              const resolvedSplitToken = nextPayment.splitToken || result.nextSplitToken;
              splitTokenRef.current = resolvedSplitToken;
              setSplitProgress(nextPayment.splitProgress || result.splitProgress || null);
              providerReferenceRef.current = nextPayment.providerReference;
              setProviderReference(nextPayment.providerReference);
              setOrderToken(nextPayment.orderToken);

              if (nextPayment.mode === 'redirect' && nextPayment.redirectUrl) {
                setIsAwaitingPushConfirmation(false);
                setPushWaitStartedAtMs(null);
                setCheckoutUrl(nextPayment.redirectUrl);
                setIsIframeLoaded(false);
                savePendingPaymentState({
                  token: nextPayment.orderToken,
                  providerReference: nextPayment.providerReference,
                  phone: phoneRef.current.trim(),
                  redirectUrl: nextPayment.redirectUrl,
                  movieId: result.movieId ?? resolvedSelectedMovieRef.current?.id ?? targetMovieRef.current?.id,
                  movieTitle: result.movieTitle ?? resolvedSelectedMovieRef.current?.title ?? targetMovieRef.current?.title,
                  planId: activePlanIdRef.current,
                  splitToken: resolvedSplitToken,
                  uid: userUidRef.current,
                });
              } else {
                savePendingPaymentState({
                  token: nextPayment.orderToken,
                  providerReference: nextPayment.providerReference,
                  phone: phoneRef.current.trim(),
                  movieId: result.movieId ?? resolvedSelectedMovieRef.current?.id ?? targetMovieRef.current?.id,
                  movieTitle: result.movieTitle ?? resolvedSelectedMovieRef.current?.title ?? targetMovieRef.current?.title,
                  planId: activePlanIdRef.current,
                  splitToken: resolvedSplitToken,
                  uid: userUidRef.current,
                });
                setCheckoutUrl(null);
                setPushWaitStartedAtMs(Date.now());
                setPushWaitNowMs(Date.now());
                setIsAwaitingPushConfirmation(true);
              }
            } catch (err) {
              const paidSoFar = result.splitProgress?.paidAmount ?? 0;
              const totalTarget = result.splitProgress?.totalAmount ?? result.totalAmount ?? 0;
              const ccy = result.currency || 'UGX';
              const reason = err instanceof Error ? err.message : 'Unable to start the next installment.';
              const splitPlan = plansRef.current.find((p) => p.id === activePlanIdRef.current);
              void reportFailedPayment({
                phone: phoneRef.current.trim(),
                planId: result.planId || activePlanIdRef.current,
                planLabel: result.planLabel || splitPlan?.label || 'Subscription Pass',
                amount: totalTarget || splitPlan?.priceUgx || 0,
                currency: ccy,
                stage: 'split',
                status: 'SPLIT_FAILED',
                reason: `Paid ${formatAmountText(paidSoFar)} of ${formatAmountText(totalTarget)} ${ccy}. ${reason}`,
                movieId: result.movieId ?? resolvedSelectedMovieRef.current?.id,
                movieTitle: result.movieTitle ?? resolvedSelectedMovieRef.current?.title,
                reference: reference || token,
              });
              setError(
                `Paid ${formatAmountText(paidSoFar)} of ${formatAmountText(totalTarget)} ${ccy}. ${reason}`
              );
            } finally {
              setIsAdvancingSplit(false);
            }
            return true;
          }

          const finalAmount = result.totalAmount ?? result.amount ?? 0;
          if (result.planId === 'custom-amount') {
            clearPendingCheckoutState();
            setConfirmedReceipt({
              amount: finalAmount,
              currency: result.currency || 'UGX',
              planLabel: result.planLabel,
              paymentId: result.paymentId,
              completedPaymentIds: result.completedPaymentIds,
              planId: 'custom-amount',
            });
            return true;
          }
          const matchedPlan = plansRef.current.find((p) => p.id === result.planId);
          const resolvedAccessType = result.accessType ?? matchedPlan?.accessType;
          const resolvedDurationMinutes = result.durationMinutes ?? matchedPlan?.durationMinutes;
          const perMovieTarget =
            resolvedAccessType === 'per-movie'
              ? resolvedSelectedMovieRef.current ?? targetMovieRef.current
              : null;
          const activationMovieId =
            resolvedAccessType === 'per-movie'
              ? result.movieId ?? perMovieTarget?.id ?? targetMovieRef.current?.id
              : result.movieId ?? undefined;
          const catalogMatchedTitle = activationMovieId
            ? catalogItemsRef.current.find((c) => c.id === activationMovieId)?.title
            : undefined;
          const activationMovieTitle =
            resolvedAccessType === 'per-movie'
              ? result.movieTitle ??
                perMovieTarget?.title ??
                catalogMatchedTitle ??
                targetMovieRef.current?.title
              : result.movieTitle ?? catalogMatchedTitle ?? undefined;

          const rawEnteredPhone = phoneRef.current.trim();
          const normalizedEnteredPhone = rawEnteredPhone
            ? normalizeUgandaPhone(rawEnteredPhone)
            : null;
          const activationPhoneNumber =
            (result.payerPhone && result.payerPhone.trim()) ||
            (normalizedEnteredPhone ? `+${normalizedEnteredPhone}` : undefined);

          const watchMovieId = activationMovieId ?? targetMovieRef.current?.id;
          const watchMovieTitle = activationMovieTitle ?? targetMovieRef.current?.title;
          const receipt: ConfirmedCustomPaymentReceipt = {
            amount: finalAmount,
            currency: result.currency || 'UGX',
            planLabel: result.planLabel,
            paymentId: result.paymentId,
            completedPaymentIds: result.completedPaymentIds,
            planId: result.planId,
            accessType: resolvedAccessType,
            durationMinutes: resolvedDurationMinutes,
            movieId: watchMovieId,
            movieTitle: watchMovieTitle,
            phoneNumber: activationPhoneNumber,
          };
          clearPendingCheckoutState();
          setConfirmedReceipt(receipt);
          void Promise.resolve(
            onActivateRef.current(result.planId, result.planLabel, finalAmount, result.paymentId, {
              movieId: activationMovieId,
              movieTitle: activationMovieTitle,
              accessType: resolvedAccessType,
              durationMinutes: resolvedDurationMinutes,
              phoneNumber: activationPhoneNumber,
            })
          ).catch((err) => {
            console.error('Subscription persistence warning:', err);
          });
          return true;
        }
        const normalizedStatus = result.status.toUpperCase();
        if (
          !result.verified &&
          [
            'COMPLETED',
            'COMPLETE',
            'CONFIRMED',
            'APPROVED',
            'VERIFIED',
            'SUCCESS',
            'SUCCEEDED',
            'SUCCESSFUL',
            'PAID',
            'SETTLED',
            'TS',
          ].includes(normalizedStatus) &&
          result.reason
        ) {
          completedTokensRef.current.add(token);
          clearPendingCheckoutState();
          setError(result.reason);
          return true;
        }
        const isInsufficientDirect =
          !result.verified && isInsufficientBalanceFailure(normalizedStatus, result.reason);
        if (
          isInsufficientDirect ||
          [
            'FAILED',
            'FAILURE',
            'DECLINED',
            'REJECTED',
            'CANCELLED',
            'CANCELED',
            'UNSUCCESSFUL',
            'ABORTED',
            'ERROR',
            'VOIDED',
            'TIMEOUT',
            'EXPIRED',
            'TF',
            'REVERSED',
            'INSUFFICIENT_FUNDS',
            'INSUFFICIENT_BALANCE',
            'LOW_BALANCE',
            'NOT_ENOUGH_FUNDS',
          ].includes(normalizedStatus)
        ) {
          completedTokensRef.current.add(token);
          const failedPlan = plansRef.current.find((p) => p.id === (result.planId || activePlanIdRef.current));
          const classifiedFailure = classifyPaymentFailure(normalizedStatus, result.reason);
          void reportFailedPayment({
            phone: phoneRef.current.trim(),
            planId: result.planId || activePlanIdRef.current,
            planLabel: result.planLabel || failedPlan?.label || 'Subscription Pass',
            amount: result.totalAmount ?? result.amount ?? failedPlan?.priceUgx ?? 0,
            currency: result.currency || 'UGX',
            stage: 'verify',
            status: normalizedStatus,
            reason: result.reason
              ? `${normalizedStatus}: ${result.reason}`
              : `Payment verification returned status ${normalizedStatus}.`,
            movieId: result.movieId ?? resolvedSelectedMovieRef.current?.id,
            movieTitle: result.movieTitle ?? resolvedSelectedMovieRef.current?.title,
            reference: reference || result.paymentId || token,
          });
          clearPendingCheckoutState();
          if (classifiedFailure.isInsufficientBalance) {
            setModalStep('phone');
            setInsufficientBalanceNotice({
              title: classifiedFailure.title,
              message: classifiedFailure.message,
            });
          } else {
            setError(classifiedFailure.message);
          }
          return true;
        }
        return false;
      })();

      inFlightVerifyRef.current = { token, reference, promise: run };
      try {
        return await run;
      } finally {
        if (inFlightVerifyRef.current?.promise === run) {
          inFlightVerifyRef.current = null;
        }
      }
    },
    [clearPendingCheckoutState]
  );

  const startPollingStatus = useCallback(
    (token: string) => {
      const controller = new AbortController();
      pollControllerRef.current?.abort();
      pollControllerRef.current = controller;
      pollOrderTokenRef.current = token;
      void (async () => {
        let consecutiveErrors = 0;
        let polls = 0;
        while (!controller.signal.aborted) {
          polls += 1;
          let nextDelayMs = polls < 30 ? 1000 : polls < 60 ? 1500 : 2500;
          try {
            const complete = await checkPendingPayment(
              token,
              providerReferenceRef.current,
              controller.signal
            );
            consecutiveErrors = 0;
            if (complete) return;
          } catch (err) {
            if (controller.signal.aborted) return;
            consecutiveErrors += 1;
            const msg = err instanceof Error ? err.message : 'Unable to check payment status right now.';
            if (err instanceof PaymentApiError && [400, 403, 409].includes(err.status)) {
              clearPendingCheckoutState();
              setError(msg);
              return;
            }
            if (err instanceof PaymentApiError && err.status === 429 && err.retryAfterSec) {
              nextDelayMs = Math.min(30_000, Math.max(8000, err.retryAfterSec * 1000));
            } else {
              nextDelayMs = Math.min(20_000, 5000 + consecutiveErrors * 3000);
            }
            if (consecutiveErrors >= 2) {
              setError(msg);
            }
          }
          await new Promise<void>((resolve) => {
            const timer = window.setTimeout(resolve, nextDelayMs);
            controller.signal.addEventListener(
              'abort',
              () => {
                window.clearTimeout(timer);
                resolve();
              },
              { once: true }
            );
          });
        }
      })();
    },
    [checkPendingPayment, clearPendingCheckoutState]
  );

  const hasPendingCheckout = Boolean(checkoutUrl || isAwaitingPushConfirmation);
  useEffect(() => {
    const isPollingActive = Boolean(isOpen && hasPendingCheckout && orderToken);
    onRedirectPollActiveChange?.(isPollingActive);
    return () => {
      onRedirectPollActiveChange?.(false);
    };
  }, [isOpen, hasPendingCheckout, orderToken, onRedirectPollActiveChange]);
  useEffect(() => {
    if (!isOpen) {
      pollControllerRef.current?.abort();
      pollControllerRef.current = null;
      pollOrderTokenRef.current = null;
      setError('');
      return;
    }
    if (hasPendingCheckout && orderToken && pollOrderTokenRef.current !== orderToken) {
      startPollingStatus(orderToken);
    }
    const triggerImmediateVerify = () => {
      if (!orderToken || document.visibilityState === 'hidden') return;
      const signal = pollControllerRef.current?.signal ?? new AbortController().signal;
      void checkPendingPayment(orderToken, providerReferenceRef.current, signal).catch(() => undefined);
    };
    window.addEventListener('focus', triggerImmediateVerify);
    window.addEventListener('pageshow', triggerImmediateVerify);
    document.addEventListener('visibilitychange', triggerImmediateVerify);
    return () => {
      window.removeEventListener('focus', triggerImmediateVerify);
      window.removeEventListener('pageshow', triggerImmediateVerify);
      document.removeEventListener('visibilitychange', triggerImmediateVerify);
      pollControllerRef.current?.abort();
      pollControllerRef.current = null;
      pollOrderTokenRef.current = null;
    };
  }, [isOpen, hasPendingCheckout, orderToken, startPollingStatus, checkPendingPayment]);

  useEffect(() => {
    if (!isOpen || !orderToken) return;
    const handleFrameMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const payload = event.data as {
        type?: string;
        providerReference?: string;
      } | null;
      if (payload?.type !== 'calmaleng-payment-callback') return;
      const nextRef = payload.providerReference || providerReferenceRef.current;
      if (payload.providerReference) {
        providerReferenceRef.current = payload.providerReference;
        setProviderReference(payload.providerReference);
      }
      const signal = pollControllerRef.current?.signal ?? new AbortController().signal;
      void checkPendingPayment(orderToken, nextRef, signal).catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to verify payment status.');
      });
    };
    window.addEventListener('message', handleFrameMessage);
    return () => window.removeEventListener('message', handleFrameMessage);
  }, [isOpen, orderToken, checkPendingPayment]);

  const startCheckoutForPlan = useCallback(
    async (planId: UgandaPlanId) => {
      const chosenPlan = plans.find((p) => p.id === planId);
      if (!chosenPlan) {
        setError('No payment plan is currently available.');
        return;
      }
      const isPerMoviePlan = chosenPlan.accessType === 'per-movie';
      if (!user) {
        onRequireAuth(
          { planId },
          isPerMoviePlan ? resolvedSelectedMovie : null
        );
        return;
      }
      if (!activeGateway) {
        setError(gatewayError || 'No payment gateway is currently available.');
        return;
      }
      if (isPerMoviePlan && !resolvedSelectedMovie) {
        setError('Choose a movie or series to unlock for Per Movie checkout.');
        return;
      }
      const cleanPhone = phone.trim();
      const gatewayLabel = activeGateway.name || 'the payment gateway';
      if (activeGateway.phoneRequired && !cleanPhone) {
        setError(`Enter your mobile money phone number to pay with ${gatewayLabel}.`);
        return;
      }
      const normalizedUgandaPhone = cleanPhone ? normalizeUgandaPhone(cleanPhone) : null;
      if (cleanPhone && !normalizedUgandaPhone) {
        setError('Enter a valid Uganda mobile number after +256 (e.g. 771234567 or 751234567).');
        return;
      }
      const checkoutPhone = cleanPhone ? formatLocalClipboardPhone(cleanPhone) : '';
      const autoNetwork = checkoutPhone ? detectUgandaNetwork(checkoutPhone) : undefined;
      const resolvedNetwork =
        activeGateway.id === 'airtel'
          ? 'airtel'
          : activeGateway.id === 'mtn'
          ? 'mtn'
          : autoNetwork ||
            (activeGateway.networks.length === 1 ? activeGateway.networks[0].id : undefined);

      if (checkoutPhone) {
        savePhone(cleanPhone);
        void copyTextToClipboard(checkoutPhone);
      }

      activePlanIdRef.current = planId;
      splitTokenRef.current = null;
      setSplitProgress(null);
      setIsAdvancingSplit(false);
      setConfirmedReceipt(null);
      setInsufficientBalanceNotice(null);
      setError('');
      setIsLoading(true);
      try {
        const payment = await startPaymentGatewayCheckout(planId, {
          phone: checkoutPhone || undefined,
          network: resolvedNetwork,
          movieId: isPerMoviePlan ? resolvedSelectedMovie?.id : undefined,
          movieTitle: isPerMoviePlan ? resolvedSelectedMovie?.title : undefined,
        });

        splitTokenRef.current = payment.splitToken || null;
        setSplitProgress(payment.splitProgress || null);
        providerReferenceRef.current = payment.providerReference;
        setOrderToken(payment.orderToken);
        setProviderReference(payment.providerReference);

        if (payment.mode === 'redirect' && payment.redirectUrl) {
          setIsAwaitingPushConfirmation(false);
          setPushWaitStartedAtMs(null);
          setCheckoutUrl(payment.redirectUrl);
          setIsIframeLoaded(false);
          savePendingPaymentState({
            token: payment.orderToken,
            providerReference: payment.providerReference,
            phone: cleanPhone,
            redirectUrl: payment.redirectUrl,
            movieId: isPerMoviePlan ? resolvedSelectedMovie?.id : targetMovie?.id,
            movieTitle: isPerMoviePlan ? resolvedSelectedMovie?.title : targetMovie?.title,
            planId,
            splitToken: payment.splitToken || undefined,
            uid: user.uid,
          });
          return;
        }

        savePendingPaymentState({
          token: payment.orderToken,
          providerReference: payment.providerReference,
          phone: cleanPhone,
          movieId: isPerMoviePlan ? resolvedSelectedMovie?.id : targetMovie?.id,
          movieTitle: isPerMoviePlan ? resolvedSelectedMovie?.title : targetMovie?.title,
          planId,
          splitToken: payment.splitToken || undefined,
          uid: user.uid,
        });
        setCheckoutUrl(null);
        setPushWaitStartedAtMs(Date.now());
        setPushWaitNowMs(Date.now());
        setIsAwaitingPushConfirmation(true);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to start this payment.';
        void reportFailedPayment({
          phone: cleanPhone,
          planId: chosenPlan.id,
          planLabel: chosenPlan.label,
          amount: chosenPlan.priceUgx,
          currency: 'UGX',
          stage: 'start',
          status: 'START_FAILED',
          reason: message,
          movieId: isPerMoviePlan ? resolvedSelectedMovie?.id : undefined,
          movieTitle: isPerMoviePlan ? resolvedSelectedMovie?.title : undefined,
        });
        setError(message);
        if (isInsufficientBalanceFailure('', message)) {
          const classified = classifyPaymentFailure('FAILED', message);
          setError('');
          setInsufficientBalanceNotice({
            title: classified.title,
            message: classified.message,
          });
        }
      } finally {
        setIsLoading(false);
      }
    },
    [
      plans,
      user,
      activeGateway,
      gatewayError,
      phone,
      selectedNetwork,
      resolvedSelectedMovie,
      targetMovie,
      onRequireAuth,
    ]
  );

  if (!isOpen) return null;

  const currentPassPlan =
    plans.find((p) => p.id === selectedPlan) ??
    plans.find((p) => Boolean(p.tag)) ??
    plans.find((p) => p.accessType === 'all-movies') ??
    plans[0] ??
    null;
  const activeCurrency = 'UGX';
  const activeAmount = currentPassPlan?.priceUgx ?? 0;
  const activeCheckoutLabel = currentPassPlan?.label ?? 'No pass plans configured';
  const formattedActivePrice = currentPassPlan
    ? `${formatAmountText(activeAmount)} ${activeCurrency}`
    : 'Unavailable';
  const gatewayDisplayName = activeGateway?.name || 'Payment Gateway';
  const remainingTimedText = hasActiveTimedPass ? formatCountdown(passExpiresAtMs - nowMs) : null;

  const activeReceipt = confirmedReceipt ?? externalReceipt ?? null;

  if (checkoutUrl && !activeReceipt) {
    const splitPct = splitProgress
      ? Math.min(100, Math.round((splitProgress.paidAmount / Math.max(splitProgress.totalAmount, 0.01)) * 100))
      : 0;
    return (
      <div
        className="fixed inset-0 z-[60] flex flex-col bg-[#1f140c] text-white"
        role="dialog"
        aria-modal="true"
        aria-labelledby="subscribe-modal-title"
      >
        <div className="flex items-center justify-between gap-2 px-3 sm:px-5 py-2.5 pt-[calc(0.625rem+env(safe-area-inset-top))] bg-[#121216] border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => clearPendingCheckoutState()}
              aria-label="Back to plans and prices"
              className="w-10 h-10 rounded-full bg-[#1c1c22] hover:bg-[#27272f] text-zinc-200 hover:text-white flex items-center justify-center transition-colors shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h2 id="subscribe-modal-title" className="font-display text-sm sm:text-base font-bold text-white truncate">
                {splitProgress
                  ? `${gatewayDisplayName} · Payment ${splitProgress.currentPart} of ${splitProgress.totalParts}`
                  : `${gatewayDisplayName} Checkout`}
              </h2>
              <p className="text-[11px] text-zinc-400 truncate tabular-nums">
                {splitProgress
                  ? `${activeCheckoutLabel} · Step ${formatAmountText(splitProgress.trancheAmount)} ${activeCurrency} · Total ${formatAmountText(splitProgress.totalAmount)} ${activeCurrency}`
                  : `${activeCheckoutLabel} · ${formattedActivePrice}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {phone.trim() && (
              <button
                type="button"
                onClick={() => void copyTextToClipboard(formatLocalClipboardPhone(phone))}
                title={`Copy phone number to paste into ${gatewayDisplayName}`}
                className="h-9 px-3 rounded-full bg-[#1c1c22] hover:bg-[#27272f] border border-white/15 text-xs font-medium text-zinc-200 hover:text-white inline-flex items-center gap-1.5 transition-colors shrink-0 tabular-nums"
              >
                <span>{formatLocalClipboardPhone(phone)}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                clearPendingCheckoutState({ forgetPending: false });
                onClose();
              }}
              aria-label="Close checkout"
              className="w-10 h-10 rounded-full bg-[#1c1c22] hover:bg-[#27272f] text-zinc-400 hover:text-white flex items-center justify-center transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {splitProgress && (
          <div className="px-3 sm:px-5 py-2 bg-[#121216] border-b border-white/10 shrink-0 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums">
              <span className="text-zinc-100 font-medium">
                Auto-split to match {gatewayDisplayName} limit · Part {splitProgress.currentPart} of {splitProgress.totalParts} ({formatAmountText(splitProgress.trancheAmount)} {activeCurrency} now)
              </span>
              <span className="text-zinc-400">
                Paid {formatAmountText(splitProgress.paidAmount)} / {formatAmountText(splitProgress.totalAmount)} {activeCurrency}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[var(--brand-ink)] to-[var(--brand-secondary)] transition-all duration-300"
                style={{ width: `${splitPct}%` }}
              />
            </div>
          </div>
        )}

        <div className="relative flex-1 min-h-0 w-full bg-white">
          {(!isIframeLoaded || isAdvancingSplit) && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2.5 bg-[#1f140c] text-xs text-zinc-300 px-4 text-center">
              <span className="h-6 w-6 animate-spin rounded-full border-2 border-brand border-t-transparent" />
              <span>
                {isAdvancingSplit && splitProgress
                  ? `Loading next installment (${splitProgress.currentPart + 1} of ${splitProgress.totalParts})…`
                  : splitProgress
                  ? `Loading ${gatewayDisplayName} payment ${splitProgress.currentPart} of ${splitProgress.totalParts} inside app…`
                  : `Loading ${gatewayDisplayName} checkout inside app…`}
              </span>
              {iframeTimedOut && !isAdvancingSplit && checkoutUrl && (
                <a
                  href={checkoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 hover:bg-white/15 px-3.5 py-1.5 text-[11px] font-medium text-zinc-100 transition-colors"
                >
                  <ExternalLink className="w-3 h-3 text-brand-bright shrink-0" />
                  <span>Taking too long? Open checkout in browser</span>
                </a>
              )}
            </div>
          )}
          <iframe
            key={orderToken || checkoutUrl}
            name="calmaleng-checkout-frame"
            src={checkoutUrl}
            title={`${gatewayDisplayName} In-App Checkout`}
            onLoad={() => {
              setIsIframeLoaded(true);
              setIframeTimedOut(false);
            }}
            allow="payment *; clipboard-read *; clipboard-write *"
            className="w-full h-full border-0 bg-white"
          />
        </div>

        {(error || insufficientBalanceNotice) && (
          <div className="px-4 py-2.5 bg-[#121216] border-t border-white/10 pb-[calc(0.625rem+env(safe-area-inset-bottom))] shrink-0">
            {insufficientBalanceNotice ? (
              <div className="flex items-center justify-between gap-3" role="alert">
                <div className="flex items-start gap-2 min-w-0">
                  <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="text-xs text-amber-200 leading-snug">
                    <span className="font-semibold text-amber-300">{insufficientBalanceNotice.title}: </span>
                    {insufficientBalanceNotice.message}
                  </p>
                </div>
                {currentPassPlan && (
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => {
                      setInsufficientBalanceNotice(null);
                      onDismissFailure?.();
                      void startCheckoutForPlan(currentPassPlan.id);
                    }}
                    className="h-8 px-3 rounded-full bg-brand hover:brightness-110 disabled:opacity-60 text-brand-foreground text-xs font-semibold whitespace-nowrap shrink-0 transition-all"
                  >
                    Try Again
                  </button>
                )}
              </div>
            ) : (
              <p className="text-xs text-rose-400" role="alert">{error}</p>
            )}
          </div>
        )}
      </div>
    );
  }

  const handleCloseModal = () => {
    const keepPending =
      Boolean(checkoutUrl) ||
      isAwaitingPushConfirmation ||
      Boolean(userUidRef.current && readPendingPaymentState(userUidRef.current));
    clearPendingCheckoutState({ forgetPending: !keepPending });
    setConfirmedReceipt(null);
    setInsufficientBalanceNotice(null);
    setModalStep('plans');
    onDismissReceipt?.();
    onDismissFailure?.();
    onClose();
  };

  if (isAwaitingPushConfirmation && !activeReceipt) {
    const splitPct = splitProgress
      ? Math.min(100, Math.round((splitProgress.paidAmount / Math.max(splitProgress.totalAmount, 0.01)) * 100))
      : 0;
    const displayPhone = phone.trim() ? `+256 ${stripUgandaCountryCode(phone)}` : '';
    const waitedSecs = pushWaitStartedAtMs
      ? Math.max(0, Math.floor((pushWaitNowMs - pushWaitStartedAtMs) / 1000))
      : 0;
    const waitedText = `${Math.floor(waitedSecs / 60)}:${(waitedSecs % 60).toString().padStart(2, '0')}`;
    const currentAmountText = splitProgress
      ? `${formatAmountText(splitProgress.trancheAmount)} ${activeCurrency}`
      : formattedActivePrice;

    const handleManualVerifyNow = async () => {
      if (!orderToken || isManualChecking) return;
      setIsManualChecking(true);
      setError('');
      try {
        const signal = pollControllerRef.current?.signal ?? new AbortController().signal;
        await checkPendingPayment(orderToken, providerReferenceRef.current, signal);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to check payment status right now.');
      } finally {
        setIsManualChecking(false);
      }
    };

    return (
      <div
        className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-md p-0 sm:p-4 md:p-6"
        role="dialog"
        aria-modal="true"
        aria-labelledby="subscribe-modal-title"
      >
        <div
          className="w-full max-w-[440px] max-h-[92dvh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] glass-panel-strong text-foreground p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-5"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => {
                  clearPendingCheckoutState();
                  setModalStep('phone');
                }}
                aria-label="Cancel and change phone number"
                className="w-10 h-10 rounded-full bg-surface hover:bg-surface-hover border border-subtle text-muted hover:text-foreground shadow-sm flex items-center justify-center transition-colors shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <h2 id="subscribe-modal-title" className="font-display text-lg font-bold text-foreground truncate">
                  {splitProgress
                    ? `Payment ${splitProgress.currentPart} of ${splitProgress.totalParts}`
                    : 'Confirm Payment'}
                </h2>
                <p className="text-xs text-muted truncate">
                  Secured by {gatewayDisplayName} · {activeCurrency}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCloseModal}
              aria-label="Close payment waiting screen"
              className="w-10 h-10 rounded-full bg-surface hover:bg-surface-hover border border-subtle text-muted hover:text-foreground shadow-sm flex items-center justify-center transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-col items-center text-center py-2 space-y-4">
            <div className="relative flex items-center justify-center w-20 h-20">
              <span
                className="absolute inset-0 rounded-full border-4 border-brand/20"
                aria-hidden="true"
              />
              <span
                className="absolute inset-0 rounded-full border-4 border-brand border-t-transparent animate-spin"
                aria-hidden="true"
              />
              <Smartphone className="w-7 h-7 text-brand-ink" aria-hidden="true" />
            </div>

            <div className="space-y-1.5">
              <p className="text-base sm:text-lg font-bold text-foreground">
                {isAdvancingSplit && splitProgress
                  ? `Sending prompt ${splitProgress.currentPart + 1} of ${splitProgress.totalParts}…`
                  : 'Waiting for payment confirmation'}
              </p>
              <p className="text-xs sm:text-[13px] text-muted leading-relaxed max-w-[330px] mx-auto">
                {displayPhone
                  ? `Check your phone (${displayPhone}) and enter your Mobile Money PIN to approve ${currentAmountText}.`
                  : `Check your phone and enter your Mobile Money PIN to approve ${currentAmountText}.`}
              </p>
              <p className="text-[11px] font-medium text-muted tabular-nums pt-0.5 inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Waiting · {waitedText}</span>
              </p>
            </div>
          </div>

          {splitProgress && (
            <div className="rounded-2xl glass-panel p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                <span className="font-semibold text-foreground">
                  Part {splitProgress.currentPart} of {splitProgress.totalParts}
                </span>
                <span className="text-muted">
                  Paid {formatAmountText(splitProgress.paidAmount)} / {formatAmountText(splitProgress.totalAmount)} {activeCurrency}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-surface-hover overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[var(--brand-ink)] to-[var(--brand-secondary)] transition-all duration-300"
                  style={{ width: `${splitPct}%` }}
                />
              </div>
            </div>
          )}

          {currentPassPlan && (
            <div className="rounded-2xl glass-panel p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground truncate">
                  {currentPassPlan.label} Plan
                </p>
                <p className="text-[11px] text-muted truncate">
                  Updates automatically once confirmed
                </p>
              </div>
              <p className="text-sm font-extrabold text-foreground tabular-nums shrink-0">
                {currentAmountText}
              </p>
            </div>
          )}

          {error && (
            <p className="text-xs text-rose-600 dark:text-rose-400 font-medium text-center" role="alert">
              {error}
            </p>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={isManualChecking || !orderToken || isAdvancingSplit}
              onClick={() => void handleManualVerifyNow()}
              className="w-full h-11 sm:h-12 rounded-full bg-brand hover:brightness-110 disabled:opacity-60 text-brand-foreground text-sm font-bold shadow-lg shadow-black/15 inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
            >
              {isManualChecking ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Checking confirmation…</span>
                </>
              ) : (
                <span>I&apos;ve Approved — Check Now</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                clearPendingCheckoutState();
                setModalStep('phone');
              }}
              className="w-full h-10 rounded-full bg-surface hover:bg-surface-hover border border-subtle text-xs font-semibold text-foreground shadow-sm transition-colors"
            >
              Change Number
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isPhoneStep = !activeReceipt && !isAdmin && modalStep === 'phone';

  if (modalStep === 'plans' && !activeReceipt && !isAdmin) {
    return (
      <div
        className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 backdrop-blur-md p-3 sm:p-4 overflow-y-auto"
        onClick={handleCloseModal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="subscribe-modal-title"
      >
        <div
          className="w-full max-w-[440px] sm:max-w-[460px] max-h-[92dvh] overflow-y-auto rounded-[28px] glass-panel-strong text-foreground p-5 sm:p-6 space-y-4 relative"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={handleCloseModal}
            aria-label="Close subscription modal"
            className="absolute top-4 right-4 w-9 h-9 rounded-full bg-surface hover:bg-surface-hover border border-subtle text-muted hover:text-foreground shadow-sm flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="pt-1 px-8 text-center">
            <h2 id="subscribe-modal-title" className="font-display text-2xl font-bold tracking-tight text-foreground">
              Choose Your Plan
            </h2>
            <p className="mt-1.5 text-xs sm:text-[13px] text-muted">
              {targetMovie
                ? (() => {
                    const partCode = extractPartCode(targetMovie.title);
                    return partCode
                      ? `Choose a pass to unlock ${partCode}`
                      : 'Choose a pass to unlock this title';
                  })()
                : 'Get unlimited access to all movies and TV series'}
            </p>
          </div>

          {hasFullCatalogPass && (
            <div className="p-3.5 rounded-2xl bg-emerald-500/12 border border-emerald-600/30 dark:border-emerald-400/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                  Active Unlimited Pass
                </p>
                <p className="text-sm font-bold text-foreground tabular-nums">
                  {activePlanLabel ?? 'All Movies Pass'}
                </p>
                <p className="text-[11px] text-emerald-900/80 dark:text-emerald-200/90">
                  1080p HD streaming and offline downloads are unlocked across all movies and series.
                </p>
              </div>
              <button
                type="button"
                disabled={isLoading}
                onClick={async () => {
                  setIsLoading(true);
                  try {
                    await onCancelPlan();
                    handleCloseModal();
                  } finally {
                    setIsLoading(false);
                  }
                }}
                className="h-9 px-3.5 rounded-full bg-surface hover:bg-surface-hover border border-emerald-600/35 dark:border-emerald-400/40 text-xs font-medium text-emerald-800 dark:text-emerald-200 whitespace-nowrap shrink-0 transition-colors shadow-sm"
              >
                {isLoading ? 'Updating...' : 'Cancel Subscription'}
              </button>
            </div>
          )}

          {(hasActiveTimedPass || unlockedMovies.length > 0) && !hasFullCatalogPass && (
            <div className="p-3.5 rounded-2xl bg-emerald-500/12 border border-emerald-600/30 dark:border-emerald-400/35 space-y-1.5">
              {hasActiveTimedPass && remainingTimedText && (
                <>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-emerald-800 dark:text-emerald-300 inline-flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                      {activePlanLabel || 'Streaming Pass Active'}
                    </span>
                    <span className="font-bold text-foreground tabular-nums">
                      {remainingTimedText} left
                    </span>
                  </div>
                  <p className="text-[11px] text-emerald-900/80 dark:text-emerald-200/90">
                    {isWatchOnlyTimedPass
                      ? 'Full HD watching is unlocked across all movies and series (without downloading). Upgrade to Per Movie or Agent Pass to download.'
                      : 'Full HD watching and direct device downloads are unlocked across all movies and series.'}
                  </p>
                </>
              )}
              {unlockedMovies.length > 0 && (
                <p className="text-xs text-emerald-900/85 dark:text-emerald-200 flex items-center gap-1.5">
                  <Film className="w-3.5 h-3.5 shrink-0 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
                  <span>
                    {unlockedMovies.length} {unlockedMovies.length === 1 ? 'title' : 'titles'} unlocked for watching &amp; download. Upgrade anytime.
                  </span>
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-x-3 gap-y-2 pt-1">
            {PLAN_BENEFITS.map((benefit) => (
              <div key={benefit} className="flex items-start gap-1.5 text-[11px] sm:text-xs text-foreground leading-snug">
                <Check className="w-3.5 h-3.5 text-brand-ink shrink-0 mt-0.5" strokeWidth={2.5} aria-hidden="true" />
                <span>{benefit}</span>
              </div>
            ))}
          </div>

          {plans.length === 0 ? (
            <div className="p-4 rounded-2xl glass-panel text-center text-xs text-muted">
              No subscription plans are currently available. Ask an admin to add a plan.
            </div>
          ) : (
            <div
              className={`grid gap-2.5 sm:gap-3 pt-3 ${
                plans.length === 1
                  ? 'grid-cols-1'
                  : plans.length === 2
                  ? 'grid-cols-2'
                  : 'grid-cols-3'
              }`}
            >
              {plans.map((plan, index) => {
                const Icon = getPlanIcon(plan, index, plans.length);
                const isSelected = selectedPlan === plan.id;
                const isHighlighted = Boolean(plan.tag);
                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => {
                      setSelectedPlan(plan.id);
                      setError('');
                      setInsufficientBalanceNotice(null);
                      onDismissFailure?.();
                      setModalStep('phone');
                    }}
                    title={plan.subtitle}
                    aria-label={`${plan.label} — UGX ${formatAmountText(plan.priceUgx)}${plan.subtitle ? `. ${plan.subtitle}` : ''}`}
                    className={`relative min-h-[104px] flex flex-col items-center justify-center text-center rounded-2xl bg-surface hover:bg-surface-hover px-2 py-3.5 sm:px-3 sm:py-4 border transition-all duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                      isSelected
                        ? 'border-brand ring-1 ring-brand/40 shadow-md'
                        : isHighlighted
                        ? 'border-brand/50 shadow-sm hover:border-brand hover:shadow-md'
                        : 'border-subtle shadow-sm hover:border-brand/50 hover:shadow-md'
                    }`}
                  >
                    {plan.tag && (
                      <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 rounded-full bg-brand px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-brand-foreground whitespace-nowrap leading-none shadow-sm">
                        {plan.tag}
                      </span>
                    )}
                    <Icon
                      className="w-5 h-5 text-brand-ink shrink-0"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                    <span className="mt-2 text-[11px] sm:text-xs font-medium text-muted leading-tight line-clamp-2">
                      {plan.label}
                    </span>
                    <span className="mt-1 text-[13px] sm:text-sm font-extrabold text-foreground tabular-nums whitespace-nowrap">
                      UGX {formatAmountText(plan.priceUgx)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {!activeGateway && !isGatewayLoading && (isGatewaySetupUnlocked || isAdmin) && onOpenGatewaySetup && (
            <div className="rounded-2xl glass-panel p-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground">
                  {isGatewaySetupUnlocked ? 'First-time payment setup' : 'Payment credentials needed'}
                </p>
                <p className="text-[11px] text-muted">
                  {isGatewaySetupUnlocked
                    ? 'Connect your payment provider’s API keys to enable checkout.'
                    : 'Re-enter your payment provider’s API keys on this server to enable checkout.'}
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenGatewaySetup}
                className="h-9 px-3 rounded-xl border border-brand/40 bg-brand/15 hover:bg-brand/25 text-xs font-semibold text-brand-ink whitespace-nowrap shrink-0 transition-colors"
              >
                Set up gateway
              </button>
            </div>
          )}

          <p className="text-[11px] sm:text-xs text-center text-muted pt-1">
            {activeGateway
              ? `Powered by ${gatewayDisplayName} \u2022 ${
                  activeGateway.checkoutMode === 'push'
                    ? 'Enter your phone number to pay'
                    : 'Mobile money & card payments accepted'
                }`
              : 'Mobile money & card payments accepted'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-md p-0 sm:p-4 md:p-6"
      onClick={handleCloseModal}
      role="dialog"
      aria-modal="true"
      aria-labelledby="subscribe-modal-title"
    >
      <div
        className={`w-full ${
          isPhoneStep ? 'max-w-[440px]' : 'max-w-lg'
        } max-h-[92dvh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] glass-panel-strong text-foreground p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-4 transition-[max-width] duration-200`}
        onClick={(e) => e.stopPropagation()}
      >
        {activeReceipt ? (
          <>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="subscribe-modal-title" className="font-display text-xl font-bold text-foreground">
                  Payment Confirmed
                </h2>
                <p className="mt-0.5 text-xs text-muted">
                  Your transaction has been verified with {gatewayDisplayName}.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                aria-label="Close subscription modal"
                className="w-10 h-10 rounded-full bg-surface hover:bg-surface-hover border border-subtle text-muted hover:text-foreground shadow-sm flex items-center justify-center transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-500/12 border border-emerald-600/30 dark:border-emerald-400/35 space-y-1.5">
                <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300 inline-flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5" strokeWidth={2.5} aria-hidden="true" />
                  {activeReceipt.completedPaymentIds && activeReceipt.completedPaymentIds.length > 1
                    ? `Verified across ${activeReceipt.completedPaymentIds.length} Installments`
                    : activeReceipt.planId === 'custom-amount' || !activeReceipt.planId
                    ? 'Verified Transaction'
                    : 'Unlocked & Ready'}
                </p>
                <p className="text-2xl font-extrabold text-foreground tabular-nums">
                  {formatAmountText(activeReceipt.amount)} {activeReceipt.currency}
                </p>
                <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-200">
                  {activeReceipt.planLabel}
                </p>
                {activeReceipt.planId && activeReceipt.planId !== 'custom-amount' && (
                  <p className="text-xs text-emerald-900/85 dark:text-emerald-100/90 leading-relaxed">
                    {(() => {
                      if (activeReceipt.accessType === 'per-movie') {
                        return activeReceipt.movieTitle
                          ? `${activeReceipt.movieTitle} is unlocked for watching & download.`
                          : 'Your selected movie is unlocked for watching & download.';
                      }
                      const matchedPlan = plans.find((p) => p.id === activeReceipt.planId);
                      const receiptIsWatchOnly = isWatchOnlyPlan(
                        matchedPlan ?? activeReceipt.planId,
                        activeReceipt.planLabel
                      );
                      return receiptIsWatchOnly
                        ? 'All movies & series are unlocked for watching (without downloading).'
                        : 'All movies & series are unlocked for watching & download.';
                    })()}
                  </p>
                )}
                <p className="text-[11px] font-mono text-emerald-800 dark:text-emerald-300/90 break-all pt-1">
                  {activeReceipt.completedPaymentIds && activeReceipt.completedPaymentIds.length > 1
                    ? `References: ${activeReceipt.completedPaymentIds.join(', ')}`
                    : `Reference: ${activeReceipt.paymentId}`}
                </p>
              </div>
              {activeReceipt.planId === 'custom-amount' || !activeReceipt.planId ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmedReceipt(null);
                      setModalStep('plans');
                      onDismissReceipt?.();
                    }}
                    className="w-full h-11 rounded-full bg-surface hover:bg-surface-hover border border-subtle text-xs font-semibold text-foreground shadow-sm transition-colors"
                  >
                    New Payment
                  </button>
                  <button
                    type="button"
                    onClick={handleCloseModal}
                    className="w-full h-11 rounded-full bg-brand hover:brightness-110 text-brand-foreground text-sm font-semibold shadow-sm transition-all active:scale-[0.98]"
                  >
                    Done
                  </button>
                </div>
              ) : activeReceipt.accessType === 'music-upload' ? (
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="w-full h-11 rounded-full bg-brand hover:brightness-110 text-brand-foreground text-sm font-semibold shadow-sm transition-all active:scale-[0.98]"
                >
                  Done
                </button>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={handleCloseModal}
                    className="w-full h-11 rounded-full bg-surface hover:bg-surface-hover border border-subtle text-xs font-semibold text-foreground shadow-sm transition-colors"
                  >
                    Done
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const receipt = activeReceipt;
                      setConfirmedReceipt(null);
                      setModalStep('plans');
                      onDismissReceipt?.();
                      if (onWatchNow) {
                        onWatchNow(receipt);
                      } else {
                        onClose();
                      }
                    }}
                    className="w-full h-11 rounded-full bg-brand hover:brightness-110 text-brand-foreground text-sm font-bold shadow-sm inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
                  >
                    <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                    Watch Now
                  </button>
                </div>
              )}
            </div>
          </>
        ) : isAdmin ? (
          <>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="subscribe-modal-title" className="font-display text-xl font-bold text-foreground">
                  Wanluomovies Pass
                </h2>
                <p className="mt-0.5 text-xs text-muted">
                  Admin account &middot; All titles are unlocked.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                aria-label="Close subscription modal"
                className="w-10 h-10 rounded-full bg-surface hover:bg-surface-hover border border-subtle text-muted hover:text-foreground shadow-sm flex items-center justify-center transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-500/12 border border-emerald-600/30 dark:border-emerald-400/35 space-y-1">
                <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                  Admin Free Access Active
                </p>
                <p className="text-[11px] leading-relaxed text-emerald-900/85 dark:text-emerald-200/90">
                  All movies, series episodes, and downloads are free on your admin account.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                className="w-full h-11 rounded-full bg-brand hover:brightness-110 text-brand-foreground text-sm font-semibold shadow-sm transition-all active:scale-[0.98]"
              >
                Done
              </button>
            </div>
          </>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setInsufficientBalanceNotice(null);
                    onDismissFailure?.();
                    setModalStep('plans');
                  }}
                  aria-label="Back to plans"
                  className="w-10 h-10 rounded-full bg-surface hover:bg-surface-hover border border-subtle text-muted hover:text-foreground shadow-sm flex items-center justify-center transition-colors shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div className="min-w-0">
                  <h2 id="subscribe-modal-title" className="font-display text-lg sm:text-xl font-bold text-foreground truncate">
                    {user ? (activeGateway?.phoneRequired ? 'Enter Phone Number' : 'Confirm Payment') : 'Confirm Plan'}
                  </h2>
                  <p className="text-xs text-muted truncate">
                    {user
                      ? `Secured by ${gatewayDisplayName} · ${activeCurrency}`
                      : 'Sign in next to complete your payment'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                aria-label="Close subscription modal"
                className="w-10 h-10 rounded-full bg-surface hover:bg-surface-hover border border-subtle text-muted hover:text-foreground shadow-sm flex items-center justify-center transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {currentPassPlan && (
              <div className="rounded-2xl glass-panel p-4 text-center space-y-1">
                <p className="text-xs sm:text-sm font-medium text-muted">
                  {currentPassPlan.label} Plan
                </p>
                <p className="text-2xl font-extrabold text-foreground tabular-nums">
                  UGX {formatAmountText(currentPassPlan.priceUgx)}
                </p>
                <p className="text-[11px] text-muted">
                  {currentPassPlan.accessType === 'per-movie'
                    ? (() => {
                        const partCode = extractPartCode(resolvedSelectedMovie?.title);
                        const mins = currentPassPlan.durationMinutes;
                        const durationText =
                          mins && mins > 0
                            ? mins % 1440 === 0
                              ? ` for ${mins / 1440} ${mins === 1440 ? 'day' : 'days'}`
                              : mins % 60 === 0
                              ? ` for ${mins / 60} ${mins === 60 ? 'hour' : 'hours'}`
                              : ` for ${mins} min`
                            : '';
                        return partCode
                          ? `Full HD watching & offline downloads for ${partCode}${durationText}`
                          : `Full HD watching & offline downloads for your selected title${durationText}`;
                      })()
                    : currentPassPlan.subtitle ||
                      (isWatchOnlyPlan(currentPassPlan, currentPassPlan.label)
                        ? 'Full HD watching across all movies and series (without downloading)'
                        : 'Full HD watching & offline downloads across all movies and series')}
                </p>
              </div>
            )}

            {user && activeGateway && (
              <div className="space-y-3">
                <div>
                  <label htmlFor="payment-phone" className="block text-xs sm:text-sm font-semibold text-foreground">
                    Phone Number ({activeGateway.phoneRequired ? 'required' : 'optional'})
                  </label>
                  <div className="mt-1.5 flex items-stretch overflow-hidden rounded-xl border border-subtle bg-surface-strong shadow-sm focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/30">
                    <span
                      aria-hidden="true"
                      className="flex items-center border-r border-subtle bg-surface px-3 text-base sm:text-lg font-semibold text-foreground tabular-nums select-none shrink-0"
                    >
                      +256
                    </span>
                    <input
                      id="payment-phone"
                      type="tel"
                      inputMode="numeric"
                      autoComplete="tel-national"
                      maxLength={15}
                      required={activeGateway.phoneRequired}
                      disabled={isLoading}
                      value={phone}
                      onChange={(event) => {
                        const next = stripUgandaCountryCode(event.target.value);
                        setError('');
                        setInsufficientBalanceNotice(null);
                        onDismissFailure?.();
                        setPhone(next);
                        savePhone(next);
                      }}
                      placeholder="771234567"
                      className="h-11 sm:h-12 w-full min-w-0 bg-transparent px-3 text-base sm:text-lg text-foreground placeholder:text-muted tabular-nums focus:outline-none disabled:opacity-60"
                    />
                  </div>
                </div>
              </div>
            )}

            {insufficientBalanceNotice ? (
              <div
                className="rounded-2xl bg-amber-500/12 border border-amber-500/35 p-3.5 space-y-2.5"
                role="alert"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle
                    className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                      {insufficientBalanceNotice.title}
                    </p>
                    <p className="text-xs text-amber-900/85 dark:text-amber-100/90 leading-relaxed">
                      {insufficientBalanceNotice.message}
                    </p>
                  </div>
                </div>
                {currentPassPlan && (
                  <button
                    type="button"
                    disabled={isLoading || (Boolean(user) && (isGatewayLoading || !activeGateway))}
                    onClick={() => {
                      setInsufficientBalanceNotice(null);
                      setError('');
                      onDismissFailure?.();
                      void startCheckoutForPlan(currentPassPlan.id);
                    }}
                    className="h-9 px-4 rounded-full bg-brand hover:brightness-110 disabled:opacity-60 text-brand-foreground text-xs font-bold shadow-sm transition-all active:scale-[0.98]"
                  >
                    {isLoading ? 'Retrying…' : 'Try Again'}
                  </button>
                )}
              </div>
            ) : (
              (gatewayError || error) && (
                <p className="text-xs text-rose-600 dark:text-rose-400 font-medium" role="alert">
                  {error || gatewayError}
                </p>
              )
            )}

            {!activeGateway && !isGatewayLoading && (isGatewaySetupUnlocked || isAdmin) && onOpenGatewaySetup && (
              <div className="rounded-2xl glass-panel p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-foreground">
                    {isGatewaySetupUnlocked ? 'First-time payment setup' : 'Payment credentials needed'}
                  </p>
                  <p className="text-[11px] text-muted">
                    {isGatewaySetupUnlocked
                      ? 'Connect your payment provider’s API keys to enable checkout.'
                      : 'Re-enter your payment provider’s API keys on this server to enable checkout.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenGatewaySetup}
                  className="h-10 px-3.5 rounded-xl border border-brand/40 bg-brand/15 hover:bg-brand/25 text-xs font-semibold text-brand-ink whitespace-nowrap shrink-0 transition-colors"
                >
                  Set up payment gateway
                </button>
              </div>
            )}

            <button
              type="button"
              disabled={
                !currentPassPlan ||
                isLoading ||
                (Boolean(user) && (isGatewayLoading || !activeGateway)) ||
                (currentPassPlan.accessType === 'per-movie' && !resolvedSelectedMovie)
              }
              onClick={() => currentPassPlan && void startCheckoutForPlan(currentPassPlan.id)}
              className="sticky bottom-0 z-10 w-full h-11 sm:h-12 rounded-full bg-brand hover:brightness-110 disabled:opacity-60 text-brand-foreground text-sm font-bold tabular-nums shadow-lg shadow-black/15 inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
            >
              {isLoading && (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
              )}
              <span>
                {!currentPassPlan
                  ? 'No price plans available'
                  : !user
                  ? `Continue to Login · UGX ${formatAmountText(activeAmount)}`
                  : isLoading
                  ? activeGateway?.checkoutMode === 'redirect'
                    ? `Starting ${gatewayDisplayName} checkout…`
                    : 'Sending payment prompt…'
                  : isGatewayLoading
                  ? 'Loading payment option…'
                  : !activeGateway
                  ? 'Payments unavailable'
                  : activeGateway.checkoutMode === 'redirect'
                  ? `Continue to ${gatewayDisplayName} · UGX ${formatAmountText(activeAmount)}`
                  : `Pay UGX ${formatAmountText(activeAmount)}`}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

