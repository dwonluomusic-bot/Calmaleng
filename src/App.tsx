import { useMemo, useRef, useState, useEffect, type CSSProperties } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  CATALOG_ITEMS,
  CatalogItem,
  RETIRED_DEFAULT_CATALOG_IDS,
} from './data/catalog';
import {
  auth,
  clearFirestoreConnectionError,
  subscribeToFirestoreConnectionError,
} from './firebase';
import {
  DEFAULT_SITE_APPEARANCE,
  SITE_FONT_PRESETS,
  SiteAppearanceSettings,
} from './data/siteAppearance';
import {
  activateUgandaSubscription,
  adminUpdateSiteAppearance,
  cancelUgandaSubscription,
  cleanupLegacyDefaultCatalog,
  DEFAULT_PAYMENT_BACKEND_URL,
  DEFAULT_UGANDA_PRICES,
  ensureUserProfile,
  StorageAssetRecord,
  SubscriptionRecord,
  subscribeToAdminStatus,
  subscribeToSiteAppearance,
  subscribeToAllSubscriptions,
  subscribeToAllUsers,
  subscribeToCatalog,
  subscribeToPaymentSettings,
  subscribeToPricing,
  subscribeToStorageAssets,
  subscribeToUserProfile,
  UgandaPlanId,
  updateUserDownloads,
  updateUserWatchlist,
  UserProfile,
} from './services/firestoreService';
import { Header } from './components/Header';
import { PosterGrid } from './components/PosterGrid';
import { BottomNav, NavTab } from './components/BottomNav';
import { DetailModal } from './components/DetailModal';
import { SubscribeModal } from './components/SubscribeModal';
import { AuthModal } from './components/AuthModal';
import { AdminDashboard } from './components/AdminDashboard';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGenre, setSelectedGenre] = useState('All');
  const [showWatchlistOnly, setShowWatchlistOnly] = useState(false);

  const [selectedItem, setSelectedItem] = useState<CatalogItem | null>(null);
  const [isSubscribeOpen, setIsSubscribeOpen] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [isAdminOpen, setIsAdminOpen] = useState(false);

  // Firebase Auth & Profile State
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  // Firestore Collections State
  const [firestoreCatalog, setFirestoreCatalog] = useState<CatalogItem[] | null>(null);
  const [catalogLoadError, setCatalogLoadError] = useState(false);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [allSubscriptions, setAllSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [storageAssets, setStorageAssets] = useState<StorageAssetRecord[]>([]);
  const [adminSyncError, setAdminSyncError] = useState<string | null>(null);
  const [pricing, setPricing] = useState<Record<UgandaPlanId, number>>(DEFAULT_UGANDA_PRICES);
  const [paymentBackendUrl, setPaymentBackendUrl] = useState<string>(DEFAULT_PAYMENT_BACKEND_URL);
  const [siteAppearance, setSiteAppearance] = useState<SiteAppearanceSettings>(DEFAULT_SITE_APPEARANCE);

  // Subscribe to public Firestore catalog & live Uganda pricing
  useEffect(() => {
    const unsubscribeConnectionError = subscribeToFirestoreConnectionError(() =>
      setCatalogLoadError(true)
    );
    const unsubCatalog = subscribeToCatalog(
      (items, fromCache) => {
        setFirestoreCatalog(items);
        if (!fromCache) {
          clearFirestoreConnectionError();
          setCatalogLoadError(false);
        }
      },
      () => {
        setFirestoreCatalog(null);
        setCatalogLoadError(true);
      }
    );
    const unsubPricing = subscribeToPricing(
      (nextPrices) => {
        setPricing(nextPrices);
      },
      () => {
        setPricing(DEFAULT_UGANDA_PRICES);
      }
    );
    const unsubAppearance = subscribeToSiteAppearance(
      setSiteAppearance,
      () => setSiteAppearance(DEFAULT_SITE_APPEARANCE)
    );
    return () => {
      unsubscribeConnectionError();
      unsubCatalog();
      unsubPricing();
      unsubAppearance();
    };
  }, []);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setCurrentUser(user);
      setAuthReady(true);

      if (!user) {
        setUserProfile(null);
        setIsAdmin(false);
        setIsAdminOpen(false);
        setAllUsers([]);
        setAllSubscriptions([]);
        setStorageAssets([]);
        setAdminSyncError(null);
        return;
      }

      setIsAdmin(false);
      try {
        const adminFlag = await ensureUserProfile(user);
        setIsAdmin(adminFlag);
      } catch (err) {
        console.error('Failed to ensure user profile:', err);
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
    const unsubPaymentSettings = subscribeToPaymentSettings(
      setPaymentBackendUrl,
      handleAdminListenerError
    );
    const unsubStorage = subscribeToStorageAssets(
      setStorageAssets,
      handleAdminListenerError
    );
    return () => {
      unsubUsers();
      unsubSubs();
      unsubPaymentSettings();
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

  const catalogItems = useMemo(() => firestoreCatalog ?? CATALOG_ITEMS, [firestoreCatalog]);

  const isCatalogSeeded = Boolean(firestoreCatalog && firestoreCatalog.length > 0);
  const activeSelectedItem = useMemo(() => {
    if (!selectedItem) return null;
    return catalogItems.find((c) => c.id === selectedItem.id) ?? selectedItem;
  }, [catalogItems, selectedItem]);
  const isSubscribed = Boolean(userProfile?.isSubscribed);
  const activePlanLabel = userProfile?.activePlanLabel || null;
  const watchlist = userProfile?.watchlist ?? [];
  const downloads = userProfile?.downloads ?? [];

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
    if (!currentUser || !isSubscribed) return;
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

  const handleSelectTab = (tab: NavTab) => {
    if (tab === 'login') {
      setIsAuthOpen(true);
      return;
    }
    setShowWatchlistOnly(false);
    setActiveTab(tab);
  };

  const handleResetFilters = () => {
    setActiveTab('home');
    setSearchQuery('');
    setSelectedGenre('All');
    setShowWatchlistOnly(false);
  };

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return catalogItems.filter((item) => {
      if (showWatchlistOnly && !watchlist.includes(item.id)) return false;
      if (activeTab === 'movies' && item.type !== 'movie') return false;
      if (activeTab === 'series' && item.type !== 'series') return false;
      if (selectedGenre !== 'All' && item.genre !== selectedGenre) return false;
      if (q) {
        const matchTitle = item.title.toLowerCase().includes(q);
        const matchGenre = item.genre.toLowerCase().includes(q);
        const matchCast = item.cast.some((c) => c.toLowerCase().includes(q));
        if (!matchTitle && !matchGenre && !matchCast) return false;
      }
      return true;
    });
  }, [catalogItems, activeTab, searchQuery, selectedGenre, showWatchlistOnly, watchlist]);

  const activeLabel = useMemo(() => {
    const parts: string[] = [];
    if (showWatchlistOnly) parts.push('My Saved List');
    else if (activeTab === 'movies') parts.push('Movies');
    else if (activeTab === 'series') parts.push('Series');
    if (selectedGenre !== 'All') parts.push(selectedGenre);
    if (searchQuery.trim()) parts.push(`"${searchQuery.trim()}"`);
    if (parts.length === 0) return undefined;
    return `${parts.join(' · ')} (${filteredItems.length})`;
  }, [activeTab, selectedGenre, searchQuery, showWatchlistOnly, filteredItems.length]);

  // Verify Pesapal callback URL when returning from redirect
  useEffect(() => {
    if (!authReady || !currentUser) return;
    const params = new URLSearchParams(window.location.search);
    const trackingId = params.get('OrderTrackingId');
    const isCallback = params.get('pesapal_callback');
    if (!trackingId || !isCallback) return;

    const verifyCallback = async () => {
      try {
        const idToken = await currentUser.getIdToken();
        const res = await fetch(
          `/api/pesapal/status?orderTrackingId=${encodeURIComponent(trackingId)}`,
          { headers: { Authorization: `Bearer ${idToken}` } }
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          verified?: boolean;
          planId?: UgandaPlanId;
          planLabel?: string;
          amount?: number;
        };
        if (data.verified && data.planId && data.planLabel) {
          await activateUgandaSubscription(
            currentUser,
            data.planId,
            data.planLabel,
            typeof data.amount === 'number' ? data.amount : pricing[data.planId]
          );
        }
      } finally {
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    };

    void verifyCallback();
  }, [authReady, currentUser, pricing]);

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
        onSubscribeClick={() => setIsSubscribeOpen(true)}
        onLoginClick={() => setIsAuthOpen(true)}
        onAdminClick={() => setIsAdminOpen(true)}
        isSubscribed={isSubscribed}
        isAdmin={isAdmin}
        userEmail={currentUser?.email ?? null}
      />

      <PosterGrid
        items={filteredItems}
        onSelectItem={setSelectedItem}
        onResetFilters={handleResetFilters}
        activeLabel={activeLabel}
        catalogLoadError={catalogLoadError}
      />

      <BottomNav
        activeTab={activeTab}
        isLoginOpen={isAuthOpen}
        labels={siteAppearance.navigationLabels}
        navigationStyle={siteAppearance.navigationStyle}
        onSelectTab={handleSelectTab}
      />

      <DetailModal
        item={activeSelectedItem}
        isSubscribed={isSubscribed}
        isInWatchlist={activeSelectedItem ? watchlist.includes(activeSelectedItem.id) : false}
        isDownloaded={
          activeSelectedItem ? isSubscribed && downloads.includes(activeSelectedItem.id) : false
        }
        onToggleWatchlist={handleToggleWatchlist}
        onDownloadComplete={handleDownloadComplete}
        onRemoveDownload={handleRemoveDownload}
        onRequireSubscribe={() => setIsSubscribeOpen(true)}
        onClose={() => setSelectedItem(null)}
      />

      <SubscribeModal
        isOpen={isSubscribeOpen}
        isSubscribed={isSubscribed}
        user={currentUser}
        activePlanLabel={activePlanLabel}
        prices={pricing}
        onActivate={async (planId, planLabel) => {
          if (!currentUser) return;
          await activateUgandaSubscription(currentUser, planId, planLabel, pricing[planId]);
        }}
        onCancelPlan={async () => {
          if (!currentUser) return;
          await cancelUgandaSubscription(currentUser.uid);
        }}
        onRequireAuth={() => setIsAuthOpen(true)}
        onClose={() => setIsSubscribeOpen(false)}
      />

      <AuthModal
        isOpen={isAuthOpen}
        user={currentUser}
        isAdmin={isAdmin}
        onOpenAdmin={() => setIsAdminOpen(true)}
        onClose={() => setIsAuthOpen(false)}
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
          paymentBackendUrl={paymentBackendUrl}
          siteAppearance={siteAppearance}
          onSaveSiteAppearance={(settings) =>
            adminUpdateSiteAppearance(settings, currentUser.uid)
          }
          syncError={adminSyncError}
          onClose={() => setIsAdminOpen(false)}
        />
      )}
    </div>
  );
}
