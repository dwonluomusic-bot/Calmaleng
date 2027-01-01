import { FormEvent, useMemo, useState } from 'react';
import { Check, RefreshCw, Search, Trash2, X } from 'lucide-react';
import type { CatalogItem } from '../data/catalog';
import {
  adminCreateAgentRegistration,
  adminCreateManualSubscription,
  adminDeleteUserProfile,
  adminRepairUserPassFromSubscriptions,
  adminUpdateAgentRegistration,
  adminUpdateSubscription,
  adminUpdateUserProfile,
  type AgentRegistrationRecord,
  type AgentRegistrationStatus,
  BOOTSTRAPPED_ADMIN_EMAILS,
  inferPlanAccessType,
  type PricingPlan,
  type SubscriptionRecord,
  type UserProfile,
} from '../services/firestoreService';
import { hasUgandaNetworkBadge } from '../utils/ugandaPhone';
import { MtnPhoneBadge } from './MtnPhoneBadge';

function toLocalDateTimeValue(ms?: number): string {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return '';
  const date = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function fromLocalDateTimeValue(val: string): number {
  if (!val.trim()) return 0;
  const parsed = Date.parse(val);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
}

interface AdminUserEditModalProps {
  user: UserProfile;
  adminUid: string;
  isRootOwner?: boolean;
  catalog: CatalogItem[];
  pricingPlans: PricingPlan[];
  onClose: () => void;
  onRunAction: (label: string, fn: () => Promise<void>) => Promise<void>;
}

export function AdminUserEditModal({
  user,
  adminUid,
  isRootOwner = false,
  catalog,
  pricingPlans,
  onClose,
  onRunAction,
}: AdminUserEditModalProps) {
  const isRootAdmin = BOOTSTRAPPED_ADMIN_EMAILS.includes(
    user.email.trim().toLowerCase() as (typeof BOOTSTRAPPED_ADMIN_EMAILS)[number]
  );
  const canChangeRole = isRootOwner && !isRootAdmin;
  const canDeleteUser = !isRootAdmin && (user.role !== 'admin' || isRootOwner);

  const [displayName, setDisplayName] = useState(user.displayName);
  const [role, setRole] = useState<'user' | 'admin'>(user.role);
  const [isSubscribed, setIsSubscribed] = useState(Boolean(user.isSubscribed));
  const [activePlanId, setActivePlanId] = useState(user.activePlanId || 'none');
  const [activePlanLabel, setActivePlanLabel] = useState(user.activePlanLabel || '');
  const [passExpiryInput, setPassExpiryInput] = useState(() =>
    toLocalDateTimeValue(user.passExpiresAtMs)
  );
  const [customPassDurationValue, setCustomPassDurationValue] = useState('4');
  const [customPassDurationUnit, setCustomPassDurationUnit] = useState<'minutes' | 'hours' | 'days'>('hours');
  const [musicExpiryInput, setMusicExpiryInput] = useState(() =>
    toLocalDateTimeValue(user.musicUploadExpiresAtMs)
  );
  const [unlockedMovies, setUnlockedMovies] = useState<string[]>(() =>
    Array.isArray(user.unlockedMovies) ? [...user.unlockedMovies] : []
  );
  const [movieSearch, setMovieSearch] = useState('');
  const [clearWatchlist, setClearWatchlist] = useState(false);
  const [clearDownloads, setClearDownloads] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const selectableTitles = useMemo(() => {
    const q = movieSearch.trim().toLowerCase();
    return catalog
      .filter((c) => c.type !== 'music' && c.type !== 'live-tv')
      .filter((c) => !q || c.title.toLowerCase().includes(q) || c.genre.toLowerCase().includes(q))
      .slice(0, 40);
  }, [catalog, movieSearch]);

  const toggleUnlockedMovie = (id: string) => {
    setUnlockedMovies((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id].slice(0, 200)
    );
  };

  const applyPassPresetHours = (hours: number) => {
    setIsSubscribed(true);
    if (activePlanId === 'none') {
      const fallbackPlan = pricingPlans.find((p) => p.accessType === 'timed') ?? pricingPlans[0];
      if (fallbackPlan) {
        setActivePlanId(fallbackPlan.id);
        setActivePlanLabel(fallbackPlan.label);
      } else {
        setActivePlanId('all-movies');
        setActivePlanLabel('Custom Pass');
      }
    }
    setPassExpiryInput(toLocalDateTimeValue(Date.now() + hours * 3600 * 1000));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void onRunAction(`Saving ${user.displayName}'s profile...`, async () => {
      await adminUpdateUserProfile(
        user,
        {
          displayName,
          role: isRootAdmin ? 'admin' : canChangeRole ? role : user.role,
          isSubscribed,
          activePlanId: isSubscribed ? activePlanId || 'all-movies' : 'none',
          activePlanLabel: isSubscribed ? activePlanLabel : '',
          passExpiresAtMs: isSubscribed ? fromLocalDateTimeValue(passExpiryInput) : 0,
          musicUploadExpiresAtMs: fromLocalDateTimeValue(musicExpiryInput),
          unlockedMovies,
          clearWatchlist,
          clearDownloads,
        },
        adminUid
      );
      onClose();
    });
  };

  return (
    <div
      className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Edit user ${user.displayName}`}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-[#0a0a0a] border border-[#2b2b2b] p-5 sm:p-6 space-y-4 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-display text-lg font-bold text-white truncate">
              Edit &amp; Repair User Account
            </h3>
            <p className="text-xs text-[#8e98ad] truncate mt-0.5">
              {user.email} · UID: {user.uid}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit user modal"
            className="w-8 h-8 rounded-full bg-[#0a0a0a] text-[#94a3b8] hover:text-white flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label htmlFor="edit-user-name" className="text-xs font-medium text-[#b7c0d1]">
              Display Name
            </label>
            <input
              id="edit-user-name"
              type="text"
              required
              maxLength={100}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-[#050505] border border-[#222222] text-xs text-white"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="edit-user-role" className="text-xs font-medium text-[#b7c0d1]">
              Account Role
            </label>
            <select
              id="edit-user-role"
              value={isRootAdmin ? 'admin' : canChangeRole ? role : user.role}
              disabled={!canChangeRole}
              onChange={(e) => setRole(e.target.value as 'user' | 'admin')}
              className="w-full h-10 px-3 rounded-xl bg-[#050505] border border-[#222222] text-xs text-white disabled:opacity-60"
            >
              <option value="user">Member (User)</option>
              <option value="admin">Admin</option>
            </select>
          </div>
        </div>

        {/* Subscription & Pass Controls */}
        <div className="p-3.5 rounded-xl bg-[#050505] border border-[#222222] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-white cursor-pointer">
              <input
                type="checkbox"
                checked={isSubscribed}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setIsSubscribed(checked);
                  if (!checked) {
                    setActivePlanId('none');
                    setActivePlanLabel('');
                    setPassExpiryInput('');
                  } else if (activePlanId === 'none') {
                    const defPlan = pricingPlans[0];
                    setActivePlanId(defPlan?.id || 'all-movies');
                    setActivePlanLabel(defPlan?.label || 'All Movies Pass');
                  }
                }}
                className="h-4 w-4 accent-[#fdba74]"
              />
              <span>Active Watch Pass Enabled</span>
            </label>

            <button
              type="button"
              onClick={() =>
                void onRunAction(`Syncing ${user.displayName}'s pass from payment ledger...`, async () => {
                  await adminRepairUserPassFromSubscriptions(user, pricingPlans);
                  onClose();
                })
              }
              className="h-8 px-3 rounded-lg bg-[#141414] hover:bg-[#1f1f1f] border border-[#2b2b2b] text-[11px] font-medium text-[#fdba74] inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Sync from Payments</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="edit-user-plan" className="text-[11px] text-[#9aa5ba]">
                Plan ID
              </label>
              <select
                id="edit-user-plan"
                value={activePlanId}
                onChange={(e) => {
                  const val = e.target.value;
                  setActivePlanId(val);
                  if (val === 'none') {
                    setIsSubscribed(false);
                    setActivePlanLabel('');
                    setPassExpiryInput('');
                  } else {
                    setIsSubscribed(true);
                    const matched = pricingPlans.find((p) => p.id === val);
                    if (matched) setActivePlanLabel(matched.label);
                  }
                }}
                className="w-full h-9 px-2.5 rounded-lg bg-[#0a0a0a] border border-[#222222] text-xs text-white"
              >
                <option value="none">none (No Pass)</option>
                {pricingPlans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} ({p.id})
                  </option>
                ))}
                {activePlanId &&
                  activePlanId !== 'none' &&
                  !pricingPlans.some((p) => p.id === activePlanId) && (
                    <option value={activePlanId}>{activePlanId} (Custom)</option>
                  )}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="edit-user-plan-label" className="text-[11px] text-[#9aa5ba]">
                Displayed Pass Label
              </label>
              <input
                id="edit-user-plan-label"
                type="text"
                maxLength={80}
                value={activePlanLabel}
                onChange={(e) => setActivePlanLabel(e.target.value)}
                placeholder="e.g. All Movies · Admin Fix"
                className="w-full h-9 px-2.5 rounded-lg bg-[#0a0a0a] border border-[#222222] text-xs text-white"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="edit-user-pass-expiry" className="text-[11px] text-[#9aa5ba]">
                Watch Pass Expiry (leave empty = Unlimited / No Expiry)
              </label>
              <div className="flex flex-wrap gap-1">
                {[
                  { label: '+1h', hours: 1 },
                  { label: '+4h', hours: 4 },
                  { label: '+12h', hours: 12 },
                  { label: '+1d', hours: 24 },
                  { label: '+3d', hours: 72 },
                  { label: '+7d', hours: 168 },
                  { label: '+30d', hours: 720 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => applyPassPresetHours(preset.hours)}
                    className="px-2 py-0.5 rounded bg-[#141414] hover:bg-[#1f1f1f] text-[10px] font-medium text-[#fdba74]"
                  >
                    {preset.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setIsSubscribed(true);
                    setPassExpiryInput('');
                  }}
                  className="px-2 py-0.5 rounded bg-[#162721] text-[10px] font-medium text-[#a7f3d0]"
                >
                  Unlimited
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsSubscribed(false);
                    setActivePlanId('none');
                    setActivePlanLabel('');
                    setPassExpiryInput('');
                  }}
                  className="px-2 py-0.5 rounded bg-[#25171c] text-[10px] font-medium text-[#fca5a5]"
                >
                  Expire Now
                </button>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="number"
                min={1}
                aria-label="Custom watch pass duration"
                value={customPassDurationValue}
                onChange={(e) => setCustomPassDurationValue(e.target.value)}
                className="w-20 h-8 px-2 rounded-lg bg-[#0a0a0a] border border-[#222222] text-xs text-white tabular-nums"
              />
              <select
                aria-label="Custom watch pass duration unit"
                value={customPassDurationUnit}
                onChange={(e) =>
                  setCustomPassDurationUnit(e.target.value as 'minutes' | 'hours' | 'days')
                }
                className="h-8 px-2 rounded-lg bg-[#0a0a0a] border border-[#222222] text-[11px] text-white"
              >
                <option value="minutes">Minutes</option>
                <option value="hours">Hours</option>
                <option value="days">Days</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  const val = Math.round(Number(customPassDurationValue));
                  if (!Number.isFinite(val) || val < 1) return;
                  const multHours =
                    customPassDurationUnit === 'days'
                      ? 24
                      : customPassDurationUnit === 'hours'
                      ? 1
                      : 1 / 60;
                  applyPassPresetHours(val * multHours);
                }}
                className="h-8 px-3 rounded-lg bg-[#141414] hover:bg-[#1f1f1f] border border-[#2b2b2b] text-[11px] font-medium text-[#fdba74]"
              >
                Set from Now
              </button>
            </div>
            <input
              id="edit-user-pass-expiry"
              type="datetime-local"
              value={passExpiryInput}
              onChange={(e) => setPassExpiryInput(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg bg-[#0a0a0a] border border-[#222222] text-xs text-white"
            />
          </div>
        </div>

        {/* Individual Unlocked Movies */}
        <div className="p-3.5 rounded-xl bg-[#050505] border border-[#222222] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white">
              Unlocked Single Movies ({unlockedMovies.length})
            </span>
            {unlockedMovies.length > 0 && (
              <button
                type="button"
                onClick={() => setUnlockedMovies([])}
                className="text-[11px] text-[#fca5a5] hover:underline"
              >
                Clear All Unlocked
              </button>
            )}
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#6d778a] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={movieSearch}
              onChange={(e) => setMovieSearch(e.target.value)}
              placeholder="Search movies/series to unlock or lock..."
              className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#0a0a0a] border border-[#222222] text-[11px] text-white"
            />
          </div>
          <div className="max-h-36 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {selectableTitles.map((item) => {
              const checked = unlockedMovies.includes(item.id);
              return (
                <label
                  key={item.id}
                  className={`px-2.5 py-1.5 rounded-lg border text-[11px] flex items-center gap-2 cursor-pointer transition-colors ${
                    checked
                      ? 'bg-[#fb923c]/15 border-[#fdba74]/60 text-[#fdba74]'
                      : 'bg-[#0a0a0a] border-[#1f1f1f] text-[#9aa5ba] hover:text-white'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleUnlockedMovie(item.id)}
                    className="h-3.5 w-3.5 accent-[#fdba74]"
                  />
                  <span className="truncate">{item.title}</span>
                </label>
              );
            })}
          </div>
        </div>

        {/* Reset Lists & Delete User */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#9aa5ba]">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={clearWatchlist}
                onChange={(e) => setClearWatchlist(e.target.checked)}
                className="h-3.5 w-3.5 accent-[#fdba74]"
              />
              <span>Clear Watchlist ({user.watchlist?.length ?? 0})</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={clearDownloads}
                onChange={(e) => setClearDownloads(e.target.checked)}
                className="h-3.5 w-3.5 accent-[#fdba74]"
              />
              <span>Clear Downloads ({user.downloads?.length ?? 0})</span>
            </label>
          </div>

          {canDeleteUser && (
            confirmDelete ? (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    void onRunAction(`Deleting ${user.displayName}'s record...`, async () => {
                      await adminDeleteUserProfile(user);
                      onClose();
                    })
                  }
                  className="h-8 px-3 rounded-lg bg-[#dc2626] text-white text-xs font-semibold"
                >
                  Confirm Delete User
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="h-8 px-2.5 rounded-lg bg-[#141414] text-[#b7c0d1] text-xs"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="h-8 px-3 rounded-lg bg-[#25171c] hover:bg-[#3a1f26] text-[#fca5a5] text-xs inline-flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete User Record</span>
              </button>
            )
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#1f1f1f]">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-full bg-[#141414] hover:bg-[#1f1f1f] text-xs font-medium text-[#b7c0d1]"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="h-10 px-5 rounded-full bg-[#fb923c] text-[#1f1308] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Check className="w-4 h-4" />
            <span>Save User Fixes</span>
          </button>
        </div>
      </form>
    </div>
  );
}

