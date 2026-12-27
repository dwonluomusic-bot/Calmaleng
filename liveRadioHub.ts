import crypto from 'node:crypto';
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import type { Express, Request, Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  RadioBroadcastEngine,
  type RadioExternalStreamConfig,
  type RadioRelayStatus,
} from './radioBroadcastEngine';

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

interface PersistedRadioState {
  station: RadioStationConfig;
  schedule: RadioScheduleSlot[];
  chat: RadioChatMessage[];
  requests: RadioSongRequest[];
  currentTrackIndex: number;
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
  externalStream: RadioExternalStreamConfig;
  relayStatus: RadioRelayStatus;
}

export interface VerifiedRadioUser {
  uid: string;
  email: string;
  displayName: string;
}

export interface LiveRadioHubDeps {
  verifyAdminRequest: (req: Request) => Promise<VerifiedRadioUser | null>;
  verifyAdminToken: (idToken: string) => Promise<VerifiedRadioUser | null>;
  dataDir?: string;
}

const VALID_DAYS = new Set<RadioScheduleDay>(['daily', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
const VALID_UNITS = new Set<'FM' | 'AM' | 'WEB'>(['FM', 'AM', 'WEB']);
const VALID_REQ_STATUS = new Set<RadioSongRequestStatus>(['pending', 'played', 'dismissed']);
const MAX_PLAYLIST = 100;
const MAX_SCHEDULE = 40;
const MAX_CHAT = 80;
const MAX_REQUESTS = 100;
const DEFAULT_SAMPLE_RATE = 16000;
const DEFAULT_FALLBACK_TRACK_SECONDS = 240;
const CHAT_COOLDOWN_MS = 1800;
const REQUEST_COOLDOWN_MS = 4500;
const MAX_LISTENER_BUFFER_BYTES = 192 * 1024;
const MAX_ADMIN_BROADCAST_PAYLOAD = 256 * 1024;
const MAX_LISTENER_PAYLOAD = 8 * 1024;

const DEFAULT_STATION: RadioStationConfig = {
  name: 'Wanluo 100.6 FM',
  frequency: '100.6',
  unit: 'FM',
  tagline: 'Live voices, Ugandan hits, and nonstop music.',
  autoDjEnabled: true,
  playlist: [],
};

const DEFAULT_SCHEDULE: RadioScheduleSlot[] = [
  {
    id: 'slot-morning',
    title: 'Morning Drive',
    host: 'Wanluo Studio',
    day: 'daily',
    startTime: '06:00',
    endTime: '10:00',
    description: 'Fresh news, morning jams, and shoutouts across Uganda.',
  },
  {
    id: 'slot-midday',
    title: 'Midday Mix',
    host: 'Auto-DJ',
    day: 'daily',
    startTime: '10:00',
    endTime: '16:00',
    description: 'Nonstop Luo, Afrobeats, and classic throwbacks.',
  },
  {
    id: 'slot-evening',
    title: 'Evening Live Show',
    host: 'Wanluo Admin',
    day: 'daily',
    startTime: '18:00',
    endTime: '22:00',
    description: 'Call-ins, live listener chat, and your song requests on 100.6 FM.',
  },
];

function sanitizePlainText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sanitizeSafeAudioUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1000) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('169.254.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.')
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function sanitizeSafeCoverUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  return sanitizeSafeAudioUrl(raw) || undefined;
}

function sanitizeTrack(raw: unknown, fallbackIdx: number): RadioPlaylistTrack | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const url = sanitizeSafeAudioUrl(obj.url);
  if (!url) return null;
  const rawId = sanitizePlainText(obj.id, 96).replace(/[^a-zA-Z0-9_-]/g, '');
  const id = rawId || `trk-${crypto.createHash('sha1').update(`${url}:${fallbackIdx}`).digest('hex').slice(0, 12)}`;
  const title = sanitizePlainText(obj.title, 100) || 'Untitled Track';
  const artist = sanitizePlainText(obj.artist, 80) || 'Wanluo 100.6 FM';
  const durRaw = Number(obj.durationSeconds);
  const durationSeconds =
    Number.isFinite(durRaw) && durRaw >= 5 && durRaw <= 14400 ? Math.round(durRaw) : undefined;
  const coverUrl = sanitizeSafeCoverUrl(obj.coverUrl);
  return {
    id,
    title,
    artist,
    url,
    ...(durationSeconds ? { durationSeconds } : {}),
    ...(coverUrl ? { coverUrl } : {}),
  };
}

