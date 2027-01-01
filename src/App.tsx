import { useCallback, useMemo, useRef, useState, useEffect, type CSSProperties } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  CATALOG_ITEMS,
  CatalogItem,
  isActionCatalogItem,
  isNigerianCatalogItem,
  type MediaType,
  RETIRED_DEFAULT_CATALOG_IDS,
} from './data/catalog';
import { STARTIMES_DECODER_CHANNELS } from './data/startimesChannels';
import { auth } from './firebase';
import {
  DEFAULT_POST_OPEN_SOUNDTRACK_URL,
  DEFAULT_SITE_APPEARANCE,
  MUTED_SOUNDTRACK_SENTINEL,
  type NavigationItem,
  sanitizeSiteAppearance,
  SITE_FONT_PRESETS,
  SiteAppearanceSettings,
} from './data/siteAppearance';
import {
  activateUgandaSubscription,
  type ActivatedUgandaSubscriptionResult,
  adminSavePosterOrder,
  adminSavePricingPlans,
  adminUpdateSiteAppearance,
  cancelUgandaSubscription,
  cleanupLegacyDefaultCatalog,
  DEFAULT_PRICING_PLANS,
  DEFAULT_UGANDA_PRICES,
  deleteCatalogItem,
  ensureUserProfile,
  fetchCatalogOnce,
  fetchPricingPlansOnce,
  fetchServerAgentMovies,
  fetchServerAgentRegistrations,
  fetchSiteAppearanceOnce,
  getDefaultDurationMinutesForPlan,
  inferPlanAccessType,
  isAgentPlanIdentity,
  isBootstrappedAdminEmail,
  isFirestorePermissionDenied,
  isWatchOnlyPlan,
  type PlanAccessType,
  PricingPlan,
  pricingPlansToPriceMap,
  sanitizePricingPlanId,
  AgentRegistrationRecord,
  StorageAssetRecord,
  SubscriptionRecord,
  subscribeToAdminStatus,
  subscribeToAgentRegistrations,
  subscribeToSiteAppearance,
  subscribeToAllSubscriptions,
  subscribeToAllUsers,
  subscribeToCatalog,
  subscribeToPricingPlans,
  subscribeToStorageAssets,
  subscribeToUserProfile,
  subscribeToUserSubscriptions,
  syncExpiredUnlockedMovies,
  type UgandaPlanId,
  updateUserDownloads,
  updateUserWatchlist,
  UserProfile,
} from './services/firestoreService';
import { Header } from './components/Header';
import { PosterGrid } from './components/PosterGrid';
import { sortCatalogWithOrderedParts } from './utils/mediaPart';
import { StarTimesDecoder } from './components/StarTimesDecoder';
import { AgentPage } from './components/AgentPage';
import { BottomNav, NavTab } from './components/BottomNav';
import { DesktopSidebar } from './components/DesktopSidebar';
import { DetailModal, type WatchDisplayMode } from './components/DetailModal';
import { SubscribeModal, type AutoStartCheckoutDraft, type ConfirmedCustomPaymentReceipt } from './components/SubscribeModal';
import { AuthModal } from './components/AuthModal';
import { AdminDashboard } from './components/AdminDashboard';
import { InitialGatewaySetupModal } from './components/InitialGatewaySetupModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallPrompt } from './components/PWAInstallButton';
import { OpeningAdOverlay } from './components/OpeningAdOverlay';
import { LiveTvPhoneModal } from './components/LiveTvPhoneModal';
import {
  adminDeleteLiveTvPhone,
  fetchServerLiveTvPhones,
  type LiveTvPhoneRecord,
  readStoredLiveTvPhone,
  subscribeToLiveTvPhones,
} from './services/liveTvPhoneService';
import { fetchAdminServerSubscriptions } from './services/serverSubscriptionsService';
import { trackReferralCode } from './services/referralService';
import {
  clearPendingPaymentState,
  fetchActivePaymentGateway,
  fetchPaymentGatewayAdminStatus,
  fetchPaymentGatewaySetupState,
  PaymentApiError,
  readPendingPaymentState,
  savePendingPaymentState,
  startPaymentGatewayCheckout,
  verifyPaymentGatewayCheckout,
  type CheckoutPlanId,
  type PaymentGatewaySetupState,
} from './services/paymentGatewayService';
import type { ActivePaymentGateway } from './data/paymentGateways';
import { useResolvedDurations } from './hooks/useResolvedDurations';
import { useViewerHeartbeat } from './hooks/useViewerHeartbeat';
import {
  fetchSiteLayout,
  readCachedSiteLayout,
  saveSiteLayout,
  type SiteLayoutState,
  writeCachedSiteLayout,
} from './services/siteLayoutService';
import { sortItemsByPosterOrder } from './components/AdminPosterOrderPanel';
import {
  classifyPaymentFailure,
  isInsufficientBalanceFailure,
  type PaymentFailureNotice,
} from './utils/paymentFailure';
import {
  apiSavePosterOrder,
  apiSaveSiteAppearance,
} from './services/neonFirestoreApi';

interface LocalVerifiedPassCache {
  timedPass?: {
    activePlanId: string;
    activePlanLabel: string;
    passExpiresAtMs: number;
    isUnlimited: boolean;
    activatedAtMs: number;
  };
  musicUploadExpiresAtMs?: number;
  perMovieUnlocks: Record<string, number>;
  subscriptions: SubscriptionRecord[];
}

const EMPTY_LOCAL_VERIFIED_PASSES: LocalVerifiedPassCache = {
  perMovieUnlocks: {},
  subscriptions: [],
};

function getLocalVerifiedPassStorageKey(uid: string): string {
  return `wanluomovies-verified-passes-v1:${uid}`;
}

function readLocalVerifiedPasses(uid?: string | null): LocalVerifiedPassCache {
  if (!uid || typeof window === 'undefined') return EMPTY_LOCAL_VERIFIED_PASSES;
  try {
    const raw = window.localStorage.getItem(getLocalVerifiedPassStorageKey(uid));
    if (!raw) return EMPTY_LOCAL_VERIFIED_PASSES;
    const parsed = JSON.parse(raw) as Partial<LocalVerifiedPassCache> | null;
    if (!parsed || typeof parsed !== 'object') return EMPTY_LOCAL_VERIFIED_PASSES;
    const now = Date.now();
    const timedPass =
      parsed.timedPass &&
      typeof parsed.timedPass.activePlanId === 'string' &&
      typeof parsed.timedPass.passExpiresAtMs === 'number' &&
      (parsed.timedPass.isUnlimited || parsed.timedPass.passExpiresAtMs > now)
        ? parsed.timedPass
        : undefined;
    const perMovieUnlocks: Record<string, number> = {};
    if (parsed.perMovieUnlocks && typeof parsed.perMovieUnlocks === 'object') {
      for (const [movieId, exp] of Object.entries(parsed.perMovieUnlocks)) {
        if (typeof exp === 'number' && (exp === 0 || exp > now)) {
          perMovieUnlocks[movieId] = exp;
        }
      }
    }
    const musicUploadExpiresAtMs =
      typeof parsed.musicUploadExpiresAtMs === 'number' && parsed.musicUploadExpiresAtMs > now
        ? parsed.musicUploadExpiresAtMs
        : undefined;
    const subscriptions = Array.isArray(parsed.subscriptions)
      ? parsed.subscriptions.filter(
          (sub): sub is SubscriptionRecord =>
            Boolean(sub && typeof sub.id === 'string' && typeof sub.planId === 'string')
        )
      : [];
    return { timedPass, musicUploadExpiresAtMs, perMovieUnlocks, subscriptions };
  } catch {
    return EMPTY_LOCAL_VERIFIED_PASSES;
  }
}

function writeLocalVerifiedPasses(uid: string, cache: LocalVerifiedPassCache): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getLocalVerifiedPassStorageKey(uid), JSON.stringify(cache));
  } catch {
    // Ignore storage quota errors
  }
}

