import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X, Check, Clock, Film, ArrowLeft, Copy, Zap, Star, Crown, Music, Play, ExternalLink } from 'lucide-react';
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
  if (/^07\d{8}$/.test(digits)) return `+256${digits.slice(1)}`;
  if (/^2567\d{8}$/.test(digits)) return `+${digits}`;
  if (/^7\d{8}$/.test(digits)) return `+256${digits}`;
  return null;
}

function formatUgandaDisplayPhone(raw: string): string {
  const e164 = normalizeUgandaPhone(raw);
  if (!e164) return raw.trim();
  const local = e164.slice(4);
  return `+256 ${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
}

function inferUgandaNetwork(raw: string): 'mtn' | 'airtel' | null {
  const digits = raw.replace(/\D/g, '');
  const local = digits.startsWith('256')
    ? digits.slice(3)
    : digits.startsWith('0')
    ? digits.slice(1)
    : digits;
  if (/^(77|78|76|39)/.test(local)) return 'mtn';
  if (/^(70|75|74|20)/.test(local)) return 'airtel';
  return null;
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
  if (plan.accessType === 'music-upload') return Music;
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
  onWatchNow?: (receipt: ConfirmedCustomPaymentReceipt) => void;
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
  const plans = pricingPlans;

  const [selectedPlan, setSelectedPlan] = useState<UgandaPlanId>(() => {
    const defaultPlan =
      plans.find((p) => Boolean(p.tag)) ??
      plans.find((p) => p.accessType === 'all-movies') ??
      plans[0];
    return defaultPlan?.id ?? '';
  });
  const [modalStep, setModalStep] = useState<'plans' | 'phone'>('plans');
  const [paymentMethod, setPaymentMethod] = useState<'mobile' | 'card'>('mobile');
  const [confirmedReceipt, setConfirmedReceipt] = useState<ConfirmedCustomPaymentReceipt | null>(null);
  const [phone, setPhone] = useState(() => readSavedPhone());
  const [phoneCopied, setPhoneCopied] = useState(false);
  const [network, setNetwork] = useState<'mtn' | 'airtel'>(
    () => inferUgandaNetwork(readSavedPhone()) || 'mtn'
  );
  const [isLoading, setIsLoading] = useState(false);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [isIframeLoaded, setIsIframeLoaded] = useState(false);
  const [isWaitingForPayment, setIsWaitingForPayment] = useState(false);
  const [error, setError] = useState('');
  const [orderToken, setOrderToken] = useState<string | null>(null);
  const [providerReference, setProviderReference] = useState<string | undefined>(undefined);
  const [splitProgress, setSplitProgress] = useState<ClientSplitPaymentProgress | null>(null);
  const [isAdvancingSplit, setIsAdvancingSplit] = useState(false);
  const wasOpenRef = useRef(false);
  const pollControllerRef = useRef<AbortController | null>(null);
  const pollOrderTokenRef = useRef<string | null>(null);
  const splitTokenRef = useRef<string | null>(null);
  const activePlanIdRef = useRef<CheckoutPlanId>('single-movie');
  const phoneRef = useRef(phone);
  const networkRef = useRef(network);
  const activeGatewayRef = useRef(activeGateway);
  const targetMovieRef = useRef(targetMovie);
  const resolvedSelectedMovieRef = useRef<{ id: string; title: string } | null>(null);
  const onActivateRef = useRef(onActivate);
  const plansRef = useRef(plans);
  const providerReferenceRef = useRef(providerReference);
  const inFlightVerifyRef = useRef<{
    token: string;
    reference: string | undefined;
    promise: Promise<boolean>;
  } | null>(null);
  const completedTokensRef = useRef<Set<string>>(new Set());
  phoneRef.current = phone;
  networkRef.current = network;
  activeGatewayRef.current = activeGateway;
  targetMovieRef.current = targetMovie;
  onActivateRef.current = onActivate;
  plansRef.current = plans;
  providerReferenceRef.current = providerReference;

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
    setIsWaitingForPayment(false);
    setOrderToken(null);
    setProviderReference(undefined);
    setPhoneCopied(false);
    setError('');
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem('calmaleng-pending-payment');
    }
  }, []);

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      completedTokensRef.current.clear();
      clearPendingCheckoutState();
      setConfirmedReceipt(null);
      setModalStep('plans');
      setPaymentMethod('mobile');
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
              const nextPayment = await startPaymentGatewayCheckout(activePlanIdRef.current, {
                splitToken: result.nextSplitToken,
                phone: phoneRef.current.trim() || undefined,
                network: activeGatewayRef.current?.networks.length ? networkRef.current : undefined,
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
          setConfirmedReceipt({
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
          });
          return true;
        }
        if (['FAILED', 'REJECTED', 'CANCELLED', 'TF', 'REVERSED'].includes(result.status.toUpperCase())) {
          completedTokensRef.current.add(token);
          clearPendingCheckoutState();
          setError('The payment was not completed. You can try again or contact support if you were charged.');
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
        while (!controller.signal.aborted) {
          try {
            const complete = await checkPendingPayment(
              token,
              providerReferenceRef.current,
              controller.signal
            );
            if (complete) return;
          } catch {
            if (controller.signal.aborted) return;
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

  const handleCopyPhone = useCallback(async (rawPhone: string) => {
    const clean = rawPhone.trim();
    if (!clean) return;
    const copied = await copyTextToClipboard(clean);
    if (copied) {
      setPhoneCopied(true);
    }
  }, []);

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
      const supportsCardToggle = Boolean(
        activeGateway.checkoutMode === 'redirect' && !activeGateway.phoneRequired
      );
      const effectiveMethod = supportsCardToggle ? paymentMethod : 'mobile';
      const cleanPhone = effectiveMethod === 'mobile' ? phone.trim() : '';
      const requiresMobilePrompt =
        effectiveMethod === 'mobile' &&
        (activeGateway.phoneRequired || activeGateway.id === 'nardopay');
      if (requiresMobilePrompt && !cleanPhone) {
        setError('Enter your MTN MoMo or Airtel Money number before continuing.');
        return;
      }
      const normalizedUgandaPhone = cleanPhone ? normalizeUgandaPhone(cleanPhone) : null;
      if (requiresMobilePrompt && !normalizedUgandaPhone) {
        setError('Enter a valid Uganda mobile number (e.g. 0771 234 567 or 0751 234 567).');
        return;
      }
      const checkoutPhone = normalizedUgandaPhone || cleanPhone;

      if (cleanPhone) {
        savePhone(cleanPhone);
        void copyTextToClipboard(checkoutPhone).then((copied) => {
          if (copied) setPhoneCopied(true);
        });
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
          network:
            effectiveMethod === 'mobile' && activeGateway.networks.length ? network : undefined,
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
        setError(err instanceof Error ? err.message : 'Unable to start this payment.');
      } finally {
        setIsLoading(false);
      }
    },
    [
      plans,
      user,
      activeGateway,
      gatewayError,
      paymentMethod,
      phone,
      network,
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
  const gatewayDisplayName = activeGateway?.name || 'NardoPay';
  const remainingTimedText = hasActiveTimedPass ? formatCountdown(passExpiresAtMs - nowMs) : null;

  if (checkoutUrl) {
    const splitPct = splitProgress
      ? Math.min(100, Math.round((splitProgress.paidAmount / Math.max(splitProgress.totalAmount, 0.01)) * 100))
      : 0;
    return (
      <div
        className="fixed inset-0 z-[60] flex flex-col bg-[#09090b] text-white"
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
                onClick={() => void handleCopyPhone(phone)}
                title={`Copy phone number for ${gatewayDisplayName}`}
                className="h-9 px-3 rounded-full bg-[#1c1c22] hover:bg-[#27272f] border border-[#ea580c]/60 text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors tabular-nums"
              >
                {phoneCopied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[#f97316] shrink-0" />
                )}
                <span className="max-w-[115px] truncate">{phone.trim()}</span>
                <span className="text-[10px] text-[#f97316] font-semibold">
                  {phoneCopied ? 'Copied' : 'Copy'}
                </span>
              </button>
            )}
            <a
              href={checkoutUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={`Open ${gatewayDisplayName} checkout in a new tab`}
              className="h-9 px-3 rounded-full bg-[#1c1c22] hover:bg-[#27272f] border border-white/15 text-xs font-medium text-zinc-200 hover:text-white inline-flex items-center gap-1.5 transition-colors shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[#f97316] shrink-0" />
              <span className="hidden sm:inline">Open in new tab</span>
            </a>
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
          <div className="px-3 sm:px-5 py-2 bg-[#16161b] border-b border-white/10 shrink-0 space-y-1.5">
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
                className="h-full rounded-full bg-gradient-to-r from-[#ea580c] to-[#f97316] transition-all duration-300"
                style={{ width: `${splitPct}%` }}
              />
            </div>
          </div>
        )}

        <div className="relative flex-1 min-h-0 w-full bg-white">
          {(!isIframeLoaded || isAdvancingSplit) && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-[#09090b] text-xs text-zinc-300 px-4 text-center">
              <span className="h-6 w-6 animate-spin rounded-full border-2 border-[#ea580c] border-t-transparent" />
              <span>
                {isAdvancingSplit && splitProgress
                  ? `Loading next installment (${splitProgress.currentPart + 1} of ${splitProgress.totalParts})…`
                  : splitProgress
                  ? `Loading ${gatewayDisplayName} payment ${splitProgress.currentPart} of ${splitProgress.totalParts}…`
                  : `Loading ${gatewayDisplayName} checkout…`}
              </span>
            </div>
          )}
          <iframe
            key={orderToken || checkoutUrl}
            name="calmaleng-checkout-frame"
            src={checkoutUrl}
            title={`${gatewayDisplayName} Checkout`}
            onLoad={() => setIsIframeLoaded(true)}
            allow="payment *; clipboard-write *"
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
    setPaymentMethod('mobile');
    onDismissReceipt?.();
    onClose();
  };

  const isPhoneStep =
    !confirmedReceipt && !isWaitingForPayment && !isAdmin && modalStep === 'phone';
  const supportsCardToggle = Boolean(
    activeGateway && activeGateway.checkoutMode === 'redirect' && !activeGateway.phoneRequired
  );
  const effectivePaymentMethod = supportsCardToggle ? paymentMethod : 'mobile';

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
          className="w-full max-w-[440px] sm:max-w-[460px] max-h-[92dvh] overflow-y-auto rounded-[28px] bg-[#f4f5f8] text-slate-900 border border-white/80 p-5 sm:p-6 shadow-2xl space-y-4 relative"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={handleCloseModal}
            aria-label="Close subscription modal"
            className="absolute top-4 right-4 w-9 h-9 rounded-full bg-white hover:bg-slate-50 border border-slate-200/80 text-slate-600 hover:text-slate-900 shadow-sm flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="pt-1 px-8 text-center">
            <h2 id="subscribe-modal-title" className="font-display text-2xl font-bold tracking-tight text-slate-900">
              Choose Your Plan
            </h2>
            <p className="mt-1.5 text-xs sm:text-[13px] text-slate-500">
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
            <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-emerald-800">
                  Active Unlimited Pass
                </p>
                <p className="text-sm font-bold text-emerald-950 tabular-nums">
                  {activePlanLabel ?? 'All Movies Pass'}
                </p>
                <p className="text-[11px] text-emerald-700">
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
                className="h-9 px-3.5 rounded-full bg-white hover:bg-slate-50 border border-emerald-300 text-xs font-medium text-emerald-800 whitespace-nowrap shrink-0 transition-colors shadow-sm"
              >
                {isLoading ? 'Updating...' : 'Cancel Subscription'}
              </button>
            </div>
          )}

          {(hasActiveTimedPass || unlockedMovies.length > 0) && !hasFullCatalogPass && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-1.5">
              {hasActiveTimedPass && remainingTimedText && (
                <>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-emerald-800 inline-flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                      {activePlanLabel || 'Streaming Pass Active'}
                    </span>
                    <span className="font-bold text-emerald-950 tabular-nums">
                      {remainingTimedText} left
                    </span>
                  </div>
                  <p className="text-[11px] text-emerald-700">
                    Full HD watching and direct device downloads are unlocked across all movies and series.
                  </p>
                </>
              )}
              {unlockedMovies.length > 0 && (
                <p className="text-xs text-emerald-700 flex items-center gap-1.5">
                  <Film className="w-3.5 h-3.5 shrink-0 text-emerald-800" aria-hidden="true" />
                  <span>
                    {unlockedMovies.length} {unlockedMovies.length === 1 ? 'title' : 'titles'} unlocked for watching &amp; download. Upgrade anytime.
                  </span>
                </p>
              )}
            </div>
          )}

          {hasMusicUploadPass && musicUploadExpiresAtMs > nowMs && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-emerald-800">
                Music Upload Pass Active
              </span>
              <span className="text-emerald-700 tabular-nums">
                Expires {new Date(musicUploadExpiresAtMs).toLocaleDateString()}
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-x-3 gap-y-2 pt-1">
            {PLAN_BENEFITS.map((benefit) => (
              <div key={benefit} className="flex items-start gap-1.5 text-[11px] sm:text-xs text-slate-700 leading-snug">
                <Check className="w-3.5 h-3.5 text-[#ea580c] shrink-0 mt-0.5" strokeWidth={2.5} aria-hidden="true" />
                <span>{benefit}</span>
              </div>
            ))}
          </div>

          {plans.length === 0 ? (
            <div className="p-4 rounded-2xl bg-white border border-slate-200/80 text-center text-xs text-slate-500 shadow-sm">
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
                    className={`relative min-h-[104px] flex flex-col items-center justify-center text-center rounded-2xl bg-white px-2 py-3.5 sm:px-3 sm:py-4 border transition-all duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c] ${
                      isSelected
                        ? 'border-[#ea580c] ring-1 ring-[#ea580c]/30 shadow-md'
                        : isHighlighted
                        ? 'border-slate-200/90 shadow-sm hover:border-[#ea580c]/50 hover:shadow-md'
                        : 'border-slate-200/80 shadow-sm hover:border-slate-300 hover:shadow-md'
                    }`}
                  >
                    {plan.tag && (
                      <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 rounded-full bg-[#ea580c] px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white whitespace-nowrap leading-none shadow-sm">
                        {plan.tag}
                      </span>
                    )}
                    <Icon
                      className="w-5 h-5 text-[#ea580c] shrink-0"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                    <span className="mt-2 text-[11px] sm:text-xs font-medium text-slate-600 leading-tight line-clamp-2">
                      {plan.label}
                    </span>
                    <span className="mt-1 text-[13px] sm:text-sm font-extrabold text-slate-950 tabular-nums whitespace-nowrap">
                      UGX {formatAmountText(plan.priceUgx)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {!activeGateway && !isGatewayLoading && isGatewaySetupUnlocked && onOpenGatewaySetup && (
            <div className="rounded-2xl border border-slate-200 bg-white p-3 flex items-center justify-between gap-3 shadow-sm">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900">First-time payment setup</p>
                <p className="text-[11px] text-slate-500">
                  Connect your payment provider’s API keys to enable checkout.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenGatewaySetup}
                className="h-9 px-3 rounded-xl border border-[#ea580c]/30 bg-orange-50 hover:bg-orange-100 text-xs font-semibold text-[#ea580c] whitespace-nowrap shrink-0 transition-colors"
              >
                Set up gateway
              </button>
            </div>
          )}

          <p className="text-[11px] sm:text-xs text-center text-slate-500 pt-1">
            Powered by {gatewayDisplayName} &bull; MTN MoMo &amp; Airtel Money accepted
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
        } max-h-[92dvh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-[#f4f5f8] text-slate-900 border border-white/80 p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 shadow-2xl space-y-4 transition-[max-width] duration-200`}
        onClick={(e) => e.stopPropagation()}
      >
        {confirmedReceipt ? (
          <>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="subscribe-modal-title" className="font-display text-xl font-bold text-slate-900">
                  Payment Confirmed
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Your transaction has been verified with {gatewayDisplayName}.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                aria-label="Close subscription modal"
                className="w-10 h-10 rounded-full bg-white hover:bg-slate-50 border border-slate-200/80 text-slate-600 hover:text-slate-900 shadow-sm flex items-center justify-center transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-1.5">
                <p className="text-xs font-semibold text-emerald-800 inline-flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 text-emerald-600" strokeWidth={2.5} aria-hidden="true" />
                  {confirmedReceipt.completedPaymentIds && confirmedReceipt.completedPaymentIds.length > 1
                    ? `Verified across ${confirmedReceipt.completedPaymentIds.length} Installments`
                    : confirmedReceipt.planId === 'custom-amount' || !confirmedReceipt.planId
                    ? 'Verified Transaction'
                    : 'Unlocked & Ready'}
                </p>
                <p className="text-2xl font-extrabold text-slate-950 tabular-nums">
                  {formatAmountText(confirmedReceipt.amount)} {confirmedReceipt.currency}
                </p>
                <p className="text-xs font-semibold text-emerald-950">
                  {confirmedReceipt.planLabel}
                </p>
                {confirmedReceipt.planId && confirmedReceipt.planId !== 'custom-amount' && (
                  <p className="text-xs text-emerald-800 leading-relaxed">
                    {confirmedReceipt.accessType === 'per-movie'
                      ? confirmedReceipt.movieTitle
                        ? `${confirmedReceipt.movieTitle} is unlocked for watching & download.`
                        : 'Your selected movie is unlocked for watching & download.'
                      : confirmedReceipt.accessType === 'music-upload'
                      ? 'Your music upload pass is now active.'
                      : 'All movies & series are unlocked for watching & download.'}
                  </p>
                )}
                <p className="text-[11px] font-mono text-emerald-700 break-all pt-1">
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
                    className="w-full h-11 rounded-full bg-white hover:bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 shadow-sm transition-colors"
                  >
                    New Payment
                  </button>
                  <button
                    type="button"
                    onClick={handleCloseModal}
                    className="w-full h-11 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-sm font-semibold shadow-sm transition-all active:scale-[0.98]"
                  >
                    Done
                  </button>
                </div>
              ) : confirmedReceipt.accessType === 'music-upload' ? (
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="w-full h-11 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-sm font-semibold shadow-sm transition-all active:scale-[0.98]"
                >
                  Done
                </button>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={handleCloseModal}
                    className="w-full h-11 rounded-full bg-white hover:bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 shadow-sm transition-colors"
                  >
                    Done
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const receipt = confirmedReceipt;
                      setConfirmedReceipt(null);
                      setModalStep('plans');
                      setPaymentMethod('mobile');
                      onDismissReceipt?.();
                      if (onWatchNow) {
                        onWatchNow(receipt);
                      } else {
                        onClose();
                      }
                    }}
                    className="w-full h-11 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-sm font-bold shadow-sm inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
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
                <h2 id="subscribe-modal-title" className="font-display text-xl font-bold text-slate-900">
                  Waiting for payment
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {activeGateway?.name || gatewayDisplayName} &middot; {activeCheckoutLabel} &middot; {formattedActivePrice}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                aria-label="Close subscription modal"
                className="w-10 h-10 rounded-full bg-white hover:bg-slate-50 border border-slate-200/80 text-slate-600 hover:text-slate-900 shadow-sm flex items-center justify-center transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm space-y-2">
                <div className="flex items-center gap-2.5">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#ea580c] border-t-transparent shrink-0" />
                  <p className="text-sm font-semibold text-slate-900">
                    {splitProgress
                      ? `Approve payment ${splitProgress.currentPart} of ${splitProgress.totalParts} on your phone`
                      : 'Approve the request on your phone'}
                  </p>
                </div>
                <p className="text-xs leading-relaxed text-slate-600">
                  {activeGateway?.name} sent a payment prompt for{' '}
                  {splitProgress
                    ? `${formatAmountText(splitProgress.trancheAmount)} ${activeCurrency} (Paid ${formatAmountText(splitProgress.paidAmount)} / ${formatAmountText(splitProgress.totalAmount)} ${activeCurrency})`
                    : formattedActivePrice}{' '}
                  to {phone}. Keep this window open while we confirm the provider response.
                </p>
              </div>
              {error && <p className="text-xs text-rose-600 font-medium" role="alert">{error}</p>}
              <button
                type="button"
                onClick={() => {
                  clearPendingCheckoutState();
                  setModalStep('plans');
                }}
                className="w-full h-11 rounded-full bg-white hover:bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 shadow-sm transition-colors"
              >
                Back to plans
              </button>
            </div>
          </>
        ) : isAdmin ? (
          <>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="subscribe-modal-title" className="font-display text-xl font-bold text-slate-900">
                  Wanluomovies Pass
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Admin account &middot; All titles are unlocked.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                aria-label="Close subscription modal"
                className="w-10 h-10 rounded-full bg-white hover:bg-slate-50 border border-slate-200/80 text-slate-600 hover:text-slate-900 shadow-sm flex items-center justify-center transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-1">
                <p className="text-xs font-semibold text-emerald-800">
                  Admin Free Access Active
                </p>
                <p className="text-[11px] leading-relaxed text-emerald-700">
                  All movies, series episodes, and downloads are free on your admin account.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                className="w-full h-11 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-sm font-semibold shadow-sm transition-all active:scale-[0.98]"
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
                  className="w-10 h-10 rounded-full bg-white hover:bg-slate-50 border border-slate-200/80 text-slate-600 hover:text-slate-900 shadow-sm flex items-center justify-center transition-colors shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div className="min-w-0">
                  <h2 id="subscribe-modal-title" className="font-display text-lg sm:text-xl font-bold text-slate-900 truncate">
                    {user ? 'Enter Phone Number' : 'Confirm Plan'}
                  </h2>
                  <p className="text-xs text-slate-500 truncate">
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
                className="w-10 h-10 rounded-full bg-white hover:bg-slate-50 border border-slate-200/80 text-slate-600 hover:text-slate-900 shadow-sm flex items-center justify-center transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {currentPassPlan && (
              <div className="rounded-2xl border border-slate-200/80 bg-white p-4 text-center shadow-sm space-y-1">
                <p className="text-xs sm:text-sm font-medium text-slate-500">
                  {currentPassPlan.label} Plan
                </p>
                <p className="text-2xl font-extrabold text-slate-950 tabular-nums">
                  UGX {formatAmountText(currentPassPlan.priceUgx)}
                </p>
                <p className="text-[11px] text-slate-500">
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
                {supportsCardToggle && (
                  <div>
                    <span className="block text-xs sm:text-sm font-semibold text-slate-800">
                      Payment Method
                    </span>
                    <div className="grid grid-cols-2 gap-2 mt-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setError('');
                          setPaymentMethod('mobile');
                        }}
                        className={`min-h-[44px] rounded-xl border-2 px-3 py-2 text-xs sm:text-sm font-semibold transition-colors ${
                          effectivePaymentMethod === 'mobile'
                            ? 'border-[#ea580c] bg-orange-50 text-[#ea580c]'
                            : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'
                        }`}
                      >
                        Mobile Money
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setError('');
                          setPaymentMethod('card');
                        }}
                        className={`min-h-[44px] rounded-xl border-2 px-3 py-2 text-xs sm:text-sm font-semibold transition-colors ${
                          effectivePaymentMethod === 'card'
                            ? 'border-[#ea580c] bg-orange-50 text-[#ea580c]'
                            : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'
                        }`}
                      >
                        Card
                      </button>
                    </div>
                  </div>
                )}

                {effectivePaymentMethod === 'mobile' ? (
                  <div className="space-y-3">
                    {activeGateway.networks.length > 0 && (
                      <div>
                        <span className="block text-xs sm:text-sm font-semibold text-slate-800">
                          Choose Uganda Mobile Money Network
                        </span>
                        <div className="grid grid-cols-2 gap-2 mt-1.5">
                          {activeGateway.networks.map((item) => {
                            const isSelectedNet = network === item.id;
                            const prefixHint = item.id === 'mtn' ? '077 · 078 · 076' : '070 · 075 · 074';
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => {
                                  setError('');
                                  setNetwork(item.id);
                                }}
                                className={`min-h-[52px] rounded-xl border-2 px-3 py-2 text-left transition-colors ${
                                  isSelectedNet
                                    ? 'border-[#ea580c] bg-orange-50 text-slate-900'
                                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                                }`}
                              >
                                <span className={`block text-xs sm:text-sm font-bold ${isSelectedNet ? 'text-[#ea580c]' : 'text-slate-900'}`}>
                                  {item.label}
                                </span>
                                <span className="block text-[11px] text-slate-500 tabular-nums">
                                  {prefixHint}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div>
                      <label htmlFor="payment-phone" className="block text-xs sm:text-sm font-semibold text-slate-800">
                        Uganda Mobile Money Number
                      </label>
                      <input
                        id="payment-phone"
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel-national"
                        value={phone}
                        onChange={(event) => {
                          const next = event.target.value;
                          setError('');
                          setPhone(next);
                          savePhone(next);
                          const detected = inferUgandaNetwork(next);
                          if (detected) {
                            setNetwork(detected);
                          }
                        }}
                        placeholder="e.g. 0771 234 567"
                        className="mt-1.5 h-11 sm:h-12 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-base sm:text-lg text-slate-900 placeholder-slate-400 tabular-nums shadow-sm focus:outline-none focus:border-[#ea580c] focus:ring-2 focus:ring-[#ea580c]/20"
                      />
                      <p className="text-xs text-slate-500 mt-1.5">
                        {activeGateway.phoneRequired
                          ? 'Enter your MTN MoMo or Airtel Money number to receive the PIN prompt.'
                          : `We will pre-fill your ${network === 'mtn' ? 'MTN MoMo' : 'Airtel Money'} number and copy it before opening ${gatewayDisplayName}.`}
                      </p>
                    </div>

                    {normalizeUgandaPhone(phone) && !activeGateway.phoneRequired && (
                      <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-700 shadow-sm space-y-0.5">
                        <p className="font-semibold text-slate-900 tabular-nums">
                          Mobile Money Prompt Ready · {network === 'mtn' ? 'MTN MoMo' : 'Airtel Money'} ({formatUgandaDisplayPhone(phone)})
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Tap continue below to open {gatewayDisplayName} and approve the Mobile Money prompt on your phone.
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-xs text-slate-600 shadow-sm">
                    You will enter your card details securely on the {gatewayDisplayName} checkout page.
                  </p>
                )}
              </div>
            )}

            {(gatewayError || error) && <p className="text-xs text-rose-600 font-medium" role="alert">{error || gatewayError}</p>}

            {!activeGateway && !isGatewayLoading && isGatewaySetupUnlocked && onOpenGatewaySetup && (
              <div className="rounded-2xl border border-slate-200 bg-white p-3.5 flex items-center justify-between gap-3 shadow-sm">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900">First-time payment setup</p>
                  <p className="text-[11px] text-slate-500">
                    Connect your payment provider’s API keys to enable checkout.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenGatewaySetup}
                  className="h-10 px-3.5 rounded-xl border border-[#ea580c]/30 bg-orange-50 hover:bg-orange-100 text-xs font-semibold text-[#ea580c] whitespace-nowrap shrink-0 transition-colors"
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
              className="sticky bottom-0 z-10 w-full h-11 sm:h-12 rounded-full bg-[#ea580c] hover:bg-[#c2410c] disabled:opacity-60 text-white text-sm font-bold tabular-nums shadow-lg shadow-[#ea580c]/25 transition-all active:scale-[0.98]"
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
                : effectivePaymentMethod === 'mobile' && activeGateway.checkoutMode === 'redirect'
                ? `Continue to ${gatewayDisplayName} · UGX ${formatAmountText(activeAmount)}`
                : `Pay UGX ${formatAmountText(activeAmount)}`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

