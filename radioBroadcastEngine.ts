import {
  spawn,
  type ChildProcessByStdio,
  type ChildProcessWithoutNullStreams,
} from 'node:child_process';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { Readable } from 'node:stream';
import tls from 'node:tls';
import type { Request, Response } from 'express';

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

export interface RadioRelaySettings {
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
  encryptedPassword?: string;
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

export interface BroadcastStationMeta {
  name: string;
  frequency: string;
  unit: 'FM' | 'AM' | 'WEB';
  tagline: string;
  genre: string;
  websiteUrl: string;
}

export interface RadioBroadcastEngineOptions {
  dataDir: string;
  getStationMeta: () => BroadcastStationMeta;
  getStreamTitle: () => string;
  getAutoDjTrackUrl: () => string | null;
  isLiveMicActive: () => boolean;
  onAutoDjTrackEnded: () => void;
  onStatusChange: (status: RadioRelayStatus) => void;
}

const TARGET_PCM_RATE = 44100;
const TARGET_CHANNELS = 2;
const BYTES_PER_SAMPLE = 2;
const FRAME_MS = 50;
const SAMPLES_PER_TICK = Math.floor((TARGET_PCM_RATE * FRAME_MS) / 1000);
const BYTES_PER_TICK = SAMPLES_PER_TICK * TARGET_CHANNELS * BYTES_PER_SAMPLE;
const MAX_MIC_QUEUE_BYTES = TARGET_PCM_RATE * TARGET_CHANNELS * BYTES_PER_SAMPLE * 1; // 1s cap
const MAX_AUTODJ_QUEUE_BYTES = TARGET_PCM_RATE * TARGET_CHANNELS * BYTES_PER_SAMPLE * 2; // 2s cap
const MP3_PREBUFFER_BYTES = 24 * 1024;
const MAX_MP3_LISTENERS = 100;
const MAX_MP3_LISTENER_BACKPRESSURE = 256 * 1024;
const ICY_META_INT = 16000;
const RECONNECT_DELAYS_MS = [2000, 5000, 10000, 20000, 30000];
const RELAY_SECRET_AAD = Buffer.from('wanluo-radio-relay:v1');

const DEFAULT_EXTERNAL_STREAM: RadioExternalStreamConfig = {
  publicStreamUrl: '',
  genre: 'African / Community',
  bitrateKbps: 128,
  websiteUrl: '',
  showShareLinks: true,
};

const DEFAULT_RELAY_SETTINGS: RadioRelaySettings = {
  preset: 'zeno',
  protocol: 'icecast-put',
  useTls: false,
  host: 'source.zeno.fm',
  port: 80,
  mount: '',
  username: 'source',
  publicStreamUrl: '',
  autoConnect: false,
  enabled: false,
};

function stripCrlf(value: string): string {
  return value.replace(/[\r\n\0]+/g, ' ').trim();
}

function sanitizeHeaderValue(value: string, maxLen = 120): string {
  return stripCrlf(value).slice(0, maxLen);
}

function sanitizeMount(raw: unknown): string {
  if (typeof raw !== 'string') return '/stream';
  const cleaned = stripCrlf(raw).replace(/\s+/g, '');
  if (!cleaned) return '/stream';
  return cleaned.startsWith('/') ? cleaned.slice(0, 128) : `/${cleaned.slice(0, 127)}`;
}

function sanitizePublicHttpUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    if (isPrivateOrLocalHostLiteral(parsed.hostname)) return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function isPrivateOrLocalIp(ip: string): boolean {
  const lower = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (lower.startsWith('::ffff:')) {
    return isPrivateOrLocalIp(lower.slice(7));
  }
  if (lower.includes(':')) {
    return (
      lower === '::' ||
      lower === '::1' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80:') ||
      lower.startsWith('ff')
    );
  }
  const parts = lower.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0) return true;
  if (a >= 224) return true;
  return false;
}

export function isPrivateOrLocalHostLiteral(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!clean) return true;
  if (
    clean === 'localhost' ||
    clean.endsWith('.localhost') ||
    clean.endsWith('.local') ||
    clean.endsWith('.internal') ||
    clean === 'metadata.google.internal'
  ) {
    return true;
  }
  if (net.isIP(clean)) {
    return isPrivateOrLocalIp(clean);
  }
  return false;
}

async function resolvePublicHostAddress(hostname: string): Promise<string> {
  const clean = stripCrlf(hostname).replace(/^\[|\]$/g, '').toLowerCase();
  if (!clean || clean.length > 253) {
    throw new Error('Enter a valid external streaming host.');
  }
  if (!/^[a-z0-9.-]+$/.test(clean) && !net.isIP(clean)) {
    throw new Error('Streaming host contains unsupported characters.');
  }
  if (isPrivateOrLocalHostLiteral(clean)) {
    throw new Error('Local or private network addresses are not allowed for streaming.');
  }
  if (net.isIP(clean)) {
    return clean;
  }
  const records = await dns.lookup(clean, { all: true, verbatim: true });
  if (!records || records.length === 0) {
    throw new Error(`Could not resolve host "${clean}".`);
  }
  for (const rec of records) {
    if (isPrivateOrLocalIp(rec.address)) {
      throw new Error('Streaming host resolves to a restricted private address.');
    }
  }
  return records[0].address;
}

async function validatePublicUrlForEncoder(rawUrl: string): Promise<string | null> {
  if (!rawUrl) return null;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  try {
    await resolvePublicHostAddress(parsed.hostname);
    return parsed.toString();
  } catch {
    return null;
  }
}

