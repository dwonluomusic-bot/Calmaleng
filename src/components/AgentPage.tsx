import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Check,
  Clock,
  Copy,
  Download,
  Film,
  Mail,
  Phone,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { CatalogItem } from '../data/catalog';
import { isWatchOnlyPlan, PricingPlan } from '../services/firestoreService';
import type { CheckoutPlanId } from '../services/paymentGatewayService';
import { getDisplayDuration } from '../hooks/useResolvedDurations';
import { ResilientPosterImage } from './ResilientPosterImage';

interface AgentPageProps {
  catalogItems: CatalogItem[];
  resolvedDurations?: Record<string, string>;
  pricingPlans: PricingPlan[];
  currentUser: User | null;
  isAdmin: boolean;
  hasFullCatalogPass: boolean;
  hasActiveTimedPass: boolean;
  isWatchOnlyTimedPass: boolean;
  passExpiresAtMs: number;
  unlockedMovies: string[];
  downloads: string[];
  activePlanLabel: string | null;
  nowMs: number;
  onSelectItem: (item: CatalogItem) => void;
  onBrowseMovies: () => void;
  onOpenSubscribe: (preferredPlan?: CheckoutPlanId) => void;
  onOpenAuth: () => void;
}

interface AgentRegistrationDraft {
  fullName: string;
  phone: string;
  location: string;
  businessName: string;
  notes: string;
}

const REGISTRATION_DRAFT_STORAGE_KEY = 'wanluomovies-agent-registration-v1';

const SUPPORT_CONTACTS = [
  {
    name: 'Producer Robinson',
    role: 'Distribution & Agent Desk',
    phone: '0783018655',
    telHref: 'tel:0783018655',
  },
  {
    name: 'Producer Tommis Brown',
    role: 'Operations & Licensing',
    phone: '0786037459',
    telHref: 'tel:0786037459',
  },
] as const;

const SUPPORT_EMAIL = 'wanluomovies@gmail.com';

const AGENT_STEPS = [
  {
    step: '01',
    title: 'Register with Producers',
    body: 'Submit your shop or bibanda details below or call our producer desk directly so your distribution location is verified.',
  },
  {
    step: '02',
    title: 'Activate Agent Pass',
    body: 'Sign in and unlock a download-eligible pass using MTN or Airtel Mobile Money so offline HD files stay enabled.',
  },
  {
    step: '03',
    title: 'Download & Distribute',
    body: 'Save full translated movies and multi-episode series offline and keep your catalog updated with the newest releases.',
  },
] as const;