interface AdminAgentModalProps {
  agent: AgentRegistrationRecord | null;
  adminUid: string;
  adminEmail: string;
  onClose: () => void;
  onRefresh?: () => Promise<void> | void;
  onRunAction: (label: string, fn: () => Promise<void>) => Promise<void>;
}

export function AdminAgentModal({
  agent,
  adminUid,
  adminEmail,
  onClose,
  onRefresh,
  onRunAction,
}: AdminAgentModalProps) {
  const [fullName, setFullName] = useState(agent?.fullName ?? '');
  const [phone, setPhone] = useState(agent?.phone ?? '');
  const [location, setLocation] = useState(agent?.location ?? '');
  const [businessName, setBusinessName] = useState(agent?.businessName ?? '');
  const [userEmail, setUserEmail] = useState(agent?.userEmail ?? '');
  const [status, setStatus] = useState<AgentRegistrationStatus>(agent?.status ?? 'approved');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void onRunAction(agent ? 'Updating agent details...' : 'Adding agent registration...', async () => {
      if (agent) {
        await adminUpdateAgentRegistration(agent.id, {
          fullName,
          phone,
          location,
          businessName,
          userEmail,
          status,
        });
      } else {
        await adminCreateAgentRegistration(adminUid, adminEmail, {
          fullName,
          phone,
          location,
          businessName,
          userEmail,
          status,
        });
      }
      await onRefresh?.();
      onClose();
    });
  };

  return (
    <div
      className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={agent ? 'Edit Agent Registration' : 'Add Agent Registration'}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-t-3xl sm:rounded-2xl bg-[#0a0a0a] border border-[#2b2b2b] p-5 sm:p-6 space-y-4 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-bold text-white">
              {agent ? 'Edit Agent Details' : 'Add Agent Registration'}
            </h3>
            <p className="text-xs text-[#8e98ad] mt-0.5">
              Update agent contact info, bibanda/shop name, town, or approval status.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close agent modal"
            className="w-8 h-8 rounded-full bg-[#0a0a0a] text-[#94a3b8] hover:text-white flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1 sm:col-span-2">
            <label htmlFor="agent-full-name" className="text-xs text-[#b7c0d1]">
              Full Name
            </label>
            <input
              id="agent-full-name"
              type="text"
              required
              maxLength={120}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Okello Moses"
              className="w-full h-10 px-3 rounded-xl bg-[#050505] border border-[#222222] text-xs text-white"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="agent-phone" className="text-xs text-[#b7c0d1]">
              Mobile Number
            </label>
            <div className="relative">
              <input
                id="agent-phone"
                type="tel"
                required
                minLength={7}
                maxLength={32}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0771234567"
                className={`w-full h-10 pl-3 rounded-xl bg-[#050505] border border-[#222222] text-xs text-white ${
                  hasUgandaNetworkBadge(phone) ? 'pr-10' : 'pr-3'
                }`}
              />
              <MtnPhoneBadge phone={phone} size="sm" className="right-2" />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="agent-location" className="text-xs text-[#b7c0d1]">
              Town / District
            </label>
            <input
              id="agent-location"
              type="text"
              required
              maxLength={120}
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="e.g. Gulu, Lira, Kampala"
              className="w-full h-10 px-3 rounded-xl bg-[#050505] border border-[#222222] text-xs text-white"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="agent-shop" className="text-xs text-[#b7c0d1]">
              Bibanda / Shop Name
            </label>
            <input
              id="agent-shop"
              type="text"
              maxLength={120}
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              placeholder="Optional shop name"
              className="w-full h-10 px-3 rounded-xl bg-[#050505] border border-[#222222] text-xs text-white"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="agent-status" className="text-xs text-[#b7c0d1]">
              Approval Status
            </label>
            <select
              id="agent-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as AgentRegistrationStatus)}
              className="w-full h-10 px-3 rounded-xl bg-[#050505] border border-[#222222] text-xs text-white"
            >
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>

          <div className="space-y-1 sm:col-span-2">
            <label htmlFor="agent-email" className="text-xs text-[#b7c0d1]">
              Account Email (optional)
            </label>
            <input
              id="agent-email"
              type="email"
              maxLength={200}
              value={userEmail}
              onChange={(e) => setUserEmail(e.target.value)}
              placeholder="agent@example.com"
              className="w-full h-10 px-3 rounded-xl bg-[#050505] border border-[#222222] text-xs text-white"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#1f1f1f]">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-full bg-[#141414] hover:bg-[#1f1f1f] text-xs font-medium text-[#b7c0d1]"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="h-10 px-5 rounded-full bg-[#fb923c] text-[#1f1308] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Check className="w-4 h-4" />
            <span>{agent ? 'Save Agent' : 'Create Agent'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

interface AdminSubscriptionModalProps {
  subscription: SubscriptionRecord | null;
  users: UserProfile[];
  catalog: CatalogItem[];
  pricingPlans: PricingPlan[];
  onClose: () => void;
  onRunAction: (label: string, fn: () => Promise<void>) => Promise<void>;
}

export function AdminSubscriptionModal({
  subscription,
  users,
  catalog,
  pricingPlans,
  onClose,
  onRunAction,
}: AdminSubscriptionModalProps) {
  const defaultPlan = pricingPlans[0];
  const [selectedUid, setSelectedUid] = useState(users[0]?.uid ?? '');
  const [planId, setPlanId] = useState(subscription?.planId || defaultPlan?.id || 'all-movies');
  const [planLabel, setPlanLabel] = useState(
    subscription?.planLabel || defaultPlan?.label || 'All Movies Pass'
  );
  const [amountUgx, setAmountUgx] = useState(
    String(subscription?.amountUgx ?? defaultPlan?.priceUgx ?? 35000)
  );
  const [phoneNumber, setPhoneNumber] = useState(subscription?.phoneNumber ?? '');
  const [status, setStatus] = useState<'active' | 'paused' | 'revoked'>(
    subscription?.status ?? 'active'
  );
  const [expiresAtInput, setExpiresAtInput] = useState(() =>
    toLocalDateTimeValue(subscription?.expiresAtMs)
  );
  const [customSubDurationValue, setCustomSubDurationValue] = useState('4');
  const [customSubDurationUnit, setCustomSubDurationUnit] = useState<'minutes' | 'hours' | 'days'>('hours');
  const [movieId, setMovieId] = useState(subscription?.movieId ?? '');

  const selectableMovies = useMemo(
    () => catalog.filter((c) => c.type !== 'music' && c.type !== 'live-tv'),
    [catalog]
  );

  const matchedSelectedPlan = pricingPlans.find((p) => p.id === planId);
  const isPerMovie = inferPlanAccessType(planId, matchedSelectedPlan?.accessType) === 'per-movie';

  const handleSelectPlan = (nextId: string) => {
    setPlanId(nextId);
    const matched = pricingPlans.find((p) => p.id === nextId);
    if (matched) {
      setPlanLabel(matched.label);
      setAmountUgx(String(matched.priceUgx));
      if (matched.durationMinutes && matched.durationMinutes > 0) {
        setExpiresAtInput(
          toLocalDateTimeValue(Date.now() + matched.durationMinutes * 60 * 1000)
        );
      } else if (matched.accessType === 'all-movies') {
        setExpiresAtInput('');
      }
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const matchedMovie = selectableMovies.find((m) => m.id === movieId);
    const parsedExpiry = fromLocalDateTimeValue(expiresAtInput);

    if (subscription) {
      void onRunAction('Updating payment record...', async () => {
        await adminUpdateSubscription(
          subscription,
          {
            planId,
            planLabel,
            amountUgx: Number(amountUgx),
            phoneNumber,
            status,
            expiresAtMs: parsedExpiry > 0 ? parsedExpiry : undefined,
            movieId: isPerMovie ? movieId : '',
            movieTitle: isPerMovie ? matchedMovie?.title || subscription.movieTitle || '' : '',
          },
          pricingPlans
        );
        onClose();
      });
      return;
    }

    const targetUser = users.find((u) => u.uid === selectedUid);
    if (!targetUser) return;
    void onRunAction(`Logging payment for ${targetUser.displayName}...`, async () => {
      await adminCreateManualSubscription({
        targetUser,
        planId,
        planLabel,
        amountUgx: Number(amountUgx),
        phoneNumber: phoneNumber.trim() || undefined,
        status,
        expiresAtMs: parsedExpiry > 0 ? parsedExpiry : undefined,
        movieId: isPerMovie ? movieId : '',
        movieTitle: isPerMovie ? matchedMovie?.title || '' : '',
        pricingPlans,
      });
      onClose();
    });
  };

  return (
    <div
      className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={subscription ? 'Edit Subscription Payment' : 'Log Manual Payment'}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-t-3xl sm:rounded-2xl bg-[#0a0a0a] border border-[#2b2b2b] p-5 sm:p-6 space-y-4 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-bold text-white">
              {subscription ? 'Edit Payment & Pass Record' : 'Log Manual Payment'}
            </h3>
            <p className="text-xs text-[#8e98ad] mt-0.5">
              {subscription
                ? `${subscription.userEmail}${subscription.phoneNumber ? ` · ${subscription.phoneNumber}` : ''} · ID: ${subscription.id}`
                : 'Create a payment record and automatically activate the user pass.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payment modal"
            className="w-8 h-8 rounded-full bg-[#0a0a0a] text-[#94a3b8] hover:text-white flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          {!subscription && (
            <div className="space-y-1">
              <label htmlFor="sub-user-select" className="text-xs text-[#b7c0d1]">
                Member Account
              </label>
              <select
                id="sub-user-select"
                value={selectedUid}
                onChange={(e) => setSelectedUid(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#050505] border border-[#222222] text-xs text-white"
              >
                {users.map((u) => (
                  <option key={u.uid} value={u.uid}>
                    {u.displayName} ({u.email})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="sub-plan-select" className="text-xs text-[#b7c0d1]">
                Plan
              </label>
              <select
                id="sub-plan-select"
                value={planId}
                onChange={(e) => handleSelectPlan(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#050505] border border-[#222222] text-xs text-white"
              >
                {pricingPlans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} ({p.priceUgx.toLocaleString()} UGX)
                  </option>
                ))}
                {!pricingPlans.some((p) => p.id === planId) && (
                  <option value={planId}>{planId}</option>
                )}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="sub-status-select" className="text-xs text-[#b7c0d1]">
                Status
              </label>
              <select
                id="sub-status-select"
                value={status}
                onChange={(e) => setStatus(e.target.value as 'active' | 'paused' | 'revoked')}
                className="w-full h-10 px-3 rounded-xl bg-[#050505] border border-[#222222] text-xs text-white"
              >
                <option value="active">Active</option>
                <option value="paused">Paused</option>
                <option value="revoked">Revoked</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="sub-plan-label" className="text-xs text-[#b7c0d1]">
                Plan Label
              </label>
              <input
                id="sub-plan-label"
                type="text"
                required
                maxLength={80}
                value={planLabel}
                onChange={(e) => setPlanLabel(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#050505] border border-[#222222] text-xs text-white"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="sub-amount" className="text-xs text-[#b7c0d1]">
                Amount (UGX)
              </label>
              <input
                id="sub-amount"
                type="number"
                required
                min={1}
                value={amountUgx}
                onChange={(e) => setAmountUgx(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#050505] border border-[#222222] text-xs text-white tabular-nums"
              />
            </div>

            <div className="space-y-1 sm:col-span-2">
              <label htmlFor="sub-phone" className="text-xs text-[#b7c0d1]">
                Mobile Money Number (optional)
              </label>
              <div className="relative">
                <input
                  id="sub-phone"
                  type="tel"
                  maxLength={32}
                  placeholder="+256771234567"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  className={`w-full h-10 pl-3 rounded-xl bg-[#050505] border border-[#222222] text-xs text-white placeholder-[#6d778a] tabular-nums ${
                    hasUgandaNetworkBadge(phoneNumber) ? 'pr-10' : 'pr-3'
                  }`}
                />
                <MtnPhoneBadge phone={phoneNumber} size="sm" className="right-2" />
              </div>
            </div>
          </div>

          {isPerMovie && (
            <div className="space-y-1">
              <label htmlFor="sub-movie-select" className="text-xs text-[#b7c0d1]">
                Unlocked Movie / Series
              </label>
              <select
                id="sub-movie-select"
                value={movieId}
                onChange={(e) => setMovieId(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#050505] border border-[#222222] text-xs text-white"
              >
                <option value="">Select title...</option>
                {selectableMovies.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title} ({item.type})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="sub-expiry" className="text-xs text-[#b7c0d1]">
                Duration / Expiry (empty = never expires)
              </label>
              <div className="flex flex-wrap gap-1">
                {[
                  { label: '+1h', hours: 1 },
                  { label: '+4h', hours: 4 },
                  { label: '+12h', hours: 12 },
                  { label: '+1d', hours: 24 },
                  { label: '+3d', hours: 72 },
                  { label: '+7d', hours: 168 },
                  { label: '+30d', hours: 720 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      setExpiresAtInput(toLocalDateTimeValue(Date.now() + preset.hours * 3600 * 1000))
                    }
                    className="px-2 py-0.5 rounded bg-[#141414] hover:bg-[#1f1f1f] text-[10px] font-medium text-[#fdba74]"
                  >
                    {preset.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setExpiresAtInput('')}
                  className="text-[11px] text-[#8e98ad] hover:text-white px-1"
                >
                  Clear
                </button>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="number"
                min={1}
                aria-label="Custom subscription duration"
                value={customSubDurationValue}
                onChange={(e) => setCustomSubDurationValue(e.target.value)}
                className="w-20 h-9 px-2.5 rounded-lg bg-[#050505] border border-[#222222] text-xs text-white tabular-nums"
              />
              <select
                aria-label="Custom subscription duration unit"
                value={customSubDurationUnit}
                onChange={(e) =>
                  setCustomSubDurationUnit(e.target.value as 'minutes' | 'hours' | 'days')
                }
                className="h-9 px-2.5 rounded-lg bg-[#050505] border border-[#222222] text-[11px] text-white"
              >
                <option value="minutes">Minutes</option>
                <option value="hours">Hours</option>
                <option value="days">Days</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  const val = Math.round(Number(customSubDurationValue));
                  if (!Number.isFinite(val) || val < 1) return;
                  const multMs =
                    customSubDurationUnit === 'days'
                      ? 86400000
                      : customSubDurationUnit === 'hours'
                      ? 3600000
                      : 60000;
                  setExpiresAtInput(toLocalDateTimeValue(Date.now() + val * multMs));
                }}
                className="h-9 px-3 rounded-lg bg-[#141414] hover:bg-[#1f1f1f] border border-[#2b2b2b] text-[11px] font-medium text-[#fdba74]"
              >
                Set from Now
              </button>
            </div>
            <input
              id="sub-expiry"
              type="datetime-local"
              value={expiresAtInput}
              onChange={(e) => setExpiresAtInput(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-[#050505] border border-[#222222] text-xs text-white"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#1f1f1f]">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-full bg-[#141414] hover:bg-[#1f1f1f] text-xs font-medium text-[#b7c0d1]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!subscription && users.length === 0}
            className="h-10 px-5 rounded-full bg-[#fb923c] disabled:opacity-50 text-[#1f1308] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Check className="w-4 h-4" />
            <span>{subscription ? 'Save Payment' : 'Create Payment'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
