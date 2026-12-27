import { auth } from '../firebase';

export type RadioBroadcastMode = 'live' | 'autodj' | 'offline';
export type RadioScheduleDay = 'daily' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type RadioSongRequestStatus = 'pending' | 'played' | 'dismissed';

export interface RadioPlaylistTrack {
  id: string;
  title: string;
  artist: string;
  url: string;
  durationSeconds?: number;
  coverUrl?: string;
}

export interface RadioScheduleSlot {
  id: string;
  title: string;
  host: string;
  day: RadioScheduleDay;
  startTime: string;
  endTime: string;
  description: string;
}

export interface RadioChatMessage {
  id: string;
  senderName: string;
  message: string;
  isHost?: boolean;
  createdAtMs: number;
}

export interface RadioSongRequest {
  id: string;
  requesterName: string;
  songTitle: string;
  artist: string;
  note: string;
  status: RadioSongRequestStatus;
  createdAtMs: number;
}

export interface RadioLiveShow {
  title: string;
  host: string;
  startedAtMs: number;
  hostMuted: boolean;
  sampleRate: number;
}

export interface RadioStationConfig {
  name: string;
  frequency: string;
  unit: 'FM' | 'AM' | 'WEB';
  tagline: string;
  autoDjEnabled: boolean;
  playlist: RadioPlaylistTrack[];
}

export type RadioRelayPreset = 'zeno' | 'icecast' | 'shoutcast' | 'custom';
export type RadioRelayProtocol = 'icecast-put' | 'icecast-source' | 'shoutcast';
export type RadioRelayConnectionState = 'disconnected' | 'connecting' | 'live' | 'error';

export interface RadioExternalStreamConfig {
  publicStreamUrl: string;
  genre: string;
  bitrateKbps: 64 | 96 | 128 | 192;
  websiteUrl: string;
  showShareLinks: boolean;
}

export interface RadioRelayStatus {
  state: RadioRelayConnectionState;
  preset: RadioRelayPreset;
  enabled: boolean;
  connectedSinceMs: number | null;
  bytesSent: number;
  reconnectAttempts: number;
  lastError: string | null;
  encoderActive: boolean;
  mp3ListenerCount: number;
  bitrateKbps: number;
}

export interface RadioRelayAdminView {
  preset: RadioRelayPreset;
  protocol: RadioRelayProtocol;
  useTls: boolean;
  host: string;
  port: number;
  mount: string;
  username: string;
  publicStreamUrl: string;
  autoConnect: boolean;
  enabled: boolean;
  hasPassword: boolean;
  envPasswordOverride: boolean;
}

export interface PublicRadioState {
  station: RadioStationConfig;
  mode: RadioBroadcastMode;
  liveShow: RadioLiveShow | null;
  currentTrack: RadioPlaylistTrack | null;
  currentTrackIndex: number;
  trackStartedAtMs: number;
  serverNowMs: number;
  listenerCount: number;
  schedule: RadioScheduleSlot[];
  chat: RadioChatMessage[];
  externalStream?: RadioExternalStreamConfig;
  relayStatus?: RadioRelayStatus;
}

export const RADIO_DAY_LABELS: Record<RadioScheduleDay, string> = {
  daily: 'Every Day',
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
};

export const DEFAULT_RADIO_STATE: PublicRadioState = {
  station: {
    name: 'Wanluo 100.6 FM',
    frequency: '100.6',
    unit: 'FM',
    tagline: 'Live voices, Ugandan hits, and nonstop music.',
    autoDjEnabled: true,
    playlist: [],
  },
  mode: 'offline',
  liveShow: null,
  currentTrack: null,
  currentTrackIndex: 0,
  trackStartedAtMs: 0,
  serverNowMs: Date.now(),
  listenerCount: 0,
  schedule: [],
  chat: [],
  externalStream: {
    publicStreamUrl: '',
    genre: 'African / Community',
    bitrateKbps: 128,
    websiteUrl: '',
    showShareLinks: true,
  },
  relayStatus: {
    state: 'disconnected',
    preset: 'zeno',
    enabled: false,
    connectedSinceMs: null,
    bytesSent: 0,
    reconnectAttempts: 0,
    lastError: null,
    encoderActive: false,
    mp3ListenerCount: 0,
    bitrateKbps: 128,
  },
};

