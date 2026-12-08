import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X, Check, Clock, Film, ArrowLeft, Copy, Zap, Star, Crown, Music } from 'lucide-react';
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
  'Offline downloads (Per Movie)',
  'No ads interruption',
  'Access to all TV series',
  'Early access to new releases',
] as const;

function getPlanIcon(plan: PricingPlan, index: number) {
  if (plan.accessType === 'per-movie') return Film;
  if (plan.accessType === 'music-upload') return Music;
  if (plan.tag || plan.accessType === 'all-movies' || index >= 2) return Crown;
  if (index === 0) return Zap;
  return Star;
}

function getCompactPlanAccessNote(plan: PricingPlan): string {
  if (plan.accessType === 'per-movie') return '1 movie + DL';
  if (isWatchOnlyPlan(plan)) return 'Watch only';
  if (plan.accessType === 'music-upload') return 'Upload music';
  return 'Watch & DL all';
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
  onConsumeAutoStart,
  onDismissReceipt,
  onOpenGatewaySetup,
  onActivate,
  onCancelPlan,
  onRequireAuth,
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
  const [network, setNetwork] = useState<'mtn' | 'airtel'>('mtn');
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
  const activePlanIdRef = useRef<CheckoutPlanId>('watch-1-week');
  const phoneRef = useRef(phone);
  const networkRef = useRef(network);
  const activeGatewayRef = useRef(activeGateway);
  phoneRef.current = phone;
  networkRef.current = network;
  activeGatewayRef.current = activeGateway;

  const clearPendingCheckoutState = useCallback(() => {
    pollControllerRef.current?.abort();
    pollControllerRef.current = null;
    pollOrderTokenRef.current = null;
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
    clearPendingCheckoutState();
  }, [user?.uid, clearPendingCheckoutState]);

  const resolvedSelectedMovie = useMemo(() => {
    if (targetMovie) return targetMovie;
    const paidTitles = catalogItems.filter((item) => item.type !== 'live-tv' && item.type !== 'music');
    const candidate = paidTitles.find((item) => !unlockedMovies.includes(item.id)) ?? paidTitles[0];
    return candidate ? { id: candidate.id, title: candidate.title } : null;
  }, [catalogItems, targetMovie, unlockedMovies]);

  const checkPendingPayment = useCallback(
    async (
      token: string,
      reference: string | undefined,
      signal: AbortSignal
    ): Promise<boolean> => {
      const result = await verifyPaymentGatewayCheckout(
        token,
        reference,
        splitTokenRef.current || undefined
      );
      if (signal.aborted) return false;
      if (result.verified && result.planId && result.planLabel && result.amount !== null && result.paymentId) {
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
          });
          return true;
        }
        const matchedPlan = plans.find((p) => p.id === result.planId);
        await onActivate(result.planId, result.planLabel, finalAmount, result.paymentId, {
          movieId: result.movieId ?? undefined,
          movieTitle: result.movieTitle ?? undefined,
          accessType: result.accessType ?? matchedPlan?.accessType,
          durationMinutes: result.durationMinutes ?? matchedPlan?.durationMinutes,
        });
        clearPendingCheckoutState();
        onClose();
        return true;
      }
      if (['FAILED', 'REJECTED', 'CANCELLED', 'TF', 'REVERSED'].includes(result.status.toUpperCase())) {
        clearPendingCheckoutState();
        setError('The payment was not completed. You can try again or contact support if you were charged.');
        return true;
      }
      return false;
    },
    [clearPendingCheckoutState, onActivate, onClose, plans]
  );

  const startPollingStatus = useCallback(
    (token: string, reference: string | undefined) => {
      const controller = new AbortController();
      pollControllerRef.current?.abort();
      pollControllerRef.current = controller;
      pollOrderTokenRef.current = token;
      void (async () => {
        while (!controller.signal.aborted) {
          try {
            const complete = await checkPendingPayment(token, reference, controller.signal);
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

  useEffect(() => {
    if (!isOpen) {
      pollControllerRef.current?.abort();
      pollControllerRef.current = null;
      pollOrderTokenRef.current = null;
      setError('');
      return;
    }
    if ((checkoutUrl || isWaitingForPayment) && orderToken && pollOrderTokenRef.current !== orderToken) {
      startPollingStatus(orderToken, providerReference);
    }
    return () => {
      pollControllerRef.current?.abort();
      pollControllerRef.current = null;
      pollOrderTokenRef.current = null;
    };
  }, [isOpen, checkoutUrl, isWaitingForPayment, orderToken, providerReference, startPollingStatus]);

  useEffect(() => {
    if (!isOpen || !orderToken) return;
    const handleFrameMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const payload = event.data as { type?: string; providerReference?: string } | null;
      if (payload?.type !== 'calmaleng-payment-callback') return;
      const nextRef = payload.providerReference || providerReference;
      if (payload.providerReference) {
        setProviderReference(payload.providerReference);
      }
      const controller = new AbortController();
      void checkPendingPayment(orderToken, nextRef, controller.signal).catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to verify payment status.');
      });
    };
    window.addEventListener('message', handleFrameMessage);
    return () => window.removeEventListener('message', handleFrameMessage);
  }, [isOpen, orderToken, providerReference, checkPendingPayment]);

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
      if (activeGateway.phoneRequired && !cleanPhone) {
        setError('Enter the mobile-money phone number for this payment.');
        return;
      }

      if (cleanPhone) {
        savePhone(cleanPhone);
        void copyTextToClipboard(cleanPhone).then((copied) => {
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
          phone: cleanPhone || undefined,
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
  const gatewayDisplayName = activeGateway?.name || 'Pesapal';
  const remainingTimedText = hasActiveTimedPass ? formatCountdown(passExpiresAtMs - nowMs) : null;

  if (checkoutUrl) {
    const splitPct = splitProgress
      ? Math.min(100, Math.round((splitProgress.paidAmount / Math.max(splitProgress.totalAmount, 0.01)) * 100))
      : 0;
    return (
      <div
        className="fixed inset-0 z-[60] flex flex-col bg-[#0b1018] text-white"
        role="dialog"
        aria-modal="true"
        aria-labelledby="subscribe-modal-title"
      >
        <div className="flex items-center justify-between gap-2 px-3 sm:px-5 py-2.5 pt-[calc(0.625rem+env(safe-area-inset-top))] bg-[#131a26] border-b border-[#242e42] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={clearPendingCheckoutState}
              aria-label="Back to plans and prices"
              className="w-10 h-10 rounded-full bg-[#1b2333] hover:bg-[#242f45] text-[#cbd5e1] hover:text-white flex items-center justify-center transition-colors shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h2 id="subscribe-modal-title" className="font-display text-sm sm:text-base font-bold text-white truncate">
                {splitProgress
                  ? `${gatewayDisplayName} · Payment ${splitProgress.currentPart} of ${splitProgress.totalParts}`
                  : `${gatewayDisplayName} Checkout`}
              </h2>
              <p className="text-[11px] text-[#8e98ad] truncate tabular-nums">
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
                title="Copy phone number for Pesapal"
                className="h-9 px-3 rounded-full bg-[#1b2436] hover:bg-[#24304a] border border-[#fb954d]/50 text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors tabular-nums"
              >
                {phoneCopied ? (
                  <Check className="w-3.5 h-3.5 text-[#fca5a5] shrink-0" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[#fb954d] shrink-0" />
                )}
                <span className="max-w-[115px] truncate">{phone.trim()}</span>
                <span className="text-[10px] text-[#fb954d] font-semibold">
                  {phoneCopied ? 'Copied' : 'Copy'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                clearPendingCheckoutState();
                onClose();
              }}
              aria-label="Close checkout"
              className="w-10 h-10 rounded-full bg-[#1b2333] hover:bg-[#242f45] text-[#94a3b8] hover:text-white flex items-center justify-center transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {splitProgress && (
          <div className="px-3 sm:px-5 py-2 bg-[#0f1622] border-b border-[#242e42] shrink-0 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums">
              <span className="text-[#c7eedb] font-medium">
                Auto-split to match Pesapal limit · Part {splitProgress.currentPart} of {splitProgress.totalParts} ({formatAmountText(splitProgress.trancheAmount)} {activeCurrency} now)
              </span>
              <span className="text-[#8e98ad]">
                Paid {formatAmountText(splitProgress.paidAmount)} / {formatAmountText(splitProgress.totalAmount)} {activeCurrency}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[#1a2232] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#fb954d] to-[#34d399] transition-all duration-300"
                style={{ width: `${splitPct}%` }}
              />
            </div>
          </div>
        )}

        <div className="relative flex-1 min-h-0 w-full bg-white">
          {(!isIframeLoaded || isAdvancingSplit) && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-[#0b1018] text-xs text-[#9aa5ba] px-4 text-center">
              <span className="h-6 w-6 animate-spin rounded-full border-2 border-[#fb954d] border-t-transparent" />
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
          <div className="px-4 py-2.5 bg-[#131a26] border-t border-[#242e42] pb-[calc(0.625rem+env(safe-area-inset-bottom))] shrink-0">
            <p className="text-xs text-[#fb7185]" role="alert">{error}</p>
          </div>
        )}
      </div>
    );
  }

  const handleCloseModal = () => {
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
        className="fixed inset-0 z-[60] flex flex-col bg-[#0b1018] text-white"
        role="dialog"
        aria-modal="true"
        aria-labelledby="subscribe-modal-title"
      >
        <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3 pt-[calc(0.75rem+env(safe-area-inset-top))] bg-[#131a26] border-b border-[#242e42] shrink-0">
          <div className="min-w-0">
            <h2 id="subscribe-modal-title" className="font-display text-base sm:text-lg font-bold text-white truncate">
              Choose Your Plan
            </h2>
            <p className="text-[11px] sm:text-xs text-[#8e98ad] truncate">
              {targetMovie
                ? (() => {
                    const partCode = extractPartCode(targetMovie.title);
                    return partCode
                      ? `Choose a pass to unlock ${partCode}`
                      : 'Choose a pass to unlock this title';
                  })()
                : 'Watch movies & series or unlock offline downloads'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleCloseModal}
            aria-label="Close subscription modal"
            className="w-10 h-10 rounded-full bg-[#1b2333] hover:bg-[#242f45] text-[#94a3b8] hover:text-white flex items-center justify-center transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 w-full overflow-y-auto p-4 sm:p-8 max-w-4xl mx-auto space-y-4 pb-[calc(2rem+env(safe-area-inset-bottom))]">
          {hasFullCatalogPass && (
            <div className="p-3.5 rounded-xl bg-[#162721] border border-[#2a5440] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-[#fca5a5]">
                  Active Unlimited Pass
                </p>
                <p className="text-sm font-bold text-white tabular-nums">
                  {activePlanLabel ?? 'All Movies Pass'}
                </p>
                <p className="text-[11px] text-[#94c9b0]">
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
                className="h-10 px-4 rounded-full bg-[#1a2232] hover:bg-[#242e42] border border-[#2f3541] text-xs font-medium text-[#b7c0d1] whitespace-nowrap shrink-0 transition-colors"
              >
                {isLoading ? 'Updating...' : 'Cancel Subscription'}
              </button>
            </div>
          )}

          {(hasActiveTimedPass || unlockedMovies.length > 0) && !hasFullCatalogPass && (
            <div className="p-3.5 rounded-xl bg-[#162721] border border-[#2a5440] space-y-1.5">
              {hasActiveTimedPass && remainingTimedText && (
                <>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#fca5a5] inline-flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                      {activePlanLabel || 'Streaming Pass Active'}
                    </span>
                    <span className="font-bold text-white tabular-nums">
                      {remainingTimedText} left
                    </span>
                  </div>
                  <p className="text-[11px] text-[#94c9b0]">
                    {isWatchOnlyTimedPass
                      ? 'Watch-only streaming is active across all movies and series. Choose Per Movie (5,000 UGX) to download any title.'
                      : 'Full HD watching and offline downloads are unlocked across all movies and series.'}
                  </p>
                </>
              )}
              {unlockedMovies.length > 0 && (
                <p className="text-xs text-[#94c9b0] flex items-center gap-1.5">
                  <Film className="w-3.5 h-3.5 shrink-0 text-[#fca5a5]" aria-hidden="true" />
                  <span>
                    {unlockedMovies.length} {unlockedMovies.length === 1 ? 'title' : 'titles'} unlocked for watching &amp; download. Upgrade anytime.
                  </span>
                </p>
              )}
            </div>
          )}

          {hasMusicUploadPass && musicUploadExpiresAtMs > nowMs && (
            <div className="p-3.5 rounded-xl bg-[#162721] border border-[#2a5440] flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#fca5a5]">
                Music Upload Pass Active
              </span>
              <span className="text-[#94c9b0] tabular-nums">
                Expires {new Date(musicUploadExpiresAtMs).toLocaleDateString()}
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 sm:gap-3 py-3 border-b border-[#242e42]">
            {PLAN_BENEFITS.map((benefit) => (
              <div key={benefit} className="flex items-center gap-2 text-xs sm:text-sm text-[#d8e0ee]">
                <Check className="w-4 h-4 text-[#fb954d] shrink-0" aria-hidden="true" />
                <span>{benefit}</span>
              </div>
            ))}
          </div>

          {plans.length === 0 ? (
            <div className="p-6 rounded-xl bg-[#0f1622] border border-[#222b3d] text-center text-xs text-[#8e98ad]">
              No subscription prices are currently available. Ask an admin to add a price plan.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:gap-4 py-2">
              {plans.map((plan, index) => {
                const Icon = getPlanIcon(plan, index);
                const isHighlighted = Boolean(plan.tag);
                const compactAccessNote = getCompactPlanAccessNote(plan);
                const isSelected = selectedPlan === plan.id;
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
                    className={`relative flex flex-col items-center sm:items-start text-center sm:text-left rounded-2xl border p-4 sm:p-6 transition-all duration-200 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#fb954d] ${
                      isHighlighted
                        ? 'bg-gradient-to-b from-[#221820] to-[#14121a] border-[#ef4444] hover:border-red-400 shadow-xl shadow-red-500/10'
                        : isSelected
                        ? 'bg-[#182336] border-[#fb954d] shadow-lg shadow-orange-500/10'
                        : 'bg-[#101724] border-[#202b3d] hover:border-[#fb954d]/50 hover:bg-[#141d2e]'
                    }`}
                  >
                    {plan.tag && (
                      <span className="absolute -top-3 left-1/2 sm:left-5 -translate-x-1/2 sm:translate-x-0 rounded-full bg-gradient-to-r from-red-600 to-amber-600 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-white whitespace-nowrap leading-none shadow-md">
                        {plan.tag}
                      </span>
                    )}
                    <div className="flex items-center justify-between w-full mb-3">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${isHighlighted ? 'bg-red-500/20 text-red-400' : 'bg-orange-500/10 text-[#fb954d]'}`}>
                        <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                      </div>
                      <span className="text-[11px] font-semibold text-[#8e98ad] uppercase tracking-wider">
                        {compactAccessNote}
                      </span>
                    </div>
                    <span className="text-base sm:text-lg font-bold text-white leading-tight">
                      {plan.label}
                    </span>
                    <p className="text-xs text-[#9aa5ba] line-clamp-2 mt-1 min-h-[32px]">
                      {plan.subtitle || PLAN_BENEFITS[index % PLAN_BENEFITS.length]}
                    </p>
                    <div className="mt-4 pt-3 border-t border-[#202a3c] flex items-baseline justify-between w-full">
                      <span className="text-[11px] text-[#8e98ad]">Price</span>
                      <span className="text-sm sm:text-base font-extrabold text-[#fb954d] tabular-nums whitespace-nowrap">
                        UGX {formatAmountText(plan.priceUgx)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {!activeGateway && !isGatewayLoading && isGatewaySetupUnlocked && onOpenGatewaySetup && (
            <div className="rounded-xl border border-[#2a364d] bg-[#0f1622] p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-white">First-time payment setup</p>
                <p className="text-[11px] text-[#8e98ad]">
                  Connect your payment provider’s API keys to enable checkout.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenGatewaySetup}
                className="h-11 px-4 rounded-lg border border-[#fb954d]/60 bg-[#1b2436] hover:border-[#fb954d] text-xs font-semibold text-[#fb954d] whitespace-nowrap shrink-0"
              >
                Set up payment gateway
              </button>
            </div>
          )}

          <p className="text-xs text-center text-[#8e98ad] pt-2">
            Powered by {gatewayDisplayName} · MTN MoMo &amp; Airtel Money accepted
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4 md:p-6"
      onClick={handleCloseModal}
      role="dialog"
      aria-modal="true"
      aria-labelledby="subscribe-modal-title"
    >
      <div
        className={`w-full ${
          isPhoneStep ? 'max-w-md' : 'max-w-2xl'
        } max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-[#131a26] border border-[#242e42] p-4 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 shadow-2xl space-y-3 sm:space-y-4 transition-[max-width] duration-200`}
        onClick={(e) => e.stopPropagation()}
      >
        {confirmedReceipt ? (
          <>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="subscribe-modal-title" className="font-display text-xl font-bold text-white">
                  Payment Confirmed
                </h2>
                <p className="mt-1 text-xs text-[#8e98ad]">
                  Your transaction has been verified with {gatewayDisplayName}.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                aria-label="Close subscription modal"
                className="w-10 h-10 rounded-full bg-[#1b2333] hover:bg-[#242f45] text-[#94a3b8] hover:text-white flex items-center justify-center transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-[#162721] border border-[#2a5440] space-y-2">
                <p className="text-xs font-semibold text-[#fca5a5]">
                  {confirmedReceipt.completedPaymentIds && confirmedReceipt.completedPaymentIds.length > 1
                    ? `Verified across ${confirmedReceipt.completedPaymentIds.length} Installments`
                    : 'Verified Transaction'}
                </p>
                <p className="text-2xl font-bold text-white tabular-nums">
                  {formatAmountText(confirmedReceipt.amount)} {confirmedReceipt.currency}
                </p>
                <p className="text-xs text-[#c7eedb]">
                  {confirmedReceipt.planLabel}
                </p>
                <p className="text-[11px] font-mono text-[#94c9b0] break-all pt-1">
                  {confirmedReceipt.completedPaymentIds && confirmedReceipt.completedPaymentIds.length > 1
                    ? `References: ${confirmedReceipt.completedPaymentIds.join(', ')}`
                    : `Reference: ${confirmedReceipt.paymentId}`}
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmedReceipt(null);
                    setModalStep('plans');
                    onDismissReceipt?.();
                  }}
                  className="w-full h-11 rounded-full bg-[#1a2232] hover:bg-[#242e42] border border-[#2f3541] text-xs font-semibold text-white transition-colors"
                >
                  New Payment
                </button>
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="w-full h-11 rounded-full bg-gradient-to-b from-yellow-400 to-amber-500 hover:from-yellow-300 hover:to-amber-400 text-gray-950 text-sm font-semibold transition-all active:scale-[0.98]"
                >
                  Done
                </button>
              </div>
            </div>
          </>
        ) : isWaitingForPayment ? (
          <>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="subscribe-modal-title" className="font-display text-xl font-bold text-white">
                  Waiting for payment
                </h2>
                <p className="mt-1 text-xs text-[#8e98ad]">
                  {activeGateway?.name || gatewayDisplayName} · {activeCheckoutLabel} · {formattedActivePrice}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                aria-label="Close subscription modal"
                className="w-10 h-10 rounded-full bg-[#1b2333] hover:bg-[#242f45] text-[#94a3b8] hover:text-white flex items-center justify-center transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-4">
              <div className="rounded-xl border border-[#2a364d] bg-[#0f1622] p-4 space-y-2">
                <p className="text-sm font-semibold text-white">
                  {splitProgress
                    ? `Approve payment ${splitProgress.currentPart} of ${splitProgress.totalParts} on your phone`
                    : 'Approve the request on your phone'}
                </p>
                <p className="text-xs leading-relaxed text-[#9aa5ba]">
                  {activeGateway?.name} sent a payment prompt for{' '}
                  {splitProgress
                    ? `${formatAmountText(splitProgress.trancheAmount)} ${activeCurrency} (Paid ${formatAmountText(splitProgress.paidAmount)} / ${formatAmountText(splitProgress.totalAmount)} ${activeCurrency})`
                    : formattedActivePrice}{' '}
                  to {phone}. Keep this window open while we confirm the provider response.
                </p>
              </div>
              {error && <p className="text-xs text-[#fb7185]" role="alert">{error}</p>}
              <button
                type="button"
                onClick={() => {
                  clearPendingCheckoutState();
                  setModalStep('plans');
                }}
                className="w-full h-11 rounded-full bg-[#1a2232] hover:bg-[#242e42] border border-[#2f3541] text-xs font-medium text-[#b7c0d1] transition-colors"
              >
                Back to plans
              </button>
            </div>
          </>
        ) : isAdmin ? (
          <>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="subscribe-modal-title" className="font-display text-xl font-bold text-white">
                  Wanluomovies Pass
                </h2>
                <p className="mt-1 text-xs text-[#8e98ad]">
                  Admin account · All titles are unlocked.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                aria-label="Close subscription modal"
                className="w-10 h-10 rounded-full bg-[#1b2333] hover:bg-[#242f45] text-[#94a3b8] hover:text-white flex items-center justify-center transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-[#162721] border border-[#2a5440] space-y-1">
                <p className="text-xs font-semibold text-[#fca5a5]">
                  Admin Free Access Active
                </p>
                <p className="text-[11px] leading-relaxed text-[#94c9b0]">
                  All movies, series episodes, and downloads are free on your admin account.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                className="w-full h-11 rounded-full bg-gradient-to-b from-[#fb954d] to-[#fa8a40] hover:from-[#fca161] hover:to-[#fb954d] text-white text-sm font-semibold transition-all active:scale-[0.98]"
              >
                Done
              </button>
            </div>
          </>
        ) : (
          <div className="space-y-3 sm:space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setModalStep('plans');
                  }}
                  aria-label="Back to plans"
                  className="w-11 h-11 rounded-full bg-[#1b2333] hover:bg-[#242f45] text-[#cbd5e1] hover:text-white flex items-center justify-center transition-colors shrink-0"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div className="min-w-0">
                  <h2 id="subscribe-modal-title" className="font-display text-lg sm:text-xl font-bold text-white truncate">
                    {user ? 'Enter Phone Number' : 'Confirm Plan'}
                  </h2>
                  <p className="text-xs text-[#8e98ad] truncate">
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
                className="w-11 h-11 rounded-full bg-[#1b2333] hover:bg-[#242f45] text-[#94a3b8] hover:text-white flex items-center justify-center transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {currentPassPlan && (
              <div className="rounded-xl border border-[#222b3d] bg-[#0f1622] p-3 sm:p-4 text-center space-y-1">
                <p className="text-xs sm:text-sm font-medium text-[#9aa5ba]">
                  {currentPassPlan.label} Plan
                </p>
                <p className="text-2xl font-extrabold text-[#fb954d] tabular-nums">
                  UGX {formatAmountText(currentPassPlan.priceUgx)}
                </p>
                <p className="text-[11px] text-[#8e98ad]">
                  {currentPassPlan.accessType === 'per-movie'
                    ? (() => {
                        const partCode = extractPartCode(resolvedSelectedMovie?.title);
                        return partCode
                          ? `Full HD watching & offline downloads for ${partCode}`
                          : 'Full HD watching & offline downloads for your selected title';
                      })()
                    : currentPassPlan.subtitle || 'Full HD watching & offline downloads across all movies and series'}
                </p>
              </div>
            )}

            {user && activeGateway && (
              <div className="space-y-3">
                {supportsCardToggle && (
                  <div>
                    <span className="block text-xs sm:text-sm font-medium text-white">
                      Payment Method
                    </span>
                    <div className="grid grid-cols-2 gap-2 mt-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setError('');
                          setPaymentMethod('mobile');
                        }}
                        className={`min-h-[44px] rounded-lg border-2 px-3 py-2 text-xs sm:text-sm font-semibold transition-colors ${
                          effectivePaymentMethod === 'mobile'
                            ? 'border-[#fb954d] bg-[#fb954d]/10 text-white'
                            : 'border-[#242e42] bg-[#0f1622] text-[#9aa5ba] hover:border-[#fb954d]/50 hover:text-white'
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
                        className={`min-h-[44px] rounded-lg border-2 px-3 py-2 text-xs sm:text-sm font-semibold transition-colors ${
                          effectivePaymentMethod === 'card'
                            ? 'border-[#fb954d] bg-[#fb954d]/10 text-white'
                            : 'border-[#242e42] bg-[#0f1622] text-[#9aa5ba] hover:border-[#fb954d]/50 hover:text-white'
                        }`}
                      >
                        Card
                      </button>
                    </div>
                  </div>
                )}

                {effectivePaymentMethod === 'mobile' ? (
                  <div className="space-y-3">
                    <div>
                      <label htmlFor="payment-phone" className="block text-xs sm:text-sm font-medium text-white">
                        Phone Number (Mobile Money)
                      </label>
                      <input
                        id="payment-phone"
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel-national"
                        value={phone}
                        onChange={(event) => {
                          const next = event.target.value;
                          setPhone(next);
                          savePhone(next);
                        }}
                        placeholder="e.g. 0771234567"
                        className="mt-1.5 h-11 sm:h-12 w-full rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-base sm:text-lg text-white placeholder-[#6d778a] tabular-nums focus:outline-none focus:border-[#fb954d]"
                      />
                      <p className="text-xs text-[#8e98ad] mt-1">
                        {activeGateway.phoneRequired
                          ? 'Enter your MTN MoMo or Airtel Money number.'
                          : `Enter your MTN MoMo or Airtel Money number to pre-fill in ${gatewayDisplayName}.`}
                      </p>
                    </div>

                    {activeGateway.networks.length > 0 && (
                      <div>
                        <label htmlFor="payment-network" className="block text-xs sm:text-sm font-medium text-white">
                          Mobile network
                        </label>
                        <select
                          id="payment-network"
                          value={network}
                          onChange={(event) => setNetwork(event.target.value as 'mtn' | 'airtel')}
                          className="mt-1.5 h-11 w-full rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white focus:outline-none focus:border-[#fb954d]"
                        >
                          {activeGateway.networks.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="rounded-lg border border-[#242e42] bg-[#0f1622] px-3.5 py-3 text-xs text-[#9aa5ba]">
                    You will enter your card details securely on the {gatewayDisplayName} checkout page.
                  </p>
                )}
              </div>
            )}

            {(gatewayError || error) && <p className="text-xs text-[#fb7185]" role="alert">{error || gatewayError}</p>}

            {!activeGateway && !isGatewayLoading && isGatewaySetupUnlocked && onOpenGatewaySetup && (
              <div className="rounded-xl border border-[#2a364d] bg-[#0f1622] p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-white">First-time payment setup</p>
                  <p className="text-[11px] text-[#8e98ad]">
                    Connect your payment provider’s API keys to enable checkout.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenGatewaySetup}
                  className="h-11 px-3.5 rounded-lg border border-[#fb954d]/60 bg-[#1b2436] hover:border-[#fb954d] text-xs font-semibold text-[#fb954d] whitespace-nowrap shrink-0"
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
              className="sticky bottom-0 z-10 w-full h-11 sm:h-12 rounded-full bg-gradient-to-b from-yellow-400 to-amber-500 hover:from-yellow-300 hover:to-amber-400 disabled:opacity-70 text-gray-950 text-sm font-bold tabular-nums shadow-lg shadow-amber-500/20 transition-all active:scale-[0.98]"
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
                : `Pay UGX ${formatAmountText(activeAmount)}`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

