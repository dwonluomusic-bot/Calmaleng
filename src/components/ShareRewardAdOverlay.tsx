import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Check, Copy, Gift, Share2, X } from 'lucide-react';
import type { AuthUser as User } from '../types/auth';
import { BRAND_LOGO_FALLBACK, BRAND_LOGO_SOURCE } from '../data/brand';
import {
  fetchMyReferral,
  REFERRAL_REWARD_UGX,
  REFERRAL_TARGET_COUNT,
  submitReferralClaim,
  type MyReferralSummary,
} from '../services/referralService';
import { hasUgandaNetworkBadge } from '../utils/ugandaPhone';
import { MtnPhoneBadge } from './MtnPhoneBadge';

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
const REFERRAL_BANNER_SRC = '/assets/aistudio/Wanluomovies_Family_Entertainment_Banner_d6359e8a.png';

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
  const [bannerFailed, setBannerFailed] = useState(false);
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
    const shareText = `Watch on ${siteName}! Share this link-${REFERRAL_TARGET_COUNT} people and get your ${REFERRAL_REWARD_UGX} UGX: ${shareUrl}`;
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
      setClaimSuccess('Payout request submitted. Admin will review and send 5,000 UGX via Mobile Money.');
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
      className="fixed inset-x-3 bottom-20 z-[65] mx-auto max-w-[360px] max-h-[calc(100dvh-6rem)] overflow-y-auto sm:inset-x-auto sm:right-5 sm:bottom-6 sm:w-[384px] sm:max-w-[384px] rounded-2xl border border-[#0057ff]/25 bg-white text-[#0f172a] shadow-[0_24px_60px_-14px_rgba(0,60,190,0.38)] dark:border-[#3b82f6]/35 dark:bg-[#0c1428] dark:text-slate-100"
    >
      {/* Hero Banner with integrated timer bar and floating close button */}
      <div className="relative h-[205px] w-full overflow-hidden bg-gradient-to-br from-[#0073ff] via-[#0057ff] to-[#003ecc]">
        {/* Slim countdown progress line */}
        <div className="absolute inset-x-0 top-0 z-20 h-1 bg-white/25 overflow-hidden">
          <div
            className="h-full bg-[#ffe600] transition-[width] duration-100 ease-linear"
            style={{ width: `${timerPct}%` }}
          />
        </div>

        {!bannerFailed ? (
          <img
            src={REFERRAL_BANNER_SRC}
            alt={`${siteName} family entertainment banner`}
            referrerPolicy="no-referrer"
            onError={() => setBannerFailed(true)}
            className="h-full w-full object-cover object-center"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center px-6 text-center text-white">
            <span className="font-display text-2xl font-extrabold tracking-tight">{siteName}</span>
          </div>
        )}

        <button
          type="button"
          onClick={handleClose}
          aria-label="Close referral ad"
          className="absolute right-2.5 top-2.5 z-20 inline-flex h-9 w-9 items-center justify-center rounded-full bg-black/50 text-white hover:bg-black/70 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ffe600]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Vibrant electric-blue reward band matching the banner */}
      <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-[#0057ff] to-[#003ecc] px-4 py-3 text-white">
        <div className="min-w-0">
          <p className="text-[11px] font-medium text-white/85 leading-none">
            Referral Reward <span aria-hidden="true">·</span>{' '}
            {paused || showClaimForm ? 'Paused' : `${secondsLeft}s`}
          </p>
          <h3 className="mt-1 font-display text-lg sm:text-xl font-extrabold tracking-tight text-white leading-none tabular-nums">
            Earn {rewardUgx.toLocaleString()} UGX
          </h3>
        </div>
        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#ffe600] text-[#082567] shadow-sm">
          <Gift className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>

      {/* Clean high-contrast content body */}
      <div className="p-4 space-y-3">
        {/* Shareable App Link */}
        <div className="space-y-2">
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1.5 pl-2 dark:border-slate-700/80 dark:bg-slate-900/70">
            <img
              src={logoSrc}
              alt={siteName}
              referrerPolicy="no-referrer"
              onError={() => {
                if (logoSrc !== logoFallbackUrl) {
                  setLogoSrc(logoFallbackUrl);
                }
              }}
              className="h-8 w-8 shrink-0 rounded-lg border border-slate-200 bg-white object-contain p-0.5 dark:border-slate-700"
            />
            <input
              type="text"
              readOnly
              value={shareUrl}
              aria-label="Referral app link"
              onFocus={(e) => e.currentTarget.select()}
              className="min-w-0 flex-1 bg-transparent text-xs font-medium text-slate-900 focus:outline-none truncate dark:text-slate-100"
            />
            <button
              type="button"
              onClick={handleCopy}
              className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-3 text-[11px] font-bold whitespace-nowrap transition-colors ${
                copied
                  ? 'bg-emerald-600 text-white'
                  : 'bg-[#0057ff] text-white hover:bg-[#0046cc]'
              }`}
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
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

          <div className="space-y-0.5 px-0.5">
            <p className="text-[13px] font-bold text-slate-900 leading-snug dark:text-white">
              Share this link-{targetCount} people and get your {rewardUgx} UGX
            </p>
            <p className="text-[11px] text-slate-600 leading-snug dark:text-slate-300">
              Verified unique sign-ups only <span aria-hidden="true">·</span> Paid via Mobile Money after admin verification.
            </p>
          </div>
        </div>

        {/* Real progress or sign-in prompt */}
        {user && !user.isAnonymous ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-semibold">
              <span className="text-slate-600 dark:text-slate-300">
                {loadingSummary ? 'Checking referrals…' : 'Verified referrals'}
              </span>
              <span className="text-slate-900 tabular-nums dark:text-white">
                {verifiedCount} / {targetCount}
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#0057ff] to-[#0099ff] transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            {summary?.status === 'pending_payout' && (
              <p className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 dark:bg-amber-500/15 dark:border-amber-500/30 dark:text-amber-200">
                Payout request pending admin review ({summary.claim?.phoneNumber}).
              </p>
            )}
            {summary?.status === 'paid' && (
              <p className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-200">
                {rewardUgx.toLocaleString()} UGX reward marked as paid.
              </p>
            )}
            {summary?.status === 'rejected' && (
              <p className="rounded-lg bg-rose-50 border border-rose-200 px-2.5 py-1.5 text-[11px] font-medium text-rose-800 dark:bg-rose-500/15 dark:border-rose-500/30 dark:text-rose-200">
                Previous request was rejected{summary.claim?.adminNote ? `: ${summary.claim.adminNote}` : '.'}
              </p>
            )}
            {claimSuccess && (
              <p className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-200">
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
            className="w-full rounded-xl border border-[#0057ff]/30 bg-[#0057ff]/[0.06] px-3 py-2 text-xs font-semibold text-[#0046cc] hover:bg-[#0057ff]/[0.12] transition-colors dark:border-[#3b82f6]/40 dark:bg-[#0057ff]/15 dark:text-[#93c5fd]"
          >
            Sign in to get your personal tracking link
          </button>
        )}

        {/* Payout claim form when eligible (10/10 verified referrals) */}
        {showClaimForm && summary && (summary.status === 'eligible' || summary.status === 'rejected') && (
          <form
            onSubmit={handleSubmitClaim}
            className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900/70"
          >
            <p className="text-[11px] font-semibold text-slate-900 dark:text-white">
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
              className="w-full h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0057ff] dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <div className="relative">
              <input
                type="tel"
                required
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="07XXXXXXXX (MTN / Airtel)"
                className={`w-full h-9 rounded-lg border border-slate-200 bg-white pl-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0057ff] dark:border-slate-700 dark:bg-slate-950 dark:text-white ${
                  hasUgandaNetworkBadge(phoneNumber) ? 'pr-10' : 'pr-2.5'
                }`}
              />
              <MtnPhoneBadge phone={phoneNumber} size="sm" className="right-1.5" />
            </div>
            {claimError && (
              <p className="text-[11px] font-medium text-rose-600 dark:text-rose-300">{claimError}</p>
            )}
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={claimSubmitting}
                className="flex-1 h-9 rounded-lg bg-[#0057ff] text-xs font-bold text-white hover:bg-[#0046cc] disabled:opacity-60 transition-colors"
              >
                {claimSubmitting ? 'Submitting…' : 'Submit Payout Request'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowClaimForm(false);
                  setClaimError('');
                }}
                className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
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
            className="flex-1 inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#ffe600] hover:bg-[#f5dc00] text-xs font-extrabold text-[#082567] shadow-sm transition-colors whitespace-nowrap active:scale-[0.98]"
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
              className="h-10 px-3.5 rounded-xl bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700 transition-colors whitespace-nowrap"
            >
              Claim UGX
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