function clearLocalVerifiedPassesStorage(uid: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(getLocalVerifiedPassStorageKey(uid));
  } catch {
    // Ignore storage quota errors
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [activeNavItemId, setActiveNavItemId] = useState<string>('home');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGenre, setSelectedGenre] = useState('All');
  const [showWatchlistOnly, setShowWatchlistOnly] = useState(false);
  const [showDownloadedOnly, setShowDownloadedOnly] = useState(false);

  const [selectedItem, setSelectedItem] = useState<CatalogItem | null>(null);
  const [watchMode, setWatchMode] = useState<WatchDisplayMode>('full');
  const [autoPlayNonce, setAutoPlayNonce] = useState(0);
  const [isSubscribeOpen, setIsSubscribeOpen] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [isAdminOpen, setIsAdminOpen] = useState(false);
  const [adminInitialCatalogType, setAdminInitialCatalogType] = useState<MediaType | null>(null);
  const [isGatewaySetupOpen, setIsGatewaySetupOpen] = useState(false);
  const isCheckoutRelayFrame =
    typeof window !== 'undefined' &&
    window.self !== window.top &&
    window.name === 'calmaleng-checkout-frame';
  const [showOpeningAd, setShowOpeningAd] = useState(!isCheckoutRelayFrame);
  const [isInitialContentReady, setIsInitialContentReady] = useState(false);
  const postOpenAudioRef = useRef<HTMLAudioElement | null>(null);
  const postOpenAudioDoneRef = useRef(false);
  const postOpenAudioUnlockedRef = useRef(false);
  const stopPostOpenAudioRef = useRef<() => void>(() => {});
  const startPostOpenAudioRef = useRef<() => void>(() => {});
  const showOpeningAdRef = useRef(showOpeningAd);
  showOpeningAdRef.current = showOpeningAd;
  const isAdminOpenRef = useRef(isAdminOpen);
  isAdminOpenRef.current = isAdminOpen;
  const isMediaWatchActiveRef = useRef(false);
  const [siteLayout, setSiteLayout] = useState<SiteLayoutState>(
    () => readCachedSiteLayout() ?? { hasSaved: false, posterOrderIds: [], updatedAtMs: 0 }
  );
  const [pendingAutoStartDraft, setPendingAutoStartDraft] = useState<AutoStartCheckoutDraft | null>(null);
  const [preferredSubscribePlan, setPreferredSubscribePlan] = useState<CheckoutPlanId | null>(null);
  const [confirmedCustomReceipt, setConfirmedCustomReceipt] = useState<ConfirmedCustomPaymentReceipt | null>(null);
  const [paymentFailureNotice, setPaymentFailureNotice] = useState<PaymentFailureNotice | null>(null);
  const [checkoutTargetMovie, setCheckoutTargetMovie] = useState<{ id: string; title: string } | null>(null);
  const [pendingAutoWatch, setPendingAutoWatch] = useState<{ id: string; title?: string } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [gatewaySetupState, setGatewaySetupState] = useState<PaymentGatewaySetupState | null>(null);
  const [activePaymentGateway, setActivePaymentGateway] = useState<ActivePaymentGateway | null>(null);
  const [isGatewayLoading, setIsGatewayLoading] = useState(false);
  const [gatewayLoadError, setGatewayLoadError] = useState<string | null>(null);
  const openSubscribeRef = useRef<
    (targetMovie?: CatalogItem | { id: string; title: string } | null, preferredPlan?: CheckoutPlanId) => void
  >(() => {});
  const isSubscribeOpenRef = useRef(isSubscribeOpen);
  isSubscribeOpenRef.current = isSubscribeOpen;
  const isModalIframePollingRef = useRef(false);
  const activePaymentGatewayRef = useRef(activePaymentGateway);
  activePaymentGatewayRef.current = activePaymentGateway;
  const catalogItemsRef = useRef<CatalogItem[]>([]);
  const activeSelectedItemRef = useRef<CatalogItem | null>(null);
  const lastSyncedExpiredKeyRef = useRef<string>('');
  const handleWatchNowRef = useRef<
    (receipt: ConfirmedCustomPaymentReceipt, options?: { autoUnlocked?: boolean }) => void
  >(() => {});

  // Firebase Auth & Profile State
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  useViewerHeartbeat({
    activeTab,
    watchingItem: selectedItem,
    user: currentUser,
    disabled: isCheckoutRelayFrame,
  });

  // Capture ?ref=CODE on initial load and attribute once the user signs in
  useEffect(() => {
    if (typeof window === 'undefined' || isCheckoutRelayFrame) return;
    const params = new URLSearchParams(window.location.search);
    const refParam = (params.get('ref') || '').trim().toUpperCase();
    if (/^[A-Z0-9]{8}$/.test(refParam)) {
      try {
        window.sessionStorage.setItem('wanluomovies-pending-ref-v1', refParam);
      } catch {
        // Ignore storage errors
      }
    }
  }, [isCheckoutRelayFrame]);

  useEffect(() => {
    if (typeof window === 'undefined' || isCheckoutRelayFrame) return;
    if (!currentUser || currentUser.isAnonymous) return;
    let pendingRef = '';
    try {
      pendingRef = (window.sessionStorage.getItem('wanluomovies-pending-ref-v1') || '').trim().toUpperCase();
    } catch {
      return;
    }
    if (!/^[A-Z0-9]{8}$/.test(pendingRef)) return;
    void trackReferralCode(pendingRef)
      .then((result) => {
        if (!result.ok) return;
        try {
          window.sessionStorage.removeItem('wanluomovies-pending-ref-v1');
        } catch {
          // Ignore storage errors
        }
      })
      .catch(() => {
        // Leave pending ref for retry on next load
      });
  }, [currentUser, isCheckoutRelayFrame]);

  // Firestore & Server Collections State
  const [firestoreCatalog, setFirestoreCatalog] = useState<CatalogItem[] | null>(null);
  const [serverAgentMovies, setServerAgentMovies] = useState<CatalogItem[]>([]);
  const [userSubscriptions, setUserSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [localVerifiedPasses, setLocalVerifiedPasses] = useState<LocalVerifiedPassCache>(
    EMPTY_LOCAL_VERIFIED_PASSES
  );
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [allSubscriptions, setAllSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [serverSubscriptions, setServerSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [storageAssets, setStorageAssets] = useState<StorageAssetRecord[]>([]);
  const [firestoreAgentRegs, setFirestoreAgentRegs] = useState<AgentRegistrationRecord[]>([]);
  const [serverAgentRegs, setServerAgentRegs] = useState<AgentRegistrationRecord[]>([]);
  const [firestoreLiveTvPhones, setFirestoreLiveTvPhones] = useState<LiveTvPhoneRecord[]>([]);
  const [serverLiveTvPhones, setServerLiveTvPhones] = useState<LiveTvPhoneRecord[]>([]);
  const [loadingLiveTvPhones, setLoadingLiveTvPhones] = useState(false);
  const [pendingLiveTvChannel, setPendingLiveTvChannel] = useState<CatalogItem | null>(null);
  const [adminSyncErrors, setAdminSyncErrors] = useState<Record<string, string>>({});
  const adminSyncError = useMemo(() => {
    const messages = Object.values(adminSyncErrors).filter(Boolean);
    return messages.length > 0 ? messages.join(' • ') : null;
  }, [adminSyncErrors]);
  const [unlockToast, setUnlockToast] = useState<string | null>(null);
  const unlockToastTimerRef = useRef<number | null>(null);
  const showUnlockToast = useCallback((message: string) => {
    setUnlockToast(message);
    if (typeof window !== 'undefined') {
      if (unlockToastTimerRef.current !== null) {
        window.clearTimeout(unlockToastTimerRef.current);
      }
      unlockToastTimerRef.current = window.setTimeout(() => {
        setUnlockToast(null);
        unlockToastTimerRef.current = null;
      }, 5000);
    }
  }, []);
  useEffect(() => {
    return () => {
      if (unlockToastTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(unlockToastTimerRef.current);
      }
    };
  }, []);
  const [pricingPlans, setPricingPlans] = useState<PricingPlan[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem('wanluo-cached-pricing-plans-v7');
        if (raw) {
          const parsed = JSON.parse(raw) as unknown;
          if (
            Array.isArray(parsed) &&
            parsed.every(
              (item) =>
                item &&
                typeof item === 'object' &&
                typeof (item as PricingPlan).id === 'string' &&
                typeof (item as PricingPlan).label === 'string' &&
                typeof (item as PricingPlan).subtitle === 'string' &&
                typeof (item as PricingPlan).priceUgx === 'number' &&
                Number.isInteger((item as PricingPlan).priceUgx) &&
                (item as PricingPlan).priceUgx >= 1
            )
          ) {
            return parsed as PricingPlan[];
          }
        }
      } catch {
        // Ignore malformed local cache
      }
    }
    return DEFAULT_PRICING_PLANS;
  });
  const [pricingRequiresMigration, setPricingRequiresMigration] = useState(false);
  const pricing = useMemo(() => pricingPlansToPriceMap(pricingPlans), [pricingPlans]);
  const pricingRef = useRef(pricing);
  const pricingPlansRef = useRef(pricingPlans);
  pricingRef.current = pricing;
  pricingPlansRef.current = pricingPlans;
  const [siteAppearance, setSiteAppearance] = useState<SiteAppearanceSettings>(DEFAULT_SITE_APPEARANCE);

  const resolvedSoundtrackSrc = useMemo(() => {
    const raw =
      siteLayout.welcomeAudioUrl !== undefined
        ? siteLayout.welcomeAudioUrl
        : siteAppearance.welcomeAd?.audioUrl;
    if (raw === undefined) return DEFAULT_POST_OPEN_SOUNDTRACK_URL;
    const trimmed = raw.trim();
    if (!trimmed || trimmed === MUTED_SOUNDTRACK_SENTINEL) return '';
    return trimmed;
  }, [siteLayout.welcomeAudioUrl, siteAppearance.welcomeAd?.audioUrl]);
  const prevSoundtrackSrcRef = useRef(resolvedSoundtrackSrc);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const siteName = siteAppearance.branding?.siteName?.trim() || 'Wanluomovies';
    const tagline = siteAppearance.branding?.tagline?.trim();
    document.title = tagline ? `${siteName} — ${tagline}` : siteName;

    if (typeof window !== 'undefined') {
      const origin = window.location.origin;
      const canonicalHref = `${origin}${window.location.pathname}`;
      const shareImageHref = `${origin}/pwa-512x512.png`;

      const setLinkHref = (rel: string, href: string) => {
        let linkEl = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
        if (!linkEl) {
          linkEl = document.createElement('link');
          linkEl.rel = rel;
          document.head.appendChild(linkEl);
        }
        linkEl.href = href;
      };

      const setMetaContent = (attrName: 'property' | 'name', attrVal: string, content: string) => {
        let metaEl = document.querySelector<HTMLMetaElement>(`meta[${attrName}="${attrVal}"]`);
        if (!metaEl) {
          metaEl = document.createElement('meta');
          metaEl.setAttribute(attrName, attrVal);
          document.head.appendChild(metaEl);
        }
        metaEl.content = content;
      };

      setLinkHref('canonical', canonicalHref);
      setLinkHref('image_src', shareImageHref);
      setMetaContent('property', 'og:url', canonicalHref);
      setMetaContent('property', 'og:image', shareImageHref);
      setMetaContent('property', 'og:image:secure_url', shareImageHref);
      setMetaContent('name', 'twitter:image', shareImageHref);
    }

    const theme = siteAppearance.theme;
    const rootStyle = document.documentElement.style;
    const hex = theme.brandColor.replace('#', '');
    const r = parseInt(hex.slice(0, 2), 16) || 251;
    const g = parseInt(hex.slice(2, 4), 16) || 146;
    const b = parseInt(hex.slice(4, 6), 16) || 60;
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const brandFg = lum > 0.55 ? '#1f1308' : '#ffffff';
    const rawPageBg = theme.backgroundColor || '#f0f5fc';
    const pageBg = rawPageBg.toLowerCase() === '#ffffff' ? '#f0f5fc' : rawPageBg;
    const pageHex = pageBg.replace('#', '');
    const pr = parseInt(pageHex.slice(0, 2), 16);
    const pg = parseInt(pageHex.slice(2, 4), 16);
    const pb = parseInt(pageHex.slice(4, 6), 16);
    const pageLum =
      Number.isNaN(pr) || Number.isNaN(pg) || Number.isNaN(pb)
        ? 1
        : (0.299 * pr + 0.587 * pg + 0.114 * pb) / 255;
    const isLightBg = pageLum > 0.6;

    const rawNavBg = theme.headerBackgroundColor || '#f0f5fc';
    const navBg = rawNavBg.toLowerCase() === '#ffffff' ? '#f0f5fc' : rawNavBg;
    const rawFooterBg = theme.footerBackgroundColor || navBg;
    const footerBg = rawFooterBg.toLowerCase() === '#ffffff' ? '#f0f5fc' : rawFooterBg;
    const navHex = navBg.replace('#', '');
    const nr = parseInt(navHex.slice(0, 2), 16);
    const ng = parseInt(navHex.slice(2, 4), 16);
    const nb = parseInt(navHex.slice(4, 6), 16);
    const navLum =
      Number.isNaN(nr) || Number.isNaN(ng) || Number.isNaN(nb)
        ? 1
        : (0.299 * nr + 0.587 * ng + 0.114 * nb) / 255;
    const isLightNav = navLum > 0.6;

    const resolvedFg = isLightBg
      ? theme.foregroundColor &&
        theme.foregroundColor !== '#f8fafc' &&
        theme.foregroundColor !== '#f3f4f6' &&
        theme.foregroundColor.toLowerCase() !== '#171717'
        ? theme.foregroundColor
        : '#1e293b'
      : '#f3f4f6';
    const resolvedMuted = isLightBg
      ? theme.mutedColor &&
        theme.mutedColor !== '#cbd5e1' &&
        theme.mutedColor !== '#9ca3af' &&
        theme.mutedColor.toLowerCase() !== '#525252'
        ? theme.mutedColor
        : '#52637a'
      : '#a1a9b8';
    const brandInk = isLightBg
      ? lum > 0.55
        ? `color-mix(in srgb, ${theme.brandColor} 72%, #1f1308)`
        : `color-mix(in srgb, ${theme.brandColor} 84%, #1f1308)`
      : `color-mix(in srgb, ${theme.brandColor} 82%, #ffffff)`;
    const headerAccentInk = isLightNav
      ? lum > 0.55
        ? `color-mix(in srgb, ${theme.brandColor} 72%, #1f1308)`
        : `color-mix(in srgb, ${theme.brandColor} 84%, #1f1308)`
      : `color-mix(in srgb, ${theme.brandColor} 82%, #ffffff)`;

    document.documentElement.setAttribute('data-theme-mode', isLightBg ? 'light' : 'dark');
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', navBg);
    }

    const toRgba = (hex: string, alpha: number, fallback: string) => {
      const clean = hex.replace('#', '').trim();
      const full =
        clean.length === 3
          ? clean
              .split('')
              .map((ch) => ch + ch)
              .join('')
          : clean;
      if (!/^[0-9a-f]{6}$/i.test(full)) return fallback;
      const r = parseInt(full.slice(0, 2), 16);
      const g = parseInt(full.slice(2, 4), 16);
      const b = parseInt(full.slice(4, 6), 16);
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    };

    rootStyle.setProperty('--brand', theme.brandColor);
    rootStyle.setProperty('--brand-secondary', `color-mix(in srgb, ${theme.brandColor} 64%, #ffffff)`);
    rootStyle.setProperty('--brand-foreground', brandFg);
    rootStyle.setProperty('--brand-ink', brandInk);
    rootStyle.setProperty('--brand-bright', `color-mix(in srgb, ${theme.brandColor} 38%, #ffffff)`);
    rootStyle.setProperty(
      '--header-bg',
      toRgba(navBg, isLightNav ? 0.64 : 0.62, isLightNav ? 'rgba(240, 246, 255, 0.64)' : 'rgba(15, 23, 42, 0.62)')
    );
    rootStyle.setProperty(
      '--footer-bg',
      toRgba(footerBg, isLightNav ? 0.6 : 0.58, isLightNav ? 'rgba(240, 246, 255, 0.6)' : 'rgba(15, 23, 42, 0.58)')
    );
    rootStyle.setProperty('--header-fg', isLightNav ? '#1e293b' : '#f8fafc');
    rootStyle.setProperty('--header-muted', isLightNav ? '#4b5d78' : '#cbd5e1');
    rootStyle.setProperty(
      '--header-surface',
      isLightNav ? 'rgba(255, 255, 255, 0.52)' : 'rgba(255, 255, 255, 0.08)'
    );
    rootStyle.setProperty(
      '--header-surface-hover',
      isLightNav ? 'rgba(255, 255, 255, 0.78)' : 'rgba(255, 255, 255, 0.16)'
    );
    rootStyle.setProperty(
      '--header-border',
      isLightNav ? 'rgba(255, 255, 255, 0.74)' : 'rgba(255, 255, 255, 0.18)'
    );
    rootStyle.setProperty('--header-accent-ink', headerAccentInk);
    rootStyle.setProperty('--background', pageBg);
    rootStyle.setProperty('--foreground', resolvedFg);
    rootStyle.setProperty('--muted', resolvedMuted);
    rootStyle.setProperty('--glass-fg', resolvedFg);
    rootStyle.setProperty('--glass-muted', resolvedMuted);

    if (isLightBg) {
      rootStyle.setProperty('--surface', 'rgba(255, 255, 255, 0.44)');
      rootStyle.setProperty('--surface-strong', 'rgba(255, 255, 255, 0.64)');
      rootStyle.setProperty('--surface-hover', 'rgba(255, 255, 255, 0.78)');
      rootStyle.setProperty('--border-subtle', 'rgba(255, 255, 255, 0.68)');
      rootStyle.setProperty('--glass', 'rgba(255, 255, 255, 0.46)');
      rootStyle.setProperty('--glass-strong', 'rgba(255, 255, 255, 0.68)');
      rootStyle.setProperty('--glass-edge', 'rgba(255, 255, 255, 0.78)');
      rootStyle.setProperty(
        '--glass-sheen',
        'linear-gradient(135deg, rgba(255, 255, 255, 0.58) 0%, rgba(255, 255, 255, 0.16) 52%, rgba(255, 255, 255, 0.04) 100%)'
      );
      rootStyle.setProperty(
        '--glass-sheen-side',
        'linear-gradient(180deg, rgba(255, 255, 255, 0.52) 0%, rgba(255, 255, 255, 0.18) 100%)'
      );
      rootStyle.setProperty(
        '--shadow-glass',
        '0 8px 28px -10px rgba(37, 65, 130, 0.22), 0 2px 6px -2px rgba(37, 65, 130, 0.08), inset 0 1px 0 0 rgba(255, 255, 255, 0.82)'
      );
      rootStyle.setProperty('--panel', 'rgba(255, 255, 255, 0.44)');
      rootStyle.setProperty('--navy-surface', 'rgba(255, 255, 255, 0.44)');
      rootStyle.setProperty('--navy-hover', 'rgba(255, 255, 255, 0.74)');
    } else {
      rootStyle.setProperty('--surface', 'rgba(255, 255, 255, 0.08)');
      rootStyle.setProperty(
        '--surface-strong',
        `color-mix(in srgb, ${pageBg} 64%, rgba(255, 255, 255, 0.12))`
      );
      rootStyle.setProperty('--surface-hover', 'rgba(255, 255, 255, 0.15)');
      rootStyle.setProperty('--border-subtle', 'rgba(255, 255, 255, 0.18)');
      rootStyle.setProperty('--glass', toRgba(pageBg, 0.52, 'rgba(18, 28, 48, 0.52)'));
      rootStyle.setProperty('--glass-strong', toRgba(pageBg, 0.72, 'rgba(16, 25, 44, 0.72)'));
      rootStyle.setProperty('--glass-edge', 'rgba(255, 255, 255, 0.22)');
      rootStyle.setProperty(
        '--glass-sheen',
        'linear-gradient(135deg, rgba(255, 255, 255, 0.16) 0%, rgba(255, 255, 255, 0.04) 48%, rgba(255, 255, 255, 0.01) 100%)'
      );
      rootStyle.setProperty(
        '--glass-sheen-side',
        'linear-gradient(180deg, rgba(255, 255, 255, 0.12) 0%, rgba(255, 255, 255, 0.02) 100%)'
      );
      rootStyle.setProperty(
        '--shadow-glass',
        '0 12px 32px -10px rgba(0, 0, 0, 0.52), 0 2px 8px -2px rgba(0, 0, 0, 0.3), inset 0 1px 0 0 rgba(255, 255, 255, 0.2)'
      );
      rootStyle.setProperty('--panel', 'rgba(255, 255, 255, 0.08)');
      rootStyle.setProperty('--navy-surface', 'rgba(255, 255, 255, 0.08)');
      rootStyle.setProperty('--navy-hover', 'rgba(255, 255, 255, 0.15)');
    }
  }, [siteAppearance.branding, siteAppearance.theme]);

  const persistPricingCache = (plans: PricingPlan[]) => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem('wanluo-cached-pricing-plans-v7', JSON.stringify(plans));
    } catch {
      // Ignore storage quota errors
    }
  };

  const refreshPricingPlans = useCallback(async () => {
    const { plans, requiresMigration } = await fetchPricingPlansOnce();
    setPricingRequiresMigration(requiresMigration);
    setPricingPlans(plans);
    persistPricingCache(plans);
  }, []);

  const refreshServerAgentMovies = useCallback(async () => {
    const [movies, catalog] = await Promise.all([
      fetchServerAgentMovies(),
      fetchCatalogOnce().catch(() => null),
    ]);
    setServerAgentMovies(movies);
    if (catalog) {
      setFirestoreCatalog(catalog);
    }
  }, []);

  // Load public catalog, pricing, and appearance once on mount; attach live listeners only when authenticated
  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      fetchCatalogOnce().then((items) => {
        if (active) setFirestoreCatalog(items);
      }),
      fetchServerAgentMovies().then((movies) => {
        if (active) setServerAgentMovies(movies);
      }),
      fetchPricingPlansOnce().then(({ plans, requiresMigration }) => {
        if (!active || plans === null) return;
        setPricingRequiresMigration(requiresMigration);
        setPricingPlans(plans);
        persistPricingCache(plans);
      }),
      fetchSiteAppearanceOnce().then((settings) => {
        if (!active) return;
        setSiteAppearance(settings);
        if (settings.posterOrderIds !== undefined) {
          setSiteLayout((prev) => {
            if (prev.hasSaved) return prev;
            const next: SiteLayoutState = {
              ...prev,
              hasSaved: true,
              posterOrderIds: settings.posterOrderIds ?? [],
              updatedAtMs: Date.now(),
            };
            writeCachedSiteLayout(next);
            return next;
          });
        }
      }),
      fetchSiteLayout().then((layout) => {
        if (active && layout.hasSaved) {
          setSiteLayout(layout);
        }
      }),
    ]).finally(() => {
      if (active) setIsInitialContentReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  // Persistent soundtrack controller: unlocks on loading interactions, auto-plays after loading when allowed,
  // and falls back to WebAudio / first-gesture playback on strict refresh autoplay policies.
  useEffect(() => {
    const srcChanged = prevSoundtrackSrcRef.current !== resolvedSoundtrackSrc;
    prevSoundtrackSrcRef.current = resolvedSoundtrackSrc;

    if (typeof window === 'undefined' || isCheckoutRelayFrame) {
      return;
    }

    const audio = postOpenAudioRef.current;
    if (!resolvedSoundtrackSrc) {
      if (audio) {
        audio.pause();
        try {
          audio.currentTime = 0;
        } catch {
          // Ignore seek reset errors
        }
      }
      return;
    }

    if (srcChanged && !isAdminOpenRef.current) {
      postOpenAudioDoneRef.current = false;
      postOpenAudioUnlockedRef.current = false;
    }

    if (postOpenAudioDoneRef.current || !audio) {
      return;
    }
    const audioEl = audio;

    let disposed = false;
    let gestureListenersAttached = false;
    let unlockAttemptInFlight = false;
    let autoAttemptInFlight = false;
    let isPlaying = false;
    let webAudioStarting = false;
    let audioCtx: AudioContext | null = null;
    let webAudioSource: AudioBufferSourceNode | null = null;
    let decodedBuffer: AudioBuffer | null = null;
    let rawBytesPromise: Promise<ArrayBuffer | null> | null = null;

    const getAudioContextCtor = (): typeof AudioContext | null => {
      const win = window as Window & { webkitAudioContext?: typeof AudioContext };
      return window.AudioContext || win.webkitAudioContext || null;
    };

    const ensureAudioContext = (): AudioContext | null => {
      if (audioCtx) return audioCtx;
      const Ctor = getAudioContextCtor();
      if (!Ctor) return null;
      try {
        audioCtx = new Ctor();
        return audioCtx;
      } catch {
        return null;
      }
    };

    const fetchAudioBytes = (): Promise<ArrayBuffer | null> => {
      if (rawBytesPromise) return rawBytesPromise;
      rawBytesPromise = fetch(resolvedSoundtrackSrc, { cache: 'force-cache' })
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .catch(() => null);
      return rawBytesPromise;
    };

    const ensureDecodedBuffer = async (): Promise<AudioBuffer | null> => {
      if (decodedBuffer) return decodedBuffer;
      const ctx = ensureAudioContext();
      if (!ctx) return null;
      const bytes = await fetchAudioBytes();
      if (!bytes || disposed) return null;
      try {
        decodedBuffer = await ctx.decodeAudioData(bytes.slice(0));
        return decodedBuffer;
      } catch {
        return null;
      }
    };

    const stopWebAudio = () => {
      if (webAudioSource) {
        try {
          webAudioSource.onended = null;
          webAudioSource.stop();
        } catch {
          // Ignore stop errors if source already ended
        }
        try {
          webAudioSource.disconnect();
        } catch {
          // Ignore disconnect errors
        }
        webAudioSource = null;
      }
    };

    const removeGestureListeners = () => {
      if (!gestureListenersAttached) return;
      gestureListenersAttached = false;
      window.removeEventListener('pointerdown', handleUserGesture, true);
      window.removeEventListener('touchstart', handleUserGesture, true);
      window.removeEventListener('touchend', handleUserGesture, true);
      window.removeEventListener('mousedown', handleUserGesture, true);
      window.removeEventListener('click', handleUserGesture, true);
      window.removeEventListener('keydown', handleUserGesture, true);
    };

    const stopAudio = () => {
      postOpenAudioDoneRef.current = true;
      isPlaying = false;
      removeGestureListeners();
      stopWebAudio();
      audioEl.muted = true;
      audioEl.pause();
      try {
        audioEl.currentTime = 0;
      } catch {
        // Ignore seek reset errors before metadata loads
      }
    };

    const handleEnded = () => {
      if (disposed) return;
      postOpenAudioDoneRef.current = true;
      isPlaying = false;
      removeGestureListeners();
    };

    const handleNativePlay = () => {
      if (disposed) return;
      if (showOpeningAdRef.current || postOpenAudioDoneRef.current || isMediaWatchActiveRef.current) {
        audioEl.muted = true;
        audioEl.pause();
        return;
      }
      isPlaying = true;
      stopWebAudio();
      removeGestureListeners();
    };

    let autoRetryCount = 0;
    let autoRetryTimer: number | null = null;

    const clearAutoRetryTimer = () => {
      if (autoRetryTimer !== null) {
        window.clearTimeout(autoRetryTimer);
        autoRetryTimer = null;
      }
    };

    const resumeContextWithTimeout = async (ctx: AudioContext, timeoutMs = 350): Promise<boolean> => {
      if (ctx.state === 'running') return true;
      try {
        await Promise.race([
          ctx.resume(),
          new Promise<void>((resolve) => window.setTimeout(resolve, timeoutMs)),
        ]);
      } catch {
        return false;
      }
      return (ctx.state as string) === 'running';
    };

    const startWebAudioFallback = async (fromGesture: boolean): Promise<boolean> => {
      if (
        disposed ||
        webAudioStarting ||
        isPlaying ||
        showOpeningAdRef.current ||
        postOpenAudioDoneRef.current ||
        isMediaWatchActiveRef.current
      ) {
        return false;
      }
      const ctx = ensureAudioContext();
      if (!ctx) return false;
      if (ctx.state === 'suspended' && !fromGesture) {
        return false;
      }
      webAudioStarting = true;
      try {
        if (ctx.state === 'suspended') {
          const running = await resumeContextWithTimeout(ctx, 350);
          if (!running || disposed) return false;
        }
        const buffer = await ensureDecodedBuffer();
        if (
          !buffer ||
          disposed ||
          isPlaying ||
          showOpeningAdRef.current ||
          postOpenAudioDoneRef.current ||
          isMediaWatchActiveRef.current ||
          (!audioEl.paused && !audioEl.ended) ||
          ctx.state !== 'running'
        ) {
          return false;
        }
        audioEl.pause();
        stopWebAudio();
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.onended = () => {
          if (webAudioSource === source) {
            webAudioSource = null;
          }
          if (!disposed) {
            postOpenAudioDoneRef.current = true;
            isPlaying = false;
            removeGestureListeners();
          }
        };
        webAudioSource = source;
        isPlaying = true;
        clearAutoRetryTimer();
        removeGestureListeners();
        source.start(0);
        return true;
      } catch {
        return false;
      } finally {
        webAudioStarting = false;
      }
    };

    const scheduleAutoRetry = (delayMs: number) => {
      if (
        disposed ||
        isPlaying ||
        postOpenAudioDoneRef.current ||
        showOpeningAdRef.current ||
        isMediaWatchActiveRef.current ||
        autoRetryCount >= 4
      ) {
        return;
      }
      clearAutoRetryTimer();
      autoRetryCount += 1;
      autoRetryTimer = window.setTimeout(() => {
        autoRetryTimer = null;
        startPlayback(false);
      }, delayMs);
    };

    const startPlayback = (fromGesture: boolean) => {
      if (
        disposed ||
        showOpeningAdRef.current ||
        postOpenAudioDoneRef.current ||
        isMediaWatchActiveRef.current ||
        isPlaying
      ) {
        return;
      }
      if (!audioEl.paused && !audioEl.ended) {
        audioEl.muted = false;
        audioEl.volume = 1;
        isPlaying = true;
        clearAutoRetryTimer();
        stopWebAudio();
        removeGestureListeners();
        return;
      }
      if (!fromGesture && autoAttemptInFlight) {
        return;
      }

      if (fromGesture) {
        const ctx = ensureAudioContext();
        if (ctx && ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
      }

      if (audioEl.error) {
        void startWebAudioFallback(fromGesture).then((started) => {
          if (!started && !disposed && !postOpenAudioDoneRef.current) {
            attachGestureListeners();
          }
        });
        return;
      }

      if (!fromGesture) {
        autoAttemptInFlight = true;
      }

      try {
        audioEl.muted = false;
        audioEl.volume = 1;
        if (
          audioEl.networkState === HTMLMediaElement.NETWORK_EMPTY ||
          audioEl.networkState === HTMLMediaElement.NETWORK_NO_SOURCE
        ) {
          audioEl.load();
        }
        const playPromise = audioEl.play();
        if (!playPromise || typeof playPromise.then !== 'function') {
          autoAttemptInFlight = false;
          isPlaying = true;
          clearAutoRetryTimer();
          stopWebAudio();
          removeGestureListeners();
          return;
        }
        void playPromise
          .then(() => {
            autoAttemptInFlight = false;
            if (disposed || postOpenAudioDoneRef.current) {
              audioEl.pause();
              return;
            }
            isPlaying = true;
            clearAutoRetryTimer();
            stopWebAudio();
            removeGestureListeners();
          })
          .catch(async (err: unknown) => {
            autoAttemptInFlight = false;
            if (disposed || postOpenAudioDoneRef.current) {
              return;
            }
            const errName = err instanceof DOMException ? err.name : '';
            const startedFallback = await startWebAudioFallback(fromGesture);
            if (startedFallback || disposed || postOpenAudioDoneRef.current || isPlaying) {
              return;
            }
            if (!fromGesture && errName !== 'NotAllowedError') {
              scheduleAutoRetry(250);
            }
            attachGestureListeners();
          });
      } catch {
        autoAttemptInFlight = false;
        void startWebAudioFallback(fromGesture).then((started) => {
          if (!started && !disposed && !postOpenAudioDoneRef.current && !isPlaying) {
            attachGestureListeners();
          }
        });
      }
    };

    function handleUserGesture(event: Event) {
      if (
        disposed ||
        postOpenAudioDoneRef.current ||
        isMediaWatchActiveRef.current ||
        isPlaying
      ) {
        removeGestureListeners();
        return;
      }
      if (event instanceof KeyboardEvent && event.key === 'Escape') {
        return;
      }

      const ctx = ensureAudioContext();
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }

      if (showOpeningAdRef.current) {
        void ensureDecodedBuffer();
        if (postOpenAudioUnlockedRef.current || unlockAttemptInFlight) return;
        unlockAttemptInFlight = true;
        audioEl.muted = true;
        void audioEl
          .play()
          .then(() => {
            postOpenAudioUnlockedRef.current = true;
            if (disposed) {
              audioEl.pause();
              audioEl.muted = false;
              return;
            }
            if (showOpeningAdRef.current) {
              audioEl.pause();
              try {
                audioEl.currentTime = 0;
              } catch {
                // Ignore seek reset errors
              }
              audioEl.muted = false;
              audioEl.volume = 1;
            } else if (!postOpenAudioDoneRef.current) {
              try {
                audioEl.currentTime = 0;
              } catch {
                // Ignore seek reset errors
              }
              audioEl.muted = false;
              audioEl.volume = 1;
              isPlaying = true;
              clearAutoRetryTimer();
              stopWebAudio();
              removeGestureListeners();
            }
          })
          .catch(() => {
            audioEl.muted = false;
          })
          .finally(() => {
            unlockAttemptInFlight = false;
          });
        return;
      }

      startPlayback(true);
    }

    function attachGestureListeners() {
      if (disposed || gestureListenersAttached || postOpenAudioDoneRef.current || isPlaying) {
        return;
      }
      gestureListenersAttached = true;
      window.addEventListener('pointerdown', handleUserGesture, { capture: true, passive: true });
      window.addEventListener('touchstart', handleUserGesture, { capture: true, passive: true });
      window.addEventListener('touchend', handleUserGesture, { capture: true, passive: true });
      window.addEventListener('mousedown', handleUserGesture, { capture: true, passive: true });
      window.addEventListener('click', handleUserGesture, { capture: true, passive: true });
      window.addEventListener('keydown', handleUserGesture, { capture: true, passive: true });
    }

    const handleReadyOrFocusRetry = () => {
      if (
        disposed ||
        isPlaying ||
        showOpeningAdRef.current ||
        postOpenAudioDoneRef.current ||
        isMediaWatchActiveRef.current ||
        document.visibilityState === 'hidden'
      ) {
        return;
      }
      startPlayback(false);
    };

    stopPostOpenAudioRef.current = () => {
      clearAutoRetryTimer();
      stopAudio();
    };
    startPostOpenAudioRef.current = () => startPlayback(false);

    audioEl.addEventListener('play', handleNativePlay);
    audioEl.addEventListener('ended', handleEnded);
    audioEl.addEventListener('canplay', handleReadyOrFocusRetry);
    audioEl.addEventListener('canplaythrough', handleReadyOrFocusRetry);
    document.addEventListener('visibilitychange', handleReadyOrFocusRetry);
    window.addEventListener('focus', handleReadyOrFocusRetry);
    window.addEventListener('pageshow', handleReadyOrFocusRetry);

    void fetchAudioBytes();
    if (audioEl.networkState === HTMLMediaElement.NETWORK_EMPTY) {
      audioEl.load();
    }

    if (showOpeningAdRef.current) {
      attachGestureListeners();
    } else {
      attachGestureListeners();
      startPlayback(false);
    }

    return () => {
      disposed = true;
      clearAutoRetryTimer();
      removeGestureListeners();
      stopWebAudio();
      audioEl.removeEventListener('play', handleNativePlay);
      audioEl.removeEventListener('ended', handleEnded);
      audioEl.removeEventListener('canplay', handleReadyOrFocusRetry);
      audioEl.removeEventListener('canplaythrough', handleReadyOrFocusRetry);
      document.removeEventListener('visibilitychange', handleReadyOrFocusRetry);
      window.removeEventListener('focus', handleReadyOrFocusRetry);
      window.removeEventListener('pageshow', handleReadyOrFocusRetry);
      if (audioCtx) {
        void audioCtx.close().catch(() => {});
        audioCtx = null;
      }
    };
  }, [isCheckoutRelayFrame, resolvedSoundtrackSrc]);

  useEffect(() => {
    const isWatching = Boolean(selectedItem || pendingLiveTvChannel);
    isMediaWatchActiveRef.current = isWatching;
    if (isWatching) {
      stopPostOpenAudioRef.current();
    }
  }, [selectedItem, pendingLiveTvChannel, activeTab]);

  useEffect(() => {
    if (
      isCheckoutRelayFrame ||
      !resolvedSoundtrackSrc ||
      postOpenAudioDoneRef.current ||
      isMediaWatchActiveRef.current
    ) {
      return;
    }
    if (!showOpeningAd) {
      startPostOpenAudioRef.current();
    }
  }, [isCheckoutRelayFrame, resolvedSoundtrackSrc, showOpeningAd]);

  // Keep all admin-managed public settings, catalog, layout, and pricing plans synchronized for guests and signed-in users
  useEffect(() => {
    let active = true;
    const refreshAllPublicState = () => {
      void refreshPricingPlans().catch(() => undefined);
      void fetchSiteAppearanceOnce()
        .then((settings) => {
          if (!active) return;
          setSiteAppearance(settings);
          if (settings.posterOrderIds !== undefined) {
            setSiteLayout((prev) => {
              if (prev.hasSaved) return prev;
              const next: SiteLayoutState = {
                ...prev,
                hasSaved: true,
                posterOrderIds: settings.posterOrderIds ?? [],
                updatedAtMs: Date.now(),
              };
              writeCachedSiteLayout(next);
              return next;
            });
          }
        })
        .catch(() => undefined);
      void fetchSiteLayout()
        .then((layout) => {
          if (active && layout.hasSaved) setSiteLayout(layout);
        })
        .catch(() => undefined);
      void fetchCatalogOnce()
        .then((items) => {
          if (active && items) setFirestoreCatalog(items);
        })
        .catch(() => undefined);
      void fetchServerAgentMovies()
        .then((movies) => {
          if (active) setServerAgentMovies(movies);
        })
        .catch(() => undefined);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        refreshAllPublicState();
      }
    };
    const handleFocus = () => {
      void refreshPricingPlans().catch(() => undefined);
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== 'wanluo-cached-pricing-plans-v7' || !event.newValue) return;
      try {
        const parsed = JSON.parse(event.newValue) as unknown;
        if (
          Array.isArray(parsed) &&
          parsed.length > 0 &&
          parsed.every(
            (item) =>
              item &&
              typeof item === 'object' &&
              typeof (item as PricingPlan).id === 'string' &&
              typeof (item as PricingPlan).label === 'string' &&
              typeof (item as PricingPlan).priceUgx === 'number' &&
              Number.isInteger((item as PricingPlan).priceUgx) &&
              (item as PricingPlan).priceUgx >= 1
          )
        ) {
          setPricingPlans(parsed as PricingPlan[]);
        }
      } catch {
        // Ignore malformed cross-tab cache payloads
      }
    };
    const pricingPollId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshPricingPlans().catch(() => undefined);
      }
    }, 30_000);
    window.addEventListener('online', refreshAllPublicState);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('storage', handleStorage);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      active = false;
      window.clearInterval(pricingPollId);
      window.removeEventListener('online', refreshAllPublicState);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('storage', handleStorage);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [refreshPricingPlans]);

  useEffect(() => {
    if (!authReady || !currentUser) return;
    const unsubCatalog = subscribeToCatalog(
      (items) => {
        setFirestoreCatalog(items);
      },
      () => {
        // Keep current catalog if offline or permission-limited
      }
    );
    const unsubPricing = subscribeToPricingPlans(
      (nextPlans) => {
        setPricingPlans(nextPlans);
        persistPricingCache(nextPlans);
      },
      () => {
        // Keep currently loaded pricing if snapshot temporarily errors
      },
      setPricingRequiresMigration
    );
    const unsubAppearance = subscribeToSiteAppearance(
      (settings) => {
        setSiteAppearance(settings);
        if (settings.posterOrderIds !== undefined) {
          setSiteLayout((prev) => {
            if (prev.hasSaved) return prev;
            const next: SiteLayoutState = {
              ...prev,
              hasSaved: true,
              posterOrderIds: settings.posterOrderIds ?? [],
              updatedAtMs: Date.now(),
            };
            writeCachedSiteLayout(next);
            return next;
          });
        }
      },
      () => {
        // Keep current appearance if offline or temporarily unreachable
      }
    );
    return () => {
      unsubCatalog();
      unsubPricing();
      unsubAppearance();
    };
  }, [authReady, currentUser]);

  // Listen to Firebase Auth state directly
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setCurrentUser(nextUser);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Synchronize local profile and pending checkout flow whenever auth user changes
  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;
    const syncAuthState = async () => {
      const user = currentUser;
      if (!user) {
        setUserProfile(null);
        setUserSubscriptions([]);
        setLocalVerifiedPasses(EMPTY_LOCAL_VERIFIED_PASSES);
        setIsAdmin(false);
        setIsAdminOpen(false);
        setAllUsers([]);
        setAllSubscriptions([]);
        setServerSubscriptions([]);
        setStorageAssets([]);
        setFirestoreAgentRegs([]);
        setServerAgentRegs([]);
        setAdminSyncErrors({});
        setPendingAutoWatch(null);
        clearPendingPaymentState();
        return;
      }
      setLocalVerifiedPasses(readLocalVerifiedPasses(user.uid));

      let isAdminUser = Boolean(user.emailVerified && isBootstrappedAdminEmail(user.email));
      setIsAdmin(isAdminUser);
      try {
        isAdminUser = await ensureUserProfile(user);
        if (!cancelled) {
          setIsAdmin(isAdminUser);
        }
      } catch (err) {
        console.error('Failed to ensure user profile:', err);
      }

      if (!cancelled && typeof window !== 'undefined') {
        window.sessionStorage.removeItem('calmaleng-pending-music-upload');

        const rawPending = window.sessionStorage.getItem('calmaleng-pending-checkout');
        if (rawPending) {
          window.sessionStorage.removeItem('calmaleng-pending-checkout');
          let draftToStart: AutoStartCheckoutDraft = {
            planId: isAdminUser ? 'custom-amount' : 'single-movie',
          };
          let targetMovie: { id: string; title: string } | null = null;
          try {
            const parsed = JSON.parse(rawPending) as {
              planId?: string;
              customAmount?: number;
              currency?: string;
              note?: string;
              movieId?: string;
              movieTitle?: string;
            };
            if (typeof parsed.planId === 'string' && parsed.planId.trim().length > 0 && parsed.planId.length <= 64) {
              draftToStart = {
                planId: parsed.planId.trim(),
                customAmount: parsed.customAmount,
                currency: parsed.currency,
                note: parsed.note,
              };
            }
            if (parsed.movieId && parsed.movieTitle) {
              targetMovie = { id: parsed.movieId, title: parsed.movieTitle };
            }
          } catch {
            // Keep default plan when legacy '1' flag is stored
          }
          if (!isAdminUser || draftToStart.planId === 'custom-amount') {
            setCheckoutTargetMovie(targetMovie);
            setPendingAutoStartDraft(draftToStart);
            setIsAuthOpen(false);
            openSubscribeRef.current(targetMovie, draftToStart.planId);
          }
        }
      }
    };
    void syncAuthState();
    return () => {
      cancelled = true;
    };
  }, [authReady, currentUser]);

  // Subscribe to signed-in user's Firestore profile and authoritative admin registry
  useEffect(() => {
    if (!authReady || !currentUser) return;
    const unsubProfile = subscribeToUserProfile(
      currentUser.uid,
      (profile) => {
        setUserProfile(profile);
      },
      (err) => {
        console.error('User profile listener error:', err);
      }
    );
    const unsubUserSubs = subscribeToUserSubscriptions(
      currentUser.uid,
      (subs) => {
        setUserSubscriptions(subs);
      },
      () => {
        // Keep current user subscriptions if listener temporarily errors
      }
    );
    const unsubAdmin = subscribeToAdminStatus(currentUser, (adminFlag) => {
      setIsAdmin(adminFlag);
      if (!adminFlag) {
        setIsAdminOpen(false);
        setAllUsers([]);
        setAllSubscriptions([]);
        setStorageAssets([]);
        setFirestoreAgentRegs([]);
        setServerAgentRegs([]);
      }
    });
    return () => {
      unsubProfile();
      unsubUserSubs();
      unsubAdmin();
    };
  }, [authReady, currentUser]);

  // Admin-only listeners for Users & Uganda Payments ledger (active only when AdminDashboard is open)
  useEffect(() => {
    if (!authReady || !currentUser || !isAdmin || !isAdminOpen) {
      setAdminSyncErrors({});
      return;
    }

    const setListenerError = (key: string, err: unknown) => {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to load admin records. Verify your admin permissions.';
      const labeled =
        msg.toLowerCase().includes('missing or insufficient permissions') ||
        msg.toLowerCase().includes('permission-denied')
          ? `Permission denied reading "${key}": ${msg}`
          : msg;
      setAdminSyncErrors((prev) => (prev[key] === labeled ? prev : { ...prev, [key]: labeled }));
    };

    const clearListenerError = (key: string) => {
      setAdminSyncErrors((prev) => {
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
    };

    const unsubUsers = subscribeToAllUsers(
      (nextUsers) => {
        clearListenerError('users');
        setAllUsers(nextUsers);
      },
      (err) => setListenerError('users', err)
    );
    const unsubSubs = subscribeToAllSubscriptions(
      (nextSubs) => {
        clearListenerError('subs');
        setAllSubscriptions(nextSubs);
      },
      (err) => setListenerError('subs', err)
    );
    void fetchAdminServerSubscriptions().then((entries) => {
      setServerSubscriptions(entries);
    });
    const unsubStorage = subscribeToStorageAssets(
      (nextAssets) => {
        clearListenerError('storage');
        setStorageAssets(nextAssets);
      },
      (err) => setListenerError('storage', err)
    );
    void fetchServerAgentRegistrations(currentUser).then((regs) => {
      setServerAgentRegs(regs);
    });

    const unsubAgentRegs = subscribeToAgentRegistrations(
      (nextRegs) => {
        clearListenerError('agentRegs');
        setFirestoreAgentRegs(nextRegs);
      },
      (err) => {
        const msg = err instanceof Error ? err.message : '';
        if (
          msg.includes('Missing or insufficient permissions') ||
          msg.includes('permission-denied')
        ) {
          console.warn('Firestore agent_registrations listener fallback to server records.');
          return;
        }
        setListenerError('agentRegs', err);
      }
    );
    setLoadingLiveTvPhones(true);
    void fetchServerLiveTvPhones(currentUser)
      .then((entries) => {
        setServerLiveTvPhones(entries);
      })
      .finally(() => {
        setLoadingLiveTvPhones(false);
      });

    const unsubLiveTvPhones = subscribeToLiveTvPhones(
      (entries) => {
        clearListenerError('liveTvPhones');
        setFirestoreLiveTvPhones(entries);
      },
      (err) => {
        const msg = err instanceof Error ? err.message : '';
        if (
          msg.includes('Missing or insufficient permissions') ||
          msg.includes('permission-denied')
        ) {
          console.warn('Firestore live_tv_phones listener fallback to server records.');
          return;
        }
        setListenerError('liveTvPhones', err);
      }
    );

    return () => {
      unsubUsers();
      unsubSubs();
      unsubStorage();
      unsubAgentRegs();
      unsubLiveTvPhones();
    };
  }, [authReady, currentUser, isAdmin, isAdminOpen]);

  const refreshServerAgentRegistrations = useCallback(async () => {
    if (!currentUser || !isAdmin) return;
    const regs = await fetchServerAgentRegistrations(currentUser);
    setServerAgentRegs(regs);
  }, [currentUser, isAdmin]);

  const refreshServerSubscriptions = useCallback(async () => {
    if (!currentUser || !isAdmin) return;
    const entries = await fetchAdminServerSubscriptions();
    setServerSubscriptions(entries);
  }, [currentUser, isAdmin]);

  const mergedAdminSubscriptions = useMemo(() => {
    const map = new Map<string, SubscriptionRecord>();
    for (const sub of serverSubscriptions) {
      map.set(sub.id, sub);
    }
    for (const sub of allSubscriptions) {
      const existing = map.get(sub.id);
      if (!existing) {
        map.set(sub.id, sub);
      } else if (!existing.phoneNumber && sub.phoneNumber) {
        map.set(sub.id, { ...existing, phoneNumber: sub.phoneNumber });
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      const timeA = typeof a.createdAt?.toMillis === 'function' ? a.createdAt.toMillis() : 0;
      const timeB = typeof b.createdAt?.toMillis === 'function' ? b.createdAt.toMillis() : 0;
      return timeB - timeA;
    });
  }, [serverSubscriptions, allSubscriptions]);

  const refreshServerLiveTvPhones = useCallback(async () => {
    if (!currentUser || !isAdmin) return;
    setLoadingLiveTvPhones(true);
    try {
      const entries = await fetchServerLiveTvPhones(currentUser);
      setServerLiveTvPhones(entries);
    } finally {
      setLoadingLiveTvPhones(false);
    }
  }, [currentUser, isAdmin]);

  const liveTvPhones = useMemo(() => {
    const map = new Map<string, LiveTvPhoneRecord>();
    for (const entry of serverLiveTvPhones) {
      map.set(entry.id, entry);
    }
    for (const entry of firestoreLiveTvPhones) {
      if (!map.has(entry.id)) {
        map.set(entry.id, entry);
      }
    }
    return Array.from(map.values()).sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
  }, [serverLiveTvPhones, firestoreLiveTvPhones]);

  const handleDeleteLiveTvPhone = useCallback(
    async (entry: LiveTvPhoneRecord) => {
      if (!currentUser || !isAdmin) return;
      await adminDeleteLiveTvPhone(entry.id, currentUser);
      setServerLiveTvPhones((prev) => prev.filter((item) => item.id !== entry.id));
      setFirestoreLiveTvPhones((prev) => prev.filter((item) => item.id !== entry.id));
    },
    [currentUser, isAdmin]
  );

  const agentRegistrations = useMemo(() => {
    const map = new Map<string, AgentRegistrationRecord>();
    for (const reg of serverAgentRegs) {
      map.set(reg.id, reg);
    }
    for (const reg of firestoreAgentRegs) {
      const existing = map.get(reg.id);
      if (!existing) {
        map.set(reg.id, reg);
      } else {
        const fsUpdated =
          reg.updatedAt && typeof reg.updatedAt.toMillis === 'function'
            ? reg.updatedAt.toMillis()
            : 0;
        const srvUpdated =
          existing.updatedAt && typeof existing.updatedAt.toMillis === 'function'
            ? existing.updatedAt.toMillis()
            : 0;
        if (fsUpdated >= srvUpdated) {
          map.set(reg.id, reg);
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      const aMs = a.createdAt && typeof a.createdAt.toMillis === 'function' ? a.createdAt.toMillis() : 0;
      const bMs = b.createdAt && typeof b.createdAt.toMillis === 'function' ? b.createdAt.toMillis() : 0;
      return bMs - aMs;
    });
  }, [firestoreAgentRegs, serverAgentRegs]);

  const legacyCleanupRanRef = useRef(false);
  const pricingMigrationRanRef = useRef(false);

  // Sync live Firestore database when verified admin signs in if any retired default titles exist
  useEffect(() => {
    if (!authReady || !currentUser || !isAdmin || !firestoreCatalog) return;
    if (legacyCleanupRanRef.current) return;

    const retiredSet = new Set(RETIRED_DEFAULT_CATALOG_IDS);
    const hasLegacyTitles = firestoreCatalog.some((item) => retiredSet.has(item.id));
    if (!hasLegacyTitles) return;

    legacyCleanupRanRef.current = true;
    void cleanupLegacyDefaultCatalog().catch((err) => {
      legacyCleanupRanRef.current = false;
      console.error('Failed to remove legacy catalog titles:', err);
    });
  }, [authReady, currentUser, isAdmin, firestoreCatalog]);

  // Persist updated Per Movie (3500 UGX) plans array to Firestore when verified admin signs in on legacy pricing doc
  useEffect(() => {
    if (!authReady || !currentUser || !isAdmin || !pricingRequiresMigration) return;
    if (pricingMigrationRanRef.current) return;

    pricingMigrationRanRef.current = true;
    void adminSavePricingPlans(pricingPlansRef.current, currentUser.uid)
      .then(() => {
        setPricingRequiresMigration(false);
      })
      .catch((err) => {
        pricingMigrationRanRef.current = false;
        console.error('Failed to migrate pricing plans:', err);
      });
  }, [authReady, currentUser, isAdmin, pricingRequiresMigration]);

  const catalogItems = useMemo(() => {
    const retiredSet = new Set(RETIRED_DEFAULT_CATALOG_IDS);
    const dismissedGlobal = new Set(siteAppearance.dismissedDefaultCatalogIds ?? []);
    const base = (firestoreCatalog ?? CATALOG_ITEMS).filter(
      (item) =>
        !retiredSet.has(item.id) &&
        !dismissedGlobal.has(item.id) &&
        item.type !== 'live-tv'
    );
    const serverById = new Map(serverAgentMovies.map((item) => [item.id, item]));
    const mergedBase = base.map((item) => {
      const srv = serverById.get(item.id);
      if (!srv) return item;
      return {
        ...item,
        agentExclusiveUntilMs: item.agentExclusiveUntilMs ?? srv.agentExclusiveUntilMs,
        agentAutoTargets: item.agentAutoTargets ?? srv.agentAutoTargets,
        createdAtMs: item.createdAtMs ?? srv.createdAtMs,
        isNew: typeof item.isNew === 'boolean' ? item.isNew : srv.isNew,
      };
    });
    const mergedIds = new Set(mergedBase.map((item) => item.id));
    const serverOnly = serverAgentMovies.filter(
      (item) =>
        !retiredSet.has(item.id) &&
        !dismissedGlobal.has(item.id) &&
        !mergedIds.has(item.id) &&
        item.type !== 'live-tv'
    );
    const combinedCore = [...serverOnly, ...mergedBase].filter((item) => item.type !== 'music');
    const orderedCore = sortCatalogWithOrderedParts(combinedCore);

    const existingIds = new Set(orderedCore.map((item) => item.id));
    const starTimesChannels = STARTIMES_DECODER_CHANNELS.filter(
      (ch) => !dismissedGlobal.has(ch.id) && !existingIds.has(ch.id)
    );
    return [...orderedCore, ...starTimesChannels];
  }, [
    firestoreCatalog,
    serverAgentMovies,
    siteAppearance.dismissedDefaultCatalogIds,
  ]);

  useEffect(() => {
    const current = Date.now();
    let soonestReleaseMs = 0;
    for (const item of catalogItems) {
      if (typeof item.agentExclusiveUntilMs === 'number' && item.agentExclusiveUntilMs > current) {
        if (soonestReleaseMs === 0 || item.agentExclusiveUntilMs < soonestReleaseMs) {
          soonestReleaseMs = item.agentExclusiveUntilMs;
        }
      }
    }
    if (soonestReleaseMs === 0) return;
    const delayMs = Math.max(1000, Math.min(soonestReleaseMs - current + 250, 60 * 1000));
    const timer = window.setTimeout(() => {
      setNowMs(Date.now());
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [catalogItems, nowMs]);

  const isCatalogSeeded = Boolean(firestoreCatalog && firestoreCatalog.length > 0);
  const { resolvedDurations, recordDuration } = useResolvedDurations(catalogItems);
  catalogItemsRef.current = catalogItems;
  const activeSelectedItem = useMemo(() => {
    if (!selectedItem) return null;
    return catalogItems.find((c) => c.id === selectedItem.id) ?? selectedItem;
  }, [catalogItems, selectedItem]);
  activeSelectedItemRef.current = activeSelectedItem;
  const mergedUserSubscriptions = useMemo(() => {
    const byId = new Map<string, SubscriptionRecord>();
    for (const sub of localVerifiedPasses.subscriptions) {
      byId.set(sub.id, sub);
    }
    for (const sub of userSubscriptions) {
      byId.set(sub.id, sub);
    }
    return Array.from(byId.values());
  }, [userSubscriptions, localVerifiedPasses.subscriptions]);

  const activeLocalTimedPass = useMemo(() => {
    const tp = localVerifiedPasses.timedPass;
    if (!tp) return null;
    if (!tp.isUnlimited && tp.passExpiresAtMs <= nowMs) return null;
    return tp;
  }, [localVerifiedPasses.timedPass, nowMs]);

  const planAccessTypeMap = useMemo(
    () => new Map(pricingPlans.map((p) => [p.id, p.accessType])),
    [pricingPlans]
  );

  const firestoreActivePlanType = userProfile?.activePlanId
    ? inferPlanAccessType(userProfile.activePlanId, planAccessTypeMap.get(userProfile.activePlanId))
    : null;
  const firestoreHasActivePass = Boolean(
    userProfile?.isSubscribed &&
      userProfile.activePlanId &&
      userProfile.activePlanId !== 'none' &&
      userProfile.activePlanId !== 'single-movie' &&
      firestoreActivePlanType !== 'per-movie' &&
      firestoreActivePlanType !== 'music-upload' &&
      ((userProfile.passExpiresAtMs ?? 0) === 0 || (userProfile.passExpiresAtMs ?? 0) > nowMs)
  );

  const useLocalTimedOverride = Boolean(
    activeLocalTimedPass &&
      (!firestoreHasActivePass ||
        (activeLocalTimedPass.isUnlimited && (userProfile?.passExpiresAtMs ?? 0) > 0) ||
        (!activeLocalTimedPass.isUnlimited &&
          (userProfile?.passExpiresAtMs ?? 0) > 0 &&
          activeLocalTimedPass.passExpiresAtMs > (userProfile?.passExpiresAtMs ?? 0)))
  );

  const effectiveIsProfileSubscribed = Boolean(
    useLocalTimedOverride || userProfile?.isSubscribed
  );
  const effectiveActivePlanId = useLocalTimedOverride
    ? activeLocalTimedPass?.activePlanId ?? 'none'
    : userProfile?.activePlanId ?? 'none';
  const effectiveActivePlanLabel = useLocalTimedOverride
    ? activeLocalTimedPass?.activePlanLabel ?? ''
    : userProfile?.activePlanLabel ?? '';
  const passExpiresAtMs = useLocalTimedOverride
    ? activeLocalTimedPass?.isUnlimited
      ? 0
      : activeLocalTimedPass?.passExpiresAtMs ?? 0
    : userProfile?.passExpiresAtMs ?? 0;

  const nextExpiryMs = useMemo(() => {
    let soonest = 0;
    const consider = (ts: number | undefined) => {
      if (typeof ts === 'number' && Number.isFinite(ts) && ts > nowMs) {
        if (soonest === 0 || ts < soonest) {
          soonest = ts;
        }
      }
    };
    consider(passExpiresAtMs);
    for (const sub of mergedUserSubscriptions) {
      if (sub.status !== 'active') continue;
      if (inferPlanAccessType(sub.planId, planAccessTypeMap.get(sub.planId)) !== 'per-movie' || !sub.movieId) continue;
      consider(sub.expiresAtMs);
    }
    for (const exp of Object.values(localVerifiedPasses.perMovieUnlocks)) {
      consider(exp);
    }
    consider(userProfile?.musicUploadExpiresAtMs);
    consider(localVerifiedPasses.musicUploadExpiresAtMs);
    return soonest;
  }, [
    nowMs,
    passExpiresAtMs,
    mergedUserSubscriptions,
    localVerifiedPasses.perMovieUnlocks,
    localVerifiedPasses.musicUploadExpiresAtMs,
    userProfile?.musicUploadExpiresAtMs,
    planAccessTypeMap,
  ]);

  useEffect(() => {
    const hasAnyExpiringPass =
      nextExpiryMs > 0 ||
      passExpiresAtMs > 0 ||
      (userProfile?.musicUploadExpiresAtMs ?? 0) > 0 ||
      (localVerifiedPasses.musicUploadExpiresAtMs ?? 0) > 0;
    if (!hasAnyExpiringPass) return;

    const syncNow = () => {
      setNowMs(Date.now());
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncNow();
      }
    };

    window.addEventListener('focus', syncNow);
    window.addEventListener('pageshow', syncNow);
    document.addEventListener('visibilitychange', handleVisibility);

    let timeoutId: number | null = null;
    let intervalId: number | null = null;

    if (nextExpiryMs > 0) {
      const remainingMs = nextExpiryMs - Date.now();
      if (remainingMs <= 0) {
        syncNow();
      } else {
        const MAX_TIMEOUT_MS = 2_147_483_647;
        const clampedDelay = Math.min(MAX_TIMEOUT_MS, Math.max(50, remainingMs + 25));
        timeoutId = window.setTimeout(syncNow, clampedDelay);
        intervalId = window.setInterval(syncNow, 1000);
      }
    }

    return () => {
      window.removeEventListener('focus', syncNow);
      window.removeEventListener('pageshow', syncNow);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, [
    nextExpiryMs,
    passExpiresAtMs,
    userProfile?.musicUploadExpiresAtMs,
    localVerifiedPasses.musicUploadExpiresAtMs,
  ]);

  useEffect(() => {
    if (!currentUser) return;
    const tp = localVerifiedPasses.timedPass;
    const timedPassExpired = Boolean(tp && !tp.isUnlimited && tp.passExpiresAtMs <= nowMs);
    const musicPassExpired = Boolean(
      typeof localVerifiedPasses.musicUploadExpiresAtMs === 'number' &&
        localVerifiedPasses.musicUploadExpiresAtMs > 0 &&
        localVerifiedPasses.musicUploadExpiresAtMs <= nowMs
    );
    const profileUnlockedSet = new Set(userProfile?.unlockedMovies ?? []);
    const subTrackedMovies = new Set(
      mergedUserSubscriptions
        .filter((s) => inferPlanAccessType(s.planId, planAccessTypeMap.get(s.planId)) === 'per-movie' && s.movieId)
        .map((s) => s.movieId as string)
    );
    const hasPrunablePerMovie = Object.entries(localVerifiedPasses.perMovieUnlocks).some(
      ([movieId, exp]) =>
        typeof exp === 'number' &&
        exp > 0 &&
        exp <= nowMs &&
        (subTrackedMovies.has(movieId) || !profileUnlockedSet.has(movieId))
    );
    if (timedPassExpired || musicPassExpired || hasPrunablePerMovie) {
      const nextPerMovieUnlocks: Record<string, number> = {};
      for (const [movieId, exp] of Object.entries(localVerifiedPasses.perMovieUnlocks)) {
        const isExpired = typeof exp === 'number' && exp > 0 && exp <= nowMs;
        if (isExpired && (subTrackedMovies.has(movieId) || !profileUnlockedSet.has(movieId))) {
          continue;
        }
        nextPerMovieUnlocks[movieId] = exp;
      }
      const nextCache: LocalVerifiedPassCache = {
        timedPass: timedPassExpired ? undefined : localVerifiedPasses.timedPass,
        musicUploadExpiresAtMs: musicPassExpired ? undefined : localVerifiedPasses.musicUploadExpiresAtMs,
        perMovieUnlocks: nextPerMovieUnlocks,
        subscriptions: localVerifiedPasses.subscriptions,
      };
      setLocalVerifiedPasses(nextCache);
      writeLocalVerifiedPasses(currentUser.uid, nextCache);
    }

    // Automatically remove strictly expired tracked per-movie unlocks from Firestore userProfile
    const rawProfileUnlocked = userProfile?.unlockedMovies ?? [];
    if (rawProfileUnlocked.length > 0 && mergedUserSubscriptions.length > 0) {
      const activeOrPermanentMovieIds = new Set<string>();
      for (const s of mergedUserSubscriptions) {
        if (inferPlanAccessType(s.planId, planAccessTypeMap.get(s.planId)) !== 'per-movie' || !s.movieId) continue;
        if (s.status !== 'active') continue;
        if (typeof s.expiresAtMs !== 'number' || s.expiresAtMs === 0 || s.expiresAtMs > nowMs) {
          activeOrPermanentMovieIds.add(s.movieId);
        }
      }
      const cleanedUnlocked = rawProfileUnlocked.filter(
        (id) => !subTrackedMovies.has(id) || activeOrPermanentMovieIds.has(id)
      );
      if (cleanedUnlocked.length !== rawProfileUnlocked.length) {
        const syncKey = `${currentUser.uid}:${cleanedUnlocked.join(',')}`;
        if (lastSyncedExpiredKeyRef.current !== syncKey) {
          lastSyncedExpiredKeyRef.current = syncKey;
          void syncExpiredUnlockedMovies(currentUser.uid, cleanedUnlocked).catch(() => {
            if (lastSyncedExpiredKeyRef.current === syncKey) {
              lastSyncedExpiredKeyRef.current = '';
            }
          });
        }
      }
    }
  }, [
    currentUser,
    localVerifiedPasses,
    nowMs,
    userProfile?.unlockedMovies,
    mergedUserSubscriptions,
    planAccessTypeMap,
  ]);

  const hasActiveTimedExpiry = passExpiresAtMs > 0;
  const activePlanObj = pricingPlans.find((p) => p.id === effectiveActivePlanId);
  const effectiveActivePlanType = effectiveActivePlanId
    ? inferPlanAccessType(effectiveActivePlanId, activePlanObj?.accessType)
    : null;
  const hasFullCatalogPass = Boolean(
    isAdmin ||
      (effectiveIsProfileSubscribed &&
        !hasActiveTimedExpiry &&
        Boolean(effectiveActivePlanId) &&
        effectiveActivePlanId !== 'none' &&
        effectiveActivePlanId !== 'single-movie' &&
        effectiveActivePlanType !== 'per-movie' &&
        effectiveActivePlanType !== 'music-upload')
  );
  const hasActiveTimedPass = Boolean(
    !isAdmin &&
      effectiveIsProfileSubscribed &&
      hasActiveTimedExpiry &&
      passExpiresAtMs > nowMs
  );
  const isWatchOnlyTimedPass = Boolean(
    hasActiveTimedPass &&
      !hasFullCatalogPass &&
      !isAgentPlanIdentity(effectiveActivePlanId, effectiveActivePlanLabel) &&
      isWatchOnlyPlan(activePlanObj ?? effectiveActivePlanId, effectiveActivePlanLabel)
  );
  const unlockedMovies = useMemo(() => {
    const profileUnlocked = userProfile?.unlockedMovies ?? [];
    const trackedMovieIds = new Set<string>();
    const permanentMovieIds = new Set<string>();
    const maxExpiryByMovie = new Map<string, number>();

    for (const sub of mergedUserSubscriptions) {
      if (inferPlanAccessType(sub.planId, planAccessTypeMap.get(sub.planId)) !== 'per-movie' || !sub.movieId) continue;
      trackedMovieIds.add(sub.movieId);
      if (sub.status !== 'active') continue;
      if (typeof sub.expiresAtMs === 'number' && sub.expiresAtMs > 0) {
        const prev = maxExpiryByMovie.get(sub.movieId) ?? 0;
        if (sub.expiresAtMs > prev) maxExpiryByMovie.set(sub.movieId, sub.expiresAtMs);
      } else {
        permanentMovieIds.add(sub.movieId);
      }
    }

    for (const [movieId, exp] of Object.entries(localVerifiedPasses.perMovieUnlocks)) {
      if (exp === 0) {
        permanentMovieIds.add(movieId);
      } else if (exp > 0) {
        trackedMovieIds.add(movieId);
        if (exp > nowMs) {
          const prev = maxExpiryByMovie.get(movieId) ?? 0;
          if (exp > prev) maxExpiryByMovie.set(movieId, exp);
        }
      }
    }

    const active = new Set<string>();
    for (const id of profileUnlocked) {
      if (!trackedMovieIds.has(id)) {
        active.add(id);
      } else if (permanentMovieIds.has(id) || (maxExpiryByMovie.get(id) ?? 0) > nowMs) {
        active.add(id);
      }
    }
    for (const id of permanentMovieIds) active.add(id);
    for (const [id, exp] of maxExpiryByMovie.entries()) {
      if (exp > nowMs) active.add(id);
    }
    return Array.from(active);
  }, [
    userProfile?.unlockedMovies,
    mergedUserSubscriptions,
    localVerifiedPasses.perMovieUnlocks,
    nowMs,
    planAccessTypeMap,
  ]);
  const musicUploadExpiresAtMs = Math.max(
    userProfile?.musicUploadExpiresAtMs ?? 0,
    localVerifiedPasses.musicUploadExpiresAtMs ?? 0
  );
  const hasMusicUploadPass = Boolean(
    isAdmin || (musicUploadExpiresAtMs > nowMs)
  );
  const isSubscribed =
    hasFullCatalogPass || hasActiveTimedPass || unlockedMovies.length > 0 || musicUploadExpiresAtMs > nowMs;
  const hasActiveAgentSubscription = useMemo(() => {
    if (isAdmin) return true;
    const profileIsAgent = Boolean(
      effectiveIsProfileSubscribed &&
        isAgentPlanIdentity(effectiveActivePlanId, effectiveActivePlanLabel) &&
        (passExpiresAtMs === 0 || passExpiresAtMs > nowMs)
    );
    if (profileIsAgent) return true;
    return mergedUserSubscriptions.some(
      (sub) =>
        sub.status === 'active' &&
        isAgentPlanIdentity(sub.planId, sub.planLabel) &&
        (!sub.expiresAtMs || sub.expiresAtMs > nowMs)
    );
  }, [
    isAdmin,
    effectiveIsProfileSubscribed,
    effectiveActivePlanId,
    effectiveActivePlanLabel,
    passExpiresAtMs,
    nowMs,
    mergedUserSubscriptions,
  ]);
  const activePlanLabel = isAdmin ? 'Admin · Free Access' : effectiveActivePlanLabel || null;
  const watchlist = userProfile?.watchlist ?? [];
  const downloads = userProfile?.downloads ?? [];

  const refreshGatewaySetupState = async () => {
    try {
      const nextState = await fetchPaymentGatewaySetupState();
      setGatewaySetupState(nextState);
      return nextState;
    } catch {
      return null;
    }
  };

  const gatewayVaultHydratedForUidRef = useRef<string | null>(null);

  useEffect(() => {
    void refreshGatewaySetupState();
    void fetchActivePaymentGateway()
      .then((gateway) => {
        setActivePaymentGateway(gateway);
        if (gateway) setGatewayLoadError(null);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!authReady || !currentUser || !isAdmin) {
      if (!currentUser) {
        gatewayVaultHydratedForUidRef.current = null;
      }
      return;
    }
    if (gatewayVaultHydratedForUidRef.current === currentUser.uid) return;
    gatewayVaultHydratedForUidRef.current = currentUser.uid;
    void fetchPaymentGatewayAdminStatus()
      .then(async (status) => {
        if (status.activeGateway || Object.values(status.configured || {}).some(Boolean)) {
          const [gateway] = await Promise.all([
            fetchActivePaymentGateway().catch(() => null),
            refreshGatewaySetupState(),
          ]);
          setActivePaymentGateway(gateway);
          if (gateway) {
            setGatewayLoadError(null);
          }
        }
      })
      .catch(() => {
        gatewayVaultHydratedForUidRef.current = null;
      });
  }, [authReady, currentUser, isAdmin]);

  useEffect(() => {
    if (isAuthOpen || isSubscribeOpen) {
      void refreshGatewaySetupState();
    }
  }, [isAuthOpen, isSubscribeOpen]);

  const handleOpenGatewaySetup = () => {
    setIsAuthOpen(false);
    setIsSubscribeOpen(false);
    setIsGatewaySetupOpen(true);
    void refreshGatewaySetupState();
  };

  const handleOpenSubscribe = (
    targetMovie?: CatalogItem | { id: string; title: string } | null,
    preferredPlan?: CheckoutPlanId
  ) => {
    setNowMs(Date.now());
    setPaymentFailureNotice(null);
    setPreferredSubscribePlan(preferredPlan ?? null);
    if (targetMovie && 'id' in targetMovie) {
      setCheckoutTargetMovie({ id: targetMovie.id, title: targetMovie.title });
      if (preferredPlan) {
        setPendingAutoStartDraft((prev) =>
          prev?.planId === preferredPlan ? prev : { planId: preferredPlan }
        );
      }
    } else {
      setCheckoutTargetMovie(null);
      if (preferredPlan) {
        setPendingAutoStartDraft((prev) =>
          prev?.planId === preferredPlan ? prev : { planId: preferredPlan }
        );
      }
    }
    setIsSubscribeOpen(true);
    setGatewayLoadError(null);
    if (!activePaymentGatewayRef.current) {
      setIsGatewayLoading(true);
    }
    void refreshPricingPlans().catch(() => undefined);
    void refreshGatewaySetupState();
    void fetchActivePaymentGateway()
      .then((gateway) => {
        setActivePaymentGateway(gateway);
        if (!gateway) {
          setGatewayLoadError(
            isAdmin
              ? 'PesaJet credentials are not loaded on this server. Re-enter your PesaJet API keys in Payment Gateways or set PESAJET_PUBLIC_KEY and PESAJET_SECRET_KEY in environment secrets.'
              : 'PesaJet payments are temporarily unavailable. Contact the site administrator.'
          );
        }
      })
      .catch((error) => {
        setGatewayLoadError(error instanceof Error ? error.message : 'Payment settings are unavailable.');
      })
      .finally(() => setIsGatewayLoading(false));
  };

  openSubscribeRef.current = (targetMovie, preferredPlan) =>
    handleOpenSubscribe(targetMovie, preferredPlan);

  const handleToggleWatchlist = async (id: string) => {
    if (!currentUser) {
      setIsAuthOpen(true);
      return;
    }
    const next = watchlist.includes(id)
      ? watchlist.filter((item) => item !== id)
      : [...watchlist, id];
    await updateUserWatchlist(currentUser.uid, next);
  };

  const handleDownloadComplete = async (id: string) => {
    if (
      !currentUser ||
      (!hasFullCatalogPass &&
        !(hasActiveTimedPass && !isWatchOnlyTimedPass) &&
        !unlockedMovies.includes(id))
    ) {
      return;
    }
    if (downloads.includes(id)) return;
    const nextDownloads = [...downloads, id];
    setUserProfile((prev) => (prev ? { ...prev, downloads: nextDownloads } : prev));
    try {
      await updateUserDownloads(currentUser.uid, nextDownloads);
    } catch (err) {
      console.error('Failed to sync downloads:', err);
    }
  };

  const handleRemoveDownload = async (id: string) => {
    if (!currentUser) return;
    const nextDownloads = downloads.filter((item) => item !== id);
    setUserProfile((prev) => (prev ? { ...prev, downloads: nextDownloads } : prev));
    try {
      await updateUserDownloads(currentUser.uid, nextDownloads);
    } catch (err) {
      console.error('Failed to sync download removal:', err);
    }
  };

  const handleOpenWatchItem = (item: CatalogItem) => {
    isMediaWatchActiveRef.current = true;
    stopPostOpenAudioRef.current();
    setShowOpeningAd(false);
    if (item.type === 'live-tv' && !isAdmin && !readStoredLiveTvPhone()) {
      setPendingLiveTvChannel(item);
      return;
    }
    if (item.type === 'short') {
      return;
    }
    setSelectedItem(item);
    setWatchMode('full');
    void refreshPricingPlans().catch(() => undefined);
  };

  const buildVerifiedSubscriptionFallback = (
    user: User,
    planId: UgandaPlanId,
    planLabel: string,
    amountUgx: number | undefined,
    paymentId: string,
    options?: {
      movieId?: string;
      movieTitle?: string;
      accessType?: PlanAccessType;
      durationMinutes?: number;
      phoneNumber?: string;
    }
  ): ActivatedUgandaSubscriptionResult => {
    const safePlanId = sanitizePricingPlanId(planId);
    const accessType = inferPlanAccessType(safePlanId, options?.accessType);
    const subId = paymentId.trim() || `sub-${user.uid.slice(0, 8)}-${Date.now()}`;
    const resolvedAmount =
      typeof amountUgx === 'number' && Number.isFinite(amountUgx) && amountUgx > 0
        ? Math.round(amountUgx * 100) / 100
        : DEFAULT_UGANDA_PRICES[safePlanId] ??
          (safePlanId === 'per-movie' ? 2000 : safePlanId === 'agent' ? 35000 : 1000);
    const rawMovieId = options?.movieId?.trim() || '';
    const safeMovieId = /^[a-zA-Z0-9_-]{1,128}$/.test(rawMovieId) ? rawMovieId : '';
    const safeMovieTitle = options?.movieTitle?.trim().slice(0, 120) || '';
    const durationMinutes =
      accessType === 'timed'
        ? typeof options?.durationMinutes === 'number' && options.durationMinutes > 0
          ? Math.round(options.durationMinutes)
          : Math.max(1, getDefaultDurationMinutesForPlan(safePlanId))
        : typeof options?.durationMinutes === 'number' && options.durationMinutes >= 0
        ? Math.round(options.durationMinutes)
        : accessType === 'per-movie'
        ? getDefaultDurationMinutesForPlan(safePlanId)
        : 0;
    const now = Date.now();
    const expiresAtMs = Math.round(
      accessType === 'timed'
        ? now + durationMinutes * 60 * 1000
        : accessType === 'per-movie' || accessType === 'all-movies'
        ? durationMinutes > 0
          ? now + durationMinutes * 60 * 1000
          : 0
        : accessType === 'music-upload'
        ? durationMinutes > 0
          ? now + durationMinutes * 60 * 1000
          : now + 60 * 1440 * 60 * 1000
        : 0
    );
    const subRecord: SubscriptionRecord = {
      id: subId,
      userId: user.uid,
      userEmail: (user.email || 'member@calmaleng.net').slice(0, 200),
      planId: safePlanId,
      planLabel: planLabel.slice(0, 80),
      amountUgx: resolvedAmount,
      status: 'active',
      ...(options?.phoneNumber ? { phoneNumber: options.phoneNumber } : {}),
      ...(accessType === 'per-movie' && safeMovieId ? { movieId: safeMovieId } : {}),
      ...(accessType === 'per-movie' && safeMovieId && safeMovieTitle
        ? { movieTitle: safeMovieTitle }
        : {}),
      ...(accessType === 'timed' ||
      accessType === 'music-upload' ||
      (accessType === 'per-movie' && expiresAtMs > 0)
        ? { expiresAtMs }
        : {}),
    };

    if (accessType === 'music-upload') {
      return {
        subId,
        planId: safePlanId,
        planLabel: subRecord.planLabel,
        accessType,
        amountUgx: resolvedAmount,
        expiresAtMs,
        isSubscribed: effectiveIsProfileSubscribed,
        activePlanId: effectiveActivePlanId,
        activePlanLabel: effectiveActivePlanLabel,
        passExpiresAtMs,
        musicUploadExpiresAtMs: expiresAtMs,
        unlockedMovies,
        subscriptionRecord: subRecord,
      };
    }

    const nextUnlocked =
      accessType === 'per-movie' && safeMovieId
        ? Array.from(new Set([...unlockedMovies, safeMovieId])).slice(0, 200)
        : unlockedMovies;
    const preserveExistingPassMeta =
      accessType === 'per-movie' &&
      (hasFullCatalogPass || hasActiveTimedPass) &&
      Boolean(effectiveActivePlanId && effectiveActivePlanId !== 'none');
    const nextActivePlanId = preserveExistingPassMeta ? effectiveActivePlanId : safePlanId;
    const nextPlanLabel = preserveExistingPassMeta
      ? effectiveActivePlanLabel
      : subRecord.planLabel;
    const nextPassExpiresAtMs =
      accessType === 'timed'
        ? expiresAtMs
        : accessType === 'all-movies'
        ? 0
        : passExpiresAtMs;

    return {
      subId,
      planId: safePlanId,
      planLabel: subRecord.planLabel,
      accessType,
      amountUgx: resolvedAmount,
      expiresAtMs,
      movieId: subRecord.movieId,
      movieTitle: subRecord.movieTitle,
      isSubscribed: true,
      activePlanId: nextActivePlanId,
      activePlanLabel: nextPlanLabel,
      passExpiresAtMs: nextPassExpiresAtMs,
      musicUploadExpiresAtMs: musicUploadExpiresAtMs || undefined,
      unlockedMovies: nextUnlocked,
      subscriptionRecord: subRecord,
    };
  };

  const applyActivatedSubscriptionOptimistic = (
    result: ActivatedUgandaSubscriptionResult | undefined,
    user: User
  ) => {
    if (!result) return;
    const now = Date.now();
    setNowMs(now);
    setLocalVerifiedPasses((prev) => {
      const nextPerMovie = { ...prev.perMovieUnlocks };
      if (result.accessType === 'per-movie' && result.movieId) {
        const existingExp = nextPerMovie[result.movieId];
        if (existingExp !== 0) {
          nextPerMovie[result.movieId] =
            result.expiresAtMs === 0
              ? 0
              : Math.max(typeof existingExp === 'number' ? existingExp : 0, result.expiresAtMs);
        }
      }
      const prevTp = prev.timedPass;
      const nextTimedPass =
        result.accessType === 'timed'
          ? prevTp?.isUnlimited
            ? prevTp
            : prevTp && !prevTp.isUnlimited && prevTp.passExpiresAtMs > result.passExpiresAtMs
            ? prevTp
            : {
                activePlanId: result.activePlanId,
                activePlanLabel: result.activePlanLabel,
                passExpiresAtMs: result.passExpiresAtMs,
                isUnlimited: false,
                activatedAtMs: now,
              }
          : result.accessType === 'all-movies'
          ? {
              activePlanId: result.activePlanId,
              activePlanLabel: result.activePlanLabel,
              passExpiresAtMs: 0,
              isUnlimited: true,
              activatedAtMs: now,
            }
          : prevTp;
      const nextMusicExpiry =
        result.accessType === 'music-upload'
          ? Math.max(prev.musicUploadExpiresAtMs ?? 0, result.musicUploadExpiresAtMs ?? result.expiresAtMs)
          : prev.musicUploadExpiresAtMs;
      const nextSubs = [
        result.subscriptionRecord,
        ...prev.subscriptions.filter((sub) => sub.id !== result.subscriptionRecord.id),
      ].slice(0, 25);
      const nextCache: LocalVerifiedPassCache = {
        timedPass: nextTimedPass,
        musicUploadExpiresAtMs: nextMusicExpiry,
        perMovieUnlocks: nextPerMovie,
        subscriptions: nextSubs,
      };
      writeLocalVerifiedPasses(user.uid, nextCache);
      return nextCache;
    });
    setUserProfile((prev) => {
      const base: UserProfile = prev ?? {
        uid: user.uid,
        email: user.email || 'user@calmaleng.net',
        displayName: user.displayName || 'Member',
        role: 'user',
        isSubscribed: false,
        activePlanId: 'none',
        activePlanLabel: '',
        watchlist: [],
        downloads: [],
      };
      return {
        ...base,
        isSubscribed: result.isSubscribed,
        activePlanId: result.activePlanId,
        activePlanLabel: result.activePlanLabel,
        passExpiresAtMs: result.passExpiresAtMs,
        musicUploadExpiresAtMs:
          result.musicUploadExpiresAtMs ?? base.musicUploadExpiresAtMs,
        unlockedMovies: Array.from(
          new Set([...(base.unlockedMovies ?? []), ...result.unlockedMovies])
        ),
      };
    });
    setUserSubscriptions((prev) => {
      const next = prev.filter((sub) => sub.id !== result.subscriptionRecord.id);
      return [result.subscriptionRecord, ...next];
    });
  };

  const activateVerifiedPlanWithFallback = async (
    user: User,
    planId: UgandaPlanId,
    planLabel: string,
    amountUgx: number | undefined,
    paymentId: string,
    options?: {
      movieId?: string;
      movieTitle?: string;
      accessType?: PlanAccessType;
      durationMinutes?: number;
      phoneNumber?: string;
    }
  ): Promise<ActivatedUgandaSubscriptionResult> => {
    const isTransientSyncError = (err: unknown): boolean => {
      const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
      return (
        msg.includes('unavailable') ||
        msg.includes('aborted') ||
        msg.includes('deadline-exceeded') ||
        msg.includes('client is offline') ||
        msg.includes('not ready yet') ||
        msg.includes('network') ||
        msg.includes('internal')
      );
    };

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const activation = await activateUgandaSubscription(
          user,
          planId,
          planLabel,
          amountUgx,
          paymentId,
          options
        );
        if (activation) {
          return activation;
        }
      } catch (err) {
        if (attempt === 0 && isTransientSyncError(err)) {
          await new Promise((resolve) => window.setTimeout(resolve, 1500));
          continue;
        }
        console.error('Firestore subscription sync failed after payment verification:', err);
        break;
      }
    }
    return buildVerifiedSubscriptionFallback(
      user,
      planId,
      planLabel,
      amountUgx,
      paymentId,
      options
    );
  };

  const activateAndSyncVerifiedSubscription = (
    user: User,
    planId: UgandaPlanId,
    planLabel: string,
    amountUgx: number | undefined,
    paymentId: string,
    options?: {
      movieId?: string;
      movieTitle?: string;
      accessType?: PlanAccessType;
      durationMinutes?: number;
      phoneNumber?: string;
    }
  ): ActivatedUgandaSubscriptionResult => {
    const optimistic = buildVerifiedSubscriptionFallback(
      user,
      planId,
      planLabel,
      amountUgx,
      paymentId,
      options
    );
    applyActivatedSubscriptionOptimistic(optimistic, user);
    void activateVerifiedPlanWithFallback(
      user,
      planId,
      planLabel,
      amountUgx,
      paymentId,
      options
    ).then((persisted) => {
      if (auth.currentUser?.uid === user.uid) {
        applyActivatedSubscriptionOptimistic(persisted, user);
      }
    });
    return optimistic;
  };

  const handleWatchNowFromReceipt = (
    receipt: ConfirmedCustomPaymentReceipt,
    options?: { autoUnlocked?: boolean }
  ) => {
    isMediaWatchActiveRef.current = true;
    stopPostOpenAudioRef.current();
    setPendingAutoStartDraft(null);
    setPreferredSubscribePlan(null);
    setConfirmedCustomReceipt(null);
    setPaymentFailureNotice(null);
    setIsSubscribeOpen(false);
    setShowOpeningAd(false);
    setNowMs(Date.now());

    const liveCatalog = catalogItemsRef.current;
    const matchedMovie = receipt.movieId
      ? liveCatalog.find((item) => item.id === receipt.movieId) ?? null
      : null;
    if (options?.autoUnlocked) {
      const targetTitle = matchedMovie?.title || receipt.movieTitle;
      showUnlockToast(
        targetTitle
          ? `Payment confirmed — "${targetTitle}" is unlocked and playing.`
          : 'Payment confirmed — your pass is active and unlocked.'
      );
    }
    const isPlayableFullItem = (item: CatalogItem) =>
      item.type !== 'music' && item.type !== 'short' && item.type !== 'live-tv';
    if (receipt.movieId && !matchedMovie) {
      setPendingAutoWatch({ id: receipt.movieId, title: receipt.movieTitle });
      return;
    }
    setPendingAutoWatch(null);
    const currentSelected = activeSelectedItemRef.current;
    const targetToWatch =
      (matchedMovie && isPlayableFullItem(matchedMovie) ? matchedMovie : null) ??
      (currentSelected && isPlayableFullItem(currentSelected) ? currentSelected : null) ??
      liveCatalog.find((item) => item.type === 'movie' || item.type === 'series') ??
      null;

    if (targetToWatch) {
      setSelectedItem(targetToWatch);
      setWatchMode('full');
      setAutoPlayNonce((n) => n + 1);
    } else if (receipt.planLabel) {
      showUnlockToast(`Payment confirmed — ${receipt.planLabel} is unlocked and ready.`);
    }
  };
  handleWatchNowRef.current = handleWatchNowFromReceipt;

  useEffect(() => {
    if (!pendingAutoWatch) return;
    const matched = catalogItems.find((item) => item.id === pendingAutoWatch.id);
    if (!matched) return;
    setPendingAutoWatch(null);
    if (matched.type === 'short') return;
    setShowOpeningAd(false);
    setSelectedItem(matched);
    setWatchMode('full');
    setAutoPlayNonce((n) => n + 1);
  }, [pendingAutoWatch, catalogItems]);


  const handleSelectNavigationItem = (item: NavigationItem) => {
    if (item.actionType === 'login') {
      setIsAuthOpen(true);
      return;
    }
    if (item.actionType === 'subscribe') {
      handleOpenSubscribe();
      return;
    }
    if (selectedItem && watchMode === 'full') {
      setWatchMode('mini');
    }

    setActiveNavItemId(item.id);
    if (item.actionType === 'watchlist') {
      setShowWatchlistOnly(true);
      setShowDownloadedOnly(false);
      setActiveTab('home');
      setSelectedGenre('All');
      return;
    }

    setShowWatchlistOnly(false);
    setShowDownloadedOnly(false);
    if (item.actionType === 'genre') {
      setActiveTab('home');
      setSelectedGenre(item.genreFilter?.trim() || 'All');
      return;
    }

    const mappedTab: NavTab =
      item.actionType === 'movies' ||
      item.actionType === 'series' ||
      item.actionType === 'live-tv' ||
      item.actionType === 'agent'
        ? item.actionType
        : 'home';
    setActiveTab(mappedTab);
    setSelectedGenre(item.genreFilter?.trim() || 'All');
  };

  const handleResetFilters = () => {
    if (selectedItem && watchMode === 'full') {
      setWatchMode('mini');
    }
    const defaultHome =
      siteAppearance.navigationItems.find((item) => item.actionType === 'home' && !item.genreFilter) ||
      siteAppearance.navigationItems[0];
    setActiveTab('home');
    setActiveNavItemId(defaultHome?.id || 'home');
    setSearchQuery('');
    setSelectedGenre('All');
    setShowWatchlistOnly(false);
    setShowDownloadedOnly(false);
  };

  const handleOpenLiveTv = () => {
    const liveTvItem = siteAppearance.navigationItems.find(
      (item) => item.actionType === 'live-tv'
    );
    if (liveTvItem) {
      handleSelectNavigationItem(liveTvItem);
      return;
    }
    if (selectedItem && watchMode === 'full') {
      setWatchMode('mini');
    }
    setShowWatchlistOnly(false);
    setShowDownloadedOnly(false);
    setActiveTab('live-tv');
    setActiveNavItemId('startimes');
    setSelectedGenre('All');
  };

  const catalogById = useMemo(
    () => new Map(catalogItems.map((item) => [item.id, item])),
    [catalogItems]
  );

  const libraryDownloadedCount = useMemo(() => {
    const downloadSet = new Set(downloads);
    return catalogItems.filter(
      (item) => (item.type === 'movie' || item.type === 'series') && downloadSet.has(item.id)
    ).length;
  }, [catalogItems, downloads]);

  const starTimesChannels = useMemo(
    () => catalogItems.filter((item) => item.type === 'live-tv'),
    [catalogItems]
  );

  const effectivePosterOrderIds = useMemo(
    () =>
      siteLayout.hasSaved
        ? siteLayout.posterOrderIds
        : siteAppearance.posterOrderIds ?? [],
    [siteLayout.hasSaved, siteLayout.posterOrderIds, siteAppearance.posterOrderIds]
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const moviesTabLabel = (
      siteAppearance.navigationItems.find((nav) => nav.actionType === 'movies')?.label ||
      siteAppearance.navigationLabels.movies ||
      'Nigerians'
    )
      .trim()
      .toLowerCase();
    const seriesTabLabel = (
      siteAppearance.navigationItems.find((nav) => nav.actionType === 'series')?.label ||
      siteAppearance.navigationLabels.series ||
      'Action'
    )
      .trim()
      .toLowerCase();
    const isNigerianTab = moviesTabLabel.includes('nigerian');
    const isActionTab = seriesTabLabel.includes('action');

    const filtered = catalogItems.filter((item) => {
      if (item.type === 'music' || item.type === 'short') return false;
      const isInAgentExclusiveWindow =
        typeof item.agentExclusiveUntilMs === 'number' && item.agentExclusiveUntilMs > nowMs;
      if (isInAgentExclusiveWindow && !showWatchlistOnly && !showDownloadedOnly) {
        return false;
      }
      const isNigerian = isNigerianCatalogItem(item);
      const isAction = isActionCatalogItem(item);

      if (showWatchlistOnly && !watchlist.includes(item.id)) return false;
      if (showDownloadedOnly && !downloads.includes(item.id)) return false;
      if (item.type === 'live-tv') return false;
      if (activeTab === 'movies') {
        if (isNigerianTab) {
          if (!isNigerian) return false;
        } else if (item.type !== 'movie') {
          return false;
        }
      }
      if (activeTab === 'series') {
        if (isActionTab) {
          if (!isAction) return false;
        } else if (item.type !== 'series') {
          return false;
        }
      }
      if (selectedGenre !== 'All') {
        const targetGenre = selectedGenre.trim().toLowerCase();
        const itemGenre = item.genre.trim().toLowerCase();
        if (targetGenre === 'cartoons' || targetGenre === 'cartoon') {
          const matchesCartoon =
            itemGenre.includes('cartoon') ||
            itemGenre.includes('animation') ||
            itemGenre.includes('anime') ||
            itemGenre.includes('kids');
          if (!matchesCartoon) return false;
        } else if (targetGenre === 'nigerian') {
          if (!isNigerian) return false;
        } else if (targetGenre === 'action') {
          if (!isAction) return false;
        } else {
          const genreTokens = itemGenre
            .split(/[,/&|+]+/)
            .map((part) => part.trim())
            .filter(Boolean);
          if (itemGenre !== targetGenre && !genreTokens.includes(targetGenre)) {
            return false;
          }
        }
      }
      if (q) {
        const matchTitle = item.title.toLowerCase().includes(q);
        const matchArtist = Boolean(item.artist && item.artist.toLowerCase().includes(q));
        const matchGenre = item.genre.toLowerCase().includes(q);
        const matchYear = String(item.year).includes(q);
        const matchCast = item.cast.some((c) => c.toLowerCase().includes(q));
        if (!matchTitle && !matchArtist && !matchGenre && !matchYear && !matchCast) return false;
      }
      return true;
    });
    return sortItemsByPosterOrder(filtered, effectivePosterOrderIds);
  }, [
    catalogItems,
    effectivePosterOrderIds,
    activeTab,
    searchQuery,
    selectedGenre,
    showWatchlistOnly,
    showDownloadedOnly,
    watchlist,
    downloads,
    nowMs,
    siteAppearance.navigationItems,
    siteAppearance.navigationLabels.movies,
    siteAppearance.navigationLabels.series,
  ]);

  const activeNavItem = useMemo(
    () => siteAppearance.navigationItems.find((item) => item.id === activeNavItemId) ?? null,
    [siteAppearance.navigationItems, activeNavItemId]
  );

  const activeLabel = useMemo(() => {
    const parts: string[] = [];
    if (showWatchlistOnly) {
      parts.push(activeNavItem?.actionType === 'watchlist' ? activeNavItem.label : 'My Saved List');
    } else if (activeTab === 'movies') {
      parts.push(
        activeNavItem?.actionType === 'movies'
          ? activeNavItem.label
          : siteAppearance.navigationLabels.movies || 'Nigerians'
      );
    } else if (activeTab === 'series') {
      parts.push(
        activeNavItem?.actionType === 'series'
          ? activeNavItem.label
          : siteAppearance.navigationLabels.series || 'Action'
      );
    } else if (activeTab === 'live-tv') {
      parts.push(
        activeNavItem?.actionType === 'live-tv'
          ? activeNavItem.label
          : siteAppearance.navigationLabels.liveTv || 'Live TV'
      );
    } else if (activeTab === 'agent') {
      parts.push(
        activeNavItem?.actionType === 'agent'
          ? activeNavItem.label
          : siteAppearance.navigationLabels.music || 'Agent'
      );
    } else if (activeNavItem?.actionType === 'genre') {
      parts.push(activeNavItem.label);
    }
    if (selectedGenre !== 'All' && activeNavItem?.label.toLowerCase() !== selectedGenre.toLowerCase()) {
      parts.push(selectedGenre);
    }
    if (showDownloadedOnly) {
      parts.push(siteAppearance.homeSections.downloadedTabLabel || 'Downloaded');
    }
    if (searchQuery.trim()) parts.push(`"${searchQuery.trim()}"`);
    if (parts.length === 0) return undefined;
    return `${parts.join(' · ')} (${filteredItems.length})`;
  }, [
    activeTab,
    activeNavItem,
    selectedGenre,
    searchQuery,
    showWatchlistOnly,
    showDownloadedOnly,
    filteredItems.length,
    siteAppearance.navigationLabels,
    siteAppearance.homeSections.downloadedTabLabel,
  ]);

  // Relay checkout-iframe return immediately without blocking on child-frame Firebase Auth
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.self === window.top || window.name !== 'calmaleng-checkout-frame') return;
    const params = new URLSearchParams(window.location.search);
    const orderToken = params.get('payment_order');
    const gateway = params.get('payment_gateway');
    if (!orderToken || !gateway) return;
    const providerReference =
      params.get('OrderTrackingId') ||
      params.get('orderTrackingId') ||
      params.get('providerReference') ||
      params.get('reference') ||
      undefined;

    window.parent.postMessage(
      {
        type: 'calmaleng-payment-callback',
        orderToken,
        providerReference,
      },
      window.location.origin
    );
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (
      typeof window !== 'undefined' &&
      window.self !== window.top &&
      window.name === 'calmaleng-checkout-frame'
    ) {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const orderToken = params.get('payment_order');
    const gateway = params.get('payment_gateway');
    if (!orderToken || !gateway) return;

    setShowOpeningAd(false);

    if (!currentUser) {
      setIsAuthOpen(true);
      return;
    }

    const providerReference =
      params.get('OrderTrackingId') ||
      params.get('orderTrackingId') ||
      params.get('providerReference') ||
      params.get('reference') ||
      undefined;

    let active = true;
    const CONFIRMED_STATUSES = new Set([
      'COMPLETED',
      'COMPLETE',
      'CONFIRMED',
      'APPROVED',
      'VERIFIED',
      'SUCCESS',
      'SUCCEEDED',
      'SUCCESSFUL',
      'PAID',
      'SETTLED',
      'TS',
    ]);
    const verifyCallback = async () => {
      const savedPending = readPendingPaymentState(currentUser.uid);
      let consecutiveErrors = 0;
      for (let attempt = 0; attempt < 60 && active; attempt += 1) {
        let nextDelayMs = attempt < 15 ? 1000 : attempt < 30 ? 2000 : 4000;
        try {
          const data = await verifyPaymentGatewayCheckout(
            orderToken,
            providerReference
          );
          if (!active) return;
          consecutiveErrors = 0;
          if (data.isSplitPayment && !data.splitComplete) {
            return;
          }
          if (data.verified && data.planId && data.planLabel && data.paymentId) {
            clearPendingPaymentState(currentUser.uid);
            setPaymentFailureNotice(null);
            if (data.planId === 'custom-amount') {
              setConfirmedCustomReceipt({
                amount: data.totalAmount ?? data.amount ?? 0,
                currency: data.currency || 'UGX',
                planLabel: data.planLabel,
                paymentId: data.paymentId,
                completedPaymentIds: data.completedPaymentIds,
                planId: 'custom-amount',
              });
              setIsSubscribeOpen(true);
              window.history.replaceState({}, document.title, window.location.pathname);
              return;
            }
            const matchedPlan = pricingPlansRef.current.find((p) => p.id === data.planId);
            const resolvedAccessType = inferPlanAccessType(
              data.planId,
              data.accessType ?? matchedPlan?.accessType
            );
            const resolvedDurationMinutes = data.durationMinutes ?? matchedPlan?.durationMinutes;
            const resolvedAmount = data.totalAmount ?? data.amount ?? pricingRef.current[data.planId];
            const currentSelected = activeSelectedItemRef.current;
            const fallbackMovie =
              currentSelected &&
              currentSelected.type !== 'music' &&
              currentSelected.type !== 'live-tv' &&
              currentSelected.type !== 'short'
                ? currentSelected
                : null;
            const activationMovieId =
              data.movieId ?? savedPending?.movieId ?? fallbackMovie?.id ?? undefined;
            const catalogMatchedTitle = activationMovieId
              ? catalogItemsRef.current.find((c) => c.id === activationMovieId)?.title
              : undefined;
            const activationMovieTitle =
              data.movieTitle ??
              savedPending?.movieTitle ??
              catalogMatchedTitle ??
              fallbackMovie?.title ??
              undefined;
            const activationPhoneNumber =
              typeof data.payerPhone === 'string' && data.payerPhone.trim()
                ? data.payerPhone.trim()
                : undefined;
            activateAndSyncVerifiedSubscription(
              currentUser,
              data.planId,
              data.planLabel,
              resolvedAmount,
              data.paymentId,
              {
                movieId: activationMovieId,
                movieTitle: activationMovieTitle,
                accessType: resolvedAccessType,
                durationMinutes: resolvedDurationMinutes,
                phoneNumber: activationPhoneNumber,
              }
            );
            const receipt: ConfirmedCustomPaymentReceipt = {
              amount: resolvedAmount ?? 0,
              currency: data.currency || 'UGX',
              planLabel: data.planLabel,
              paymentId: data.paymentId,
              completedPaymentIds: data.completedPaymentIds,
              planId: data.planId,
              accessType: resolvedAccessType,
              durationMinutes: resolvedDurationMinutes,
              movieId: activationMovieId,
              movieTitle: activationMovieTitle,
              phoneNumber: activationPhoneNumber,
            };
            window.history.replaceState({}, document.title, window.location.pathname);
            setConfirmedCustomReceipt(receipt);
            setIsSubscribeOpen(true);
            if (!activePaymentGatewayRef.current) {
              void fetchActivePaymentGateway()
                .then((gateway) => setActivePaymentGateway(gateway))
                .catch(() => undefined);
            }
            return;
          }
          const upperStatus = data.status.toUpperCase();
          if (!data.verified && CONFIRMED_STATUSES.has(upperStatus) && data.reason) {
            clearPendingPaymentState(currentUser.uid);
            window.history.replaceState({}, document.title, window.location.pathname);
            showUnlockToast(data.reason);
            return;
          }
          const isInsufficientDirect =
            !data.verified && isInsufficientBalanceFailure(upperStatus, data.reason);
          if (
            isInsufficientDirect ||
            [
              'FAILED',
              'FAILURE',
              'DECLINED',
              'REJECTED',
              'CANCELLED',
              'CANCELED',
              'UNSUCCESSFUL',
              'ABORTED',
              'ERROR',
              'VOIDED',
              'TIMEOUT',
              'EXPIRED',
              'TF',
              'REVERSED',
              'INSUFFICIENT_FUNDS',
              'INSUFFICIENT_BALANCE',
              'LOW_BALANCE',
              'NOT_ENOUGH_FUNDS',
            ].includes(upperStatus)
          ) {
            clearPendingPaymentState(currentUser.uid);
            window.history.replaceState({}, document.title, window.location.pathname);
            const classifiedFailure = classifyPaymentFailure(upperStatus, data.reason);
            const failurePlanId = data.planId ?? savedPending?.planId ?? undefined;
            const failureAccessType =
              data.accessType ??
              (failurePlanId
                ? pricingPlansRef.current.find((p) => p.id === failurePlanId)?.accessType
                : undefined);
            if (
              classifiedFailure.isInsufficientBalance &&
              failurePlanId !== 'custom-amount' &&
              failureAccessType !== 'music-upload'
            ) {
              const failureMovieId = data.movieId ?? savedPending?.movieId ?? undefined;
              const failureMovieTitle = data.movieTitle ?? savedPending?.movieTitle ?? undefined;
              const failurePhone =
                (typeof data.payerPhone === 'string' && data.payerPhone.trim()) ||
                savedPending?.phone?.trim() ||
                undefined;
              if (failureMovieId) {
                const matched = catalogItemsRef.current.find((item) => item.id === failureMovieId);
                setCheckoutTargetMovie({
                  id: failureMovieId,
                  title: failureMovieTitle || matched?.title || '',
                });
              }
              if (failurePlanId && failurePlanId !== 'custom-amount') {
                setPreferredSubscribePlan(failurePlanId);
              }
              setConfirmedCustomReceipt(null);
              setPaymentFailureNotice({
                planId: failurePlanId,
                movieId: failureMovieId,
                movieTitle: failureMovieTitle,
                phone: failurePhone,
                status: upperStatus,
                reason: data.reason,
                title: classifiedFailure.title,
                message: classifiedFailure.message,
                isInsufficientBalance: true,
              });
              setIsSubscribeOpen(true);
            }
            return;
          }
        } catch (error) {
          console.error('Payment return verification failed:', error);
          consecutiveErrors += 1;
          if (error instanceof PaymentApiError && [400, 403, 409].includes(error.status)) {
            clearPendingPaymentState(currentUser.uid);
            window.history.replaceState({}, document.title, window.location.pathname);
            showUnlockToast(error.message);
            return;
          }
          if (error instanceof PaymentApiError && error.status === 429 && error.retryAfterSec) {
            nextDelayMs = Math.min(30_000, Math.max(5000, error.retryAfterSec * 1000));
          } else {
            nextDelayMs = Math.min(20_000, 5000 + consecutiveErrors * 3000);
          }
        }
        await new Promise((resolve) => window.setTimeout(resolve, nextDelayMs));
      }
    };

    void verifyCallback();
    return () => {
      active = false;
    };
  }, [authReady, currentUser]);

  // Recover and auto-unlock any in-flight payment if the user closed the modal,
  // reopened it during a push payment, switched to their mobile money prompt,
  // or reloaded the tab before confirmation arrived.
  useEffect(() => {
    if (!authReady || !currentUser || isCheckoutRelayFrame) return;
    if (typeof window === 'undefined') return;
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('payment_order') && urlParams.get('payment_gateway')) return;

    let active = true;
    let timerId: number | null = null;
    let checking = false;
    let lastCheckAtMs = 0;
    let consecutiveErrors = 0;
    let checksRun = 0;
    let nextDelayOverrideMs: number | null = null;
    let notifiedTransientError = false;
    const CONFIRMED_STATUSES = new Set([
      'COMPLETED',
      'COMPLETE',
      'CONFIRMED',
      'APPROVED',
      'VERIFIED',
      'SUCCESS',
      'SUCCEEDED',
      'SUCCESSFUL',
      'PAID',
      'SETTLED',
      'TS',
    ]);

    const runCheck = async (force = false): Promise<boolean> => {
      if (!active || checking) return false;
      const pending = readPendingPaymentState(currentUser.uid);
      if (!pending) return true;
      // Skip only while SubscribeModal is actively rendering and polling its own checkout iframe.
      if (isSubscribeOpenRef.current && isModalIframePollingRef.current) return false;
      if (auth.currentUser && auth.currentUser.uid !== currentUser.uid) return false;
      const now = Date.now();
      if (!force && now - lastCheckAtMs < 500) return false;
      lastCheckAtMs = now;
      checking = true;
      checksRun += 1;
      try {
        const data = await verifyPaymentGatewayCheckout(
          pending.token,
          pending.providerReference,
          pending.splitToken
        );
        if (!active) return false;
        consecutiveErrors = 0;
        nextDelayOverrideMs = null;
        notifiedTransientError = false;
        if (isSubscribeOpenRef.current && isModalIframePollingRef.current) return false;
        if (auth.currentUser && auth.currentUser.uid !== currentUser.uid) return false;
        if (data.verified && data.isSplitPayment && !data.splitComplete && data.nextSplitToken) {
          const nextPlanId = data.planId || pending.planId || 'single-movie';
          try {
            const nextPayment = await startPaymentGatewayCheckout(nextPlanId, {
              splitToken: data.nextSplitToken,
              phone: pending.phone || undefined,
            });
            savePendingPaymentState({
              token: nextPayment.orderToken,
              providerReference: nextPayment.providerReference,
              phone: pending.phone,
              redirectUrl: nextPayment.redirectUrl || undefined,
              movieId: data.movieId ?? pending.movieId,
              movieTitle: data.movieTitle ?? pending.movieTitle,
              planId: nextPlanId,
              splitToken: nextPayment.splitToken || data.nextSplitToken,
              uid: currentUser.uid,
              createdAtMs: Date.now(),
            });
          } catch {
            // Keep polling / wait for next resume
          }
          return false;
        }
        if (data.isSplitPayment && !data.splitComplete) {
          return false;
        }
        if (data.verified && data.planId && data.planLabel && data.paymentId) {
          clearPendingPaymentState(currentUser.uid);
          setPaymentFailureNotice(null);
          if (data.planId === 'custom-amount') {
            setConfirmedCustomReceipt({
              amount: data.totalAmount ?? data.amount ?? 0,
              currency: data.currency || 'UGX',
              planLabel: data.planLabel,
              paymentId: data.paymentId,
              completedPaymentIds: data.completedPaymentIds,
              planId: 'custom-amount',
            });
            setIsSubscribeOpen(true);
            return true;
          }
          const matchedPlan = pricingPlansRef.current.find((p) => p.id === data.planId);
          const resolvedAccessType = inferPlanAccessType(
            data.planId,
            data.accessType ?? matchedPlan?.accessType
          );
          const resolvedDurationMinutes = data.durationMinutes ?? matchedPlan?.durationMinutes;
          const resolvedAmount = data.totalAmount ?? data.amount ?? pricingRef.current[data.planId];
          const currentSelected = activeSelectedItemRef.current;
          const fallbackMovie =
            currentSelected &&
            currentSelected.type !== 'music' &&
            currentSelected.type !== 'live-tv' &&
            currentSelected.type !== 'short'
              ? currentSelected
              : null;
          const activationMovieId =
            data.movieId ?? pending.movieId ?? fallbackMovie?.id ?? undefined;
          const catalogMatchedTitle = activationMovieId
            ? catalogItemsRef.current.find((c) => c.id === activationMovieId)?.title
            : undefined;
          const activationMovieTitle =
            data.movieTitle ??
            pending.movieTitle ??
            catalogMatchedTitle ??
            fallbackMovie?.title ??
            undefined;
          const activationPhoneNumber =
            (typeof data.payerPhone === 'string' && data.payerPhone.trim()) ||
            pending.phone?.trim() ||
            undefined;
          activateAndSyncVerifiedSubscription(
            currentUser,
            data.planId,
            data.planLabel,
            resolvedAmount,
            data.paymentId,
            {
              movieId: activationMovieId,
              movieTitle: activationMovieTitle,
              accessType: resolvedAccessType,
              durationMinutes: resolvedDurationMinutes,
              phoneNumber: activationPhoneNumber,
            }
          );
          const receipt: ConfirmedCustomPaymentReceipt = {
            amount: resolvedAmount ?? 0,
            currency: data.currency || 'UGX',
            planLabel: data.planLabel,
            paymentId: data.paymentId,
            completedPaymentIds: data.completedPaymentIds,
            planId: data.planId,
            accessType: resolvedAccessType,
            durationMinutes: resolvedDurationMinutes,
            movieId: activationMovieId,
            movieTitle: activationMovieTitle,
            phoneNumber: activationPhoneNumber,
          };
          setConfirmedCustomReceipt(receipt);
          setIsSubscribeOpen(true);
          if (!activePaymentGatewayRef.current) {
            void fetchActivePaymentGateway()
              .then((gateway) => setActivePaymentGateway(gateway))
              .catch(() => undefined);
          }
          return true;
        }
        const upperStatus = data.status.toUpperCase();
        if (!data.verified && CONFIRMED_STATUSES.has(upperStatus) && data.reason) {
          clearPendingPaymentState(currentUser.uid);
          showUnlockToast(data.reason);
          return true;
        }
        const isInsufficientDirect =
          !data.verified && isInsufficientBalanceFailure(upperStatus, data.reason);
        if (
          isInsufficientDirect ||
          [
            'FAILED',
            'FAILURE',
            'DECLINED',
            'REJECTED',
            'CANCELLED',
            'CANCELED',
            'UNSUCCESSFUL',
            'ABORTED',
            'ERROR',
            'VOIDED',
            'TIMEOUT',
            'EXPIRED',
            'TF',
            'REVERSED',
            'INSUFFICIENT_FUNDS',
            'INSUFFICIENT_BALANCE',
            'LOW_BALANCE',
            'NOT_ENOUGH_FUNDS',
          ].includes(upperStatus)
        ) {
          clearPendingPaymentState(currentUser.uid);
          const classifiedFailure = classifyPaymentFailure(upperStatus, data.reason);
          const failurePlanId = data.planId ?? pending.planId ?? undefined;
          const failureAccessType =
            data.accessType ??
            (failurePlanId
              ? pricingPlansRef.current.find((p) => p.id === failurePlanId)?.accessType
              : undefined);
          if (
            classifiedFailure.isInsufficientBalance &&
            failurePlanId !== 'custom-amount' &&
            failureAccessType !== 'music-upload'
          ) {
            const failureMovieId = data.movieId ?? pending.movieId ?? undefined;
            const failureMovieTitle = data.movieTitle ?? pending.movieTitle ?? undefined;
            const failurePhone =
              (typeof data.payerPhone === 'string' && data.payerPhone.trim()) ||
              pending.phone?.trim() ||
              undefined;
            if (failureMovieId) {
              const matched = catalogItemsRef.current.find((item) => item.id === failureMovieId);
              setCheckoutTargetMovie({
                id: failureMovieId,
                title: failureMovieTitle || matched?.title || '',
              });
            }
            if (failurePlanId && failurePlanId !== 'custom-amount') {
              setPreferredSubscribePlan(failurePlanId);
            }
            setConfirmedCustomReceipt(null);
            setPaymentFailureNotice({
              planId: failurePlanId,
              movieId: failureMovieId,
              movieTitle: failureMovieTitle,
              phone: failurePhone,
              status: upperStatus,
              reason: data.reason,
              title: classifiedFailure.title,
              message: classifiedFailure.message,
              isInsufficientBalance: true,
            });
            setIsSubscribeOpen(true);
            if (!activePaymentGatewayRef.current) {
              setIsGatewayLoading(true);
            }
            void fetchActivePaymentGateway()
              .then((gateway) => setActivePaymentGateway(gateway))
              .catch(() => undefined)
              .finally(() => setIsGatewayLoading(false));
          }
          return true;
        }
      } catch (err) {
        consecutiveErrors += 1;
        if (err instanceof PaymentApiError && [400, 403, 409].includes(err.status)) {
          clearPendingPaymentState(currentUser.uid);
          showUnlockToast(err.message);
          return true;
        }
        if (err instanceof PaymentApiError && err.status === 429) {
          nextDelayOverrideMs = err.retryAfterSec
            ? Math.min(30_000, Math.max(8000, err.retryAfterSec * 1000))
            : 12_000;
        } else {
          nextDelayOverrideMs = Math.min(20_000, 6000 + consecutiveErrors * 3000);
        }
        if (!notifiedTransientError && consecutiveErrors >= 3) {
          notifiedTransientError = true;
          const msg =
            err instanceof Error
              ? err.message
              : 'Still waiting to verify your payment. We will keep checking automatically.';
          showUnlockToast(msg);
        }
      } finally {
        checking = false;
      }
      return false;
    };

    const getNextDelayMs = () => {
      if (nextDelayOverrideMs !== null) return nextDelayOverrideMs;
      return checksRun < 30 ? 1000 : checksRun < 60 ? 1500 : 2500;
    };

    const scheduleNext = async (delayMs: number) => {
      if (!active) return;
      timerId = window.setTimeout(async () => {
        const done = await runCheck();
        if (!done && active) {
          void scheduleNext(getNextDelayMs());
        }
      }, delayMs);
    };

    const handleResume = () => {
      if (document.visibilityState === 'hidden') return;
      void runCheck(false);
    };

    window.addEventListener('focus', handleResume);
    window.addEventListener('pageshow', handleResume);
    window.addEventListener('online', handleResume);
    document.addEventListener('visibilitychange', handleResume);
    void runCheck(true).then((done) => {
      if (!done && active) {
        void scheduleNext(getNextDelayMs());
      }
    });

    return () => {
      active = false;
      window.removeEventListener('focus', handleResume);
      window.removeEventListener('pageshow', handleResume);
      window.removeEventListener('online', handleResume);
      document.removeEventListener('visibilitychange', handleResume);
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [authReady, currentUser, isSubscribeOpen, isCheckoutRelayFrame]);

  const isEmbeddedPaymentReturn = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return Boolean(
      params.get('payment_order') &&
        params.get('payment_gateway') &&
        window.self !== window.top &&
        window.name === 'calmaleng-checkout-frame'
    );
  }, []);

  const embeddedReturnGatewayName = useMemo(() => {
    return activePaymentGateway?.name || 'PesaJet';
  }, [activePaymentGateway]);

  if (isEmbeddedPaymentReturn) {
    return (
      <div
        className="relative min-h-dvh w-full text-foreground flex items-center justify-center p-6 font-sans"
        style={{ backgroundColor: 'var(--background, #f0f5fc)' }}
      >
        <div className="luo-ambient-backdrop" aria-hidden="true" />
        <div className="relative z-10 glass-panel-strong max-w-sm w-full rounded-2xl p-6 text-center space-y-3">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-subtle border-t-brand" />
          <h1 className="font-display text-lg font-bold text-foreground">Confirming your payment</h1>
          <p className="text-xs text-muted">
            {embeddedReturnGatewayName} returned your transaction. Your Wanluomovies pass will unlock automatically in a moment.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="relative min-h-dvh w-full text-foreground flex flex-col font-sans"
      style={{
        '--app-font-sans': SITE_FONT_PRESETS[siteAppearance.fontStyle].body,
        '--app-font-display': SITE_FONT_PRESETS[siteAppearance.fontStyle].display,
        '--brand': siteAppearance.theme.brandColor,
        '--background':
          (siteAppearance.theme.backgroundColor || '#f0f5fc').toLowerCase() === '#ffffff'
            ? '#f0f5fc'
            : siteAppearance.theme.backgroundColor || '#f0f5fc',
        '--header-bg': (() => {
          const raw = (siteAppearance.theme.headerBackgroundColor || '#f0f5fc').toLowerCase();
          const hex = raw === '#ffffff' ? '#f0f5fc' : raw;
          const clean = hex.replace('#', '');
          if (!/^[0-9a-f]{6}$/i.test(clean)) return 'rgba(240, 246, 255, 0.64)';
          return `rgba(${parseInt(clean.slice(0, 2), 16)}, ${parseInt(clean.slice(2, 4), 16)}, ${parseInt(clean.slice(4, 6), 16)}, 0.64)`;
        })(),
        '--footer-bg': (() => {
          const raw = (
            siteAppearance.theme.footerBackgroundColor ||
            siteAppearance.theme.headerBackgroundColor ||
            '#f0f5fc'
          ).toLowerCase();
          const hex = raw === '#ffffff' ? '#f0f5fc' : raw;
          const clean = hex.replace('#', '');
          if (!/^[0-9a-f]{6}$/i.test(clean)) return 'rgba(240, 246, 255, 0.6)';
          return `rgba(${parseInt(clean.slice(0, 2), 16)}, ${parseInt(clean.slice(2, 4), 16)}, ${parseInt(clean.slice(4, 6), 16)}, 0.6)`;
        })(),
      } as CSSProperties}
    >
      <div className="luo-ambient-backdrop" aria-hidden="true" />
      <div className="relative z-10 flex-1 flex flex-col min-h-dvh w-full">
      <Header
        branding={siteAppearance.branding}
        onLogoClick={handleResetFilters}
        onLiveTvClick={handleOpenLiveTv}
        onSubscribeClick={() => handleOpenSubscribe()}
        onLoginClick={() => setIsAuthOpen(true)}
        onAdminClick={() => {
          if (selectedItem && watchMode === 'full') {
            setWatchMode('mini');
          }
          setAdminInitialCatalogType(null);
          setIsAdminOpen(true);
        }}
        isSubscribed={isSubscribed}
        isAdmin={isAdmin}
        userEmail={currentUser?.email || null}
        searchQuery={searchQuery}
        onSearchChange={(val) => {
          setSearchQuery(val);
          if (activeTab === 'agent' && val.trim()) {
            setActiveTab('home');
            setActiveNavItemId('home');
          }
        }}
        searchPlaceholder={siteAppearance.branding.searchPlaceholder}
      />

      <div className="flex-1 mx-auto w-full max-w-7xl flex items-stretch">
        <DesktopSidebar
          items={siteAppearance.navigationItems}
          activeItemId={activeNavItemId}
          isLoginOpen={isAuthOpen}
          isSubscribeOpen={isSubscribeOpen}
          onSelectItem={handleSelectNavigationItem}
        />

        <div className="flex-1 min-w-0 flex flex-col">
          {activeTab === 'agent' && !showWatchlistOnly ? (
            <AgentPage
              agentPage={siteAppearance.agentPage}
              catalogItems={catalogItems}
              resolvedDurations={resolvedDurations}
              pricingPlans={pricingPlans}
              currentUser={currentUser}
              isAdmin={isAdmin}
              hasFullCatalogPass={hasFullCatalogPass}
              hasActiveTimedPass={hasActiveTimedPass}
              hasActiveAgentSubscription={hasActiveAgentSubscription}
              isWatchOnlyTimedPass={isWatchOnlyTimedPass}
              passExpiresAtMs={passExpiresAtMs}
              unlockedMovies={unlockedMovies}
              downloads={downloads}
              activePlanLabel={activePlanLabel}
              nowMs={nowMs}
              onSelectItem={handleOpenWatchItem}
              onBrowseMovies={handleResetFilters}
              onOpenSubscribe={(preferredPlan) => handleOpenSubscribe(null, preferredPlan)}
              onOpenAuth={() => setIsAuthOpen(true)}
              onCatalogChanged={refreshServerAgentMovies}
            />
          ) : activeTab === 'live-tv' && !showWatchlistOnly ? (
            <StarTimesDecoder
              channels={starTimesChannels}
              searchQuery={searchQuery}
              onSelectChannel={handleOpenWatchItem}
            />
          ) : (
            <>
              <h1 className="sr-only">
                {siteAppearance.branding?.siteName?.trim() || 'Wanluomovies'} — Nigerian &amp; Action Movies, Series &amp; TV
              </h1>
              <PosterGrid
                items={filteredItems}
                allCatalogItems={catalogItems}
                resolvedDurations={resolvedDurations}
                onSelectItem={handleOpenWatchItem}
                onResetFilters={handleResetFilters}
              homeSections={{
                ...siteAppearance.homeSections,
                showProducerStrip:
                  siteLayout.showProducerStrip ?? siteAppearance.homeSections.showProducerStrip,
              }}
              promoAds={siteAppearance.promoAds}
              featuredSlides={siteAppearance.featuredSlides}
              footerContacts={siteLayout.scrollingContacts ?? siteAppearance.footer.contacts}
              isHomeTab={activeTab === 'home' && !showWatchlistOnly}
              showDownloadFilter={!showWatchlistOnly && activeTab !== 'agent'}
              downloads={downloads}
              downloadedCount={libraryDownloadedCount}
              showDownloadedOnly={showDownloadedOnly}
              onToggleDownloadedOnly={setShowDownloadedOnly}
              onRemoveDownload={handleRemoveDownload}
              hasFooter={false}
              activeLabel={activeLabel}
              afterFeaturedSlot={
                <PWAInstallPrompt
                  inline
                  siteName={siteAppearance.branding.siteName}
                  suppressed={
                    isCheckoutRelayFrame ||
                    showOpeningAd ||
                    Boolean(activeSelectedItem && watchMode === 'full') ||
                    isSubscribeOpen ||
                    isAuthOpen ||
                    isAdminOpen ||
                    isGatewaySetupOpen
                  }
                />
              }
            />
            </>
          )}
        </div>
      </div>

      <BottomNav
        items={siteAppearance.navigationItems}
        activeItemId={activeNavItemId}
        isLoginOpen={isAuthOpen}
        isSubscribeOpen={isSubscribeOpen}
        navigationStyle={siteAppearance.navigationStyle}
        onSelectItem={handleSelectNavigationItem}
      />

      <DetailModal
        item={activeSelectedItem}
        catalogItems={catalogItems}
        onSelectItem={handleOpenWatchItem}
        watchMode={watchMode}
        onWatchModeChange={setWatchMode}
        user={currentUser}
        isAdmin={isAdmin}
        hasFullCatalogPass={hasFullCatalogPass}
        hasActiveTimedPass={hasActiveTimedPass}
        isWatchOnlyTimedPass={isWatchOnlyTimedPass}
        passExpiresAtMs={passExpiresAtMs}
        unlockedMovies={unlockedMovies}
        pricingPlans={pricingPlans}
        resolvedDurations={resolvedDurations}
        onResolvedDuration={recordDuration}
        nowMs={nowMs}
        isInWatchlist={activeSelectedItem ? watchlist.includes(activeSelectedItem.id) : false}
        isDownloaded={
          activeSelectedItem
            ? (hasFullCatalogPass ||
                (hasActiveTimedPass && !isWatchOnlyTimedPass) ||
                unlockedMovies.includes(activeSelectedItem.id)) &&
              downloads.includes(activeSelectedItem.id)
            : false
        }
        onToggleWatchlist={handleToggleWatchlist}
        onDownloadComplete={handleDownloadComplete}
        onRemoveDownload={handleRemoveDownload}
        onDeleteMusic={async (song) => {
          if (firestoreCatalog?.some((c) => c.id === song.id)) {
            await deleteCatalogItem(song.id, isAdmin && currentUser ? currentUser.uid : undefined);
          }
        }}
        onRequireSubscribe={(movie, preferredPlan) =>
          handleOpenSubscribe(movie ?? activeSelectedItem, preferredPlan)
        }
        autoPlayNonce={autoPlayNonce}
        onClose={() => {
          setSelectedItem(null);
          setWatchMode('full');
        }}
      />

      <SubscribeModal
        isOpen={isSubscribeOpen}
        isAdmin={isAdmin}
        hasFullCatalogPass={hasFullCatalogPass}
        hasActiveTimedPass={hasActiveTimedPass}
        isWatchOnlyTimedPass={isWatchOnlyTimedPass}
        passExpiresAtMs={passExpiresAtMs}
        hasMusicUploadPass={hasMusicUploadPass}
        musicUploadExpiresAtMs={musicUploadExpiresAtMs}
        unlockedMovies={unlockedMovies}
        nowMs={nowMs}
        catalogItems={catalogItems}
        targetMovie={checkoutTargetMovie}
        preferredPlan={preferredSubscribePlan}
        user={currentUser}
        activePlanLabel={activePlanLabel}
        pricingPlans={pricingPlans}
        activeGateway={activePaymentGateway}
        isGatewayLoading={isGatewayLoading}
        gatewayError={gatewayLoadError}
        isGatewaySetupUnlocked={Boolean(gatewaySetupState?.unlocked)}
        autoStartDraft={pendingAutoStartDraft}
        externalReceipt={confirmedCustomReceipt}
        externalFailure={paymentFailureNotice}
        onConsumeAutoStart={() => setPendingAutoStartDraft(null)}
        onDismissReceipt={() => setConfirmedCustomReceipt(null)}
        onDismissFailure={() => setPaymentFailureNotice(null)}
        onRedirectPollActiveChange={(isPolling) => {
          isModalIframePollingRef.current = isPolling;
        }}
        onOpenGatewaySetup={handleOpenGatewaySetup}
        onActivate={async (planId, planLabel, amountUgx, paymentId, options) => {
          if (!currentUser) return;
          activateAndSyncVerifiedSubscription(
            currentUser,
            planId,
            planLabel,
            amountUgx,
            paymentId,
            options
          );
        }}
        onCancelPlan={async () => {
          if (!currentUser) return;
          clearLocalVerifiedPassesStorage(currentUser.uid);
          setLocalVerifiedPasses(EMPTY_LOCAL_VERIFIED_PASSES);
          setUserProfile((prev) =>
            prev
              ? {
                  ...prev,
                  isSubscribed: false,
                  activePlanId: 'none',
                  activePlanLabel: '',
                  passExpiresAtMs: 0,
                  downloads: [],
                }
              : prev
          );
          await cancelUgandaSubscription(currentUser.uid);
        }}
        onRequireAuth={(draft, movie) => {
          if (typeof window !== 'undefined') {
            window.sessionStorage.setItem(
              'calmaleng-pending-checkout',
              JSON.stringify({
                planId: draft.planId,
                customAmount: draft.customAmount,
                currency: draft.currency,
                note: draft.note,
                movieId: movie?.id,
                movieTitle: movie?.title,
                autoStart: true,
              })
            );
          }
          setIsSubscribeOpen(false);
          setIsAuthOpen(true);
        }}
        onWatchNow={handleWatchNowFromReceipt}
        onClose={() => {
          setPendingAutoStartDraft(null);
          setPreferredSubscribePlan(null);
          setConfirmedCustomReceipt(null);
          setPaymentFailureNotice(null);
          setIsSubscribeOpen(false);
        }}
      />

      <AuthModal
        isOpen={isAuthOpen}
        branding={siteAppearance.branding}
        user={currentUser}
        userDisplayName={userProfile?.displayName || currentUser?.displayName || ''}
        isAdmin={isAdmin}
        activePlanLabel={activePlanLabel}
        hasFullCatalogPass={hasFullCatalogPass}
        hasActiveTimedPass={hasActiveTimedPass}
        isWatchOnlyTimedPass={isWatchOnlyTimedPass}
        passExpiresAtMs={passExpiresAtMs}
        hasMusicUploadPass={hasMusicUploadPass}
        musicUploadExpiresAtMs={musicUploadExpiresAtMs}
        unlockedMoviesCount={unlockedMovies.length}
        watchlistCount={watchlist.length}
        downloadsCount={downloads.length}
        nowMs={nowMs}
        isGatewaySetupUnlocked={Boolean(gatewaySetupState?.unlocked)}
        onOpenGatewaySetup={handleOpenGatewaySetup}
        onOpenSubscribe={() => {
          setIsAuthOpen(false);
          handleOpenSubscribe();
        }}
        onOpenWatchlist={() => {
          setIsAuthOpen(false);
          if (selectedItem && watchMode === 'full') {
            setWatchMode('mini');
          }
          const watchlistNav = siteAppearance.navigationItems.find(
            (item) => item.actionType === 'watchlist'
          );
          setActiveNavItemId(watchlistNav?.id || 'home');
          setShowWatchlistOnly(true);
          setShowDownloadedOnly(false);
          setActiveTab('home');
          setSelectedGenre('All');
        }}
        onOpenDownloads={() => {
          setIsAuthOpen(false);
          if (selectedItem && watchMode === 'full') {
            setWatchMode('mini');
          }
          const homeNav =
            siteAppearance.navigationItems.find((item) => item.actionType === 'home' && !item.genreFilter) ||
            siteAppearance.navigationItems[0];
          setActiveNavItemId(homeNav?.id || 'home');
          setShowWatchlistOnly(false);
          setShowDownloadedOnly(true);
          setActiveTab('home');
          setSelectedGenre('All');
        }}
        onProfileNameUpdated={(nextName) => {
          setUserProfile((prev) => (prev ? { ...prev, displayName: nextName } : prev));
        }}
        onVerificationRefreshed={async (reloadedUser) => {
          setCurrentUser(reloadedUser);
          try {
            const adminFlag = await ensureUserProfile(reloadedUser);
            setIsAdmin(adminFlag);
          } catch (err) {
            console.error('Failed to refresh admin profile:', err);
          }
        }}
        onOpenAdmin={() => setIsAdminOpen(true)}
        onClose={() => {
          if (!currentUser && !auth.currentUser && typeof window !== 'undefined') {
            window.sessionStorage.removeItem('calmaleng-pending-checkout');
            window.sessionStorage.removeItem('calmaleng-pending-music-upload');
            setPendingAutoStartDraft(null);
          }
          setIsAuthOpen(false);
        }}
      />

      <InitialGatewaySetupModal
        isOpen={isGatewaySetupOpen}
        isUnlocked={Boolean(gatewaySetupState?.unlocked)}
        isAdmin={isAdmin}
        activeGatewayName={activePaymentGateway?.name || null}
        gateways={gatewaySetupState?.gateways}
        onOpenLogin={() => {
          setIsGatewaySetupOpen(false);
          setIsAuthOpen(true);
        }}
        onSetupComplete={async () => {
          await refreshGatewaySetupState();
          const gateway = await fetchActivePaymentGateway().catch(() => null);
          setActivePaymentGateway(gateway);
          if (gateway) {
            setGatewayLoadError(null);
          }
        }}
        onClose={() => setIsGatewaySetupOpen(false)}
      />

      {isAdmin && isAdminOpen && currentUser && (
        <AdminDashboard
          adminUid={currentUser.uid}
          adminEmail={currentUser.email || ''}
          isRootOwner={Boolean(
            currentUser.emailVerified && isBootstrappedAdminEmail(currentUser.email)
          )}
          catalog={catalogItems}
          isCatalogSeeded={isCatalogSeeded}
          users={allUsers}
          subscriptions={mergedAdminSubscriptions}
          onRefreshSubscriptions={refreshServerSubscriptions}
          storageAssets={storageAssets}
          agentRegistrations={agentRegistrations}
          onRefreshAgentRegistrations={refreshServerAgentRegistrations}
          liveTvPhones={liveTvPhones}
          loadingLiveTvPhones={loadingLiveTvPhones}
          onRefreshLiveTvPhones={refreshServerLiveTvPhones}
          onDeleteLiveTvPhone={handleDeleteLiveTvPhone}
          onRefreshCatalog={refreshServerAgentMovies}
          prices={pricing}
          pricingPlans={pricingPlans}
          onPricingPlansUpdated={(nextPlans) => {
            setPricingPlans(nextPlans);
            persistPricingCache(nextPlans);
          }}
          siteAppearance={siteAppearance}
          onSaveSiteAppearance={async (settings) => {
            if (currentUser) {
              await adminUpdateSiteAppearance(settings, currentUser.uid);
            } else {
              await apiSaveSiteAppearance(settings);
            }
            setSiteAppearance(sanitizeSiteAppearance(settings));
          }}
          posterOrderIds={effectivePosterOrderIds}
          onSavePosterOrder={async (nextIds) => {
            const mirrored = await saveSiteLayout({ posterOrderIds: nextIds });
            const savedIds = mirrored.posterOrderIds;
            setSiteLayout((prev) => {
              const next: SiteLayoutState = {
                ...prev,
                hasSaved: true,
                posterOrderIds: savedIds,
                updatedAtMs: mirrored.updatedAtMs || Date.now(),
              };
              writeCachedSiteLayout(next);
              return next;
            });
            setSiteAppearance((prev) => ({
              ...prev,
              posterOrderIds: savedIds,
            }));
            try {
              if (currentUser) {
                await adminSavePosterOrder(savedIds, currentUser.uid, siteAppearance);
              } else {
                await apiSavePosterOrder(savedIds);
              }
            } catch {
              // Server site-layout save succeeded; local mirror sync is optional.
            }
            return savedIds;
          }}
          scrollingContactsOverride={siteLayout.scrollingContacts}
          showProducerStripOverride={siteLayout.showProducerStrip}
          welcomeAudioOverride={siteLayout.welcomeAudioUrl}
          onSiteLayoutUpdated={(patch) => {
            setSiteLayout((prev) => {
              const next: SiteLayoutState = {
                ...prev,
                hasSaved: true,
                ...(patch.posterOrderIds !== undefined ? { posterOrderIds: patch.posterOrderIds } : {}),
                ...(patch.scrollingContacts !== undefined ? { scrollingContacts: patch.scrollingContacts } : {}),
                ...(patch.showProducerStrip !== undefined ? { showProducerStrip: patch.showProducerStrip } : {}),
                ...(patch.welcomeAudioUrl !== undefined ? { welcomeAudioUrl: patch.welcomeAudioUrl } : {}),
                updatedAtMs: Date.now(),
              };
              writeCachedSiteLayout(next);
              return next;
            });
          }}
          initialCreateType={adminInitialCatalogType}
          resolvedDurations={resolvedDurations}
          syncError={adminSyncError}
          onClose={() => {
            setAdminInitialCatalogType(null);
            setIsAdminOpen(false);
          }}
        />
      )}
      {!isCheckoutRelayFrame && (
        <audio
          ref={postOpenAudioRef}
          src={resolvedSoundtrackSrc || undefined}
          playsInline
          preload="auto"
          aria-hidden="true"
          className="pointer-events-none fixed h-0 w-0 opacity-0"
        />
      )}
      {showOpeningAd && (
        <OpeningAdOverlay
          isReady={isInitialContentReady}
          siteName={siteAppearance.branding.siteName}
          branding={siteAppearance.branding}
          welcomeAd={siteAppearance.welcomeAd}
          promoAds={siteAppearance.promoAds}
          catalogById={catalogById}
          onSelectItem={(item) => {
            setShowOpeningAd(false);
            handleOpenWatchItem(item);
          }}
          onComplete={() => {
            setShowOpeningAd(false);
          }}
        />
      )}
      <LiveTvPhoneModal
        channel={pendingLiveTvChannel}
        user={currentUser}
        onSuccess={(channel) => {
          setPendingLiveTvChannel(null);
          setSelectedItem(channel);
          setWatchMode('full');
        }}
        onClose={() => setPendingLiveTvChannel(null)}
      />
      {unlockToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-[90] max-w-[92vw] px-4 py-2.5 rounded-full bg-[#162721] border border-[#2a5440] text-xs font-semibold text-[#a7f3d0] shadow-xl flex items-center gap-2"
        >
          <span className="truncate">{unlockToast}</span>
          <button
            type="button"
            onClick={() => setUnlockToast(null)}
            aria-label="Dismiss notification"
            className="text-[#a7f3d0]/80 hover:text-white px-1"
          >
            ×
          </button>
        </div>
      )}
      <OfflineIndicator />
      </div>
    </div>
  );
}
