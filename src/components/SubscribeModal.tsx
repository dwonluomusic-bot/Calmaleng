import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X, Check, Clock, Film } from 'lucide-react';
import { User } from 'firebase/auth';
import { CatalogItem } from '../data/catalog';
import { UgandaPlanId } from '../services/firestoreService';
import type { ActivePaymentGateway } from '../data/paymentGateways';
import { startPaymentGatewayCheckout, verifyPaymentGatewayCheckout } from '../services/paymentGatewayService';

interface PlanOption {
  id: UgandaPlanId;
  label: string;
  priceUgx: number;
  subtitle: string;
  tag?: string;
}

interface SavedPaymentOrder {
  token: string;
  providerReference: string;
  phone: string;
  redirectUrl?: string | null;
}

function readSavedPaymentOrder(): SavedPaymentOrder | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem('calmaleng-pending-payment');
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<SavedPaymentOrder>;
    return typeof saved.token === 'string' && typeof saved.providerReference === 'string'
      ? {
          token: saved.token,
          providerReference: saved.providerReference,
          phone: String(saved.phone || ''),
          redirectUrl: typeof saved.redirectUrl === 'string' ? saved.redirectUrl : null,
        }
      : null;
  } catch {
    return null;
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
  autoStartPlanId?: UgandaPlanId | null;
  onConsumeAutoStart?: () => void;
  onOpenGatewaySetup?: () => void;
  onActivate: (
    planId: UgandaPlanId,
    planLabel: string,
    amountUgx: number,
    paymentId: string,
    movie?: { movieId?: string; movieTitle?: string }
  ) => Promise<void>;
  onCancelPlan: () => Promise<void>;
  onRequireAuth: (planId: UgandaPlanId, movie?: { id: string; title: string } | null) => void;
  onClose: () => void;
}

