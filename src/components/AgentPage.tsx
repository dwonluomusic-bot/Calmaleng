import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Check,
  Clock,
  Crown,
  Film,
  Image as ImageIcon,
  Loader2,
  Lock,
  Plus,
  Save,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AuthUser as User } from '../types/auth';
import {
  AGENT_EXCLUSIVE_WINDOW_MS,
  type AgentReleaseTarget,
  CatalogItem,
  inferAgentAutoTargetsFromGenre,
  MediaType,
} from '../data/catalog';
import {
  autoAssignPartTitleIfNeeded,
  sortCatalogWithOrderedParts,
} from '../utils/mediaPart';
import { hasUgandaNetworkBadge } from '../utils/ugandaPhone';
import { MtnPhoneBadge } from './MtnPhoneBadge';
import {
  DEFAULT_AGENT_PLAN,
  deleteCatalogItem,
  isAgentPlanIdentity,
  normalizeGoogleDrivePosterUrl,
  PricingPlan,
  sanitizeMediaUrl,
  sanitizePosterUrl,
  submitAgentRegistration,
  uploadAdminMediaFile,
  upsertCatalogItem,
} from '../services/firestoreService';
import type { CheckoutPlanId } from '../services/paymentGatewayService';
import { getDisplayDuration } from '../hooks/useResolvedDurations';
import { formatMediaDuration, probeMediaDurationFromFile, probeMediaDurationFromUrl } from '../utils/mediaDuration';
import { ResilientPosterImage } from './ResilientPosterImage';
import { DriveToMp4Button } from './DriveToMp4Button';
import { MemberEarningsCard } from './MemberEarningsCard';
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
  hasActiveAgentSubscription?: boolean;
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
  onCatalogChanged?: () => Promise<void> | void;
}

interface AgentRegistrationDraft {
  fullName: string;
  phone: string;
  location: string;
  businessName: string;
  notes: string;
}

type AgentScheduleWindow = '3d' | '1d' | '7d' | 'now';

const REGISTRATION_DRAFT_STORAGE_KEY = 'wanluomovies-agent-registration-v1';

const EMPTY_DRAFT: AgentRegistrationDraft = {
  fullName: '',
  phone: '',
  location: '',
  businessName: '',
  notes: '',
};

const QUICK_GENRE_OPTIONS = ['Nigerian', 'Action', 'Drama', 'Comedy'] as const;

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
    return 'Please subscribe to the Agent Pass first before saving your agent registration.';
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

