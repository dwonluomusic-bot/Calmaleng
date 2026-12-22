import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Film,
  HardDrive,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Users,
  Wrench,
} from 'lucide-react';
import type { CatalogItem } from '../data/catalog';
import {
  DEFAULT_SITE_APPEARANCE,
  type SiteAppearanceSettings,
} from '../data/siteAppearance';
import {
  adminClearExpiredAgentExclusives,
  adminIndexStorageAssets,
  adminRepairUserPassFromSubscriptions,
  adminSavePricingPlans,
  adminSyncServerAgentMoviesToFirestore,
  cleanupLegacyDefaultCatalog,
  DEFAULT_PRICING_PLANS,
  inferPlanAccessType,
  type PricingPlan,
  type StorageAssetRecord,
  type SubscriptionRecord,
  type UserProfile,
} from '../services/firestoreService';
import { DriveMp4BatchConverter } from './DriveMp4BatchConverter';

export function isCatalogItemBroken(item: CatalogItem): boolean {
  const missingPoster =
    !item.poster?.trim() || item.poster.trim() === '/images/wanluo-movies-logo.png';
  if (missingPoster) return true;
  if (item.type === 'series') {
    const eps = item.episodes ?? [];
    if (eps.length === 0) return true;
    return eps.every((ep) => !ep.streamUrl?.trim() && !ep.downloadUrl?.trim());
  }
  return !item.streamUrl?.trim() && !item.downloadUrl?.trim();
}

interface AdminDiagnosticsPanelProps {
  adminUid: string;
  catalog: CatalogItem[];
  users: UserProfile[];
  subscriptions: SubscriptionRecord[];
  storageAssets: StorageAssetRecord[];
  siteAppearance: SiteAppearanceSettings;
  pricingPlans: PricingPlan[];
  onSaveSiteAppearance: (settings: SiteAppearanceSettings) => Promise<void>;
  onRefreshCatalog?: () => Promise<void> | void;
  onJumpToCatalogBroken: () => void;
  onJumpToStorage: () => void;
  onRunAction: (label: string, fn: () => Promise<void>) => Promise<void>;
}