export function SubscribeModal({
  isOpen,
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
  autoStartPlanId,
  onConsumeAutoStart,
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

  const [selectedPlan, setSelectedPlan] = useState<UgandaPlanId>('all-movies');
  const [selectedMovieId, setSelectedMovieId] = useState<string>('');
  const [phone, setPhone] = useState(() => readSavedPaymentOrder()?.phone || '');
  const [network, setNetwork] = useState<'mtn' | 'airtel'>('mtn');
  const [isLoading, setIsLoading] = useState(false);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(() => readSavedPaymentOrder()?.redirectUrl || null);
  const [isIframeLoaded, setIsIframeLoaded] = useState(false);
  const [isWaitingForPayment, setIsWaitingForPayment] = useState(() => {
    const saved = readSavedPaymentOrder();
    return Boolean(saved && !saved.redirectUrl);
  });
  const [error, setError] = useState('');
  const [orderToken, setOrderToken] = useState<string | null>(() => readSavedPaymentOrder()?.token || null);
  const [providerReference, setProviderReference] = useState<string | undefined>(() => readSavedPaymentOrder()?.providerReference);
  const pollControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (autoStartPlanId) {
      setSelectedPlan(autoStartPlanId);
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
  }, [isOpen, autoStartPlanId, targetMovie, catalogItems, unlockedMovies]);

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

  const clearPendingCheckoutState = useCallback(() => {
    pollControllerRef.current?.abort();
    pollControllerRef.current = null;
    setCheckoutUrl(null);
    setIsIframeLoaded(false);
    setIsWaitingForPayment(false);
    setOrderToken(null);
    setProviderReference(undefined);
    setError('');
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem('calmaleng-pending-payment');
    }
  }, []);

  const checkPendingPayment = useCallback(
    async (
      token: string,
      reference: string | undefined,
      signal: AbortSignal
    ): Promise<boolean> => {
      const result = await verifyPaymentGatewayCheckout(token, reference);
      if (signal.aborted) return false;
      if (result.verified && result.planId && result.planLabel && result.amount !== null && result.paymentId) {
        await onActivate(result.planId, result.planLabel, result.amount, result.paymentId, {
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
    [clearPendingCheckoutState, onActivate, onClose]
  );

  const startPollingStatus = useCallback(
    (token: string, reference: string | undefined) => {
      const controller = new AbortController();
      pollControllerRef.current?.abort();
      pollControllerRef.current = controller;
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
      setError('');
      return;
    }
    if ((checkoutUrl || isWaitingForPayment) && orderToken && !pollControllerRef.current) {
      startPollingStatus(orderToken, providerReference);
    }
    return () => {
      pollControllerRef.current?.abort();
      pollControllerRef.current = null;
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

  const startCheckoutForPlan = useCallback(
    async (planId: UgandaPlanId) => {
      if (!user) {
        onRequireAuth(planId, planId === 'per-movie' ? resolvedSelectedMovie : null);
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
      if (activeGateway.phoneRequired && !phone.trim()) {
        setError('Enter the mobile-money phone number for this payment.');
        return;
      }

      setError('');
      setIsLoading(true);
      try {
        const payment = await startPaymentGatewayCheckout(planId, {
          phone: activeGateway.phoneRequired ? phone : undefined,
          network: activeGateway.networks.length ? network : undefined,
          movieId: planId === 'per-movie' ? resolvedSelectedMovie?.id : undefined,
          movieTitle: planId === 'per-movie' ? resolvedSelectedMovie?.title : undefined,
        });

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
              phone,
              redirectUrl: payment.redirectUrl,
            })
          );
          startPollingStatus(payment.orderToken, payment.providerReference);
          return;
        }

        setCheckoutUrl(null);
        setIsWaitingForPayment(true);
        window.sessionStorage.setItem(
          'calmaleng-pending-payment',
          JSON.stringify({
            token: payment.orderToken,
            providerReference: payment.providerReference,
            phone,
          })
        );
        startPollingStatus(payment.orderToken, payment.providerReference);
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
      onRequireAuth,
      startPollingStatus,
    ]
  );

  useEffect(() => {
    if (
      !isOpen ||
      !autoStartPlanId ||
      !user ||
      hasFullCatalogPass ||
      isGatewayLoading ||
      !activeGateway ||
      isLoading ||
      checkoutUrl ||
      isWaitingForPayment
    ) {
      return;
    }
    setSelectedPlan(autoStartPlanId);
    onConsumeAutoStart?.();
    if (autoStartPlanId === 'per-movie' && !resolvedSelectedMovie) {
      return;
    }
    if (!activeGateway.phoneRequired || phone.trim()) {
      void startCheckoutForPlan(autoStartPlanId);
    }
  }, [
    isOpen,
    autoStartPlanId,
    user,
    hasFullCatalogPass,
    isGatewayLoading,
    activeGateway,
    isLoading,
    checkoutUrl,
    isWaitingForPayment,
    phone,
    resolvedSelectedMovie,
    onConsumeAutoStart,
    startCheckoutForPlan,
  ]);

  if (!isOpen) return null;

  const currentPlan = plans.find((p) => p.id === selectedPlan) ?? plans[2];
  const gatewayDisplayName = activeGateway?.name || 'Pesapal';
  const remaining30MinText = is30MinPassActive ? formatCountdown(passExpiresAtMs - nowMs) : null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4 md:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="subscribe-modal-title"
    >
      <div
        className={`w-full max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-[#131a26] border border-[#242e42] p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 shadow-2xl space-y-5 ${
          checkoutUrl ? 'max-w-lg sm:max-w-xl' : 'max-w-md sm:max-w-xl'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="subscribe-modal-title" className="font-display text-xl font-bold text-white">
              {checkoutUrl
                ? `${gatewayDisplayName} Checkout`
                : isWaitingForPayment
                ? 'Waiting for payment'
                : 'wanluomovies Pass'}
            </h2>
            <p className="mt-1 text-xs text-[#8e98ad]">
              {!user
                ? `Select a price below, then log in to continue · ${currentPlan.label} (${currentPlan.priceUgx.toLocaleString()} UGX)`
                : activeGateway
                ? `${activeGateway.name} · ${currentPlan.label} · ${currentPlan.priceUgx.toLocaleString()} UGX`
                : 'Pay per movie, unlock a 30-min watch pass, or get unlimited all movies.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close subscription modal"
            className="w-10 h-10 rounded-full bg-[#1b2333] hover:bg-[#242f45] text-[#94a3b8] hover:text-white flex items-center justify-center transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {hasFullCatalogPass ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-[#162721] border border-[#2a5440] space-y-1">
              <p className="text-xs font-semibold text-[#6ee7b7]">
                Active All Movies Pass
              </p>
              <p className="text-sm font-bold text-white tabular-nums">
                {activePlanLabel ?? 'All Movies · 50,000 UGX'}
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
              className="w-full h-11 rounded-full bg-[#1a2232] hover:bg-[#242e42] border border-[#2f3541] text-xs font-medium text-[#b7c0d1] transition-colors"
            >
              {isLoading ? 'Updating...' : 'Cancel Subscription'}
            </button>
          </div>
        ) : checkoutUrl ? (
          <div className="space-y-3.5">
            <div className="relative overflow-hidden rounded-xl border border-[#242e42] bg-[#0b1018]">
              {!isIframeLoaded && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0b1018] text-xs text-[#9aa5ba]">
                  <span className="h-5 w-5 animate-spin rounded-full border-2 border-[#fb954d] border-t-transparent" />
                  <span>Loading {gatewayDisplayName} checkout…</span>
                </div>
              )}
              <iframe
                name="calmaleng-checkout-frame"
                src={checkoutUrl}
                title={`${gatewayDisplayName} Checkout`}
                onLoad={() => setIsIframeLoaded(true)}
                allow="payment *"
                className="w-full h-[460px] sm:h-[520px] bg-white"
              />
            </div>

            {error && <p className="text-xs text-[#fb7185]" role="alert">{error}</p>}
          </div>
        ) : isWaitingForPayment ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#2a364d] bg-[#0f1622] p-4 space-y-2">
              <p className="text-sm font-semibold text-white">Approve the request on your phone</p>
              <p className="text-xs leading-relaxed text-[#9aa5ba]">
                {activeGateway?.name} sent a payment prompt for {currentPlan.priceUgx.toLocaleString()} UGX to {phone}.
                Keep this window open while we confirm the provider response.
              </p>
            </div>
            {error && <p className="text-xs text-[#fb7185]">{error}</p>}
          </div>
        ) : (
          <div className="space-y-4">
            {(is30MinPassActive || unlockedMovies.length > 0) && (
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

            {selectedPlan === 'per-movie' && (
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

            {user && activeGateway?.phoneRequired && (
              <div className="space-y-3 rounded-xl border border-[#222b3d] bg-[#0f1622] p-3">
                <div className="space-y-1.5">
                  <label htmlFor="payment-phone" className="text-xs font-medium text-white">Mobile-money phone number</label>
                  <input
                    id="payment-phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={phone}
                    onChange={(event) => setPhone(event.target.value)}
                    placeholder="0772 123 456"
                    className="h-10 w-full rounded-lg border border-[#2a364d] bg-[#131a26] px-3 text-sm text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fb954d]"
                  />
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
                <span>Secured by {activeGateway?.name || 'your payment provider'} · UGX</span>
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-[#fb954d] shrink-0" />
                <span>
                  {selectedPlan === '30-mins'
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
                (selectedPlan === 'per-movie' && !resolvedSelectedMovie)
              }
              onClick={() => void startCheckoutForPlan(currentPlan.id)}
              className="w-full h-11 rounded-full bg-gradient-to-b from-yellow-400 to-amber-500 hover:from-yellow-300 hover:to-amber-400 disabled:opacity-70 text-gray-950 text-sm font-semibold tabular-nums transition-all active:scale-[0.98]"
            >
              {!user
                ? `Continue to Login · ${currentPlan.priceUgx.toLocaleString()} UGX`
                : isLoading
                ? `Starting ${gatewayDisplayName} checkout…`
                : isGatewayLoading
                ? 'Loading payment option…'
                : !activeGateway
                ? 'Payments unavailable'
                : `Pay with ${activeGateway.name} · ${currentPlan.priceUgx.toLocaleString()} UGX`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
