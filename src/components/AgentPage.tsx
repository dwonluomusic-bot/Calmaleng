import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, Check, Film, Loader2, Save } from 'lucide-react';
import { User } from 'firebase/auth';
import { CatalogItem } from '../data/catalog';
import { PricingPlan, submitAgentRegistration } from '../services/firestoreService';
import type { CheckoutPlanId } from '../services/paymentGatewayService';
import { getDisplayDuration } from '../hooks/useResolvedDurations';
import { ResilientPosterImage } from './ResilientPosterImage';
import { DEFAULT_AGENT_PAGE_SETTINGS, type AgentPageSettings } from '../data/siteAppearance';

interface AgentPageProps {
  agentPage?: AgentPageSettings;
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

const EMPTY_DRAFT: AgentRegistrationDraft = {
  fullName: '',
  phone: '',
  location: '',
  businessName: '',
  notes: '',
};

function readRegistrationDraft(): AgentRegistrationDraft {
  if (typeof window === 'undefined') return { ...EMPTY_DRAFT };
  try {
    const raw = window.localStorage.getItem(REGISTRATION_DRAFT_STORAGE_KEY);
    if (!raw) return { ...EMPTY_DRAFT };
    const parsed = JSON.parse(raw) as Partial<AgentRegistrationDraft> | null;
    if (!parsed || typeof parsed !== 'object') return { ...EMPTY_DRAFT };
    return {
      fullName: typeof parsed.fullName === 'string' ? parsed.fullName : '',
      phone: typeof parsed.phone === 'string' ? parsed.phone : '',
      location: typeof parsed.location === 'string' ? parsed.location : '',
      businessName: typeof parsed.businessName === 'string' ? parsed.businessName : '',
      notes: typeof parsed.notes === 'string' ? parsed.notes : '',
    };
  } catch {
    return { ...EMPTY_DRAFT };
  }
}

function getFriendlySaveError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (raw.includes('Missing or insufficient permissions') || raw.includes('permission-denied')) {
    return 'Unable to save registration right now. Please sign in with Google or email and try again.';
  }
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
      return parsed.error;
    }
  } catch {
    // Not JSON
  }
  return raw || 'Unable to save registration. Please try again.';
}

