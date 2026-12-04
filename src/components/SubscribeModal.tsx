import { useEffect, useMemo, useState } from 'react';
import { X, Check, ArrowLeft } from 'lucide-react';
import { User } from 'firebase/auth';
import { UgandaPlanId } from '../services/firestoreService';

interface PlanOption {
  id: UgandaPlanId;
  label: string;
  priceUgx: number;
  subtitle: string;
  tag?: string;
}

interface SubscribeModalProps {
  isOpen: boolean;
  isSubscribed: boolean;
  user: User | null;
  activePlanLabel: string | null;
  prices: Record<UgandaPlanId, number>;
  onActivate: (planId: UgandaPlanId, planLabel: string) => Promise<void>;
  onCancelPlan: () => Promise<void>;
  onRequireAuth: () => void;
  onClose: () => void;
}

export function SubscribeModal({
  isOpen,
  isSubscribed,
  user,
  activePlanLabel,
  prices,
  onActivate,
  onCancelPlan,
  onRequireAuth,
  onClose,
}: SubscribeModalProps) {
  const plans = useMemo<PlanOption[]>(
    () => [
      {
        id: '1-day',
        label: '1 Day',
        priceUgx: prices['1-day'],
        subtitle: '24-hour full access',
      },
      {
        id: '3-days',
        label: '3 Days',
        priceUgx: prices['3-days'],
        subtitle: '72-hour weekend pass',
      },
      {
        id: '1-week',
        label: '1 Week',
        priceUgx: prices['1-week'],
        subtitle: '7 days unlimited',
      },
      {
        id: '1-month',
        label: '1 Month',
        priceUgx: prices['1-month'],
        subtitle: '30 days unlimited',
        tag: 'Best value',
      },
    ],
    [prices]
  );

  const [selectedPlan, setSelectedPlan] = useState<UgandaPlanId>('1-month');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [orderTrackingId, setOrderTrackingId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setError('');
    }
  }, [isOpen]);

  // Poll Pesapal transaction status while checkout iframe is open
  useEffect(() => {
    if (!isOpen || !orderTrackingId || !user) return;
    let active = true;

    const checkStatus = async () => {
      try {
        const idToken = await user.getIdToken();
        const res = await fetch(
          `/api/pesapal/status?orderTrackingId=${encodeURIComponent(orderTrackingId)}`,
          {
            headers: { Authorization: `Bearer ${idToken}` },
          }
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          verified?: boolean;
          status?: string;
          planId?: UgandaPlanId;
          planLabel?: string;
        };

        if (!active) return;

        if (data.verified) {
          const planId = data.planId ?? selectedPlan;
          const plan = plans.find((p) => p.id === planId) ?? plans[3];
          const label =
            data.planLabel || `${plan.label} · ${plan.priceUgx.toLocaleString()} UGX`;
          await onActivate(planId, label);
          setCheckoutUrl(null);
          setOrderTrackingId(null);
          onClose();
        }
      } catch {
        // retry on next poll interval
      }
    };

    const timer = window.setInterval(() => {
      void checkStatus();
    }, 3500);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isOpen, orderTrackingId, user, selectedPlan, plans, onActivate, onClose]);

  if (!isOpen) return null;

  const currentPlan = plans.find((p) => p.id === selectedPlan) ?? plans[3];

  const handleStartPesapalCheckout = async () => {
    if (!user) {
      onClose();
      onRequireAuth();
      return;
    }

    setError('');
    setIsLoading(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/pesapal/submit-order', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ planId: currentPlan.id }),
      });

      const data = (await res.json().catch(() => null)) as {
        redirectUrl?: string;
        orderTrackingId?: string;
        error?: string;
      } | null;

      if (!data) {
        setError(
          res.status === 404
            ? 'Checkout is temporarily unavailable. Please try again later.'
            : 'Checkout returned an unexpected response. Please try again.'
        );
        return;
      }

      if (!res.ok || !data.redirectUrl || !data.orderTrackingId) {
        setError(data.error || 'Could not start Pesapal checkout.');
        return;
      }

      setOrderTrackingId(data.orderTrackingId);
      setCheckoutUrl(data.redirectUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error starting checkout.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4 md:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="subscribe-modal-title"
    >
      <div
        className={`w-full ${
          checkoutUrl ? 'max-w-xl md:max-w-2xl' : 'max-w-md sm:max-w-lg'
        } max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-[#131a26] border border-[#242e42] p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 shadow-2xl space-y-5`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            {checkoutUrl && (
              <button
                type="button"
                onClick={() => {
                  setCheckoutUrl(null);
                  setOrderTrackingId(null);
                }}
                aria-label="Back to plans"
                className="w-9 h-9 rounded-full bg-[#1b2333] hover:bg-[#242f45] text-white flex items-center justify-center"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div>
              <h2
                id="subscribe-modal-title"
                className="font-display text-xl font-bold text-white"
              >
                {checkoutUrl ? 'Pesapal Checkout' : 'wanluomovies Pass'}
              </h2>
              <p className="text-xs text-[#8e98ad] mt-1">
                {checkoutUrl
                  ? `${currentPlan.label} · ${currentPlan.priceUgx.toLocaleString()} UGX`
                  : 'Choose a pass to unlock HD watching and offline downloads.'}
              </p>
            </div>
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

        {isSubscribed ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-[#162721] border border-[#2a5440] space-y-1">
              <p className="text-xs font-semibold text-[#6ee7b7]">
                Active Uganda Pass
              </p>
              <p className="text-sm font-bold text-white tabular-nums">
                {activePlanLabel ?? 'Subscribed'}
              </p>
              <p className="text-[11px] text-[#94c9b0]">
                1080p HD streaming and offline downloads are unlocked.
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
          <div className="space-y-3">
            <div className="w-full h-[min(62dvh,460px)] rounded-xl overflow-hidden bg-white border border-[#242e42]">
              <iframe
                src={checkoutUrl}
                title="Pesapal Payment Checkout"
                className="w-full h-full border-0"
              />
            </div>

            {error && <p className="text-xs text-[#fb7185] text-center">{error}</p>}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5">
              {plans.map((plan) => {
                const selected = plan.id === selectedPlan;
                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => setSelectedPlan(plan.id)}
                    className={`p-3 rounded-xl border text-left transition-colors min-h-[76px] ${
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
                    <p className="text-base font-bold text-white tabular-nums mt-1">
                      {plan.priceUgx.toLocaleString()} UGX
                    </p>
                    <p className="text-[11px] text-[#6d778a] mt-0.5">
                      {plan.subtitle}
                    </p>
                  </button>
                );
              })}
            </div>

            <ul className="space-y-1.5 text-xs text-[#b7c0d1]">
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-[#fb954d] shrink-0" />
                <span>Secured by Pesapal UGX checkout</span>
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-[#fb954d] shrink-0" />
                <span>Instant unlock for watching & offline downloads</span>
              </li>
            </ul>

            {error && <p className="text-xs text-[#fb7185]">{error}</p>}

            <button
              type="button"
              disabled={isLoading}
              onClick={handleStartPesapalCheckout}
              className="w-full h-11 rounded-full bg-gradient-to-b from-[#fb954d] to-[#fa8a40] hover:from-[#fca161] hover:to-[#fb954d] disabled:opacity-70 text-white text-sm font-semibold tabular-nums transition-all active:scale-[0.98]"
            >
              {isLoading
                ? 'Connecting to Pesapal...'
                : !user
                ? `Sign in to Pay ${currentPlan.priceUgx.toLocaleString()} UGX`
                : `Pay ${currentPlan.priceUgx.toLocaleString()} UGX via Pesapal`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
