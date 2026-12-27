import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X, Check, Clock, Film, ArrowLeft, Zap, Star, Crown, Play, ExternalLink, Copy, RefreshCw } from 'lucide-react';
import { User } from 'firebase/auth';
import { CatalogItem } from '../data/catalog';
import {
  PlanAccessType,
  PricingPlan,
  UgandaPlanId,
} from '../services/firestoreService';
import type { ActivePaymentGateway } from '../data/paymentGateways';
import {
  startPaymentGatewayCheckout,
  verifyPaymentGatewayCheckout,
  type CheckoutPlanId,
  type ClientSplitPaymentProgress,
} from '../services/paymentGatewayService';
import { reportFailedPayment } from '../services/failedPaymentService';
import { extractPartCode } from '../utils/mediaPart';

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

function formatPaymentFailureMessage(status: string, reason?: string | null): string {
  const cleanReason = typeof reason === 'string' ? reason.trim() : '';
  const combined = `${status} ${cleanReason}`.toUpperCase();
  if (/INSUFFICIENT|LOW_BALANCE|NOT_ENOUGH_FUNDS/.test(combined)) {
    return 'Payment failed due to insufficient mobile money balance. Top up and try again.';
  }
  if (/INVALID_PIN|WRONG_PIN|INCORRECT_PIN/.test(combined)) {
    return 'Payment failed because an incorrect PIN was entered. Please try again.';
  }
  if (/CANCEL|REJECT|DECLIN/.test(combined)) {
    return 'The payment prompt was cancelled or declined on your phone. Please try again to complete checkout.';
  }
  if (/TIMEOUT|TIMED OUT|EXPIR/.test(combined)) {
    return 'The payment request expired before it was approved. Please try again and confirm the prompt on your phone.';
  }
  if (/PAYER_NOT_FOUND|NOT_REGISTERED|INVALID_NUMBER|INVALID_PHONE/.test(combined)) {
    return 'This phone number is not registered for mobile money or could not be reached. Check the number and try again.';
  }
  if (/LIMIT/.test(combined)) {
    return 'This payment exceeded your mobile money transaction limit. Try a smaller amount or contact your network provider.';
  }
  if (/VALIDATION_ERROR/.test(combined)) {
    const detail = cleanReason
      .replace(/^VALIDATION_ERROR\s*[-:]\s*/i, '')
      .replace(/^VALIDATION_ERROR$/i, '')
      .trim();
    if (detail) {
      const withPeriod = /[.!?]$/.test(detail) ? detail : `${detail}.`;
      return `The payment details were rejected: ${withPeriod} Check your phone number and try again.`;
    }
    return 'The payment details were rejected by the mobile money network. Verify your MTN or Airtel number (e.g. 0771 234 567) and try again.';
  }
  if (cleanReason && cleanReason.toUpperCase() !== status.toUpperCase()) {
    const withPeriod = /[.!?]$/.test(cleanReason) ? cleanReason : `${cleanReason}.`;
    return `The payment was not completed: ${withPeriod} You can try again or contact support if you were charged.`;
  }
  return 'The payment was not completed. You can try again or contact support if you were charged.';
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
  onConsumeAutoStart?: () => void;
  onDismissReceipt?: () => void;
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
  onConsumeAutoStart,
  onDismissReceipt,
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
  const [phone, setPhone] = useState(() => readSavedPhone());
  const [selectedNetwork, setSelectedNetwork] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [isIframeLoaded, setIsIframeLoaded] = useState(false);
  const [iframeTimedOut, setIframeTimedOut] = useState(false);
  const [isWaitingForPayment, setIsWaitingForPayment] = useState(false);
  const [error, setError] = useState('');
  const [orderToken, setOrderToken] = useState<string | null>(null);
  const [providerReference, setProviderReference] = useState<string | undefined>(undefined);
  const [splitProgress, setSplitProgress] = useState<ClientSplitPaymentProgress | null>(null);
  const [isAdvancingSplit, setIsAdvancingSplit] = useState(false);
  const [isManualChecking, setIsManualChecking] = useState(false);
  const [manualCheckNote, setManualCheckNote] = useState('');
  const [copiedReference, setCopiedReference] = useState(false);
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

  const clearPendingCheckoutState = useCallback(() => {
    pollControllerRef.current?.abort();
    pollControllerRef.current = null;
    pollOrderTokenRef.current = null;
    inFlightVerifyRef.current = null;
    splitTokenRef.current = null;
    setSplitProgress(null);
    setIsAdvancingSplit(false);
    setCheckoutUrl(null);
    setIsIframeLoaded(false);
    setIframeTimedOut(false);
    setIsWaitingForPayment(false);
    setOrderToken(null);
    setProviderReference(undefined);
    setManualCheckNote('');
    setCopiedReference(false);
    setError('');
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem('calmaleng-pending-payment');
    }
  }, []);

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
      clearPendingCheckoutState();
      setConfirmedReceipt(null);
      setModalStep('plans');
      return;
    }
    if (externalReceipt) {
      setConfirmedReceipt(externalReceipt);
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

    if (draftPlanId && plans.some((p) => p.id === draftPlanId)) {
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
    targetMovie,
    preferredPlan,
    plans,
    onConsumeAutoStart,
    clearPendingCheckoutState,
  ]);

  useEffect(() => {
    completedTokensRef.current.clear();
    clearPendingCheckoutState();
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
        if (result.verified && result.planId && result.planLabel && result.amount !== null && result.paymentId) {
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
              setProviderReference(nextPayment.providerReference);
              setOrderToken(nextPayment.orderToken);

              if (nextPayment.mode === 'redirect' && nextPayment.redirectUrl) {
                setCheckoutUrl(nextPayment.redirectUrl);
                setIsIframeLoaded(false);
                setIsWaitingForPayment(false);
                window.sessionStorage.setItem(
                  'calmaleng-pending-payment',
                  JSON.stringify({
                    token: nextPayment.orderToken,
                    providerReference: nextPayment.providerReference,
                    phone: phoneRef.current.trim(),
                    redirectUrl: nextPayment.redirectUrl,
                  })
                );
              } else {
                setCheckoutUrl(null);
                setIsWaitingForPayment(true);
                window.sessionStorage.setItem(
                  'calmaleng-pending-payment',
                  JSON.stringify({
                    token: nextPayment.orderToken,
                    providerReference: nextPayment.providerReference,
                    phone: phoneRef.current.trim(),
                  })
                );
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

          const finalAmount = result.totalAmount ?? result.amount;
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
            resolvedAccessType === 'per-movie' ? resolvedSelectedMovieRef.current : null;
          const activationMovieId =
            resolvedAccessType === 'per-movie'
              ? result.movieId ?? perMovieTarget?.id
              : result.movieId ?? undefined;
          const activationMovieTitle =
            resolvedAccessType === 'per-movie'
              ? result.movieTitle ?? perMovieTarget?.title
              : result.movieTitle ?? undefined;

          try {
            await onActivateRef.current(result.planId, result.planLabel, finalAmount, result.paymentId, {
              movieId: activationMovieId,
              movieTitle: activationMovieTitle,
              accessType: resolvedAccessType,
              durationMinutes: resolvedDurationMinutes,
            });
          } catch (err) {
            console.error('Subscription persistence warning:', err);
          }
          clearPendingCheckoutState();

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
          };
          if (resolvedAccessType !== 'music-upload' && onWatchNowRef.current) {
            onWatchNowRef.current(receipt, { autoUnlocked: true });
            return true;
          }
          setConfirmedReceipt(receipt);
          return true;
        }
        const normalizedStatus = result.status.toUpperCase();
        if (
          [
            'FAILED',
            'FAILURE',
            'REJECTED',
            'CANCELLED',
            'CANCELED',
            'TIMEOUT',
            'EXPIRED',
            'TF',
            'REVERSED',
          ].includes(normalizedStatus)
        ) {
          completedTokensRef.current.add(token);
          const failedPlan = plansRef.current.find((p) => p.id === (result.planId || activePlanIdRef.current));
          const failureMessage = formatPaymentFailureMessage(normalizedStatus, result.reason);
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
          setError(failureMessage);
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
        while (!controller.signal.aborted) {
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
            if (consecutiveErrors >= 2) {
              const msg = err instanceof Error ? err.message : 'Unable to check payment status right now.';
              setError(msg);
            }
          }
          await new Promise<void>((resolve) => {
            const timer = window.setTimeout(resolve, 3500);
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
    [checkPendingPayment]
  );

  const handleManualCheckPayment = useCallback(async () => {
    if (!orderToken || isManualChecking) return;
    setIsManualChecking(true);
    setManualCheckNote('');
    setError('');
    try {
      const signal = pollControllerRef.current?.signal ?? new AbortController().signal;
      const complete = await checkPendingPayment(
        orderToken,
        providerReferenceRef.current,
        signal
      );
      if (!complete) {
        setManualCheckNote(
          'Still waiting for confirmation from the mobile money network. If you already approved the prompt, wait a few seconds and check again.'
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to verify payment status right now. Please try again.'
      );
    } finally {
      setIsManualChecking(false);
    }
  }, [orderToken, isManualChecking, checkPendingPayment]);

  const hasPendingCheckout = Boolean(checkoutUrl || isWaitingForPayment);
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
    return () => {
      pollControllerRef.current?.abort();
      pollControllerRef.current = null;
      pollOrderTokenRef.current = null;
    };
  }, [isOpen, hasPendingCheckout, orderToken, startPollingStatus]);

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
        setError('Enter a valid Uganda mobile number (e.g. 0771 234 567 or 0751 234 567).');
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
        setOrderToken(payment.orderToken);
        setProviderReference(payment.providerReference);

        if (payment.mode === 'redirect' && payment.redirectUrl) {
          setCheckoutUrl(payment.redirectUrl);
          setIsIframeLoaded(false);
          setIsWaitingForPayment(false);
          window.sessionStorage.setItem(
            'calmaleng-pending-payment',
            JSON.stringify({
              token: payment.orderToken,
              providerReference: payment.providerReference,
              phone: cleanPhone,
              redirectUrl: payment.redirectUrl,
            })
          );
          return;
        }

        setCheckoutUrl(null);
        setIsWaitingForPayment(true);
        window.sessionStorage.setItem(
          'calmaleng-pending-payment',
          JSON.stringify({
            token: payment.orderToken,
            providerReference: payment.providerReference,
            phone: cleanPhone,
          })
        );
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

  if (checkoutUrl) {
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
              onClick={clearPendingCheckoutState}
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
                clearPendingCheckoutState();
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

        {error && (
          <div className="px-4 py-2.5 bg-[#121216] border-t border-white/10 pb-[calc(0.625rem+env(safe-area-inset-bottom))] shrink-0">
            <p className="text-xs text-rose-400" role="alert">{error}</p>
          </div>
        )}
      </div>
    );
  }

  const handleCloseModal = () => {
    clearPendingCheckoutState();
    setConfirmedReceipt(null);
    setModalStep('plans');
    onDismissReceipt?.();
    onClose();
  };

  const isPhoneStep =
    !confirmedReceipt && !isWaitingForPayment && !isAdmin && modalStep === 'phone';

  if (modalStep === 'plans' && !confirmedReceipt && !isWaitingForPayment && !isAdmin) {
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
                    Full HD watching and direct device downloads are unlocked across all movies and series.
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

          {!activeGateway && !isGatewayLoading && isGatewaySetupUnlocked && onOpenGatewaySetup && (
            <div className="rounded-2xl glass-panel p-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground">First-time payment setup</p>
                <p className="text-[11px] text-muted">
                  Connect your payment provider’s API keys to enable checkout.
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
        {confirmedReceipt ? (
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
                  {confirmedReceipt.completedPaymentIds && confirmedReceipt.completedPaymentIds.length > 1
                    ? `Verified across ${confirmedReceipt.completedPaymentIds.length} Installments`
                    : confirmedReceipt.planId === 'custom-amount' || !confirmedReceipt.planId
                    ? 'Verified Transaction'
                    : 'Unlocked & Ready'}
                </p>
                <p className="text-2xl font-extrabold text-foreground tabular-nums">
                  {formatAmountText(confirmedReceipt.amount)} {confirmedReceipt.currency}
                </p>
                <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-200">
                  {confirmedReceipt.planLabel}
                </p>
                {confirmedReceipt.planId && confirmedReceipt.planId !== 'custom-amount' && (
                  <p className="text-xs text-emerald-900/85 dark:text-emerald-100/90 leading-relaxed">
                    {confirmedReceipt.accessType === 'per-movie'
                      ? confirmedReceipt.movieTitle
                        ? `${confirmedReceipt.movieTitle} is unlocked for watching & download.`
                        : 'Your selected movie is unlocked for watching & download.'
                      : 'All movies & series are unlocked for watching & download.'}
                  </p>
                )}
                <p className="text-[11px] font-mono text-emerald-800 dark:text-emerald-300/90 break-all pt-1">
                  {confirmedReceipt.completedPaymentIds && confirmedReceipt.completedPaymentIds.length > 1
                    ? `References: ${confirmedReceipt.completedPaymentIds.join(', ')}`
                    : `Reference: ${confirmedReceipt.paymentId}`}
                </p>
              </div>
              {confirmedReceipt.planId === 'custom-amount' || !confirmedReceipt.planId ? (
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
              ) : confirmedReceipt.accessType === 'music-upload' ? (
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
                      const receipt = confirmedReceipt;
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
        ) : isWaitingForPayment ? (
          <>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="subscribe-modal-title" className="font-display text-xl font-bold text-foreground">
                  Waiting for payment
                </h2>
                <p className="mt-0.5 text-xs text-muted">
                  {activeGateway?.name || gatewayDisplayName} &middot; {activeCheckoutLabel} &middot; {formattedActivePrice}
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
              <div className="rounded-2xl glass-panel p-4 space-y-2.5">
                <div className="flex items-center gap-2.5">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand border-t-transparent shrink-0" />
                  <p className="text-sm font-semibold text-foreground">
                    {splitProgress
                      ? `Approve payment ${splitProgress.currentPart} of ${splitProgress.totalParts} on your phone`
                      : 'Approve the request on your phone'}
                  </p>
                </div>
                <p className="text-xs leading-relaxed text-muted">
                  {gatewayDisplayName} is verifying your{' '}
                  {splitProgress
                    ? `${formatAmountText(splitProgress.trancheAmount)} ${activeCurrency} (Paid ${formatAmountText(splitProgress.paidAmount)} / ${formatAmountText(splitProgress.totalAmount)} ${activeCurrency})`
                    : formattedActivePrice}{' '}
                  payment{phone ? ` for ${phone}` : ''}. Keep this window open while we confirm your transaction.
                </p>
                {providerReference && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-subtle bg-surface/60 px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-[10px] uppercase tracking-wider text-muted">Transaction Reference</p>
                      <p className="truncate font-mono text-[11px] font-medium text-foreground" title={providerReference}>
                        {providerReference}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void copyTextToClipboard(providerReference).then((ok) => {
                          if (ok) {
                            setCopiedReference(true);
                            window.setTimeout(() => setCopiedReference(false), 1800);
                          }
                        });
                      }}
                      className="h-7 px-2.5 rounded-lg border border-subtle bg-surface-strong hover:bg-surface-hover text-[11px] font-medium text-foreground inline-flex items-center gap-1 shrink-0 transition-colors"
                    >
                      {copiedReference ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3 text-muted" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
              {manualCheckNote && (
                <p className="text-xs text-muted leading-relaxed" role="status">
                  {manualCheckNote}
                </p>
              )}
              {error && <p className="text-xs text-rose-600 dark:text-rose-400 font-medium" role="alert">{error}</p>}
              <button
                type="button"
                disabled={isManualChecking || !orderToken}
                onClick={() => void handleManualCheckPayment()}
                className="w-full h-11 rounded-full bg-brand hover:brightness-110 disabled:opacity-60 text-brand-foreground text-xs font-bold shadow-sm inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isManualChecking ? 'animate-spin' : ''}`} />
                <span>{isManualChecking ? 'Checking payment status…' : 'Check Payment Status'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  clearPendingCheckoutState();
                  setModalStep('plans');
                }}
                className="w-full h-11 rounded-full bg-surface hover:bg-surface-hover border border-subtle text-xs font-semibold text-foreground shadow-sm transition-colors"
              >
                Back to plans
              </button>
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
                    : currentPassPlan.subtitle || 'Full HD watching & offline downloads across all movies and series'}
                </p>
              </div>
            )}

            {user && activeGateway && (
              <div className="space-y-3">
                <div>
                  <label htmlFor="payment-phone" className="block text-xs sm:text-sm font-semibold text-foreground">
                    Phone Number ({activeGateway.phoneRequired ? 'required' : 'optional'})
                  </label>
                  <input
                    id="payment-phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel-national"
                    required={activeGateway.phoneRequired}
                    value={phone}
                    onChange={(event) => {
                      const next = event.target.value;
                      setError('');
                      setPhone(next);
                      savePhone(next);
                    }}
                    placeholder="e.g. 0771 234 567"
                    className="mt-1.5 h-11 sm:h-12 w-full rounded-xl border border-subtle bg-surface-strong px-3.5 text-base sm:text-lg text-foreground placeholder:text-muted tabular-nums shadow-sm focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/30"
                  />
                  <p className="text-xs text-muted mt-1.5">
                    {(() => {
                      const detected =
                        activeGateway.networks.length > 1 && phone.trim()
                          ? detectUgandaNetwork(phone)
                          : undefined;
                      if (detected) {
                        const label = detected === 'airtel' ? 'Airtel Money' : 'MTN MoMo';
                        return `Detected network: ${label} · We will send a payment approval prompt to this number.`;
                      }
                      return activeGateway.checkoutMode === 'push'
                        ? 'We will send a payment approval prompt to this number.'
                        : `Prefills your phone number inside ${gatewayDisplayName} checkout.`;
                    })()}
                  </p>
                </div>
              </div>
            )}

            {(gatewayError || error) && <p className="text-xs text-rose-600 dark:text-rose-400 font-medium" role="alert">{error || gatewayError}</p>}

            {!activeGateway && !isGatewayLoading && isGatewaySetupUnlocked && onOpenGatewaySetup && (
              <div className="rounded-2xl glass-panel p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-foreground">First-time payment setup</p>
                  <p className="text-[11px] text-muted">
                    Connect your payment provider’s API keys to enable checkout.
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
              className="sticky bottom-0 z-10 w-full h-11 sm:h-12 rounded-full bg-brand hover:brightness-110 disabled:opacity-60 text-brand-foreground text-sm font-bold tabular-nums shadow-lg shadow-black/15 transition-all active:scale-[0.98]"
            >
              {!currentPassPlan
                ? 'No price plans available'
                : !user
                ? `Continue to Login · UGX ${formatAmountText(activeAmount)}`
                : isLoading
                ? `Starting ${gatewayDisplayName} checkout…`
                : isGatewayLoading
                ? 'Loading payment option…'
                : !activeGateway
                ? 'Payments unavailable'
                : activeGateway.checkoutMode === 'redirect'
                ? `Continue to ${gatewayDisplayName} · UGX ${formatAmountText(activeAmount)}`
                : `Pay UGX ${formatAmountText(activeAmount)}`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

