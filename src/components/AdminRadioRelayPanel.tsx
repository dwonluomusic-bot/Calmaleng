import { useEffect, useState, type FormEvent } from 'react';
import {
  Antenna,
  Check,
  Copy,
  Download,
  ExternalLink,
  Plug,
  Radio,
  Unplug,
} from 'lucide-react';
import {
  connectAdminRadioRelay,
  disconnectAdminRadioRelay,
  fetchAdminRadioRelay,
  getRadioPublicUrls,
  saveAdminRadioRelay,
  testAdminRadioRelay,
  type RadioExternalStreamConfig,
  type RadioRelayAdminView,
  type RadioRelayPreset,
  type RadioRelayProtocol,
  type RadioRelayStatus,
} from '../services/radioService';

interface AdminRadioRelayPanelProps {
  onNotify?: (msg: string) => void;
}

const PRESET_DEFAULTS: Record<
  RadioRelayPreset,
  {
    label: string;
    host: string;
    port: number;
    mount: string;
    protocol: RadioRelayProtocol;
    useTls: boolean;
    username: string;
  }
> = {
  zeno: {
    label: 'Zeno.fm',
    host: 'source.zeno.fm',
    port: 80,
    mount: '',
    protocol: 'icecast-put',
    useTls: false,
    username: 'source',
  },
  icecast: {
    label: 'Icecast 2.4+',
    host: '',
    port: 8000,
    mount: '/stream',
    protocol: 'icecast-put',
    useTls: false,
    username: 'source',
  },
  shoutcast: {
    label: 'Shoutcast',
    host: '',
    port: 8001,
    mount: '/stream',
    protocol: 'shoutcast',
    useTls: false,
    username: 'source',
  },
  custom: {
    label: 'Custom Server',
    host: '',
    port: 8000,
    mount: '/stream',
    protocol: 'icecast-put',
    useTls: false,
    username: 'source',
  },
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AdminRadioRelayPanel({ onNotify }: AdminRadioRelayPanelProps) {
  const [relay, setRelay] = useState<RadioRelayAdminView>({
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
    hasPassword: false,
    envPasswordOverride: false,
  });
  const [externalStream, setExternalStream] = useState<RadioExternalStreamConfig>({
    publicStreamUrl: '',
    genre: 'African / Community',
    bitrateKbps: 128,
    websiteUrl: '',
    showShareLinks: true,
  });
  const [status, setStatus] = useState<RadioRelayStatus>({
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
  });
  const [passwordDraft, setPasswordDraft] = useState('');
  const [clearPassword, setClearPassword] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'save' | 'test' | 'connect' | 'disconnect' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadRelay = async () => {
    try {
      const data = await fetchAdminRadioRelay();
      setRelay(data.relay);
      setExternalStream(data.externalStream);
      setStatus(data.status);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load external relay settings.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRelay();
    const timer = window.setInterval(() => {
      void fetchAdminRadioRelay()
        .then((data) => setStatus(data.status))
        .catch(() => undefined);
    }, 5000);
    return () => window.clearInterval(timer);
  }, []);

  const urls = getRadioPublicUrls(externalStream.publicStreamUrl || relay.publicStreamUrl);

  const applyPreset = (preset: RadioRelayPreset) => {
    const def = PRESET_DEFAULTS[preset];
    setRelay((prev) => ({
      ...prev,
      preset,
      protocol: def.protocol,
      useTls: def.useTls,
      host: preset === 'zeno' ? def.host : prev.preset === 'zeno' ? '' : prev.host,
      port: def.port,
      mount: def.mount,
      username: def.username,
    }));
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setBusy('save');
    setFeedback(null);
    try {
      const data = await saveAdminRadioRelay({
        relay: {
          preset: relay.preset,
          protocol: relay.protocol,
          useTls: relay.useTls,
          host: relay.host.trim(),
          port: Number(relay.port) || 8000,
          mount: relay.mount.trim(),
          username: relay.username.trim() || 'source',
          publicStreamUrl: relay.publicStreamUrl.trim(),
          autoConnect: relay.autoConnect,
          enabled: relay.enabled,
          ...(passwordDraft.trim() ? { password: passwordDraft.trim() } : {}),
          ...(clearPassword ? { clearPassword: true } : {}),
        },
        externalStream: {
          publicStreamUrl: externalStream.publicStreamUrl.trim() || relay.publicStreamUrl.trim(),
          genre: externalStream.genre.trim() || 'African / Community',
          bitrateKbps: externalStream.bitrateKbps,
          websiteUrl: externalStream.websiteUrl.trim(),
          showShareLinks: externalStream.showShareLinks,
        },
      });
      setRelay(data.relay);
      setExternalStream(data.externalStream);
      setStatus(data.status);
      setPasswordDraft('');
      setClearPassword(false);
      setFeedback({ type: 'ok', text: 'External broadcast and relay settings saved.' });
      onNotify?.('External broadcast settings saved.');
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save relay settings.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleTest = async () => {
    setBusy('test');
    setFeedback(null);
    try {
      const res = await testAdminRadioRelay();
      setFeedback({ type: res.ok ? 'ok' : 'err', text: res.message });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to test connection.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleConnect = async () => {
    setBusy('connect');
    setFeedback(null);
    try {
      const res = await connectAdminRadioRelay();
      setStatus(res.status);
      setFeedback({
        type: res.status.state === 'error' ? 'err' : 'ok',
        text:
          res.status.lastError ||
          (res.status.state === 'live'
            ? 'Relay is LIVE on air!'
            : 'Connecting to external streaming server…'),
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to connect relay.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleDisconnect = async () => {
    setBusy('disconnect');
    setFeedback(null);
    try {
      const res = await disconnectAdminRadioRelay();
      setStatus(res.status);
      setFeedback({ type: 'ok', text: 'External relay disconnected.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to disconnect relay.',
      });
    } finally {
      setBusy(null);
    }
  };

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 2000);
    } catch {
      // Ignore clipboard error
    }
  };

  const isLive = status.state === 'live';

  return (
    <section className="rounded-2xl border border-[#222222] bg-[#0a0a0a] p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Antenna className="h-4 w-4 text-[#fb923c]" aria-hidden="true" />
            On-Air External Broadcast & Relay
          </h3>
          <p className="text-xs text-[#8e98ad] max-w-2xl">
            Stream Wanluo 100.6 FM outside the app as a live MP3 feed for VLC, car radios, website embeds, Zeno.fm/Icecast/Shoutcast relays, and your physical FM transmitter studio encoder.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
          {isLive && <span className="h-2 w-2 rounded-full bg-red-500" aria-hidden="true" />}
          <span className={isLive ? 'font-semibold text-red-400' : 'font-medium text-[#b7c0d1]'}>
            Relay: {status.state === 'live' ? 'On Air' : status.state === 'connecting' ? 'Connecting' : status.state === 'error' ? 'Error' : 'Off'}
          </span>
          <span className="text-[#4b5563]">·</span>
          <span className="text-[#8e98ad]">{status.bitrateKbps} kbps MP3</span>
          <span className="text-[#4b5563]">·</span>
          <span className="text-[#8e98ad]">
            {status.mp3ListenerCount} direct MP3 {status.mp3ListenerCount === 1 ? 'listener' : 'listeners'}
          </span>
          {status.bytesSent > 0 && (
            <>
              <span className="text-[#4b5563]">·</span>
              <span className="text-[#8e98ad]">{formatBytes(status.bytesSent)} sent</span>
            </>
          )}
        </div>
      </div>

      {/* Share & Direct Links */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 border-t border-[#1e1e1e] pt-4">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#b7c0d1]">
            <span>Direct MP3 Stream URL (VLC, Radio Apps & FM STL)</span>
            <span className="flex items-center gap-2">
              <a href={urls.m3uUrl} download className="text-[#fdba74] hover:underline inline-flex items-center gap-1">
                <Download className="h-3 w-3" aria-hidden="true" />
                M3U
              </a>
              <a href={urls.plsUrl} download className="text-[#fdba74] hover:underline inline-flex items-center gap-1">
                <Download className="h-3 w-3" aria-hidden="true" />
                PLS
              </a>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={urls.directMp3Url}
              className="h-9 min-w-0 flex-1 rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white font-mono"
            />
            <button
              type="button"
              onClick={() => void copyText('mp3', urls.directMp3Url)}
              className="h-9 shrink-0 rounded-xl border border-[#333] bg-[#141414] px-3 text-xs font-medium text-white inline-flex items-center gap-1.5 hover:bg-[#1f1f1f]"
            >
              {copiedKey === 'mp3' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedKey === 'mp3' ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#b7c0d1]">
            <span>Standalone Public Listener Page & Embed</span>
            <span className="flex items-center gap-3">
              <a
                href={urls.standaloneUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#fdba74] hover:underline inline-flex items-center gap-1"
              >
                Open /listen <ExternalLink className="h-3 w-3" />
              </a>
              <button
                type="button"
                onClick={() => void copyText('embed', urls.embedCode)}
                className="text-[#fdba74] hover:underline inline-flex items-center gap-1"
              >
                {copiedKey === 'embed' ? 'Embed Copied' : 'Copy Embed'}
              </button>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={urls.standaloneUrl}
              className="h-9 min-w-0 flex-1 rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white font-mono"
            />
            <button
              type="button"
              onClick={() => void copyText('listen', urls.standaloneUrl)}
              className="h-9 shrink-0 rounded-xl border border-[#333] bg-[#141414] px-3 text-xs font-medium text-white inline-flex items-center gap-1.5 hover:bg-[#1f1f1f]"
            >
              {copiedKey === 'listen' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedKey === 'listen' ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
      </div>

      {/* External Stream Server Form */}
      {loading ? (
        <p className="text-xs text-[#8e98ad]">Loading external relay settings…</p>
      ) : (
        <form onSubmit={(e) => void handleSave(e)} className="space-y-4 border-t border-[#1e1e1e] pt-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {(Object.keys(PRESET_DEFAULTS) as RadioRelayPreset[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => applyPreset(key)}
                className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors ${
                  relay.preset === key
                    ? 'bg-[#fb923c] text-[#1f1308]'
                    : 'border border-[#262626] bg-[#050505] text-[#b7c0d1] hover:text-white'
                }`}
              >
                {PRESET_DEFAULTS[key].label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <label className="space-y-1 text-xs text-[#b7c0d1] sm:col-span-5">
              <span>Server Host</span>
              <input
                type="text"
                value={relay.host}
                onChange={(e) => setRelay((prev) => ({ ...prev, host: e.target.value }))}
                placeholder="e.g. source.zeno.fm or radio.yourdomain.com"
                className="h-9 w-full rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white"
              />
            </label>
            <label className="space-y-1 text-xs text-[#b7c0d1] sm:col-span-2">
              <span>Port</span>
              <input
                type="number"
                min={1}
                max={65535}
                value={relay.port}
                onChange={(e) => setRelay((prev) => ({ ...prev, port: Number(e.target.value) || 8000 }))}
                className="h-9 w-full rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white tabular-nums"
              />
            </label>
            <label className="space-y-1 text-xs text-[#b7c0d1] sm:col-span-3">
              <span>Mountpoint</span>
              <input
                type="text"
                value={relay.mount}
                onChange={(e) => setRelay((prev) => ({ ...prev, mount: e.target.value }))}
                placeholder="/stream or /your-mount"
                className="h-9 w-full rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white font-mono"
              />
            </label>
            <label className="space-y-1 text-xs text-[#b7c0d1] sm:col-span-2">
              <span>Protocol</span>
              <select
                value={relay.protocol}
                onChange={(e) => setRelay((prev) => ({ ...prev, protocol: e.target.value as RadioRelayProtocol }))}
                className="h-9 w-full rounded-xl border border-[#262626] bg-[#050505] px-2 text-xs text-white"
              >
                <option value="icecast-put">Icecast PUT</option>
                <option value="icecast-source">Icecast SOURCE</option>
                <option value="shoutcast">Shoutcast</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <label className="space-y-1 text-xs text-[#b7c0d1] sm:col-span-3">
              <span>Username</span>
              <input
                type="text"
                value={relay.username}
                onChange={(e) => setRelay((prev) => ({ ...prev, username: e.target.value }))}
                placeholder="source"
                className="h-9 w-full rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white"
              />
            </label>
            <label className="space-y-1 text-xs text-[#b7c0d1] sm:col-span-4">
              <span>
                Source Password {relay.envPasswordOverride ? '(managed by server env)' : relay.hasPassword ? '(saved)' : ''}
              </span>
              <input
                type="password"
                autoComplete="new-password"
                disabled={relay.envPasswordOverride}
                value={passwordDraft}
                onChange={(e) => {
                  setPasswordDraft(e.target.value);
                  setClearPassword(false);
                }}
                placeholder={relay.hasPassword ? 'Leave blank to keep saved password' : 'Enter source password'}
                className="h-9 w-full rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white disabled:opacity-50"
              />
            </label>
            <label className="space-y-1 text-xs text-[#b7c0d1] sm:col-span-3">
              <span>Genre</span>
              <input
                type="text"
                value={externalStream.genre}
                onChange={(e) => setExternalStream((prev) => ({ ...prev, genre: e.target.value }))}
                placeholder="African / Community"
                className="h-9 w-full rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white"
              />
            </label>
            <label className="space-y-1 text-xs text-[#b7c0d1] sm:col-span-2">
              <span>MP3 Bitrate</span>
              <select
                value={externalStream.bitrateKbps}
                onChange={(e) =>
                  setExternalStream((prev) => ({
                    ...prev,
                    bitrateKbps: Number(e.target.value) as 64 | 96 | 128 | 192,
                  }))
                }
                className="h-9 w-full rounded-xl border border-[#262626] bg-[#050505] px-2 text-xs text-white tabular-nums"
              >
                <option value={64}>64 kbps</option>
                <option value={96}>96 kbps</option>
                <option value={128}>128 kbps</option>
                <option value={192}>192 kbps</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <label className="space-y-1 text-xs text-[#b7c0d1] sm:col-span-8">
              <span>Public Listener Stream URL (optional — e.g. your Zeno.fm or Icecast MP3 listener link)</span>
              <input
                type="url"
                value={externalStream.publicStreamUrl}
                onChange={(e) => {
                  const val = e.target.value;
                  setExternalStream((prev) => ({ ...prev, publicStreamUrl: val }));
                  setRelay((prev) => ({ ...prev, publicStreamUrl: val }));
                }}
                placeholder="https://stream.zeno.fm/your-station-id"
                className="h-9 w-full rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white font-mono"
              />
            </label>
            <label className="space-y-1 text-xs text-[#b7c0d1] sm:col-span-4">
              <span>Station Website URL (optional)</span>
              <input
                type="url"
                value={externalStream.websiteUrl}
                onChange={(e) => setExternalStream((prev) => ({ ...prev, websiteUrl: e.target.value }))}
                placeholder="https://wanluomovies.com"
                className="h-9 w-full rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs text-[#b7c0d1]">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={relay.useTls}
                onChange={(e) => setRelay((prev) => ({ ...prev, useTls: e.target.checked }))}
                className="accent-[#fb923c]"
              />
              Use TLS/SSL
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={relay.autoConnect}
                onChange={(e) => setRelay((prev) => ({ ...prev, autoConnect: e.target.checked }))}
                className="accent-[#fb923c]"
              />
              Auto-connect relay when I go live
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={externalStream.showShareLinks}
                onChange={(e) => setExternalStream((prev) => ({ ...prev, showShareLinks: e.target.checked }))}
                className="accent-[#fb923c]"
              />
              Show external share button to listeners
            </label>
            {relay.hasPassword && !relay.envPasswordOverride && (
              <button
                type="button"
                onClick={() => setClearPassword((prev) => !prev)}
                className="text-[11px] font-medium text-[#fca5a5] hover:underline"
              >
                {clearPassword ? 'Will clear saved password on Save' : 'Clear saved password'}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="submit"
              disabled={busy !== null}
              className="h-9 rounded-full bg-[#fb923c] px-4 text-xs font-bold text-[#1f1308] hover:bg-[#fdba74] disabled:opacity-50"
            >
              {busy === 'save' ? 'Saving…' : 'Save Relay Settings'}
            </button>

            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleTest()}
              className="h-9 rounded-full border border-[#333] bg-[#141414] px-4 text-xs font-semibold text-white hover:bg-[#1f1f1f] disabled:opacity-50"
            >
              {busy === 'test' ? 'Testing…' : 'Test Connection'}
            </button>

            {isLive || status.state === 'connecting' ? (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleDisconnect()}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
              >
                <Unplug className="h-3.5 w-3.5" aria-hidden="true" />
                {busy === 'disconnect' ? 'Stopping…' : 'Disconnect Relay'}
              </button>
            ) : (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleConnect()}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-4 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
              >
                <Plug className="h-3.5 w-3.5" aria-hidden="true" />
                {busy === 'connect' ? 'Connecting…' : 'Connect Relay'}
              </button>
            )}
          </div>

          {(feedback || status.lastError) && (
            <p
              role="status"
              className={`text-xs ${
                feedback?.type === 'ok' && !status.lastError
                  ? 'text-emerald-400'
                  : 'text-rose-400'
              }`}
            >
              {feedback?.text || status.lastError}
            </p>
          )}
        </form>
      )}

      {/* Honest FM Transmitter Feed Note */}
      <div className="rounded-xl border border-[#1f1f1f] bg-[#050505] p-3.5 text-xs text-[#9ca3af] space-y-1">
        <p className="font-semibold text-[#e5e7eb] inline-flex items-center gap-1.5">
          <Radio className="h-3.5 w-3.5 text-[#fb923c]" aria-hidden="true" />
          Physical 100.6 FM Transmitter Studio Feed
        </p>
        <p className="leading-relaxed">
          To put Wanluo 100.6 FM on car and pocket FM radios over the airwaves, point your licensed FM transmitter&apos;s IP audio receiver or studio computer (e.g., BUTT, Barix, or Rocket Broadcaster) to the Direct MP3 Stream URL above (or your Zeno.fm/Icecast public URL). Terrestrial FM broadcasting requires physical transmitter hardware and a valid broadcast license (such as UCC in Uganda).
        </p>
      </div>
    </section>
  );
}
