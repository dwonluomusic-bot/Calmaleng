import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Eye,
  Film,
  Monitor,
  PlayCircle,
  RefreshCw,
  Search,
  Smartphone,
  Tablet,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  fetchAdminViewerStats,
  type AdminViewerStatsResponse,
} from '../services/viewerStatsService';

type ViewerFilterMode = 'all' | 'watching' | 'signed-in' | 'guest';

function formatRelativeSeconds(lastSeenMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.round((nowMs - lastSeenMs) / 1000));
  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  return `${mins}m ago`;
}

function formatDurationActive(firstSeenMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.round((nowMs - firstSeenMs) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

function formatPageLabel(page: string): string {
  switch (page) {
    case 'home':
      return 'Home';
    case 'movies':
      return 'Nigerians';
    case 'series':
      return 'Action';
    case 'shorts':
      return 'Shorts';
    case 'live-tv':
      return 'Live Tv';
    case 'agent':
      return 'Agent';
    case 'login':
      return 'Profile';
    default:
      return page || 'Home';
  }
}

function formatDayShort(isoDate: string): string {
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate.slice(5);
  return parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

interface AdminViewersPanelProps {
  stats: AdminViewerStatsResponse | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => Promise<void> | void;
}

export function AdminViewersPanel({
  stats,
  loading,
  error,
  onRefresh,
}: AdminViewersPanelProps) {
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<ViewerFilterMode>('all');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);

  const filteredViewers = useMemo(() => {
    const list = stats?.activeViewers ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((viewer) => {
      if (filterMode === 'watching' && !viewer.watchingTitle) return false;
      if (filterMode === 'signed-in' && viewer.isGuest) return false;
      if (filterMode === 'guest' && !viewer.isGuest) return false;
      if (!q) return true;
      return (
        viewer.displayName.toLowerCase().includes(q) ||
        (viewer.userEmail || '').toLowerCase().includes(q) ||
        (viewer.watchingTitle || '').toLowerCase().includes(q) ||
        formatPageLabel(viewer.page).toLowerCase().includes(q) ||
        viewer.device.toLowerCase().includes(q)
      );
    });
  }, [stats?.activeViewers, search, filterMode]);

  const maxDailyUnique = useMemo(() => {
    const values = (stats?.daily ?? []).map((d) => Math.max(d.uniqueSessions, d.titleViews));
    return Math.max(1, ...values);
  }, [stats?.daily]);

  const totalDevices =
    (stats?.deviceBreakdown.mobile ?? 0) +
    (stats?.deviceBreakdown.tablet ?? 0) +
    (stats?.deviceBreakdown.desktop ?? 0);

  return (
    <div className="space-y-5">
      {/* Header Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-[#b7c0d1]">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 px-2.5 py-1 text-[11px] font-semibold text-[#34d399]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#34d399] animate-pulse" />
            Live updates every 15s
          </span>
          {stats?.updatedAtMs ? (
            <span className="text-[11px] text-[#7c869a] tabular-nums">
              Updated {formatRelativeSeconds(stats.updatedAtMs, nowMs)}
            </span>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => void onRefresh()}
          disabled={loading}
          className="h-9 px-3.5 rounded-full bg-[#2c1e14] hover:bg-[#3d2a1c] border border-[#6b472d] text-xs font-semibold text-white inline-flex items-center gap-1.5 self-start sm:self-auto transition-colors disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#fdba74] ${loading ? 'animate-spin' : ''}`} />
          <span>{loading ? 'Refreshing...' : 'Refresh Viewers'}</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-[#7f1d1d] bg-[#2a1414] px-4 py-3 text-xs text-[#fca5a5]">
          {error}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="p-4 rounded-xl bg-[#332114] border border-[#4a311f]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-[#8e98ad]">Live Viewers Now</p>
            <Eye className="w-4 h-4 text-[#34d399]" />
          </div>
          <p className="text-2xl font-bold text-[#34d399] tabular-nums mt-1">
            {stats?.liveCount ?? 0}
          </p>
          <p className="text-[11px] text-[#6d778a] mt-1 tabular-nums">
            {stats?.liveSignedInCount ?? 0} signed in · {stats?.liveGuestCount ?? 0} guests
          </p>
        </div>

        <div className="p-4 rounded-xl bg-[#332114] border border-[#4a311f]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-[#8e98ad]">Watching Now</p>
            <PlayCircle className="w-4 h-4 text-[#fdba74]" />
          </div>
          <p className="text-2xl font-bold text-[#fdba74] tabular-nums mt-1">
            {stats?.liveWatchingCount ?? 0}
          </p>
          <p className="text-[11px] text-[#6d778a] mt-1">
            Active video / Live Tv sessions
          </p>
        </div>

        <div className="p-4 rounded-xl bg-[#332114] border border-[#4a311f]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-[#8e98ad]">Today&apos;s Viewers</p>
            <Users className="w-4 h-4 text-white/80" />
          </div>
          <p className="text-2xl font-bold text-white tabular-nums mt-1">
            {stats?.todayUniqueViewers ?? 0}
          </p>
          <p className="text-[11px] text-[#6d778a] mt-1 tabular-nums">
            {stats?.todayTitleViews ?? 0} plays today
          </p>
        </div>

        <div className="p-4 rounded-xl bg-[#332114] border border-[#4a311f]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-[#8e98ad]">All-Time Plays</p>
            <Film className="w-4 h-4 text-[#fdba74]" />
          </div>
          <p className="text-2xl font-bold text-white tabular-nums mt-1">
            {stats?.totalTitleViews ?? 0}
          </p>
          <p className="text-[11px] text-[#6d778a] mt-1 tabular-nums">
            {stats?.totalUniqueViewers ?? 0} total sessions
          </p>
        </div>
      </div>

      {/* Device Breakdown */}
      <div className="p-4 rounded-xl bg-[#332114] border border-[#4a311f] space-y-3">
        <h3 className="text-xs font-semibold text-white uppercase tracking-wider">
          Live Devices
        </h3>
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: 'Mobile', count: stats?.deviceBreakdown.mobile ?? 0, icon: Smartphone },
            { label: 'Tablet', count: stats?.deviceBreakdown.tablet ?? 0, icon: Tablet },
            { label: 'Desktop', count: stats?.deviceBreakdown.desktop ?? 0, icon: Monitor },
          ].map(({ label, count, icon: Icon }) => {
            const pct = totalDevices > 0 ? Math.round((count / totalDevices) * 100) : 0;
            return (
              <div key={label} className="rounded-lg bg-[#291a0f] border border-[#4a311f] p-3">
                <div className="flex items-center justify-between text-[11px] text-[#8e98ad]">
                  <span className="inline-flex items-center gap-1.5">
                    <Icon className="w-3.5 h-3.5 text-[#fdba74]" />
                    {label}
                  </span>
                  <span className="tabular-nums text-white font-semibold">{count}</span>
                </div>
                <div className="mt-2 h-1.5 w-full rounded-full bg-[#3f2919] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#fb923c] to-[#fdba74] transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Live Viewers Table */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-[#6d778a] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search viewer, title, page, or device..."
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#332114] border border-[#4a311f] text-xs text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74]"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#332114] border border-[#4a311f] self-start">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'watching', label: 'Watching' },
                { id: 'signed-in', label: 'Signed in' },
                { id: 'guest', label: 'Guests' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilterMode(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  filterMode === opt.id
                    ? 'bg-[#fb923c] text-[#1f1308] font-semibold'
                    : 'text-[#8e98ad] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl bg-[#332114] border border-[#4a311f] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#291a0f] text-[#7c869a] border-b border-[#4a311f]">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Viewer</th>
                  <th className="py-2.5 px-4 font-medium">Watching / Page</th>
                  <th className="py-2.5 px-4 font-medium">Device</th>
                  <th className="py-2.5 px-4 font-medium text-right">Time On</th>
                  <th className="py-2.5 px-4 font-medium text-right">Last Seen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#4a311f]/60">
                {filteredViewers.map((viewer) => (
                  <tr key={viewer.id} className="hover:bg-[#3d2a1c]/50">
                    <td className="py-2.5 px-4">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-[11px] font-bold ${
                            viewer.isGuest
                              ? 'bg-[#291a0f] text-[#8e98ad] border border-[#4a311f]'
                              : 'bg-[#fb923c]/20 text-[#fdba74] border border-[#fb923c]/40'
                          }`}
                        >
                          {viewer.isGuest ? (
                            <Eye className="w-3.5 h-3.5" />
                          ) : (
                            <UserCheck className="w-3.5 h-3.5" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="font-semibold text-white truncate max-w-[180px]">
                            {viewer.displayName}
                          </p>
                          <p className="text-[11px] text-[#7c869a] truncate max-w-[200px]">
                            {viewer.isGuest ? 'Guest visitor' : viewer.userEmail || 'Member'}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-4">
                      {viewer.watchingTitle ? (
                        <div className="min-w-0">
                          <p className="font-medium text-[#fdba74] truncate max-w-[220px]">
                            {viewer.watchingTitle}
                          </p>
                          <p className="text-[10.5px] text-[#8e98ad] uppercase tracking-wider">
                            {viewer.watchingType || 'video'} · {formatPageLabel(viewer.page)}
                          </p>
                        </div>
                      ) : (
                        <span className="inline-flex items-center rounded-full bg-[#291a0f] border border-[#4a311f] px-2.5 py-0.5 text-[11px] text-[#b7c0d1]">
                          Browsing {formatPageLabel(viewer.page)}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-[#b7c0d1]">{viewer.device}</td>
                    <td className="py-2.5 px-4 text-right tabular-nums text-[#b7c0d1]">
                      {formatDurationActive(viewer.firstSeenMs, nowMs)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums text-[#34d399]">
                      {formatRelativeSeconds(viewer.lastSeenMs, nowMs)}
                    </td>
                  </tr>
                ))}
                {filteredViewers.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[#7c869a]">
                      {loading
                        ? 'Loading live viewers...'
                        : 'No viewers match the current filter right now.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Bottom Grid: Most Viewed Titles & Daily Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-4 rounded-xl bg-[#332114] border border-[#4a311f] space-y-3">
          <h3 className="text-sm font-semibold text-white">Most Viewed Titles</h3>
          {(stats?.topTitles ?? []).length === 0 ? (
            <p className="text-xs text-[#7c869a] py-6 text-center">
              Plays will appear here once viewers start watching titles or Live Tv channels.
            </p>
          ) : (
            <div className="space-y-2">
              {(stats?.topTitles ?? []).slice(0, 10).map((entry, idx) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-3 rounded-lg bg-[#291a0f] border border-[#4a311f] px-3 py-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-5 text-[11px] font-bold text-[#7c869a] tabular-nums shrink-0">
                      #{idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">{entry.title}</p>
                      <p className="text-[10px] uppercase tracking-wider text-[#7c869a]">
                        {entry.type}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-[#fb923c]/15 border border-[#fb923c]/35 px-2.5 py-0.5 text-[11px] font-bold text-[#fdba74] tabular-nums">
                    {entry.views} {entry.views === 1 ? 'view' : 'views'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-4 rounded-xl bg-[#332114] border border-[#4a311f] space-y-3">
          <h3 className="text-sm font-semibold text-white">Last 7 Days</h3>
          {(stats?.daily ?? []).length === 0 ? (
            <p className="text-xs text-[#7c869a] py-6 text-center">
              Daily viewer trends will appear as visitors browse the site.
            </p>
          ) : (
            <div className="space-y-2.5">
              {(stats?.daily ?? []).map((day) => {
                const viewerWidth = Math.round((day.uniqueSessions / maxDailyUnique) * 100);
                const playWidth = Math.round((day.titleViews / maxDailyUnique) * 100);
                return (
                  <div key={day.date} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#b7c0d1] font-medium">
                        {formatDayShort(day.date)}
                      </span>
                      <span className="text-[#7c869a] tabular-nums">
                        {day.uniqueSessions} viewers · {day.titleViews} plays
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="h-1.5 w-full rounded-full bg-[#291a0f] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#34d399]"
                          style={{ width: `${viewerWidth}%` }}
                        />
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#291a0f] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#fb923c]"
                          style={{ width: `${playWidth}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
              <div className="pt-1 flex items-center gap-4 text-[10px] text-[#7c869a]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#34d399]" />
                  Unique viewers
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#fb923c]" />
                  Title plays
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function useAdminViewerStats(enabled: boolean) {
  const [stats, setStats] = useState<AdminViewerStatsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const next = await fetchAdminViewerStats();
      setStats(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load viewer stats.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const id = window.setInterval(() => {
      void refresh();
    }, 15_000);
    return () => window.clearInterval(id);
  }, [enabled, refresh]);

  return { stats, loading, error, refresh };
}
