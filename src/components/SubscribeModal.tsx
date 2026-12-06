import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X, Check, Clock, Film, ArrowLeft, Copy, Banknote } from 'lucide-react';
import { User } from 'firebase/auth';
import { CatalogItem } from '../data/catalog';
import { UgandaPlanId } from '../services/firestoreService';
import type { ActivePaymentGateway } from '../data/paymentGateways';
import {
  startPaymentGatewayCheckout,
  verifyPaymentGatewayCheckout,
  type CheckoutPlanId,
  type ClientSplitPaymentProgress,
} from '../services/paymentGatewayService';

interface PlanOption {
  id: UgandaPlanId;
  label: string;
  priceUgx: number;
  subtitle: string;
  tag?: string;
}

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

const SUPPORTED_CURRENCIES = ['UGX', 'USD', 'KES', 'TZS', 'RWF', 'EUR', 'GBP'] as const;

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
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

interface SubscribeModalProps {
  isOpen: boolean;
  isAdmin?: boolean;
  hasFullCatalogPass: boolean;
  is30MinPassActive: boolean;
  passExpiresAtMs: number;
  unlockedMovies: string[];
  nowMs: number;
  catalogItems: CatalogItem[];
  targetMovie: { id: string; title: string } | null;
  user: User | null;
  activePlanLabel: string | null;
  prices: Record<UgandaPlanId, number>;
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
    movie?: { movieId?: string; movieTitle?: string }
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
  is30MinPassActive,
  passExpiresAtMs,
  unlockedMovies,
  nowMs,
  catalogItems,
  targetMovie,
  user,
  activePlanLabel,
  prices,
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
  const plans = useMemo<PlanOption[]>(
    () => [
      {
        id: '30-mins',
        label: '30 Mins Watching',
        priceUgx: prices['30-mins'],
        subtitle: 'Watch all titles for 30 mins',
      },
      {
        id: 'per-movie',
        label: 'Per Movie',
        priceUgx: prices['per-movie'],
        subtitle: 'Watch & download 1 title',
      },
      {
        id: 'all-movies',
        label: 'All Movies',
        priceUgx: prices['all-movies'],
        subtitle: 'Unlimited all titles',
        tag: 'Best value',
      },
    ],
    [prices]
  );