export function getRadioWsUrl(path: '/ws/radio' | '/ws/radio-broadcast'): string {
  if (typeof window === 'undefined') return '';
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${path}`;
}

export function getRadioPublicUrls(externalStreamUrl?: string) {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const directMp3Url = `${origin}/radio/stream.mp3`;
  const primaryStreamUrl =
    externalStreamUrl && /^https?:\/\//i.test(externalStreamUrl.trim())
      ? externalStreamUrl.trim()
      : directMp3Url;
  const standaloneUrl = `${origin}/listen`;
  const embedUrl = `${origin}/embed/radio`;
  const m3uUrl = `${origin}/radio/listen.m3u`;
  const plsUrl = `${origin}/radio/listen.pls`;
  const embedCode = `<iframe src="${embedUrl}" title="Wanluo 100.6 FM Live Radio" width="100%" height="148" style="border:0;border-radius:16px;overflow:hidden;" allow="autoplay"></iframe>`;
  return {
    directMp3Url,
    primaryStreamUrl,
    standaloneUrl,
    embedUrl,
    m3uUrl,
    plsUrl,
    embedCode,
  };
}

async function getAdminAuthHeaders(forceRefresh = false): Promise<Record<string, string>> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in as an admin to manage Wanluo 100.6 FM.');
  const token = await user.getIdToken(forceRefresh);
  return {
    Authorization: `Bearer ${token}`,
    'X-Firebase-Id-Token': token,
    'Content-Type': 'application/json',
  };
}

async function adminRadioFetch(url: string, init: RequestInit): Promise<Response> {
  const firstHeaders = await getAdminAuthHeaders(false);
  const first = await fetch(url, { ...init, headers: { ...firstHeaders, ...(init.headers || {}) } });
  if (first.status !== 401) return first;
  const retryHeaders = await getAdminAuthHeaders(true);
  return fetch(url, { ...init, headers: { ...retryHeaders, ...(init.headers || {}) } });
}

async function readJsonOrThrow<T>(res: Response, fallbackMsg: string): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || fallbackMsg);
  }
  return data;
}

export async function fetchRadioState(): Promise<PublicRadioState> {
  const res = await fetch('/api/radio/state', { cache: 'no-store' });
  return readJsonOrThrow<PublicRadioState>(res, 'Unable to load radio station status.');
}

export async function postRadioChatMessage(input: {
  senderName: string;
  message: string;
}): Promise<RadioChatMessage> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    await auth.authStateReady();
    if (auth.currentUser) {
      const token = await auth.currentUser.getIdToken(false);
      headers.Authorization = `Bearer ${token}`;
      headers['X-Firebase-Id-Token'] = token;
    }
  } catch {
    // Guest message is allowed without auth
  }
  const res = await fetch('/api/radio/chat', {
    method: 'POST',
    headers,
    body: JSON.stringify(input),
  });
  const data = await readJsonOrThrow<{ message: RadioChatMessage }>(
    res,
    'Unable to send your message.'
  );
  return data.message;
}

export async function submitRadioSongRequest(input: {
  requesterName: string;
  songTitle: string;
  artist?: string;
  note?: string;
}): Promise<{ id: string; songTitle: string; status: RadioSongRequestStatus }> {
  const res = await fetch('/api/radio/requests', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await readJsonOrThrow<{
    request: { id: string; songTitle: string; status: RadioSongRequestStatus };
  }>(res, 'Unable to send your song request.');
  return data.request;
}

export async function notifyRadioTrackEnded(trackId: string): Promise<PublicRadioState> {
  const res = await fetch('/api/radio/track-ended', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trackId }),
  });
  const data = await readJsonOrThrow<{ state: PublicRadioState }>(
    res,
    'Unable to advance Auto-DJ track.'
  );
  return data.state;
}

export async function fetchAdminRadioRequests(): Promise<RadioSongRequest[]> {
  const res = await adminRadioFetch('/api/admin/radio/requests', { method: 'GET', cache: 'no-store' });
  const data = await readJsonOrThrow<{ requests: RadioSongRequest[] }>(
    res,
    'Unable to load song requests.'
  );
  return data.requests || [];
}

export async function updateAdminRadioRequestStatus(
  id: string,
  status: RadioSongRequestStatus
): Promise<RadioSongRequest> {
  const res = await adminRadioFetch(`/api/admin/radio/requests/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
  const data = await readJsonOrThrow<{ request: RadioSongRequest }>(
    res,
    'Unable to update song request.'
  );
  return data.request;
}

