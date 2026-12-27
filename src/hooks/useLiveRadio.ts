import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_RADIO_STATE,
  fetchRadioState,
  getRadioWsUrl,
  notifyRadioTrackEnded,
  postRadioChatMessage,
  submitRadioSongRequest,
  type PublicRadioState,
  type RadioChatMessage,
} from '../services/radioService';

export interface UseLiveRadioResult {
  state: PublicRadioState;
  isLoading: boolean;
  isConnected: boolean;
  isTunedIn: boolean;
  isPlaying: boolean;
  isBuffering: boolean;
  volume: number;
  isMuted: boolean;
  audioError: string;
  levels: number[];
  toggleListen: () => Promise<void>;
  stopListening: () => void;
  setVolume: (next: number) => void;
  toggleMute: () => void;
  sendChat: (senderName: string, message: string) => Promise<void>;
  sendSongRequest: (input: {
    requesterName: string;
    songTitle: string;
    artist?: string;
    note?: string;
  }) => Promise<void>;
  refreshState: () => Promise<void>;
}

const DEFAULT_BARS = new Array<number>(20).fill(0.12);

export function useLiveRadio(): UseLiveRadioResult {
  const [state, setState] = useState<PublicRadioState>(DEFAULT_RADIO_STATE);
  const [isLoading, setIsLoading] = useState(true);
  const [isConnected, setIsConnected] = useState(false);
  const [isTunedIn, setIsTunedIn] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [volume, setVolumeState] = useState(0.85);
  const [isMuted, setIsMuted] = useState(false);
  const [audioError, setAudioError] = useState('');
  const [levels, setLevels] = useState<number[]>(DEFAULT_BARS);

  const stateRef = useRef(state);
  const isTunedInRef = useRef(isTunedIn);
  const volumeRef = useRef(volume);
  const isMutedRef = useRef(isMuted);
  const serverOffsetMsRef = useRef(0);
  const wsRef = useRef<WebSocket | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const currentAutoDjUrlRef = useRef<string>('');
  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const nextPlayTimeRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const lastLiveAudioAtRef = useRef(0);

  stateRef.current = state;
  isTunedInRef.current = isTunedIn;
  volumeRef.current = volume;
  isMutedRef.current = isMuted;

  const applyServerState = useCallback((next: PublicRadioState) => {
    if (Number.isFinite(next.serverNowMs)) {
      serverOffsetMsRef.current = next.serverNowMs - Date.now();
    }
    setState(next);
  }, []);

  const ensureAudioContext = useCallback((): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      const ctx = new AudioCtx();
      const gain = ctx.createGain();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.72;
      gain.gain.value = isMutedRef.current ? 0 : volumeRef.current;
      gain.connect(analyser);
      analyser.connect(ctx.destination);
      audioCtxRef.current = ctx;
      gainNodeRef.current = gain;
      analyserRef.current = analyser;
      nextPlayTimeRef.current = ctx.currentTime + 0.14;
    }
    if (audioCtxRef.current.state === 'suspended') {
      void audioCtxRef.current.resume().catch(() => undefined);
    }
    return audioCtxRef.current;
  }, []);

  const pauseAutoDjElement = useCallback(() => {
    const el = audioElRef.current;
    if (el) {
      el.pause();
    }
  }, []);

  const syncAutoDjElement = useCallback(
    (nextState: PublicRadioState) => {
      if (typeof window === 'undefined') return;
      if (!isTunedInRef.current || nextState.mode !== 'autodj' || !nextState.currentTrack) {
        pauseAutoDjElement();
        setIsBuffering(false);
        if (nextState.mode !== 'live') {
          setIsPlaying(false);
        }
        return;
      }

      if (!audioElRef.current) {
        const el = new Audio();
        el.preload = 'auto';
        el.onplaying = () => {
          setIsPlaying(true);
          setIsBuffering(false);
          setAudioError('');
        };
        el.onwaiting = () => setIsBuffering(true);
        el.onpause = () => {
          if (stateRef.current.mode === 'autodj' && !isTunedInRef.current) {
            setIsPlaying(false);
          }
        };
        el.onerror = () => {
          setIsBuffering(false);
          setAudioError('Unable to play the current Auto-DJ audio track.');
        };
        el.onended = () => {
          const track = stateRef.current.currentTrack;
          if (track) {
            void notifyRadioTrackEnded(track.id)
              .then(applyServerState)
              .catch(() => undefined);
          }
        };
        audioElRef.current = el;
      }

      const el = audioElRef.current;
      el.volume = isMutedRef.current ? 0 : volumeRef.current;
      el.muted = isMutedRef.current;

      const track = nextState.currentTrack;
      const computeOffsetSec = () => {
        const serverNow = Date.now() + serverOffsetMsRef.current;
        const elapsedSec = Math.max(0, (serverNow - nextState.trackStartedAtMs) / 1000);
        if (el.duration && Number.isFinite(el.duration) && el.duration > 1) {
          return elapsedSec % el.duration;
        }
        if (track.durationSeconds && track.durationSeconds > 1) {
          return elapsedSec % track.durationSeconds;
        }
        return elapsedSec;
      };

      const changedTrack = currentAutoDjUrlRef.current !== track.url;
      if (changedTrack) {
        currentAutoDjUrlRef.current = track.url;
        el.src = track.url;
        setIsBuffering(true);
        el.onloadedmetadata = () => {
          const targetSec = computeOffsetSec();
          if (targetSec > 1 && Number.isFinite(targetSec)) {
            try {
              el.currentTime = Math.min(targetSec, Math.max(0, (el.duration || targetSec) - 1));
            } catch {
              // Ignore seek errors on non-seekable streams
            }
          }
          el.onloadedmetadata = null;
        };
      } else if (el.readyState >= 1 && el.duration && Number.isFinite(el.duration)) {
        const targetSec = computeOffsetSec();
        if (Math.abs(el.currentTime - targetSec) > 8) {
          try {
            el.currentTime = Math.min(targetSec, Math.max(0, el.duration - 1));
          } catch {
            // Ignore seek failure
          }
        }
      }

      if (el.paused) {
        el.play().catch(() => {
          setIsBuffering(false);
          setIsPlaying(false);
          setAudioError('Tap Listen Live to enable audio playback.');
        });
      }
    },
    [applyServerState, pauseAutoDjElement]
  );

  const enqueueLivePcmChunk = useCallback(
    (buffer: ArrayBuffer) => {
      if (!isTunedInRef.current) return;
      const ctx = ensureAudioContext();
      const gain = gainNodeRef.current;
      if (!ctx || !gain) return;
      const sampleCount = Math.floor(buffer.byteLength / 2);
      if (sampleCount <= 0) return;

      const sampleRate = stateRef.current.liveShow?.sampleRate || 16000;
      const view = new Int16Array(buffer, 0, sampleCount);
      const audioBuffer = ctx.createBuffer(1, sampleCount, sampleRate);
      const channel = audioBuffer.getChannelData(0);
      for (let i = 0; i < sampleCount; i += 1) {
        channel[i] = view[i] / 32768;
      }

      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(gain);

      const now = ctx.currentTime;
      if (nextPlayTimeRef.current < now + 0.02 || nextPlayTimeRef.current > now + 1.2) {
        nextPlayTimeRef.current = now + 0.16;
      }
      source.start(nextPlayTimeRef.current);
      nextPlayTimeRef.current += audioBuffer.duration;
      lastLiveAudioAtRef.current = Date.now();
      setIsPlaying(true);
      setIsBuffering(false);
      setAudioError('');
    },
    [ensureAudioContext]
  );

  const refreshState = useCallback(async () => {
    try {
      const next = await fetchRadioState();
      applyServerState(next);
    } catch {
      // Keep current state if transient fetch fails
    } finally {
      setIsLoading(false);
    }
  }, [applyServerState]);

  useEffect(() => {
    void refreshState();
  }, [refreshState]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let active = true;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      if (!active) return;
      const url = getRadioWsUrl('/ws/radio');
      if (!url) return;
      const ws = new WebSocket(url);
      ws.binaryType = 'arraybuffer';
      wsRef.current = ws;

      ws.onopen = () => {
        if (!active) {
          ws.close();
          return;
        }
        attempt = 0;
        setIsConnected(true);
      };

      ws.onmessage = (event) => {
        if (!active) return;
        if (event.data instanceof ArrayBuffer) {
          enqueueLivePcmChunk(event.data);
          return;
        }
        if (typeof event.data !== 'string') return;
        try {
          const msg = JSON.parse(event.data) as {
            type?: string;
            state?: PublicRadioState;
            listenerCount?: number;
            message?: RadioChatMessage;
            id?: string;
          };
          if (msg.type === 'radio:state' && msg.state) {
            applyServerState(msg.state);
          } else if (msg.type === 'radio:listeners' && typeof msg.listenerCount === 'number') {
            setState((prev) => ({ ...prev, listenerCount: msg.listenerCount! }));
          } else if (msg.type === 'radio:chat' && msg.message) {
            const incoming = msg.message;
            setState((prev) => {
              if (prev.chat.some((m) => m.id === incoming.id)) return prev;
              return { ...prev, chat: [...prev.chat, incoming].slice(-80) };
            });
          } else if (msg.type === 'radio:chat:deleted' && msg.id) {
            setState((prev) => ({
              ...prev,
              chat: prev.chat.filter((m) => m.id !== msg.id),
            }));
          }
        } catch {
          // Ignore malformed WS frame
        }
      };

      const scheduleReconnect = () => {
        setIsConnected(false);
        if (wsRef.current === ws) wsRef.current = null;
        if (!active) return;
        const delay = Math.min(10000, 1000 * Math.pow(1.6, attempt));
        attempt += 1;
        reconnectTimer = window.setTimeout(connect, delay);
      };

      ws.onclose = scheduleReconnect;
      ws.onerror = () => {
        try {
          ws.close();
        } catch {
          // Ignore
        }
      };
    };

    connect();
    return () => {
      active = false;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      try {
        wsRef.current?.close();
      } catch {
        // Ignore
      }
      wsRef.current = null;
    };
  }, [applyServerState, enqueueLivePcmChunk]);

  useEffect(() => {
    if (!isTunedIn) {
      pauseAutoDjElement();
      setIsPlaying(false);
      setIsBuffering(false);
      return;
    }
    if (state.mode === 'live') {
      pauseAutoDjElement();
      ensureAudioContext();
      setIsBuffering(Date.now() - lastLiveAudioAtRef.current > 2000);
      return;
    }
    if (state.mode === 'autodj') {
      syncAutoDjElement(state);
      return;
    }
    pauseAutoDjElement();
    setIsPlaying(false);
    setIsBuffering(false);
  }, [isTunedIn, state, ensureAudioContext, pauseAutoDjElement, syncAutoDjElement]);

  useEffect(() => {
    if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = isMuted ? 0 : volume;
    }
    if (audioElRef.current) {
      audioElRef.current.volume = isMuted ? 0 : volume;
      audioElRef.current.muted = isMuted;
    }
  }, [volume, isMuted]);

  useEffect(() => {
    const loop = () => {
      if (isTunedIn && stateRef.current.mode === 'live' && analyserRef.current && !isMutedRef.current) {
        const buf = new Uint8Array(analyserRef.current.frequencyBinCount);
        analyserRef.current.getByteFrequencyData(buf);
        const bars: number[] = [];
        for (let i = 0; i < 20; i += 1) {
          const val = (buf[i] || 0) / 255;
          bars.push(Math.max(0.08, Math.min(1, val * 1.15)));
        }
        setLevels(bars);
      } else if (isTunedIn && stateRef.current.mode === 'autodj' && isPlaying && !isMutedRef.current) {
        const t = performance.now() / 180;
        const bars = Array.from({ length: 20 }, (_, i) => {
          const wave = 0.28 + 0.36 * Math.abs(Math.sin(t + i * 0.52)) * (0.6 + 0.4 * Math.cos(t * 0.4 + i));
          return Math.max(0.1, Math.min(0.92, wave));
        });
        setLevels(bars);
      } else {
        setLevels(DEFAULT_BARS);
      }
      rafRef.current = window.requestAnimationFrame(loop);
    };
    if (isTunedIn) {
      rafRef.current = window.requestAnimationFrame(loop);
    } else {
      setLevels(DEFAULT_BARS);
    }
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [isTunedIn, isPlaying]);

  useEffect(() => {
    return () => {
      pauseAutoDjElement();
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close().catch(() => undefined);
      }
    };
  }, [pauseAutoDjElement]);

  const toggleListen = useCallback(async () => {
    setAudioError('');
    if (isTunedIn) {
      setIsTunedIn(false);
      pauseAutoDjElement();
      setIsPlaying(false);
      setIsBuffering(false);
      return;
    }
    setIsTunedIn(true);
    ensureAudioContext();
    if (stateRef.current.mode === 'live') {
      setIsBuffering(true);
      setIsPlaying(false);
    } else if (stateRef.current.mode === 'autodj') {
      syncAutoDjElement(stateRef.current);
    }
  }, [isTunedIn, ensureAudioContext, pauseAutoDjElement, syncAutoDjElement]);

  const stopListening = useCallback(() => {
    setIsTunedIn(false);
    pauseAutoDjElement();
    setIsPlaying(false);
    setIsBuffering(false);
    setAudioError('');
  }, [pauseAutoDjElement]);

  const setVolume = useCallback((next: number) => {
    const clamped = Math.max(0, Math.min(1, next));
    setVolumeState(clamped);
    if (clamped > 0 && isMutedRef.current) {
      setIsMuted(false);
    }
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => !prev);
  }, []);

  const sendChat = useCallback(async (senderName: string, message: string) => {
    const created = await postRadioChatMessage({ senderName, message });
    setState((prev) => {
      if (prev.chat.some((m) => m.id === created.id)) return prev;
      return { ...prev, chat: [...prev.chat, created].slice(-80) };
    });
  }, []);

  const sendSongRequest = useCallback(
    async (input: {
      requesterName: string;
      songTitle: string;
      artist?: string;
      note?: string;
    }) => {
      await submitRadioSongRequest(input);
    },
    []
  );

  return {
    state,
    isLoading,
    isConnected,
    isTunedIn,
    isPlaying,
    isBuffering,
    volume,
    isMuted,
    audioError,
    levels,
    toggleListen,
    stopListening,
    setVolume,
    toggleMute,
    sendChat,
    sendSongRequest,
    refreshState,
  };
}