export function AdminDiagnosticsPanel({
  adminUid,
  catalog,
  users,
  subscriptions,
  storageAssets,
  siteAppearance,
  pricingPlans,
  onSaveSiteAppearance,
  onRefreshCatalog,
  onJumpToCatalogBroken,
  onJumpToStorage,
  onRunAction,
}: AdminDiagnosticsPanelProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmResetAppearance, setConfirmResetAppearance] = useState(false);

  const diagnostics = useMemo(() => {
    const now = Date.now();
    const catalogIds = new Set(catalog.map((c) => c.id));
    const featuredIds = siteAppearance.homeSections?.featuredCatalogIds ?? [];
    const orphanedHeroIds = featuredIds.filter((id) => !catalogIds.has(id));

    const expiredAgentItems = catalog.filter(
      (item) =>
        typeof item.agentExclusiveUntilMs === 'number' &&
        item.agentExclusiveUntilMs > 0 &&
        item.agentExclusiveUntilMs <= now
    );

    const brokenCatalogItems = catalog.filter(isCatalogItemBroken);
    const unindexedAssets = storageAssets.filter((a) => !a.isIndexed && a.url && a.path);
    const dismissedDefaultsCount = siteAppearance.dismissedDefaultCatalogIds?.length ?? 0;

    // Detect non-admin users whose pass status disagrees with active subscriptions
    const subsByUser = new Map<string, SubscriptionRecord[]>();
    for (const sub of subscriptions) {
      const list = subsByUser.get(sub.userId) ?? [];
      list.push(sub);
      subsByUser.set(sub.userId, list);
    }
    const planAccessMap = new Map(pricingPlans.map((p) => [p.id, p.accessType]));
    const desyncedUsers = users.filter((u) => {
      if (u.role === 'admin') return false;
      const userSubs = subsByUser.get(u.uid) ?? [];
      const activeWatchSubs = userSubs.filter((s) => {
        if (s.status !== 'active') return false;
        const kind = inferPlanAccessType(s.planId, planAccessMap.get(s.planId));
        if (kind === 'music-upload') return false;
        if (typeof s.expiresAtMs === 'number' && s.expiresAtMs > 0 && s.expiresAtMs <= now) {
          return false;
        }
        return true;
      });
      const shouldBeSubscribed = activeWatchSubs.length > 0;
      const isProfileExpired =
        Boolean(u.isSubscribed) &&
        typeof u.passExpiresAtMs === 'number' &&
        u.passExpiresAtMs > 0 &&
        u.passExpiresAtMs <= now;
      if (isProfileExpired) return true;
      if (shouldBeSubscribed && !u.isSubscribed) return true;
      return false;
    });

    return {
      orphanedHeroIds,
      expiredAgentItems,
      brokenCatalogItems,
      unindexedAssets,
      dismissedDefaultsCount,
      desyncedUsers,
      missingPricingPlans: pricingPlans.length === 0,
    };
  }, [catalog, users, subscriptions, storageAssets, siteAppearance, pricingPlans]);

  const autoFixCount =
    (diagnostics.orphanedHeroIds.length > 0 ? 1 : 0) +
    (diagnostics.expiredAgentItems.length > 0 ? 1 : 0) +
    (diagnostics.unindexedAssets.length > 0 ? 1 : 0) +
    (diagnostics.desyncedUsers.length > 0 ? 1 : 0) +
    (diagnostics.missingPricingPlans ? 1 : 0);

  const totalIssueCount =
    autoFixCount + (diagnostics.brokenCatalogItems.length > 0 ? 1 : 0);

  const handleFixAllAutomated = async () => {
    setNotice(null);
    await onRunAction('Running automatic site repairs...', async () => {
      const summary: string[] = [];

      if (diagnostics.orphanedHeroIds.length > 0) {
        const validSet = new Set(catalog.map((c) => c.id));
        const nextIds = (siteAppearance.homeSections?.featuredCatalogIds ?? []).filter((id) =>
          validSet.has(id)
        );
        await onSaveSiteAppearance({
          ...siteAppearance,
          homeSections: {
            ...siteAppearance.homeSections,
            featuredCatalogIds: nextIds,
          },
        });
        summary.push(`removed ${diagnostics.orphanedHeroIds.length} broken hero pin(s)`);
      }

      if (diagnostics.expiredAgentItems.length > 0) {
        const released = await adminClearExpiredAgentExclusives(catalog);
        if (released > 0) summary.push(`released ${released} expired agent title(s)`);
      }

      if (diagnostics.unindexedAssets.length > 0) {
        const indexed = await adminIndexStorageAssets(diagnostics.unindexedAssets, adminUid);
        if (indexed > 0) summary.push(`indexed ${indexed} storage file(s)`);
      }

      if (diagnostics.desyncedUsers.length > 0) {
        for (const u of diagnostics.desyncedUsers) {
          await adminRepairUserPassFromSubscriptions(u, pricingPlans);
        }
        summary.push(`synced ${diagnostics.desyncedUsers.length} user pass(es)`);
      }

      if (diagnostics.missingPricingPlans) {
        await adminSavePricingPlans(DEFAULT_PRICING_PLANS, adminUid);
        summary.push('restored default Uganda pricing plans');
      }

      await cleanupLegacyDefaultCatalog().catch(() => undefined);
      const syncedServer = await adminSyncServerAgentMoviesToFirestore(catalog).catch(() => 0);
      if (syncedServer > 0) summary.push(`synced ${syncedServer} server title(s)`);

      await onRefreshCatalog?.();
      setNotice(
        summary.length > 0
          ? `Repairs completed: ${summary.join(', ')}.`
          : 'Catalog and database checked cleanly.'
      );
    });
  };

  return (
    <section className="rounded-xl bg-[#332114] border border-[#4a311f] p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div
            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${
              totalIssueCount > 0
                ? 'bg-[#fb923c]/15 border-[#fdba74]/40 text-[#fdba74]'
                : 'bg-[#162721] border-[#2a5440] text-[#34d399]'
            }`}
          >
            {totalIssueCount > 0 ? (
              <Wrench className="w-4 h-4" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">
              Site Repair &amp; Health Center
            </h2>
            <p className="text-xs text-[#8e98ad] mt-0.5">
              {totalIssueCount > 0
                ? `Detected ${totalIssueCount} item${totalIssueCount > 1 ? 's' : ''} you can repair right here.`
                : 'All catalog pins, agent windows, user passes, and storage indexes look healthy.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {autoFixCount > 0 && (
            <button
              type="button"
              onClick={() => void handleFixAllAutomated()}
              className="h-9 px-4 rounded-full bg-[#fb923c] text-[#1f1308] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Fix All Auto Issues ({autoFixCount})</span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              void onRunAction('Syncing catalog & server movies...', async () => {
                await cleanupLegacyDefaultCatalog().catch(() => undefined);
                const synced = await adminSyncServerAgentMoviesToFirestore(catalog);
                await onRefreshCatalog?.();
                setNotice(
                  synced > 0
                    ? `Synced ${synced} server-stored title(s) into Firestore.`
                    : 'Server & Firestore catalog are in sync.'
                );
              })
            }
            className="h-9 px-3.5 rounded-full bg-[#2c1e14] hover:bg-[#3d2a1c] border border-[#6b472d] text-xs font-medium text-white inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#fdba74]" />
            <span>Sync Catalog</span>
          </button>
        </div>
      </div>

      {notice && (
        <p
          role="status"
          className="p-3 rounded-xl bg-[#162721] border border-[#2a5440] text-xs text-[#a7f3d0]"
        >
          {notice}
        </p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {diagnostics.orphanedHeroIds.length > 0 && (
          <div className="p-3.5 rounded-xl bg-[#0e151f] border border-[#6b472d] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-[#fdba74] shrink-0" />
                <span>{diagnostics.orphanedHeroIds.length} Orphaned Hero Pin(s)</span>
              </p>
              <p className="text-[11px] text-[#8e98ad] mt-0.5">
                Featured carousel pins pointing to deleted titles.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                void onRunAction('Removing orphaned Hero pins...', async () => {
                  const validSet = new Set(catalog.map((c) => c.id));
                  const nextIds = (siteAppearance.homeSections?.featuredCatalogIds ?? []).filter(
                    (id) => validSet.has(id)
                  );
                  await onSaveSiteAppearance({
                    ...siteAppearance,
                    homeSections: {
                      ...siteAppearance.homeSections,
                      featuredCatalogIds: nextIds,
                    },
                  });
                  setNotice('Removed orphaned Hero carousel pins.');
                })
              }
              className="h-8 px-3 rounded-lg bg-[#fb923c] text-[#1f1308] text-xs font-semibold shrink-0"
            >
              Clean Pins
            </button>
          </div>
        )}

        {diagnostics.expiredAgentItems.length > 0 && (
          <div className="p-3.5 rounded-xl bg-[#0e151f] border border-[#6b472d] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-[#fdba74] shrink-0" />
                <span>{diagnostics.expiredAgentItems.length} Expired Agent Window(s)</span>
              </p>
              <p className="text-[11px] text-[#8e98ad] mt-0.5">
                3-day exclusive countdown ended; clear stale exclusive tags.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                void onRunAction('Releasing expired agent exclusives...', async () => {
                  const count = await adminClearExpiredAgentExclusives(catalog);
                  await onRefreshCatalog?.();
                  setNotice(`Released ${count} expired agent title(s) to public shelves.`);
                })
              }
              className="h-8 px-3 rounded-lg bg-[#fb923c] text-[#1f1308] text-xs font-semibold shrink-0"
            >
              Release Now
            </button>
          </div>
        )}

        {diagnostics.brokenCatalogItems.length > 0 && (
          <div className="p-3.5 rounded-xl bg-[#0e151f] border border-[#6b472d] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                <Film className="w-3.5 h-3.5 text-[#fca5a5] shrink-0" />
                <span>{diagnostics.brokenCatalogItems.length} Title(s) Need Media or Poster</span>
              </p>
              <p className="text-[11px] text-[#8e98ad] mt-0.5">
                Missing stream/download URL, 0 episodes, or placeholder logo poster.
              </p>
            </div>
            <button
              type="button"
              onClick={onJumpToCatalogBroken}
              className="h-8 px-3 rounded-lg bg-[#3f2919] hover:bg-[#4d321f] border border-[#2c3a54] text-white text-xs font-semibold shrink-0"
            >
              Inspect Titles
            </button>
          </div>
        )}

        {diagnostics.unindexedAssets.length > 0 && (
          <div className="p-3.5 rounded-xl bg-[#0e151f] border border-[#6b472d] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                <HardDrive className="w-3.5 h-3.5 text-[#fdba74] shrink-0" />
                <span>{diagnostics.unindexedAssets.length} Unindexed Storage File(s)</span>
              </p>
              <p className="text-[11px] text-[#8e98ad] mt-0.5">
                Files found in storage buckets not yet saved in Firestore index.
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() =>
                  void onRunAction('Indexing storage files...', async () => {
                    const count = await adminIndexStorageAssets(diagnostics.unindexedAssets, adminUid);
                    setNotice(`Indexed ${count} storage file(s) into Firestore.`);
                  })
                }
                className="h-8 px-3 rounded-lg bg-[#fb923c] text-[#1f1308] text-xs font-semibold"
              >
                Index All
              </button>
              <button
                type="button"
                onClick={onJumpToStorage}
                className="h-8 px-2.5 rounded-lg bg-[#3f2919] text-[#b7c0d1] text-xs"
              >
                Open
              </button>
            </div>
          </div>
        )}

        {diagnostics.desyncedUsers.length > 0 && (
          <div className="p-3.5 rounded-xl bg-[#0e151f] border border-[#6b472d] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-[#34d399] shrink-0" />
                <span>{diagnostics.desyncedUsers.length} User Pass(es) Out of Sync</span>
              </p>
              <p className="text-[11px] text-[#8e98ad] mt-0.5">
                Profile subscription flag differs from active payment records.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                void onRunAction('Repairing user pass states...', async () => {
                  for (const u of diagnostics.desyncedUsers) {
                    await adminRepairUserPassFromSubscriptions(u, pricingPlans);
                  }
                  setNotice(`Synced ${diagnostics.desyncedUsers.length} user pass(es).`);
                })
              }
              className="h-8 px-3 rounded-lg bg-[#162721] border border-[#2a5440] text-[#a7f3d0] text-xs font-semibold shrink-0"
            >
              Sync Passes
            </button>
          </div>
        )}

        {diagnostics.dismissedDefaultsCount > 0 && (
          <div className="p-3.5 rounded-xl bg-[#0e151f] border border-[#6b472d] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                <RotateCcw className="w-3.5 h-3.5 text-[#fdba74] shrink-0" />
                <span>{diagnostics.dismissedDefaultsCount} Hidden Built-in Song(s)</span>
              </p>
              <p className="text-[11px] text-[#8e98ad] mt-0.5">
                Built-in Kampala songs currently hidden.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                void onRunAction('Restoring hidden defaults...', async () => {
                  await onSaveSiteAppearance({
                    ...siteAppearance,
                    dismissedDefaultCatalogIds: [],
                  });
                  setNotice('Restored all hidden built-in Kampala songs.');
                })
              }
              className="h-8 px-3 rounded-lg bg-[#3f2919] hover:bg-[#4d321f] border border-[#2c3a54] text-white text-xs font-semibold shrink-0"
            >
              Restore All
            </button>
          </div>
        )}
      </div>

      <DriveMp4BatchConverter
        catalog={catalog}
        onRefreshCatalog={onRefreshCatalog}
      />

      {/* Emergency Full Site Appearance Reset */}
      <div className="pt-3 border-t border-[#4a311f] flex flex-wrap items-center justify-between gap-3">
        <p className="text-[11px] text-[#7c869a]">
          Need to undo broken layout, theme, or navigation edits? Reset all site appearance to factory defaults.
        </p>
        {confirmResetAppearance ? (
          <div className="inline-flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                void onRunAction('Restoring all site appearance defaults...', async () => {
                  await onSaveSiteAppearance(DEFAULT_SITE_APPEARANCE);
                  setConfirmResetAppearance(false);
                  setNotice('Site branding, theme, hero, footer, and navigation restored to defaults.');
                })
              }
              className="h-8 px-3 rounded-lg bg-[#dc2626] hover:bg-[#ef4444] text-white text-xs font-semibold"
            >
              Confirm Full Reset
            </button>
            <button
              type="button"
              onClick={() => setConfirmResetAppearance(false)}
              className="h-8 px-3 rounded-lg bg-[#3f2919] text-[#b7c0d1] text-xs"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmResetAppearance(true)}
            className="h-8 px-3 rounded-lg bg-[#2c1e14] hover:bg-[#3d2a1c] border border-[#6b472d] text-[11px] font-medium text-[#b7c0d1] inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset Site Appearance Defaults</span>
          </button>
        )}
      </div>
    </section>
  );
}
