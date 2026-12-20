import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Check, Copy, Gift, Share2, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import { BRAND_LOGO_FALLBACK, BRAND_LOGO_SOURCE } from '../data/brand';
import {
  fetchMyReferral,
  REFERRAL_REWARD_UGX,
  REFERRAL_TARGET_COUNT,
  submitReferralClaim,
  type MyReferralSummary,
} from '../services/referralService';

interface ShareRewardAdOverlayProps {
  /** Starts the 6-second open delay once the app splash has finished. */
  appReady: boolean;
  user: User | null;
  siteName: string;
  logoUrl?: string;
  logoFallbackUrl?: string;
  disabled?: boolean;
  onOpenAuth: () => void;
}

const OPEN_DELAY_MS = 6000;
const VISIBLE_DURATION_MS = 10000;
const REAPPEAR_DELAY_MS = 20000;
const TICK_MS = 100;

export function ShareRewardAdOverlay({
  appReady,
  user,
  siteName,
  logoUrl = BRAND_LOGO_SOURCE,
  logoFallbackUrl = BRAND_LOGO_FALLBACK,
  disabled = false,
  onOpenAuth,
}: ShareRewardAdOverlayProps) {
  const [visible, setVisible] = useState(false);
  const [hasShownOnce, setHasShownOnce] = useState(false);
  const [remainingMs, setRemainingMs] = useState(VISIBLE_DURATION_MS);
  const [paused, setPaused] = useState(false);
  const [copied, setCopied] = useState(false);
  const [logoSrc, setLogoSrc] = useState(logoUrl || BRAND_LOGO_SOURCE);
  const [summary, setSummary] = useState<MyReferralSummary | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [showClaimForm, setShowClaimForm] = useState(false);
  const [fullName, setFullName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [claimSubmitting, setClaimSubmitting] = useState(false);
  const [claimError, setClaimError] = useState('');
  const [claimSuccess, setClaimSuccess] = useState('');

  useEffect(() => {
    setLogoSrc(logoUrl || BRAND_LOGO_SOURCE);
  }, [logoUrl]);

  // Immediately hide if a movie/TV player or disabled state becomes active
  useEffect(() => {
    if (!disabled) return;
    setVisible(false);
    setPaused(false);
    setShowClaimForm(false);
  }, [disabled]);

  // Show 6 seconds after app opens, then come back 20 seconds after closing
  useEffect(() => {
    if (!appReady || disabled || visible) return;
    const delayMs = hasShownOnce ? REAPPEAR_DELAY_MS : OPEN_DELAY_MS;
    const timer = window.setTimeout(() => {
      setHasShownOnce(true);
      setPaused(false);
      setShowClaimForm(false);
      setRemainingMs(VISIBLE_DURATION_MS);
      setVisible(true);
    }, delayMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [appReady, disabled, visible, hasShownOnce]);

  // Load real server-side referral status for signed-in users
  useEffect(() => {
    if (!visible || !user || user.isAnonymous) {
      setSummary(null);
      return;
    }
    let cancelled = false;
    setLoadingSummary(true);
    fetchMyReferral()
      .then((data) => {
        if (!cancelled) {
          setSummary(data);
          if (!fullName && user.displayName) {
            setFullName(user.displayName);
          }
        }
      })
      .catch(() => {
        if (!cancelled) setSummary(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingSummary(false);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, user]);

  // 10-second auto-dismiss countdown (pauses while interacting or filling payout form)
  useEffect(() => {
    if (!visible || paused || showClaimForm) return;
    const interval = window.setInterval(() => {
      setRemainingMs((prev) => {
        const next = prev - TICK_MS;
        if (next <= 0) {
          setVisible(false);
          setPaused(false);
          setShowClaimForm(false);
          return 0;
        }
        return next;
      });
    }, TICK_MS);

    return () => window.clearInterval(interval);
  }, [visible, paused, showClaimForm]);

  const shareUrl = useMemo(() => {
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : '';
    if (!origin) return '';
    if (summary?.code) {
      return `${origin}/?ref=${encodeURIComponent(summary.code)}`;
    }
    return `${origin}/`;
  }, [summary?.code]);

  const handleClose = () => {
    setVisible(false);
    setPaused(false);
    setShowClaimForm(false);
  };

  const handleCopy = async () => {
    if (!shareUrl) return;
    setPaused(true);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = shareUrl;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2500);
      } catch {
        // Ignore clipboard fallback error
      }
      document.body.removeChild(textarea);
    }
  };

  const handleNativeShare = async () => {
    if (!shareUrl) return;
    setPaused(true);
    const shareText = `Watch on ${siteName}! Share this link for ${REFERRAL_TARGET_COUNT} people and get ${REFERRAL_REWARD_UGX.toLocaleString()} UGX: ${shareUrl}`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: siteName,
          text: shareText,
          url: shareUrl,
        });
        return;
      } catch {
        // Fallback to copy when share sheet is canceled or unavailable
      }
    }
    await handleCopy();
  };

  const handleSubmitClaim = async (e: FormEvent) => {
    e.preventDefault();
    setClaimError('');
    setClaimSuccess('');
    setClaimSubmitting(true);
    try {
      const updated = await submitReferralClaim({
        fullName: fullName.trim(),
        phoneNumber: phoneNumber.trim(),
      });
      setSummary(updated);
      setShowClaimForm(false);
      setClaimSuccess('Payout request submitted. Admin will review and send 10,000 UGX via Mobile Money.');
    } catch (err) {
      setClaimError(err instanceof Error ? err.message : 'Unable to submit payout request.');
    } finally {
      setClaimSubmitting(false);
    }
  };

  if (disabled || !visible || !shareUrl) return null;

  const verifiedCount = summary?.verifiedCount ?? 0;
  const targetCount = summary?.targetCount ?? REFERRAL_TARGET_COUNT;
  const rewardUgx = summary?.rewardUgx ?? REFERRAL_REWARD_UGX;
  const progressPct = Math.min(100, Math.round((verifiedCount / targetCount) * 100));
  const timerPct = Math.max(0, Math.min(100, (remainingMs / VISIBLE_DURATION_MS) * 100));
  const secondsLeft = Math.max(1, Math.ceil(remainingMs / 1000));

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label="Share and earn referral reward"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => {
        if (!showClaimForm) setPaused(false);
      }}
      onFocus={() => setPaused(true)}
      className="fixed inset-x-3 bottom-20 z-[65] mx-auto max-w-md sm:inset-x-auto sm:right-5 sm:bottom-6 sm:w-[390px] rounded-2xl border border-brand/45 bg-surface-strong/95 shadow-2xl backdrop-blur-md overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-300"
    >
      {/* 10-second countdown bar */}
      <div className="h-1 w-full bg-subtle/40 overflow-hidden">
        <div
          className="h-full bg-brand transition-[width] duration-100 ease-linear"
          style={{ width: `${timerPct}%` }}
        />
      </div>

      <div className="p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand/15 border border-brand/30 text-brand-ink">
              <Gift className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-brand-ink">
                Referral Reward · {paused || showClaimForm ? 'Paused' : `${secondsLeft}s`}
              </p>
              <h3 className="font-display text-sm font-bold text-foreground leading-snug">
                Earn {rewardUgx.toLocaleString()} UGX
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close referral ad"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-subtle bg-surface text-muted hover:text-foreground hover:bg-surface-hover transition-colors"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Shareable App Link */}
        <div className="rounded-xl border border-subtle bg-surface p-2.5 space-y-2">
          <div className="flex items-center gap-2">
            <img
              src={logoSrc}
              alt={siteName}
              onError={() => {
                if (logoSrc !== logoFallbackUrl) {
                  setLogoSrc(logoFallbackUrl);
                }
              }}
              className="h-8 w-8 shrink-0 rounded-lg border border-subtle bg-white object-contain p-0.5"
            />
            <input
              type="text"
              readOnly
              value={shareUrl}
              aria-label="Referral app link"
              onFocus={(e) => e.currentTarget.select()}
              className="min-w-0 flex-1 bg-transparent text-xs font-medium text-foreground focus:outline-none truncate"
            />
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-subtle bg-surface-strong px-2.5 text-[11px] font-semibold text-foreground hover:bg-surface-hover transition-colors"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>

          <p className="text-xs font-semibold text-foreground leading-snug">
            Share this link for {targetCount} people and get your {rewardUgx.toLocaleString()}ugx
          </p>
          <p className="text-[11px] text-muted leading-snug">
            Verified unique sign-ups only · Paid via Mobile Money after admin verification.
          </p>
        </div>

        {/* Real progress or sign-in prompt */}
        {user && !user.isAnonymous ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] font-semibold">
              <span className="text-muted">
                {loadingSummary ? 'Checking referrals…' : 'Verified referrals'}
              </span>
              <span className="text-foreground tabular-nums">
                {verifiedCount} / {targetCount}
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-surface border border-subtle overflow-hidden">
              <div
                className="h-full rounded-full bg-brand transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            {summary?.status === 'pending_payout' && (
              <p className="rounded-lg bg-amber-500/12 border border-amber-500/30 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-200">
                Payout request pending admin review ({summary.claim?.phoneNumber}).
              </p>
            )}
            {summary?.status === 'paid' && (
              <p className="rounded-lg bg-emerald-500/12 border border-emerald-500/30 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800 dark:text-emerald-200">
                {rewardUgx.toLocaleString()} UGX reward marked as paid.
              </p>
            )}
            {summary?.status === 'rejected' && (
              <p className="rounded-lg bg-rose-500/12 border border-rose-500/30 px-2.5 py-1.5 text-[11px] font-medium text-rose-800 dark:text-rose-200">
                Previous request was rejected{summary.claim?.adminNote ? `: ${summary.claim.adminNote}` : '.'}
              </p>
            )}
            {claimSuccess && (
              <p className="rounded-lg bg-emerald-500/12 border border-emerald-500/30 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800 dark:text-emerald-200">
                {claimSuccess}
              </p>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              handleClose();
              onOpenAuth();
            }}
            className="w-full rounded-xl border border-brand/35 bg-brand/10 px-3 py-2 text-xs font-semibold text-brand-ink hover:bg-brand/15 transition-colors"
          >
            Sign in to get your personal tracking link
          </button>
        )}

        {/* Payout claim form when eligible (10/10 verified referrals) */}
        {showClaimForm && summary && (summary.status === 'eligible' || summary.status === 'rejected') && (
          <form onSubmit={handleSubmitClaim} className="space-y-2 rounded-xl border border-subtle bg-surface p-2.5">
            <p className="text-[11px] font-semibold text-foreground">
              Enter Uganda Mobile Money details for your {rewardUgx.toLocaleString()} UGX payout:
            </p>
            <input
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Full name"
              className="w-full h-9 rounded-lg border border-subtle bg-surface-strong px-2.5 text-xs text-foreground placeholder:text-muted focus:outline-none focus:border-brand"
            />
            <input
              type="tel"
              required
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              placeholder="07XXXXXXXX (MTN / Airtel)"
              className="w-full h-9 rounded-lg border border-subtle bg-surface-strong px-2.5 text-xs text-foreground placeholder:text-muted focus:outline-none focus:border-brand"
            />
            {claimError && (
              <p className="text-[11px] font-medium text-rose-600 dark:text-rose-300">{claimError}</p>
            )}
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={claimSubmitting}
                className="flex-1 h-9 rounded-lg bg-brand text-xs font-bold text-brand-foreground hover:bg-brand-bright disabled:opacity-60 transition-colors"
              >
                {claimSubmitting ? 'Submitting…' : 'Submit Payout Request'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowClaimForm(false);
                  setClaimError('');
                }}
                className="h-9 px-3 rounded-lg border border-subtle bg-surface-strong text-xs font-medium text-muted hover:text-foreground transition-colors"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {/* Primary actions */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleNativeShare}
            className="flex-1 inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-brand hover:bg-brand-bright text-xs font-bold text-brand-foreground transition-colors"
          >
            <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Share Link</span>
          </button>

          {summary && (summary.status === 'eligible' || summary.status === 'rejected') && !showClaimForm && (
            <button
              type="button"
              onClick={() => {
                setPaused(true);
                setShowClaimForm(true);
              }}
              className="h-9 px-3 rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-xs font-bold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/25 transition-colors whitespace-nowrap"
            >
              Claim UGX
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