export async function deleteAdminRadioRequest(id: string): Promise<void> {
  const res = await adminRadioFetch(`/api/admin/radio/requests/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  await readJsonOrThrow<{ ok: boolean }>(res, 'Unable to delete song request.');
}

export async function deleteAdminRadioChatMessage(id: string): Promise<void> {
  const res = await adminRadioFetch(`/api/admin/radio/chat/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  await readJsonOrThrow<{ ok: boolean }>(res, 'Unable to remove message.');
}

export async function saveAdminRadioConfig(
  config: Partial<RadioStationConfig>
): Promise<PublicRadioState> {
  const res = await adminRadioFetch('/api/admin/radio/config', {
    method: 'PUT',
    body: JSON.stringify(config),
  });
  const data = await readJsonOrThrow<{ state: PublicRadioState }>(
    res,
    'Unable to save radio station settings.'
  );
  return data.state;
}

export async function saveAdminRadioSchedule(
  schedule: RadioScheduleSlot[]
): Promise<PublicRadioState> {
  const res = await adminRadioFetch('/api/admin/radio/schedule', {
    method: 'PUT',
    body: JSON.stringify({ schedule }),
  });
  const data = await readJsonOrThrow<{ state: PublicRadioState }>(
    res,
    'Unable to save show schedule.'
  );
  return data.state;
}

export async function skipAdminAutoDjTrack(index?: number): Promise<PublicRadioState> {
  const res = await adminRadioFetch('/api/admin/radio/autodj/skip', {
    method: 'POST',
    body: JSON.stringify(typeof index === 'number' ? { index } : {}),
  });
  const data = await readJsonOrThrow<{ state: PublicRadioState }>(
    res,
    'Unable to skip track.'
  );
  return data.state;
}

export async function fetchAdminRadioRelay(): Promise<{
  relay: RadioRelayAdminView;
  externalStream: RadioExternalStreamConfig;
  status: RadioRelayStatus;
}> {
  const res = await adminRadioFetch('/api/admin/radio/relay', { method: 'GET', cache: 'no-store' });
  return readJsonOrThrow(res, 'Unable to load external relay settings.');
}

export async function saveAdminRadioRelay(payload: {
  relay: Partial<RadioRelayAdminView> & { password?: string; clearPassword?: boolean };
  externalStream: Partial<RadioExternalStreamConfig>;
}): Promise<{
  relay: RadioRelayAdminView;
  externalStream: RadioExternalStreamConfig;
  status: RadioRelayStatus;
  state: PublicRadioState;
}> {
  const res = await adminRadioFetch('/api/admin/radio/relay', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  return readJsonOrThrow(res, 'Unable to save external relay settings.');
}

export async function testAdminRadioRelay(): Promise<{ ok: boolean; message: string }> {
  const res = await adminRadioFetch('/api/admin/radio/relay/test', {
    method: 'POST',
    body: JSON.stringify({}),
  });
  return readJsonOrThrow(res, 'Unable to test streaming server connection.');
}

export async function connectAdminRadioRelay(): Promise<{
  status: RadioRelayStatus;
  state: PublicRadioState;
}> {
  const res = await adminRadioFetch('/api/admin/radio/relay/connect', {
    method: 'POST',
    body: JSON.stringify({}),
  });
  return readJsonOrThrow(res, 'Unable to connect external relay.');
}

export async function disconnectAdminRadioRelay(): Promise<{
  status: RadioRelayStatus;
  state: PublicRadioState;
}> {
  const res = await adminRadioFetch('/api/admin/radio/relay/disconnect', {
    method: 'POST',
    body: JSON.stringify({}),
  });
  return readJsonOrThrow(res, 'Unable to disconnect external relay.');
}

export function isScheduleSlotActiveNow(slot: RadioScheduleSlot, now = new Date()): boolean {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Kampala',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const weekday = (parts.find((p) => p.type === 'weekday')?.value || '').toLowerCase().slice(0, 3);
    const hour = Number(parts.find((p) => p.type === 'hour')?.value || '0');
    const minute = Number(parts.find((p) => p.type === 'minute')?.value || '0');
    if (slot.day !== 'daily' && slot.day !== weekday) return false;

    const currentMins = hour * 60 + minute;
    const [sh, sm] = slot.startTime.split(':').map(Number);
    const [eh, em] = slot.endTime.split(':').map(Number);
    const startMins = sh * 60 + sm;
    const endMins = eh * 60 + em;
    if (startMins <= endMins) {
      return currentMins >= startMins && currentMins < endMins;
    }
    return currentMins >= startMins || currentMins < endMins;
  } catch {
    return false;
  }
}