function sanitizeScheduleSlot(raw: unknown, fallbackIdx: number): RadioScheduleSlot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const title = sanitizePlainText(obj.title, 80);
  if (!title) return null;
  const startTime = sanitizePlainText(obj.startTime, 5);
  const endTime = sanitizePlainText(obj.endTime, 5);
  const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!timePattern.test(startTime) || !timePattern.test(endTime)) return null;
  const rawDay = sanitizePlainText(obj.day, 10).toLowerCase() as RadioScheduleDay;
  const day = VALID_DAYS.has(rawDay) ? rawDay : 'daily';
  const rawId = sanitizePlainText(obj.id, 96).replace(/[^a-zA-Z0-9_-]/g, '');
  return {
    id: rawId || `slot-${fallbackIdx}-${Date.now().toString(36)}`,
    title,
    host: sanitizePlainText(obj.host, 60) || 'Wanluo Studio',
    day,
    startTime,
    endTime,
    description: sanitizePlainText(obj.description, 200),
  };
}

function getClientIpKey(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim().slice(0, 64);
  }
  return (req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

function isValidWsOrigin(req: http.IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = req.headers.host;
  if (!host) return true;
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

export class LiveRadioHub {
  private readonly deps: LiveRadioHubDeps;
  private readonly stateFile: string;
  private station: RadioStationConfig;
  private schedule: RadioScheduleSlot[];
  private chat: RadioChatMessage[];
  private requests: RadioSongRequest[];
  private currentTrackIndex = 0;
  private trackStartedAtMs = Date.now();
  private liveShow: RadioLiveShow | null = null;
  private liveHostSocket: WebSocket | null = null;
  private liveHostUid: string | null = null;
  private listenerSockets = new Set<WebSocket>();
  private adminStudioSockets = new Set<WebSocket>();
  private lastChatByIp = new Map<string, number>();
  private lastRequestByIp = new Map<string, number>();
  private autoDjTimer: NodeJS.Timeout | null = null;
  private listenerWss: WebSocketServer | null = null;
  private broadcastWss: WebSocketServer | null = null;
  private persistTimer: NodeJS.Timeout | null = null;
  private readonly broadcastEngine: RadioBroadcastEngine;

  constructor(deps: LiveRadioHubDeps) {
    this.deps = deps;
    const baseDir =
      deps.dataDir ||
      (process.env.VERCEL ? path.join('/tmp', 'calmaleng-data') : path.resolve(process.cwd(), '.data'));
    this.stateFile = path.join(baseDir, 'radio-state.json');

    const loaded = this.loadPersistedState();
    this.station = loaded.station;
    this.schedule = loaded.schedule;
    this.chat = loaded.chat;
    this.requests = loaded.requests;
    this.currentTrackIndex =
      this.station.playlist.length > 0
        ? Math.min(Math.max(0, loaded.currentTrackIndex), this.station.playlist.length - 1)
        : 0;
    this.trackStartedAtMs = Date.now();

    this.broadcastEngine = new RadioBroadcastEngine({
      dataDir: baseDir,
      getStationMeta: () => {
        const ext = this.broadcastEngine.getExternalStreamConfig();
        return {
          name: this.station.name,
          frequency: this.station.frequency,
          unit: this.station.unit,
          tagline: this.station.tagline,
          genre: ext.genre,
          websiteUrl: ext.websiteUrl,
        };
      },
      getStreamTitle: () => {
        if (this.getMode() === 'live' && this.liveShow) {
          return `${this.station.name} - ${this.liveShow.title} (${this.liveShow.host})`;
        }
        const track = this.getCurrentTrack();
        if (this.getMode() === 'autodj' && track) {
          return `${track.artist} - ${track.title}`;
        }
        return `${this.station.name} (${this.station.frequency} ${this.station.unit})`;
      },
      getAutoDjTrackUrl: () => {
        if (this.getMode() !== 'autodj') return null;
        return this.getCurrentTrack()?.url || null;
      },
      isLiveMicActive: () => this.getMode() === 'live',
      onAutoDjTrackEnded: () => {
        if (this.getMode() === 'autodj') {
          this.advanceTrack();
        }
      },
      onStatusChange: (status) => {
        this.broadcastJsonToAdmins({ type: 'radio:relay', relayStatus: status });
        this.broadcastListenerCount();
      },
    });
  }

  private loadPersistedState(): PersistedRadioState {
    try {
      if (fs.existsSync(this.stateFile)) {
        const raw = JSON.parse(fs.readFileSync(this.stateFile, 'utf8')) as Partial<PersistedRadioState>;
        const rawStation = raw.station || ({} as Partial<RadioStationConfig>);
        const unit = VALID_UNITS.has(rawStation.unit as 'FM' | 'AM' | 'WEB')
          ? (rawStation.unit as 'FM' | 'AM' | 'WEB')
          : 'FM';
        const playlist = Array.isArray(rawStation.playlist)
          ? rawStation.playlist
              .slice(0, MAX_PLAYLIST)
              .map((t, i) => sanitizeTrack(t, i))
              .filter((t): t is RadioPlaylistTrack => Boolean(t))
          : [];
        const station: RadioStationConfig = {
          name: sanitizePlainText(rawStation.name, 80) || DEFAULT_STATION.name,
          frequency: sanitizePlainText(rawStation.frequency, 16) || DEFAULT_STATION.frequency,
          unit,
          tagline: sanitizePlainText(rawStation.tagline, 160) || DEFAULT_STATION.tagline,
          autoDjEnabled:
            typeof rawStation.autoDjEnabled === 'boolean'
              ? rawStation.autoDjEnabled
              : DEFAULT_STATION.autoDjEnabled,
          playlist,
        };
        const schedule = Array.isArray(raw.schedule)
          ? raw.schedule
              .slice(0, MAX_SCHEDULE)
              .map((s, i) => sanitizeScheduleSlot(s, i))
              .filter((s): s is RadioScheduleSlot => Boolean(s))
          : [...DEFAULT_SCHEDULE];
        const chat = Array.isArray(raw.chat)
          ? raw.chat
              .slice(-MAX_CHAT)
              .filter(
                (m): m is RadioChatMessage =>
                  Boolean(m && typeof m.id === 'string' && typeof m.senderName === 'string' && typeof m.message === 'string')
              )
              .map((m) => ({
                id: sanitizePlainText(m.id, 96),
                senderName: sanitizePlainText(m.senderName, 40) || 'Listener',
                message: sanitizePlainText(m.message, 280),
                ...(m.isHost ? { isHost: true } : {}),
                createdAtMs: Number.isFinite(Number(m.createdAtMs)) ? Number(m.createdAtMs) : Date.now(),
              }))
          : [];
        const requests = Array.isArray(raw.requests)
          ? raw.requests
              .slice(-MAX_REQUESTS)
              .filter(
                (r): r is RadioSongRequest =>
                  Boolean(r && typeof r.id === 'string' && typeof r.songTitle === 'string')
              )
              .map((r) => ({
                id: sanitizePlainText(r.id, 96),
                requesterName: sanitizePlainText(r.requesterName, 40) || 'Listener',
                songTitle: sanitizePlainText(r.songTitle, 120),
                artist: sanitizePlainText(r.artist, 80),
                note: sanitizePlainText(r.note, 200),
                status: VALID_REQ_STATUS.has(r.status) ? r.status : 'pending',
                createdAtMs: Number.isFinite(Number(r.createdAtMs)) ? Number(r.createdAtMs) : Date.now(),
              }))
          : [];
        return {
          station,
          schedule: schedule.length > 0 ? schedule : [...DEFAULT_SCHEDULE],
          chat,
          requests,
          currentTrackIndex: Number.isInteger(raw.currentTrackIndex) ? Number(raw.currentTrackIndex) : 0,
        };
      }
    } catch (err) {
      console.warn('[radio] Failed to read persisted radio state, using defaults:', err instanceof Error ? err.message : err);
    }
    return {
      station: { ...DEFAULT_STATION, playlist: [] },
      schedule: [...DEFAULT_SCHEDULE],
      chat: [],
      requests: [],
      currentTrackIndex: 0,
    };
  }

  private schedulePersist(): void {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.persistNow();
    }, 250);
  }

  private persistNow(): void {
    try {
      const dir = path.dirname(this.stateFile);
      fs.mkdirSync(dir, { recursive: true });
      const payload: PersistedRadioState = {
        station: this.station,
        schedule: this.schedule,
        chat: this.chat.slice(-MAX_CHAT),
        requests: this.requests.slice(-MAX_REQUESTS),
        currentTrackIndex: this.currentTrackIndex,
      };
      const tmp = `${this.stateFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
      fs.renameSync(tmp, this.stateFile);
    } catch (err) {
      console.warn('[radio] Persist failed:', err instanceof Error ? err.message : err);
    }
  }

  public getMode(): RadioBroadcastMode {
    if (this.liveShow && this.liveHostSocket && this.liveHostSocket.readyState === WebSocket.OPEN) {
      return 'live';
    }
    if (this.station.autoDjEnabled && this.station.playlist.length > 0) {
      return 'autodj';
    }
    return 'offline';
  }

  public getCurrentTrack(): RadioPlaylistTrack | null {
    if (this.station.playlist.length === 0) return null;
    const idx = ((this.currentTrackIndex % this.station.playlist.length) + this.station.playlist.length) % this.station.playlist.length;
    return this.station.playlist[idx] || null;
  }

  public getTotalListenerCount(): number {
    return this.listenerSockets.size + this.broadcastEngine.getRelayStatus().mp3ListenerCount;
  }

  public getPublicState(): PublicRadioState {
    const mode = this.getMode();
    return {
      station: this.station,
      mode,
      liveShow: mode === 'live' ? this.liveShow : null,
      currentTrack: mode === 'autodj' ? this.getCurrentTrack() : null,
      currentTrackIndex: this.currentTrackIndex,
      trackStartedAtMs: this.trackStartedAtMs,
      serverNowMs: Date.now(),
      listenerCount: this.getTotalListenerCount(),
      schedule: this.schedule,
      chat: this.chat.slice(-MAX_CHAT),
      externalStream: this.broadcastEngine.getExternalStreamConfig(),
      relayStatus: this.broadcastEngine.getRelayStatus(),
    };
  }

  private broadcastJsonToListeners(payload: Record<string, unknown>): void {
    const serialized = JSON.stringify(payload);
    for (const ws of this.listenerSockets) {
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(serialized);
        } catch {
          // Ignore send failures on closing sockets
        }
      }
    }
    for (const ws of this.adminStudioSockets) {
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(serialized);
        } catch {
          // Ignore send failures on closing sockets
        }
      }
    }
  }

  private broadcastJsonToAdmins(payload: Record<string, unknown>): void {
    const serialized = JSON.stringify(payload);
    for (const ws of this.adminStudioSockets) {
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(serialized);
        } catch {
          // Ignore send failures on closing sockets
        }
      }
    }
  }

  private broadcastState(): void {
    this.broadcastJsonToListeners({ type: 'radio:state', state: this.getPublicState() });
  }

  private broadcastListenerCount(): void {
    this.broadcastJsonToListeners({
      type: 'radio:listeners',
      listenerCount: this.getTotalListenerCount(),
    });
  }

  private relayLiveAudioChunk(chunk: Buffer): void {
    for (const ws of this.listenerSockets) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      if (ws.bufferedAmount > MAX_LISTENER_BUFFER_BYTES) continue;
      try {
        ws.send(chunk, { binary: true });
      } catch {
        // Ignore closing listener socket
      }
    }
  }

  private ensureAutoDjScheduler(): void {
    if (this.autoDjTimer) return;
    this.autoDjTimer = setInterval(() => {
      if (this.getMode() !== 'autodj') return;
      const track = this.getCurrentTrack();
      if (!track) return;
      const durationMs =
        (track.durationSeconds && track.durationSeconds >= 5
          ? track.durationSeconds
          : DEFAULT_FALLBACK_TRACK_SECONDS) * 1000;
      if (Date.now() - this.trackStartedAtMs >= durationMs) {
        this.advanceTrack();
      }
    }, 1000);
    if (typeof this.autoDjTimer.unref === 'function') {
      this.autoDjTimer.unref();
    }
  }

  private advanceTrack(targetIndex?: number): void {
    if (this.station.playlist.length === 0) {
      this.currentTrackIndex = 0;
      this.trackStartedAtMs = Date.now();
      this.broadcastState();
      return;
    }
    if (typeof targetIndex === 'number' && Number.isInteger(targetIndex)) {
      this.currentTrackIndex =
        ((targetIndex % this.station.playlist.length) + this.station.playlist.length) %
        this.station.playlist.length;
    } else {
      this.currentTrackIndex = (this.currentTrackIndex + 1) % this.station.playlist.length;
    }
    this.trackStartedAtMs = Date.now();
    this.schedulePersist();
    this.broadcastState();
    this.broadcastEngine.notifyTrackOrShowChanged();
  }

  private endLiveHostBroadcast(ws?: WebSocket): void {
    if (ws && this.liveHostSocket !== ws) return;
    this.liveHostSocket = null;
    this.liveHostUid = null;
    this.liveShow = null;
    this.trackStartedAtMs = Date.now();
    this.broadcastState();
    this.broadcastEngine.notifyLiveBroadcastStopped();
    this.broadcastEngine.notifyTrackOrShowChanged();
  }

  public attachWebSocketServer(httpServer: http.Server): void {
    if (this.listenerWss || this.broadcastWss) return;

    this.listenerWss = new WebSocketServer({
      noServer: true,
      maxPayload: MAX_LISTENER_PAYLOAD,
    });
    this.broadcastWss = new WebSocketServer({
      noServer: true,
      maxPayload: MAX_ADMIN_BROADCAST_PAYLOAD,
    });

    this.listenerWss.on('connection', (ws) => {
      this.listenerSockets.add(ws);
      ws.send(JSON.stringify({ type: 'radio:state', state: this.getPublicState() }));
      this.broadcastListenerCount();

      ws.on('message', (data, isBinary) => {
        if (isBinary) return;
        try {
          const msg = JSON.parse(data.toString('utf8')) as { type?: string };
          if (msg.type === 'ping') {
            ws.send(JSON.stringify({ type: 'pong', serverNowMs: Date.now() }));
          } else if (msg.type === 'sync') {
            ws.send(JSON.stringify({ type: 'radio:state', state: this.getPublicState() }));
          }
        } catch {
          // Ignore malformed listener control frames
        }
      });

      const cleanup = () => {
        if (this.listenerSockets.delete(ws)) {
          this.broadcastListenerCount();
        }
      };
      ws.on('close', cleanup);
      ws.on('error', cleanup);
    });

    this.broadcastWss.on('connection', (ws) => {
      let authedUser: VerifiedRadioUser | null = null;
      let authTimeout: NodeJS.Timeout | null = setTimeout(() => {
        if (!authedUser && ws.readyState === WebSocket.OPEN) {
          ws.close(4001, 'Authentication required');
        }
      }, 6000);

      ws.on('message', (data, isBinary) => {
        if (isBinary) {
          if (!authedUser || this.liveHostSocket !== ws) return;
          if (this.liveShow?.hostMuted) return;
          const chunk = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
          if (chunk.length > 0 && chunk.length <= MAX_ADMIN_BROADCAST_PAYLOAD) {
            this.relayLiveAudioChunk(chunk);
            this.broadcastEngine.pushLiveMicPcm(
              chunk,
              this.liveShow?.sampleRate || DEFAULT_SAMPLE_RATE
            );
          }
          return;
        }

        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(data.toString('utf8')) as Record<string, unknown>;
        } catch {
          return;
        }

        if (msg.type === 'auth' && !authedUser) {
          const token = typeof msg.idToken === 'string' ? msg.idToken.trim() : '';
          void this.deps.verifyAdminToken(token).then((user) => {
            if (authTimeout) {
              clearTimeout(authTimeout);
              authTimeout = null;
            }
            if (!user) {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'auth:error', error: 'Admin access required to broadcast.' }));
                ws.close(4003, 'Forbidden');
              }
              return;
            }
            if (ws.readyState !== WebSocket.OPEN) return;
            authedUser = user;
            this.adminStudioSockets.add(ws);
            ws.send(
              JSON.stringify({
                type: 'auth:ok',
                user: { uid: user.uid, displayName: user.displayName },
                state: this.getPublicState(),
                requests: this.requests,
              })
            );
          });
          return;
        }

        if (!authedUser) return;

        if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', serverNowMs: Date.now() }));
          return;
        }

        if (msg.type === 'broadcast:start') {
          const title = sanitizePlainText(msg.title, 80) || `${this.station.frequency} ${this.station.unit} Live Show`;
          const host = sanitizePlainText(msg.host, 60) || authedUser.displayName || 'Admin Host';
          const rawRate = Number(msg.sampleRate);
          const sampleRate =
            Number.isFinite(rawRate) && rawRate >= 8000 && rawRate <= 48000
              ? Math.round(rawRate)
              : DEFAULT_SAMPLE_RATE;

          if (this.liveHostSocket && this.liveHostSocket !== ws) {
            try {
              this.liveHostSocket.send(
                JSON.stringify({ type: 'broadcast:replaced', message: 'Another admin started a live broadcast.' })
              );
              this.liveHostSocket.close(4009, 'Replaced by another host');
            } catch {
              // Ignore
            }
          }
          this.liveHostSocket = ws;
          this.liveHostUid = authedUser.uid;
          this.liveShow = {
            title,
            host,
            startedAtMs: Date.now(),
            hostMuted: Boolean(msg.muted),
            sampleRate,
          };
          this.broadcastState();
          this.broadcastEngine.notifyLiveBroadcastStarted();
          this.broadcastEngine.notifyTrackOrShowChanged();
          return;
        }

        if (msg.type === 'broadcast:update' && this.liveHostSocket === ws && this.liveShow) {
          if (typeof msg.title === 'string') {
            this.liveShow.title = sanitizePlainText(msg.title, 80) || this.liveShow.title;
          }
          if (typeof msg.host === 'string') {
            this.liveShow.host = sanitizePlainText(msg.host, 60) || this.liveShow.host;
          }
          if (typeof msg.muted === 'boolean') {
            this.liveShow.hostMuted = msg.muted;
          }
          this.broadcastState();
          this.broadcastEngine.notifyTrackOrShowChanged();
          return;
        }

        if (msg.type === 'broadcast:stop' && this.liveHostSocket === ws) {
          this.endLiveHostBroadcast(ws);
        }
      });

      const cleanup = () => {
        if (authTimeout) {
          clearTimeout(authTimeout);
          authTimeout = null;
        }
        this.adminStudioSockets.delete(ws);
        if (this.liveHostSocket === ws) {
          this.endLiveHostBroadcast(ws);
        }
      };
      ws.on('close', cleanup);
      ws.on('error', cleanup);
    });

    httpServer.on('upgrade', (req, socket, head) => {
      let pathname = '';
      try {
        pathname = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`).pathname;
      } catch {
        return;
      }
      if (pathname !== '/ws/radio' && pathname !== '/ws/radio-broadcast') {
        return;
      }
      if (!isValidWsOrigin(req)) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
      const target = pathname === '/ws/radio' ? this.listenerWss : this.broadcastWss;
      if (!target) {
        socket.destroy();
        return;
      }
      target.handleUpgrade(req, socket, head, (ws) => {
        target.emit('connection', ws, req);
      });
    });

    this.ensureAutoDjScheduler();
  }

  private resolvePreferredPublicStreamUrl(req: Request): string {
    const configured = this.broadcastEngine.getExternalStreamConfig().publicStreamUrl;
    if (configured) return configured;
    const proto =
      String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim() === 'https'
        ? 'https'
        : 'http';
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000')
      .split(',')[0]
      .trim()
      .replace(/[^a-zA-Z0-9.:[\]-]/g, '');
    return `${proto}://${host}/radio/stream.mp3`;
  }

  public registerRoutes(app: Express): void {
    // Direct public MP3 broadcast feed (VLC, car radios, smart speakers, FM transmitter STL)
    app.get('/radio/stream.mp3', (req: Request, res: Response) => {
      this.broadcastEngine.handleMp3StreamRequest(req, res);
    });

    app.get('/radio/listen.m3u', (req: Request, res: Response) => {
      const streamUrl = this.resolvePreferredPublicStreamUrl(req);
      const body = `#EXTM3U\r\n#EXTINF:-1,${this.station.name} (${this.station.frequency} ${this.station.unit})\r\n${streamUrl}\r\n`;
      res.setHeader('Content-Type', 'audio/x-mpegurl; charset=utf-8');
      res.setHeader('Content-Disposition', 'inline; filename="wanluo-100-6-fm.m3u"');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'no-store');
      res.send(body);
    });

    app.get('/radio/listen.pls', (req: Request, res: Response) => {
      const streamUrl = this.resolvePreferredPublicStreamUrl(req);
      const body = [
        '[playlist]',
        `File1=${streamUrl}`,
        `Title1=${this.station.name} (${this.station.frequency} ${this.station.unit})`,
        'Length1=-1',
        'NumberOfEntries=1',
        'Version=2',
        '',
      ].join('\r\n');
      res.setHeader('Content-Type', 'audio/x-scpls; charset=utf-8');
      res.setHeader('Content-Disposition', 'inline; filename="wanluo-100-6-fm.pls"');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'no-store');
      res.send(body);
    });

    app.get('/api/radio/state', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.json(this.getPublicState());
    });

    app.post('/api/radio/chat', async (req: Request, res: Response) => {
      const ipKey = getClientIpKey(req);
      const now = Date.now();
      const prev = this.lastChatByIp.get(ipKey) || 0;
      if (now - prev < CHAT_COOLDOWN_MS) {
        res.status(429).json({ error: 'Please wait a moment before sending another message.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const message = sanitizePlainText(body.message, 280);
      if (!message) {
        res.status(400).json({ error: 'Enter a message to post.' });
        return;
      }
      const adminUser = await this.deps.verifyAdminRequest(req).catch(() => null);
      const senderName =
        sanitizePlainText(body.senderName, 40) || adminUser?.displayName || 'Listener';

      const entry: RadioChatMessage = {
        id: `msg-${crypto.randomUUID()}`,
        senderName,
        message,
        ...(adminUser ? { isHost: true } : {}),
        createdAtMs: now,
      };
      this.lastChatByIp.set(ipKey, now);
      this.chat = [...this.chat, entry].slice(-MAX_CHAT);
      this.schedulePersist();
      this.broadcastJsonToListeners({ type: 'radio:chat', message: entry });
      res.status(201).json({ message: entry });
    });

    app.post('/api/radio/requests', (req: Request, res: Response) => {
      const ipKey = getClientIpKey(req);
      const now = Date.now();
      const prev = this.lastRequestByIp.get(ipKey) || 0;
      if (now - prev < REQUEST_COOLDOWN_MS) {
        res.status(429).json({ error: 'Please wait a few seconds before sending another song request.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const songTitle = sanitizePlainText(body.songTitle, 120);
      if (!songTitle) {
        res.status(400).json({ error: 'Enter the song title you want to request.' });
        return;
      }
      const entry: RadioSongRequest = {
        id: `req-${crypto.randomUUID()}`,
        requesterName: sanitizePlainText(body.requesterName, 40) || 'Listener',
        songTitle,
        artist: sanitizePlainText(body.artist, 80),
        note: sanitizePlainText(body.note, 200),
        status: 'pending',
        createdAtMs: now,
      };
      this.lastRequestByIp.set(ipKey, now);
      this.requests = [...this.requests, entry].slice(-MAX_REQUESTS);
      this.schedulePersist();
      this.broadcastJsonToAdmins({ type: 'radio:request', request: entry });
      res.status(201).json({ request: { id: entry.id, songTitle: entry.songTitle, status: entry.status } });
    });

    app.post('/api/radio/track-ended', (req: Request, res: Response) => {
      if (this.getMode() !== 'autodj') {
        res.json({ state: this.getPublicState() });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const trackId = sanitizePlainText(body.trackId, 96);
      const current = this.getCurrentTrack();
      if (current && trackId === current.id && Date.now() - this.trackStartedAtMs >= 15000) {
        this.advanceTrack();
      }
      res.json({ state: this.getPublicState() });
    });

    app.get('/api/admin/radio/requests', async (req: Request, res: Response) => {
      const admin = await this.deps.verifyAdminRequest(req);
      if (!admin) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json({ requests: [...this.requests].sort((a, b) => b.createdAtMs - a.createdAtMs) });
    });

    app.patch('/api/admin/radio/requests/:id', async (req: Request, res: Response) => {
      const admin = await this.deps.verifyAdminRequest(req);
      if (!admin) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }
      const id = sanitizePlainText(req.params.id, 96);
      const status = sanitizePlainText((req.body as Record<string, unknown>)?.status, 16) as RadioSongRequestStatus;
      if (!VALID_REQ_STATUS.has(status)) {
        res.status(400).json({ error: 'Invalid request status.' });
        return;
      }
      const target = this.requests.find((r) => r.id === id);
      if (!target) {
        res.status(404).json({ error: 'Song request not found.' });
        return;
      }
      target.status = status;
      this.schedulePersist();
      this.broadcastJsonToAdmins({ type: 'radio:request:updated', request: target });
      res.json({ request: target });
    });

    app.delete('/api/admin/radio/requests/:id', async (req: Request, res: Response) => {
      const admin = await this.deps.verifyAdminRequest(req);
      if (!admin) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }
      const id = sanitizePlainText(req.params.id, 96);
      const next = this.requests.filter((r) => r.id !== id);
      if (next.length === this.requests.length) {
        res.status(404).json({ error: 'Song request not found.' });
        return;
      }
      this.requests = next;
      this.schedulePersist();
      this.broadcastJsonToAdmins({ type: 'radio:request:deleted', id });
      res.json({ ok: true });
    });

    app.delete('/api/admin/radio/chat/:id', async (req: Request, res: Response) => {
      const admin = await this.deps.verifyAdminRequest(req);
      if (!admin) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }
      const id = sanitizePlainText(req.params.id, 96);
      const next = this.chat.filter((m) => m.id !== id);
      if (next.length === this.chat.length) {
        res.status(404).json({ error: 'Message not found.' });
        return;
      }
      this.chat = next;
      this.schedulePersist();
      this.broadcastJsonToListeners({ type: 'radio:chat:deleted', id });
      res.json({ ok: true });
    });

    app.put('/api/admin/radio/config', async (req: Request, res: Response) => {
      const admin = await this.deps.verifyAdminRequest(req);
      if (!admin) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const unitRaw = sanitizePlainText(body.unit, 4).toUpperCase();
      const unit = VALID_UNITS.has(unitRaw as 'FM' | 'AM' | 'WEB')
        ? (unitRaw as 'FM' | 'AM' | 'WEB')
        : this.station.unit;
      const prevTrackId = this.getCurrentTrack()?.id;
      const playlist = Array.isArray(body.playlist)
        ? body.playlist
            .slice(0, MAX_PLAYLIST)
            .map((t, i) => sanitizeTrack(t, i))
            .filter((t): t is RadioPlaylistTrack => Boolean(t))
        : this.station.playlist;

      this.station = {
        name: sanitizePlainText(body.name, 80) || this.station.name || 'Wanluo 100.6 FM',
        frequency: sanitizePlainText(body.frequency, 16) || this.station.frequency || '100.6',
        unit,
        tagline:
          typeof body.tagline === 'string'
            ? sanitizePlainText(body.tagline, 160)
            : this.station.tagline,
        autoDjEnabled:
          typeof body.autoDjEnabled === 'boolean'
            ? body.autoDjEnabled
            : this.station.autoDjEnabled,
        playlist,
      };
      if (playlist.length === 0) {
        this.currentTrackIndex = 0;
        this.trackStartedAtMs = Date.now();
      } else {
        const preservedIdx = prevTrackId ? playlist.findIndex((t) => t.id === prevTrackId) : -1;
        if (preservedIdx >= 0) {
          this.currentTrackIndex = preservedIdx;
        } else {
          this.currentTrackIndex = 0;
          this.trackStartedAtMs = Date.now();
        }
      }
      this.persistNow();
      this.broadcastState();
      this.broadcastEngine.notifyTrackOrShowChanged();
      res.json({ state: this.getPublicState() });
    });

    app.put('/api/admin/radio/schedule', async (req: Request, res: Response) => {
      const admin = await this.deps.verifyAdminRequest(req);
      if (!admin) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      if (!Array.isArray(body.schedule)) {
        res.status(400).json({ error: 'Schedule list is required.' });
        return;
      }
      this.schedule = body.schedule
        .slice(0, MAX_SCHEDULE)
        .map((s, i) => sanitizeScheduleSlot(s, i))
        .filter((s): s is RadioScheduleSlot => Boolean(s));
      this.persistNow();
      this.broadcastState();
      res.json({ state: this.getPublicState() });
    });

    app.post('/api/admin/radio/autodj/skip', async (req: Request, res: Response) => {
      const admin = await this.deps.verifyAdminRequest(req);
      if (!admin) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }
      const rawIdx = (req.body as Record<string, unknown>)?.index;
      if (typeof rawIdx === 'number' && Number.isInteger(rawIdx)) {
        this.advanceTrack(rawIdx);
      } else {
        this.advanceTrack();
      }
      res.json({ state: this.getPublicState() });
    });

    app.get('/api/admin/radio/relay', async (req: Request, res: Response) => {
      const admin = await this.deps.verifyAdminRequest(req);
      if (!admin) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        relay: this.broadcastEngine.getRelayAdminView(),
        externalStream: this.broadcastEngine.getExternalStreamConfig(),
        status: this.broadcastEngine.getRelayStatus(),
      });
    });

    app.put('/api/admin/radio/relay', async (req: Request, res: Response) => {
      const admin = await this.deps.verifyAdminRequest(req);
      if (!admin) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      try {
        const externalPatch =
          body.externalStream && typeof body.externalStream === 'object'
            ? (body.externalStream as Partial<RadioExternalStreamConfig>)
            : null;
        if (externalPatch) {
          this.broadcastEngine.updateExternalStreamConfig(externalPatch);
        }
        const relayPatch =
          body.relay && typeof body.relay === 'object'
            ? (body.relay as Record<string, unknown>)
            : body;
        const relay = this.broadcastEngine.updateRelaySettings(relayPatch);
        this.broadcastState();
        res.json({
          relay,
          externalStream: this.broadcastEngine.getExternalStreamConfig(),
          status: this.broadcastEngine.getRelayStatus(),
          state: this.getPublicState(),
        });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to update relay settings.',
        });
      }
    });

    app.post('/api/admin/radio/relay/test', async (req: Request, res: Response) => {
      const admin = await this.deps.verifyAdminRequest(req);
      if (!admin) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }
      const result = await this.broadcastEngine.testRelayConnection();
      res.json(result);
    });

    app.post('/api/admin/radio/relay/connect', async (req: Request, res: Response) => {
      const admin = await this.deps.verifyAdminRequest(req);
      if (!admin) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }
      const status = await this.broadcastEngine.connectRelay();
      this.broadcastState();
      res.json({ status, state: this.getPublicState() });
    });

    app.post('/api/admin/radio/relay/disconnect', async (req: Request, res: Response) => {
      const admin = await this.deps.verifyAdminRequest(req);
      if (!admin) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }
      const status = this.broadcastEngine.disconnectRelay();
      this.broadcastState();
      res.json({ status, state: this.getPublicState() });
    });
  }
}