function formatRemainingWindow(remainingMs: number): string {
  if (remainingMs <= 0) return 'Releasing now';
  const totalMinutes = Math.max(1, Math.floor(remainingMs / 60000));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h left on Agent`;
  if (hours > 0) return `${hours}h ${mins}m left on Agent`;
  return `${mins}m left on Agent`;
}

function resolveScheduleUntilMs(schedule: AgentScheduleWindow, baseNowMs: number): number {
  if (schedule === 'now') return baseNowMs;
  if (schedule === '1d') return baseNowMs + 24 * 60 * 60 * 1000;
  if (schedule === '7d') return baseNowMs + 7 * 24 * 60 * 60 * 1000;
  return baseNowMs + AGENT_EXCLUSIVE_WINDOW_MS;
}

function formatTargetsSummary(targets: AgentReleaseTarget[]): string {
  const labels = targets.map((t) =>
    t === 'nigerian' ? 'Nigerians' : t === 'action' ? 'Action' : 'Home'
  );
  if (labels.length <= 1) return labels[0] || 'Home';
  if (labels.length === 2) return `${labels[0]} & ${labels[1]}`;
  return `${labels.slice(0, -1).join(', ')} & ${labels[labels.length - 1]}`;
}

export function AgentPage({
  agentPage = DEFAULT_AGENT_PAGE_SETTINGS,
  catalogItems,
  resolvedDurations,
  pricingPlans,
  currentUser,
  isAdmin,
  hasActiveAgentSubscription = false,
  activePlanLabel,
  nowMs,
  onSelectItem,
  onOpenSubscribe,
  onOpenAuth,
  onCatalogChanged,
}: AgentPageProps) {
  const [draft, setDraft] = useState<AgentRegistrationDraft>(() => readRegistrationDraft());
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');
  const pendingSaveAfterAuthRef = useRef(false);
  const pendingSaveAfterSubscribeRef = useRef(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const agentPlan = useMemo(
    () =>
      pricingPlans.find((plan) => isAgentPlanIdentity(plan.id, plan.label)) ?? DEFAULT_AGENT_PLAN,
    [pricingPlans]
  );
  const canSaveAgentRegistration = Boolean(isAdmin || hasActiveAgentSubscription);

  // Admin Agent-Page Upload State
  const [isUploadOpen, setIsUploadOpen] = useState(true);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadType, setUploadType] = useState<Extract<MediaType, 'movie' | 'series'>>('movie');
  const [uploadYear, setUploadYear] = useState(() => String(new Date().getFullYear()));
  const [uploadGenre, setUploadGenre] = useState('Nigerian');
  const [uploadDuration, setUploadDuration] = useState('');
  const [uploadPosterUrl, setUploadPosterUrl] = useState('');
  const [uploadStreamUrl, setUploadStreamUrl] = useState('');
  const [uploadDownloadUrl, setUploadDownloadUrl] = useState('');
  const [uploadSynopsis, setUploadSynopsis] = useState('');
  const [uploadSchedule, setUploadSchedule] = useState<AgentScheduleWindow>('3d');
  const [videoUploadPct, setVideoUploadPct] = useState<number | null>(null);
  const [posterUploadPct, setPosterUploadPct] = useState<number | null>(null);
  const [isSubmittingMovie, setIsSubmittingMovie] = useState(false);
  const [movieActionId, setMovieActionId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState('');
  const [uploadSuccess, setUploadSuccess] = useState('');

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

  const persistRegistration = useCallback(
    async (user: User, value: AgentRegistrationDraft, viaAutoSubscribe = false) => {
      if (!canSaveAgentRegistration) {
        pendingSaveAfterSubscribeRef.current = true;
        setFormError(
          `Subscribe to ${agentPlan.label} (${agentPlan.priceUgx.toLocaleString()} UGX) first to save your registration.`
        );
        setFormSuccess('');
        onOpenSubscribe(agentPlan.id);
        return;
      }
      setIsSaving(true);
      setFormError('');
      setFormSuccess('');
      try {
        await submitAgentRegistration(
          user,
          {
            fullName: value.fullName,
            phone: value.phone,
            location: value.location,
            businessName: value.businessName,
          },
          {
            hasActiveAgentSubscription: canSaveAgentRegistration,
            isAdmin,
          }
        );
        setDraft({ ...EMPTY_DRAFT });
        if (typeof window !== 'undefined') {
          try {
            window.localStorage.removeItem(REGISTRATION_DRAFT_STORAGE_KEY);
          } catch {
            // Ignore storage errors
          }
        }
        setFormSuccess(
          viaAutoSubscribe
            ? 'Agent subscription active — registration saved! Our admin team can now view your details.'
            : 'Registration saved! Our admin team can now view your details.'
        );
      } catch (err) {
        setFormError(getFriendlySaveError(err));
      } finally {
        setIsSaving(false);
      }
    },
    [agentPlan.id, agentPlan.label, agentPlan.priceUgx, canSaveAgentRegistration, isAdmin, onOpenSubscribe]
  );

  useEffect(() => {
    if (!currentUser || currentUser.isAnonymous || isSaving) {
      return;
    }

    if (pendingSaveAfterAuthRef.current) {
      pendingSaveAfterAuthRef.current = false;
      const latestDraft = draftRef.current;
      const validationErr = validateDraft(latestDraft);
      if (validationErr) {
        setFormError(validationErr);
        return;
      }
      if (!canSaveAgentRegistration) {
        pendingSaveAfterSubscribeRef.current = true;
        setFormError(
          `Account signed in! Subscribe to ${agentPlan.label} (${agentPlan.priceUgx.toLocaleString()} UGX) to save your registration.`
        );
        setFormSuccess('');
        onOpenSubscribe(agentPlan.id);
        return;
      }
      pendingSaveAfterSubscribeRef.current = false;
      void persistRegistration(currentUser, latestDraft);
      return;
    }

    if (pendingSaveAfterSubscribeRef.current && canSaveAgentRegistration) {
      pendingSaveAfterSubscribeRef.current = false;
      const latestDraft = draftRef.current;
      const validationErr = validateDraft(latestDraft);
      if (validationErr) {
        setFormError(validationErr);
        return;
      }
      void persistRegistration(currentUser, latestDraft, true);
    }
  }, [
    agentPlan.id,
    agentPlan.label,
    agentPlan.priceUgx,
    canSaveAgentRegistration,
    currentUser,
    isSaving,
    onOpenSubscribe,
    persistRegistration,
    validateDraft,
  ]);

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
      setFormError(
        `Sign in with Google or email first, then subscribe to ${agentPlan.label} to save your registration.`
      );
      setFormSuccess('');
      onOpenAuth();
      return;
    }
    if (!canSaveAgentRegistration) {
      pendingSaveAfterSubscribeRef.current = true;
      setFormError(
        `Subscribe to ${agentPlan.label} (${agentPlan.priceUgx.toLocaleString()} UGX) first to save your registration.`
      );
      setFormSuccess('');
      onOpenSubscribe(agentPlan.id);
      return;
    }
    pendingSaveAfterSubscribeRef.current = false;
    await persistRegistration(currentUser, draft);
  };

  const handleVideoFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError('');
    setUploadSuccess('');
    setVideoUploadPct(1);
    try {
      const [probedSec, uploadedUrl] = await Promise.all([
        probeMediaDurationFromFile(file),
        uploadAdminMediaFile(file, 'video', (pct) => setVideoUploadPct(pct), {
          preferredProvider: 'auto',
        }),
      ]);
      if (probedSec && !uploadDuration.trim()) {
        const formatted = formatMediaDuration(probedSec);
        if (formatted) setUploadDuration(formatted);
      }
      setUploadStreamUrl(uploadedUrl);
      if (!uploadDownloadUrl.trim()) {
        setUploadDownloadUrl(uploadedUrl);
      }
      if (!uploadTitle.trim()) {
        const cleanFileTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
        if (cleanFileTitle) setUploadTitle(cleanFileTitle);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to upload video file.');
    } finally {
      setVideoUploadPct(null);
    }
  };

  const handlePosterFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError('');
    setUploadSuccess('');
    setPosterUploadPct(1);
    try {
      const uploadedUrl = await uploadAdminMediaFile(file, 'image', (pct) => setPosterUploadPct(pct), {
        preferredProvider: 'auto',
      });
      setUploadPosterUrl(uploadedUrl);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to upload poster image.');
    } finally {
      setPosterUploadPct(null);
    }
  };

  const handleAdminUploadSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAdmin || isSubmittingMovie) return;
    if (videoUploadPct !== null || posterUploadPct !== null) {
      setUploadError('Please wait for the file upload to finish before publishing.');
      return;
    }

    const cleanTitle = uploadTitle.trim();
    if (!cleanTitle) {
      setUploadError('Enter the movie title.');
      return;
    }

    const rawPoster = uploadPosterUrl.trim();
    const safePoster = sanitizePosterUrl(rawPoster) || normalizeGoogleDrivePosterUrl(rawPoster);
    if (!safePoster || !sanitizeMediaUrl(safePoster)) {
      setUploadError('Upload a poster image or paste a valid https:// poster URL.');
      return;
    }

    const cleanStream = sanitizeMediaUrl(uploadStreamUrl.trim());
    const cleanDownload = sanitizeMediaUrl(uploadDownloadUrl.trim()) || cleanStream;
    if (!cleanStream && !cleanDownload) {
      setUploadError('Upload a movie video file or paste a stream/download URL.');
      return;
    }

    setIsSubmittingMovie(true);
    setUploadError('');
    setUploadSuccess('');
    try {
      let resolvedDuration = uploadDuration.trim();
      if (!resolvedDuration && (cleanStream || cleanDownload)) {
        const sec = await Promise.race([
          probeMediaDurationFromUrl(cleanStream || cleanDownload),
          new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1500)),
        ]);
        if (sec) {
          resolvedDuration = formatMediaDuration(sec);
        }
      }

      const publishNow = Date.now();
      const agentExclusiveUntilMs = resolveScheduleUntilMs(uploadSchedule, publishNow);
      const parsedYear = Number(uploadYear) || new Date().getFullYear();
      const cleanGenre = uploadGenre.trim() || 'Nigerian';
      const autoTargets = inferAgentAutoTargetsFromGenre(cleanGenre);
      const targetSummary = formatTargetsSummary(autoTargets);

      const resolvedTitle = autoAssignPartTitleIfNeeded(cleanTitle, uploadType, catalogItems);
      await upsertCatalogItem(
        {
          title: resolvedTitle,
          year: parsedYear,
          type: uploadType,
          genre: cleanGenre,
          duration: resolvedDuration || (uploadType === 'series' ? 'Series' : 'Full Movie'),
          rating: 'PG-13',
          poster: safePoster,
          cast: [],
          synopsis:
            uploadSynopsis.trim() ||
            `${resolvedTitle} (${parsedYear}) · ${cleanGenre} · Agent Premiere`,
          streamUrl: cleanStream,
          downloadUrl: cleanDownload,
          uploadedBy: currentUser?.uid,
          agentExclusiveUntilMs,
          agentAutoTargets: autoTargets,
        },
        false
      );

      await onCatalogChanged?.();

      setUploadTitle('');
      setUploadDuration('');
      setUploadPosterUrl('');
      setUploadStreamUrl('');
      setUploadDownloadUrl('');
      setUploadSynopsis('');
      setUploadSchedule('3d');
      setUploadSuccess(
        uploadSchedule === 'now'
          ? `"${cleanTitle}" published immediately to ${targetSummary}.`
          : `"${cleanTitle}" uploaded to Agent Page. It will automatically move to ${targetSummary} after ${
              uploadSchedule === '1d' ? '1 day' : uploadSchedule === '7d' ? '7 days' : '3 days'
            }.`
      );
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to publish movie right now.');
    } finally {
      setIsSubmittingMovie(false);
    }
  };

  const handleReleaseNow = async (item: CatalogItem) => {
    if (!isAdmin || movieActionId) return;
    setMovieActionId(item.id);
    setUploadError('');
    try {
      const autoTargets = inferAgentAutoTargetsFromGenre(item.genre);
      await upsertCatalogItem(
        {
          ...item,
          agentExclusiveUntilMs: Date.now(),
          agentAutoTargets: autoTargets,
        },
        true
      );
      await onCatalogChanged?.();
      setUploadSuccess(`"${item.title}" is now live on ${formatTargetsSummary(autoTargets)}.`);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to release movie early.');
    } finally {
      setMovieActionId(null);
    }
  };

  const handleToggleNew = async (item: CatalogItem) => {
    if (!isAdmin || movieActionId) return;
    const nextIsNew = item.isNew !== true;
    setMovieActionId(item.id);
    setUploadError('');
    try {
      await upsertCatalogItem(
        {
          ...item,
          isNew: nextIsNew,
        },
        true
      );
      await onCatalogChanged?.();
      setUploadSuccess(
        nextIsNew
          ? `"${item.title}" is now marked NEW.`
          : `Removed NEW badge from "${item.title}".`
      );
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to update NEW badge.');
    } finally {
      setMovieActionId(null);
    }
  };

  const handleDeleteExclusive = async (item: CatalogItem) => {
    if (!isAdmin || movieActionId) return;
    setMovieActionId(item.id);
    setUploadError('');
    try {
      await deleteCatalogItem(item.id, currentUser?.uid);
      await onCatalogChanged?.();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to delete movie.');
    } finally {
      setMovieActionId(null);
    }
  };

  const agentExclusiveItems = useMemo(
    () =>
      sortCatalogWithOrderedParts(
        catalogItems.filter(
          (item) =>
            (item.type === 'movie' || item.type === 'series') &&
            typeof item.agentExclusiveUntilMs === 'number' &&
            item.agentExclusiveUntilMs > nowMs
        )
      ),
    [catalogItems, nowMs]
  );

  return (
    <main className="flex-1 min-w-0 w-full px-4 sm:px-6 pt-6 sm:pt-8 pb-[calc(92px+env(safe-area-inset-bottom))] lg:pb-12 space-y-10">
      <section className="border-b border-subtle pb-7 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          {agentPage.eyebrow && (
            <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-brand-ink">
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
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={() => setIsUploadOpen((prev) => !prev)}
            className="min-h-[44px] px-5 rounded-full bg-brand hover:opacity-90 text-brand-foreground text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shrink-0 transition-opacity"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{isUploadOpen ? 'Hide Admin Upload' : 'Upload Movie on Agent Page'}</span>
          </button>
        )}
      </section>

      {currentUser && !currentUser.isAnonymous && (
        <section aria-label="Commission wallet" className="max-w-3xl">
          <MemberEarningsCard variant="light" />
        </section>
      )}

      {isAdmin && isUploadOpen && (
        <section aria-labelledby="admin-agent-upload-heading">
          <form
            onSubmit={(e) => void handleAdminUploadSubmit(e)}
            className="max-w-4xl rounded-2xl glass-panel-strong p-5 sm:p-6 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle pb-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-brand-ink">
                  Admin Early Release
                </p>
                <h2
                  id="admin-agent-upload-heading"
                  className="font-display text-lg sm:text-xl font-bold text-foreground mt-0.5"
                >
                  Upload Movie on Agent Page
                </h2>
                <p className="text-xs text-muted mt-0.5">
                  Stays on the Agent page for 3 days, then automatically routes Nigerians to Nigerians, Action to Action, and both to Home.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <label className="block space-y-1.5 sm:col-span-2 lg:col-span-2">
                <span className="text-xs font-semibold text-foreground">Movie / Series Title</span>
                <input
                  type="text"
                  maxLength={120}
                  value={uploadTitle}
                  onChange={(e) => {
                    setUploadTitle(e.target.value);
                    if (uploadError) setUploadError('');
                  }}
                  placeholder="Enter movie title"
                  className="w-full h-11 px-3.5 rounded-xl border border-subtle bg-surface-strong text-sm text-foreground placeholder:text-muted focus:outline-none focus:border-brand focus:ring-1 focus:ring-brand/30"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-foreground">Type</span>
                <select
                  value={uploadType}
                  onChange={(e) =>
                    setUploadType(e.target.value === 'series' ? 'series' : 'movie')
                  }
                  className="w-full h-11 px-3.5 rounded-xl border border-subtle bg-surface-strong text-sm text-foreground focus:outline-none focus:border-brand focus:ring-1 focus:ring-brand/30"
                >
                  <option value="movie">Movie</option>
                  <option value="series">Series</option>
                </select>
              </label>

              <div className="space-y-1.5 sm:col-span-2 lg:col-span-2">
                <span className="block text-xs font-semibold text-foreground">Genre</span>
                <div className="flex flex-wrap items-center gap-2">
                  {QUICK_GENRE_OPTIONS.map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setUploadGenre(g)}
                      className={`h-8 px-3 rounded-full text-xs font-semibold border transition-colors ${
                        uploadGenre.toLowerCase() === g.toLowerCase()
                          ? 'bg-brand border-brand text-brand-foreground'
                          : 'bg-surface border-subtle text-foreground hover:border-brand/50 hover:bg-surface-hover'
                      }`}
                    >
                      {g === 'Nigerian' ? 'Nigerians' : g}
                    </button>
                  ))}
                  <input
                    type="text"
                    maxLength={40}
                    value={uploadGenre}
                    onChange={(e) => setUploadGenre(e.target.value)}
                    placeholder="Nigerians / Action"
                    className="flex-1 min-w-[130px] h-9 px-3 rounded-xl border border-subtle bg-surface-strong text-xs text-foreground placeholder:text-muted focus:outline-none focus:border-brand"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-foreground">Year</span>
                  <input
                    type="number"
                    min={1900}
                    max={2100}
                    value={uploadYear}
                    onChange={(e) => setUploadYear(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-subtle bg-surface-strong text-sm text-foreground tabular-nums focus:outline-none focus:border-brand"
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-foreground">Duration</span>
                  <input
                    type="text"
                    maxLength={40}
                    value={uploadDuration}
                    onChange={(e) => setUploadDuration(e.target.value)}
                    placeholder="Auto or 1h 45m"
                    className="w-full h-11 px-3 rounded-xl border border-subtle bg-surface-strong text-sm text-foreground placeholder:text-muted focus:outline-none focus:border-brand"
                  />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-xl border border-subtle bg-surface p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">Movie Video File or URL</span>
                  <label className="min-h-[34px] px-3 rounded-full bg-brand hover:bg-brand-bright text-brand-foreground text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {videoUploadPct !== null ? `Uploading ${videoUploadPct}%` : 'Upload Video'}
                    </span>
                    <input
                      type="file"
                      accept="video/mp4,video/webm,video/quicktime,video/x-m4v,video/ogg,video/mpeg,.mp4,.webm,.mov,.m4v,.mpg,.mpeg"
                      disabled={videoUploadPct !== null}
                      onChange={(e) => void handleVideoFileSelect(e)}
                      className="sr-only"
                    />
                  </label>
                </div>
                {videoUploadPct !== null && (
                  <div className="h-1.5 w-full rounded-full bg-surface-hover overflow-hidden">
                    <div
                      className="h-full bg-brand transition-all duration-200"
                      style={{ width: `${Math.min(100, Math.max(4, videoUploadPct))}%` }}
                    />
                  </div>
                )}
                <input
                  type="text"
                  maxLength={1000}
                  value={uploadStreamUrl}
                  onChange={(e) => setUploadStreamUrl(e.target.value)}
                  placeholder="Stream URL (https:// or uploaded path)"
                  className="w-full h-10 px-3 rounded-xl border border-subtle bg-surface-strong text-xs text-foreground placeholder:text-muted focus:outline-none focus:border-brand"
                />
                <DriveToMp4Button
                  url={uploadStreamUrl}
                  onConverted={(mp4Path) => {
                    setUploadStreamUrl(mp4Path);
                    if (!uploadDownloadUrl.trim() || uploadDownloadUrl.trim() === uploadStreamUrl.trim()) {
                      setUploadDownloadUrl(mp4Path);
                    }
                  }}
                />
                <input
                  type="text"
                  maxLength={1000}
                  value={uploadDownloadUrl}
                  onChange={(e) => setUploadDownloadUrl(e.target.value)}
                  placeholder="Download URL (optional, defaults to Stream URL)"
                  className="w-full h-10 px-3 rounded-xl border border-subtle bg-surface-strong text-xs text-foreground placeholder:text-muted focus:outline-none focus:border-brand"
                />
                <DriveToMp4Button
                  url={uploadDownloadUrl}
                  onConverted={(mp4Path) => setUploadDownloadUrl(mp4Path)}
                />
              </div>

              <div className="rounded-xl border border-subtle bg-surface p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">Poster Image File or URL</span>
                  <label className="min-h-[34px] px-3 rounded-full bg-brand hover:bg-brand-bright text-brand-foreground text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
                    <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {posterUploadPct !== null ? `Uploading ${posterUploadPct}%` : 'Upload Poster'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={posterUploadPct !== null}
                      onChange={(e) => void handlePosterFileSelect(e)}
                      className="sr-only"
                    />
                  </label>
                </div>
                {posterUploadPct !== null && (
                  <div className="h-1.5 w-full rounded-full bg-surface-hover overflow-hidden">
                    <div
                      className="h-full bg-brand transition-all duration-200"
                      style={{ width: `${Math.min(100, Math.max(4, posterUploadPct))}%` }}
                    />
                  </div>
                )}
                <div className="flex items-center gap-3">
                  <input
                    type="text"
                    maxLength={500}
                    value={uploadPosterUrl}
                    onChange={(e) => setUploadPosterUrl(e.target.value)}
                    placeholder="Poster image URL (https:// or uploaded)"
                    className="flex-1 h-10 px-3 rounded-xl border border-subtle bg-surface-strong text-xs text-foreground placeholder:text-muted focus:outline-none focus:border-brand"
                  />
                  {uploadPosterUrl.trim() && (
                    <img
                      src={sanitizePosterUrl(uploadPosterUrl) || uploadPosterUrl}
                      alt="Poster preview"
                      className="w-10 h-14 rounded-lg object-cover border border-subtle bg-surface-strong shrink-0"
                    />
                  )}
                </div>
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-muted">
                    Auto-Release Schedule
                  </span>
                  <select
                    value={uploadSchedule}
                    onChange={(e) => setUploadSchedule(e.target.value as AgentScheduleWindow)}
                    className="w-full h-10 px-3 rounded-xl border border-subtle bg-surface-strong text-xs font-medium text-foreground focus:outline-none focus:border-brand"
                  >
                    {(() => {
                      const dest = formatTargetsSummary(inferAgentAutoTargetsFromGenre(uploadGenre));
                      return (
                        <>
                          <option value="3d">Agent Page for 3 days → {dest}</option>
                          <option value="1d">Agent Page for 1 day → {dest}</option>
                          <option value="7d">Agent Page for 7 days → {dest}</option>
                          <option value="now">Release immediately to {dest}</option>
                        </>
                      );
                    })()}
                  </select>
                </label>
              </div>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-foreground">Synopsis (optional)</span>
              <textarea
                rows={2}
                maxLength={1000}
                value={uploadSynopsis}
                onChange={(e) => setUploadSynopsis(e.target.value)}
                placeholder="Short story description for agents and viewers..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-subtle bg-surface-strong text-sm text-foreground placeholder:text-muted focus:outline-none focus:border-brand"
              />
            </label>

            {uploadError && (
              <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
                {uploadError}
              </p>
            )}
            {uploadSuccess && (
              <p role="status" className="text-xs font-medium text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1.5">
                <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{uploadSuccess}</span>
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-muted">
                Automatically routes {formatTargetsSummary(inferAgentAutoTargetsFromGenre(uploadGenre))} once the Agent window ends.
              </p>
              <button
                type="submit"
                disabled={isSubmittingMovie || videoUploadPct !== null || posterUploadPct !== null}
                className="min-h-[44px] px-6 rounded-full bg-brand hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed text-brand-foreground text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-opacity"
              >
                {isSubmittingMovie ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>Publishing...</span>
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4" aria-hidden="true" />
                    <span>Publish on Agent Page</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </section>
      )}

      {agentExclusiveItems.length > 0 ? (
        <section aria-labelledby="agent-exclusive-heading" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-brand-ink">
                3-Day Agent Window
              </p>
              <h2
                id="agent-exclusive-heading"
                className="mt-1 font-display text-xl sm:text-2xl font-bold text-foreground"
              >
                Agent Exclusive Releases
              </h2>
              <p className="mt-1 text-xs text-muted">
                Early releases for agents before automatically moving to Home, Nigerians, or Action.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2.5 sm:gap-3 lg:gap-4">
            {agentExclusiveItems.map((item) => {
              const durationText = getDisplayDuration(item, resolvedDurations);
              const remainingMs = (item.agentExclusiveUntilMs ?? 0) - nowMs;
              const isBusy = movieActionId === item.id;
              return (
                <div key={item.id} className="min-w-0 flex flex-col">
                  <button
                    type="button"
                    onClick={() => onSelectItem(item)}
                    className="group min-w-0 w-full flex flex-col items-center text-center focus:outline-none"
                  >
                    <div className="relative w-full aspect-[2/3] overflow-hidden rounded-xl bg-surface-strong border border-subtle shadow-sm transition-all duration-200 group-hover:scale-[1.03] group-hover:border-brand group-focus-visible:border-brand">
                      <ResilientPosterImage
                        src={item.poster}
                        alt={item.title}
                        loading="lazy"
                        className="w-full h-full object-cover"
                        fallback={
                          <div className="w-full h-full flex flex-col items-center justify-center p-2 text-center bg-surface-strong">
                            <Film className="w-5 h-5 text-muted mb-1.5" aria-hidden="true" />
                            <span className="text-[10px] font-semibold text-foreground line-clamp-2">
                              {item.title}
                            </span>
                          </div>
                        }
                      />
                      {item.isNew === true && (
                        <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-brand text-brand-foreground text-[8px] font-bold uppercase tracking-wide shadow-sm">
                          NEW
                        </span>
                      )}
                    </div>
                    <h3 className="mt-2 w-full px-0.5 text-center text-xs font-bold leading-tight text-foreground line-clamp-2 group-hover:text-brand-ink transition-colors">
                      {item.title}
                    </h3>
                    <p className="mt-0.5 text-[10px] text-muted truncate tabular-nums">
                      {durationText || `${item.year} · ${item.genre}`}
                    </p>
                    <p className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-brand-ink tabular-nums">
                      <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>{formatRemainingWindow(remainingMs)}</span>
                    </p>
                  </button>

                  {isAdmin && (
                    <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleNew(item)}
                        aria-pressed={item.isNew === true}
                        aria-label={
                          item.isNew === true
                            ? `Remove NEW badge from ${item.title}`
                            : `Mark ${item.title} as NEW`
                        }
                        className={`h-7 px-2 rounded-full border text-[10px] font-bold uppercase tracking-wide inline-flex items-center transition-colors disabled:opacity-50 ${
                          item.isNew === true
                            ? 'border-brand bg-brand text-brand-foreground hover:brightness-110'
                            : 'border-subtle bg-surface hover:border-brand hover:text-brand-ink text-foreground'
                        }`}
                        title={item.isNew === true ? 'Remove NEW badge' : 'Show NEW badge'}
                      >
                        {item.isNew === true ? 'NEW' : '+ NEW'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleReleaseNow(item)}
                        className="h-7 px-2.5 rounded-full border border-subtle bg-surface hover:border-brand hover:text-brand-ink text-[10px] font-semibold text-foreground inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                        title="Move to Home and genre tab immediately"
                      >
                        <Send className="w-3 h-3" aria-hidden="true" />
                        <span>Release Now</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDeleteExclusive(item)}
                        className="h-7 w-7 rounded-full border border-rose-500/40 bg-rose-500/12 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 inline-flex items-center justify-center transition-colors disabled:opacity-50"
                        aria-label={`Delete ${item.title}`}
                        title="Delete movie"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        <section
          aria-labelledby="agent-empty-heading"
          className="rounded-2xl border border-dashed border-subtle glass-panel p-8 text-center space-y-2"
        >
          <Film className="w-7 h-7 text-muted mx-auto" aria-hidden="true" />
          <h2 id="agent-empty-heading" className="font-display text-base font-bold text-foreground">
            No Agent movies added yet
          </h2>
          <p className="text-xs text-muted max-w-md mx-auto">
            {isAdmin
              ? 'Use the upload form above to add movies for agents. They will appear here for 3 days before moving automatically.'
              : 'Movies uploaded by admin for early agent access will appear here.'}
          </p>
        </section>
      )}

      <section aria-labelledby="agent-registration-heading">
        <form
          onSubmit={(e) => void handleSaveSubmit(e)}
          className="max-w-3xl rounded-2xl glass-panel-strong p-5 sm:p-6 space-y-4"
        >
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2
                id="agent-registration-heading"
                className="font-display text-lg sm:text-xl font-bold text-foreground"
              >
                {agentPage.formHeading}
              </h2>
              {!isAdmin && hasActiveAgentSubscription && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-500/15 border border-emerald-600/35 dark:border-emerald-400/35 px-3 py-1 rounded-full">
                  <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{activePlanLabel || agentPlan.label} Active</span>
                </span>
              )}
            </div>

            {!canSaveAgentRegistration && (
              <div className="rounded-xl border border-brand/40 bg-brand/12 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Lock className="w-4 h-4 text-brand-ink shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="text-xs text-foreground space-y-0.5">
                    <p className="font-bold">Agent subscription required before saving</p>
                    <p className="text-muted">
                      Subscribe to {agentPlan.label} ({agentPlan.priceUgx.toLocaleString()} UGX) to save your registration details.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!validateDraft(draft)) {
                      pendingSaveAfterSubscribeRef.current = true;
                    }
                    setFormError('');
                    onOpenSubscribe(agentPlan.id);
                  }}
                  className="min-h-[38px] px-4 rounded-full bg-brand hover:bg-brand-bright text-brand-foreground text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
                >
                  <Crown className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Subscribe ({agentPlan.priceUgx.toLocaleString()} UGX)</span>
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-foreground">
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
                className="w-full h-11 px-3.5 rounded-xl border border-subtle bg-surface-strong text-sm text-foreground placeholder:text-muted focus:outline-none focus:border-brand focus:ring-1 focus:ring-brand/30"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-foreground">{agentPage.phoneLabel}</span>
              <div className="relative">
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
                  className={`w-full h-11 pl-3.5 rounded-xl border border-subtle bg-surface-strong text-sm text-foreground placeholder:text-muted tabular-nums focus:outline-none focus:border-brand focus:ring-1 focus:ring-brand/30 ${
                    hasUgandaNetworkBadge(draft.phone) ? 'pr-12' : 'pr-3.5'
                  }`}
                />
                <MtnPhoneBadge phone={draft.phone} size="md" />
              </div>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-foreground">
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
                className="w-full h-11 px-3.5 rounded-xl border border-subtle bg-surface-strong text-sm text-foreground placeholder:text-muted focus:outline-none focus:border-brand focus:ring-1 focus:ring-brand/30"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-foreground">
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
                className="w-full h-11 px-3.5 rounded-xl border border-subtle bg-surface-strong text-sm text-foreground placeholder:text-muted focus:outline-none focus:border-brand focus:ring-1 focus:ring-brand/30"
              />
            </label>
          </div>

          {formError && (
            <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
              {formError}
            </p>
          )}
          {formSuccess && (
            <p role="status" className="text-xs font-medium text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1.5">
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{formSuccess}</span>
            </p>
          )}

          <div className="pt-1 flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={isSaving}
              className="min-h-[44px] px-6 rounded-full bg-brand hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed text-brand-foreground text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Saving...</span>
                </>
              ) : canSaveAgentRegistration ? (
                <>
                  <Save className="w-4 h-4" aria-hidden="true" />
                  <span>{agentPage.submitButtonLabel}</span>
                </>
              ) : (
                <>
                  <Crown className="w-4 h-4" aria-hidden="true" />
                  <span>Subscribe &amp; {agentPage.submitButtonLabel}</span>
                </>
              )}
            </button>
            {!canSaveAgentRegistration && (
              <p className="text-[11px] text-muted">
                Your details stay filled in and save automatically after your {agentPlan.label} subscription completes.
              </p>
            )}
          </div>
        </form>
      </section>

    </main>
  );
}