export function AgentPage({
  agentPage = DEFAULT_AGENT_PAGE_SETTINGS,
  catalogItems,
  resolvedDurations,
  currentUser,
  onSelectItem,
  onBrowseMovies,
  onOpenAuth,
}: AgentPageProps) {
  const [draft, setDraft] = useState<AgentRegistrationDraft>(() => readRegistrationDraft());
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');
  const pendingSaveAfterAuthRef = useRef(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(REGISTRATION_DRAFT_STORAGE_KEY, JSON.stringify(draft));
    } catch {
      // Ignore storage quota errors
    }
  }, [draft]);

  const validateDraft = useCallback((value: AgentRegistrationDraft): string | null => {
    if (!value.fullName.trim()) {
      return 'Enter your full name to save your agent registration.';
    }
    if (value.phone.trim().length < 7) {
      return 'Enter a valid Uganda mobile number (e.g. 0783018655).';
    }
    if (!value.location.trim()) {
      return 'Enter your town or district (e.g. Kampala, Gulu, Lira).';
    }
    return null;
  }, []);

  const persistRegistration = useCallback(async (user: User, value: AgentRegistrationDraft) => {
    setIsSaving(true);
    setFormError('');
    setFormSuccess('');
    try {
      await submitAgentRegistration(user, {
        fullName: value.fullName,
        phone: value.phone,
        location: value.location,
        businessName: value.businessName,
      });
      setDraft({ ...EMPTY_DRAFT });
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.removeItem(REGISTRATION_DRAFT_STORAGE_KEY);
        } catch {
          // Ignore storage errors
        }
      }
      setFormSuccess('Registration saved! Our admin team can now view your details.');
    } catch (err) {
      setFormError(getFriendlySaveError(err));
    } finally {
      setIsSaving(false);
    }
  }, []);

  useEffect(() => {
    if (!currentUser || currentUser.isAnonymous || !pendingSaveAfterAuthRef.current || isSaving) {
      return;
    }
    pendingSaveAfterAuthRef.current = false;
    const latestDraft = draftRef.current;
    const validationErr = validateDraft(latestDraft);
    if (validationErr) {
      setFormError(validationErr);
      return;
    }
    void persistRegistration(currentUser, latestDraft);
  }, [currentUser, isSaving, persistRegistration, validateDraft]);

  const handleSaveSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    const validationErr = validateDraft(draft);
    if (validationErr) {
      setFormError(validationErr);
      setFormSuccess('');
      return;
    }
    if (!currentUser || currentUser.isAnonymous) {
      pendingSaveAfterAuthRef.current = true;
      setFormError('Sign in with Google or email to save your registration so our admin team can view it.');
      setFormSuccess('');
      onOpenAuth();
      return;
    }
    await persistRegistration(currentUser, draft);
  };

  const videoCatalog = useMemo(
    () => catalogItems.filter((item) => item.type === 'movie' || item.type === 'series'),
    [catalogItems]
  );

  const latestDownloadTitles = useMemo(() => videoCatalog.slice(0, 6), [videoCatalog]);

  return (
    <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8 pb-[calc(92px+env(safe-area-inset-bottom))] space-y-10">
      <section className="border-b border-slate-200 pb-7">
        {agentPage.eyebrow && (
          <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-brand">
            {agentPage.eyebrow}
          </p>
        )}
        <div className="mt-2 max-w-2xl">
          <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-foreground">
            {agentPage.title}
          </h1>
          {agentPage.subtitle && (
            <p className="mt-2 text-sm text-muted leading-relaxed">{agentPage.subtitle}</p>
          )}
        </div>
      </section>

      <section aria-labelledby="agent-registration-heading">
        <form
          onSubmit={(e) => void handleSaveSubmit(e)}
          className="max-w-3xl rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4"
        >
          <div>
            <h2
              id="agent-registration-heading"
              className="font-display text-lg sm:text-xl font-bold text-slate-900"
            >
              {agentPage.formHeading}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">
                {agentPage.fullNameLabel}
              </span>
              <input
                type="text"
                maxLength={120}
                value={draft.fullName}
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, fullName: e.target.value }));
                  if (formError) setFormError('');
                  if (formSuccess) setFormSuccess('');
                }}
                placeholder="Okello Patrick"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-brand focus:ring-1 focus:ring-brand/30"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">{agentPage.phoneLabel}</span>
              <input
                type="tel"
                maxLength={32}
                value={draft.phone}
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, phone: e.target.value }));
                  if (formError) setFormError('');
                  if (formSuccess) setFormSuccess('');
                }}
                placeholder="0783018655"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder-slate-400 tabular-nums focus:outline-none focus:border-brand focus:ring-1 focus:ring-brand/30"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">
                {agentPage.locationLabel}
              </span>
              <input
                type="text"
                maxLength={120}
                value={draft.location}
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, location: e.target.value }));
                  if (formError) setFormError('');
                  if (formSuccess) setFormSuccess('');
                }}
                placeholder="Kampala / Lira / Gulu"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-brand focus:ring-1 focus:ring-brand/30"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">
                {agentPage.businessNameLabel}
              </span>
              <input
                type="text"
                maxLength={120}
                value={draft.businessName}
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, businessName: e.target.value }));
                  if (formError) setFormError('');
                  if (formSuccess) setFormSuccess('');
                }}
                placeholder="Optional shop or hall name"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-brand focus:ring-1 focus:ring-brand/30"
              />
            </label>
          </div>

          {formError && (
            <p role="alert" className="text-xs font-medium text-red-600">
              {formError}
            </p>
          )}
          {formSuccess && (
            <p role="status" className="text-xs font-medium text-emerald-700 inline-flex items-center gap-1.5">
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{formSuccess}</span>
            </p>
          )}

          <div className="pt-1">
            <button
              type="submit"
              disabled={isSaving}
              className="min-h-[44px] px-6 rounded-full bg-brand hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" aria-hidden="true" />
                  <span>{agentPage.submitButtonLabel}</span>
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
              {agentPage.catalogEyebrow && (
                <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-brand">
                  {agentPage.catalogEyebrow}
                </p>
              )}
              <h2 id="agent-catalog-heading" className="mt-1 font-display text-xl sm:text-2xl font-bold text-foreground">
                {agentPage.catalogHeading}
              </h2>
            </div>
            <button
              type="button"
              onClick={onBrowseMovies}
              className="min-h-[44px] px-4 rounded-full border border-slate-200 bg-white hover:bg-slate-100 text-xs sm:text-sm font-semibold text-slate-900 inline-flex items-center gap-1.5 transition-colors"
            >
              <span>{agentPage.browseButtonLabel}</span>
              <ArrowRight className="w-3.5 h-3.5 text-brand" aria-hidden="true" />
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
                  <div className="relative w-full aspect-[2/3] overflow-hidden rounded-lg bg-slate-100 border border-slate-200/80 transition-all duration-200 group-hover:scale-[1.03] group-hover:border-brand group-focus-visible:border-brand">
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
                  <h3 className="mt-1.5 w-full px-0.5 text-center text-[11px] font-bold leading-tight text-foreground line-clamp-2 group-hover:text-brand transition-colors">
                    {item.title}
                  </h3>
                  <p className="mt-0.5 text-[10px] text-muted truncate tabular-nums">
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
