import { useEffect, useMemo, useRef, useState, FormEvent, ChangeEvent } from 'react';
import {
  LayoutDashboard,
  Film,
  Users,
  CreditCard,
  Banknote,
  Plus,
  Pencil,
  Trash2,
  ArrowLeft,
  Shield,
  ShieldOff,
  Search,
  X,
  Check,
  Upload,
  Link2,
  RotateCcw,
  Settings,
  HardDrive,
  Copy,
  RefreshCw,
  Image as ImageIcon,
  ExternalLink,
  Cloud,
  Eye,
  EyeOff,
  Music,
  Compass,
  UserCheck,
  Phone,
  Palette,
  Star,
  ArrowUp,
  ArrowDown,
  Megaphone,
  Sparkles,
  AlertTriangle,
  Database,
  Lock,
  Unlock,
  KeyRound,
  Clock,
  Gift,
} from 'lucide-react';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
} from 'firebase/auth';
import { auth } from '../firebase';
import {
  type AgentReleaseTarget,
  CatalogItem,
  Episode,
  inferAgentAutoTargetsFromGenre,
  MediaType,
} from '../data/catalog';
import {
  autoAssignPartTitleIfNeeded,
  sortCatalogWithOrderedParts,
} from '../utils/mediaPart';
import { BRAND_LOGO_FALLBACK, BRAND_LOGO_SOURCE } from '../data/brand';
import type { SiteAppearanceSettings } from '../data/siteAppearance';
import { getDisplayDuration } from '../hooks/useResolvedDurations';
import {
  formatMediaDuration,
  isGenericDurationLabel,
  probeMediaDurationFromFile,
  probeMediaDurationFromUrl,
} from '../utils/mediaDuration';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  adminClearUserUnlockedMovies,
  adminDeleteAgentRegistration,
  adminDeleteSubscription,
  adminGrantUserPass,
  adminIndexStorageAssets,
  adminRevokeUserMusicUploadPass,
  adminSavePricingPlans,
  adminSetUserRole,
  adminUpdateAgentRegistrationStatus,
  adminUpdateSubscriptionStatus,
  adminUpdateUserDisplayName,
  AgentRegistrationRecord,
  AgentRegistrationStatus,
  BOOTSTRAPPED_ADMIN_EMAILS,
  DEFAULT_PRICING_PLANS,
  deleteCatalogItem,
  deleteR2AdminCredentials,
  deleteStorageAsset,
  fetchR2CredentialAdminStatus,
  fetchR2Status,
  fetchR2StorageObjects,
  fetchServerStorageFiles,
  getPosterProxyUrl,
  isExternalHttpUrl,
  isGoogleDriveFolderUrl,
  listFirebaseStorageObjects,
  normalizeGoogleDrivePosterUrl,
  PlanAccessType,
  PricingPlan,
  R2CredentialAdminStatus,
  R2Status,
  resolvePosterFromUrl,
  sanitizeMediaUrl,
  sanitizePosterUrl,
  sanitizePricingPlanId,
  saveR2AdminCredentials,
  StorageAssetRecord,
  SubscriptionRecord,
  UgandaPlanId,
  uploadAdminMediaFile,
  upsertCatalogItem,
  UserProfile,
  validateAudioUrlInput,
} from '../services/firestoreService';
import { AdminDiagnosticsPanel, isCatalogItemBroken } from './AdminDiagnosticsPanel';
import {
  AdminAgentModal,
  AdminSubscriptionModal,
  AdminUserEditModal,
} from './AdminRecordModals';
import { DriveToMp4Button } from './DriveToMp4Button';
import { DriveMp4BatchConverter } from './DriveMp4BatchConverter';
import { buildGoogleDriveMp4Path, isMpgVideoUrl } from '../utils/googleDriveMp4';
import { ResilientPosterImage } from './ResilientPosterImage';
import {
  BUILTIN_GATEWAY_DEFINITIONS,
  type PaymentGatewayCredentials,
  type PaymentGatewayDefinition,
  type PaymentGatewayId,
} from '../data/paymentGateways';
import {
  activatePaymentGateway,
  disconnectPaymentGatewayCredentials,
  fetchPaymentGatewayAdminStatus,
  fetchPaymentGatewaySetupState,
  savePaymentGatewayCredentials,
  testPaymentGatewayCredentials,
  testSavedPaymentGatewayCredentials,
  type PaymentGatewayAdminStatus,
} from '../services/paymentGatewayService';
import { SiteAppearanceSettings as NavigationSettingsPanel } from './SiteAppearanceSettings';
import { SiteContentEditor } from './SiteContentEditor';
import { AdsAndFeaturedManager } from './AdsAndFeaturedManager';
import { AdminViewersPanel, useAdminViewerStats } from './AdminViewersPanel';
import { AdminReferralsPanel } from './AdminReferralsPanel';
import { AdminLiveTvPhonesPanel } from './AdminLiveTvPhonesPanel';
import type { LiveTvPhoneRecord } from '../services/liveTvPhoneService';

type AdminSection =
  | 'overview'
  | 'catalog'
  | 'ads-featured'
  | 'storage'
  | 'users'
  | 'viewers'
  | 'live-tv-phones'
  | 'agents'
  | 'referrals'
  | 'payments'
  | 'pricing'
  | 'site-editor'
  | 'navigation'
  | 'settings';

interface AdminDashboardProps {
  adminUid: string;
  adminEmail: string;
  catalog: CatalogItem[];
  isCatalogSeeded: boolean;
  users: UserProfile[];
  subscriptions: SubscriptionRecord[];
  storageAssets: StorageAssetRecord[];
  agentRegistrations?: AgentRegistrationRecord[];
  onRefreshAgentRegistrations?: () => Promise<void> | void;
  liveTvPhones?: LiveTvPhoneRecord[];
  loadingLiveTvPhones?: boolean;
  onRefreshLiveTvPhones?: () => Promise<void> | void;
  onDeleteLiveTvPhone?: (entry: LiveTvPhoneRecord) => Promise<void> | void;
  onRefreshCatalog?: () => Promise<void> | void;
  prices: Record<UgandaPlanId, number>;
  pricingPlans: PricingPlan[];
  onPricingPlansUpdated?: (plans: PricingPlan[]) => void;
  siteAppearance: SiteAppearanceSettings;
  onSaveSiteAppearance: (settings: SiteAppearanceSettings) => Promise<void>;
  initialCreateType?: MediaType | null;
  resolvedDurations?: Record<string, string>;
  syncError?: string | null;
  onClose: () => void;
}

interface PricingPlanDraft {
  id: string;
  label: string;
  priceUgx: string;
  subtitle: string;
  accessType: PlanAccessType;
  durationValue: string;
  durationUnit: 'minutes' | 'hours' | 'days';
  tag: string;
}

function planToDraft(plan: PricingPlan): PricingPlanDraft {
  const mins = plan.durationMinutes ?? (plan.accessType === 'timed' ? 1440 : 0);
  let durationValue = '';
  let durationUnit: 'minutes' | 'hours' | 'days' = 'days';
  if (mins > 0) {
    if (mins % 1440 === 0) {
      durationValue = String(mins / 1440);
      durationUnit = 'days';
    } else if (mins % 60 === 0) {
      durationValue = String(mins / 60);
      durationUnit = 'hours';
    } else {
      durationValue = String(mins);
      durationUnit = 'minutes';
    }
  } else if (plan.accessType === 'timed') {
    durationValue = '1';
    durationUnit = 'days';
  }
  return {
    id: plan.id,
    label: plan.label,
    priceUgx: String(plan.priceUgx),
    subtitle: plan.subtitle,
    accessType: plan.accessType,
    durationValue,
    durationUnit,
    tag: plan.tag || '',
  };
}