function readRegistrationDraft(): AgentRegistrationDraft {
  const empty: AgentRegistrationDraft = {
    fullName: '',
    phone: '',
    location: '',
    businessName: '',
    notes: '',
  };
  if (typeof window === 'undefined') return empty;
  try {
    const raw = window.localStorage.getItem(REGISTRATION_DRAFT_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<AgentRegistrationDraft> | null;
    if (!parsed || typeof parsed !== 'object') return empty;
    return {
      fullName: typeof parsed.fullName === 'string' ? parsed.fullName : '',
      phone: typeof parsed.phone === 'string' ? parsed.phone : '',
      location: typeof parsed.location === 'string' ? parsed.location : '',
      businessName: typeof parsed.businessName === 'string' ? parsed.businessName : '',
      notes: typeof parsed.notes === 'string' ? parsed.notes : '',
    };
  } catch {
    return empty;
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

async function copyText(value: string): Promise<boolean> {
  const trimmed = value.trim();
  if (!trimmed || typeof window === 'undefined') return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(trimmed);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = trimmed;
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

export function AgentPage({
  catalogItems,
  resolvedDurations,
  pricingPlans,
  currentUser,
  isAdmin,
  hasFullCatalogPass,
  hasActiveTimedPass,
  isWatchOnlyTimedPass,
  passExpiresAtMs,
  unlockedMovies,
  downloads,
  activePlanLabel,
  nowMs,
  onSelectItem,
  onBrowseMovies,
  onOpenSubscribe,
  onOpenAuth,
}: AgentPageProps) {
  const [draft, setDraft] = useState<AgentRegistrationDraft>(() => readRegistrationDraft());
  const [formError, setFormError] = useState('');
  const [formFeedback, setFormFeedback] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(REGISTRATION_DRAFT_STORAGE_KEY, JSON.stringify(draft));
    } catch {
      // Ignore storage quota errors
    }
  }, [draft]);

  useEffect(() => {
    if (!copiedKey) return;
    const timer = window.setTimeout(() => setCopiedKey(null), 2200);
    return () => window.clearTimeout(timer);
  }, [copiedKey]);

  const videoCatalog = useMemo(
    () => catalogItems.filter((item) => item.type === 'movie' || item.type === 'series'),
    [catalogItems]
  );

  const moviesCount = useMemo(
    () => videoCatalog.filter((item) => item.type === 'movie').length,
    [videoCatalog]
  );

  const seriesCount = useMemo(
    () => videoCatalog.filter((item) => item.type === 'series').length,
    [videoCatalog]
  );

  const latestDownloadTitles = useMemo(() => videoCatalog.slice(0, 6), [videoCatalog]);

  const agentPlan = useMemo(
    () =>
      pricingPlans.find(
        (plan) => plan.id === 'agent' || plan.label.toLowerCase().includes('agent')
      ) ?? null,
    [pricingPlans]
  );

  const downloadEligiblePlans = useMemo(
    () =>
      pricingPlans.filter(
        (plan) =>
          plan.accessType !== 'music-upload' &&
          !isWatchOnlyPlan(plan, plan.label)
      ),
    [pricingPlans]
  );

  const hasDownloadPass = isAdmin || hasFullCatalogPass || (hasActiveTimedPass && !isWatchOnlyTimedPass);
  const remainingPassMs = hasActiveTimedPass && passExpiresAtMs > nowMs ? passExpiresAtMs - nowMs : 0;

  const handleCopy = async (key: string, value: string) => {
    const ok = await copyText(value);
    if (ok) {
      setCopiedKey(key);
    }
  };

  const buildRegistrationSummary = () => {
    const lines = [
      'Wanluomovies Agent Registration',
      `Full Name: ${draft.fullName.trim()}`,
      `Phone: ${draft.phone.trim()}`,
      `Town / District: ${draft.location.trim()}`,
      `Bibanda / Shop Name: ${draft.businessName.trim() || 'Not specified'}`,
      `Account Email: ${currentUser?.email || 'Not signed in'}`,
      `Notes: ${draft.notes.trim() || 'None'}`,
    ];
    return lines.join('\n');
  };

  const validateRegistration = (): boolean => {
    if (!draft.fullName.trim()) {
      setFormError('Enter your full name to submit your agent registration.');
      setFormFeedback('');
      return false;
    }
    if (draft.phone.trim().length < 7) {
      setFormError('Enter a valid Uganda mobile number (e.g. 0783018655).');
      setFormFeedback('');
      return false;
    }
    if (!draft.location.trim()) {
      setFormError('Enter your town or district (e.g. Kampala, Gulu, Lira).');
      setFormFeedback('');
      return false;
    }
    setFormError('');
    return true;
  };

  const handleSubmitEmail = (e: FormEvent) => {
    e.preventDefault();
    if (!validateRegistration()) return;
    const subject = `Wanluomovies Agent Application - ${draft.fullName.trim()}`;
    const body = buildRegistrationSummary();
    setFormFeedback('Opening your email app with your agent registration details.');
    window.location.href = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  const handleCopyRegistration = async () => {
    if (!validateRegistration()) return;
    const ok = await copyText(buildRegistrationSummary());
    if (ok) {
      setCopiedKey('registration');
      setFormFeedback('Agent details copied. Paste and send to Producer Robinson or Producer Tommis Brown.');
    } else {
      setFormError('Unable to copy automatically. Use Send via Email or call the producer desk.');
    }
  };

  return (
    <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8 pb-[calc(92px+env(safe-area-inset-bottom))] space-y-10">
      <section className="border-b border-slate-200 pb-7">
        <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#ea580c]">
          Wanluomovies · Uganda
        </p>
        <div className="mt-2 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl space-y-2">
            <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-slate-900">
              Wanluomovies Agent Portal
            </h1>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
              Partner with Wanluomovies for bibanda, video halls, and local distribution across Uganda with offline HD movie and series downloads.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-4 sm:gap-6 border-t border-slate-200 pt-4 lg:border-t-0 lg:pt-0 lg:text-right">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Movies</p>
              <p className="mt-0.5 font-display text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
                {moviesCount}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Series</p>
              <p className="mt-0.5 font-display text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
                {seriesCount}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Access</p>
              <p className="mt-0.5 font-display text-xl sm:text-2xl font-bold text-[#ea580c]">
                Offline HD
              </p>
            </div>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="agent-pass-heading"
        className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5 sm:p-7"
      >
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2.5 max-w-2xl">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-[#ea580c]">
              <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Agent Pass Status</span>
            </div>

            {!currentUser ? (
              <>
                <h2 id="agent-pass-heading" className="font-display text-xl sm:text-2xl font-bold text-slate-900">
                  Sign in to check or activate your Agent Pass
                </h2>
                <p className="text-sm text-slate-600">
                  Use your Wanluomovies account to activate offline downloads, manage unlocked titles, and track your active pass timer.
                </p>
              </>
            ) : hasDownloadPass ? (
              <>
                <h2 id="agent-pass-heading" className="font-display text-xl sm:text-2xl font-bold text-slate-900">
                  {activePlanLabel || (isAdmin ? 'Admin · Full Agent Access' : 'Full Download Pass Active')}
                </h2>
                <p className="text-sm text-slate-600">
                  Signed in as <span className="font-semibold text-slate-900">{currentUser.email}</span>. Offline downloads are unlocked across movies and series.
                </p>
              </>
            ) : isWatchOnlyTimedPass ? (
              <>
                <h2 id="agent-pass-heading" className="font-display text-xl sm:text-2xl font-bold text-slate-900">
                  Watch-Only Pass Active ({activePlanLabel || 'Streaming Only'})
                </h2>
                <p className="text-sm text-slate-600">
                  Your current pass allows streaming only. Upgrade to an Agent or download-enabled pass below to save files for offline distribution.
                </p>
              </>
            ) : (
              <>
                <h2 id="agent-pass-heading" className="font-display text-xl sm:text-2xl font-bold text-slate-900">
                  No active Agent Pass on this account
                </h2>
                <p className="text-sm text-slate-600">
                  Signed in as <span className="font-semibold text-slate-900">{currentUser.email}</span>. Activate {agentPlan ? `the ${agentPlan.label}` : 'a download-eligible pass'} to start downloading movies and series offline.
                </p>
              </>
            )}

            {currentUser && (
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1 text-xs font-medium text-slate-600 tabular-nums">
                {remainingPassMs > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-slate-900 font-semibold">
                    <Clock className="w-3.5 h-3.5 text-[#ea580c]" aria-hidden="true" />
                    Time left: {formatCountdown(remainingPassMs)}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <Download className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  Saved downloads: {downloads.length}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Film className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  Unlocked single titles: {unlockedMovies.length}
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-3 shrink-0">
            {agentPlan && (
              <div className="text-left lg:text-right">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {agentPlan.label}
                </p>
                <p className="font-display text-xl font-bold text-slate-900 tabular-nums">
                  UGX {agentPlan.priceUgx.toLocaleString()}
                </p>
                {agentPlan.durationMinutes ? (
                  <p className="text-[11px] font-medium text-slate-500">
                    {agentPlan.durationMinutes >= 1440 && agentPlan.durationMinutes % 1440 === 0
                      ? `${agentPlan.durationMinutes / 1440} ${agentPlan.durationMinutes / 1440 === 1 ? 'day' : 'days'} pass`
                      : agentPlan.durationMinutes >= 60 && agentPlan.durationMinutes % 60 === 0
                      ? `${agentPlan.durationMinutes / 60} ${agentPlan.durationMinutes / 60 === 1 ? 'hour' : 'hours'} pass`
                      : `${agentPlan.durationMinutes} min pass`}
                  </p>
                ) : null}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              {!currentUser && (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="min-h-[44px] px-5 rounded-full border border-slate-300 bg-white hover:bg-slate-100 text-xs sm:text-sm font-semibold text-slate-900 inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <UserCheck className="w-4 h-4 text-[#ea580c]" aria-hidden="true" />
                  <span>Sign In</span>
                </button>
              )}

              {agentPlan ? (
                <button
                  type="button"
                  onClick={() => onOpenSubscribe(agentPlan.id)}
                  className="min-h-[44px] px-5 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm shadow-[#ea580c]/25 transition-colors"
                >
                  <span>{hasDownloadPass ? 'Extend Agent Pass' : 'Activate Agent Pass'}</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onOpenSubscribe(downloadEligiblePlans[0]?.id)}
                  className="min-h-[44px] px-5 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm shadow-[#ea580c]/25 transition-colors"
                >
                  <span>Choose a Download Pass</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              )}

              {hasDownloadPass && (
                <button
                  type="button"
                  onClick={onBrowseMovies}
                  className="min-h-[44px] px-5 rounded-full border border-slate-300 bg-white hover:bg-slate-100 text-xs sm:text-sm font-semibold text-slate-900 inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <span>Browse Movies &amp; Series</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {!agentPlan && downloadEligiblePlans.length > 0 && (
          <div className="mt-5 pt-4 border-t border-slate-200 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-600">
            <span className="font-semibold text-slate-800">Available download passes:</span>
            {downloadEligiblePlans.map((plan) => (
              <button
                key={plan.id}
                type="button"
                onClick={() => onOpenSubscribe(plan.id)}
                className="min-h-[44px] inline-flex items-center gap-1.5 font-semibold text-slate-800 hover:text-[#ea580c] transition-colors tabular-nums"
              >
                <span>{plan.label}</span>
                <span className="text-slate-400">·</span>
                <span className="text-[#ea580c]">UGX {plan.priceUgx.toLocaleString()}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="agent-guide-heading" className="space-y-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#ea580c]">
            How It Works
          </p>
          <h2 id="agent-guide-heading" className="mt-1 font-display text-xl sm:text-2xl font-bold text-slate-900">
            Become a Wanluomovies Agent
          </h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 border-t border-slate-200 pt-5">
          {AGENT_STEPS.map((item) => (
            <div key={item.step} className="space-y-2">
              <p className="font-display text-sm font-bold tracking-widest text-[#ea580c] tabular-nums">
                {item.step}
              </p>
              <h3 className="font-display text-base font-bold text-slate-900">
                {item.title}
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                {item.body}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section
        aria-labelledby="agent-registration-heading"
        className="grid grid-cols-1 lg:grid-cols-12 gap-8 border-t border-slate-200 pt-8"
      >
        <div className="lg:col-span-5 space-y-5">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#ea580c]">
              Producer Support Desk
            </p>
            <h2 id="agent-registration-heading" className="mt-1 font-display text-xl sm:text-2xl font-bold text-slate-900">
              Direct Producer Contacts
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Reach our Kampala producer team directly for agent onboarding, bulk bibanda licensing, or offline file assistance.
            </p>
          </div>

          <div className="divide-y divide-slate-200 border-y border-slate-200">
            {SUPPORT_CONTACTS.map((contact) => (
              <div
                key={contact.phone}
                className="py-4 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900">{contact.name}</p>
                  <p className="text-xs text-slate-500">{contact.role}</p>
                  <p className="mt-1 text-sm font-semibold text-slate-800 tabular-nums">
                    {contact.phone}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleCopy(contact.phone, contact.phone)}
                    aria-label={`Copy ${contact.name} phone number`}
                    className="min-h-[44px] min-w-[44px] px-3 rounded-full border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    {copiedKey === contact.phone ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                  <a
                    href={contact.telHref}
                    className="min-h-[44px] px-4 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Call</span>
                  </a>
                </div>
              </div>
            ))}

            <div className="py-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900">Agent Support Email</p>
                <p className="mt-0.5 text-sm font-medium text-slate-700 truncate">
                  {SUPPORT_EMAIL}
                </p>
              </div>
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="min-h-[44px] px-4 rounded-full border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
              >
                <Mail className="w-3.5 h-3.5 text-[#ea580c]" aria-hidden="true" />
                <span>Email</span>
              </a>
            </div>
          </div>
        </div>

        <form
          onSubmit={handleSubmitEmail}
          className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4"
        >
          <div>
            <h3 className="font-display text-lg sm:text-xl font-bold text-slate-900">
              Agent Registration Details
            </h3>
            <p className="mt-1 text-xs sm:text-sm text-slate-600">
              Your draft is saved automatically on this device. Send via email or copy to message our producers.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Full Name</span>
              <input
                type="text"
                value={draft.fullName}
                onChange={(e) => setDraft((prev) => ({ ...prev, fullName: e.target.value }))}
                placeholder="Okello Patrick"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#ea580c] focus:ring-1 focus:ring-[#ea580c]/30"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Mobile Number</span>
              <input
                type="tel"
                value={draft.phone}
                onChange={(e) => setDraft((prev) => ({ ...prev, phone: e.target.value }))}
                placeholder="0783018655"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder-slate-400 tabular-nums focus:outline-none focus:border-[#ea580c] focus:ring-1 focus:ring-[#ea580c]/30"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Town / District</span>
              <input
                type="text"
                value={draft.location}
                onChange={(e) => setDraft((prev) => ({ ...prev, location: e.target.value }))}
                placeholder="Kampala / Lira / Gulu"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#ea580c] focus:ring-1 focus:ring-[#ea580c]/30"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Bibanda / Shop Name</span>
              <input
                type="text"
                value={draft.businessName}
                onChange={(e) => setDraft((prev) => ({ ...prev, businessName: e.target.value }))}
                placeholder="Optional shop or hall name"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#ea580c] focus:ring-1 focus:ring-[#ea580c]/30"
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-700">Notes</span>
            <textarea
              rows={3}
              value={draft.notes}
              onChange={(e) => setDraft((prev) => ({ ...prev, notes: e.target.value }))}
              placeholder="Preferred movie categories, storage setup, or questions for the producers"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#ea580c] focus:ring-1 focus:ring-[#ea580c]/30 resize-y"
            />
          </label>

          {formError && (
            <p role="alert" className="text-xs font-medium text-red-600">
              {formError}
            </p>
          )}
          {formFeedback && (
            <p className="text-xs font-medium text-emerald-700">
              {formFeedback}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="submit"
              className="min-h-[44px] px-5 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <Mail className="w-4 h-4" aria-hidden="true" />
              <span>Send via Email</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyRegistration()}
              className="min-h-[44px] px-5 rounded-full border border-slate-300 bg-white hover:bg-slate-100 text-xs sm:text-sm font-semibold text-slate-800 inline-flex items-center justify-center gap-2 transition-colors"
            >
              {copiedKey === 'registration' ? (
                <>
                  <Check className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                  <span>Details Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" aria-hidden="true" />
                  <span>Copy Details</span>
                </>
              )}
            </button>
          </div>
        </form>
      </section>

      {latestDownloadTitles.length > 0 && (
        <section aria-labelledby="agent-catalog-heading" className="space-y-4 border-t border-slate-200 pt-8">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#ea580c]">
                Offline Ready
              </p>
              <h2 id="agent-catalog-heading" className="mt-1 font-display text-xl sm:text-2xl font-bold text-slate-900">
                Latest Download-Ready Titles
              </h2>
            </div>
            <button
              type="button"
              onClick={onBrowseMovies}
              className="min-h-[44px] px-4 rounded-full border border-slate-200 bg-white hover:bg-slate-100 text-xs sm:text-sm font-semibold text-slate-900 inline-flex items-center gap-1.5 transition-colors"
            >
              <span>Browse full catalog</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#ea580c]" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5 sm:gap-3.5">
            {latestDownloadTitles.map((item) => {
              const durationText = getDisplayDuration(item, resolvedDurations);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectItem(item)}
                  className="group min-w-0 w-full flex flex-col items-center text-center focus:outline-none"
                >
                  <div className="relative w-full aspect-[2/3] overflow-hidden rounded-lg bg-slate-100 border border-slate-200/80 transition-all duration-200 group-hover:scale-[1.03] group-hover:border-[#ea580c] group-focus-visible:border-[#ea580c]">
                    <ResilientPosterImage
                      src={item.poster}
                      alt={item.title}
                      loading="lazy"
                      className="w-full h-full object-cover"
                      fallback={
                        <div className="w-full h-full flex flex-col items-center justify-center p-2 text-center bg-gradient-to-b from-slate-100 to-slate-200">
                          <Film className="w-5 h-5 text-slate-400 mb-1.5" aria-hidden="true" />
                          <span className="text-[10px] font-semibold text-slate-700 tabular-nums line-clamp-2">
                            {item.title}
                          </span>
                        </div>
                      }
                    />
                  </div>
                  <h3 className="mt-1.5 w-full px-0.5 text-center text-[11px] font-bold leading-tight text-slate-900 line-clamp-2 group-hover:text-[#ea580c] transition-colors">
                    {item.title}
                  </h3>
                  <p className="mt-0.5 text-[10px] text-slate-500 truncate tabular-nums">
                    {durationText || `${item.year} · ${item.genre}`}
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </main>
  );
}
