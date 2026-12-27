import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Headphones,
  Mic,
  MicOff,
  Music,
  Plus,
  Radio,
  SkipForward,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { auth } from '../firebase';
import type { CatalogItem } from '../data/catalog';
import {
  DEFAULT_RADIO_STATE,
  RADIO_DAY_LABELS,
  deleteAdminRadioChatMessage,
  deleteAdminRadioRequest,
  fetchAdminRadioRequests,
  fetchRadioState,
  getRadioWsUrl,
  saveAdminRadioConfig,
  saveAdminRadioSchedule,
  skipAdminAutoDjTrack,
  updateAdminRadioRequestStatus,
  type PublicRadioState,
  type RadioPlaylistTrack,
  type RadioScheduleDay,
  type RadioScheduleSlot,
  type RadioSongRequest,
} from '../services/radioService';
import { AdminRadioRelayPanel } from './AdminRadioRelayPanel';

interface AdminRadioPanelProps {
  catalog: CatalogItem[];
  onNotify?: (message: string) => void;
}

const TARGET_SAMPLE_RATE = 16000;

function downsampleToInt16(input: Float32Array, inputSampleRate: number, outputSampleRate: number): Int16Array {
  if (inputSampleRate === outputSampleRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i += 1) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inputSampleRate / outputSampleRate;
  const newLength = Math.floor(input.length / ratio);
  const result = new Int16Array(newLength);
  for (let i = 0; i < newLength; i += 1) {
    const idx = i * ratio;
    const low = Math.floor(idx);
    const high = Math.min(low + 1, input.length - 1);
    const weight = idx - low;
    const sample = input[low] * (1 - weight) + input[high] * weight;
    const clamped = Math.max(-1, Math.min(1, sample));
    result[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  return result;
}

export function AdminRadioPanel({ catalog, onNotify }: AdminRadioPanelProps) {
  const [radioState, setRadioState] = useState<PublicRadioState>(DEFAULT_RADIO_STATE);
  const [requests, setRequests] = useState<RadioSongRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  // Station config draft
  const [stationName, setStationName] = useState('Wanluo 100.6 FM');
  const [frequency, setFrequency] = useState('100.6');
  const [unit, setUnit] = useState<'FM' | 'AM' | 'WEB'>('FM');
  const [tagline, setTagline] = useState('');
  const [autoDjEnabled, setAutoDjEnabled] = useState(true);
  const [playlist, setPlaylist] = useState<RadioPlaylistTrack[]>([]);
  const [schedule, setSchedule] = useState<RadioScheduleSlot[]>([]);

  // Live broadcast mic state
  const [liveTitle, setLiveTitle] = useState('100.6 FM Live Show');
  const [liveHost, setLiveHost] = useState('Wanluo Admin');
  const [isBroadcasting, setIsBroadcasting] = useState(false);
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [isConnectingMic, setIsConnectingMic] = useState(false);

  // Add track draft
  const [newTrackTitle, setNewTrackTitle] = useState('');
  const [newTrackArtist, setNewTrackArtist] = useState('');
  const [newTrackUrl, setNewTrackUrl] = useState('');
  const [newTrackDuration, setNewTrackDuration] = useState('');
  const [selectedCatalogMusicId, setSelectedCatalogMusicId] = useState('');

  // Add schedule slot draft
  const [slotTitle, setSlotTitle] = useState('');
  const [slotHost, setSlotHost] = useState('');
  const [slotDay, setSlotDay] = useState<RadioScheduleDay>('daily');
  const [slotStart, setSlotStart] = useState('18:00');
  const [slotEnd, setSlotEnd] = useState('21:00');
  const [slotDesc, setSlotDesc] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const isMicMutedRef = useRef(false);
  const isBroadcastingRef = useRef(false);

  isMicMutedRef.current = isMicMuted;
  isBroadcastingRef.current = isBroadcasting;

  const catalogMusicItems = useMemo(
    () => catalog.filter((item) => item.type === 'music' && (item.streamUrl || '').trim().length > 0),
    [catalog]
  );

  const flash = useCallback(
    (msg: string) => {
      setStatusMsg(msg);
      onNotify?.(msg);
      window.setTimeout(() => {
        setStatusMsg((curr) => (curr === msg ? '' : curr));
      }, 3000);
    },
    [onNotify]
  );

  const hydrateDraftFromState = useCallback((next: PublicRadioState) => {
    setRadioState(next);
    setStationName(next.station.name);
    setFrequency(next.station.frequency);
    setUnit(next.station.unit);
    setTagline(next.station.tagline);
    setAutoDjEnabled(next.station.autoDjEnabled);
    setPlaylist(next.station.playlist);
    setSchedule(next.schedule);
  }, []);

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const [st, reqs] = await Promise.all([
        fetchRadioState(),
        fetchAdminRadioRequests().catch(() => [] as RadioSongRequest[]),
      ]);
      hydrateDraftFromState(st);
      setRequests(reqs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load radio studio data.');
    } finally {
      setIsLoading(false);
    }
  }, [hydrateDraftFromState]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Connect authenticated admin studio WebSocket for live updates + broadcasting
  useEffect(() => {
    let active = true;
    const connectAdminWs = async () => {
      try {
        await auth.authStateReady();
        const user = auth.currentUser;
        if (!user || !active) return;
        const idToken = await user.getIdToken(false);
        const ws = new WebSocket(getRadioWsUrl('/ws/radio-broadcast'));
        wsRef.current = ws;

        ws.onopen = () => {
          ws.send(JSON.stringify({ type: 'auth', idToken }));
        };

        ws.onmessage = (event) => {
          if (!active || typeof event.data !== 'string') return;
          try {
            const msg = JSON.parse(event.data) as {
              type?: string;
              state?: PublicRadioState;
              requests?: RadioSongRequest[];
              request?: RadioSongRequest;
              id?: string;
              listenerCount?: number;
              message?: { id: string; senderName: string; message: string; isHost?: boolean; createdAtMs: number };
              error?: string;
            };
            if (msg.type === 'auth:ok' && msg.state) {
              setRadioState(msg.state);
              if (Array.isArray(msg.requests)) {
                setRequests([...msg.requests].sort((a, b) => b.createdAtMs - a.createdAtMs));
              }
            } else if (msg.type === 'auth:error') {
              setError(msg.error || 'Admin broadcast authentication failed.');
            } else if (msg.type === 'radio:state' && msg.state) {
              setRadioState(msg.state);
            } else if (msg.type === 'radio:listeners' && typeof msg.listenerCount === 'number') {
              setRadioState((prev) => ({ ...prev, listenerCount: msg.listenerCount! }));
            } else if (msg.type === 'radio:request' && msg.request) {
              const incoming = msg.request;
              setRequests((prev) =>
                prev.some((r) => r.id === incoming.id) ? prev : [incoming, ...prev]
              );
            } else if (msg.type === 'radio:request:updated' && msg.request) {
              const updated = msg.request;
              setRequests((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
            } else if (msg.type === 'radio:request:deleted' && msg.id) {
              setRequests((prev) => prev.filter((r) => r.id !== msg.id));
            } else if (msg.type === 'radio:chat' && msg.message) {
              const incoming = msg.message;
              setRadioState((prev) =>
                prev.chat.some((m) => m.id === incoming.id)
                  ? prev
                  : { ...prev, chat: [...prev.chat, incoming].slice(-80) }
              );
            } else if (msg.type === 'radio:chat:deleted' && msg.id) {
              setRadioState((prev) => ({
                ...prev,
                chat: prev.chat.filter((m) => m.id !== msg.id),
              }));
            }
          } catch {
            // Ignore malformed WS message
          }
        };

        ws.onclose = () => {
          if (wsRef.current === ws) wsRef.current = null;
        };
      } catch {
        // Ignore auth error during unmount
      }
    };

    void connectAdminWs();
    return () => {
      active = false;
      try {
        wsRef.current?.close();
      } catch {
        // Ignore
      }
      wsRef.current = null;
    };
  }, []);

  const stopMicCapture = useCallback((notifyServer = true) => {
    if (notifyServer && wsRef.current?.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(JSON.stringify({ type: 'broadcast:stop' }));
      } catch {
        // Ignore
      }
    }
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // Ignore
      }
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    setIsBroadcasting(false);
    setIsConnectingMic(false);
    setMicLevel(0);
  }, []);

  useEffect(() => {
    return () => stopMicCapture(true);
  }, [stopMicCapture]);

  const startLiveBroadcast = async () => {
    setError('');
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setError('Broadcast studio socket is not connected yet. Wait a moment and try again.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Your browser does not support live microphone broadcasting.');
      return;
    }

    setIsConnectingMic(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        throw new Error('Web Audio API is unavailable in this browser.');
      }
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      ws.send(
        JSON.stringify({
          type: 'broadcast:start',
          title: liveTitle.trim() || `${frequency} ${unit} Live Show`,
          host: liveHost.trim() || 'Wanluo Admin',
          muted: isMicMutedRef.current,
          sampleRate: TARGET_SAMPLE_RATE,
        })
      );

      processor.onaudioprocess = (event) => {
        if (!isBroadcastingRef.current) return;
        const input = event.inputBuffer.getChannelData(0);
        let sumSq = 0;
        for (let i = 0; i < input.length; i += 1) {
          sumSq += input[i] * input[i];
        }
        const rms = Math.sqrt(sumSq / Math.max(1, input.length));
        setMicLevel(isMicMutedRef.current ? 0 : Math.min(1, rms * 3.8));

        if (!isMicMutedRef.current && wsRef.current?.readyState === WebSocket.OPEN) {
          const pcm16 = downsampleToInt16(input, ctx.sampleRate, TARGET_SAMPLE_RATE);
          const packet = new ArrayBuffer(pcm16.byteLength);
          new Int16Array(packet).set(pcm16);
          wsRef.current.send(packet);
        }
      };

      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;
      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(ctx.destination);
      setIsBroadcasting(true);
      flash('You are LIVE on Wanluo 100.6 FM!');
    } catch (err) {
      stopMicCapture(false);
      setError(
        err instanceof Error
          ? err.message
          : 'Microphone access was denied. Allow mic permission to go live.'
      );
    } finally {
      setIsConnectingMic(false);
    }
  };

  const handleToggleMuteMic = () => {
    const next = !isMicMuted;
    setIsMicMuted(next);
    if (isBroadcasting && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'broadcast:update',
          muted: next,
        })
      );
    }
  };

  const handleSaveStationConfig = async (nextPlaylist = playlist, nextAutoDj = autoDjEnabled) => {
    setError('');
    try {
      const updated = await saveAdminRadioConfig({
        name: stationName.trim() || 'Wanluo 100.6 FM',
        frequency: frequency.trim() || '100.6',
        unit,
        tagline: tagline.trim(),
        autoDjEnabled: nextAutoDj,
        playlist: nextPlaylist,
      });
      hydrateDraftFromState(updated);
      flash('Station settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save station settings.');
    }
  };

  const handleAddCatalogTrack = () => {
    const item = catalogMusicItems.find((m) => m.id === selectedCatalogMusicId);
    if (!item || !item.streamUrl) return;
    const track: RadioPlaylistTrack = {
      id: `cat-${item.id}`,
      title: item.title.slice(0, 100),
      artist: (item.artist || 'Wanluo Music').slice(0, 80),
      url: item.streamUrl,
      coverUrl: item.poster || undefined,
    };
    if (playlist.some((t) => t.id === track.id)) {
      setError('That track is already in the Auto-DJ playlist.');
      return;
    }
    setPlaylist((prev) => [...prev, track]);
    setSelectedCatalogMusicId('');
    setError('');
  };

  const handleAddCustomTrack = (e: FormEvent) => {
    e.preventDefault();
    const url = newTrackUrl.trim();
    if (!url) {
      setError('Enter a valid audio stream or MP3 URL.');
      return;
    }
    const dur = Number(newTrackDuration);
    const track: RadioPlaylistTrack = {
      id: `trk-${Date.now().toString(36)}`,
      title: newTrackTitle.trim().slice(0, 100) || 'Untitled Track',
      artist: newTrackArtist.trim().slice(0, 80) || 'Wanluo 100.6 FM',
      url,
      ...(Number.isFinite(dur) && dur >= 5 ? { durationSeconds: Math.round(dur) } : {}),
    };
    setPlaylist((prev) => [...prev, track]);
    setNewTrackTitle('');
    setNewTrackArtist('');
    setNewTrackUrl('');
    setNewTrackDuration('');
    setError('');
  };

  const moveTrack = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= playlist.length) return;
    setPlaylist((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleAddScheduleSlot = (e: FormEvent) => {
    e.preventDefault();
    if (!slotTitle.trim()) return;
    const slot: RadioScheduleSlot = {
      id: `slot-${Date.now().toString(36)}`,
      title: slotTitle.trim().slice(0, 80),
      host: slotHost.trim().slice(0, 60) || 'Wanluo Studio',
      day: slotDay,
      startTime: slotStart,
      endTime: slotEnd,
      description: slotDesc.trim().slice(0, 200),
    };
    setSchedule((prev) => [...prev, slot]);
    setSlotTitle('');
    setSlotHost('');
    setSlotDesc('');
  };

  const handleSaveSchedule = async () => {
    setError('');
    try {
      const updated = await saveAdminRadioSchedule(schedule);
      setSchedule(updated.schedule);
      setRadioState(updated);
      flash('Show schedule updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save schedule.');
    }
  };

  const handleSkipTrack = async (index?: number) => {
    setError('');
    try {
      const updated = await skipAdminAutoDjTrack(index);
      setRadioState(updated);
      flash('Switched Auto-DJ track.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to skip track.');
    }
  };

  const handleRequestStatus = async (id: string, status: 'played' | 'dismissed') => {
    try {
      const updated = await updateAdminRadioRequestStatus(id, status);
      setRequests((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update song request.');
    }
  };

  const handleDeleteRequest = async (id: string) => {
    try {
      await deleteAdminRadioRequest(id);
      setRequests((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete song request.');
    }
  };

  const handleDeleteChat = async (id: string) => {
    try {
      await deleteAdminRadioChatMessage(id);
      setRadioState((prev) => ({
        ...prev,
        chat: prev.chat.filter((m) => m.id !== id),
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove chat message.');
    }
  };

  return (
    <div className="space-y-6">
      {(error || statusMsg) && (
        <div
          role={error ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-2.5 text-xs font-medium ${
            error
              ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
              : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
          }`}
        >
          {error || statusMsg}
        </div>
      )}

      {/* ON-AIR MIC BROADCAST CONSOLE */}
      <section className="rounded-2xl border border-[#222222] bg-[#0a0a0a] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h3 className="font-display text-lg font-bold text-white inline-flex items-center gap-2">
              <Radio className="h-5 w-5 text-[#fb923c]" aria-hidden="true" />
              <span>
                {stationName} · {frequency} {unit} Broadcast Studio
              </span>
            </h3>
            <p className="text-xs text-[#8e98ad]">
              {radioState.mode === 'live'
                ? 'Live microphone broadcast is active for all listeners.'
                : radioState.mode === 'autodj'
                ? `Auto-DJ fallback is playing: ${radioState.currentTrack?.title || 'playlist'}`
                : 'Station is on standby. Go live or add tracks to Auto-DJ.'}
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-[#b7c0d1] tabular-nums">
            <Headphones className="h-4 w-4 text-[#fb923c]" aria-hidden="true" />
            <span>
              {radioState.listenerCount} {radioState.listenerCount === 1 ? 'listener' : 'listeners'} tuned in
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="radio-live-title" className="text-xs text-[#b7c0d1]">
              Live Show Title
            </label>
            <input
              id="radio-live-title"
              type="text"
              maxLength={80}
              value={liveTitle}
              onChange={(e) => setLiveTitle(e.target.value)}
              className="h-10 w-full rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white focus:border-[#fb923c] focus:outline-none"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="radio-live-host" className="text-xs text-[#b7c0d1]">
              Host Name
            </label>
            <input
              id="radio-live-host"
              type="text"
              maxLength={60}
              value={liveHost}
              onChange={(e) => setLiveHost(e.target.value)}
              className="h-10 w-full rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white focus:border-[#fb923c] focus:outline-none"
            />
          </div>
        </div>

        {/* Live mic level meter */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-[#8e98ad]">
            <span>Microphone Input Level</span>
            <span className="tabular-nums">{isBroadcasting ? `${Math.round(micLevel * 100)}%` : 'Off air'}</span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#1a1a1a]">
            <div
              className={`h-full rounded-full transition-all duration-100 ${
                isMicMuted ? 'bg-amber-500/60' : isBroadcasting ? 'bg-gradient-to-r from-emerald-500 via-[#fb923c] to-red-500' : 'bg-[#333]'
              }`}
              style={{ width: `${isBroadcasting ? Math.max(3, Math.round(micLevel * 100)) : 0}%` }}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!isBroadcasting ? (
            <button
              type="button"
              disabled={isConnectingMic || isLoading}
              onClick={() => void startLiveBroadcast()}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-[#fb923c] px-5 text-xs font-bold text-[#1f1308] hover:bg-[#fdba74] disabled:opacity-50 transition-colors"
            >
              <Mic className="h-4 w-4" aria-hidden="true" />
              <span>{isConnectingMic ? 'Starting mic…' : 'Go Live (Mic)'}</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => stopMicCapture(true)}
                className="inline-flex h-10 items-center gap-2 rounded-full bg-red-600 px-5 text-xs font-bold text-white hover:bg-red-500 transition-colors"
              >
                <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>End Broadcast</span>
              </button>
              <button
                type="button"
                onClick={handleToggleMuteMic}
                className="inline-flex h-10 items-center gap-2 rounded-full border border-[#333] bg-[#141414] px-4 text-xs font-semibold text-white hover:bg-[#1f1f1f] transition-colors"
              >
                {isMicMuted ? (
                  <>
                    <MicOff className="h-4 w-4 text-amber-400" aria-hidden="true" />
                    <span>Unmute Mic</span>
                  </>
                ) : (
                  <>
                    <Mic className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                    <span>Mute Mic</span>
                  </>
                )}
              </button>
            </>
          )}
          <span className="text-[11px] text-[#7c869a]">
            When you end your broadcast, listeners return automatically to Auto-DJ.
          </span>
        </div>
      </section>

      {/* STATION DETAILS & AUTO-DJ PLAYLIST */}
      <section className="rounded-2xl border border-[#222222] bg-[#0a0a0a] p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-white">Station Identity &amp; Auto-DJ Playlist</h3>
          <button
            type="button"
            onClick={() => void handleSaveStationConfig()}
            className="h-9 rounded-full bg-[#fb923c] px-4 text-xs font-bold text-[#1f1308] hover:bg-[#fdba74] transition-colors"
          >
            Save Station &amp; Playlist
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <input
            type="text"
            maxLength={80}
            value={stationName}
            onChange={(e) => setStationName(e.target.value)}
            placeholder="Station name"
            aria-label="Station name"
            className="h-10 rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white sm:col-span-2"
          />
          <input
            type="text"
            maxLength={16}
            value={frequency}
            onChange={(e) => setFrequency(e.target.value)}
            placeholder="100.6"
            aria-label="Station frequency"
            className="h-10 rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white tabular-nums"
          />
          <select
            value={unit}
            onChange={(e) => setUnit(e.target.value as 'FM' | 'AM' | 'WEB')}
            aria-label="Frequency unit"
            className="h-10 rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white"
          >
            <option value="FM">FM</option>
            <option value="AM">AM</option>
            <option value="WEB">WEB</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <input
            type="text"
            maxLength={160}
            value={tagline}
            onChange={(e) => setTagline(e.target.value)}
            placeholder="Station tagline"
            aria-label="Station tagline"
            className="h-10 flex-1 min-w-[220px] rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white"
          />
          <label className="inline-flex items-center gap-2 text-xs text-[#d1d5db] cursor-pointer">
            <input
              type="checkbox"
              checked={autoDjEnabled}
              onChange={(e) => setAutoDjEnabled(e.target.checked)}
              className="accent-[#fb923c]"
            />
            <span>Enable Auto-DJ fallback</span>
          </label>
          {playlist.length > 0 && (
            <button
              type="button"
              onClick={() => void handleSkipTrack()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#2b2b2b] bg-[#141414] px-3 text-xs text-white hover:bg-[#1f1f1f]"
            >
              <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Skip Track</span>
            </button>
          )}
        </div>

        {/* Add from existing Music catalog */}
        {catalogMusicItems.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedCatalogMusicId}
              onChange={(e) => setSelectedCatalogMusicId(e.target.value)}
              className="h-9 flex-1 min-w-[220px] rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white"
            >
              <option value="">Add a song from catalog…</option>
              {catalogMusicItems.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title} — {m.artist || 'Wanluo Music'}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!selectedCatalogMusicId}
              onClick={handleAddCatalogTrack}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#333] bg-[#141414] px-3 text-xs text-white hover:bg-[#1f1f1f] disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Song</span>
            </button>
          </div>
        )}

        {/* Add custom audio URL */}
        <form onSubmit={handleAddCustomTrack} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
          <input
            type="text"
            value={newTrackTitle}
            onChange={(e) => setNewTrackTitle(e.target.value)}
            placeholder="Track title"
            className="h-9 rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white sm:col-span-3"
          />
          <input
            type="text"
            value={newTrackArtist}
            onChange={(e) => setNewTrackArtist(e.target.value)}
            placeholder="Artist"
            className="h-9 rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white sm:col-span-2"
          />
          <input
            type="url"
            value={newTrackUrl}
            onChange={(e) => setNewTrackUrl(e.target.value)}
            placeholder="https://... audio/mp3 URL"
            className="h-9 rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white sm:col-span-4"
          />
          <input
            type="number"
            min={5}
            max={14400}
            value={newTrackDuration}
            onChange={(e) => setNewTrackDuration(e.target.value)}
            placeholder="Sec"
            aria-label="Track duration in seconds"
            className="h-9 rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white tabular-nums sm:col-span-1"
          />
          <button
            type="submit"
            className="inline-flex h-9 items-center justify-center gap-1 rounded-xl border border-[#333] bg-[#141414] px-3 text-xs font-medium text-white hover:bg-[#1f1f1f] sm:col-span-2"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add URL</span>
          </button>
        </form>

        {/* Track list */}
        {playlist.length === 0 ? (
          <p className="text-xs text-[#7c869a] py-2">
            No Auto-DJ tracks added yet. Add songs above and click Save Station &amp; Playlist.
          </p>
        ) : (
          <ul className="divide-y divide-[#1e1e1e] rounded-xl border border-[#1f1f1f] bg-[#050505]">
            {playlist.map((track, idx) => {
              const isCurrent = radioState.mode === 'autodj' && radioState.currentTrackIndex === idx;
              return (
                <li key={track.id} className="flex items-center gap-3 px-3 py-2.5 text-xs">
                  <span className="w-6 text-[#6d778a] tabular-nums">{idx + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className={`truncate font-medium ${isCurrent ? 'text-[#fb923c]' : 'text-white'}`}>
                      {track.title} {isCurrent ? '· Playing' : ''}
                    </p>
                    <p className="truncate text-[11px] text-[#7c869a]">
                      {track.artist}
                      {track.durationSeconds ? ` · ${track.durationSeconds}s` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleSkipTrack(idx)}
                      className="h-8 rounded-lg bg-[#141414] px-2 text-[11px] text-[#b7c0d1] hover:text-white"
                    >
                      Play
                    </button>
                    <button
                      type="button"
                      onClick={() => moveTrack(idx, -1)}
                      aria-label="Move track up"
                      className="h-8 w-8 flex items-center justify-center rounded-lg bg-[#141414] text-[#94a3b8] hover:text-white"
                    >
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveTrack(idx, 1)}
                      aria-label="Move track down"
                      className="h-8 w-8 flex items-center justify-center rounded-lg bg-[#141414] text-[#94a3b8] hover:text-white"
                    >
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPlaylist((prev) => prev.filter((t) => t.id !== track.id))}
                      aria-label="Remove track"
                      className="h-8 w-8 flex items-center justify-center rounded-lg bg-[#25171c] text-[#fca5a5] hover:bg-[#351f26]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* REQUEST INBOX + CHAT MODERATION */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-[#222222] bg-[#0a0a0a] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-white inline-flex items-center gap-2">
              <Music className="h-4 w-4 text-[#fb923c]" aria-hidden="true" />
              <span>Song Requests</span>
            </h3>
            <span className="text-xs text-[#7c869a] tabular-nums">
              {requests.filter((r) => r.status === 'pending').length} pending
            </span>
          </div>

          {requests.length === 0 ? (
            <p className="text-xs text-[#7c869a] py-4">No listener song requests yet.</p>
          ) : (
            <ul className="max-h-[300px] overflow-y-auto divide-y divide-[#1e1e1e]">
              {requests.map((req) => (
                <li key={req.id} className="py-3 flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-semibold text-white">
                      {req.songTitle}
                      {req.artist ? ` — ${req.artist}` : ''}
                    </p>
                    <p className="text-[#8e98ad]">
                      From {req.requesterName} · <span className="capitalize">{req.status}</span>
                    </p>
                    {req.note && <p className="text-[#b7c0d1]">{req.note}</p>}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {req.status === 'pending' && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleRequestStatus(req.id, 'played')}
                          aria-label="Mark request played"
                          className="h-8 w-8 flex items-center justify-center rounded-lg bg-[#162721] text-[#34d399]"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRequestStatus(req.id, 'dismissed')}
                          aria-label="Dismiss request"
                          className="h-8 w-8 flex items-center justify-center rounded-lg bg-[#1f1f1f] text-[#94a3b8]"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDeleteRequest(req.id)}
                      aria-label="Delete request"
                      className="h-8 w-8 flex items-center justify-center rounded-lg bg-[#25171c] text-[#fca5a5]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-[#222222] bg-[#0a0a0a] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-white">Live Chat Moderation</h3>
            <span className="text-xs text-[#7c869a] tabular-nums">{radioState.chat.length} messages</span>
          </div>

          {radioState.chat.length === 0 ? (
            <p className="text-xs text-[#7c869a] py-4">No chat messages yet.</p>
          ) : (
            <ul className="max-h-[300px] overflow-y-auto divide-y divide-[#1e1e1e]">
              {[...radioState.chat].reverse().map((msg) => (
                <li key={msg.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-medium text-white">
                      {msg.senderName} {msg.isHost ? '· Host' : ''}
                    </p>
                    <p className="text-[#b7c0d1] break-words">{msg.message}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteChat(msg.id)}
                    aria-label="Delete chat message"
                    className="h-8 w-8 shrink-0 flex items-center justify-center rounded-lg bg-[#25171c] text-[#fca5a5]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* SHOW SCHEDULE EDITOR */}
      <section className="rounded-2xl border border-[#222222] bg-[#0a0a0a] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-white">Show Schedule (EAT)</h3>
          <button
            type="button"
            onClick={() => void handleSaveSchedule()}
            className="h-9 rounded-full bg-[#fb923c] px-4 text-xs font-bold text-[#1f1308] hover:bg-[#fdba74]"
          >
            Save Schedule
          </button>
        </div>

        <form onSubmit={handleAddScheduleSlot} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
          <input
            type="text"
            value={slotTitle}
            onChange={(e) => setSlotTitle(e.target.value)}
            placeholder="Show title"
            className="h-9 rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white sm:col-span-3"
          />
          <input
            type="text"
            value={slotHost}
            onChange={(e) => setSlotHost(e.target.value)}
            placeholder="Host"
            className="h-9 rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white sm:col-span-2"
          />
          <select
            value={slotDay}
            onChange={(e) => setSlotDay(e.target.value as RadioScheduleDay)}
            className="h-9 rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white sm:col-span-2"
          >
            {Object.entries(RADIO_DAY_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
          <input
            type="time"
            value={slotStart}
            onChange={(e) => setSlotStart(e.target.value)}
            aria-label="Start time"
            className="h-9 rounded-xl border border-[#262626] bg-[#050505] px-2 text-xs text-white sm:col-span-2"
          />
          <input
            type="time"
            value={slotEnd}
            onChange={(e) => setSlotEnd(e.target.value)}
            aria-label="End time"
            className="h-9 rounded-xl border border-[#262626] bg-[#050505] px-2 text-xs text-white sm:col-span-2"
          />
          <button
            type="submit"
            className="inline-flex h-9 items-center justify-center rounded-xl border border-[#333] bg-[#141414] px-2 text-xs text-white hover:bg-[#1f1f1f] sm:col-span-1"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
          <input
            type="text"
            value={slotDesc}
            onChange={(e) => setSlotDesc(e.target.value)}
            placeholder="Short show description (optional)"
            className="h-9 rounded-xl border border-[#262626] bg-[#050505] px-3 text-xs text-white sm:col-span-12"
          />
        </form>

        <ul className="divide-y divide-[#1e1e1e] rounded-xl border border-[#1f1f1f] bg-[#050505]">
          {schedule.map((slot) => (
            <li key={slot.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs">
              <div className="min-w-0">
                <p className="font-semibold text-white">{slot.title}</p>
                <p className="text-[11px] text-[#8e98ad] tabular-nums">
                  {RADIO_DAY_LABELS[slot.day]} · {slot.startTime}–{slot.endTime} · {slot.host}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSchedule((prev) => prev.filter((s) => s.id !== slot.id))}
                aria-label="Remove schedule slot"
                className="h-8 w-8 shrink-0 flex items-center justify-center rounded-lg bg-[#25171c] text-[#fca5a5]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </section>

      <AdminRadioRelayPanel onNotify={onNotify} />
    </div>
  );
}
