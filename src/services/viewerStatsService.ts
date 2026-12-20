import { auth } from '../firebase';

export interface ActiveViewerEntry {
  id: string;
  displayName: string;
  userEmail?: string;
  isGuest: boolean;
  page: string;
  watchingId?: string;
  watchingTitle?: string;
  watchingType?: string;
  device: 'Mobile' | 'Tablet' | 'Desktop';
  firstSeenMs: number;
  lastSeenMs: number;
}

export interface TopViewedTitleEntry {
  id: string;
  title: string;
  type: string;
  views: number;
  lastViewedMs: number;
}

export interface DailyViewerStatEntry {
  date: string;
  uniqueSessions: number;
  titleViews: number;
}

export interface AdminViewerStatsResponse {
  liveCount: number;
  liveSignedInCount: number;
  liveGuestCount: number;
  liveWatchingCount: number;
  todayUniqueViewers: number;
  todayTitleViews: number;
  totalUniqueViewers: number;
  totalTitleViews: number;
  deviceBreakdown: {
    mobile: number;
    tablet: number;
    desktop: number;
  };
  activeViewers: ActiveViewerEntry[];
  topTitles: TopViewedTitleEntry[];
  daily: DailyViewerStatEntry[];
  updatedAtMs: number;
}

export async function fetchAdminViewerStats(): Promise<AdminViewerStatsResponse> {
  const user = auth.currentUser;
  if (!user || user.isAnonymous) {
    throw new Error('Admin sign-in is required to load viewer statistics.');
  }
  const idToken = await user.getIdToken();
  const res = await fetch('/api/admin/viewers', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as Partial<AdminViewerStatsResponse> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Unable to load viewer statistics.');
  }
  return {
    liveCount: Number(data.liveCount ?? 0),
    liveSignedInCount: Number(data.liveSignedInCount ?? 0),
    liveGuestCount: Number(data.liveGuestCount ?? 0),
    liveWatchingCount: Number(data.liveWatchingCount ?? 0),
    todayUniqueViewers: Number(data.todayUniqueViewers ?? 0),
    todayTitleViews: Number(data.todayTitleViews ?? 0),
    totalUniqueViewers: Number(data.totalUniqueViewers ?? 0),
    totalTitleViews: Number(data.totalTitleViews ?? 0),
    deviceBreakdown: {
      mobile: Number(data.deviceBreakdown?.mobile ?? 0),
      tablet: Number(data.deviceBreakdown?.tablet ?? 0),
      desktop: Number(data.deviceBreakdown?.desktop ?? 0),
    },
    activeViewers: Array.isArray(data.activeViewers) ? data.activeViewers : [],
    topTitles: Array.isArray(data.topTitles) ? data.topTitles : [],
    daily: Array.isArray(data.daily) ? data.daily : [],
    updatedAtMs: Number(data.updatedAtMs ?? Date.now()),
  };
}