  const [selectedPlan, setSelectedPlan] = useState<CheckoutPlanId>('all-movies');
  const [customAmountInput, setCustomAmountInput] = useState<string>('1000');
  const [customCurrency, setCustomCurrency] = useState<string>('UGX');
  const [customNote, setCustomNote] = useState<string>('');
  const [confirmedReceipt, setConfirmedReceipt] = useState<ConfirmedCustomPaymentReceipt | null>(null);
  const [selectedMovieId, setSelectedMovieId] = useState<string>('');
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
  const pollControllerRef = useRef<AbortController | null>(null);
  const pollOrderTokenRef = useRef<string | null>(null);
  const splitTokenRef = useRef<string | null>(null);
  const activePlanIdRef = useRef<CheckoutPlanId>('all-movies');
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
      clearPendingCheckoutState();
      setConfirmedReceipt(null);
      return;
    }
    if (externalReceipt) {
      setConfirmedReceipt(externalReceipt);
    }
    if (autoStartDraft) {
      setSelectedPlan(autoStartDraft.planId);
      if (autoStartDraft.planId === 'custom-amount') {
        if (typeof autoStartDraft.customAmount === 'number' && autoStartDraft.customAmount > 0) {
          setCustomAmountInput(String(autoStartDraft.customAmount));
        }
        if (autoStartDraft.currency) {
          setCustomCurrency(autoStartDraft.currency);
        }
        if (typeof autoStartDraft.note === 'string') {
          setCustomNote(autoStartDraft.note);
        }
      }
      onConsumeAutoStart?.();
    } else if (isAdmin) {
      setSelectedPlan('custom-amount');
    } else if (targetMovie) {
      setSelectedPlan('per-movie');
    } else {
      setSelectedPlan('all-movies');
    }
    const nextMovieId =
      targetMovie?.id ||
      catalogItems.find((item) => !unlockedMovies.includes(item.id))?.id ||
      catalogItems[0]?.id ||
      '';
    setSelectedMovieId(nextMovieId);
  }, [
    isOpen,
    isAdmin,
    autoStartDraft,
    externalReceipt,
    targetMovie,
    catalogItems,
    unlockedMovies,
    onConsumeAutoStart,
    clearPendingCheckoutState,
  ]);

  useEffect(() => {
    clearPendingCheckoutState();
  }, [user?.uid, clearPendingCheckoutState]);

  const parsedCustomAmount = useMemo(() => {
    const raw = Number(customAmountInput);
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    const rounded = Math.round(raw * 100) / 100;
    return rounded >= 0.01 ? rounded : 0;
  }, [customAmountInput]);

  const resolvedSelectedMovie = useMemo(() => {
    if (selectedMovieId) {
      const fromCatalog = catalogItems.find((item) => item.id === selectedMovieId);
      if (fromCatalog) return { id: fromCatalog.id, title: fromCatalog.title };
      if (targetMovie?.id === selectedMovieId) return targetMovie;
    }
    if (targetMovie) return targetMovie;
    const first = catalogItems[0];
    return first ? { id: first.id, title: first.title } : null;
  }, [selectedMovieId, catalogItems, targetMovie]);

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
            const ccy = result.currency || customCurrency || 'UGX';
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
            currency: result.currency || customCurrency || 'UGX',
            planLabel: result.planLabel,
            paymentId: result.paymentId,
            completedPaymentIds: result.completedPaymentIds,
          });
          return true;
        }
        await onActivate(result.planId, result.planLabel, finalAmount, result.paymentId, {
          movieId: result.movieId ?? undefined,
          movieTitle: result.movieTitle ?? undefined,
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
    [clearPendingCheckoutState, customCurrency, onActivate, onClose]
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
    async (planId: CheckoutPlanId) => {
      if (planId === 'custom-amount' && parsedCustomAmount <= 0) {
        setError('Enter any payment amount greater than zero (minimum 0.01).');
        return;
      }
      if (!user) {
        onRequireAuth(
          planId === 'custom-amount'
            ? {
                planId,
                customAmount: parsedCustomAmount,
                currency: customCurrency,
                note: customNote.trim() || undefined,
              }
            : { planId },
          planId === 'per-movie' ? resolvedSelectedMovie : null
        );
        return;
      }
      if (!activeGateway) {
        setError(gatewayError || 'No payment gateway is currently available.');
        return;
      }
      if (planId === 'per-movie' && !resolvedSelectedMovie) {
        setError('Choose a movie or series to unlock for Per Movie checkout.');
        return;
      }
      const cleanPhone = phone.trim();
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
          network: activeGateway.networks.length ? network : undefined,
          movieId: planId === 'per-movie' ? resolvedSelectedMovie?.id : undefined,
          movieTitle: planId === 'per-movie' ? resolvedSelectedMovie?.title : undefined,
          customAmount: planId === 'custom-amount' ? parsedCustomAmount : undefined,
          currency: planId === 'custom-amount' ? customCurrency : undefined,
          note: planId === 'custom-amount' && customNote.trim() ? customNote.trim() : undefined,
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
      user,
      activeGateway,
      gatewayError,
      phone,
      network,
      resolvedSelectedMovie,
      parsedCustomAmount,
      customCurrency,
      customNote,
      onRequireAuth,
      startPollingStatus,
    ]
  );

  if (!isOpen) return null;

  const isCustomMode = isAdmin || selectedPlan === 'custom-amount';
  const currentPassPlan = plans.find((p) => p.id === selectedPlan) ?? plans[2];
  const activeCurrency = isCustomMode ? customCurrency : 'UGX';
  const activeAmount = isCustomMode ? parsedCustomAmount : currentPassPlan.priceUgx;
  const activeCheckoutLabel = isCustomMode
    ? customNote.trim() || 'Custom Payment'
    : currentPassPlan.label;
  const formattedActivePrice = `${formatAmountText(activeAmount)} ${activeCurrency}`;
  const gatewayDisplayName = activeGateway?.name || 'Pesapal';
  const remaining30MinText = is30MinPassActive ? formatCountdown(passExpiresAtMs - nowMs) : null;
  const presetAmounts =
    customCurrency === 'UGX' ? [50, 500, 2000, 10000, 50000] : [1, 5, 10, 50, 100];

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
                  <Check className="w-3.5 h-3.5 text-[#6ee7b7] shrink-0" />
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

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4 md:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="subscribe-modal-title"
    >
      <div
        className="w-full max-w-md sm:max-w-xl max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-[#131a26] border border-[#242e42] p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="subscribe-modal-title" className="font-display text-xl font-bold text-white">
              {confirmedReceipt
                ? 'Payment Confirmed'
                : isWaitingForPayment
                ? 'Waiting for payment'
                : 'wanluomovies Pass & Payments'}
            </h2>
            <p className="mt-1 text-xs text-[#8e98ad]">
              {confirmedReceipt
                ? 'Your transaction has been verified with Pesapal.'
                : !user
                ? `Select a pass or enter any custom amount, then log in · ${activeCheckoutLabel} (${formattedActivePrice})`
                : activeGateway
                ? `${activeGateway.name} · ${activeCheckoutLabel} · ${formattedActivePrice}`
                : 'Choose a streaming pass or transact any custom amount.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setConfirmedReceipt(null);
              onDismissReceipt?.();
              onClose();
            }}
            aria-label="Close subscription modal"
            className="w-10 h-10 rounded-full bg-[#1b2333] hover:bg-[#242f45] text-[#94a3b8] hover:text-white flex items-center justify-center transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {confirmedReceipt ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-[#162721] border border-[#2a5440] space-y-2">
              <p className="text-xs font-semibold text-[#6ee7b7]">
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
                  onDismissReceipt?.();
                }}
                className="w-full h-11 rounded-full bg-[#1a2232] hover:bg-[#242e42] border border-[#2f3541] text-xs font-semibold text-white transition-colors"
              >
                New Payment
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmedReceipt(null);
                  onDismissReceipt?.();
                  onClose();
                }}
                className="w-full h-11 rounded-full bg-gradient-to-b from-[#fb954d] to-[#fa8a40] hover:from-[#fca161] hover:to-[#fb954d] text-white text-sm font-semibold transition-all active:scale-[0.98]"
              >
                Done
              </button>
            </div>
          </div>
        ) : isWaitingForPayment ? (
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
            {error && <p className="text-xs text-[#fb7185]">{error}</p>}
            <button
              type="button"
              onClick={clearPendingCheckoutState}
              className="w-full h-11 rounded-full bg-[#1a2232] hover:bg-[#242e42] border border-[#2f3541] text-xs font-medium text-[#b7c0d1] transition-colors"
            >
              Back to prices
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {isAdmin && (
              <div className="p-3.5 rounded-xl bg-[#162721] border border-[#2a5440] space-y-1">
                <p className="text-xs font-semibold text-[#6ee7b7]">
                  Admin Free Access Active
                </p>
                <p className="text-[11px] leading-relaxed text-[#94c9b0]">
                  All movies, series episodes, and downloads are free on your admin account. You can still send or test any custom amount below.
                </p>
              </div>
            )}

            {!isAdmin && hasFullCatalogPass && (
              <div className="p-4 rounded-xl bg-[#162721] border border-[#2a5440] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-[#6ee7b7]">
                    Active All Movies Pass
                  </p>
                  <p className="text-sm font-bold text-white tabular-nums">
                    {activePlanLabel ?? `All Movies · ${prices['all-movies'].toLocaleString()} UGX`}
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
                      onClose();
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

            {!isAdmin && (is30MinPassActive || unlockedMovies.length > 0) && !hasFullCatalogPass && (
              <div className="p-3.5 rounded-xl bg-[#162721] border border-[#2a5440] space-y-1.5">
                {is30MinPassActive && remaining30MinText && (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#6ee7b7] inline-flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                      30 Mins Watching Pass Active
                    </span>
                    <span className="font-bold text-white tabular-nums">
                      {remaining30MinText} left
                    </span>
                  </div>
                )}
                {unlockedMovies.length > 0 && (
                  <p className="text-xs text-[#94c9b0] flex items-center gap-1.5">
                    <Film className="w-3.5 h-3.5 shrink-0 text-[#6ee7b7]" aria-hidden="true" />
                    <span>
                      {unlockedMovies.length} {unlockedMovies.length === 1 ? 'title' : 'titles'} unlocked for watching &amp; download. Upgrade to All Movies anytime.
                    </span>
                  </p>
                )}
              </div>
            )}

            {!isAdmin && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {plans.map((plan) => {
                    const selected = plan.id === selectedPlan;
                    return (
                      <button
                        key={plan.id}
                        type="button"
                        onClick={() => setSelectedPlan(plan.id)}
                        className={`p-3.5 rounded-xl border text-left transition-colors min-h-[84px] flex flex-col justify-between ${
                          selected
                            ? 'bg-[#1b2436] border-[#fb954d]'
                            : 'bg-[#0f1622] border-[#222b3d] hover:border-[#34415a]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold text-white">
                            {plan.label}
                          </span>
                          {plan.tag && (
                            <span className="text-[10px] font-medium text-[#fb954d]">
                              {plan.tag}
                            </span>
                          )}
                        </div>
                        <div>
                          <p className="text-base font-bold text-white tabular-nums mt-1.5">
                            {plan.priceUgx.toLocaleString()} UGX
                          </p>
                          <p className="text-[11px] text-[#6d778a] mt-0.5">
                            {plan.subtitle}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedPlan('custom-amount')}
                  className={`w-full p-3.5 rounded-xl border text-left transition-colors flex items-center justify-between gap-3 ${
                    selectedPlan === 'custom-amount'
                      ? 'bg-[#1b2436] border-[#fb954d]'
                      : 'bg-[#0f1622] border-[#222b3d] hover:border-[#34415a]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-[#162033] border border-[#2a364d] flex items-center justify-center shrink-0">
                      <Banknote className="w-4 h-4 text-[#fb954d]" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white">Custom Amount</p>
                      <p className="text-[11px] text-[#8e98ad] truncate">
                        Request or transact any amount with {gatewayDisplayName}
                      </p>
                    </div>
                  </div>
                  <span className="text-sm font-bold text-white tabular-nums shrink-0">
                    {parsedCustomAmount > 0
                      ? `${formatAmountText(parsedCustomAmount)} ${customCurrency}`
                      : `Any ${customCurrency}`}
                  </span>
                </button>
              </>
            )}

            {isCustomMode && (
              <div className="space-y-3 rounded-xl border border-[#222b3d] bg-[#0f1622] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="custom-amount-input" className="text-xs font-semibold text-white">
                    Amount to request &amp; transact
                  </label>
                  <span className="text-[11px] text-[#8e98ad]">Any positive amount</span>
                </div>
                <div className="grid grid-cols-[104px_1fr] gap-2.5">
                  <select
                    id="custom-currency"
                    aria-label="Payment currency"
                    value={customCurrency}
                    onChange={(event) => setCustomCurrency(event.target.value)}
                    className="h-11 rounded-lg border border-[#2a364d] bg-[#131a26] px-2.5 text-sm font-semibold text-white focus:outline-none focus:border-[#fb954d]"
                  >
                    {SUPPORTED_CURRENCIES.map((code) => (
                      <option key={code} value={code}>
                        {code}
                      </option>
                    ))}
                  </select>
                  <input
                    id="custom-amount-input"
                    type="number"
                    inputMode="decimal"
                    min="0.01"
                    step="any"
                    value={customAmountInput}
                    onChange={(event) => {
                      setError('');
                      setCustomAmountInput(event.target.value);
                    }}
                    placeholder="e.g. 500 or 250000"
                    className="h-11 w-full rounded-lg border border-[#2a364d] bg-[#131a26] px-3 text-sm font-semibold text-white tabular-nums placeholder-[#6d778a] focus:outline-none focus:border-[#fb954d]"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {presetAmounts.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setError('');
                        setCustomAmountInput(String(preset));
                      }}
                      className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold tabular-nums transition-colors ${
                        Number(customAmountInput) === preset
                          ? 'bg-[#1b2436] border-[#fb954d] text-[#fb954d]'
                          : 'bg-[#131a26] border-[#263248] text-[#cbd5e1] hover:border-[#3b4b6b]'
                      }`}
                    >
                      {preset.toLocaleString()} {customCurrency}
                    </button>
                  ))}
                </div>
                <input
                  id="custom-payment-note"
                  type="text"
                  maxLength={60}
                  value={customNote}
                  onChange={(event) => setCustomNote(event.target.value)}
                  placeholder="Payment note or reference (optional)"
                  className="h-10 w-full rounded-lg border border-[#2a364d] bg-[#131a26] px-3 text-xs text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fb954d]"
                />
              </div>
            )}

            {!isAdmin && selectedPlan === 'per-movie' && (
              <div className="space-y-1.5 rounded-xl border border-[#222b3d] bg-[#0f1622] p-3">
                <label htmlFor="per-movie-select" className="text-xs font-medium text-white">
                  Movie or series to unlock
                </label>
                {catalogItems.length > 0 ? (
                  <select
                    id="per-movie-select"
                    value={resolvedSelectedMovie?.id || ''}
                    onChange={(event) => setSelectedMovieId(event.target.value)}
                    className="h-10 w-full rounded-lg border border-[#2a364d] bg-[#131a26] px-3 text-sm text-white focus:outline-none focus:border-[#fb954d]"
                  >
                    {catalogItems.map((item) => {
                      const alreadyOwned = unlockedMovies.includes(item.id);
                      return (
                        <option key={item.id} value={item.id}>
                          {item.title} ({item.type === 'series' ? 'Series' : 'Movie'})
                          {alreadyOwned ? ' · Already unlocked' : ''}
                        </option>
                      );
                    })}
                  </select>
                ) : (
                  <p className="text-xs text-[#8e98ad]">
                    No titles are available to unlock individually right now.
                  </p>
                )}
              </div>
            )}

            {user && activeGateway && (
              <div className="space-y-3 rounded-xl border border-[#222b3d] bg-[#0f1622] p-3">
                <div className="space-y-1.5">
                  <label htmlFor="payment-phone" className="text-xs font-medium text-white">
                    Mobile-money phone number
                  </label>
                  <input
                    id="payment-phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={phone}
                    onChange={(event) => {
                      const next = event.target.value;
                      setPhone(next);
                      savePhone(next);
                    }}
                    placeholder="0772 123 456"
                    className="h-10 w-full rounded-lg border border-[#2a364d] bg-[#131a26] px-3 text-sm text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fb954d]"
                  />
                  {!activeGateway.phoneRequired && (
                    <p className="text-[11px] text-[#8e98ad]">
                      Enter your number to auto-copy and pre-fill it in {activeGateway.name}.
                    </p>
                  )}
                </div>
                {activeGateway.networks.length > 0 && (
                  <div className="space-y-1.5">
                    <label htmlFor="payment-network" className="text-xs font-medium text-white">Mobile network</label>
                    <select
                      id="payment-network"
                      value={network}
                      onChange={(event) => setNetwork(event.target.value as 'mtn' | 'airtel')}
                      className="h-10 w-full rounded-lg border border-[#2a364d] bg-[#131a26] px-3 text-sm text-white focus:outline-none focus:border-[#fb954d]"
                    >
                      {activeGateway.networks.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                    </select>
                  </div>
                )}
              </div>
            )}

            <ul className="space-y-1.5 text-xs text-[#b7c0d1]">
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-[#fb954d] shrink-0" />
                <span>Secured by {activeGateway?.name || 'your payment provider'} · {activeCurrency}</span>
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-[#fb954d] shrink-0" />
                <span>
                  {isCustomMode
                    ? `Instant ${gatewayDisplayName} order request for any positive amount you enter`
                    : selectedPlan === '30-mins'
                    ? 'Instant 30-minute HD streaming access across all titles'
                    : selectedPlan === 'per-movie'
                    ? `Full HD watching & offline downloads for ${resolvedSelectedMovie?.title || 'your selected title'}`
                    : 'Unlimited HD watching & offline downloads across all movies and series'}
                </span>
              </li>
            </ul>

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
                  className="h-10 px-3.5 rounded-lg border border-[#fb954d]/60 bg-[#1b2436] hover:border-[#fb954d] text-xs font-semibold text-[#fb954d] whitespace-nowrap shrink-0"
                >
                  Set up payment gateway
                </button>
              </div>
            )}

            <button
              type="button"
              disabled={
                isLoading ||
                (Boolean(user) && (isGatewayLoading || !activeGateway)) ||
                (!isCustomMode && selectedPlan === 'per-movie' && !resolvedSelectedMovie) ||
                (isCustomMode && parsedCustomAmount <= 0)
              }
              onClick={() => void startCheckoutForPlan(isAdmin ? 'custom-amount' : selectedPlan)}
              className="w-full h-11 rounded-full bg-gradient-to-b from-yellow-400 to-amber-500 hover:from-yellow-300 hover:to-amber-400 disabled:opacity-70 text-gray-950 text-sm font-semibold tabular-nums transition-all active:scale-[0.98]"
            >
              {!user
                ? `Continue to Login · ${formattedActivePrice}`
                : isLoading
                ? `Starting ${gatewayDisplayName} checkout…`
                : isGatewayLoading
                ? 'Loading payment option…'
                : !activeGateway
                ? 'Payments unavailable'
                : isCustomMode && parsedCustomAmount <= 0
                ? 'Enter a valid amount'
                : `Pay with ${activeGateway.name} · ${formattedActivePrice}`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