function getOrCreateRelayKey(dataDir: string): Buffer {
  const envKey = (process.env.RADIO_RELAY_SECRET_KEY || process.env.GATEWAY_SECRETS_KEY || '').trim();
  if (envKey) {
    return crypto.createHash('sha256').update(envKey).digest();
  }
  const keyFile = path.join(dataDir, '.gateway-key');
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    if (fs.existsSync(keyFile)) {
      const existing = fs.readFileSync(keyFile, 'utf8').trim();
      if (existing.length >= 32) {
        return crypto.createHash('sha256').update(existing).digest();
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(keyFile, generated, { mode: 0o600 });
    return crypto.createHash('sha256').update(generated).digest();
  } catch {
    return crypto.randomBytes(32);
  }
}

function encryptSecret(plain: string, key: Buffer): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(RELAY_SECRET_AAD);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${enc.toString('base64')}`;
}

function decryptSecret(encoded: string | undefined, key: Buffer): string {
  if (!encoded) return '';
  const parts = encoded.split('.');
  if (parts.length !== 3) return '';
  try {
    const iv = Buffer.from(parts[0], 'base64');
    const tag = Buffer.from(parts[1], 'base64');
    const data = Buffer.from(parts[2], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(RELAY_SECRET_AAD);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

function resampleMonoToStereo44k(input: Buffer, inputRate: number): Buffer {
  const inSamples = Math.floor(input.length / 2);
  if (inSamples === 0) return Buffer.alloc(0);
  const safeRate = Math.max(8000, Math.min(48000, Math.round(inputRate || 16000)));
  const outSamples = Math.max(1, Math.round((inSamples * TARGET_PCM_RATE) / safeRate));
  const out = Buffer.allocUnsafe(outSamples * 4);
  for (let i = 0; i < outSamples; i += 1) {
    const pos = (i * safeRate) / TARGET_PCM_RATE;
    const lo = Math.min(inSamples - 1, Math.floor(pos));
    const hi = Math.min(inSamples - 1, lo + 1);
    const frac = pos - lo;
    const sLo = input.readInt16LE(lo * 2);
    const sHi = input.readInt16LE(hi * 2);
    const sample = Math.max(-32768, Math.min(32767, Math.round(sLo + (sHi - sLo) * frac)));
    const off = i * 4;
    out.writeInt16LE(sample, off);
    out.writeInt16LE(sample, off + 2);
  }
  return out;
}

class PcmFifo {
  private chunks: Buffer[] = [];
  private totalBytes = 0;

  constructor(private readonly maxBytes: number) {}

  public get length(): number {
    return this.totalBytes;
  }

  public clear(): void {
    this.chunks = [];
    this.totalBytes = 0;
  }

  public push(chunk: Buffer): void {
    if (chunk.length === 0) return;
    this.chunks.push(chunk);
    this.totalBytes += chunk.length;
    while (this.totalBytes > this.maxBytes && this.chunks.length > 0) {
      const overflow = this.totalBytes - this.maxBytes;
      const head = this.chunks[0];
      if (head.length <= overflow) {
        this.chunks.shift();
        this.totalBytes -= head.length;
      } else {
        this.chunks[0] = head.subarray(overflow);
        this.totalBytes -= overflow;
      }
    }
  }

  public read(bytes: number): Buffer {
    if (bytes <= 0) return Buffer.alloc(0);
    const out = Buffer.alloc(bytes); // zero-filled (silence if underflow)
    let written = 0;
    while (written < bytes && this.chunks.length > 0) {
      const head = this.chunks[0];
      const take = Math.min(head.length, bytes - written);
      head.copy(out, written, 0, take);
      written += take;
      this.totalBytes -= take;
      if (take === head.length) {
        this.chunks.shift();
      } else {
        this.chunks[0] = head.subarray(take);
      }
    }
    return out;
  }
}

interface Mp3ListenerClient {
  res: Response;
  icyEnabled: boolean;
  bytesUntilMeta: number;
  lastMetaSent: string;
}

function buildIcyMetaBlock(title: string): Buffer {
  const safe = sanitizeHeaderValue(title, 200).replace(/'/g, '');
  const payload = Buffer.from(`StreamTitle='${safe}';`, 'utf8');
  const paddedLen = Math.ceil(payload.length / 16) * 16;
  const blockLenByte = paddedLen / 16;
  if (blockLenByte === 0) return Buffer.from([0]);
  const block = Buffer.alloc(1 + paddedLen);
  block[0] = Math.min(255, blockLenByte);
  payload.copy(block, 1, 0, Math.min(payload.length, paddedLen));
  return block;
}

export class RadioBroadcastEngine {
  private readonly opts: RadioBroadcastEngineOptions;
  private readonly relayFile: string;
  private readonly secretKey: Buffer;
  private readonly ffmpegBin: string;

  private externalStream: RadioExternalStreamConfig;
  private relaySettings: RadioRelaySettings;

  private encoder: ChildProcessWithoutNullStreams | null = null;
  private autoDjDecoder: ChildProcessByStdio<null, Readable, Readable> | null = null;
  private activeDecoderUrl: string | null = null;
  private feedTimer: NodeJS.Timeout | null = null;
  private encoderRestartTimer: NodeJS.Timeout | null = null;
  private decoderFailedUntilMs = 0;
  private lastDecoderUrl = '';

  private readonly micQueue = new PcmFifo(MAX_MIC_QUEUE_BYTES);
  private readonly autoDjQueue = new PcmFifo(MAX_AUTODJ_QUEUE_BYTES);
  private prebuffer: Buffer[] = [];
  private prebufferBytes = 0;
  private readonly mp3Listeners = new Set<Mp3ListenerClient>();

  private relaySocket: net.Socket | tls.TLSSocket | null = null;
  private relayAccepted = false;
  private relayWantsConnection = false;
  private relayState: RadioRelayConnectionState = 'disconnected';
  private relayConnectedSinceMs: number | null = null;
  private relayBytesSent = 0;
  private relayReconnectAttempts = 0;
  private relayLastError: string | null = null;
  private relayReconnectTimer: NodeJS.Timeout | null = null;
  private lastTitleSentToIcecast = '';

  constructor(opts: RadioBroadcastEngineOptions) {
    this.opts = opts;
    this.relayFile = path.join(opts.dataDir, 'radio-relay.enc.json');
    this.secretKey = getOrCreateRelayKey(opts.dataDir);
    this.ffmpegBin = (process.env.FFMPEG_PATH || 'ffmpeg').trim() || 'ffmpeg';

    const loaded = this.loadSettings();
    this.externalStream = loaded.externalStream;
    this.relaySettings = loaded.relaySettings;
  }

  private loadSettings(): {
    externalStream: RadioExternalStreamConfig;
    relaySettings: RadioRelaySettings;
  } {
    try {
      if (fs.existsSync(this.relayFile)) {
        const raw = JSON.parse(fs.readFileSync(this.relayFile, 'utf8')) as {
          externalStream?: Partial<RadioExternalStreamConfig>;
          relaySettings?: Partial<RadioRelaySettings>;
        };
        const ext = raw.externalStream || {};
        const rel = raw.relaySettings || {};
        const validBitrates = new Set([64, 96, 128, 192]);
        const bitrate = validBitrates.has(Number(ext.bitrateKbps))
          ? (Number(ext.bitrateKbps) as 64 | 96 | 128 | 192)
          : 128;
        const externalStream: RadioExternalStreamConfig = {
          publicStreamUrl: sanitizePublicHttpUrl(ext.publicStreamUrl),
          genre: sanitizeHeaderValue(String(ext.genre || DEFAULT_EXTERNAL_STREAM.genre), 60),
          bitrateKbps: bitrate,
          websiteUrl: sanitizePublicHttpUrl(ext.websiteUrl),
          showShareLinks:
            typeof ext.showShareLinks === 'boolean' ? ext.showShareLinks : true,
        };
        const preset =
          rel.preset === 'zeno' ||
          rel.preset === 'icecast' ||
          rel.preset === 'shoutcast' ||
          rel.preset === 'custom'
            ? rel.preset
            : 'zeno';
        const protocol =
          rel.protocol === 'icecast-put' ||
          rel.protocol === 'icecast-source' ||
          rel.protocol === 'shoutcast'
            ? rel.protocol
            : 'icecast-put';
        const portNum = Number(rel.port);
        const relaySettings: RadioRelaySettings = {
          preset,
          protocol,
          useTls: Boolean(rel.useTls),
          host: sanitizeHeaderValue(String(rel.host || DEFAULT_RELAY_SETTINGS.host), 200),
          port: Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535 ? portNum : 80,
          mount: sanitizeMount(rel.mount),
          username: sanitizeHeaderValue(String(rel.username || 'source'), 64) || 'source',
          publicStreamUrl: sanitizePublicHttpUrl(rel.publicStreamUrl),
          autoConnect: Boolean(rel.autoConnect),
          enabled: Boolean(rel.enabled),
          ...(typeof rel.encryptedPassword === 'string' && rel.encryptedPassword
            ? { encryptedPassword: rel.encryptedPassword }
            : {}),
        };
        return { externalStream, relaySettings };
      }
    } catch (err) {
      console.warn('[radio-broadcast] Could not read relay config:', err instanceof Error ? err.message : err);
    }
    return {
      externalStream: { ...DEFAULT_EXTERNAL_STREAM },
      relaySettings: { ...DEFAULT_RELAY_SETTINGS },
    };
  }

  private persistSettings(): void {
    try {
      fs.mkdirSync(this.opts.dataDir, { recursive: true });
      const tmp = `${this.relayFile}.tmp`;
      fs.writeFileSync(
        tmp,
        JSON.stringify(
          {
            externalStream: this.externalStream,
            relaySettings: this.relaySettings,
          },
          null,
          2
        ),
        { encoding: 'utf8', mode: 0o600 }
      );
      fs.renameSync(tmp, this.relayFile);
    } catch (err) {
      console.warn('[radio-broadcast] Failed to persist relay settings:', err instanceof Error ? err.message : err);
    }
  }

  private getEffectiveRelayPassword(): string {
    const envPwd = (process.env.RADIO_RELAY_PASSWORD || '').trim();
    if (envPwd) return envPwd;
    return decryptSecret(this.relaySettings.encryptedPassword, this.secretKey);
  }

  public getExternalStreamConfig(): RadioExternalStreamConfig {
    return {
      ...this.externalStream,
      publicStreamUrl: this.externalStream.publicStreamUrl || this.relaySettings.publicStreamUrl || '',
    };
  }

  public getRelayAdminView(): RadioRelayAdminView {
    return {
      preset: this.relaySettings.preset,
      protocol: this.relaySettings.protocol,
      useTls: this.relaySettings.useTls,
      host: this.relaySettings.host,
      port: this.relaySettings.port,
      mount: this.relaySettings.mount,
      username: this.relaySettings.username,
      publicStreamUrl: this.relaySettings.publicStreamUrl,
      autoConnect: this.relaySettings.autoConnect,
      enabled: this.relaySettings.enabled,
      hasPassword: Boolean(this.relaySettings.encryptedPassword) || Boolean((process.env.RADIO_RELAY_PASSWORD || '').trim()),
      envPasswordOverride: Boolean((process.env.RADIO_RELAY_PASSWORD || '').trim()),
    };
  }

  public getRelayStatus(): RadioRelayStatus {
    return {
      state: this.relayState,
      preset: this.relaySettings.preset,
      enabled: this.relaySettings.enabled,
      connectedSinceMs: this.relayConnectedSinceMs,
      bytesSent: this.relayBytesSent,
      reconnectAttempts: this.relayReconnectAttempts,
      lastError: this.relayLastError,
      encoderActive: Boolean(this.encoder),
      mp3ListenerCount: this.mp3Listeners.size,
      bitrateKbps: this.externalStream.bitrateKbps,
    };
  }

  private emitStatus(): void {
    this.opts.onStatusChange(this.getRelayStatus());
  }

  public updateExternalStreamConfig(patch: Partial<RadioExternalStreamConfig>): RadioExternalStreamConfig {
    const validBitrates = new Set([64, 96, 128, 192]);
    const nextBitrate = validBitrates.has(Number(patch.bitrateKbps))
      ? (Number(patch.bitrateKbps) as 64 | 96 | 128 | 192)
      : this.externalStream.bitrateKbps;
    const bitrateChanged = nextBitrate !== this.externalStream.bitrateKbps;

    this.externalStream = {
      publicStreamUrl:
        typeof patch.publicStreamUrl === 'string'
          ? sanitizePublicHttpUrl(patch.publicStreamUrl)
          : this.externalStream.publicStreamUrl,
      genre:
        typeof patch.genre === 'string'
          ? sanitizeHeaderValue(patch.genre, 60) || DEFAULT_EXTERNAL_STREAM.genre
          : this.externalStream.genre,
      bitrateKbps: nextBitrate,
      websiteUrl:
        typeof patch.websiteUrl === 'string'
          ? sanitizePublicHttpUrl(patch.websiteUrl)
          : this.externalStream.websiteUrl,
      showShareLinks:
        typeof patch.showShareLinks === 'boolean'
          ? patch.showShareLinks
          : this.externalStream.showShareLinks,
    };
    this.persistSettings();
    if (bitrateChanged && this.encoder) {
      this.stopEncoder();
      this.ensurePipelineRunning();
    }
    this.emitStatus();
    return this.getExternalStreamConfig();
  }

  public updateRelaySettings(input: Record<string, unknown>): RadioRelayAdminView {
    const preset =
      input.preset === 'zeno' ||
      input.preset === 'icecast' ||
      input.preset === 'shoutcast' ||
      input.preset === 'custom'
        ? input.preset
        : this.relaySettings.preset;
    const protocol =
      input.protocol === 'icecast-put' ||
      input.protocol === 'icecast-source' ||
      input.protocol === 'shoutcast'
        ? input.protocol
        : this.relaySettings.protocol;
    const host =
      typeof input.host === 'string'
        ? sanitizeHeaderValue(input.host, 200).replace(/^https?:\/\//i, '').split('/')[0]
        : this.relaySettings.host;
    if (host && isPrivateOrLocalHostLiteral(host)) {
      throw new Error('Local or private network relay hosts are not allowed.');
    }
    const rawPort = Number(input.port);
    const port =
      Number.isInteger(rawPort) && rawPort >= 1 && rawPort <= 65535
        ? rawPort
        : this.relaySettings.port;
    const nextEncrypted =
      typeof input.password === 'string' && input.password.trim().length > 0
        ? encryptSecret(stripCrlf(input.password), this.secretKey)
        : input.clearPassword === true
        ? undefined
        : this.relaySettings.encryptedPassword;

    this.relaySettings = {
      preset,
      protocol,
      useTls: typeof input.useTls === 'boolean' ? input.useTls : this.relaySettings.useTls,
      host,
      port,
      mount: typeof input.mount === 'string' ? sanitizeMount(input.mount) : this.relaySettings.mount,
      username:
        typeof input.username === 'string'
          ? sanitizeHeaderValue(input.username, 64) || 'source'
          : this.relaySettings.username,
      publicStreamUrl:
        typeof input.publicStreamUrl === 'string'
          ? sanitizePublicHttpUrl(input.publicStreamUrl)
          : this.relaySettings.publicStreamUrl,
      autoConnect:
        typeof input.autoConnect === 'boolean' ? input.autoConnect : this.relaySettings.autoConnect,
      enabled: typeof input.enabled === 'boolean' ? input.enabled : this.relaySettings.enabled,
      ...(nextEncrypted ? { encryptedPassword: nextEncrypted } : {}),
    };
    this.persistSettings();
    this.emitStatus();
    return this.getRelayAdminView();
  }

  public pushLiveMicPcm(chunk: Buffer, inputSampleRate: number): void {
    const stereo44 = resampleMonoToStereo44k(chunk, inputSampleRate);
    this.micQueue.push(stereo44);
    this.ensurePipelineRunning();
  }

  public notifyLiveBroadcastStarted(): void {
    this.micQueue.clear();
    this.ensurePipelineRunning();
    if (this.relaySettings.enabled && this.relaySettings.autoConnect && !this.relayWantsConnection) {
      void this.connectRelay();
    }
  }

  public notifyLiveBroadcastStopped(): void {
    this.micQueue.clear();
    this.maybeIdleStopEncoder();
  }

  public notifyTrackOrShowChanged(): void {
    this.syncAutoDjDecoder();
    void this.pushIcecastMetadataIfLive();
  }

  public ensurePipelineRunning(): void {
    const needed =
      this.mp3Listeners.size > 0 ||
      this.relayWantsConnection ||
      this.opts.isLiveMicActive();
    if (!needed) return;

    if (!this.encoder) {
      this.startEncoder();
    }
    this.syncAutoDjDecoder();
  }

  private maybeIdleStopEncoder(): void {
    if (
      this.mp3Listeners.size === 0 &&
      !this.relayWantsConnection &&
      !this.opts.isLiveMicActive()
    ) {
      this.stopEncoder();
    }
  }

  private startEncoder(): void {
    if (this.encoder) return;
    if (this.encoderRestartTimer) {
      clearTimeout(this.encoderRestartTimer);
      this.encoderRestartTimer = null;
    }
    const bitrate = `${this.externalStream.bitrateKbps}k`;
    const args = [
      '-hide_banner',
      '-loglevel', 'error',
      '-f', 's16le',
      '-ar', String(TARGET_PCM_RATE),
      '-ac', String(TARGET_CHANNELS),
      '-i', 'pipe:0',
      '-codec:a', 'libmp3lame',
      '-b:a', bitrate,
      '-minrate', bitrate,
      '-maxrate', bitrate,
      '-bufsize', '256k',
      '-ar', String(TARGET_PCM_RATE),
      '-ac', String(TARGET_CHANNELS),
      '-write_xing', '0',
      '-f', 'mp3',
      'pipe:1',
    ];

    try {
      const proc = spawn(this.ffmpegBin, args, { stdio: ['pipe', 'pipe', 'pipe'] });
      this.encoder = proc;
      proc.stdin.on('error', () => undefined);
      proc.stdout.on('data', (mp3Chunk: Buffer) => {
        this.onEncodedMp3Chunk(mp3Chunk);
      });
      proc.stderr.on('data', (errBuf: Buffer) => {
        const msg = errBuf.toString('utf8').trim();
        if (msg) console.warn('[radio-encoder]', msg.slice(0, 200));
      });
      proc.on('close', () => {
        if (this.encoder === proc) {
          this.encoder = null;
          this.stopFeedTimer();
          this.emitStatus();
          const stillNeeded =
            this.mp3Listeners.size > 0 ||
            this.relayWantsConnection ||
            this.opts.isLiveMicActive();
          if (stillNeeded) {
            this.encoderRestartTimer = setTimeout(() => {
              this.encoderRestartTimer = null;
              this.ensurePipelineRunning();
            }, 1500);
            if (typeof this.encoderRestartTimer.unref === 'function') {
              this.encoderRestartTimer.unref();
            }
          }
        }
      });
      proc.on('error', (err) => {
        console.warn('[radio-encoder] Failed to spawn ffmpeg:', err.message);
        if (this.encoder === proc) this.encoder = null;
        this.stopFeedTimer();
        this.emitStatus();
      });

      this.startFeedTimer();
      this.emitStatus();
    } catch (err) {
      console.warn('[radio-encoder] Spawn error:', err instanceof Error ? err.message : err);
    }
  }

  private stopEncoder(): void {
    this.stopFeedTimer();
    this.stopAutoDjDecoder();
    if (this.encoderRestartTimer) {
      clearTimeout(this.encoderRestartTimer);
      this.encoderRestartTimer = null;
    }
    const proc = this.encoder;
    this.encoder = null;
    if (proc) {
      try {
        proc.stdin.end();
      } catch {
        // Ignore
      }
      try {
        proc.kill('SIGTERM');
      } catch {
        // Ignore
      }
    }
    this.prebuffer = [];
    this.prebufferBytes = 0;
    this.emitStatus();
  }

  private startFeedTimer(): void {
    if (this.feedTimer) return;
    let nextTick = Date.now();
    const tick = () => {
      if (!this.encoder || this.encoder.stdin.destroyed) {
        this.stopFeedTimer();
        return;
      }
      const isLiveMic = this.opts.isLiveMicActive();
      const frame = isLiveMic
        ? this.micQueue.read(BYTES_PER_TICK)
        : this.autoDjQueue.read(BYTES_PER_TICK);
      try {
        if (this.encoder.stdin.writable && this.encoder.stdin.writableLength < BYTES_PER_TICK * 8) {
          this.encoder.stdin.write(frame);
        }
      } catch {
        // Ignore write error while shutting down
      }
      nextTick += FRAME_MS;
      const delay = Math.max(10, nextTick - Date.now());
      if (delay > FRAME_MS * 4) nextTick = Date.now() + FRAME_MS;
      this.feedTimer = setTimeout(tick, Math.min(delay, FRAME_MS));
      if (typeof this.feedTimer.unref === 'function') this.feedTimer.unref();
    };
    this.feedTimer = setTimeout(tick, FRAME_MS);
    if (typeof this.feedTimer.unref === 'function') this.feedTimer.unref();
  }

  private stopFeedTimer(): void {
    if (this.feedTimer) {
      clearTimeout(this.feedTimer);
      this.feedTimer = null;
    }
  }

  private stopAutoDjDecoder(): void {
    const dec = this.autoDjDecoder;
    this.autoDjDecoder = null;
    this.activeDecoderUrl = null;
    this.autoDjQueue.clear();
    if (dec) {
      try {
        dec.kill('SIGTERM');
      } catch {
        // Ignore
      }
    }
  }

  private syncAutoDjDecoder(): void {
    const needed =
      Boolean(this.encoder) &&
      !this.opts.isLiveMicActive();
    const trackUrl = needed ? this.opts.getAutoDjTrackUrl() : null;
    if (!trackUrl) {
      this.stopAutoDjDecoder();
      return;
    }
    if (this.activeDecoderUrl === trackUrl && this.autoDjDecoder) {
      return;
    }
    if (this.lastDecoderUrl === trackUrl && Date.now() < this.decoderFailedUntilMs) {
      return;
    }
    this.stopAutoDjDecoder();
    this.activeDecoderUrl = trackUrl;
    this.lastDecoderUrl = trackUrl;

    void validatePublicUrlForEncoder(trackUrl).then((safeUrl) => {
      if (!safeUrl || this.activeDecoderUrl !== trackUrl || !this.encoder || this.opts.isLiveMicActive()) {
        if (this.activeDecoderUrl === trackUrl) this.activeDecoderUrl = null;
        return;
      }
      const args = [
        '-hide_banner',
        '-loglevel', 'error',
        '-protocol_whitelist', 'http,https,tcp,tls,crypto',
        '-reconnect', '1',
        '-reconnect_streamed', '1',
        '-reconnect_delay_max', '5',
        '-i', safeUrl,
        '-vn',
        '-f', 's16le',
        '-ar', String(TARGET_PCM_RATE),
        '-ac', String(TARGET_CHANNELS),
        'pipe:1',
      ];
      try {
        const proc = spawn(this.ffmpegBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
        this.autoDjDecoder = proc;
        let receivedBytes = 0;
        proc.stdout.on('data', (pcm: Buffer) => {
          receivedBytes += pcm.length;
          this.autoDjQueue.push(pcm);
        });
        proc.on('close', () => {
          if (this.autoDjDecoder === proc) {
            this.autoDjDecoder = null;
            this.activeDecoderUrl = null;
            if (receivedBytes < 4096) {
              this.decoderFailedUntilMs = Date.now() + 10000;
            } else if (!this.opts.isLiveMicActive()) {
              this.opts.onAutoDjTrackEnded();
            }
          }
        });
        proc.on('error', () => {
          if (this.autoDjDecoder === proc) {
            this.autoDjDecoder = null;
            this.activeDecoderUrl = null;
            this.decoderFailedUntilMs = Date.now() + 15000;
          }
        });
      } catch {
        this.autoDjDecoder = null;
        this.activeDecoderUrl = null;
      }
    });
  }

  private onEncodedMp3Chunk(chunk: Buffer): void {
    if (chunk.length === 0) return;

    this.prebuffer.push(chunk);
    this.prebufferBytes += chunk.length;
    while (this.prebufferBytes > MP3_PREBUFFER_BYTES && this.prebuffer.length > 0) {
      const head = this.prebuffer.shift()!;
      this.prebufferBytes -= head.length;
    }

    if (this.relaySocket && this.relayAccepted && !this.relaySocket.destroyed) {
      if (this.relaySocket.writableLength < MAX_MP3_LISTENER_BACKPRESSURE) {
        try {
          this.relaySocket.write(chunk);
          this.relayBytesSent += chunk.length;
        } catch {
          // Socket close handler will reconnect
        }
      }
    }

    const currentTitle = this.opts.getStreamTitle();
    for (const client of this.mp3Listeners) {
      const res = client.res;
      if (res.writableEnded || res.destroyed || res.writableLength > MAX_MP3_LISTENER_BACKPRESSURE) {
        this.removeMp3Listener(client);
        try {
          res.end();
        } catch {
          // Ignore
        }
        continue;
      }
      try {
        if (!client.icyEnabled) {
          res.write(chunk);
          continue;
        }
        let offset = 0;
        while (offset < chunk.length) {
          const take = Math.min(client.bytesUntilMeta, chunk.length - offset);
          res.write(chunk.subarray(offset, offset + take));
          offset += take;
          client.bytesUntilMeta -= take;
          if (client.bytesUntilMeta === 0) {
            const titleToSend = currentTitle !== client.lastMetaSent ? currentTitle : '';
            if (titleToSend) client.lastMetaSent = currentTitle;
            res.write(buildIcyMetaBlock(titleToSend));
            client.bytesUntilMeta = ICY_META_INT;
          }
        }
      } catch {
        this.removeMp3Listener(client);
      }
    }
  }

  private removeMp3Listener(client: Mp3ListenerClient): void {
    if (this.mp3Listeners.delete(client)) {
      this.emitStatus();
      this.maybeIdleStopEncoder();
    }
  }

  public handleMp3StreamRequest(req: Request, res: Response): void {
    if (this.mp3Listeners.size >= MAX_MP3_LISTENERS) {
      res.status(503).send('Stream listener capacity reached. Please try again shortly.');
      return;
    }

    const meta = this.opts.getStationMeta();
    const wantsIcy = String(req.headers['icy-metadata'] || '').trim() === '1';

    res.status(200);
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('icy-name', sanitizeHeaderValue(meta.name, 80));
    res.setHeader('icy-description', sanitizeHeaderValue(meta.tagline, 140));
    res.setHeader('icy-genre', sanitizeHeaderValue(meta.genre, 60));
    res.setHeader('icy-br', String(this.externalStream.bitrateKbps));
    res.setHeader('icy-pub', '1');
    if (meta.websiteUrl) {
      res.setHeader('icy-url', meta.websiteUrl);
    }
    if (wantsIcy) {
      res.setHeader('icy-metaint', String(ICY_META_INT));
    }
    res.flushHeaders?.();

    const client: Mp3ListenerClient = {
      res,
      icyEnabled: wantsIcy,
      bytesUntilMeta: ICY_META_INT,
      lastMetaSent: '',
    };
    this.mp3Listeners.add(client);
    this.ensurePipelineRunning();
    this.emitStatus();

    for (const buf of this.prebuffer) {
      if (wantsIcy) {
        let off = 0;
        while (off < buf.length) {
          const take = Math.min(client.bytesUntilMeta, buf.length - off);
          res.write(buf.subarray(off, off + take));
          off += take;
          client.bytesUntilMeta -= take;
          if (client.bytesUntilMeta === 0) {
            const title = this.opts.getStreamTitle();
            client.lastMetaSent = title;
            res.write(buildIcyMetaBlock(title));
            client.bytesUntilMeta = ICY_META_INT;
          }
        }
      } else {
        res.write(buf);
      }
    }

    const cleanup = () => this.removeMp3Listener(client);
    req.on('close', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);
  }

  private buildHandshakePayload(settings: RadioRelaySettings, password: string): string {
    const meta = this.opts.getStationMeta();
    const mount = sanitizeMount(settings.mount);
    const username = sanitizeHeaderValue(settings.username || 'source', 64) || 'source';
    const safeName = sanitizeHeaderValue(meta.name, 80);
    const safeDesc = sanitizeHeaderValue(meta.tagline, 140);
    const safeGenre = sanitizeHeaderValue(meta.genre, 60);
    const bitrate = String(this.externalStream.bitrateKbps);
    const authB64 = Buffer.from(`${username}:${stripCrlf(password)}`).toString('base64');

    if (settings.protocol === 'shoutcast') {
      return `${stripCrlf(password)}\r\n`;
    }
    const method = settings.protocol === 'icecast-source' ? `SOURCE ${mount} ICE/1.0` : `PUT ${mount} HTTP/1.1`;
    const lines = [
      method,
      `Host: ${stripCrlf(settings.host)}:${settings.port}`,
      `Authorization: Basic ${authB64}`,
      'User-Agent: WanluoRadioStudio/1.0',
      'Content-Type: audio/mpeg',
      ...(settings.protocol === 'icecast-put' ? ['Expect: 100-continue'] : []),
      'Ice-Public: 1',
      `Ice-Name: ${safeName}`,
      `Ice-Description: ${safeDesc}`,
      `Ice-Genre: ${safeGenre}`,
      `Ice-Bitrate: ${bitrate}`,
      `Ice-Audio-Info: bitrate=${bitrate};samplerate=${TARGET_PCM_RATE};channels=${TARGET_CHANNELS}`,
      ...(meta.websiteUrl ? [`Ice-URL: ${meta.websiteUrl}`] : []),
      '',
      '',
    ];
    return lines.join('\r\n');
  }

  public async testRelayConnection(): Promise<{ ok: boolean; message: string }> {
    if (!this.relaySettings.host) {
      return { ok: false, message: 'Enter your streaming server host first.' };
    }
    const password = this.getEffectiveRelayPassword();
    if (!password) {
      return { ok: false, message: 'Enter your external stream source password first.' };
    }

    let resolvedIp: string;
    try {
      resolvedIp = await resolvePublicHostAddress(this.relaySettings.host);
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'Invalid streaming server host.' };
    }

    return new Promise((resolve) => {
      let settled = false;
      const done = (result: { ok: boolean; message: string }, sock?: net.Socket | tls.TLSSocket) => {
        if (settled) return;
        settled = true;
        try {
          sock?.destroy();
        } catch {
          // Ignore
        }
        resolve(result);
      };

      const onConnect = (sock: net.Socket | tls.TLSSocket) => {
        sock.write(this.buildHandshakePayload(this.relaySettings, password));
      };

      const sock = this.relaySettings.useTls
        ? tls.connect({
            host: resolvedIp,
            port: this.relaySettings.port,
            servername: this.relaySettings.host,
            timeout: 8000,
          }, () => onConnect(sock))
        : net.createConnection({
            host: resolvedIp,
            port: this.relaySettings.port,
            timeout: 8000,
          }, () => onConnect(sock));

      let buffer = '';
      sock.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        if (this.relaySettings.protocol === 'shoutcast') {
          if (/OK2/i.test(buffer)) {
            done({ ok: true, message: 'Shoutcast server accepted your source credentials.' }, sock);
          } else if (/invalid password|error/i.test(buffer)) {
            done({ ok: false, message: 'Shoutcast rejected the password.' }, sock);
          }
          return;
        }
        if (/100 Continue|200 OK/i.test(buffer)) {
          done({ ok: true, message: `Connected to ${this.relaySettings.host}:${this.relaySettings.port}${sanitizeMount(this.relaySettings.mount)}.` }, sock);
        } else if (/401 Unauthorized/i.test(buffer)) {
          done({ ok: false, message: 'Authentication failed. Check your username and source password.' }, sock);
        } else if (/403 Forbidden/i.test(buffer)) {
          done({ ok: false, message: 'Access forbidden or mountpoint already in use.' }, sock);
        } else if (/HTTP\/1\.[01]\s+[45]\d\d/i.test(buffer)) {
          const line = buffer.split('\r\n')[0] || 'Server rejected connection.';
          done({ ok: false, message: sanitizeHeaderValue(line, 120) }, sock);
        }
      });
      sock.on('timeout', () => done({ ok: false, message: 'Connection timed out reaching the streaming server.' }, sock));
      sock.on('error', (err) => done({ ok: false, message: `Could not connect: ${err.message}` }, sock));
      sock.on('close', () => {
        if (!settled) done({ ok: false, message: 'Streaming server closed the connection unexpectedly.' }, sock);
      });
    });
  }

  public async connectRelay(): Promise<RadioRelayStatus> {
    if (!this.relaySettings.host) {
      this.relayState = 'error';
      this.relayLastError = 'Configure your streaming server host first.';
      this.emitStatus();
      return this.getRelayStatus();
    }
    const password = this.getEffectiveRelayPassword();
    if (!password) {
      this.relayState = 'error';
      this.relayLastError = 'Save your streaming server source password first.';
      this.emitStatus();
      return this.getRelayStatus();
    }

    this.relayWantsConnection = true;
    this.relaySettings.enabled = true;
    this.persistSettings();
    if (this.relayReconnectTimer) {
      clearTimeout(this.relayReconnectTimer);
      this.relayReconnectTimer = null;
    }
    this.ensurePipelineRunning();
    await this.openRelaySocket();
    return this.getRelayStatus();
  }

  public disconnectRelay(): RadioRelayStatus {
    this.relayWantsConnection = false;
    this.relaySettings.enabled = false;
    this.persistSettings();
    if (this.relayReconnectTimer) {
      clearTimeout(this.relayReconnectTimer);
      this.relayReconnectTimer = null;
    }
    this.relayAccepted = false;
    this.relayState = 'disconnected';
    this.relayConnectedSinceMs = null;
    this.relayReconnectAttempts = 0;
    this.relayLastError = null;
    const sock = this.relaySocket;
    this.relaySocket = null;
    if (sock) {
      try {
        sock.destroy();
      } catch {
        // Ignore
      }
    }
    this.maybeIdleStopEncoder();
    this.emitStatus();
    return this.getRelayStatus();
  }

  private async openRelaySocket(): Promise<void> {
    if (!this.relayWantsConnection) return;
    if (this.relaySocket) {
      try {
        this.relaySocket.destroy();
      } catch {
        // Ignore
      }
      this.relaySocket = null;
    }

    this.relayAccepted = false;
    this.relayState = 'connecting';
    this.relayLastError = null;
    this.emitStatus();

    const password = this.getEffectiveRelayPassword();
    let resolvedIp: string;
    try {
      resolvedIp = await resolvePublicHostAddress(this.relaySettings.host);
    } catch (err) {
      this.handleRelayFailure(err instanceof Error ? err.message : 'Host validation failed.');
      return;
    }

    if (!this.relayWantsConnection) return;

    const sendHandshake = (sock: net.Socket | tls.TLSSocket) => {
      sock.write(this.buildHandshakePayload(this.relaySettings, password));
    };

    const sock = this.relaySettings.useTls
      ? tls.connect({
          host: resolvedIp,
          port: this.relaySettings.port,
          servername: this.relaySettings.host,
          timeout: 10000,
        }, () => sendHandshake(sock))
      : net.createConnection({
          host: resolvedIp,
          port: this.relaySettings.port,
          timeout: 10000,
        }, () => sendHandshake(sock));

    this.relaySocket = sock;
    let respBuf = '';
    let fatalAuthError = false;

    sock.on('data', (chunk) => {
      if (this.relayAccepted) return;
      respBuf += chunk.toString('utf8');
      if (this.relaySettings.protocol === 'shoutcast') {
        if (/OK2/i.test(respBuf)) {
          const meta = this.opts.getStationMeta();
          const shoutcastHeaders = [
            `icy-name:${sanitizeHeaderValue(meta.name, 80)}`,
            `icy-genre:${sanitizeHeaderValue(meta.genre, 60)}`,
            `icy-br:${this.externalStream.bitrateKbps}`,
            'icy-pub:1',
            '',
            '',
          ].join('\r\n');
          sock.write(shoutcastHeaders);
          this.markRelayLive();
        } else if (/invalid password/i.test(respBuf)) {
          fatalAuthError = true;
          this.handleRelayFailure('Shoutcast rejected your source password.', true);
          sock.destroy();
        }
        return;
      }

      if (/100 Continue|200 OK/i.test(respBuf)) {
        this.markRelayLive();
      } else if (/401 Unauthorized/i.test(respBuf)) {
        fatalAuthError = true;
        this.handleRelayFailure('Authentication failed. Check username and source password.', true);
        sock.destroy();
      } else if (/403 Forbidden/i.test(respBuf)) {
        this.handleRelayFailure('Mountpoint busy or rejected by streaming server.');
        sock.destroy();
      } else if (/HTTP\/1\.[01]\s+[45]\d\d/i.test(respBuf)) {
        const firstLine = respBuf.split('\r\n')[0] || 'Server rejected relay connection.';
        this.handleRelayFailure(sanitizeHeaderValue(firstLine, 120));
        sock.destroy();
      }
    });

    sock.on('timeout', () => {
      if (!this.relayAccepted) {
        this.handleRelayFailure('Timed out waiting for streaming server response.');
        sock.destroy();
      }
    });

    sock.on('error', (err) => {
      if (this.relaySocket === sock && !fatalAuthError) {
        this.handleRelayFailure(`Relay connection error: ${err.message}`);
      }
    });

    sock.on('close', () => {
      if (this.relaySocket === sock) {
        this.relaySocket = null;
        this.relayAccepted = false;
        this.relayConnectedSinceMs = null;
        if (this.relayWantsConnection && !fatalAuthError) {
          if (this.relayState === 'live') {
            this.handleRelayFailure('Disconnected from streaming server. Reconnecting…');
          } else {
            this.scheduleReconnect();
          }
        }
      }
    });
  }

  private markRelayLive(): void {
    this.relayAccepted = true;
    this.relayState = 'live';
    this.relayConnectedSinceMs = Date.now();
    this.relayReconnectAttempts = 0;
    this.relayLastError = null;
    this.emitStatus();
    void this.pushIcecastMetadataIfLive();
  }

  private handleRelayFailure(message: string, stopRetrying = false): void {
    this.relayAccepted = false;
    this.relayConnectedSinceMs = null;
    this.relayLastError = message;
    this.relayState = 'error';
    if (stopRetrying) {
      this.relayWantsConnection = false;
    } else {
      this.scheduleReconnect();
    }
    this.emitStatus();
  }

  private scheduleReconnect(): void {
    if (!this.relayWantsConnection || this.relayReconnectTimer) return;
    const delay =
      RECONNECT_DELAYS_MS[Math.min(this.relayReconnectAttempts, RECONNECT_DELAYS_MS.length - 1)];
    this.relayReconnectAttempts += 1;
    this.relayReconnectTimer = setTimeout(() => {
      this.relayReconnectTimer = null;
      void this.openRelaySocket();
    }, delay);
    if (typeof this.relayReconnectTimer.unref === 'function') {
      this.relayReconnectTimer.unref();
    }
  }

  private async pushIcecastMetadataIfLive(): Promise<void> {
    if (!this.relayAccepted || this.relaySettings.protocol === 'shoutcast') return;
    const title = sanitizeHeaderValue(this.opts.getStreamTitle(), 180);
    if (!title || title === this.lastTitleSentToIcecast) return;
    const password = this.getEffectiveRelayPassword();
    if (!password) return;
    try {
      const resolvedIp = await resolvePublicHostAddress(this.relaySettings.host);
      const scheme = this.relaySettings.useTls ? 'https' : 'http';
      const url = `${scheme}://${this.relaySettings.host}:${this.relaySettings.port}/admin/metadata?mount=${encodeURIComponent(sanitizeMount(this.relaySettings.mount))}&mode=updinfo&song=${encodeURIComponent(title)}`;
      const auth = Buffer.from(`${sanitizeHeaderValue(this.relaySettings.username || 'source', 64)}:${stripCrlf(password)}`).toString('base64');
      // Use direct resolved IP check completed above; best-effort metadata update only
      if (resolvedIp) {
        const res = await fetch(url, {
          headers: { Authorization: `Basic ${auth}` },
          redirect: 'manual',
          signal: AbortSignal.timeout(4000),
        });
        if (res.ok) this.lastTitleSentToIcecast = title;
      }
    } catch {
      // Metadata update is optional and varies by provider
    }
  }

  public dispose(): void {
    this.relayWantsConnection = false;
    if (this.relayReconnectTimer) {
      clearTimeout(this.relayReconnectTimer);
      this.relayReconnectTimer = null;
    }
    this.relaySocket?.destroy();
    this.relaySocket = null;
    this.stopEncoder();
    for (const client of this.mp3Listeners) {
      try {
        client.res.end();
      } catch {
        // Ignore
      }
    }
    this.mp3Listeners.clear();
  }
}
