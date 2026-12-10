import { useMemo, useRef, useState, useEffect, type CSSProperties } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  CATALOG_ITEMS,
  CatalogItem,
  DEFAULT_KAMPALA_SONGS,
  DEFAULT_LIVE_TV_CHANNELS,
  RETIRED_DEFAULT_CATALOG_IDS,
} from './data/catalog';
import { auth } from './firebase';
import {
  DEFAULT_SITE_APPEARANCE,
  type NavigationItem,
  SITE_FONT_PRESETS,
  SiteAppearanceSettings,
} from './data/siteAppearance';
import {
  activateUgandaSubscription,
  type ActivatedUgandaSubscriptionResult,
  adminUpdateSiteAppearance,
  cancelUgandaSubscription,
  cleanupLegacyDefaultCatalog,
  DEFAULT_PRICING_PLANS,
  deleteCatalogItem,
  ensureUserProfile,
  fetchCatalogOnce,
  fetchPricingPlansOnce,
  fetchSiteAppearanceOnce,
  inferPlanAccessType,
  isWatchOnlyPlan,
  PricingPlan,
  pricingPlansToPriceMap,
  StorageAssetRecord,
  SubscriptionRecord,
  subscribeToAdminStatus,
  subscribeToSiteAppearance,
  subscribeToAllSubscriptions,
  subscribeToAllUsers,
  subscribeToCatalog,
  subscribeToPricingPlans,
  subscribeToStorageAssets,
  subscribeToUserProfile,
  subscribeToUserSubscriptions,
  updateUserDownloads,
  updateUserWatchlist,
  UserProfile,
} from './services/firestoreService';
import { Header } from './components/Header';
import { PosterGrid } from './components/PosterGrid';
import { BottomNav, NavTab } from './components/BottomNav';
import { DetailModal, type WatchDisplayMode } from './components/DetailModal';
import { SubscribeModal, type AutoStartCheckoutDraft, type ConfirmedCustomPaymentReceipt } from './components/SubscribeModal';
import { AuthModal } from './components/AuthModal';
import { AdminDashboard } from './components/AdminDashboard';
import { InitialGatewaySetupModal } from './components/InitialGatewaySetupModal';
import { MusicUploadModal } from './components/MusicUploadModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OpeningAdOverlay } from './components/OpeningAdOverlay';
import {
  fetchActivePaymentGateway,
  fetchPaymentGatewaySetupState,
  verifyPaymentGatewayCheckout,
  type CheckoutPlanId,
  type PaymentGatewaySetupState,
} from './services/paymentGatewayService';
import type { ActivePaymentGateway } from './data/paymentGateways';
import { useResolvedDurations } from './hooks/useResolvedDurations';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [activeNavItemId, setActiveNavItemId] = useState<string>('home');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGenre, setSelectedGenre] = useState('All');
  const [showWatchlistOnly, setShowWatchlistOnly] = useState(false);

  const [selectedItem, setSelectedItem] = useState<CatalogItem | null>(null);
  const [watchMode, setWatchMode] = useState<WatchDisplayMode>('full');
  const [autoPlayNonce, setAutoPlayNonce] = useState(0);
  const [isSubscribeOpen, setIsSubscribeOpen] = useState(false);
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [isAdminOpen, setIsAdminOpen] = useState(false);
  const [isGatewaySetupOpen, setIsGatewaySetupOpen] = useState(false);
  const [showOpeningAd, setShowOpeningAd] = useState(true);
  const [showInstallBanner, setShowInstallBanner] = useState(true);
  const [dismissedDefaultSongIds, setDismissedDefaultSongIds] = useState<string[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem('wanluomovies-dismissed-default-songs');
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
    } catch {
      return [];
    }
  });
  const [pendingAutoStartDraft, setPendingAutoStartDraft] = useState<AutoStartCheckoutDraft | null>(null);
  const [preferredSubscribePlan, setPreferredSubscribePlan] = useState<CheckoutPlanId | null>(null);
  const [confirmedCustomReceipt, setConfirmedCustomReceipt] = useState<ConfirmedCustomPaymentReceipt | null>(null);
  const [checkoutTargetMovie, setCheckoutTargetMovie] = useState<{ id: string; title: string } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [gatewaySetupState, setGatewaySetupState] = useState<PaymentGatewaySetupState | null>(null);
  const [activePaymentGateway, setActivePaymentGateway] = useState<ActivePaymentGateway | null>(null);
  const [isGatewayLoading, setIsGatewayLoading] = useState(false);
  const [gatewayLoadError, setGatewayLoadError] = useState<string | null>(null);
  const openSubscribeRef = useRef<
    (targetMovie?: CatalogItem | { id: string; title: string } | null, preferredPlan?: CheckoutPlanId) => void
  >(() => {});

  // Firebase Auth & Profile State
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  // Firestore Collections State
  const [firestoreCatalog, setFirestoreCatalog] = useState<CatalogItem[] | null>(null);
  const [userSubscriptions, setUserSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [allSubscriptions, setAllSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [storageAssets, setStorageAssets] = useState<StorageAssetRecord[]>([]);
  const [adminSyncError, setAdminSyncError] = useState<string | null>(null);
  const [pricingPlans, setPricingPlans] = useState<PricingPlan[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem('wanluo-cached-pricing-plans-v1');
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
  const pricing = useMemo(() => pricingPlansToPriceMap(pricingPlans), [pricingPlans]);
  const [siteAppearance, setSiteAppearance] = useState<SiteAppearanceSettings>(DEFAULT_SITE_APPEARANCE);

  const persistPricingCache = (plans: PricingPlan[]) => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem('wanluo-cached-pricing-plans-v1', JSON.stringify(plans));
    } catch {
      // Ignore storage quota errors
    }
  };

  // Load public catalog, pricing, and appearance once on mount; attach live listeners only when authenticated
  useEffect(() => {
    let active = true;
    void fetchCatalogOnce().then((items) => {
      if (active) setFirestoreCatalog(items);
    });
    void fetchPricingPlansOnce().then(({ plans }) => {
      if (!active || plans === null) return;
      setPricingPlans(plans);
      persistPricingCache(plans);
    });
    void fetchSiteAppearanceOnce().then((settings) => {
      if (active) setSiteAppearance(settings);
    });
    return () => {
      active = false;
    };
  }, []);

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
      }
    );
    const unsubAppearance = subscribeToSiteAppearance(
      setSiteAppearance,
      () => setSiteAppearance(DEFAULT_SITE_APPEARANCE)
    );
    return () => {
      unsubCatalog();
      unsubPricing();
      unsubAppearance();
    };
  }, [authReady, currentUser]);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setCurrentUser(user);
      setAuthReady(true);

      if (!user) {
        setUserProfile(null);
        setUserSubscriptions([]);
        setIsAdmin(false);
        setIsAdminOpen(false);
        setAllUsers([]);
        setAllSubscriptions([]);
        setStorageAssets([]);
        setAdminSyncError(null);
        return;
      }

      let isAdminUser = false;
      setIsAdmin(false);
      try {
        isAdminUser = await ensureUserProfile(user);
        setIsAdmin(isAdminUser);
      } catch (err) {
        console.error('Failed to ensure user profile:', err);
      }

      if (typeof window !== 'undefined') {
        const pendingUpload = window.sessionStorage.getItem('calmaleng-pending-music-upload');
        if (pendingUpload) {
          window.sessionStorage.removeItem('calmaleng-pending-music-upload');
          setIsAuthOpen(false);
          setIsUploadOpen(true);
        }

        const rawPending = window.sessionStorage.getItem('calmaleng-pending-checkout');
        if (rawPending) {
          window.sessionStorage.removeItem('calmaleng-pending-checkout');
          let draftToStart: AutoStartCheckoutDraft = {
            planId: isAdminUser ? 'custom-amount' : 'agent',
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
    });
    return () => unsub();
  }, []);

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
      setAdminSyncError(null);
      return;
    }

    const handleAdminListenerError = (err: unknown) => {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to load admin records. Verify your admin permissions.';
      setAdminSyncError(msg);
    };

    const unsubUsers = subscribeToAllUsers(setAllUsers, handleAdminListenerError);
    const unsubSubs = subscribeToAllSubscriptions(
      setAllSubscriptions,
      handleAdminListenerError
    );
    const unsubStorage = subscribeToStorageAssets(
      setStorageAssets,
      handleAdminListenerError
    );
    return () => {
      unsubUsers();
      unsubSubs();
      unsubStorage();
    };
  }, [authReady, currentUser, isAdmin, isAdminOpen]);

  const legacyCleanupRanRef = useRef(false);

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

  const catalogItems = useMemo(() => {
    const retiredSet = new Set(RETIRED_DEFAULT_CATALOG_IDS);
    const dismissedGlobal = new Set(siteAppearance.dismissedDefaultCatalogIds ?? []);
    const base = (firestoreCatalog ?? CATALOG_ITEMS).filter(
      (item) =>
        !retiredSet.has(item.id) &&
        !dismissedGlobal.has(item.id) &&
        (item.type !== 'live-tv' || Boolean(item.streamUrl?.trim()))
    );
    const existingIds = new Set(base.map((item) => item.id));
    const existingTitles = new Set(base.map((item) => item.title.trim().toUpperCase()));
    const dismissedSongs = new Set(dismissedDefaultSongIds);
    const fallbackChannels = DEFAULT_LIVE_TV_CHANNELS.filter(
      (ch) =>
        Boolean(ch.streamUrl?.trim()) &&
        !dismissedGlobal.has(ch.id) &&
        !existingIds.has(ch.id) &&
        !existingTitles.has(ch.title.trim().toUpperCase())
    );
    const fallbackKampalaSongs = DEFAULT_KAMPALA_SONGS.filter(
      (song) =>
        !dismissedSongs.has(song.id) &&
        !dismissedGlobal.has(song.id) &&
        !existingIds.has(song.id) &&
        !existingTitles.has(song.title.trim().toUpperCase())
    );
    return [...base, ...fallbackChannels, ...fallbackKampalaSongs];
  }, [firestoreCatalog, dismissedDefaultSongIds, siteAppearance.dismissedDefaultCatalogIds]);

  const isCatalogSeeded = Boolean(firestoreCatalog && firestoreCatalog.length > 0);
  const { resolvedDurations, recordDuration } = useResolvedDurations(catalogItems);
  const activeSelectedItem = useMemo(() => {
    if (!selectedItem) return null;
    return catalogItems.find((c) => c.id === selectedItem.id) ?? selectedItem;
  }, [catalogItems, selectedItem]);
  const passExpiresAtMs = userProfile?.passExpiresAtMs ?? 0;

  const soonestPerMovieExpiryMs = useMemo(() => {
    const now = Date.now();
    let soonest = 0;
    for (const sub of userSubscriptions) {
      if (sub.status !== 'active') continue;
      if (inferPlanAccessType(sub.planId) !== 'per-movie' || !sub.movieId) continue;
      if (typeof sub.expiresAtMs === 'number' && sub.expiresAtMs > now) {
        if (soonest === 0 || sub.expiresAtMs < soonest) {
          soonest = sub.expiresAtMs;
        }
      }
    }
    return soonest;
  }, [userSubscriptions]);

  useEffect(() => {
    const nextExpiry =
      passExpiresAtMs > Date.now() && soonestPerMovieExpiryMs > Date.now()
        ? Math.min(passExpiresAtMs, soonestPerMovieExpiryMs)
        : passExpiresAtMs > Date.now()
        ? passExpiresAtMs
        : soonestPerMovieExpiryMs;
    if (nextExpiry <= Date.now()) {
      return;
    }
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= nextExpiry) {
        window.clearInterval(timer);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [passExpiresAtMs, soonestPerMovieExpiryMs]);

  const hasActiveTimedExpiry = passExpiresAtMs > 0;
  const activePlanObj = pricingPlans.find((p) => p.id === userProfile?.activePlanId);
  const hasFullCatalogPass = Boolean(
    isAdmin ||
      (userProfile?.isSubscribed &&
        !hasActiveTimedExpiry &&
        Boolean(userProfile.activePlanId) &&
        userProfile.activePlanId !== 'none' &&
        userProfile.activePlanId !== 'per-movie' &&
        userProfile.activePlanId !== 'single-movie' &&
        userProfile.activePlanId !== 'music-upload' &&
        activePlanObj?.accessType !== 'per-movie' &&
        activePlanObj?.accessType !== 'music-upload')
  );
  const hasActiveTimedPass = Boolean(
    !isAdmin &&
      userProfile?.isSubscribed &&
      hasActiveTimedExpiry &&
      passExpiresAtMs > nowMs
  );
  const isWatchOnlyTimedPass = Boolean(
    hasActiveTimedPass &&
      isWatchOnlyPlan(activePlanObj ?? userProfile?.activePlanId, userProfile?.activePlanLabel)
  );
  const hasTimedDownloadPass = Boolean(hasActiveTimedPass && !isWatchOnlyTimedPass);
  const unlockedMovies = useMemo(() => {
    const profileUnlocked = userProfile?.unlockedMovies ?? [];
    if (userSubscriptions.length === 0) return profileUnlocked;

    const trackedMovieIds = new Set<string>();
    const permanentMovieIds = new Set<string>();
    const maxExpiryByMovie = new Map<string, number>();

    for (const sub of userSubscriptions) {
      if (inferPlanAccessType(sub.planId) !== 'per-movie' || !sub.movieId) continue;
      trackedMovieIds.add(sub.movieId);
      if (sub.status !== 'active') continue;
      if (typeof sub.expiresAtMs === 'number' && sub.expiresAtMs > 0) {
        const prev = maxExpiryByMovie.get(sub.movieId) ?? 0;
        if (sub.expiresAtMs > prev) maxExpiryByMovie.set(sub.movieId, sub.expiresAtMs);
      } else {
        permanentMovieIds.add(sub.movieId);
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
  }, [userProfile?.unlockedMovies, userSubscriptions, nowMs]);
  const musicUploadExpiresAtMs = userProfile?.musicUploadExpiresAtMs ?? 0;
  const hasMusicUploadPass = Boolean(
    isAdmin || (musicUploadExpiresAtMs > nowMs)
  );
  const isSubscribed =
    hasFullCatalogPass || hasActiveTimedPass || unlockedMovies.length > 0 || musicUploadExpiresAtMs > nowMs;
  const activePlanLabel = isAdmin ? 'Admin · Free Access' : userProfile?.activePlanLabel || null;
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

  useEffect(() => {
    void refreshGatewaySetupState();
  }, []);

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
    setIsGatewayLoading(true);
    void Promise.all([
      fetchActivePaymentGateway()
        .then((gateway) => {
          setActivePaymentGateway(gateway);
          if (!gateway) setGatewayLoadError('No payment gateway is active. Contact the site administrator.');
        })
        .catch((error) => {
          setGatewayLoadError(error instanceof Error ? error.message : 'Payment settings are unavailable.');
        }),
      refreshGatewaySetupState(),
    ]).finally(() => setIsGatewayLoading(false));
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
    if (!currentUser || (!hasFullCatalogPass && !hasTimedDownloadPass && !unlockedMovies.includes(id))) {
      return;
    }
    if (downloads.includes(id)) return;
    await updateUserDownloads(currentUser.uid, [...downloads, id]);
  };

  const handleRemoveDownload = async (id: string) => {
    if (!currentUser) return;
    await updateUserDownloads(
      currentUser.uid,
      downloads.filter((item) => item !== id)
    );
  };

  const handleOpenWatchItem = (item: CatalogItem) => {
    setSelectedItem(item);
    setWatchMode('full');
  };

  const applyActivatedSubscriptionOptimistic = (
    result: ActivatedUgandaSubscriptionResult | undefined,
    user: User
  ) => {
    if (!result) return;
    setNowMs(Date.now());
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
        unlockedMovies: result.unlockedMovies,
      };
    });
    setUserSubscriptions((prev) => {
      const next = prev.filter((sub) => sub.id !== result.subscriptionRecord.id);
      return [result.subscriptionRecord, ...next];
    });
  };

  const handleWatchNowFromReceipt = (receipt: ConfirmedCustomPaymentReceipt) => {
    setPendingAutoStartDraft(null);
    setPreferredSubscribePlan(null);
    setConfirmedCustomReceipt(null);
    setIsSubscribeOpen(false);
    setNowMs(Date.now());

    const matchedMovie = receipt.movieId
      ? catalogItems.find((item) => item.id === receipt.movieId) ?? null
      : null;
    const targetToWatch =
      matchedMovie ??
      (activeSelectedItem && activeSelectedItem.type !== 'music' ? activeSelectedItem : null) ??
      catalogItems.find((item) => item.type === 'movie' || item.type === 'series') ??
      null;

    if (targetToWatch) {
      setSelectedItem(targetToWatch);
      setWatchMode('full');
      setAutoPlayNonce((n) => n + 1);
    }
  };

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
      setActiveTab('home');
      setSelectedGenre('All');
      return;
    }

    setShowWatchlistOnly(false);
    if (item.actionType === 'genre') {
      setActiveTab('home');
      setSelectedGenre(item.genreFilter?.trim() || 'All');
      return;
    }

    const mappedTab: NavTab =
      item.actionType === 'movies' ||
      item.actionType === 'series' ||
      item.actionType === 'live-tv' ||
      item.actionType === 'music'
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
  };

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return catalogItems.filter((item) => {
      if (showWatchlistOnly && !watchlist.includes(item.id)) return false;
      if (activeTab !== 'live-tv' && !showWatchlistOnly && item.type === 'live-tv') return false;
      if (activeTab !== 'music' && !showWatchlistOnly && item.type === 'music') return false;
      if (activeTab === 'movies' && item.type !== 'movie') return false;
      if (activeTab === 'series' && item.type !== 'series') return false;
      if (activeTab === 'live-tv' && item.type !== 'live-tv') return false;
      if (activeTab === 'music' && item.type !== 'music') return false;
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
        } else if (itemGenre !== targetGenre) {
          return false;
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
  }, [catalogItems, activeTab, searchQuery, selectedGenre, showWatchlistOnly, watchlist]);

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
          : siteAppearance.navigationLabels.movies || 'Nigerian'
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
    } else if (activeTab === 'music') {
      parts.push(
        activeNavItem?.actionType === 'music'
          ? activeNavItem.label
          : siteAppearance.navigationLabels.music || 'Music Video'
      );
    } else if (activeNavItem?.actionType === 'genre') {
      parts.push(activeNavItem.label);
    }
    if (selectedGenre !== 'All' && activeNavItem?.label.toLowerCase() !== selectedGenre.toLowerCase()) {
      parts.push(selectedGenre);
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
    filteredItems.length,
    siteAppearance.navigationLabels,
  ]);

  useEffect(() => {
    if (!authReady) return;
    const params = new URLSearchParams(window.location.search);
    const orderToken = params.get('payment_order');
    const gateway = params.get('payment_gateway');
    if (!orderToken || !gateway) return;

    if (!currentUser) {
      setIsAuthOpen(true);
      return;
    }

    const providerReference =
      gateway === 'pesapal'
        ? params.get('OrderTrackingId') || params.get('orderTrackingId') || undefined
        : gateway === 'flutterwave'
        ? params.get('transaction_id') || undefined
        : params.get('providerReference') ||
          params.get('reference') ||
          params.get('transaction_id') ||
          undefined;

    if (
      typeof window !== 'undefined' &&
      window.self !== window.top &&
      window.name === 'calmaleng-checkout-frame'
    ) {
      window.parent.postMessage(
        {
          type: 'calmaleng-payment-callback',
          orderToken,
          providerReference,
        },
        window.location.origin
      );
      return;
    }

    let active = true;
    const verifyCallback = async () => {
      for (let attempt = 0; attempt < 60 && active; attempt += 1) {
        try {
          const data = await verifyPaymentGatewayCheckout(orderToken, providerReference);
          if (data.verified && data.planId && data.planLabel && data.paymentId) {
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
            const matchedPlan = pricingPlans.find((p) => p.id === data.planId);
            const resolvedAccessType = data.accessType ?? matchedPlan?.accessType;
            const resolvedDurationMinutes = data.durationMinutes ?? matchedPlan?.durationMinutes;
            const resolvedAmount = data.totalAmount ?? data.amount ?? pricing[data.planId];
            const activation = await activateUgandaSubscription(
              currentUser,
              data.planId,
              data.planLabel,
              resolvedAmount,
              data.paymentId,
              {
                movieId: data.movieId ?? undefined,
                movieTitle: data.movieTitle ?? undefined,
                accessType: resolvedAccessType,
                durationMinutes: resolvedDurationMinutes,
              }
            );
            if (activation) {
              setNowMs(Date.now());
              setUserProfile((prev) => {
                const base: UserProfile = prev ?? {
                  uid: currentUser.uid,
                  email: currentUser.email || 'user@calmaleng.net',
                  displayName: currentUser.displayName || 'Member',
                  role: 'user',
                  isSubscribed: false,
                  activePlanId: 'none',
                  activePlanLabel: '',
                  watchlist: [],
                  downloads: [],
                };
                return {
                  ...base,
                  isSubscribed: activation.isSubscribed,
                  activePlanId: activation.activePlanId,
                  activePlanLabel: activation.activePlanLabel,
                  passExpiresAtMs: activation.passExpiresAtMs,
                  musicUploadExpiresAtMs:
                    activation.musicUploadExpiresAtMs ?? base.musicUploadExpiresAtMs,
                  unlockedMovies: activation.unlockedMovies,
                };
              });
              setUserSubscriptions((prev) => {
                const next = prev.filter((sub) => sub.id !== activation.subscriptionRecord.id);
                return [activation.subscriptionRecord, ...next];
              });
            }
            setConfirmedCustomReceipt({
              amount: resolvedAmount ?? 0,
              currency: data.currency || 'UGX',
              planLabel: data.planLabel,
              paymentId: data.paymentId,
              completedPaymentIds: data.completedPaymentIds,
              planId: data.planId,
              accessType: resolvedAccessType,
              durationMinutes: resolvedDurationMinutes,
              movieId: data.movieId ?? undefined,
              movieTitle: data.movieTitle ?? undefined,
            });
            setIsSubscribeOpen(true);
            window.history.replaceState({}, document.title, window.location.pathname);
            return;
          }
          if (['FAILED', 'REJECTED', 'CANCELLED', 'TF', 'REVERSED'].includes(data.status.toUpperCase())) return;
        } catch (error) {
          console.error('Payment return verification failed:', error);
        }
        await new Promise((resolve) => window.setTimeout(resolve, 3500));
      }
    };

    void verifyCallback();
    return () => {
      active = false;
    };
  }, [authReady, currentUser, pricing, pricingPlans]);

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

  if (isEmbeddedPaymentReturn) {
    return (
      <div className="min-h-dvh w-full bg-[#f4f5f8] text-slate-900 flex items-center justify-center p-6 font-sans">
        <div className="max-w-sm w-full rounded-2xl border border-slate-200 bg-white p-6 text-center space-y-3 shadow-xl">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-[#ea580c] border-t-transparent" />
          <h1 className="font-display text-lg font-bold text-slate-900">Confirming your payment</h1>
          <p className="text-xs text-slate-600">
            Pesapal returned your transaction. Your Wanluomovies pass will unlock automatically in a moment.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="min-h-dvh w-full bg-background text-foreground flex flex-col font-sans"
      style={{
        '--app-font-sans': SITE_FONT_PRESETS[siteAppearance.fontStyle].body,
        '--app-font-display': SITE_FONT_PRESETS[siteAppearance.fontStyle].display,
      } as CSSProperties}
    >
      <Header
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onLogoClick={handleResetFilters}
        onUploadClick={() => {
          setNowMs(Date.now());
          setIsUploadOpen(true);
        }}
        onSubscribeClick={() => handleOpenSubscribe()}
        onLoginClick={() => setIsAuthOpen(true)}
        onAdminClick={() => {
          if (selectedItem && watchMode === 'full') {
            setWatchMode('mini');
          }
          setIsAdminOpen(true);
        }}
        isSubscribed={isSubscribed}
        isAdmin={isAdmin}
        userEmail={currentUser?.email ?? null}
      />

      {showInstallBanner && (
        <PWAInstallButton
          variant="banner"
          autoCycle
          onDismiss={() => setShowInstallBanner(false)}
        />
      )}

      <PosterGrid
        items={filteredItems}
        resolvedDurations={resolvedDurations}
        onSelectItem={handleOpenWatchItem}
        onResetFilters={handleResetFilters}
        onUploadMusic={() => {
          setNowMs(Date.now());
          setIsUploadOpen(true);
        }}
        isMusicTab={activeTab === 'music'}
        isLiveTvTab={activeTab === 'live-tv' && !showWatchlistOnly}
        activeLabel={activeLabel}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
      />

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
            ? (hasFullCatalogPass || hasTimedDownloadPass || unlockedMovies.includes(activeSelectedItem.id)) &&
              downloads.includes(activeSelectedItem.id)
            : false
        }
        onToggleWatchlist={handleToggleWatchlist}
        onDownloadComplete={handleDownloadComplete}
        onRemoveDownload={handleRemoveDownload}
        onDeleteMusic={async (song) => {
          if (DEFAULT_KAMPALA_SONGS.some((d) => d.id === song.id)) {
            setDismissedDefaultSongIds((prev) => {
              const next = prev.includes(song.id) ? prev : [...prev, song.id];
              try {
                window.localStorage.setItem(
                  'wanluomovies-dismissed-default-songs',
                  JSON.stringify(next)
                );
              } catch {
                // Ignore storage write errors
              }
              return next;
            });
          }
          if (
            firestoreCatalog?.some((c) => c.id === song.id) ||
            (isAdmin && DEFAULT_KAMPALA_SONGS.some((d) => d.id === song.id))
          ) {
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

      <MusicUploadModal
        isOpen={isUploadOpen}
        user={currentUser}
        isAdmin={isAdmin}
        hasMusicUploadPass={hasMusicUploadPass}
        musicUploadExpiresAtMs={musicUploadExpiresAtMs}
        nowMs={nowMs}
        onRequireLogin={() => {
          if (typeof window !== 'undefined') {
            window.sessionStorage.setItem('calmaleng-pending-music-upload', '1');
          }
          setIsUploadOpen(false);
          setIsAuthOpen(true);
        }}
        onUploaded={() => {
          setActiveTab('music');
          const musicNav = siteAppearance.navigationItems.find((item) => item.actionType === 'music');
          if (musicNav) setActiveNavItemId(musicNav.id);
        }}
        onClose={() => setIsUploadOpen(false)}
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
        onConsumeAutoStart={() => setPendingAutoStartDraft(null)}
        onDismissReceipt={() => setConfirmedCustomReceipt(null)}
        onOpenGatewaySetup={handleOpenGatewaySetup}
        onActivate={async (planId, planLabel, amountUgx, paymentId, options) => {
          if (!currentUser) return;
          const activation = await activateUgandaSubscription(
            currentUser,
            planId,
            planLabel,
            amountUgx,
            paymentId,
            options
          );
          applyActivatedSubscriptionOptimistic(activation, currentUser);
        }}
        onCancelPlan={async () => {
          if (!currentUser) return;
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
          setIsSubscribeOpen(false);
        }}
      />

      <AuthModal
        isOpen={isAuthOpen}
        user={currentUser}
        isAdmin={isAdmin}
        isGatewaySetupUnlocked={Boolean(gatewaySetupState?.unlocked)}
        onOpenGatewaySetup={handleOpenGatewaySetup}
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
          if (!currentUser && typeof window !== 'undefined') {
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
        gateways={gatewaySetupState?.gateways}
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
          adminEmail={currentUser.email ?? ''}
          catalog={catalogItems}
          isCatalogSeeded={isCatalogSeeded}
          users={allUsers}
          subscriptions={allSubscriptions}
          storageAssets={storageAssets}
          prices={pricing}
          pricingPlans={pricingPlans}
          siteAppearance={siteAppearance}
          onSaveSiteAppearance={(settings) =>
            adminUpdateSiteAppearance(settings, currentUser.uid)
          }
          resolvedDurations={resolvedDurations}
          syncError={adminSyncError}
          onClose={() => setIsAdminOpen(false)}
        />
      )}
      {showOpeningAd && (
        <OpeningAdOverlay
          durationMs={4000}
          onComplete={() => setShowOpeningAd(false)}
        />
      )}
      <OfflineIndicator />
    </div>
  );
}