function draftToPlan(draft: PricingPlanDraft): PricingPlan {
  const label = draft.label.trim();
  const subtitle = draft.subtitle.trim();
  const priceUgx = Math.round(Number(draft.priceUgx));
  if (!label) {
    throw new Error('Every price plan must have a name.');
  }
  if (!subtitle) {
    throw new Error(`Enter a short description for "${label}".`);
  }
  if (!Number.isInteger(priceUgx) || priceUgx < 1) {
    throw new Error(`Price for "${label}" must be at least 1 UGX.`);
  }

  let durationMinutes: number | undefined;
  if (draft.accessType === 'timed') {
    const val = Math.round(Number(draft.durationValue));
    if (!Number.isInteger(val) || val < 1) {
      throw new Error(`Enter a valid duration for timed pass "${label}".`);
    }
    const mult = draft.durationUnit === 'days' ? 1440 : draft.durationUnit === 'hours' ? 60 : 1;
    durationMinutes = Math.min(5256000, val * mult);
  } else if (draft.accessType === 'per-movie') {
    if (draft.durationValue.trim()) {
      const val = Math.round(Number(draft.durationValue));
      if (Number.isInteger(val) && val > 0) {
        const mult = draft.durationUnit === 'days' ? 1440 : draft.durationUnit === 'hours' ? 60 : 1;
        durationMinutes = Math.min(5256000, val * mult);
      } else {
        durationMinutes = 0;
      }
    } else {
      durationMinutes = 0;
    }
  } else if (draft.accessType === 'music-upload' && draft.durationValue.trim()) {
    const val = Math.round(Number(draft.durationValue));
    if (Number.isInteger(val) && val > 0) {
      const mult = draft.durationUnit === 'days' ? 1440 : draft.durationUnit === 'hours' ? 60 : 1;
      durationMinutes = Math.min(5256000, val * mult);
    }
  }

  return {
    id: draft.id ? sanitizePricingPlanId(draft.id) : sanitizePricingPlanId(label),
    label: label.slice(0, 60),
    priceUgx,
    subtitle: subtitle.slice(0, 100),
    accessType: draft.accessType,
    ...(durationMinutes !== undefined ? { durationMinutes } : {}),
    ...(draft.tag.trim() ? { tag: draft.tag.trim().slice(0, 24) } : {}),
  };
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

const ADMIN_IDLE_TIMEOUT_MS = 5 * 60 * 1000;
const ADMIN_IDLE_WARNING_MS = 30 * 1000;

export function AdminDashboard({
  adminUid,
  adminEmail,
  catalog,
  isCatalogSeeded,
  users,
  subscriptions,
  storageAssets,
  agentRegistrations = [],
  onRefreshAgentRegistrations,
  liveTvPhones = [],
  loadingLiveTvPhones = false,
  onRefreshLiveTvPhones,
  onDeleteLiveTvPhone,
  onRefreshCatalog,
  prices,
  pricingPlans,
  onPricingPlansUpdated,
  siteAppearance,
  onSaveSiteAppearance,
  initialCreateType = null,
  resolvedDurations,
  syncError,
  onClose,
}: AdminDashboardProps) {
  const [section, setSection] = useState<AdminSection>(initialCreateType ? 'catalog' : 'overview');
  const [siteEditorInitialTab, setSiteEditorInitialTab] = useState<'brand' | 'home' | 'welcome' | 'footer' | 'agent' | undefined>(undefined);
  const viewerStatsState = useAdminViewerStats(section === 'overview' || section === 'viewers');
  const availableGenres = useMemo(
    () =>
      Array.from(new Set(catalog.map((item) => item.genre.trim()).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b)
      ),
    [catalog]
  );
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogTypeFilter, setCatalogTypeFilter] = useState<'all' | MediaType>('all');
  const [catalogHealthFilter, setCatalogHealthFilter] = useState<'all' | 'broken' | 'agent-exclusive'>('all');
  const [userSearch, setUserSearch] = useState('');
  const [agentSearch, setAgentSearch] = useState('');
  const [agentStatusFilter, setAgentStatusFilter] = useState<'all' | AgentRegistrationStatus>('all');
  const [confirmDeleteAgentId, setConfirmDeleteAgentId] = useState<string | null>(null);
  const [copiedAgentPhoneId, setCopiedAgentPhoneId] = useState<string | null>(null);
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'active' | 'paused' | 'revoked'>('all');
  const [paymentSearch, setPaymentSearch] = useState('');

  // Storage File Manager State
  const [storageSearch, setStorageSearch] = useState('');
  const [storageKindFilter, setStorageKindFilter] = useState<'all' | 'video' | 'audio' | 'image'>('all');
  const [discoveredStorage, setDiscoveredStorage] = useState<StorageAssetRecord[]>([]);
  const [isRefreshingStorage, setIsRefreshingStorage] = useState(false);
  const [storageFallbackNotice, setStorageFallbackNotice] = useState<string | null>(null);
  const [r2Status, setR2Status] = useState<R2Status | null>(null);
  const [uploadBackendChoice, setUploadBackendChoice] = useState<'r2' | 'auto' | 'firebase'>('auto');
  const [copiedAssetId, setCopiedAssetId] = useState<string | null>(null);
  const [confirmDeleteAssetId, setConfirmDeleteAssetId] = useState<string | null>(null);
  const [confirmDeleteSubscriptionId, setConfirmDeleteSubscriptionId] = useState<string | null>(null);

  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Pricing Editor State
  const [planDrafts, setPlanDrafts] = useState<PricingPlanDraft[]>(() =>
    pricingPlans.map(planToDraft)
  );
  const [isAddPriceOpen, setIsAddPriceOpen] = useState(false);
  const [newPlanDraft, setNewPlanDraft] = useState<PricingPlanDraft>({
    id: '',
    label: '',
    priceUgx: '',
    subtitle: '',
    accessType: 'timed',
    durationValue: '1',
    durationUnit: 'days',
    tag: '',
  });
  const [confirmDeletePlanId, setConfirmDeletePlanId] = useState<string | null>(null);
  const [pricingNotice, setPricingNotice] = useState<string | null>(null);
  const [isPricingDirty, setIsPricingDirty] = useState(false);

  const [gatewayNotice, setGatewayNotice] = useState<string | null>(null);
  const [gatewayError, setGatewayError] = useState<string | null>(null);
  const [gatewayStatus, setGatewayStatus] = useState<PaymentGatewayAdminStatus | null>(null);
  const [gatewayCredentialDraft, setGatewayCredentialDraft] = useState<PaymentGatewayCredentials>({
    mode: 'live',
  });
  const [revealedSecretFields, setRevealedSecretFields] = useState<Record<string, boolean>>({});
  const [gatewayDiagnosticsResult, setGatewayDiagnosticsResult] = useState<{
    provider: string;
    valid: boolean;
    usedSaved?: boolean;
    latencyMs?: number;
    checkedAt: string;
    message: string;
  } | null>(null);

  const [r2AdminStatus, setR2AdminStatus] = useState<R2CredentialAdminStatus | null>(null);
  const [r2Draft, setR2Draft] = useState({
    accountId: '',
    accessKeyId: '',
    secretAccessKey: '',
    bucket: '',
    publicUrl: '',
  });
  const [r2Notice, setR2Notice] = useState<string | null>(null);
  const [r2Error, setR2Error] = useState<string | null>(null);

  const [assetTargetPicker, setAssetTargetPicker] = useState<StorageAssetRecord | null>(null);
  const [assetTargetCatalogId, setAssetTargetCatalogId] = useState('');
  const [assetTargetField, setAssetTargetField] = useState<'both' | 'stream' | 'download'>('both');

  const [perMovieGrantTarget, setPerMovieGrantTarget] = useState<{
    user: UserProfile;
    plan: PricingPlan;
  } | null>(null);
  const [perMovieSelectedId, setPerMovieSelectedId] = useState('');
  const [editingUserUid, setEditingUserUid] = useState<string | null>(null);
  const [editingUserNameDraft, setEditingUserNameDraft] = useState('');
  const [editingUserModalTarget, setEditingUserModalTarget] = useState<UserProfile | null>(null);
  const [agentModalState, setAgentModalState] = useState<{
    open: boolean;
    agent: AgentRegistrationRecord | null;
  }>({ open: false, agent: null });
  const [subscriptionModalState, setSubscriptionModalState] = useState<{
    open: boolean;
    subscription: SubscriptionRecord | null;
  }>({ open: false, subscription: null });

  const [isAdminLocked, setIsAdminLocked] = useState(false);
  const [lockReason, setLockReason] = useState<'idle' | 'manual'>('idle');
  const [idleCountdownSec, setIdleCountdownSec] = useState<number | null>(null);
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [isUnlocking, setIsUnlocking] = useState(false);
  const lastAdminActivityRef = useRef<number>(Date.now());

  const refreshR2Credentials = async () => {
    try {
      const status = await fetchR2CredentialAdminStatus();
      setR2AdminStatus(status);
      setR2Draft({
        accountId: status.accountId || '',
        accessKeyId: '',
        secretAccessKey: '',
        bucket: status.bucket || '',
        publicUrl: status.publicUrl || '',
      });
    } catch {
      // ignore
    }
  };

  const handleSaveR2Credentials = async (e: FormEvent) => {
    e.preventDefault();
    setR2Notice(null);
    setR2Error(null);
    await runAction('Testing and saving Cloudflare R2 credentials...', async () => {
      try {
        await saveR2AdminCredentials(r2Draft);
        await refreshR2Credentials();
        await refreshStorageDiscovery();
        setR2Notice('Cloudflare R2 credentials validated and saved successfully.');
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to save R2 credentials.';
        setR2Error(message);
        throw err;
      }
    });
  };

  const handleDisconnectR2Credentials = async () => {
    setR2Notice(null);
    setR2Error(null);
    await runAction('Removing admin Cloudflare R2 credentials...', async () => {
      try {
        await deleteR2AdminCredentials();
        await refreshR2Credentials();
        await refreshStorageDiscovery();
        setR2Notice('Admin Cloudflare R2 credentials removed.');
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to remove R2 credentials.';
        setR2Error(message);
        throw err;
      }
    });
  };

  useEffect(() => {
    if (!isPricingDirty) {
      setPlanDrafts(pricingPlans.map(planToDraft));
    }
  }, [pricingPlans, isPricingDirty]);

  // Catalog Create / Edit Form Modal State
  const [editingItem, setEditingItem] = useState<CatalogItem | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [formTitle, setFormTitle] = useState('');
  const [formArtist, setFormArtist] = useState('');
  const [formYear, setFormYear] = useState('2026');
  const [formType, setFormType] = useState<MediaType>('movie');
  const [formGenre, setFormGenre] = useState('Action');
  const [formDuration, setFormDuration] = useState('');
  const [formRating, setFormRating] = useState('PG-13');
  const [formPoster, setFormPoster] = useState('');
  const [formCast, setFormCast] = useState('');
  const [formSynopsis, setFormSynopsis] = useState('');
  const [formStreamUrl, setFormStreamUrl] = useState('');
  const [formDownloadUrl, setFormDownloadUrl] = useState('');
  const [formEpisodes, setFormEpisodes] = useState<Episode[]>([]);
  const [formFeatured, setFormFeatured] = useState(false);
  const [formAgentMode, setFormAgentMode] = useState<'public' | 'exclusive-3d' | 'exclusive-custom'>('public');
  const [formAgentExclusiveUntilInput, setFormAgentExclusiveUntilInput] = useState('');
  const [formAgentTargets, setFormAgentTargets] = useState<AgentReleaseTarget[]>(['home']);
  const [posterInputMode, setPosterInputMode] = useState<'url' | 'upload'>('url');
  const [posterLocalPreview, setPosterLocalPreview] = useState<string | null>(null);
  const [posterPreviewError, setPosterPreviewError] = useState(false);
  const [posterPreviewErrorMessage, setPosterPreviewErrorMessage] = useState<string | null>(null);
  const [posterUseProxy, setPosterUseProxy] = useState(false);
  const [posterResolving, setPosterResolving] = useState(false);
  const [posterResolveNotice, setPosterResolveNotice] = useState<string | null>(null);
  const attemptedPosterResolveRef = useRef<Set<string>>(new Set());
  const latestPosterInputRef = useRef<string>('');
  latestPosterInputRef.current = formPoster.trim();
  const [uploadStatus, setUploadStatus] = useState<{
    target: string;
    percent: number;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (posterLocalPreview) {
        URL.revokeObjectURL(posterLocalPreview);
      }
    };
  }, [posterLocalPreview]);

  const lockAdminTools = (reason: 'idle' | 'manual') => {
    setGatewayCredentialDraft({ mode: 'live' });
    setRevealedSecretFields({});
    setR2Draft((prev) => ({ ...prev, accessKeyId: '', secretAccessKey: '' }));
    setIsFormOpen(false);
    setEditingUserModalTarget(null);
    setAgentModalState({ open: false, agent: null });
    setSubscriptionModalState({ open: false, subscription: null });
    setAssetTargetPicker(null);
    setPerMovieGrantTarget(null);
    setUnlockPassword('');
    setUnlockError(null);
    setIdleCountdownSec(null);
    setLockReason(reason);
    setIsAdminLocked(true);
  };

  useEffect(() => {
    if (isAdminLocked) return;

    lastAdminActivityRef.current = Date.now();
    const recordActivity = () => {
      lastAdminActivityRef.current = Date.now();
      setIdleCountdownSec(null);
    };

    const activityEvents: Array<keyof WindowEventMap> = [
      'mousemove',
      'mousedown',
      'keydown',
      'touchstart',
      'scroll',
      'wheel',
      'pointerdown',
    ];
    for (const eventName of activityEvents) {
      window.addEventListener(eventName, recordActivity, { passive: true });
    }

    const timer = window.setInterval(() => {
      if (uploadStatus || busyMessage) {
        lastAdminActivityRef.current = Date.now();
        setIdleCountdownSec(null);
        return;
      }
      const elapsed = Date.now() - lastAdminActivityRef.current;
      const remaining = ADMIN_IDLE_TIMEOUT_MS - elapsed;
      if (remaining <= 0) {
        lockAdminTools('idle');
      } else if (remaining <= ADMIN_IDLE_WARNING_MS) {
        setIdleCountdownSec(Math.max(1, Math.ceil(remaining / 1000)));
      } else {
        setIdleCountdownSec(null);
      }
    }, 1000);

    return () => {
      for (const eventName of activityEvents) {
        window.removeEventListener(eventName, recordActivity);
      }
      window.clearInterval(timer);
    };
  }, [isAdminLocked, uploadStatus, busyMessage]);

  useEffect(() => {
    if (!isFormOpen || formType === 'live-tv') return;
    const candidateUrl = formStreamUrl.trim() || formDownloadUrl.trim();
    if (!candidateUrl) return;
    if (formDuration.trim() && !isGenericDurationLabel(formDuration)) return;

    let active = true;
    const timer = window.setTimeout(() => {
      void probeMediaDurationFromUrl(candidateUrl).then((sec) => {
        if (!active || !sec) return;
        const formatted = formatMediaDuration(sec);
        if (!formatted) return;
        setFormDuration((curr) =>
          !curr.trim() || isGenericDurationLabel(curr) ? formatted : curr
        );
      });
    }, 350);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [isFormOpen, formType, formStreamUrl, formDownloadUrl, formDuration]);

  const stats = useMemo(() => {
    const moviesCount = catalog.filter((c) => c.type === 'movie').length;
    const seriesCount = catalog.filter((c) => c.type === 'series').length;
    const shortsCount = catalog.filter((c) => c.type === 'short').length;
    const liveTvCount = catalog.filter((c) => c.type === 'live-tv').length;
    const musicCount = catalog.filter((c) => c.type === 'music').length;
    const activeSubs = subscriptions.filter((s) => s.status === 'active');
    const totalRevenueUgx = subscriptions
      .filter((s) => s.status !== 'revoked')
      .reduce((sum, s) => sum + (Number(s.amountUgx) || 0), 0);
    const subscribedUsersCount = users.filter((u) => u.isSubscribed).length;

    return {
      moviesCount,
      seriesCount,
      shortsCount,
      liveTvCount,
      musicCount,
      activeSubsCount: activeSubs.length,
      totalRevenueUgx,
      subscribedUsersCount,
    };
  }, [catalog, subscriptions, users]);

  const tierBreakdown = useMemo(() => {
    const knownPlanIds = new Set(pricingPlans.map((p) => p.id));
    const cards = pricingPlans.map((tier) => {
      const matching = subscriptions.filter(
        (s) => s.planId === tier.id && s.status !== 'revoked'
      );
      const activeCount = matching.filter((s) => s.status === 'active').length;
      const revenue = matching.reduce((sum, s) => sum + (Number(s.amountUgx) || 0), 0);
      return {
        id: tier.id,
        label: tier.label,
        price: tier.priceUgx,
        count: matching.length,
        activeCount,
        revenue,
      };
    });

    const otherMatching = subscriptions.filter(
      (s) => s.status !== 'revoked' && !knownPlanIds.has(s.planId)
    );
    if (otherMatching.length > 0) {
      cards.push({
        id: '__other__',
        label: 'Custom / Archived Plans',
        price: 0,
        count: otherMatching.length,
        activeCount: otherMatching.filter((s) => s.status === 'active').length,
        revenue: otherMatching.reduce((sum, s) => sum + (Number(s.amountUgx) || 0), 0),
      });
    }
    return cards;
  }, [subscriptions, pricingPlans]);

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    const now = Date.now();
    const matched = catalog.filter((item) => {
      if (catalogTypeFilter !== 'all' && item.type !== catalogTypeFilter) return false;
      if (catalogHealthFilter === 'broken' && !isCatalogItemBroken(item)) return false;
      if (
        catalogHealthFilter === 'agent-exclusive' &&
        !(typeof item.agentExclusiveUntilMs === 'number' && item.agentExclusiveUntilMs > now)
      ) {
        return false;
      }
      if (q && !item.title.toLowerCase().includes(q) && !item.genre.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
    return sortCatalogWithOrderedParts(matched);
  }, [catalog, catalogSearch, catalogTypeFilter, catalogHealthFilter]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (!q) return true;
      return (
        u.email.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
      );
    });
  }, [users, userSearch]);

  const pendingAgentsCount = useMemo(
    () => agentRegistrations.filter((reg) => reg.status === 'pending').length,
    [agentRegistrations]
  );

  const filteredAgentRegistrations = useMemo(() => {
    const q = agentSearch.trim().toLowerCase();
    return agentRegistrations.filter((reg) => {
      if (agentStatusFilter !== 'all' && reg.status !== agentStatusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        reg.fullName.toLowerCase().includes(q) ||
        reg.phone.toLowerCase().includes(q) ||
        reg.location.toLowerCase().includes(q) ||
        reg.businessName.toLowerCase().includes(q) ||
        reg.userEmail.toLowerCase().includes(q)
      );
    });
  }, [agentRegistrations, agentSearch, agentStatusFilter]);

  const refreshStorageDiscovery = async () => {
    setIsRefreshingStorage(true);
    try {
      const [status, r2Items, cloudItems, serverItems] = await Promise.all([
        fetchR2Status(),
        fetchR2StorageObjects(),
        listFirebaseStorageObjects(),
        fetchServerStorageFiles(),
      ]);
      setR2Status(status);
      setDiscoveredStorage([...r2Items, ...cloudItems, ...serverItems]);
    } catch {
      // Non-fatal; Firestore index still renders
    } finally {
      setIsRefreshingStorage(false);
    }
  };

  useEffect(() => {
    void fetchR2Status().then(setR2Status);
  }, []);

  useEffect(() => {
    if (section === 'storage' || section === 'ads-featured' || isFormOpen) {
      void refreshStorageDiscovery();
    }
  }, [section, isFormOpen]);

  const mergedStorageAssets = useMemo(() => {
    const byKey = new Map<string, StorageAssetRecord>();
    for (const item of storageAssets) {
      const key = item.path || item.url;
      byKey.set(key, item);
    }
    for (const item of discoveredStorage) {
      const key = item.path || item.url;
      if (!byKey.has(key)) {
        byKey.set(key, item);
      }
    }
    return Array.from(byKey.values()).sort(
      (a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0)
    );
  }, [storageAssets, discoveredStorage]);

  const storageSummary = useMemo(() => {
    const totalBytes = mergedStorageAssets.reduce((sum, f) => sum + (f.sizeBytes || 0), 0);
    const videosCount = mergedStorageAssets.filter((f) => f.kind === 'video').length;
    const audioCount = mergedStorageAssets.filter((f) => f.kind === 'audio').length;
    const imagesCount = mergedStorageAssets.filter((f) => f.kind === 'image').length;
    return {
      totalFiles: mergedStorageAssets.length,
      totalBytes,
      videosCount,
      audioCount,
      imagesCount,
    };
  }, [mergedStorageAssets]);

  const filteredStorageAssets = useMemo(() => {
    const q = storageSearch.trim().toLowerCase();
    return mergedStorageAssets.filter((asset) => {
      if (storageKindFilter !== 'all' && asset.kind !== storageKindFilter) return false;
      if (
        q &&
        !asset.name.toLowerCase().includes(q) &&
        !asset.contentType.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [mergedStorageAssets, storageSearch, storageKindFilter]);

  const filteredSubscriptions = useMemo(() => {
    const q = paymentSearch.trim().toLowerCase();
    return subscriptions.filter((s) => {
      if (paymentFilter !== 'all' && s.status !== paymentFilter) return false;
      if (!q) return true;
      return (
        s.userEmail.toLowerCase().includes(q) ||
        s.planLabel.toLowerCase().includes(q) ||
        s.planId.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q) ||
        (s.movieTitle || '').toLowerCase().includes(q)
      );
    });
  }, [subscriptions, paymentFilter, paymentSearch]);

  const toDateTimeLocalInput = (ms?: number): string => {
    if (!ms || !Number.isFinite(ms) || ms <= 0) return '';
    const d = new Date(ms);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
      d.getHours()
    )}:${pad(d.getMinutes())}`;
  };

  const openCreateForm = (presetType?: MediaType | unknown) => {
    const resolvedPreset: MediaType =
      presetType === 'movie' ||
      presetType === 'series' ||
      presetType === 'short' ||
      presetType === 'live-tv' ||
      presetType === 'music'
        ? presetType
        : 'movie';
    setEditingItem(null);
    setFormTitle('');
    setFormArtist('');
    setFormYear('2026');
    setFormType(resolvedPreset);
    setFormGenre(
      resolvedPreset === 'short' ? 'Shorts' : resolvedPreset === 'music' ? 'Music' : 'Action'
    );
    setFormDuration(resolvedPreset === 'music' ? 'Audio' : '');
    setFormRating(
      resolvedPreset === 'short' || resolvedPreset === 'music'
        ? 'FREE'
        : resolvedPreset === 'live-tv'
        ? 'LIVE'
        : 'PG-13'
    );
    setFormPoster('');
    setFormCast('');
    setFormSynopsis('');
    setFormStreamUrl('');
    setFormDownloadUrl('');
    setFormEpisodes([]);
    setFormFeatured(false);
    setFormAgentMode('public');
    setFormAgentExclusiveUntilInput('');
    setFormAgentTargets(['home', 'action']);
    setPosterInputMode('url');
    setPosterLocalPreview(null);
    setPosterPreviewError(false);
    setPosterPreviewErrorMessage(null);
    setPosterUseProxy(false);
    setPosterResolving(false);
    setPosterResolveNotice(null);
    setUploadStatus(null);
    setIsFormOpen(true);
  };

  useEffect(() => {
    if (initialCreateType) {
      setSection('catalog');
      setCatalogTypeFilter(initialCreateType);
      openCreateForm(initialCreateType);
    }
  }, [initialCreateType]);

  const openEditForm = (item: CatalogItem) => {
    setEditingItem(item);
    setFormTitle(item.title);
    setFormArtist(item.artist ?? (item.type === 'music' ? item.cast[0] ?? '' : ''));
    setFormYear(String(item.year));
    setFormType(item.type);
    setFormGenre(item.genre);
    setFormDuration(isGenericDurationLabel(item.duration) ? '' : item.duration);
    setFormRating(item.rating);
    setFormPoster(item.poster);
    setFormCast(item.cast.join(', '));
    setFormSynopsis(item.synopsis);
    setFormStreamUrl(item.streamUrl ?? '');
    setFormDownloadUrl(item.downloadUrl ?? '');
    setFormEpisodes(item.episodes ? item.episodes.map((ep) => ({ ...ep })) : []);
    setFormFeatured(
      Boolean(siteAppearance.homeSections?.featuredCatalogIds?.includes(item.id))
    );
    const hasExclusiveWindow =
      typeof item.agentExclusiveUntilMs === 'number' && item.agentExclusiveUntilMs > 0;
    setFormAgentMode(hasExclusiveWindow ? 'exclusive-custom' : 'public');
    setFormAgentExclusiveUntilInput(
      hasExclusiveWindow ? toDateTimeLocalInput(item.agentExclusiveUntilMs) : ''
    );
    setFormAgentTargets(
      item.agentAutoTargets && item.agentAutoTargets.length > 0
        ? [...item.agentAutoTargets]
        : inferAgentAutoTargetsFromGenre(item.genre)
    );
    setPosterInputMode(
      item.poster.startsWith('/uploads/') || item.poster.startsWith('/api/media/r2/')
        ? 'upload'
        : 'url'
    );
    setPosterLocalPreview(null);
    setPosterPreviewError(false);
    setPosterPreviewErrorMessage(null);
    setPosterUseProxy(false);
    setPosterResolving(false);
    setPosterResolveNotice(null);
    setUploadStatus(null);
    setIsFormOpen(true);
  };

  const formatAdminActionError = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : 'Operation failed';
    try {
      const parsed = JSON.parse(raw) as {
        error?: string;
        path?: string;
        authInfo?: { email?: string | null };
      };
      if (
        parsed &&
        typeof parsed.error === 'string' &&
        parsed.error.toLowerCase().includes('missing or insufficient permissions')
      ) {
        const who = parsed.authInfo?.email ? ` for ${parsed.authInfo.email}` : '';
        const target = parsed.path ? ` (${parsed.path})` : '';
        return `Firestore blocked this write${target}${who}: the live Firestore security rules in your Firebase project ("wanluo-movies") need to be updated from firestore.rules in Firebase Console -> Firestore Database -> Rules.`;
      }
    } catch {
      // Not JSON; return raw message
    }
    return raw;
  };

  const runAction = async (label: string, fn: () => Promise<void>) => {
    setErrorBanner(null);
    setBusyMessage(label);
    try {
      await fn();
    } catch (err) {
      setErrorBanner(formatAdminActionError(err));
    } finally {
      setBusyMessage(null);
    }
  };

  const handleFileUpload = async (
    e: ChangeEvent<HTMLInputElement>,
    kind: 'video' | 'image' | 'audio',
    target: string,
    onSuccess: (url: string) => void
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const durationPromise =
      kind === 'video' || kind === 'audio'
        ? probeMediaDurationFromFile(file).catch(() => null)
        : Promise.resolve(null);

    if (target === 'poster' && kind === 'image') {
      setPosterLocalPreview(URL.createObjectURL(file));
      setPosterPreviewError(false);
      setPosterUseProxy(false);
      setPosterResolveNotice(null);
    }

    setErrorBanner(null);
    setUploadStatus({ target, percent: 0 });
    try {
      const [url, detectedSeconds] = await Promise.all([
        uploadAdminMediaFile(
          file,
          kind,
          (percent) => {
            setUploadStatus({ target, percent });
          },
          {
            preferredProvider: uploadBackendChoice,
            onFallback: (notice) => setStorageFallbackNotice(notice),
          }
        ),
        durationPromise,
      ]);
      if (detectedSeconds && Number.isFinite(detectedSeconds) && detectedSeconds > 0) {
        const formatted = formatMediaDuration(detectedSeconds);
        if (formatted) {
          if (target === 'stream' || target === 'download') {
            setFormDuration((curr) =>
              target === 'stream' || !curr.trim() || isGenericDurationLabel(curr)
                ? formatted
                : curr
            );
          } else if (target.startsWith('ep-stream-')) {
            const epIdx = Number(target.slice('ep-stream-'.length));
            if (Number.isInteger(epIdx)) {
              setFormEpisodes((prev) =>
                prev.map((ep, idx) => (idx === epIdx ? { ...ep, duration: formatted } : ep))
              );
            }
          }
        }
      }
      onSuccess(url);
      if (target === 'poster') {
        setPosterPreviewError(false);
        setPosterPreviewErrorMessage(null);
        setPosterUseProxy(false);
        setPosterLocalPreview(null);
      }
      if (section === 'storage' || isFormOpen) {
        void refreshStorageDiscovery();
      }
    } catch (err) {
      if (target === 'poster') {
        setPosterLocalPreview(null);
      }
      const message = err instanceof Error ? err.message : 'File upload failed.';
      setErrorBanner(message);
    } finally {
      setUploadStatus(null);
    }
  };

  const handleCopyAssetUrl = async (asset: StorageAssetRecord) => {
    try {
      const fullUrl = asset.url.startsWith('/')
        ? `${window.location.origin}${asset.url}`
        : asset.url;
      await navigator.clipboard.writeText(fullUrl);
      setCopiedAssetId(asset.id);
      window.setTimeout(() => {
        setCopiedAssetId((curr) => (curr === asset.id ? null : curr));
      }, 1800);
    } catch {
      setErrorBanner('Unable to copy link to clipboard.');
    }
  };

  const handleUseAssetInTitle = (asset: StorageAssetRecord) => {
    if (catalog.length === 0) {
      openCreateForm();
      if (asset.kind === 'image') {
        setFormPoster(asset.url);
      } else {
        setFormStreamUrl(asset.url);
        setFormDownloadUrl(asset.url);
      }
      return;
    }

    const defaultTarget =
      asset.kind === 'audio'
        ? catalog.find((c) => c.type === 'music') ?? catalog[0]
        : catalog.find((c) => c.type !== 'music' && c.type !== 'live-tv') ?? catalog[0];
    setAssetTargetCatalogId(defaultTarget?.id || catalog[0].id);
    setAssetTargetField('both');
    setAssetTargetPicker(asset);
  };

  const applyAssetToTitleTarget = (mode: 'existing' | 'new') => {
    const asset = assetTargetPicker;
    if (!asset) return;
    if (mode === 'existing') {
      const target = catalog.find((c) => c.id === assetTargetCatalogId) ?? catalog[0];
      if (target) {
        openEditForm(target);
      } else {
        openCreateForm();
      }
    } else {
      openCreateForm();
      if (asset.kind === 'audio') {
        setFormType('music');
        setFormGenre('Music');
        setFormRating('FREE');
      }
    }
    if (asset.kind === 'image') {
      setFormPoster(asset.url);
    } else {
      if (assetTargetField === 'both' || assetTargetField === 'stream') {
        setFormStreamUrl(asset.url);
      }
      if (assetTargetField === 'both' || assetTargetField === 'download') {
        setFormDownloadUrl(asset.url);
      }
    }
    setAssetTargetPicker(null);
  };

  const handleSaveCatalogForm = async (e: FormEvent) => {
    e.preventDefault();
    if (uploadStatus) {
      setErrorBanner('Please wait for the file upload to finish before saving.');
      return;
    }
    const isMusic = formType === 'music';
    if (!formTitle.trim()) {
      setErrorBanner('Title is required.');
      return;
    }
    if (isMusic && !formArtist.trim()) {
      setErrorBanner('Artist name is required for music.');
      return;
    }
    const rawPoster = formPoster.trim();
    if (!rawPoster) {
      setErrorBanner('Upload a poster image or paste a valid poster URL.');
      return;
    }
    const trimmedPoster = sanitizePosterUrl(rawPoster) || normalizeGoogleDrivePosterUrl(rawPoster);
    if (trimmedPoster.length > 500) {
      setErrorBanner('Poster URL must be 500 characters or fewer (or upload the poster file directly).');
      return;
    }
    if (!sanitizeMediaUrl(trimmedPoster)) {
      setErrorBanner('Poster link must be a valid https:// URL or an uploaded poster file.');
      return;
    }

    let resolvedStreamUrl = formStreamUrl.trim();
    let resolvedDownloadUrl = formDownloadUrl.trim();
    if (isMusic) {
      try {
        const candidateAudio = resolvedStreamUrl || resolvedDownloadUrl;
        const safeAudio = validateAudioUrlInput(candidateAudio);
        resolvedStreamUrl = safeAudio;
        resolvedDownloadUrl = safeAudio;
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : 'Music requires an audio-only file or link.');
        return;
      }
    } else {
      const convertIfMpgDrive = (raw: string): string => {
        if (raw && isMpgVideoUrl(raw)) {
          return buildGoogleDriveMp4Path(raw) || raw;
        }
        return raw;
      };
      resolvedStreamUrl = convertIfMpgDrive(resolvedStreamUrl);
      resolvedDownloadUrl = convertIfMpgDrive(resolvedDownloadUrl);
    }

    const cleanArtist = formArtist.trim();
    const castList = isMusic
      ? cleanArtist
        ? [cleanArtist]
        : []
      : formCast
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
    const resolvedYear = Number(formYear) || 2026;
    const cleanGenre = formGenre.trim() || (isMusic ? 'Music' : 'Action');
    const cleanRating = isMusic
      ? 'FREE'
      : formRating.trim() || (formType === 'live-tv' ? 'LIVE' : 'PG-13');
    const fallbackSynopsis = isMusic
      ? `${formTitle.trim()} by ${cleanArtist} (${resolvedYear})`
      : `${formTitle.trim()} (${resolvedYear}) · ${cleanGenre}`;

    await runAction(editingItem ? 'Updating title...' : 'Adding title...', async () => {
      let resolvedDuration = formDuration.trim();
      if ((!resolvedDuration || isGenericDurationLabel(resolvedDuration)) && formType !== 'live-tv') {
        const candidateUrl = resolvedStreamUrl || resolvedDownloadUrl;
        if (candidateUrl) {
          const sec = await Promise.race([
            probeMediaDurationFromUrl(candidateUrl),
            new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1800)),
          ]);
          if (sec) {
            const formatted = formatMediaDuration(sec);
            if (formatted) resolvedDuration = formatted;
          }
        }
      }

      let nextAgentExclusiveUntilMs: number | undefined;
      let nextAgentAutoTargets: AgentReleaseTarget[] | undefined;
      let shouldClearAgentExclusive = false;

      if (!isMusic) {
        if (formAgentMode === 'exclusive-3d') {
          nextAgentExclusiveUntilMs = Date.now() + 3 * 24 * 60 * 60 * 1000;
          nextAgentAutoTargets =
            formAgentTargets.length > 0
              ? formAgentTargets
              : inferAgentAutoTargetsFromGenre(cleanGenre);
        } else if (formAgentMode === 'exclusive-custom') {
          const parsedCustomMs = formAgentExclusiveUntilInput
            ? Date.parse(formAgentExclusiveUntilInput)
            : NaN;
          nextAgentExclusiveUntilMs =
            Number.isFinite(parsedCustomMs) && parsedCustomMs > 0
              ? Math.round(parsedCustomMs)
              : Date.now() + 3 * 24 * 60 * 60 * 1000;
          nextAgentAutoTargets =
            formAgentTargets.length > 0
              ? formAgentTargets
              : inferAgentAutoTargetsFromGenre(cleanGenre);
        } else {
          shouldClearAgentExclusive = Boolean(
            editingItem &&
              (typeof editingItem.agentExclusiveUntilMs === 'number' ||
                (editingItem.agentAutoTargets && editingItem.agentAutoTargets.length > 0))
          );
        }
      }

      const resolvedTitle = editingItem
        ? formTitle.trim()
        : autoAssignPartTitleIfNeeded(formTitle, formType, catalog);

      const savedPath = await upsertCatalogItem(
        {
          id: editingItem?.id,
          title: resolvedTitle,
          artist: isMusic ? cleanArtist : undefined,
          uploadedBy: editingItem?.uploadedBy ?? adminUid,
          year: resolvedYear,
          type: formType,
          genre: cleanGenre,
          duration:
            resolvedDuration ||
            (formType === 'series'
              ? 'Series'
              : formType === 'live-tv'
              ? 'Live Stream'
              : formType === 'short'
              ? 'Short'
              : isMusic
              ? 'Audio'
              : 'Full Movie'),
          rating: cleanRating,
          poster: trimmedPoster,
          cast: castList,
          synopsis: formSynopsis.trim() || fallbackSynopsis,
          streamUrl: resolvedStreamUrl,
          downloadUrl: resolvedDownloadUrl,
          episodes:
            formType === 'series'
              ? formEpisodes.map((ep) => ({
                  ...ep,
                  streamUrl:
                    ep.streamUrl && isMpgVideoUrl(ep.streamUrl)
                      ? buildGoogleDriveMp4Path(ep.streamUrl) || ep.streamUrl
                      : ep.streamUrl,
                  downloadUrl:
                    ep.downloadUrl && isMpgVideoUrl(ep.downloadUrl)
                      ? buildGoogleDriveMp4Path(ep.downloadUrl) || ep.downloadUrl
                      : ep.downloadUrl,
                }))
              : undefined,
          clearAgentExclusive: shouldClearAgentExclusive,
          agentExclusiveUntilMs: nextAgentExclusiveUntilMs,
          agentAutoTargets: nextAgentAutoTargets,
        },
        Boolean(editingItem)
      );
      if (!isMusic && savedPath) {
        const savedCatalogId = savedPath.replace(/^catalog\//, '').trim();
        const currentFeatured = siteAppearance.homeSections?.featuredCatalogIds ?? [];
        const isCurrentlyFeatured = currentFeatured.includes(savedCatalogId);
        if (savedCatalogId && formFeatured !== isCurrentlyFeatured) {
          const nextFeatured = formFeatured
            ? [savedCatalogId, ...currentFeatured.filter((id) => id !== savedCatalogId)].slice(0, 20)
            : currentFeatured.filter((id) => id !== savedCatalogId);
          await onSaveSiteAppearance({
            ...siteAppearance,
            homeSections: {
              ...siteAppearance.homeSections,
              featuredCatalogIds: nextFeatured,
            },
          });
        }
      }
      await onRefreshCatalog?.();
      setIsFormOpen(false);
    });
  };

  const handleSavePricing = async (e: FormEvent) => {
    e.preventDefault();
    setPricingNotice(null);

    let nextPlans: PricingPlan[];
    try {
      nextPlans = planDrafts.map(draftToPlan);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Check all pricing fields.');
      return;
    }

    await runAction('Saving Uganda pass prices...', async () => {
      await adminSavePricingPlans(nextPlans, adminUid);
      onPricingPlansUpdated?.(nextPlans);
      setIsPricingDirty(false);
      setPlanDrafts(nextPlans.map(planToDraft));
      setPricingNotice('Prices updated across Checkout, Admin pass grants, and Payment orders.');
    });
  };

  const handleAddPricingPlan = async (e: FormEvent) => {
    e.preventDefault();
    setPricingNotice(null);

    let currentPlans: PricingPlan[];
    let addedPlan: PricingPlan;
    try {
      currentPlans = isPricingDirty ? planDrafts.map(draftToPlan) : pricingPlans;
      const baseId = sanitizePricingPlanId(newPlanDraft.label);
      const existingIds = new Set(currentPlans.map((p) => p.id));
      const uniqueId = existingIds.has(baseId)
        ? sanitizePricingPlanId(`${baseId}-${Date.now().toString(36).slice(-4)}`)
        : baseId;
      addedPlan = draftToPlan({ ...newPlanDraft, id: uniqueId });
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Enter valid details for the new price.');
      return;
    }

    const nextPlans = [...currentPlans, addedPlan];
    await runAction('Adding new price plan...', async () => {
      await adminSavePricingPlans(nextPlans, adminUid);
      onPricingPlansUpdated?.(nextPlans);
      setIsPricingDirty(false);
      setPlanDrafts(nextPlans.map(planToDraft));
      setNewPlanDraft({
        id: '',
        label: '',
        priceUgx: '',
        subtitle: '',
        accessType: 'timed',
        durationValue: '1',
        durationUnit: 'days',
        tag: '',
      });
      setIsAddPriceOpen(false);
      setPricingNotice(`Added "${addedPlan.label}" (${addedPlan.priceUgx.toLocaleString()} UGX).`);
    });
  };

  const handleDeletePricingPlan = async (planId: string) => {
    setPricingNotice(null);
    const sourcePlans = isPricingDirty
      ? planDrafts
          .filter((d) => d.id !== planId)
          .map((d) => {
            try {
              return draftToPlan(d);
            } catch {
              return pricingPlans.find((p) => p.id === d.id) ?? null;
            }
          })
          .filter((p): p is PricingPlan => p !== null)
      : pricingPlans.filter((p) => p.id !== planId);
    const target =
      planDrafts.find((p) => p.id === planId) ?? pricingPlans.find((p) => p.id === planId);
    await runAction('Deleting price plan...', async () => {
      await adminSavePricingPlans(sourcePlans, adminUid);
      onPricingPlansUpdated?.(sourcePlans);
      setIsPricingDirty(false);
      setPlanDrafts(sourcePlans.map(planToDraft));
      setConfirmDeletePlanId(null);
      setPricingNotice(target ? `Deleted "${target.label}".` : 'Price plan deleted.');
    });
  };

  const handleMovePricingPlan = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= planDrafts.length) return;
    setPricingNotice(null);
    setIsPricingDirty(true);
    setPlanDrafts((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleRestoreDefaultPricing = async () => {
    setPricingNotice(null);
    await runAction('Restoring default Uganda prices...', async () => {
      await adminSavePricingPlans(DEFAULT_PRICING_PLANS, adminUid);
      onPricingPlansUpdated?.(DEFAULT_PRICING_PLANS);
      setIsPricingDirty(false);
      setPlanDrafts(DEFAULT_PRICING_PLANS.map(planToDraft));
      setConfirmDeletePlanId(null);
      setPricingNotice('Default Uganda prices restored.');
    });
  };

  const gatewayList = useMemo(
    () =>
      gatewayStatus?.gateways && gatewayStatus.gateways.length > 0
        ? gatewayStatus.gateways
        : BUILTIN_GATEWAY_DEFINITIONS,
    [gatewayStatus]
  );

  const selectedGateway = useMemo(
    () => gatewayList.find((gateway) => gateway.id === 'pesapal') || BUILTIN_GATEWAY_DEFINITIONS[0],
    [gatewayList]
  );

  const refreshGatewayStatus = async (options?: {
    justSavedProvider?: PaymentGatewayId;
    justSavedAt?: string;
    justSavedActiveGateway?: PaymentGatewayId | null;
  }) => {
    const setupState = await fetchPaymentGatewaySetupState().catch(() => null);
    try {
      const status = await fetchPaymentGatewayAdminStatus();
      setGatewayStatus(status);
      setGatewayError(null);
      return status;
    } catch (err) {
      if (setupState?.unlocked || options?.justSavedProvider) {
        const activeId =
          options?.justSavedActiveGateway ?? setupState?.activeGateway ?? null;
        const configuredMap: Record<string, boolean> = {};
        const validatedMap: Partial<Record<PaymentGatewayId, string>> = {};
        if (options?.justSavedProvider) {
          configuredMap[options.justSavedProvider] = true;
          validatedMap[options.justSavedProvider] =
            options.justSavedAt || new Date().toISOString();
        } else if (activeId) {
          configuredMap[activeId] = true;
        }
        const fallbackStatus: PaymentGatewayAdminStatus = {
          activeGateway: activeId,
          configured: configuredMap,
          validatedAt: validatedMap,
          gateways: setupState?.gateways || BUILTIN_GATEWAY_DEFINITIONS,
        };
        setGatewayStatus(fallbackStatus);
        setGatewayError(null);
        return fallbackStatus;
      }
      throw err;
    }
  };

  const selectSection = (nextSection: AdminSection) => {
    setSection(nextSection);
    if (nextSection === 'settings') {
      setGatewayError(null);
      void refreshGatewayStatus().catch((err) => {
        const message = err instanceof Error ? err.message : 'Unable to load gateway settings.';
        setGatewayError(message);
        setErrorBanner(message);
      });
      void refreshR2Credentials().catch(() => {});
    }
  };

  const buildInitialCredentialDraft = (gateway: PaymentGatewayDefinition): PaymentGatewayCredentials => {
    const hasEnvField = gateway.fields.some((field) => field.type === 'environment');
    return hasEnvField ? { mode: 'live' } : {};
  };

  const buildNormalizedGatewayCredentials = (
    gateway: PaymentGatewayDefinition,
    draft: PaymentGatewayCredentials
  ): PaymentGatewayCredentials => {
    const normalized: PaymentGatewayCredentials = {};
    for (const field of gateway.fields) {
      if (field.type === 'environment') {
        normalized[field.id] = draft[field.id] === 'sandbox' ? 'sandbox' : 'live';
      } else {
        normalized[field.id] = (draft[field.id] || '').trim();
      }
    }
    return normalized;
  };

  const handleTestSavedGatewayCredentials = async () => {
    if (!selectedGateway) return;
    setGatewayNotice(null);
    setGatewayError(null);
    await runAction('Running live check on saved Pesapal credentials...', async () => {
      try {
        const result = await testSavedPaymentGatewayCredentials(selectedGateway.id);
        const latencyLabel = result.latencyMs ? ` (${result.latencyMs}ms)` : '';
        const sourceLabel =
          result.credentialSource === 'environment'
            ? 'server environment'
            : 'encrypted Admin vault';
        const message = `Pesapal live check succeeded via ${sourceLabel}${latencyLabel}.`;
        setGatewayDiagnosticsResult({
          provider: selectedGateway.id,
          valid: true,
          usedSaved: true,
          latencyMs: result.latencyMs,
          checkedAt: new Date().toLocaleTimeString(),
          message,
        });
        setGatewayNotice(message);
        await refreshGatewayStatus().catch(() => undefined);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unable to validate saved Pesapal credentials.';
        setGatewayDiagnosticsResult({
          provider: selectedGateway.id,
          valid: false,
          usedSaved: true,
          checkedAt: new Date().toLocaleTimeString(),
          message,
        });
        setGatewayError(message);
        throw err;
      }
    });
  };

  const handleTestGatewayCredentials = async () => {
    if (!selectedGateway) return;
    setGatewayNotice(null);
    setGatewayError(null);
    const normalized = buildNormalizedGatewayCredentials(selectedGateway, gatewayCredentialDraft);
    const nonEnvFields = selectedGateway.fields.filter((field) => field.type !== 'environment');
    const hasAnyEnteredValue = nonEnvFields.some((field) => Boolean(normalized[field.id]));

    if (!hasAnyEnteredValue && gatewayStatus?.configured[selectedGateway.id]) {
      await handleTestSavedGatewayCredentials();
      return;
    }

    const missingField = nonEnvFields.find(
      (field) => !field.optional && !normalized[field.id]
    );
    if (missingField) {
      setGatewayError(`Enter ${missingField.label} before testing connection.`);
      return;
    }
    await runAction('Testing Pesapal credentials...', async () => {
      try {
        const result = await testPaymentGatewayCredentials(selectedGateway.id, normalized);
        const latencyLabel = result.latencyMs ? ` (${result.latencyMs}ms)` : '';
        const message = `Pesapal credentials passed the read-only live API check${latencyLabel}.`;
        setGatewayDiagnosticsResult({
          provider: selectedGateway.id,
          valid: true,
          usedSaved: false,
          latencyMs: result.latencyMs,
          checkedAt: new Date().toLocaleTimeString(),
          message,
        });
        setGatewayNotice(message);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to validate Pesapal credentials.';
        setGatewayDiagnosticsResult({
          provider: selectedGateway.id,
          valid: false,
          usedSaved: false,
          checkedAt: new Date().toLocaleTimeString(),
          message,
        });
        setGatewayError(message);
        throw err;
      }
    });
  };

  const submitGatewayCredentials = async () => {
    if (!selectedGateway) return;
    setGatewayNotice(null);
    setGatewayError(null);
    const normalized = buildNormalizedGatewayCredentials(selectedGateway, gatewayCredentialDraft);
    const isAlreadyConfigured = Boolean(gatewayStatus?.configured[selectedGateway.id]);
    const nonEnvFields = selectedGateway.fields.filter((field) => field.type !== 'environment');
    const hasAnyEnteredValue = nonEnvFields.some((field) => Boolean(normalized[field.id]));

    if (!hasAnyEnteredValue) {
      setGatewayError(`Enter ${nonEnvFields.find((f) => !f.optional)?.label || 'credentials'} before saving.`);
      return;
    }

    if (!isAlreadyConfigured) {
      const missingField = nonEnvFields.find(
        (field) => !field.optional && !normalized[field.id]
      );
      if (missingField) {
        setGatewayError(`Enter ${missingField.label} before saving.`);
        return;
      }
    }

    await runAction('Validating and saving Pesapal credentials...', async () => {
      try {
        const result = await savePaymentGatewayCredentials(selectedGateway.id, normalized, {
          activate: true,
          mergeExisting: isAlreadyConfigured,
        });
        setGatewayCredentialDraft(buildInitialCredentialDraft(selectedGateway));
        setRevealedSecretFields({});
        await refreshGatewayStatus({
          justSavedProvider: selectedGateway.id,
          justSavedAt: result.validatedAt,
          justSavedActiveGateway: result.activeGateway ?? selectedGateway.id,
        });
        setGatewayNotice('Credentials validated and encrypted. Pesapal is active for checkout.');
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to save Pesapal credentials.';
        setGatewayError(message);
        throw err;
      }
    });
  };

  const handleSaveGatewayCredentials = async (e: FormEvent) => {
    e.preventDefault();
    await submitGatewayCredentials();
  };

  const handleActivateGateway = async (provider: PaymentGatewayId) => {
    const targetName = gatewayList.find((gateway) => gateway.id === provider)?.name || provider;
    setGatewayNotice(null);
    setGatewayError(null);
    await runAction(`Validating ${targetName} before activation...`, async () => {
      try {
        await activatePaymentGateway(provider);
        await refreshGatewayStatus();
        setGatewayNotice(`${targetName} is now the active checkout gateway.`);
      } catch (err) {
        const message = err instanceof Error ? err.message : `Unable to activate ${targetName}.`;
        setGatewayError(message);
        throw err;
      }
    });
  };

  const handleDisconnectGatewayCredentials = async (provider: PaymentGatewayId) => {
    const targetName = gatewayList.find((gateway) => gateway.id === provider)?.name || provider;
    setGatewayNotice(null);
    setGatewayError(null);
    await runAction(`Disconnecting ${targetName} credentials...`, async () => {
      try {
        await disconnectPaymentGatewayCredentials(provider);
        await refreshGatewayStatus();
        setGatewayCredentialDraft(
          selectedGateway ? buildInitialCredentialDraft(selectedGateway) : { mode: 'live' }
        );
        setGatewayNotice(
          `${targetName} credentials were removed from the server vault and Firestore.`
        );
      } catch (err) {
        const message =
          err instanceof Error ? err.message : `Unable to disconnect ${targetName}.`;
        setGatewayError(message);
        throw err;
      }
    });
  };

  const navItems: { id: AdminSection; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'catalog', label: 'Catalog', icon: Film },
    { id: 'ads-featured', label: 'Ads & Featured', icon: Megaphone },
    { id: 'storage', label: 'Storage', icon: HardDrive },
    { id: 'users', label: 'Users', icon: Users },
    { id: 'viewers', label: 'Viewers', icon: Eye },
    { id: 'live-tv-phones', label: 'Live Tv Phones', icon: Phone },
    { id: 'agents', label: 'Agents', icon: UserCheck },
    { id: 'referrals', label: 'Referrals', icon: Gift },
    { id: 'payments', label: 'Payments', icon: CreditCard },
    { id: 'pricing', label: 'Pricing', icon: Banknote },
    { id: 'site-editor', label: 'Site Editor', icon: Palette },
    { id: 'navigation', label: 'Navigation', icon: Compass },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const sectionDescriptions: Record<AdminSection, string> = {
    overview: 'A live snapshot of your catalog, members, viewers, and Uganda pass sales.',
    catalog: 'Publish and maintain the films and series available to your audience.',
    'ads-featured': 'Add promotional banner ads, customize the Welcome splash, and curate Featured Hero slides.',
    storage: 'Manage video and poster files across your connected storage providers.',
    users: 'Review member access, account roles, and subscription passes.',
    viewers: 'See live viewers right now, what they are watching, top titles, and daily activity.',
    'live-tv-phones': 'View phone numbers submitted by viewers before watching Live Tv.',
    agents: 'Review saved agent registrations, contact details, and approval status.',
    referrals: 'Review verified referral counts and manage 5,000 UGX Mobile Money payout requests.',
    payments: 'Monitor pass records and manage subscription access.',
    pricing: 'Set the UGX prices used across checkout and admin-granted passes.',
    'site-editor': 'Edit site branding, colors, hero, welcome banner, footer contacts, and agent page copy.',
    navigation: 'Add, rename, choose icons, reorder, or delete bottom navigation buttons.',
    settings: 'Configure payment services and secure provider credentials.',
  };

  const brandSiteName = siteAppearance.branding?.siteName || 'Wanluomovies';
  const brandAdminSubtitle = siteAppearance.branding?.adminSubtitle || 'Admin Console';
  const brandLogoUrl = siteAppearance.branding?.logoUrl || BRAND_LOGO_SOURCE;
  const brandLogoFallbackUrl = siteAppearance.branding?.logoFallbackUrl || BRAND_LOGO_FALLBACK;

  const activeAuthUser = auth.currentUser;
  const providerIds = new Set(
    (activeAuthUser?.providerData || []).map((entry) => entry?.providerId).filter(Boolean)
  );
  const hasGoogleProvider = providerIds.has('google.com');
  const hasPasswordProvider = providerIds.has('password') && Boolean(activeAuthUser?.email);

  const handleUnlockWithGoogle = async () => {
    const current = auth.currentUser;
    if (!current) {
      setUnlockError('Your session expired. Exit Admin and log in again.');
      return;
    }
    setUnlockError(null);
    setIsUnlocking(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await reauthenticateWithPopup(current, provider);
      if (cred.user.uid !== adminUid) {
        setUnlockError('Re-authenticated Google account does not match the signed-in admin.');
        return;
      }
      await cred.user.getIdToken(true);
      lastAdminActivityRef.current = Date.now();
      setIdleCountdownSec(null);
      setIsAdminLocked(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to verify Google account.';
      setUnlockError(msg);
    } finally {
      setIsUnlocking(false);
    }
  };

  const handleUnlockWithPassword = async (e: FormEvent) => {
    e.preventDefault();
    const current = auth.currentUser;
    if (!current || !current.email) {
      setUnlockError('Your session expired. Exit Admin and log in again.');
      return;
    }
    if (!unlockPassword) {
      setUnlockError('Enter your admin account password to unlock.');
      return;
    }
    setUnlockError(null);
    setIsUnlocking(true);
    try {
      const cred = EmailAuthProvider.credential(current.email, unlockPassword);
      const result = await reauthenticateWithCredential(current, cred);
      if (result.user.uid !== adminUid) {
        setUnlockError('Account mismatch. Please sign in as the authorized admin.');
        return;
      }
      await result.user.getIdToken(true);
      setUnlockPassword('');
      lastAdminActivityRef.current = Date.now();
      setIdleCountdownSec(null);
      setIsAdminLocked(false);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        setUnlockError('Incorrect password. Please try again.');
      } else if (code === 'auth/too-many-requests') {
        setUnlockError('Too many failed unlock attempts. Wait a moment and try again.');
      } else {
        setUnlockError(err instanceof Error ? err.message : 'Unable to verify password.');
      }
    } finally {
      setIsUnlocking(false);
    }
  };

  if (isAdminLocked) {
    return (
      <div
        className="fixed inset-0 z-50 h-dvh w-full bg-[#1a110b]/95 backdrop-blur-md text-white flex items-center justify-center p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-lock-title"
      >
        <div className="w-full max-w-md rounded-3xl bg-[#24170f] border border-white/15 shadow-2xl p-6 sm:p-7 space-y-5">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#fb923c]/15 border border-[#fdba74]/40 text-[#fdba74] flex items-center justify-center shrink-0">
              <Lock className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#fdba74]">
                Admin Security Lock
              </p>
              <h2 id="admin-lock-title" className="font-display text-xl font-bold text-white mt-0.5">
                Admin Tools Locked
              </h2>
              <p className="text-xs text-[#9aa5ba] mt-1 leading-relaxed">
                {lockReason === 'idle'
                  ? 'Locked automatically after 5 minutes of inactivity. Re-verify your admin account to continue.'
                  : 'Admin tools were locked manually and unsaved credential fields were cleared.'}
              </p>
            </div>
          </div>

          <div className="px-3.5 py-2.5 rounded-xl bg-[#0b1018] border border-[#4a311f] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] text-[#6d778a]">Protected session</p>
              <p className="text-xs font-medium text-white truncate">{adminEmail || 'Administrator'}</p>
            </div>
            <Shield className="w-4 h-4 text-[#fdba74] shrink-0" />
          </div>

          {unlockError && (
            <div className="p-3 rounded-xl bg-[#2a151b] border border-[#ef4444]/40 text-xs text-[#fca5a5]">
              {unlockError}
            </div>
          )}

          {hasPasswordProvider && (
            <form onSubmit={handleUnlockWithPassword} className="space-y-3">
              <div className="space-y-1.5">
                <label htmlFor="admin-unlock-password" className="block text-xs font-medium text-[#cbd5e1]">
                  Admin Password
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#6d778a] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="admin-unlock-password"
                    type="password"
                    autoFocus
                    autoComplete="current-password"
                    value={unlockPassword}
                    onChange={(e) => setUnlockPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-[#0b1018] border border-[#5c3d26] text-sm text-white placeholder-[#64748b] focus:outline-none focus:border-[#fdba74]"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={isUnlocking}
                className="w-full h-11 rounded-full bg-[#fb923c] hover:opacity-95 disabled:opacity-60 text-[#1f1308] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all"
              >
                <Unlock className="w-4 h-4" />
                <span>{isUnlocking ? 'Verifying...' : 'Unlock Admin Tools'}</span>
              </button>
            </form>
          )}

          {(hasGoogleProvider || !hasPasswordProvider) && (
            <button
              type="button"
              disabled={isUnlocking}
              onClick={() => void handleUnlockWithGoogle()}
              className={`w-full h-11 rounded-full text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all disabled:opacity-60 ${
                hasPasswordProvider
                  ? 'bg-[#2c1e14] hover:bg-[#3d2a1c] border border-[#6b472d] text-white'
                  : 'bg-[#fb923c] hover:opacity-95 text-[#1f1308]'
              }`}
            >
              <Unlock className="w-4 h-4" />
              <span>{isUnlocking ? 'Verifying...' : 'Verify with Google to Unlock'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="w-full h-10 rounded-full bg-[#151d2b] hover:bg-[#1c2638] border border-[#263147] text-xs font-medium text-[#cbd5e1] inline-flex items-center justify-center gap-2 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Catalog</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 h-dvh w-full bg-[#1a110b] text-white flex flex-col lg:flex-row overflow-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col bg-[#24170f] border-r border-white/10 p-4 justify-between">
        <div className="space-y-6">
          <div className="flex items-center gap-2.5 px-2">
            <img
              src={brandLogoUrl}
              onError={(event) => {
                event.currentTarget.onerror = null;
                event.currentTarget.src = brandLogoFallbackUrl;
              }}
              alt={`${brandSiteName} logo`}
              decoding="async"
              className="h-12 w-12 shrink-0 object-contain mix-blend-screen bg-transparent"
            />
            <div className="min-w-0">
              <p className="font-display text-base font-black tracking-tight truncate">
                {brandSiteName}
              </p>
              <p className="text-[11px] text-[#8b93f8] font-medium">{brandAdminSubtitle}</p>
            </div>
          </div>

          <nav className="space-y-1" aria-label="Admin sections">
            {navItems.map(({ id, label, icon: Icon }) => {
              const active = section === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => selectSection(id)}
                  className={`w-full h-11 px-3 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#fdba74] ${
                    active
                      ? 'bg-[#1c2538] text-white border border-[#2d3b59]'
                      : 'text-[#8e98ad] hover:text-white hover:bg-[#161f2f]'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${active ? 'text-[#fdba74]' : ''}`} />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-3 pt-4 border-t border-[#1e2738]">
          <div className="px-2">
            <p className="text-[11px] text-[#6d778a]">Logged in admin</p>
            <p className="text-xs font-medium text-white truncate mt-0.5">{adminEmail}</p>
          </div>
          <button
            type="button"
            onClick={() => lockAdminTools('manual')}
            className="w-full h-10 px-3 rounded-xl bg-[#201914] hover:bg-[#2a2018] border border-[#fdba74]/35 text-xs font-medium text-[#fdba74] flex items-center justify-center gap-2 transition-colors"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Lock Admin Tools</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-full h-10 px-3 rounded-xl bg-[#2c1e14] hover:bg-[#3d2a1c] border border-[#6b472d] text-xs font-medium text-white flex items-center justify-center gap-2 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Catalog</span>
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Bar */}
        <header className="h-[56px] shrink-0 bg-[#24170f] border-b border-white/10 px-4 sm:px-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2 min-w-0 text-sm">
              <span className="text-[#6d778a] hidden sm:inline">{brandSiteName}</span>
              <span className="text-[#3a465e] hidden sm:inline">/</span>
              <span className="font-semibold text-white truncate capitalize">
                {brandAdminSubtitle} ·{' '}
                {section === 'ads-featured'
                  ? 'Ads & Featured'
                  : section.replace('-', ' ')}
              </span>
            </div>

          <div className="flex items-center gap-2 shrink-0">
            {busyMessage && (
              <span className="text-xs text-[#fdba74] font-medium hidden sm:inline">
                {busyMessage}
              </span>
            )}
            <button
              type="button"
              onClick={openCreateForm}
              className="h-9 px-3.5 rounded-full bg-[#fb923c] text-[#1f1308] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Title</span>
            </button>
            <button
              type="button"
              onClick={() => lockAdminTools('manual')}
              aria-label="Lock admin tools"
              className="lg:hidden h-9 px-3 rounded-full bg-[#201914] border border-[#fdba74]/35 text-xs font-medium text-[#fdba74] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Lock</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="lg:hidden h-9 px-3 rounded-full bg-[#2c1e14] border border-[#6b472d] text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Exit</span>
            </button>
          </div>
        </header>

        {/* Mobile Section Switcher */}
        <nav className="lg:hidden flex overflow-x-auto bg-[#24170f] border-b border-white/10 shrink-0" aria-label="Admin sections">
          {navItems.map(({ id, label, icon: Icon }) => {
            const active = section === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => selectSection(id)}
                className={`flex-none min-w-[76px] px-3 min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#fdba74] ${
                  active
                    ? 'border-[#fdba74] text-white bg-[#172030]'
                    : 'border-transparent text-[#7c869a]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
          <div className="flex flex-col gap-1 border-b border-[#1e2738] pb-5 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
            <div>
              <p className="text-[11px] font-semibold tracking-[0.08em] text-[#fdba74]">
                {brandSiteName} · Admin
              </p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-white capitalize sm:text-3xl">
                {section === 'site-editor'
                  ? 'Site Editor'
                  : section === 'ads-featured'
                  ? 'Ads & Featured'
                  : section}
              </h1>
            </div>
            <p className="max-w-xl text-sm leading-relaxed text-[#9aa5ba]">
              {sectionDescriptions[section]}
            </p>
          </div>

          {idleCountdownSec !== null && (
            <div className="p-3.5 rounded-xl bg-[#241b12] border border-[#fdba74]/45 text-xs text-[#fed7aa] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#fdba74] shrink-0" />
                <span>
                  Admin tools will auto-lock in <strong className="tabular-nums text-white">{idleCountdownSec}s</strong> due to inactivity.
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  lastAdminActivityRef.current = Date.now();
                  setIdleCountdownSec(null);
                }}
                className="h-8 px-3 rounded-full bg-[#fb923c] hover:bg-[#fdba74] text-[#1f1308] text-xs font-semibold whitespace-nowrap shrink-0"
              >
                Keep Unlocked
              </button>
            </div>
          )}

          {(errorBanner || syncError) && (
            <div className="p-3.5 rounded-xl bg-[#2a151b] border border-[#ef4444]/40 text-xs text-[#fca5a5] flex items-center justify-between gap-3">
              <span>{errorBanner || syncError}</span>
              {errorBanner && (
                <button
                  type="button"
                  onClick={() => setErrorBanner(null)}
                  className="text-white/70 hover:text-white"
                  aria-label="Dismiss error"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          {!isCatalogSeeded && (
            <div className="p-4 rounded-xl bg-[#2c1e14] border border-[#fdba74]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-white">
                  Your catalog is ready for its first title
                </p>
                <p className="text-xs text-[#9aa5ba] mt-0.5">
                  There is no bundled demo catalog. Add a title to start managing films and series.
                </p>
              </div>
              <button
                type="button"
                onClick={openCreateForm}
                className="h-10 px-4 rounded-full bg-[#fb923c] hover:bg-[#fdba74] text-[#1f1308] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add first title</span>
              </button>
            </div>
          )}

          {/* OVERVIEW SECTION */}
          {section === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div className="p-4 rounded-xl bg-[#332114] border border-[#4a311f]">
                  <p className="text-xs text-[#8e98ad]">Catalog Titles</p>
                  <p className="text-2xl font-bold text-white tabular-nums mt-1">
                    {catalog.length}
                  </p>
                  <p className="text-[11px] text-[#6d778a] mt-1 tabular-nums">
                    {stats.moviesCount} Nigerians · {stats.seriesCount} Action · {stats.shortsCount} shorts · {stats.musicCount} music
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-[#332114] border border-[#4a311f]">
                  <p className="text-xs text-[#8e98ad]">Registered Users</p>
                  <p className="text-2xl font-bold text-white tabular-nums mt-1">
                    {users.length}
                  </p>
                  <p className="text-[11px] text-[#6d778a] mt-1 tabular-nums">
                    {stats.subscribedUsersCount} subscribed
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-[#332114] border border-[#4a311f]">
                  <p className="text-xs text-[#8e98ad]">Active Passes</p>
                  <p className="text-2xl font-bold text-[#34d399] tabular-nums mt-1">
                    {stats.activeSubsCount}
                  </p>
                  <p className="text-[11px] text-[#6d778a] mt-1 tabular-nums">
                    {subscriptions.length} total records
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-[#332114] border border-[#4a311f]">
                  <p className="text-xs text-[#8e98ad]">Total UGX Revenue</p>
                  <p className="text-2xl font-bold text-[#fdba74] tabular-nums mt-1">
                    {stats.totalRevenueUgx.toLocaleString()} UGX
                  </p>
                  <p className="text-[11px] text-[#6d778a] mt-1">Uganda pass ledger</p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4">
                <div className="p-4 rounded-xl bg-[#332114] border border-[#4a311f] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-[#8e98ad] flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#34d399] animate-pulse" />
                      Live Viewers Now
                    </p>
                    <p className="text-xl font-bold text-[#34d399] tabular-nums mt-0.5">
                      {viewerStatsState.stats?.liveCount ?? 0}{' '}
                      <span className="text-xs font-medium text-[#fdba74]">
                        ({viewerStatsState.stats?.liveWatchingCount ?? 0} watching)
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => selectSection('viewers')}
                    className="h-9 px-4 rounded-full bg-[#2c1e14] hover:bg-[#3d2a1c] border border-[#6b472d] text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5 text-[#34d399]" />
                    <span>See Viewers</span>
                  </button>
                </div>

                <div className="p-4 rounded-xl bg-[#332114] border border-[#4a311f] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-[#8e98ad]">Saved Agent Registrations</p>
                    <p className="text-xl font-bold text-white tabular-nums mt-0.5">
                      {agentRegistrations.length}{' '}
                      <span className="text-xs font-medium text-[#fdba74]">
                        ({pendingAgentsCount} pending)
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => selectSection('agents')}
                    className="h-9 px-4 rounded-full bg-[#2c1e14] hover:bg-[#3d2a1c] border border-[#6b472d] text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto transition-colors"
                  >
                    <UserCheck className="w-3.5 h-3.5 text-[#fdba74]" />
                    <span>View Agents</span>
                  </button>
                </div>

                <div className="p-4 rounded-xl bg-[#332114] border border-[#4a311f] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-[#8e98ad]">Ads &amp; Featured Hero</p>
                    <p className="text-xl font-bold text-white tabular-nums mt-0.5">
                      {(siteAppearance.promoAds ?? []).filter((a) => a.active).length} active ads ·{' '}
                      <span className="text-xs font-medium text-[#fdba74]">
                        {(siteAppearance.featuredSlides ?? []).filter((s) => s.active).length +
                          (siteAppearance.homeSections?.featuredCatalogIds?.length ?? 0)}{' '}
                        featured
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => selectSection('ads-featured')}
                    className="h-9 px-4 rounded-full bg-[#2c1e14] hover:bg-[#3d2a1c] border border-[#6b472d] text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto transition-colors"
                  >
                    <Megaphone className="w-3.5 h-3.5 text-[#fdba74]" />
                    <span>Manage Ads &amp; Featured</span>
                  </button>
                </div>
              </div>

              {/* Tier Breakdown Grid */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-white">
                    Uganda Pass Plan Breakdown
                  </h2>
                  <button
                    type="button"
                    onClick={openCreateForm}
                    className="text-xs font-medium text-[#8b93f8] hover:text-white transition-colors"
                  >
                    Add a title
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {tierBreakdown.map((tier) => (
                    <div key={tier.id} className="p-4 rounded-xl bg-[#332114] border border-[#4a311f] space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-white uppercase tracking-wider">{tier.label}</span>
                        <span className="text-sm font-extrabold text-[#fdba74] tabular-nums">
                          {tier.price > 0 ? `${tier.price.toLocaleString()} UGX` : 'Variable'}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#4a311f] text-center">
                        <div className="bg-[#291a0f] p-2 rounded-lg">
                          <p className="text-[10px] text-[#7c869a]">Active</p>
                          <p className="text-xs font-bold text-[#34d399] tabular-nums mt-0.5">{tier.activeCount}</p>
                        </div>
                        <div className="bg-[#291a0f] p-2 rounded-lg">
                          <p className="text-[10px] text-[#7c869a]">Sales</p>
                          <p className="text-xs font-bold text-white tabular-nums mt-0.5">{tier.count}</p>
                        </div>
                        <div className="bg-[#291a0f] p-2 rounded-lg">
                          <p className="text-[10px] text-[#7c869a]">Revenue</p>
                          <p className="text-xs font-bold text-[#34d399] tabular-nums mt-0.5">{tier.revenue.toLocaleString()}</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <AdminDiagnosticsPanel
                adminUid={adminUid}
                catalog={catalog}
                users={users}
                subscriptions={subscriptions}
                storageAssets={mergedStorageAssets}
                siteAppearance={siteAppearance}
                pricingPlans={pricingPlans}
                onSaveSiteAppearance={onSaveSiteAppearance}
                onRefreshCatalog={onRefreshCatalog}
                onJumpToCatalogBroken={() => {
                  setCatalogHealthFilter('broken');
                  setCatalogTypeFilter('all');
                  setCatalogSearch('');
                  selectSection('catalog');
                }}
                onJumpToStorage={() => selectSection('storage')}
                onRunAction={runAction}
              />
            </div>
          )}

          {/* CATALOG MANAGEMENT SECTION */}
          {section === 'catalog' && (
            <div className="space-y-4">
              <DriveMp4BatchConverter
                catalog={catalog}
                onRefreshCatalog={onRefreshCatalog}
                compact
              />
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-sm">
                  <Search className="w-4 h-4 text-[#6d778a] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder="Filter titles or genres..."
                    className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#332114] border border-[#222d40] text-xs text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74]"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(siteAppearance.dismissedDefaultCatalogIds?.length ?? 0) > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        runAction('Restoring hidden default titles...', () =>
                          onSaveSiteAppearance({
                            ...siteAppearance,
                            dismissedDefaultCatalogIds: [],
                          })
                        )
                      }
                      className="h-9 px-3 rounded-xl border border-[#6b472d] bg-[#2c1e14] hover:bg-[#3d2a1c] text-xs font-medium text-[#fdba74] inline-flex items-center gap-1.5 transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>
                        Restore Hidden Defaults ({siteAppearance.dismissedDefaultCatalogIds?.length})
                      </span>
                    </button>
                  )}
                  <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#332114] border border-[#4a311f] self-start">
                    {(['all', 'movie', 'series', 'short', 'music'] as const).map((typeOpt) => (
                      <button
                        key={typeOpt}
                        type="button"
                        onClick={() => setCatalogTypeFilter(typeOpt)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors ${
                          catalogTypeFilter === typeOpt
                            ? 'bg-[#1f385c] text-white'
                            : 'text-[#8e98ad] hover:text-white'
                        }`}
                      >
                        {typeOpt === 'all'
                          ? 'All'
                          : typeOpt === 'movie'
                          ? 'Nigerians'
                          : typeOpt === 'series'
                          ? 'Action'
                          : typeOpt === 'short'
                          ? 'Shorts'
                          : 'Music'}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1 p-1 rounded-xl bg-[#332114] border border-[#4a311f] self-start">
                    {(
                      [
                        { id: 'all', label: 'All Status' },
                        { id: 'broken', label: 'Needs Fix' },
                        { id: 'agent-exclusive', label: 'Agent 3d' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setCatalogHealthFilter(opt.id)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                          catalogHealthFilter === opt.id
                            ? opt.id === 'broken'
                              ? 'bg-[#3a1f26] text-[#fca5a5]'
                              : 'bg-[#1f385c] text-white'
                            : 'text-[#8e98ad] hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-[#332114] border border-[#4a311f] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#291a0f] text-[#7c869a] border-b border-[#4a311f]">
                      <tr>
                        <th className="py-2.5 px-4 font-medium">Title</th>
                        <th className="py-2.5 px-4 font-medium">Type</th>
                        <th className="py-2.5 px-4 font-medium">Genre</th>
                        <th className="py-2.5 px-4 font-medium text-right">Year</th>
                        <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1c2536]">
                      {filteredCatalog.map((item) => (
                        <tr key={item.id} className="hover:bg-[#172030]/60">
                          <td className="py-2.5 px-4">
                            <div className="flex items-center gap-3">
                              <ResilientPosterImage
                                src={item.poster}
                                alt={item.title}
                                className="w-8 h-12 rounded object-cover bg-[#291a0f] shrink-0"
                                fallback={
                                  <div className="w-8 h-12 rounded bg-[#291a0f] border border-[#222d40] flex items-center justify-center shrink-0">
                                    <Film className="w-3.5 h-3.5 text-[#6d778a]" />
                                  </div>
                                }
                              />
                              <div className="min-w-0">
                                <p className="font-semibold text-white truncate max-w-[180px] sm:max-w-xs">
                                  {item.title}
                                </p>
                                <p className="text-[11px] text-[#6d778a] tabular-nums flex flex-wrap items-center gap-1.5">
                                  <span>{getDisplayDuration(item, resolvedDurations) || item.year}</span>
                                  {typeof item.agentExclusiveUntilMs === 'number' &&
                                  item.agentExclusiveUntilMs > Date.now() && (
                                    <span className="text-[#fdba74] font-medium">
                                      · Agent 3d Exclusive
                                    </span>
                                  )}
                                  {isCatalogItemBroken(item) && (
                                    <span className="inline-flex items-center gap-1 text-[#fca5a5] font-medium">
                                      <AlertTriangle className="w-3 h-3" />
                                      <span>Needs media/poster</span>
                                    </span>
                                  )}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-4 capitalize text-[#b7c0d1]">{item.type}</td>
                          <td className="py-2.5 px-4 text-[#b7c0d1]">{item.genre}</td>
                          <td className="py-2.5 px-4 text-right tabular-nums text-[#8e98ad]">
                            {item.year}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {typeof item.agentExclusiveUntilMs === 'number' &&
                                item.agentExclusiveUntilMs > Date.now() && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void runAction(`Releasing ${item.title} to Home...`, async () => {
                                        await upsertCatalogItem(
                                          {
                                            ...item,
                                            clearAgentExclusive: true,
                                            agentExclusiveUntilMs: undefined,
                                            agentAutoTargets: undefined,
                                          },
                                          true
                                        );
                                        await onRefreshCatalog?.();
                                      })
                                    }
                                    title="Release from Agent Exclusive to Home immediately"
                                    className="h-9 px-2.5 rounded-lg bg-[#fb923c]/15 hover:bg-[#3b281b] border border-[#fdba74]/40 text-[#fdba74] text-[11px] font-semibold whitespace-nowrap"
                                  >
                                    Release
                                  </button>
                                )}
                              {item.type !== 'music' && (() => {
                                const featuredIds = siteAppearance.homeSections?.featuredCatalogIds ?? [];
                                const isPinned = featuredIds.includes(item.id);
                                return (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextIds = isPinned
                                        ? featuredIds.filter((id) => id !== item.id)
                                        : [...featuredIds, item.id].slice(0, 20);
                                      void runAction(
                                        isPinned ? 'Removing from Hero...' : 'Pinning to Hero...',
                                        () =>
                                          onSaveSiteAppearance({
                                            ...siteAppearance,
                                            homeSections: {
                                              ...siteAppearance.homeSections,
                                              featuredCatalogIds: nextIds,
                                            },
                                          })
                                      );
                                    }}
                                    title={isPinned ? 'Unpin from Hero carousel' : 'Pin to Hero carousel'}
                                    aria-label={isPinned ? `Unpin ${item.title} from Hero` : `Pin ${item.title} to Hero`}
                                    className={`h-9 px-2.5 rounded-lg inline-flex items-center gap-1 transition-colors ${
                                      isPinned
                                        ? 'bg-[#fb923c]/15 border border-[#fdba74]/50 text-[#fdba74]'
                                        : 'bg-[#3f2919] hover:bg-[#4d321f] text-[#8e98ad] hover:text-white'
                                    }`}
                                  >
                                    <Star className={`w-3.5 h-3.5 ${isPinned ? 'fill-[#fdba74]' : ''}`} />
                                  </button>
                                );
                              })()}
                              <button
                                type="button"
                                onClick={() => openEditForm(item)}
                                aria-label={`Edit ${item.title}`}
                                className="h-9 px-2.5 rounded-lg bg-[#3f2919] hover:bg-[#4d321f] text-white inline-flex items-center gap-1 transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Edit</span>
                              </button>

                              {confirmDeleteId === item.id ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      runAction('Deleting title...', async () => {
                                        await deleteCatalogItem(item.id, adminUid);
                                        await onRefreshCatalog?.();
                                        setConfirmDeleteId(null);
                                      })
                                    }
                                    className="h-9 px-2.5 rounded-lg bg-[#dc2626] hover:bg-[#ef4444] text-white font-semibold"
                                  >
                                    Delete
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    aria-label={`Cancel deleting ${item.title}`}
                                    className="h-9 px-2.5 rounded-lg bg-[#3f2919] hover:bg-[#4d321f] text-[#b7c0d1]"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(item.id)}
                                  aria-label={`Delete ${item.title}`}
                                  className="h-9 px-2.5 rounded-lg bg-[#25171c] hover:bg-[#3a1f26] text-[#fca5a5] inline-flex items-center gap-1 transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {filteredCatalog.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-10 text-center text-[#7c869a]">
                            No catalog titles match your filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* STORAGE FILE MANAGER SECTION */}
          {section === 'storage' && (
            <div className="space-y-5">
              {/* Storage Summary Metrics */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div className="p-4 rounded-xl bg-[#332114] border border-[#4a311f]">
                  <p className="text-xs text-[#8e98ad]">Stored Files</p>
                  <p className="text-2xl font-bold text-white tabular-nums mt-1">
                    {storageSummary.totalFiles}
                  </p>
                  <p className="text-[11px] text-[#6d778a] mt-1">Cloud & local media</p>
                </div>

                <div className="p-4 rounded-xl bg-[#332114] border border-[#4a311f]">
                  <p className="text-xs text-[#8e98ad]">Total Storage Used</p>
                  <p className="text-2xl font-bold text-[#fdba74] tabular-nums mt-1">
                    {formatFileSize(storageSummary.totalBytes)}
                  </p>
                  <p className="text-[11px] text-[#6d778a] mt-1">R2 & Firebase buckets</p>
                </div>

                <div className="p-4 rounded-xl bg-[#332114] border border-[#4a311f]">
                  <p className="text-xs text-[#8e98ad]">Video Files</p>
                  <p className="text-2xl font-bold text-white tabular-nums mt-1">
                    {storageSummary.videosCount}
                  </p>
                  <p className="text-[11px] text-[#6d778a] mt-1">Movies & episodes</p>
                </div>

                <div className="p-4 rounded-xl bg-[#332114] border border-[#4a311f]">
                  <p className="text-xs text-[#8e98ad]">Poster Images</p>
                  <p className="text-2xl font-bold text-[#fdba74] tabular-nums mt-1">
                    {storageSummary.imagesCount}
                  </p>
                  <p className="text-[11px] text-[#6d778a] mt-1">Cover artwork</p>
                </div>
              </div>

              {/* Primary Storage Provider Selector */}
              <div className="p-4 rounded-xl bg-[#332114] border border-[#4a311f] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${
                      r2Status?.configured && uploadBackendChoice !== 'firebase'
                        ? 'bg-[#112432] border-[#fdba74]/40 text-[#fdba74]'
                        : 'bg-[#1a2232] border-[#2c384f] text-[#8e98ad]'
                    }`}
                  >
                    <Cloud className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-white">
                      {uploadBackendChoice === 'firebase'
                        ? 'Firebase Cloud Storage · Selected'
                        : r2Status?.configured
                        ? `Cloudflare R2 Object Storage · ${r2Status.bucket}`
                        : uploadBackendChoice === 'r2'
                        ? 'Cloudflare R2 Object Storage · Not configured'
                        : 'Auto Storage · Firebase & Server Fallback'}
                    </p>
                    <p className="text-[11px] text-[#8e98ad] mt-0.5">
                      {uploadBackendChoice === 'firebase'
                        ? 'Admin uploads save directly to Firebase Cloud Storage.'
                        : r2Status?.configured
                        ? r2Status.hasPublicUrl
                          ? `Serving direct public CDN links via ${r2Status.publicUrl}`
                          : 'Streaming & downloading via signed R2 byte-range proxy (/api/media/r2)'
                        : uploadBackendChoice === 'r2'
                        ? 'Enter Cloudflare R2 credentials in Settings to force R2 uploads, or switch to Auto / Firebase.'
                        : 'Uses Cloudflare R2 automatically once configured in Settings, and falls back to Firebase / server storage now.'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#0d131d] border border-[#4a311f] self-start shrink-0">
                  {(
                    [
                      { id: 'r2', label: 'Cloudflare R2' },
                      {
                        id: 'auto',
                        label: r2Status?.configured ? 'Auto (R2)' : 'Auto',
                      },
                      { id: 'firebase', label: 'Firebase' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setUploadBackendChoice(opt.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        uploadBackendChoice === opt.id
                          ? 'bg-[#1f385c] text-white'
                          : 'text-[#8e98ad] hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {storageFallbackNotice && (
                <div className="p-3.5 rounded-xl bg-[#241c13] border border-[#fdba74]/40 text-xs text-[#fde68a] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <span>{storageFallbackNotice}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={`https://console.firebase.google.com/project/${import.meta.env.VITE_FIREBASE_PROJECT_ID || firebaseConfig.projectId}/storage`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-8 px-3 rounded-lg bg-[#fb923c] text-[#1f1308] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <span>Open Storage Console</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => setStorageFallbackNotice(null)}
                      aria-label="Dismiss notice"
                      className="text-white/70 hover:text-white p-1"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* Upload & Filter Controls */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="h-10 px-4 rounded-full bg-[#fb923c] hover:bg-[#fdba74] text-[#1f1308] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
                    <Upload className="w-3.5 h-3.5" />
                    <span>
                      {uploadStatus?.target === 'storage-video'
                        ? `Uploading Video ${uploadStatus.percent}%`
                        : 'Upload Video'}
                    </span>
                    <input
                      type="file"
                      accept="video/mp4,video/webm,video/quicktime,video/ogg,video/mpeg,.m4v,.mpg,.mpeg"
                      className="sr-only"
                      disabled={Boolean(uploadStatus)}
                      onChange={(e) =>
                        void handleFileUpload(e, 'video', 'storage-video', () => undefined)
                      }
                    />
                  </label>

                  <label className="h-10 px-4 rounded-full bg-[#3f2919] hover:bg-[#4d321f] border border-[#2c3a54] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
                    <ImageIcon className="w-3.5 h-3.5 text-[#fdba74]" />
                    <span>
                      {uploadStatus?.target === 'storage-poster'
                        ? `Uploading Poster ${uploadStatus.percent}%`
                        : 'Upload Poster'}
                    </span>
                    <input
                      type="file"
                      accept="image/*,.jpg,.jpeg,.png,.webp,.jfif,.gif,.avif,.bmp,.ico,.svg,.tif,.tiff,.heic,.heif,.apng,.jp2"
                      className="sr-only"
                      disabled={Boolean(uploadStatus)}
                      onChange={(e) =>
                        void handleFileUpload(e, 'image', 'storage-poster', () => undefined)
                      }
                    />
                  </label>

                  <label className="h-10 px-4 rounded-full bg-[#3f2919] hover:bg-[#4d321f] border border-[#2c3a54] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
                    <Music className="w-3.5 h-3.5 text-[#fdba74]" />
                    <span>
                      {uploadStatus?.target === 'storage-audio'
                        ? `Uploading Audio ${uploadStatus.percent}%`
                        : 'Upload Audio'}
                    </span>
                    <input
                      type="file"
                      accept=".mp3,.wav,.aac,.m4a,.ogg,.flac,audio/*"
                      className="sr-only"
                      disabled={Boolean(uploadStatus)}
                      onChange={(e) =>
                        void handleFileUpload(e, 'audio', 'storage-audio', () => undefined)
                      }
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => void refreshStorageDiscovery()}
                    disabled={isRefreshingStorage}
                    className="h-10 px-3.5 rounded-full bg-[#332114] hover:bg-[#3f2919] border border-[#242f42] text-xs font-medium text-[#b7c0d1] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isRefreshingStorage ? 'animate-spin text-[#fdba74]' : ''}`}
                    />
                    <span>Refresh</span>
                  </button>

                  {mergedStorageAssets.some((a) => !a.isIndexed) && (
                    <button
                      type="button"
                      onClick={() =>
                        void runAction('Indexing missing storage files...', async () => {
                          await adminIndexStorageAssets(mergedStorageAssets, adminUid);
                        })
                      }
                      className="h-10 px-3.5 rounded-full bg-[#162721] hover:bg-[#1d342b] border border-[#2a5440] text-xs font-semibold text-[#a7f3d0] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Database className="w-3.5 h-3.5" />
                      <span>
                        Index Missing ({mergedStorageAssets.filter((a) => !a.isIndexed).length})
                      </span>
                    </button>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                  <div className="relative flex-1 sm:w-60">
                    <Search className="w-4 h-4 text-[#6d778a] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={storageSearch}
                      onChange={(e) => setStorageSearch(e.target.value)}
                      placeholder="Search stored files..."
                      className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#332114] border border-[#222d40] text-xs text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74]"
                    />
                  </div>

                  <div className="flex items-center gap-1 p-1 rounded-xl bg-[#332114] border border-[#4a311f] self-start">
                    {(['all', 'video', 'audio', 'image'] as const).map((kindOpt) => (
                      <button
                        key={kindOpt}
                        type="button"
                        onClick={() => setStorageKindFilter(kindOpt)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors ${
                          storageKindFilter === kindOpt
                            ? 'bg-[#1f385c] text-white'
                            : 'text-[#8e98ad] hover:text-white'
                        }`}
                      >
                        {kindOpt === 'all'
                          ? 'All'
                          : kindOpt === 'video'
                          ? 'Videos'
                          : kindOpt === 'audio'
                          ? 'Audio'
                          : 'Posters'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {uploadStatus && (
                <div className="p-3.5 rounded-xl bg-[#332114] border border-[#26334a] space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-white">
                      {uploadBackendChoice === 'r2' ||
                      (uploadBackendChoice === 'auto' && r2Status?.configured)
                        ? 'Uploading media to Cloudflare R2 Object Storage...'
                        : uploadBackendChoice === 'firebase'
                        ? 'Uploading media to Firebase Cloud Storage...'
                        : 'Uploading media (Auto storage)...'}
                    </span>
                    <span className="tabular-nums font-semibold text-[#fdba74]">
                      {uploadStatus.percent}%
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[#0d131d] overflow-hidden">
                    <div
                      className="h-full bg-[#fb923c] transition-all duration-150"
                      style={{ width: `${uploadStatus.percent}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Stored Files List */}
              <div className="rounded-xl bg-[#332114] border border-[#4a311f] divide-y divide-[#1c2536] overflow-hidden">
                {filteredStorageAssets.map((asset) => {
                  const isCopied = copiedAssetId === asset.id;
                  const isConfirmingDelete = confirmDeleteAssetId === asset.id;

                  return (
                    <div
                      key={`${asset.provider}-${asset.path}-${asset.id}`}
                      className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#172030]/60 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {asset.kind === 'image' ? (
                          <ResilientPosterImage
                            src={asset.url}
                            alt={asset.name}
                            className="w-11 h-14 rounded-lg object-cover bg-[#0d131d] border border-[#222d40] shrink-0"
                            fallback={
                              <div className="w-11 h-14 rounded-lg bg-[#0d131d] border border-[#222d40] flex items-center justify-center shrink-0">
                                <ImageIcon className="w-4 h-4 text-[#6d778a]" />
                              </div>
                            }
                          />
                        ) : asset.kind === 'audio' ? (
                          <div className="w-11 h-14 rounded-lg bg-[#0d131d] border border-[#222d40] flex items-center justify-center shrink-0">
                            <Music className="w-5 h-5 text-[#ef4444]" />
                          </div>
                        ) : (
                          <div className="w-11 h-14 rounded-lg bg-[#0d131d] border border-[#222d40] flex items-center justify-center shrink-0">
                            <Film className="w-5 h-5 text-[#fdba74]" />
                          </div>
                        )}

                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-semibold text-white truncate">
                            {asset.name}
                          </p>
                          <p className="text-[11px] text-[#8e98ad] mt-1 tabular-nums truncate">
                            {formatFileSize(asset.sizeBytes)} · {asset.contentType} ·{' '}
                            <span
                              className={
                                asset.provider === 'r2'
                                  ? 'text-[#fdba74]'
                                  : asset.provider === 'firebase'
                                  ? 'text-[#fdba74]'
                                  : 'text-[#8b93f8]'
                              }
                            >
                              {asset.provider === 'r2'
                                ? 'Cloudflare R2'
                                : asset.provider === 'firebase'
                                ? 'Firebase Cloud'
                                : 'Local Server'}
                            </span>
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {!asset.isIndexed && (
                          <button
                            type="button"
                            onClick={() =>
                              void runAction(`Indexing ${asset.name}...`, async () => {
                                await adminIndexStorageAssets([asset], adminUid);
                              })
                            }
                            className="h-9 px-3 rounded-lg bg-[#162721] hover:bg-[#1d342b] border border-[#2a5440] text-xs font-medium text-[#a7f3d0] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                          >
                            <Database className="w-3.5 h-3.5" />
                            <span>Index File</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleCopyAssetUrl(asset)}
                          className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                            isCopied
                              ? 'bg-[#162721] border-[#2a5440] text-[#a7f3d0]'
                              : 'bg-[#3f2919] hover:bg-[#4d321f] border-[#29364f] text-white'
                          }`}
                        >
                          {isCopied ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy Link</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleUseAssetInTitle(asset)}
                          className="h-9 px-3 rounded-lg bg-[#3f2919] hover:bg-[#4d321f] border border-[#29364f] text-xs font-medium text-[#fdba74] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          <span>Use in Title</span>
                        </button>

                        {isConfirmingDelete ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                runAction(`Deleting ${asset.name}...`, async () => {
                                  await deleteStorageAsset(asset);
                                  setDiscoveredStorage((prev) =>
                                    prev.filter(
                                      (f) => f.id !== asset.id && f.path !== asset.path
                                    )
                                  );
                                  setConfirmDeleteAssetId(null);
                                })
                              }
                              className="h-9 px-3 rounded-lg bg-[#dc2626] hover:bg-[#ef4444] text-white text-xs font-semibold"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteAssetId(null)}
                              aria-label="Cancel delete"
                              className="h-9 w-9 rounded-lg bg-[#3f2919] hover:bg-[#4d321f] text-[#9aa5ba] hover:text-white flex items-center justify-center"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteAssetId(asset.id)}
                            aria-label={`Delete ${asset.name}`}
                            className="h-9 px-2.5 rounded-lg bg-[#25171c] hover:bg-[#3a1f26] text-[#fca5a5] inline-flex items-center gap-1 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}

                {filteredStorageAssets.length === 0 && (
                  <div className="py-12 px-4 text-center space-y-2">
                    <HardDrive className="w-7 h-7 text-[#6d778a] mx-auto" />
                    <p className="text-xs font-medium text-[#b7c0d1]">
                      No media files in storage yet.
                    </p>
                    <p className="text-[11px] text-[#7c869a]">
                      Upload movies, audio, or poster images above to store them in Cloudflare R2 or Firebase Cloud Storage.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* USERS & RBAC SECTION */}
          {section === 'users' && (
            <div className="space-y-4">
              <div className="relative max-w-sm">
                <Search className="w-4 h-4 text-[#6d778a] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search users by name or email..."
                  className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#332114] border border-[#222d40] text-xs text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74]"
                />
              </div>

              <div className="rounded-xl bg-[#332114] border border-[#4a311f] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#291a0f] text-[#7c869a] border-b border-[#4a311f]">
                      <tr>
                        <th className="py-2.5 px-4 font-medium">User</th>
                        <th className="py-2.5 px-4 font-medium">Role</th>
                        <th className="py-2.5 px-4 font-medium">Pass Status</th>
                        <th className="py-2.5 px-4 font-medium text-right">Grant Pass</th>
                        <th className="py-2.5 px-4 font-medium text-right">Access</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1c2536]">
                      {filteredUsers.map((u) => {
                        const isRootAdmin = BOOTSTRAPPED_ADMIN_EMAILS.includes(
      u.email.trim().toLowerCase() as (typeof BOOTSTRAPPED_ADMIN_EMAILS)[number]
    );
                        return (
                          <tr key={u.uid} className="hover:bg-[#172030]/60">
                            <td className="py-3 px-4">
                              {editingUserUid === u.uid ? (
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="text"
                                    maxLength={80}
                                    aria-label={`Display name for ${u.email}`}
                                    value={editingUserNameDraft}
                                    onChange={(e) => setEditingUserNameDraft(e.target.value)}
                                    className="h-8 w-40 rounded-lg border border-[#fdba74] bg-[#291a0f] px-2 text-xs text-white outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      runAction(`Renaming ${u.email}...`, async () => {
                                        await adminUpdateUserDisplayName(u, editingUserNameDraft);
                                        setEditingUserUid(null);
                                      })
                                    }
                                    aria-label="Save user name"
                                    className="h-8 px-2 rounded-lg bg-[#162721] text-[#a7f3d0] hover:bg-[#1e372e]"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingUserUid(null)}
                                    aria-label="Cancel renaming user"
                                    className="h-8 px-2 rounded-lg bg-[#3f2919] text-[#9aa5ba] hover:text-white"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-center gap-1.5">
                                  <p className="font-semibold text-white">{u.displayName}</p>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingUserUid(u.uid);
                                      setEditingUserNameDraft(u.displayName);
                                    }}
                                    title="Edit display name"
                                    aria-label={`Edit name for ${u.displayName}`}
                                    className="p-1 rounded text-[#7c869a] hover:text-white hover:bg-[#4a311f]"
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                              <p className="text-[11px] text-[#7c869a]">{u.email}</p>
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className={`font-medium ${
                                  u.role === 'admin' ? 'text-[#fdba74]' : 'text-[#b7c0d1]'
                                }`}
                              >
                                {u.role === 'admin' ? 'Admin' : 'Member'}
                              </span>
                            </td>
                            <td className="py-3 px-4">
                              {u.role === 'admin' ? (
                                <span className="text-[#a7f3d0] font-medium">
                                  Free (Admin)
                                </span>
                              ) : (
                                <div className="space-y-1">
                                  {u.isSubscribed ? (
                                    <span className="block text-[#a7f3d0] font-medium tabular-nums">
                                      {u.activePlanLabel || 'Active Pass'}
                                      {typeof u.passExpiresAtMs === 'number' && u.passExpiresAtMs > Date.now()
                                        ? ` · until ${new Date(u.passExpiresAtMs).toLocaleDateString()}`
                                        : ''}
                                    </span>
                                  ) : (
                                    <span className="block text-[#6d778a]">No watch pass</span>
                                  )}
                                  {Array.isArray(u.unlockedMovies) && u.unlockedMovies.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-[11px] text-[#9aa5ba] tabular-nums">
                                        {u.unlockedMovies.length} unlocked movie{u.unlockedMovies.length > 1 ? 's' : ''}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          runAction(`Clearing ${u.displayName}'s unlocked movies...`, () =>
                                            adminClearUserUnlockedMovies(u)
                                          )
                                        }
                                        className="text-[10px] font-medium text-[#fca5a5] hover:underline"
                                      >
                                        Clear Unlocked
                                      </button>
                                    </div>
                                  )}
                                  {typeof u.musicUploadExpiresAtMs === 'number' &&
                                    u.musicUploadExpiresAtMs > Date.now() && (
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-[11px] text-[#fdba74] font-medium tabular-nums">
                                          Music Upload · until {new Date(u.musicUploadExpiresAtMs).toLocaleDateString()}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            runAction(`Revoking ${u.displayName}'s music pass...`, () =>
                                              adminRevokeUserMusicUploadPass(u)
                                            )
                                          }
                                          className="text-[10px] font-medium text-[#fca5a5] hover:underline"
                                        >
                                          Revoke Music
                                        </button>
                                      </div>
                                    )}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right">
                              {u.role === 'admin' ? (
                                <span className="text-[11px] text-[#a7f3d0] font-medium">
                                  All Free · No Pass Needed
                                </span>
                              ) : (
                                (() => {
                                  const hasActiveListedPlan = Boolean(
                                    u.isSubscribed &&
                                      u.activePlanId !== 'none' &&
                                      pricingPlans.some((p) => p.id === u.activePlanId)
                                  );
                                  const hasUnlistedActivePlan = Boolean(
                                    u.isSubscribed &&
                                      u.activePlanId &&
                                      u.activePlanId !== 'none' &&
                                      !hasActiveListedPlan
                                  );
                                  const selectValue =
                                    u.isSubscribed && u.activePlanId && u.activePlanId !== 'none'
                                      ? u.activePlanId
                                      : 'none';
                                  const selectableMovies = catalog.filter(
                                    (c) => c.type !== 'music' && c.type !== 'live-tv'
                                  );
                                  return (
                                    <select
                                      aria-label={`Set Uganda pass for ${u.email}`}
                                      value={selectValue}
                                      onChange={(e) => {
                                        const nextPlan = e.target.value as UgandaPlanId | 'none';
                                        const matchedPlan = pricingPlans.find((p) => p.id === nextPlan);
                                        if (matchedPlan?.accessType === 'per-movie') {
                                          const defaultMovie = selectableMovies[0];
                                          if (!defaultMovie) {
                                            setErrorBanner(
                                              'Add a movie or series in Catalog before granting a Per Movie pass.'
                                            );
                                            return;
                                          }
                                          setPerMovieSelectedId(defaultMovie.id);
                                          setPerMovieGrantTarget({ user: u, plan: matchedPlan });
                                          return;
                                        }
                                        return runAction(`Updating ${u.displayName}'s pass...`, () =>
                                          adminGrantUserPass(
                                            u,
                                            nextPlan,
                                            matchedPlan ?? prices,
                                            {
                                              ...(matchedPlan ? { plan: matchedPlan } : {}),
                                              pricingPlans,
                                            }
                                          )
                                        );
                                      }}
                                      className="h-9 px-2.5 rounded-lg bg-[#291a0f] border border-[#6b472d] text-xs text-white tabular-nums focus:outline-none focus:border-[#fdba74]"
                                    >
                                      <option value="none">No Pass (Locked)</option>
                                      {hasUnlistedActivePlan && (
                                        <option value={u.activePlanId}>
                                          {u.activePlanLabel || u.activePlanId} (Current)
                                        </option>
                                      )}
                                      {pricingPlans.map((plan) => (
                                        <option key={plan.id} value={plan.id}>
                                          {plan.label} ({plan.priceUgx.toLocaleString()} UGX)
                                        </option>
                                      ))}
                                    </select>
                                  );
                                })()
                              )}
                            </td>
                            <td className="py-3 px-4 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setEditingUserModalTarget(u)}
                                  className="h-9 px-2.5 rounded-lg bg-[#3f2919] hover:bg-[#4d321f] border border-[#2c3a54] text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors"
                                  title="Edit full user profile, pass expiry, unlocked movies, or role"
                                >
                                  <Pencil className="w-3.5 h-3.5 text-[#fdba74]" />
                                  <span>Edit / Fix</span>
                                </button>
                                {isRootAdmin ? (
                                  <span className="text-[11px] text-[#7c869a] px-1">Owner</span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      runAction('Updating role...', () =>
                                        adminSetUserRole(
                                          u,
                                          u.role === 'admin' ? 'user' : 'admin',
                                          adminUid
                                        )
                                      )
                                    }
                                    className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                                      u.role === 'admin'
                                        ? 'bg-[#25171c] border-[#59262f] text-[#fca5a5] hover:bg-[#351f26]'
                                        : 'bg-[#3f2919] border-[#2c3a54] text-white hover:bg-[#223048]'
                                    }`}
                                  >
                                    {u.role === 'admin' ? (
                                      <>
                                        <ShieldOff className="w-3.5 h-3.5" />
                                        <span>Demote</span>
                                      </>
                                    ) : (
                                      <>
                                        <Shield className="w-3.5 h-3.5 text-[#fdba74]" />
                                        <span>Make Admin</span>
                                      </>
                                    )}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {filteredUsers.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-10 text-center text-[#7c869a]">
                            No users registered yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* LIVE VIEWERS SECTION */}
          {section === 'viewers' && (
            <AdminViewersPanel
              stats={viewerStatsState.stats}
              loading={viewerStatsState.loading}
              error={viewerStatsState.error}
              onRefresh={viewerStatsState.refresh}
            />
          )}

          {/* LIVE TV PHONES SECTION */}
          {section === 'live-tv-phones' && (
            <AdminLiveTvPhonesPanel
              entries={liveTvPhones}
              loading={loadingLiveTvPhones}
              onRefresh={onRefreshLiveTvPhones}
              onDelete={(entry) =>
                runAction(`Deleting ${entry.phone}...`, async () => {
                  await onDeleteLiveTvPhone?.(entry);
                })
              }
            />
          )}

          {/* REFERRALS & PAYOUTS SECTION */}
          {section === 'referrals' && <AdminReferralsPanel />}

          {/* AGENT REGISTRATIONS SECTION */}
          {section === 'agents' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative max-w-sm w-full">
                  <Search className="w-4 h-4 text-[#6d778a] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={agentSearch}
                    onChange={(e) => setAgentSearch(e.target.value)}
                    placeholder="Search agents by name, phone, town, or shop..."
                    className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#332114] border border-[#222d40] text-xs text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74]"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAgentModalState({ open: true, agent: null })}
                    className="h-9 px-3.5 rounded-full bg-[#fb923c] text-[#1f1308] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Agent</span>
                  </button>
                  <div className="flex items-center gap-1 p-1 rounded-xl bg-[#332114] border border-[#4a311f] self-start">
                    {(['all', 'pending', 'approved', 'rejected'] as const).map((statusOpt) => (
                      <button
                        key={statusOpt}
                        type="button"
                        onClick={() => setAgentStatusFilter(statusOpt)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors ${
                          agentStatusFilter === statusOpt
                            ? 'bg-[#1f2a3f] text-white'
                            : 'text-[#7c869a] hover:text-white'
                        }`}
                      >
                        {statusOpt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-[#332114] border border-[#4a311f] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#291a0f] text-[#7c869a] border-b border-[#4a311f]">
                      <tr>
                        <th className="py-2.5 px-4 font-medium">Agent</th>
                        <th className="py-2.5 px-4 font-medium">Mobile Number</th>
                        <th className="py-2.5 px-4 font-medium">Town / Shop</th>
                        <th className="py-2.5 px-4 font-medium">Submitted</th>
                        <th className="py-2.5 px-4 font-medium">Status</th>
                        <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1c2536]">
                      {filteredAgentRegistrations.map((reg) => {
                        const createdDate =
                          reg.createdAt && typeof reg.createdAt.toDate === 'function'
                            ? reg.createdAt.toDate().toLocaleString()
                            : 'Just now';
                        return (
                          <tr key={reg.id} className="hover:bg-[#172030]/60">
                            <td className="py-3 px-4">
                              <p className="font-semibold text-white">{reg.fullName}</p>
                              {reg.userEmail && (
                                <p className="text-[11px] text-[#7c869a]">{reg.userEmail}</p>
                              )}
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2">
                                <a
                                  href={`tel:${reg.phone.replace(/\s+/g, '')}`}
                                  className="inline-flex items-center gap-1.5 font-medium text-[#fed7aa] hover:underline tabular-nums"
                                >
                                  <Phone className="w-3.5 h-3.5 shrink-0" />
                                  <span>{reg.phone}</span>
                                </a>
                                <button
                                  type="button"
                                  onClick={() => {
                                    void navigator.clipboard?.writeText(reg.phone).then(() => {
                                      setCopiedAgentPhoneId(reg.id);
                                      window.setTimeout(() => {
                                        setCopiedAgentPhoneId((curr) =>
                                          curr === reg.id ? null : curr
                                        );
                                      }, 1800);
                                    });
                                  }}
                                  className="p-1 rounded-md text-[#7c869a] hover:text-white hover:bg-[#4a311f] transition-colors"
                                  title="Copy phone number"
                                  aria-label={`Copy ${reg.fullName}'s phone number`}
                                >
                                  {copiedAgentPhoneId === reg.id ? (
                                    <Check className="w-3.5 h-3.5 text-[#34d399]" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <p className="font-medium text-white">{reg.location}</p>
                              <p className="text-[11px] text-[#7c869a]">
                                {reg.businessName || 'No shop name'}
                              </p>
                            </td>
                            <td className="py-3 px-4 text-[#9aa5ba] tabular-nums whitespace-nowrap">
                              {createdDate}
                            </td>
                            <td className="py-3 px-4">
                              <select
                                aria-label={`Status for ${reg.fullName}`}
                                value={reg.status}
                                onChange={(e) => {
                                  const nextStatus = e.target.value as AgentRegistrationStatus;
                                  void runAction(`Updating ${reg.fullName}'s status...`, async () => {
                                    await adminUpdateAgentRegistrationStatus(reg.id, nextStatus);
                                    await onRefreshAgentRegistrations?.();
                                  });
                                }}
                                className={`h-8 px-2.5 rounded-lg bg-[#291a0f] border text-xs font-medium focus:outline-none focus:border-[#fdba74] ${
                                  reg.status === 'approved'
                                    ? 'border-[#34d399]/50 text-[#a7f3d0]'
                                    : reg.status === 'rejected'
                                    ? 'border-[#ef4444]/50 text-[#fca5a5]'
                                    : 'border-[#fdba74]/50 text-[#fed7aa]'
                                }`}
                              >
                                <option value="pending">Pending</option>
                                <option value="approved">Approved</option>
                                <option value="rejected">Rejected</option>
                              </select>
                            </td>
                            <td className="py-3 px-4 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setAgentModalState({ open: true, agent: reg })}
                                  className="h-8 px-2.5 rounded-lg bg-[#3f2919] hover:bg-[#4d321f] border border-[#2c3a54] text-white text-[11px] font-medium inline-flex items-center gap-1"
                                  aria-label={`Edit ${reg.fullName}`}
                                >
                                  <Pencil className="w-3 h-3" />
                                  <span>Edit</span>
                                </button>
                                {confirmDeleteAgentId === reg.id ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setConfirmDeleteAgentId(null);
                                        void runAction('Deleting agent registration...', async () => {
                                          await adminDeleteAgentRegistration(reg.id);
                                          await onRefreshAgentRegistrations?.();
                                        });
                                      }}
                                      className="h-8 px-2.5 rounded-lg bg-[#dc2626] hover:bg-[#b91c1c] text-white text-[11px] font-semibold transition-colors"
                                    >
                                      Confirm
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteAgentId(null)}
                                      className="h-8 px-2 rounded-lg bg-[#3f2919] text-[#9aa5ba] hover:text-white text-[11px]"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteAgentId(reg.id)}
                                    className="h-8 w-8 rounded-lg bg-[#3f2919] hover:bg-[#2a151b] border border-[#2c3a54] hover:border-[#59262f] text-[#9aa5ba] hover:text-[#fca5a5] inline-flex items-center justify-center transition-colors"
                                    title="Delete registration"
                                    aria-label={`Delete ${reg.fullName}'s registration`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {filteredAgentRegistrations.length === 0 && (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-[#7c869a]">
                            {agentRegistrations.length === 0
                              ? 'No agent registrations saved yet.'
                              : 'No agent registrations match your current search or filter.'}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* PAYMENTS / SUBSCRIPTIONS SECTION */}
          {section === 'payments' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative max-w-sm w-full">
                  <Search className="w-4 h-4 text-[#6d778a] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={paymentSearch}
                    onChange={(e) => setPaymentSearch(e.target.value)}
                    placeholder="Search payments by user email, plan, movie, or ID..."
                    className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#332114] border border-[#222d40] text-xs text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74]"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSubscriptionModalState({ open: true, subscription: null })}
                    className="h-9 px-3.5 rounded-full bg-[#fb923c] text-[#1f1308] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Log Payment</span>
                  </button>
                  <div className="flex items-center gap-1 p-1 rounded-xl bg-[#332114] border border-[#4a311f] self-start w-fit">
                    {(['all', 'active', 'paused', 'revoked'] as const).map((statusOpt) => (
                      <button
                        key={statusOpt}
                        type="button"
                        onClick={() => setPaymentFilter(statusOpt)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors ${
                          paymentFilter === statusOpt
                            ? 'bg-[#1f385c] text-white'
                            : 'text-[#8e98ad] hover:text-white'
                        }`}
                      >
                        {statusOpt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-[#332114] border border-[#4a311f] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#291a0f] text-[#7c869a] border-b border-[#4a311f]">
                      <tr>
                        <th className="py-2.5 px-4 font-medium">User</th>
                        <th className="py-2.5 px-4 font-medium">Plan</th>
                        <th className="py-2.5 px-4 font-medium text-right">Amount</th>
                        <th className="py-2.5 px-4 font-medium">Status</th>
                        <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1c2536]">
                      {filteredSubscriptions.map((sub) => (
                        <tr key={sub.id} className="hover:bg-[#172030]/60">
                          <td className="py-3 px-4 text-white font-medium">{sub.userEmail}</td>
                          <td className="py-3 px-4 text-[#b7c0d1]">
                            <span>{sub.planLabel}</span>
                            {sub.movieTitle && (
                              <span className="block text-[11px] text-[#7c869a] mt-0.5">
                                Title: {sub.movieTitle}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums font-semibold text-white">
                            {sub.amountUgx.toLocaleString()} UGX
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`capitalize font-medium ${
                                sub.status === 'active'
                                  ? 'text-[#34d399]'
                                  : sub.status === 'paused'
                                  ? 'text-[#fbbf24]'
                                  : 'text-[#fca5a5]'
                              }`}
                            >
                              {sub.status}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setSubscriptionModalState({ open: true, subscription: sub })}
                                className="h-8 px-2.5 rounded-lg bg-[#3f2919] hover:bg-[#4d321f] border border-[#2c3a54] text-white inline-flex items-center gap-1"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Edit</span>
                              </button>
                              {sub.status !== 'active' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                      runAction('Activating pass...', () =>
                                        adminUpdateSubscriptionStatus(sub, 'active', pricingPlans)
                                      )
                                    }
                                    className="h-8 px-2.5 rounded-lg bg-[#162721] text-[#a7f3d0] hover:bg-[#1e372e]"
                                  >
                                    Activate
                                  </button>
                                )}
                                {sub.status === 'active' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        runAction('Pausing pass...', () =>
                                          adminUpdateSubscriptionStatus(sub, 'paused', pricingPlans)
                                        )
                                      }
                                      className="h-8 px-2.5 rounded-lg bg-[#3f2919] text-[#fde68a] hover:bg-[#4d321f]"
                                    >
                                      Pause
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        runAction('Revoking pass...', () =>
                                          adminUpdateSubscriptionStatus(sub, 'revoked', pricingPlans)
                                        )
                                      }
                                      className="h-8 px-2.5 rounded-lg bg-[#fb923c]/15 text-[#fbbf24] hover:bg-[#3b281b]"
                                    >
                                      Revoke
                                    </button>
                                  </>
                                )}
                                {confirmDeleteSubscriptionId === sub.id ? (
                                  <div className="inline-flex items-center gap-1">
                                    <span className="sr-only">Confirm deletion of {sub.userEmail}&apos;s subscription record</span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        runAction('Deleting record...', async () => {
                                          await adminDeleteSubscription(sub, pricingPlans);
                                          setConfirmDeleteSubscriptionId(null);
                                        })
                                      }
                                    className="h-8 px-2 rounded-lg bg-[#dc2626] text-white hover:bg-[#ef4444]"
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteSubscriptionId(null)}
                                    aria-label="Cancel deleting subscription record"
                                    className="h-8 px-2 rounded-lg bg-[#3f2919] text-[#b7c0d1] hover:bg-[#4d321f]"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteSubscriptionId(sub.id)}
                                  aria-label={`Delete subscription record for ${sub.userEmail}`}
                                  className="h-8 px-2 rounded-lg bg-[#25171c] text-[#fca5a5] hover:bg-[#351f26]"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {filteredSubscriptions.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-10 text-center text-[#7c869a]">
                            No Uganda pass payments recorded yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* PRICING MANAGEMENT SECTION */}
          {section === 'pricing' && (
            <div className="max-w-3xl space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    Uganda Pass Subscription Pricing
                  </h2>
                  <p className="text-xs text-[#8e98ad] mt-1">
                    Add, edit, or delete UGX prices shown in Checkout, Admin pass grants, and payment orders.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPricingNotice(null);
                    setIsAddPriceOpen((v) => !v);
                  }}
                  className="h-10 px-4 rounded-full bg-[#fb923c] hover:bg-[#fdba74] text-[#1f1308] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>{isAddPriceOpen ? 'Close Add Price' : 'Add Price'}</span>
                </button>
              </div>

              {pricingNotice && (
                <div className="p-3.5 rounded-xl bg-[#162721] border border-[#2a5440] text-xs text-[#a7f3d0]">
                  {pricingNotice}
                </div>
              )}

              {isAddPriceOpen && (
                <form
                  onSubmit={handleAddPricingPlan}
                  className="rounded-xl bg-[#332114] border border-[#fdba74]/50 p-5 space-y-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-white">Add New Price Plan</h3>
                    <button
                      type="button"
                      onClick={() => setIsAddPriceOpen(false)}
                      aria-label="Cancel adding price plan"
                      className="text-xs text-[#8e98ad] hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label htmlFor="new-plan-label" className="text-xs font-medium text-white">
                        Plan Name
                      </label>
                      <input
                        id="new-plan-label"
                        type="text"
                        required
                        value={newPlanDraft.label}
                        onChange={(e) =>
                          setNewPlanDraft((p) => ({ ...p, label: e.target.value }))
                        }
                        placeholder="e.g. Weekly Unlimited"
                        className="w-full h-10 px-3 rounded-lg bg-[#291a0f] border border-[#6b472d] text-sm text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74]"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="new-plan-price" className="text-xs font-medium text-white">
                        Price (UGX)
                      </label>
                      <input
                        id="new-plan-price"
                        type="number"
                        min={1}
                        step={1}
                        required
                        value={newPlanDraft.priceUgx}
                        onWheel={(e) => e.currentTarget.blur()}
                        onChange={(e) =>
                          setNewPlanDraft((p) => ({ ...p, priceUgx: e.target.value }))
                        }
                        placeholder="e.g. 10000"
                        className="w-full h-10 px-3 rounded-lg bg-[#291a0f] border border-[#6b472d] text-sm text-white tabular-nums placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74]"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="new-plan-access" className="text-xs font-medium text-white">
                        Access Type
                      </label>
                      <select
                        id="new-plan-access"
                        value={newPlanDraft.accessType}
                        onChange={(e) => {
                          const nextAccess = e.target.value as PlanAccessType;
                          setNewPlanDraft((p) => ({
                            ...p,
                            accessType: nextAccess,
                            durationValue:
                              nextAccess === 'timed' && !p.durationValue.trim()
                                ? '1'
                                : p.durationValue,
                          }));
                        }}
                        className="w-full h-10 px-3 rounded-lg bg-[#291a0f] border border-[#6b472d] text-xs text-white focus:outline-none focus:border-[#fdba74]"
                      >
                        <option value="timed">Timed Pass (Full Access)</option>
                        <option value="all-movies">All Movies &amp; Series</option>
                        <option value="per-movie">Single Title (Per Movie)</option>
                        <option value="music-upload">Music Upload Pass</option>
                      </select>
                    </div>

                    {(newPlanDraft.accessType === 'timed' ||
                      newPlanDraft.accessType === 'per-movie' ||
                      newPlanDraft.accessType === 'music-upload') && (
                      <div className="space-y-1.5">
                        <label htmlFor="new-plan-duration" className="text-xs font-medium text-white">
                          {newPlanDraft.accessType === 'music-upload'
                            ? 'Duration (optional, blank = 2 months)'
                            : newPlanDraft.accessType === 'per-movie'
                            ? 'Duration (optional, blank = no expiry)'
                            : 'Pass Duration'}
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            id="new-plan-duration"
                            type="number"
                            min={1}
                            required={newPlanDraft.accessType === 'timed'}
                            value={newPlanDraft.durationValue}
                            onChange={(e) =>
                              setNewPlanDraft((p) => ({ ...p, durationValue: e.target.value }))
                            }
                            placeholder={newPlanDraft.accessType === 'music-upload' ? '2' : '1'}
                            className="w-24 h-10 px-3 rounded-lg bg-[#291a0f] border border-[#6b472d] text-sm text-white tabular-nums focus:outline-none focus:border-[#fdba74]"
                          />
                          <select
                            aria-label="New plan duration unit"
                            value={newPlanDraft.durationUnit}
                            onChange={(e) =>
                              setNewPlanDraft((p) => ({
                                ...p,
                                durationUnit: e.target.value as 'minutes' | 'hours' | 'days',
                              }))
                            }
                            className="flex-1 h-10 px-3 rounded-lg bg-[#291a0f] border border-[#6b472d] text-xs text-white focus:outline-none focus:border-[#fdba74]"
                          >
                            <option value="minutes">Minutes</option>
                            <option value="hours">Hours</option>
                            <option value="days">Days</option>
                          </select>
                        </div>
                      </div>
                    )}

                    <div className="space-y-1.5 sm:col-span-2">
                      <label htmlFor="new-plan-subtitle" className="text-xs font-medium text-white">
                        Description
                      </label>
                      <input
                        id="new-plan-subtitle"
                        type="text"
                        required
                        value={newPlanDraft.subtitle}
                        onChange={(e) =>
                          setNewPlanDraft((p) => ({ ...p, subtitle: e.target.value }))
                        }
                        placeholder="e.g. Unlimited HD watching & downloads for 7 days"
                        className="w-full h-10 px-3 rounded-lg bg-[#291a0f] border border-[#6b472d] text-xs text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74]"
                      />
                    </div>

                    <div className="space-y-1.5 sm:col-span-2">
                      <label htmlFor="new-plan-tag" className="text-xs font-medium text-white">
                        Badge Tag <span className="text-[#7c869a]">(optional)</span>
                      </label>
                      <input
                        id="new-plan-tag"
                        type="text"
                        value={newPlanDraft.tag}
                        onChange={(e) =>
                          setNewPlanDraft((p) => ({ ...p, tag: e.target.value }))
                        }
                        placeholder="e.g. Best value, Popular"
                        className="w-full h-10 px-3 rounded-lg bg-[#291a0f] border border-[#6b472d] text-xs text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74]"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-2 border-t border-[#4a311f]">
                    <button
                      type="button"
                      onClick={() => setIsAddPriceOpen(false)}
                      className="h-10 px-4 rounded-full bg-[#2c1e14] hover:bg-[#3d2a1c] border border-[#6b472d] text-xs font-medium text-[#b7c0d1]"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="h-10 px-5 rounded-full bg-[#fb923c] hover:bg-[#fdba74] text-[#1f1308] text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Save New Price</span>
                    </button>
                  </div>
                </form>
              )}

              <form
                onSubmit={handleSavePricing}
                className="rounded-xl bg-[#332114] border border-[#4a311f] p-5 space-y-4"
              >
                {planDrafts.length === 0 ? (
                  <div className="py-8 text-center space-y-3">
                    <p className="text-xs text-[#8e98ad]">
                      No prices are currently configured. Add a new price plan or restore the defaults.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {planDrafts.map((draft, idx) => (
                      <div
                        key={draft.id}
                        className="p-4 rounded-xl bg-[#291a0f] border border-[#222d40] space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <input
                              type="text"
                              required
                              aria-label={`Plan name for ${draft.label}`}
                              value={draft.label}
                              onChange={(e) => {
                                setPricingNotice(null);
                                setIsPricingDirty(true);
                                const val = e.target.value;
                                setPlanDrafts((prev) =>
                                  prev.map((item, i) => (i === idx ? { ...item, label: val } : item))
                                );
                              }}
                              className="w-full h-9 px-2.5 rounded-lg bg-[#332114] border border-[#6b472d] text-xs font-semibold text-white focus:outline-none focus:border-[#fdba74]"
                            />
                          </div>

                          {confirmDeletePlanId === draft.id ? (
                            <div className="inline-flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleDeletePricingPlan(draft.id)}
                                className="h-9 px-2.5 rounded-lg bg-[#dc2626] hover:bg-[#ef4444] text-white text-[11px] font-semibold"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeletePlanId(null)}
                                className="h-9 px-2.5 rounded-lg bg-[#3f2919] hover:bg-[#4d321f] text-[#b7c0d1] text-[11px]"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMovePricingPlan(idx, -1)}
                                aria-label={`Move ${draft.label} up`}
                                className="h-9 w-8 rounded-lg bg-[#332114] border border-[#6b472d] text-[#b7c0d1] hover:text-white disabled:opacity-35 flex items-center justify-center"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === planDrafts.length - 1}
                                onClick={() => handleMovePricingPlan(idx, 1)}
                                aria-label={`Move ${draft.label} down`}
                                className="h-9 w-8 rounded-lg bg-[#332114] border border-[#6b472d] text-[#b7c0d1] hover:text-white disabled:opacity-35 flex items-center justify-center"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeletePlanId(draft.id)}
                                aria-label={`Delete price ${draft.label}`}
                                className="h-9 px-2.5 rounded-lg bg-[#25171c] hover:bg-[#351f26] text-[#fca5a5] inline-flex items-center gap-1 text-[11px] font-medium shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Delete</span>
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="relative">
                          <input
                            id={`price-${draft.id}`}
                            type="number"
                            min={1}
                            step={1}
                            required
                            aria-label={`Price in UGX for ${draft.label}`}
                            value={draft.priceUgx}
                            onWheel={(e) => e.currentTarget.blur()}
                            onChange={(e) => {
                              setPricingNotice(null);
                              setIsPricingDirty(true);
                              const val = e.target.value;
                              setPlanDrafts((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, priceUgx: val } : item))
                              );
                            }}
                            className="w-full h-11 pl-3 pr-14 rounded-lg bg-[#332114] border border-[#6b472d] text-sm font-semibold text-white tabular-nums focus:outline-none focus:border-[#fdba74]"
                          />
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-medium text-[#8e98ad]">
                            UGX
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <select
                            aria-label={`Access type for ${draft.label}`}
                            value={draft.accessType}
                            onChange={(e) => {
                              setPricingNotice(null);
                              setIsPricingDirty(true);
                              const val = e.target.value as PlanAccessType;
                              setPlanDrafts((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? {
                                        ...item,
                                        accessType: val,
                                        durationValue:
                                          val === 'timed' && !item.durationValue.trim()
                                            ? '1'
                                            : item.durationValue,
                                      }
                                    : item
                                )
                              );
                            }}
                            className="h-9 px-2.5 rounded-lg bg-[#332114] border border-[#6b472d] text-[11px] text-white focus:outline-none focus:border-[#fdba74]"
                          >
                            <option value="timed">Timed Pass (Full Access)</option>
                            <option value="all-movies">All Movies &amp; Series</option>
                            <option value="per-movie">Per Movie</option>
                            <option value="music-upload">Music Upload</option>
                          </select>

                          <input
                            type="text"
                            aria-label={`Tag badge for ${draft.label}`}
                            value={draft.tag}
                            onChange={(e) => {
                              setPricingNotice(null);
                              setIsPricingDirty(true);
                              const val = e.target.value;
                              setPlanDrafts((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, tag: val } : item))
                              );
                            }}
                            placeholder="Tag (optional)"
                            className="h-9 px-2.5 rounded-lg bg-[#332114] border border-[#6b472d] text-[11px] text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74]"
                          />
                        </div>

                        {(draft.accessType === 'timed' ||
                          draft.accessType === 'per-movie' ||
                          draft.accessType === 'music-upload') && (
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min={1}
                              required={draft.accessType === 'timed'}
                              aria-label={`Duration for ${draft.label}`}
                              value={draft.durationValue}
                              onWheel={(e) => e.currentTarget.blur()}
                              onChange={(e) => {
                                setPricingNotice(null);
                                setIsPricingDirty(true);
                                const val = e.target.value;
                                setPlanDrafts((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, durationValue: val } : item
                                  )
                                );
                              }}
                              placeholder={
                                draft.accessType === 'music-upload'
                                  ? 'Default 2mo'
                                  : draft.accessType === 'per-movie'
                                  ? 'No expiry'
                                  : '1'
                              }
                              className="w-24 h-9 px-2.5 rounded-lg bg-[#332114] border border-[#6b472d] text-xs text-white tabular-nums placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74]"
                            />
                            <select
                              aria-label={`Duration unit for ${draft.label}`}
                              value={draft.durationUnit}
                              onChange={(e) => {
                                setPricingNotice(null);
                                setIsPricingDirty(true);
                                const val = e.target.value as 'minutes' | 'hours' | 'days';
                                setPlanDrafts((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, durationUnit: val } : item
                                  )
                                );
                              }}
                              className="flex-1 h-9 px-2.5 rounded-lg bg-[#332114] border border-[#6b472d] text-[11px] text-white focus:outline-none focus:border-[#fdba74]"
                            >
                              <option value="minutes">Minutes</option>
                              <option value="hours">Hours</option>
                              <option value="days">Days</option>
                            </select>
                          </div>
                        )}

                        <input
                          type="text"
                          required
                          aria-label={`Description for ${draft.label}`}
                          value={draft.subtitle}
                          onChange={(e) => {
                            setPricingNotice(null);
                            setIsPricingDirty(true);
                            const val = e.target.value;
                            setPlanDrafts((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, subtitle: val } : item))
                            );
                          }}
                          placeholder="Short description"
                          className="w-full h-9 px-2.5 rounded-lg bg-[#332114] border border-[#6b472d] text-[11px] text-[#cbd5e1] placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74]"
                        />
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#4a311f]">
                  <button
                    type="button"
                    onClick={() => void handleRestoreDefaultPricing()}
                    className="h-11 px-4 rounded-full bg-[#2c1e14] hover:bg-[#3d2a1c] border border-[#6b472d] text-xs font-medium text-[#b7c0d1] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Restore Default Prices</span>
                  </button>

                  {planDrafts.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      {isPricingDirty && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsPricingDirty(false);
                            setPlanDrafts(pricingPlans.map(planToDraft));
                            setPricingNotice(null);
                          }}
                          className="h-11 px-4 rounded-full bg-[#2c1e14] hover:bg-[#3d2a1c] border border-[#6b472d] text-xs font-medium text-[#b7c0d1] whitespace-nowrap shrink-0"
                        >
                          Discard Changes
                        </button>
                      )}
                      <button
                        type="submit"
                        className="h-11 px-5 rounded-full bg-[#fb923c] hover:bg-[#fdba74] text-[#1f1308] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <Check className="w-4 h-4" />
                        <span>Save UGX Prices</span>
                      </button>
                    </div>
                  )}
                </div>
              </form>
            </div>
          )}

          {section === 'ads-featured' && (
            <AdsAndFeaturedManager
              settings={siteAppearance}
              catalog={catalog}
              storageAssets={mergedStorageAssets}
              uploadProviderChoice={uploadBackendChoice}
              onSave={onSaveSiteAppearance}
              onOpenWelcomeEditor={() => {
                setSiteEditorInitialTab('welcome');
                selectSection('site-editor');
              }}
            />
          )}

          {section === 'site-editor' && (
            <SiteContentEditor
              settings={siteAppearance}
              catalog={catalog}
              storageAssets={mergedStorageAssets}
              uploadProviderChoice={uploadBackendChoice}
              initialTab={siteEditorInitialTab}
              onSave={onSaveSiteAppearance}
            />
          )}

          {section === 'navigation' && (
            <NavigationSettingsPanel
              settings={siteAppearance}
              availableGenres={availableGenres}
              onSave={onSaveSiteAppearance}
            />
          )}

          {section === 'settings' && (
            <div className="max-w-4xl space-y-6">
              <section className="space-y-5" aria-labelledby="r2-heading">
                <div>
                  <h2 id="r2-heading" className="text-base font-semibold text-white">Cloudflare R2 Storage</h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#8e98ad]">
                    Configure your Cloudflare R2 bucket credentials to store videos and posters in your own R2 object storage with automatic server proxy routing.
                  </p>
                </div>

                {r2Notice && (
                  <div role="status" className="rounded-xl border border-[#2a5440] bg-[#162721] p-3.5 text-xs text-[#a7f3d0]">
                    {r2Notice}
                  </div>
                )}

                {r2Error && (
                  <div role="alert" className="rounded-xl border border-[#ef4444]/40 bg-[#2a151b] p-3.5 text-xs text-[#fca5a5] flex items-center justify-between gap-3">
                    <span>{r2Error}</span>
                    <button
                      type="button"
                      onClick={() => setR2Error(null)}
                      className="text-white/70 hover:text-white shrink-0"
                      aria-label="Dismiss R2 error"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                <form onSubmit={handleSaveR2Credentials} className="rounded-xl border border-[#4a311f] bg-[#332114] p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-white">R2 Bucket Credentials</h3>
                      <p className="mt-1 text-xs leading-relaxed text-[#8e98ad]">
                        Saving tests connection against your R2 bucket before saving.
                      </p>
                    </div>
                    <span className={`rounded-full border px-2.5 py-1 text-[10px] font-medium ${r2AdminStatus?.configured ? 'border-[#2a5440] bg-[#162721] text-[#a7f3d0]' : 'border-[#6b472d] text-[#8e98ad]'}`}>
                      {r2AdminStatus?.configured ? `Configured (${r2AdminStatus.source})` : 'Not configured'}
                    </span>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label htmlFor="r2-account-id" className="text-xs font-medium text-white">Cloudflare Account ID</label>
                      <input
                        id="r2-account-id"
                        type="text"
                        required
                        value={r2Draft.accountId}
                        onChange={(e) => setR2Draft((curr) => ({ ...curr, accountId: e.target.value }))}
                        placeholder="e.g. 123456789abcdef..."
                        className="h-10 w-full rounded-lg border border-[#6b472d] bg-[#291a0f] px-3 text-sm text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74]"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="r2-bucket-name" className="text-xs font-medium text-white">Bucket Name</label>
                      <input
                        id="r2-bucket-name"
                        type="text"
                        required
                        value={r2Draft.bucket}
                        onChange={(e) => setR2Draft((curr) => ({ ...curr, bucket: e.target.value }))}
                        placeholder="e.g. wanluo-media"
                        className="h-10 w-full rounded-lg border border-[#6b472d] bg-[#291a0f] px-3 text-sm text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74]"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="r2-access-key" className="text-xs font-medium text-white">Access Key ID</label>
                      <input
                        id="r2-access-key"
                        type="text"
                        required={!r2AdminStatus?.hasKeysInEnv && !r2AdminStatus?.configured}
                        value={r2Draft.accessKeyId}
                        onChange={(e) => setR2Draft((curr) => ({ ...curr, accessKeyId: e.target.value }))}
                        placeholder={
                          r2AdminStatus?.hasKeysInEnv || r2AdminStatus?.configured
                            ? 'Saved on server (leave blank to keep)'
                            : 'R2 Access Key ID'
                        }
                        className="h-10 w-full rounded-lg border border-[#6b472d] bg-[#291a0f] px-3 text-sm text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74]"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="r2-secret-key" className="text-xs font-medium text-white">Secret Access Key</label>
                      <input
                        id="r2-secret-key"
                        type="password"
                        required={!r2AdminStatus?.hasKeysInEnv && !r2AdminStatus?.configured}
                        value={r2Draft.secretAccessKey}
                        onChange={(e) => setR2Draft((curr) => ({ ...curr, secretAccessKey: e.target.value }))}
                        placeholder={
                          r2AdminStatus?.hasKeysInEnv || r2AdminStatus?.configured
                            ? 'Saved on server (leave blank to keep)'
                            : 'R2 Secret Access Key'
                        }
                        className="h-10 w-full rounded-lg border border-[#6b472d] bg-[#291a0f] px-3 text-sm text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74]"
                      />
                    </div>

                    <div className="space-y-1.5 sm:col-span-2">
                      <label htmlFor="r2-public-url" className="text-xs font-medium text-white">Public CDN Domain URL (Optional)</label>
                      <input
                        id="r2-public-url"
                        type="url"
                        value={r2Draft.publicUrl}
                        onChange={(e) => setR2Draft((curr) => ({ ...curr, publicUrl: e.target.value }))}
                        placeholder="e.g. https://cdn.wanluomovies.com"
                        className="h-10 w-full rounded-lg border border-[#6b472d] bg-[#291a0f] px-3 text-sm text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74]"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#4a311f] pt-3">
                    {r2AdminStatus?.source === 'admin' && (
                      <button
                        type="button"
                        disabled={Boolean(busyMessage)}
                        onClick={() => void handleDisconnectR2Credentials()}
                        className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#59262f] bg-[#25171c] hover:bg-[#351f26] px-4 text-xs font-medium text-[#fca5a5] disabled:opacity-60"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Disconnect R2
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={Boolean(busyMessage)}
                      className="inline-flex h-10 items-center gap-1.5 rounded-full bg-gradient-to-b from-[#fb923c] to-[#fdba74] hover:from-[#f97316] hover:to-[#fdba74] px-4 text-xs font-semibold text-[#1f1308] disabled:opacity-60"
                    >
                      <Check className="h-4 w-4" />
                      Test and Save R2 Storage
                    </button>
                  </div>
                </form>
              </section>

              <section className="border-t border-[#4a311f] pt-6 space-y-5" aria-labelledby="gateway-heading">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <h2 id="gateway-heading" className="text-base font-semibold text-white">Pesapal payment gateway</h2>
                    <p className="mt-1 text-xs leading-relaxed text-[#8e98ad]">
                      All customer checkouts run through Pesapal. Consumer credentials remain encrypted on the server and are never exposed to visitors.
                    </p>
                  </div>
                </div>

                {gatewayStatus?.staleConfigured && gatewayStatus.staleConfigured.length > 0 && (
                  <div role="alert" className="rounded-xl border border-[#fdba74]/40 bg-[#231b15] p-3.5 text-xs text-[#fde68a]">
                    Saved Pesapal credentials need to be re-entered below on this server before checkout will process payments
                    {!gatewayStatus.persistentKeyConfigured
                      ? ' (set GATEWAY_SECRETS_KEY in environment to persist vault keys across server restarts).'
                      : '.'}
                  </div>
                )}

                {gatewayError && (
                  <div role="alert" className="rounded-xl border border-[#ef4444]/40 bg-[#2a151b] p-3.5 text-xs text-[#fca5a5] flex items-center justify-between gap-3">
                    <span>{gatewayError}</span>
                    <button
                      type="button"
                      onClick={() => setGatewayError(null)}
                      className="text-white/70 hover:text-white shrink-0"
                      aria-label="Dismiss payment gateway error"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {gatewayNotice && (
                  <div role="status" className="rounded-xl border border-[#2a5440] bg-[#162721] p-3.5 text-xs text-[#a7f3d0]">
                    {gatewayNotice}
                  </div>
                )}

                {selectedGateway && (() => {
                  const configured = Boolean(gatewayStatus?.configured[selectedGateway.id]);
                  const isStale = Boolean(gatewayStatus?.staleConfigured?.includes(selectedGateway.id));
                  const active = gatewayStatus?.activeGateway === selectedGateway.id;
                  return (
                    <div
                      className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
                        active ? 'border-[#fdba74] bg-[#1b2436]' : 'border-[#4a311f] bg-[#332114]'
                      }`}
                    >
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-white">{selectedGateway.name}</h3>
                        <p className="mt-0.5 text-[11px] text-[#7c869a]">
                          Hosted card and mobile-money checkout (MTN MoMo, Airtel Money &amp; cards)
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {configured && !active && (
                          <button
                            type="button"
                            disabled={Boolean(busyMessage)}
                            onClick={() => void handleActivateGateway(selectedGateway.id)}
                            className="h-9 rounded-lg border border-[#6b472d] bg-[#291a0f] px-3 text-xs font-medium text-[#d4d9e4] hover:border-[#fdba74] disabled:opacity-60 whitespace-nowrap"
                          >
                            Activate Pesapal
                          </button>
                        )}
                        <span
                          className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-medium whitespace-nowrap ${
                            isStale
                              ? 'border-[#fdba74]/60 bg-[#231b15] text-[#fde68a]'
                              : active
                              ? 'border-[#fdba74]/60 text-[#ffc18e]'
                              : configured
                              ? 'border-[#2a5440] bg-[#162721] text-[#a7f3d0]'
                              : 'border-[#6b472d] text-[#8e98ad]'
                          }`}
                        >
                          {isStale
                            ? active
                              ? 'Active · Re-enter keys'
                              : 'Re-enter keys'
                            : active
                            ? 'Active'
                            : configured
                            ? 'Ready'
                            : 'Not configured'}
                        </span>
                      </div>
                    </div>
                  );
                })()}

                {selectedGateway && (
                  <form onSubmit={handleSaveGatewayCredentials} className="rounded-xl border border-[#4a311f] bg-[#332114] p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-white">Pesapal credentials</h3>
                        <p className="mt-1 text-xs leading-relaxed text-[#8e98ad]">
                          Saving first makes a read-only credential check with Pesapal. No payment is initiated.
                        </p>
                      </div>
                      <span className="rounded-full border border-[#6b472d] bg-[#291a0f] px-2.5 py-1 text-[10px] text-[#b7c0d1] shrink-0">
                        {gatewayStatus?.validatedAt[selectedGateway.id] ? 'Validated' : 'Validation required'}
                      </span>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      {selectedGateway.fields.map((field) => {
                        const isPassword = field.type === 'password';
                        const isRevealed = Boolean(revealedSecretFields[field.id]);
                        const isConfiguredGateway = Boolean(gatewayStatus?.configured[selectedGateway.id]);
                        const placeholderText = isConfiguredGateway
                          ? 'Saved securely · enter a new value to rotate'
                          : '';
                        return (
                          <div key={field.id} className="space-y-1.5">
                            <label htmlFor={`gateway-${selectedGateway.id}-${field.id}`} className="text-xs font-medium text-white">
                              {field.label}
                            </label>
                            {field.type === 'environment' ? (
                              <select
                                id={`gateway-${selectedGateway.id}-${field.id}`}
                                value={gatewayCredentialDraft[field.id] || 'live'}
                                onChange={(event) => {
                                  setGatewayError(null);
                                  setGatewayNotice(null);
                                  setGatewayCredentialDraft((current) => ({
                                    ...current,
                                    [field.id]: event.target.value,
                                  }));
                                }}
                                className="h-10 w-full rounded-lg border border-[#6b472d] bg-[#291a0f] px-3 text-sm text-white focus:outline-none focus:border-[#fdba74]"
                              >
                                <option value="live">Live</option>
                                <option value="sandbox">Sandbox</option>
                              </select>
                            ) : (
                              <div className="relative">
                                <input
                                  id={`gateway-${selectedGateway.id}-${field.id}`}
                                  type={isPassword && !isRevealed ? 'password' : 'text'}
                                  autoComplete="off"
                                  maxLength={512}
                                  required={!field.optional && !isConfiguredGateway}
                                  value={gatewayCredentialDraft[field.id] || ''}
                                  onChange={(event) => {
                                    setGatewayError(null);
                                    setGatewayNotice(null);
                                    setGatewayCredentialDraft((current) => ({
                                      ...current,
                                      [field.id]: event.target.value,
                                    }));
                                  }}
                                  placeholder={placeholderText}
                                  className={`h-10 w-full rounded-lg border border-[#6b472d] bg-[#291a0f] px-3 ${
                                    isPassword ? 'pr-10' : ''
                                  } text-sm text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74]`}
                                />
                                {isPassword && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setRevealedSecretFields((prev) => ({
                                        ...prev,
                                        [field.id]: !prev[field.id],
                                      }))
                                    }
                                    aria-label={isRevealed ? `Hide ${field.label}` : `Show ${field.label}`}
                                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-md text-[#7c869a] hover:text-white flex items-center justify-center"
                                  >
                                    {isRevealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {gatewayDiagnosticsResult && gatewayDiagnosticsResult.provider === selectedGateway.id && (
                      <div
                        role="status"
                        className={`rounded-lg border p-3 text-xs flex flex-wrap items-center justify-between gap-2 tabular-nums ${
                          gatewayDiagnosticsResult.valid
                            ? 'border-[#2a5440] bg-[#162721] text-[#a7f3d0]'
                            : 'border-[#ef4444]/40 bg-[#2a151b] text-[#fca5a5]'
                        }`}
                      >
                        <span>{gatewayDiagnosticsResult.message}</span>
                        <span className="text-[11px] opacity-80">Checked {gatewayDiagnosticsResult.checkedAt}</span>
                      </div>
                    )}

                    {gatewayError && (
                      <div role="alert" className="rounded-lg border border-[#ef4444]/40 bg-[#2a151b] p-3 text-xs text-[#fca5a5]">
                        {gatewayError}
                      </div>
                    )}

                    {gatewayNotice && (
                      <div role="status" className="rounded-lg border border-[#2a5440] bg-[#162721] p-3 text-xs text-[#a7f3d0]">
                        {gatewayNotice}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#4a311f] pt-3">
                      <p className="max-w-xl text-[11px] leading-relaxed text-[#7c869a]">
                        {gatewayStatus?.staleConfigured?.includes(selectedGateway.id)
                          ? 'Credentials need to be re-entered on this server to restore Pesapal checkout.'
                          : gatewayStatus?.activeGateway === selectedGateway.id
                          ? 'Pesapal is active for checkout. Saving valid credentials keeps it active.'
                          : 'Valid Pesapal credentials are encrypted, saved, and activated for checkout.'}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {(gatewayStatus?.configured[selectedGateway.id] ||
                          gatewayStatus?.staleConfigured?.includes(selectedGateway.id)) && (
                          <button
                            type="button"
                            disabled={Boolean(busyMessage)}
                            onClick={() => void handleDisconnectGatewayCredentials(selectedGateway.id)}
                            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#59262f] bg-[#25171c] hover:bg-[#351f26] px-4 text-xs font-medium text-[#fca5a5] disabled:opacity-60 whitespace-nowrap"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Disconnect keys
                          </button>
                        )}
                        {gatewayStatus?.configured[selectedGateway.id] && (
                          <button
                            type="button"
                            disabled={Boolean(busyMessage)}
                            onClick={() => void handleTestSavedGatewayCredentials()}
                            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#2a5440] bg-[#162721] hover:border-[#34d399] px-4 text-xs font-medium text-[#a7f3d0] disabled:opacity-60 whitespace-nowrap"
                          >
                            Test saved key
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={Boolean(busyMessage)}
                          onClick={() => void handleTestGatewayCredentials()}
                          className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#6b472d] bg-[#291a0f] hover:border-[#fdba74] px-4 text-xs font-medium text-[#d4d9e4] disabled:opacity-60 whitespace-nowrap"
                        >
                          Test connection
                        </button>
                        <button
                          type="submit"
                          disabled={Boolean(busyMessage)}
                          className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#fb923c] px-4 text-xs font-semibold text-[#1f1308] disabled:opacity-60 whitespace-nowrap"
                        >
                          <Check className="h-4 w-4" />
                          {busyMessage?.includes('Validating') ? 'Validating...' : 'Save & activate Pesapal'}
                        </button>
                      </div>
                    </div>
                  </form>
                )}
              </section>
            </div>
          )}

        </div>
      </div>

      {/* Add / Edit Catalog Modal */}
      {isFormOpen && (
        <div
          className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setIsFormOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={editingItem ? 'Edit catalog title' : 'Add catalog title'}
        >
          <form
            onSubmit={handleSaveCatalogForm}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg md:max-w-2xl max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-[#332114] border border-[#234068] p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">
                {editingItem ? `Edit ${editingItem.title}` : 'Add Movie or Series'}
              </h3>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                aria-label="Close form"
                className="w-9 h-9 rounded-full bg-[#332114] text-[#94a3b8] hover:text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {errorBanner && (
              <div className="p-3 rounded-xl bg-[#2a151b] border border-[#ef4444]/40 text-xs text-[#fca5a5] flex items-center justify-between gap-3">
                <span>{errorBanner}</span>
                <button
                  type="button"
                  onClick={() => setErrorBanner(null)}
                  className="text-white/70 hover:text-white shrink-0"
                  aria-label="Dismiss error"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs text-[#9aa5ba] mb-1">
                  {formType === 'music' ? 'Song title (exact name kept)' : 'Title'}
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder={formType === 'music' ? 'Exact song name' : 'HARD TARGET 3'}
                  className="w-full h-10 px-3 rounded-xl bg-[#0e151f] border border-[#242d3e] text-sm text-white"
                />
              </div>

              <div>
                <label className="block text-xs text-[#9aa5ba] mb-1">Type</label>
                <select
                  value={formType}
                  onChange={(e) => {
                    const next = e.target.value as MediaType;
                    setFormType(next);
                    if (next === 'music') {
                      if (!formGenre || formGenre === 'Action' || formGenre === 'Shorts') setFormGenre('Music');
                      if (!formDuration || formDuration === '1h 45m') setFormDuration('Audio');
                      if (!formRating || formRating === 'PG-13' || formRating === 'LIVE') {
                        setFormRating('FREE');
                      }
                    } else if (next === 'short') {
                      if (formDuration === 'Audio') setFormDuration('');
                      if (!formGenre || formGenre === 'Action' || formGenre === 'Music') setFormGenre('Shorts');
                      if (!formRating || formRating === 'PG-13' || formRating === 'LIVE') {
                        setFormRating('FREE');
                      }
                    } else if (next === 'live-tv') {
                      if (formDuration === 'Audio') setFormDuration('');
                      if (formGenre === 'Shorts' || formGenre === 'Music') setFormGenre('Action');
                      if (!formRating || formRating === 'PG-13' || formRating === 'FREE') {
                        setFormRating('LIVE');
                      }
                    } else {
                      if (formDuration === 'Audio') setFormDuration('');
                      if (formGenre === 'Shorts' || formGenre === 'Music') setFormGenre('Action');
                      if (!formRating || formRating === 'FREE' || formRating === 'LIVE') {
                        setFormRating('PG-13');
                      }
                    }
                  }}
                  className="w-full h-10 px-3 rounded-xl bg-[#0e151f] border border-[#242d3e] text-sm text-white"
                >
                  <option value="movie">Movie</option>
                  <option value="series">Series</option>
                  <option value="short">Short Video (2-min Preview)</option>
                  <option value="music">Music (Audio Only)</option>
                </select>
              </div>

              {formType === 'music' && (
                <div>
                  <label className="block text-xs text-[#9aa5ba] mb-1">Artist name</label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={formArtist}
                    onChange={(e) => setFormArtist(e.target.value)}
                    placeholder="Artist name"
                    className="w-full h-10 px-3 rounded-xl bg-[#0e151f] border border-[#242d3e] text-sm text-white"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs text-[#9aa5ba] mb-1">Year</label>
                <input
                  type="number"
                  min={1900}
                  max={2100}
                  value={formYear}
                  onChange={(e) => setFormYear(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#0e151f] border border-[#242d3e] text-sm text-white tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs text-[#9aa5ba] mb-1">Genre</label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {(['Nigerian', 'Action', 'Drama', 'Comedy'] as const).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setFormGenre(preset)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                        formGenre.trim().toLowerCase() === preset.toLowerCase()
                          ? 'bg-[#fb923c] border-[#fb923c] text-[#1f1308]'
                          : 'bg-[#0e151f] border-[#242d3e] text-[#9aa5ba] hover:text-white'
                      }`}
                    >
                      {preset === 'Nigerian' ? 'Nigerians' : preset}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  maxLength={40}
                  value={formGenre}
                  onChange={(e) => setFormGenre(e.target.value)}
                  placeholder={formType === 'music' ? 'Music' : 'Nigerians / Action'}
                  className="w-full h-10 px-3 rounded-xl bg-[#0e151f] border border-[#242d3e] text-sm text-white"
                />
              </div>

              <div>
                <label className="block text-xs text-[#9aa5ba] mb-1">Duration</label>
                <input
                  type="text"
                  maxLength={40}
                  value={formDuration}
                  onChange={(e) => setFormDuration(e.target.value)}
                  placeholder="Auto-detected or e.g. 1h 42m"
                  className="w-full h-10 px-3 rounded-xl bg-[#0e151f] border border-[#242d3e] text-sm text-white"
                />
              </div>

              {formType !== 'music' && (
                <div>
                  <label className="block text-xs text-[#9aa5ba] mb-1">Rating</label>
                  <input
                    type="text"
                    maxLength={20}
                    value={formRating}
                    onChange={(e) => setFormRating(e.target.value)}
                    placeholder={formType === 'live-tv' ? 'LIVE' : 'PG-13'}
                    className="w-full h-10 px-3 rounded-xl bg-[#0e151f] border border-[#242d3e] text-sm text-white"
                  />
                </div>
              )}

              {formType !== 'music' && (
                <div className="sm:col-span-2">
                  <label className="block text-xs text-[#9aa5ba] mb-1">
                    Cast <span className="text-[#6d778a]">(comma-separated, optional)</span>
                  </label>
                  <input
                    type="text"
                    maxLength={500}
                    value={formCast}
                    onChange={(e) => setFormCast(e.target.value)}
                    placeholder="e.g. Jean-Claude Van Damme, Scott Adkins"
                    className="w-full h-10 px-3 rounded-xl bg-[#0e151f] border border-[#242d3e] text-sm text-white"
                  />
                </div>
              )}

              <div className="sm:col-span-2">
                <label className="block text-xs text-[#9aa5ba] mb-1">
                  Synopsis <span className="text-[#6d778a]">(optional description)</span>
                </label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={formSynopsis}
                  onChange={(e) => setFormSynopsis(e.target.value)}
                  placeholder="Short description or storyline..."
                  className="w-full px-3 py-2 rounded-xl bg-[#0e151f] border border-[#242d3e] text-xs text-white resize-y"
                />
              </div>

              <div className="sm:col-span-2 space-y-2 pt-2 border-t border-[#4a311f]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs text-[#9aa5ba] inline-flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5 text-[#fdba74]" />
                    <span>Poster (External URL or Upload)</span>
                  </label>
                  <div className="inline-flex rounded-lg bg-[#0e151f] border border-[#242d3e] p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setPosterInputMode('url')}
                      className={`px-2.5 py-1 rounded-md font-medium inline-flex items-center gap-1 transition-colors ${
                        posterInputMode === 'url'
                          ? 'bg-[#3f2919] text-[#fdba74]'
                          : 'text-[#8e98ad] hover:text-white'
                      }`}
                    >
                      <Link2 className="w-3 h-3" />
                      <span>External URL</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPosterInputMode('upload')}
                      className={`px-2.5 py-1 rounded-md font-medium inline-flex items-center gap-1 transition-colors ${
                        posterInputMode === 'upload'
                          ? 'bg-[#3f2919] text-[#fdba74]'
                          : 'text-[#8e98ad] hover:text-white'
                      }`}
                    >
                      <Upload className="w-3 h-3" />
                      <span>Upload</span>
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  {(() => {
                    const trimmedPoster = formPoster.trim();
                    const normalizedPoster = normalizeGoogleDrivePosterUrl(trimmedPoster);
                    const activePreviewSrc =
                      posterLocalPreview ||
                      (posterUseProxy && isExternalHttpUrl(normalizedPoster)
                        ? getPosterProxyUrl(normalizedPoster)
                        : normalizedPoster);
                    if (!activePreviewSrc || (posterPreviewError && !posterLocalPreview)) {
                      return null;
                    }
                    return (
                      <img
                        key={activePreviewSrc}
                        src={activePreviewSrc}
                        alt={formTitle || 'Poster preview'}
                        referrerPolicy="no-referrer"
                        onLoad={() => {
                          setPosterPreviewError(false);
                          setPosterPreviewErrorMessage(null);
                          setPosterResolving(false);
                        }}
                        onError={() => {
                          if (posterLocalPreview) return;
                          if (isGoogleDriveFolderUrl(trimmedPoster)) {
                            setPosterPreviewErrorMessage(
                              'This is a Google Drive folder link. Open the poster image file itself, set sharing to "Anyone with the link", and copy the file link.'
                            );
                            setPosterPreviewError(true);
                            return;
                          }
                          if (isExternalHttpUrl(trimmedPoster) && !posterUseProxy) {
                            let isValidExternalHost = false;
                            try {
                              isValidExternalHost = new URL(trimmedPoster).hostname.includes('.');
                            } catch {
                              isValidExternalHost = false;
                            }
                            if (!isValidExternalHost) {
                              setPosterPreviewError(true);
                              return;
                            }
                            if (!attemptedPosterResolveRef.current.has(trimmedPoster)) {
                              attemptedPosterResolveRef.current.add(trimmedPoster);
                              setPosterResolving(true);
                              void resolvePosterFromUrl(trimmedPoster)
                                .then((resolved) => {
                                  if (latestPosterInputRef.current !== trimmedPoster) return;
                                  if (
                                    resolved.sourceType === 'webpage' &&
                                    resolved.posterUrl &&
                                    resolved.posterUrl !== trimmedPoster
                                  ) {
                                    setFormPoster(resolved.posterUrl);
                                    if (resolved.posterUrl === normalizedPoster) {
                                      setPosterUseProxy(true);
                                      setPosterResolveNotice('Preview loaded through media proxy.');
                                    } else {
                                      setPosterUseProxy(false);
                                      setPosterResolveNotice(
                                        resolved.posterUrl.length > 500
                                          ? 'Extracted poster URL exceeds 500 chars — previewing, or upload the image directly.'
                                          : resolved.pageTitle
                                          ? `Extracted poster from "${resolved.pageTitle}"`
                                          : 'Extracted poster image from webpage.'
                                      );
                                    }
                                    return;
                                  }
                                  setPosterUseProxy(true);
                                  setPosterResolveNotice('Preview loaded through media proxy.');
                                })
                                .catch((err) => {
                                  if (latestPosterInputRef.current !== trimmedPoster) return;
                                  const msg = err instanceof Error ? err.message : '';
                                  if (msg && !/log in|admin|authentication/i.test(msg)) {
                                    setPosterPreviewErrorMessage(msg);
                                  }
                                  setPosterUseProxy(true);
                                })
                                .finally(() => {
                                  if (latestPosterInputRef.current === trimmedPoster) {
                                    setPosterResolving(false);
                                  }
                                });
                              return;
                            }
                            setPosterUseProxy(true);
                            return;
                          }
                          setPosterPreviewError(true);
                          if (!posterPreviewErrorMessage && activePreviewSrc.startsWith('/api/media/poster-proxy')) {
                            void fetch(activePreviewSrc)
                              .then(async (res) => {
                                if (res.ok) return;
                                const payload = (await res.json().catch(() => ({}))) as { error?: string };
                                if (payload.error && latestPosterInputRef.current === trimmedPoster) {
                                  setPosterPreviewErrorMessage(payload.error);
                                }
                              })
                              .catch(() => undefined);
                          }
                        }}
                        className="w-10 h-14 rounded-lg object-cover border border-[#2c3a54] bg-[#0e151f] shrink-0"
                      />
                    );
                  })()}
                  {posterInputMode === 'url' ? (
                    <input
                      type="text"
                      aria-label="External poster URL"
                      value={formPoster}
                      onChange={(e) => {
                        setPosterLocalPreview(null);
                        setPosterResolveNotice(null);
                        setPosterPreviewError(false);
                        setPosterPreviewErrorMessage(null);
                        setPosterUseProxy(false);
                        setFormPoster(e.target.value);
                      }}
                      placeholder="https://.../poster.jpg, Google Drive link, or movie webpage link"
                      className="w-full h-10 px-3 rounded-xl bg-[#0e151f] border border-[#242d3e] text-xs text-white"
                    />
                  ) : (
                    <label
                      className={`flex-1 h-11 px-3 rounded-xl border border-dashed flex items-center justify-center gap-2 text-xs font-medium transition-colors ${
                        uploadStatus
                          ? 'border-[#234068] bg-[#0e151f] text-[#6d778a] opacity-60 cursor-not-allowed'
                          : 'border-[#2f3d59] bg-[#0e151f] hover:border-[#fdba74] text-white cursor-pointer'
                      }`}
                    >
                      <Upload className="w-4 h-4 text-[#fdba74]" />
                      <span className="truncate">
                        {uploadStatus?.target === 'poster'
                          ? `Uploading poster ${uploadStatus.percent}%`
                          : formPoster.trim()
                          ? 'Replace Uploaded Poster'
                          : 'Choose Poster Image (Any Format)'}
                      </span>
                      <input
                        type="file"
                        accept="image/*,.jpg,.jpeg,.png,.webp,.jfif,.gif,.avif,.bmp,.ico,.svg,.tif,.tiff,.heic,.heif,.apng,.jp2"
                        className="sr-only"
                        disabled={Boolean(uploadStatus)}
                        onChange={(e) =>
                          void handleFileUpload(e, 'image', 'poster', (url) => setFormPoster(url))
                        }
                      />
                    </label>
                  )}
                </div>
                {posterResolving && (
                  <p className="text-[11px] text-[#8e98ad]">Resolving poster preview…</p>
                )}
                {!posterResolving && posterResolveNotice && !posterPreviewError && (
                  <p className="text-[11px] text-[#a7f3d0]">{posterResolveNotice}</p>
                )}
                {posterPreviewError && !posterLocalPreview && !posterResolving && formPoster.trim() && (
                  <p className="text-[11px] text-[#fca5a5]">
                    {posterPreviewErrorMessage ||
                      'Poster preview could not load — upload a poster image or check the URL.'}
                  </p>
                )}
                {formPoster.trim() === '/images/wanluo-movies-logo.png' && !posterLocalPreview && (
                  <p className="text-[11px] text-[#fdba74]">
                    Currently using the site logo — upload a real poster image above.
                  </p>
                )}
                {mergedStorageAssets.some((asset) => asset.kind === 'image') && (
                  <div className="space-y-1">
                    <p className="text-[10px] text-[#7c869a]">Uploaded posters in storage</p>
                    <div className="flex items-center gap-1.5 overflow-x-auto py-1">
                      {mergedStorageAssets
                        .filter((asset) => asset.kind === 'image')
                        .slice(0, 16)
                        .map((asset) => (
                          <button
                            key={asset.id}
                            type="button"
                            onClick={() => {
                              setPosterLocalPreview(null);
                              setPosterResolveNotice(null);
                              setPosterPreviewError(false);
                              setPosterPreviewErrorMessage(null);
                              setPosterUseProxy(false);
                              setFormPoster(asset.url);
                            }}
                            title={asset.name}
                            className={`w-9 h-13 rounded overflow-hidden shrink-0 border-2 bg-[#0e151f] ${
                              formPoster.trim() === asset.url
                                ? 'border-[#fdba74]'
                                : 'border-transparent opacity-75 hover:opacity-100'
                            }`}
                          >
                            <ResilientPosterImage
                              src={asset.url}
                              alt={asset.name}
                              className="w-full h-full object-cover"
                            />
                          </button>
                        ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="sm:col-span-2 space-y-2 pt-2 border-t border-[#4a311f]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs text-[#9aa5ba] inline-flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-[#fdba74]" />
                    <span>
                      {formType === 'music'
                        ? 'Song Audio Link or Upload (Audio Only)'
                        : 'Watch / Stream Link (External URL or Upload)'}
                    </span>
                  </label>
                  <label className="h-8 px-3 rounded-lg bg-[#3f2919] hover:bg-[#4d321f] border border-[#2c3a54] text-[11px] font-medium text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
                    <Upload className="w-3.5 h-3.5 text-[#fdba74]" />
                    <span>
                      {uploadStatus?.target === 'stream'
                        ? `Uploading ${uploadStatus.percent}%`
                        : formType === 'music'
                        ? 'Upload Audio'
                        : 'Upload Video'}
                    </span>
                    <input
                      type="file"
                      accept={
                        formType === 'music'
                          ? '.mp3,.wav,.aac,.m4a,.ogg,.flac,audio/*'
                          : 'video/mp4,video/webm,video/quicktime,video/ogg,.m4v'
                      }
                      className="sr-only"
                      disabled={Boolean(uploadStatus)}
                      onChange={(e) =>
                        void handleFileUpload(
                          e,
                          formType === 'music' ? 'audio' : 'video',
                          'stream',
                          (url) => {
                            setFormStreamUrl(url);
                            if (!formDownloadUrl.trim() || formType === 'music') {
                              setFormDownloadUrl(url);
                            }
                          }
                        )
                      }
                    />
                  </label>
                </div>
                <input
                  type="text"
                  maxLength={1000}
                  value={formStreamUrl}
                  onChange={(e) => {
                    setFormStreamUrl(e.target.value);
                    if (formType === 'music') {
                      setFormDownloadUrl(e.target.value);
                    }
                  }}
                  placeholder={
                    formType === 'music'
                      ? 'https://.../song.mp3 or upload audio above'
                      : 'https://... (YouTube, MP4, stream URL) or /api/media/r2?...'
                  }
                  className="w-full h-10 px-3 rounded-xl bg-[#0e151f] border border-[#242d3e] text-xs text-white"
                />
                {formType !== 'music' && (
                  <DriveToMp4Button
                    url={formStreamUrl}
                    variant="dark"
                    onConverted={(mp4Path) => {
                      setFormStreamUrl(mp4Path);
                      if (!formDownloadUrl.trim() || formDownloadUrl.trim() === formStreamUrl.trim()) {
                        setFormDownloadUrl(mp4Path);
                      }
                    }}
                  />
                )}
              </div>

              {formType === 'movie' && (
                <div className="sm:col-span-2 space-y-2 pt-2 border-t border-[#4a311f]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs text-[#9aa5ba] inline-flex items-center gap-1.5">
                      <Link2 className="w-3.5 h-3.5 text-[#fdba74]" />
                      <span>Direct Download Link (Optional if different from stream)</span>
                    </label>
                    <label className="h-8 px-3 rounded-lg bg-[#3f2919] hover:bg-[#4d321f] border border-[#2c3a54] text-[11px] font-medium text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
                      <Upload className="w-3.5 h-3.5 text-[#fdba74]" />
                      <span>
                        {uploadStatus?.target === 'download'
                          ? `Uploading ${uploadStatus.percent}%`
                          : 'Upload Download File'}
                      </span>
                      <input
                        type="file"
                        accept="video/mp4,video/webm,video/quicktime,video/ogg,video/mpeg,.m4v,.mpg,.mpeg"
                        className="sr-only"
                        disabled={Boolean(uploadStatus)}
                        onChange={(e) =>
                          void handleFileUpload(e, 'video', 'download', (url) => {
                            setFormDownloadUrl(url);
                            if (!formStreamUrl.trim()) {
                              setFormStreamUrl(url);
                            }
                          })
                        }
                      />
                    </label>
                  </div>
                  <input
                    type="text"
                    maxLength={1000}
                    value={formDownloadUrl}
                    onChange={(e) => setFormDownloadUrl(e.target.value)}
                    placeholder="https://.../movie.mp4 or /api/media/r2?..."
                    className="w-full h-10 px-3 rounded-xl bg-[#0e151f] border border-[#242d3e] text-xs text-white"
                  />
                  <DriveToMp4Button
                    url={formDownloadUrl}
                    variant="dark"
                    onConverted={(mp4Path) => setFormDownloadUrl(mp4Path)}
                  />
                </div>
              )}

              {formType === 'series' && (
                <div className="sm:col-span-2 space-y-2.5 pt-2 border-t border-[#4a311f]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">
                      Episodes ({formEpisodes.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setFormEpisodes((prev) => [
                          ...prev,
                          {
                            number: prev.length + 1,
                            title: `Episode ${prev.length + 1}`,
                            duration: '45m',
                            synopsis: 'New episode synopsis.',
                            streamUrl: '',
                            downloadUrl: '',
                          },
                        ])
                      }
                      className="text-xs font-medium text-[#fdba74] hover:text-[#fca86b]"
                    >
                      + Add Episode
                    </button>
                  </div>
                  {formEpisodes.map((ep, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-xl bg-[#0e151f] border border-[#222d40] space-y-2"
                    >
                      <div className="grid grid-cols-12 gap-2 items-center">
                        <input
                          type="text"
                          maxLength={120}
                          value={ep.title}
                          onChange={(e) => {
                            const next = [...formEpisodes];
                            next[idx] = { ...ep, title: e.target.value };
                            setFormEpisodes(next);
                          }}
                          placeholder="Episode title"
                          className="col-span-7 h-9 px-2.5 rounded-lg bg-[#332114] border border-[#242d3e] text-xs text-white"
                        />
                        <input
                          type="text"
                          maxLength={40}
                          value={ep.duration}
                          onChange={(e) => {
                            const next = [...formEpisodes];
                            next[idx] = { ...ep, duration: e.target.value };
                            setFormEpisodes(next);
                          }}
                          placeholder="45m"
                          className="col-span-3 h-9 px-2.5 rounded-lg bg-[#332114] border border-[#242d3e] text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setFormEpisodes((prev) =>
                              prev
                                .filter((_, i) => i !== idx)
                                .map((item, i) => ({ ...item, number: i + 1 }))
                            )
                          }
                          aria-label="Remove episode"
                          className="col-span-2 h-9 rounded-lg bg-[#25171c] text-[#fca5a5] flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <input
                        type="text"
                        maxLength={500}
                        value={ep.synopsis ?? ''}
                        onChange={(e) => {
                          const next = [...formEpisodes];
                          next[idx] = { ...ep, synopsis: e.target.value };
                          setFormEpisodes(next);
                        }}
                        placeholder="Episode synopsis (optional)"
                        className="w-full h-8 px-2.5 rounded-lg bg-[#332114] border border-[#242d3e] text-[11px] text-white"
                      />

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            maxLength={1000}
                            value={ep.streamUrl ?? ''}
                            onChange={(e) => {
                              const next = [...formEpisodes];
                              next[idx] = { ...ep, streamUrl: e.target.value };
                              setFormEpisodes(next);
                            }}
                            placeholder="Episode stream link"
                            className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[#332114] border border-[#242d3e] text-[11px] text-white"
                          />
                          <label className="h-8 px-2.5 rounded-lg bg-[#3f2919] hover:bg-[#4d321f] text-[11px] text-white inline-flex items-center gap-1 cursor-pointer shrink-0">
                            <Upload className="w-3 h-3 text-[#fdba74]" />
                            <span>
                              {uploadStatus?.target === `ep-stream-${idx}`
                                ? `${uploadStatus.percent}%`
                                : 'Video'}
                            </span>
                            <input
                              type="file"
                              accept="video/mp4,video/webm,video/quicktime,video/ogg,video/mpeg,.m4v,.mpg,.mpeg"
                              className="sr-only"
                              onChange={(e) =>
                                void handleFileUpload(
                                  e,
                                  'video',
                                  `ep-stream-${idx}`,
                                  (url) => {
                                    setFormEpisodes((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? {
                                              ...item,
                                              streamUrl: url,
                                              downloadUrl: item.downloadUrl || url,
                                            }
                                          : item
                                      )
                                    );
                                  }
                                )
                              }
                            />
                          </label>
                        </div>
                        <div className="sm:col-span-2 flex flex-wrap gap-2">
                          <DriveToMp4Button
                            url={ep.streamUrl ?? ''}
                            variant="dark"
                            compact
                            onConverted={(mp4Path) => {
                              setFormEpisodes((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? {
                                        ...item,
                                        streamUrl: mp4Path,
                                        downloadUrl:
                                          !item.downloadUrl || item.downloadUrl === item.streamUrl
                                            ? mp4Path
                                            : item.downloadUrl,
                                      }
                                    : item
                                )
                              );
                            }}
                          />
                        </div>

                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            maxLength={1000}
                            value={ep.downloadUrl ?? ''}
                            onChange={(e) => {
                              const next = [...formEpisodes];
                              next[idx] = { ...ep, downloadUrl: e.target.value };
                              setFormEpisodes(next);
                            }}
                            placeholder="Episode direct download link"
                            className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[#332114] border border-[#242d3e] text-[11px] text-white"
                          />
                          <label className="h-8 px-2.5 rounded-lg bg-[#3f2919] hover:bg-[#4d321f] text-[11px] text-white inline-flex items-center gap-1 cursor-pointer shrink-0">
                            <Upload className="w-3 h-3 text-[#fdba74]" />
                            <span>
                              {uploadStatus?.target === `ep-dl-${idx}`
                                ? `${uploadStatus.percent}%`
                                : 'Direct'}
                            </span>
                            <input
                              type="file"
                              accept="video/mp4,video/webm,video/quicktime,video/ogg,video/mpeg,.m4v,.mpg,.mpeg"
                              className="sr-only"
                              onChange={(e) =>
                                void handleFileUpload(e, 'video', `ep-dl-${idx}`, (url) => {
                                  setFormEpisodes((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, downloadUrl: url } : item
                                    )
                                  );
                                })
                              }
                            />
                          </label>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {formType !== 'music' && (
              <div className="space-y-3">
                <label className="flex items-center gap-2.5 rounded-xl border border-[#234068] bg-[#0e151f] px-3.5 py-2.5 text-xs font-medium text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formFeatured}
                    onChange={(e) => setFormFeatured(e.target.checked)}
                    className="h-4 w-4 accent-[#fdba74]"
                  />
                  <Sparkles className="w-3.5 h-3.5 text-[#fdba74] shrink-0" />
                  <span>Feature this title on the Home Hero carousel</span>
                </label>

                {(formType === 'movie' || formType === 'series') && (
                  <div className="rounded-xl border border-[#234068] bg-[#0e151f] p-3.5 space-y-2.5">
                    <p className="text-xs font-semibold text-white">
                      Release Placement &amp; Agent 3-Day Window
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'public', label: 'Public Now (Home)' },
                          { id: 'exclusive-3d', label: 'Agent 3-Day Exclusive' },
                          { id: 'exclusive-custom', label: 'Custom Release Time' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setFormAgentMode(opt.id);
                            if (opt.id === 'exclusive-custom' && !formAgentExclusiveUntilInput) {
                              setFormAgentExclusiveUntilInput(
                                toDateTimeLocalInput(Date.now() + 3 * 24 * 60 * 60 * 1000)
                              );
                            }
                          }}
                          className={`h-9 px-2.5 rounded-lg border text-[11px] font-medium transition-colors ${
                            formAgentMode === opt.id
                              ? 'bg-[#fb923c]/15 border-[#fdba74] text-[#fdba74]'
                              : 'bg-[#332114] border-[#242d3e] text-[#9aa5ba] hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {formAgentMode !== 'public' && (
                      <div className="space-y-2 pt-1">
                        {formAgentMode === 'exclusive-custom' && (
                          <div className="space-y-1">
                            <label className="text-[11px] text-[#9aa5ba]">
                              Release to Public After
                            </label>
                            <input
                              type="datetime-local"
                              value={formAgentExclusiveUntilInput}
                              onChange={(e) => setFormAgentExclusiveUntilInput(e.target.value)}
                              className="w-full h-9 px-2.5 rounded-lg bg-[#332114] border border-[#242d3e] text-xs text-white"
                            />
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-3">
                          <span className="text-[11px] text-[#9aa5ba]">Auto-release targets:</span>
                          {(['home', 'nigerian', 'action'] as const).map((target) => {
                            const checked = formAgentTargets.includes(target);
                            return (
                              <label
                                key={target}
                                className="inline-flex items-center gap-1.5 text-[11px] text-white cursor-pointer capitalize"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setFormAgentTargets((prev) =>
                                      prev.includes(target)
                                        ? prev.filter((t) => t !== target)
                                        : [...prev, target]
                                    )
                                  }
                                  className="h-3.5 w-3.5 accent-[#fdba74]"
                                />
                                <span>{target === 'nigerian' ? 'Nigerians' : target === 'action' ? 'Action' : 'Home'}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={Boolean(uploadStatus)}
              className="w-full h-11 rounded-full bg-[#fb923c] disabled:opacity-60 text-[#1f1308] text-sm font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              <span>{editingItem ? 'Save Changes' : 'Create Title'}</span>
            </button>
          </form>
        </div>
      )}
      {editingUserModalTarget && (
        <AdminUserEditModal
          user={editingUserModalTarget}
          adminUid={adminUid}
          catalog={catalog}
          pricingPlans={pricingPlans}
          onClose={() => setEditingUserModalTarget(null)}
          onRunAction={runAction}
        />
      )}
      {agentModalState.open && (
        <AdminAgentModal
          agent={agentModalState.agent}
          adminUid={adminUid}
          adminEmail={adminEmail}
          onClose={() => setAgentModalState({ open: false, agent: null })}
          onRefresh={onRefreshAgentRegistrations}
          onRunAction={runAction}
        />
      )}
      {subscriptionModalState.open && (
        <AdminSubscriptionModal
          subscription={subscriptionModalState.subscription}
          users={users}
          catalog={catalog}
          pricingPlans={pricingPlans}
          onClose={() => setSubscriptionModalState({ open: false, subscription: null })}
          onRunAction={runAction}
        />
      )}

      {assetTargetPicker && (
        <div
          className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setAssetTargetPicker(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Attach stored file to title"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-[#332114] border border-[#234068] p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-display text-base font-bold text-white">
                  Use File in Catalog Title
                </h3>
                <p className="text-xs text-[#8e98ad] truncate mt-0.5">{assetTargetPicker.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setAssetTargetPicker(null)}
                aria-label="Close file attachment modal"
                className="w-8 h-8 rounded-full bg-[#332114] text-[#94a3b8] hover:text-white flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="space-y-1.5">
                <label htmlFor="asset-target-title" className="text-xs font-medium text-white">
                  Attach to Existing Title
                </label>
                <select
                  id="asset-target-title"
                  value={assetTargetCatalogId}
                  onChange={(e) => setAssetTargetCatalogId(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#0e151f] border border-[#242d3e] text-xs text-white focus:outline-none focus:border-[#fdba74]"
                >
                  {catalog.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title} ({item.type})
                    </option>
                  ))}
                </select>
              </div>

              {assetTargetPicker.kind !== 'image' && (
                <div className="space-y-1.5">
                  <label htmlFor="asset-target-field" className="text-xs font-medium text-white">
                    Target Field
                  </label>
                  <select
                    id="asset-target-field"
                    value={assetTargetField}
                    onChange={(e) =>
                      setAssetTargetField(e.target.value as 'both' | 'stream' | 'download')
                    }
                    className="w-full h-10 px-3 rounded-xl bg-[#0e151f] border border-[#242d3e] text-xs text-white focus:outline-none focus:border-[#fdba74]"
                  >
                    <option value="both">Stream &amp; Download URL</option>
                    <option value="stream">Stream URL only</option>
                    <option value="download">Download URL only</option>
                  </select>
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-[#4a311f]">
              <button
                type="button"
                onClick={() => applyAssetToTitleTarget('existing')}
                className="flex-1 h-10 rounded-full bg-[#fb923c] text-[#1f1308] text-xs font-semibold"
              >
                Attach &amp; Edit Title
              </button>
              <button
                type="button"
                onClick={() => applyAssetToTitleTarget('new')}
                className="flex-1 h-10 rounded-full bg-[#3f2919] hover:bg-[#4d321f] border border-[#2c3a54] text-white text-xs font-medium"
              >
                Create New Title
              </button>
            </div>
          </div>
        </div>
      )}

      {perMovieGrantTarget && (
        <div
          className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setPerMovieGrantTarget(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Select title for Per Movie pass"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-[#332114] border border-[#234068] p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-white">
                  Unlock Movie for {perMovieGrantTarget.user.displayName}
                </h3>
                <p className="text-xs text-[#8e98ad] mt-0.5">
                  Choose which title to unlock with {perMovieGrantTarget.plan.label}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPerMovieGrantTarget(null)}
                aria-label="Cancel movie pass grant"
                className="w-8 h-8 rounded-full bg-[#332114] text-[#94a3b8] hover:text-white flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="per-movie-grant-select" className="text-xs font-medium text-white">
                Movie or Series
              </label>
              <select
                id="per-movie-grant-select"
                value={perMovieSelectedId}
                onChange={(e) => setPerMovieSelectedId(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#0e151f] border border-[#242d3e] text-xs text-white focus:outline-none focus:border-[#fdba74]"
              >
                {catalog
                  .filter((c) => c.type !== 'music' && c.type !== 'live-tv')
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title} ({item.type})
                    </option>
                  ))}
              </select>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#4a311f]">
              <button
                type="button"
                onClick={() => setPerMovieGrantTarget(null)}
                className="h-10 px-4 rounded-full bg-[#3f2919] hover:bg-[#4d321f] text-xs font-medium text-[#b7c0d1]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const selectable = catalog.filter(
                    (c) => c.type !== 'music' && c.type !== 'live-tv'
                  );
                  const chosen =
                    selectable.find((c) => c.id === perMovieSelectedId) ?? selectable[0];
                  const target = perMovieGrantTarget;
                  setPerMovieGrantTarget(null);
                  if (!chosen) {
                    setErrorBanner('Add a movie or series in Catalog before granting a Per Movie pass.');
                    return;
                  }
                  void runAction(`Unlocking ${chosen.title} for ${target.user.displayName}...`, () =>
                    adminGrantUserPass(target.user, target.plan.id, target.plan, {
                      movieId: chosen.id,
                      movieTitle: chosen.title,
                      plan: target.plan,
                    })
                  );
                }}
                className="h-10 px-5 rounded-full bg-[#fb923c] text-[#1f1308] text-xs font-semibold"
              >
                Grant Movie Pass
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
