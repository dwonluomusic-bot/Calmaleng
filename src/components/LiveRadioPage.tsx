import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Clock,
  Headphones,
  MessageSquare,
  Mic,
  Music,
  Play,
  Radio,
  Send,
  Share2,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import studioHeroImg from '../assets/images/wanluo_radio_studio_1798412193606.jpg';
import {
  RADIO_DAY_LABELS,
  isScheduleSlotActiveNow,
} from '../services/radioService';
import type { UseLiveRadioResult } from '../hooks/useLiveRadio';
import { RadioShareDrawer } from './RadioShareDrawer';

interface LiveRadioPageProps {
  radio: UseLiveRadioResult;
  user: User | null;
  isAdmin?: boolean;
  onOpenAdminStudio?: () => void;
}

const GUEST_NAME_KEY = 'wanluo-radio-guest-name';

function readGuestName(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(GUEST_NAME_KEY) || '';
  } catch {
    return '';
  }
}

function saveGuestName(name: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (name.trim()) window.localStorage.setItem(GUEST_NAME_KEY, name.trim().slice(0, 40));
  } catch {
    // Ignore storage quota errors
  }
}

function formatMessageTime(ms: number): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return '';
  }
}

export function LiveRadioPage({
  radio,
  user,
  isAdmin = false,
  onOpenAdminStudio,
}: LiveRadioPageProps) {
  const { state, isTunedIn, isPlaying, isBuffering, volume, isMuted, audioError, levels } = radio;
  const [activeTab, setActiveTab] = useState<'chat' | 'request'>('chat');
  const [senderName, setSenderName] = useState(() => user?.displayName || readGuestName());
  const [chatText, setChatText] = useState('');
  const [chatError, setChatError] = useState('');
  const [isSendingChat, setIsSendingChat] = useState(false);

  const [songTitle, setSongTitle] = useState('');
  const [songArtist, setSongArtist] = useState('');
  const [songNote, setSongNote] = useState('');
  const [reqFeedback, setReqFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [isSendingReq, setIsSendingReq] = useState(false);
  const [heroFailed, setHeroFailed] = useState(false);
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (user?.displayName && !senderName) {
      setSenderName(user.displayName);
    }
  }, [user?.displayName, senderName]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (activeTab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [state.chat.length, activeTab]);

  const nowDate = useMemo(() => new Date(nowTick), [nowTick]);

  const activeShowSlot = useMemo(
    () => state.schedule.find((slot) => isScheduleSlotActiveNow(slot, nowDate)) || null,
    [state.schedule, nowDate]
  );

  const upNextTracks = useMemo(() => {
    const list = state.station.playlist;
    if (list.length <= 1) return [];
    const ordered: typeof list = [];
    for (let i = 1; i <= Math.min(4, list.length - 1); i += 1) {
      ordered.push(list[(state.currentTrackIndex + i) % list.length]);
    }
    return ordered;
  }, [state.station.playlist, state.currentTrackIndex]);

  const isLiveHost = state.mode === 'live' && Boolean(state.liveShow);
  const isAutoDj = state.mode === 'autodj' && Boolean(state.currentTrack);

  const headlineTitle = isLiveHost
    ? state.liveShow!.title
    : isAutoDj
    ? state.currentTrack!.title
    : activeShowSlot?.title || `${state.station.frequency} ${state.station.unit} Studio`;

  const headlineSubtitle = isLiveHost
    ? `Hosted live by ${state.liveShow!.host}${state.liveShow!.hostMuted ? ' · Mic muted' : ''}`
    : isAutoDj
    ? `${state.currentTrack!.artist} · Auto-DJ`
    : state.station.tagline || 'Waiting for live host or Auto-DJ playlist.';

  const statusText = isLiveHost
    ? 'On Air · Live Host'
    : isAutoDj
    ? 'Auto-DJ · Playing'
    : 'Standby · Off Air';

  const handleChatSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanMsg = chatText.trim();
    if (!cleanMsg) return;
    const resolvedName = (senderName.trim() || user?.displayName || 'Listener').slice(0, 40);
    if (!user?.displayName && senderName.trim()) saveGuestName(senderName);
    setChatError('');
    setIsSendingChat(true);
    try {
      await radio.sendChat(resolvedName, cleanMsg);
      setChatText('');
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setIsSendingChat(false);
    }
  };

  const handleRequestSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanTitle = songTitle.trim();
    if (!cleanTitle) {
      setReqFeedback({ type: 'error', text: 'Enter the song title you want played.' });
      return;
    }
    const resolvedName = (senderName.trim() || user?.displayName || 'Listener').slice(0, 40);
    if (!user?.displayName && senderName.trim()) saveGuestName(senderName);
    setReqFeedback(null);
    setIsSendingReq(true);
    try {
      await radio.sendSongRequest({
        requesterName: resolvedName,
        songTitle: cleanTitle,
        artist: songArtist.trim(),
        note: songNote.trim(),
      });
      setSongTitle('');
      setSongArtist('');
      setSongNote('');
      setReqFeedback({ type: 'ok', text: 'Song request sent straight to the admin studio.' });
    } catch (err) {
      setReqFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to submit song request.',
      });
    } finally {
      setIsSendingReq(false);
    }
  };

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 pb-8 pt-2 sm:pt-4">
      {/* DOMINANT TUNER STAGE */}
      <section className="relative overflow-hidden rounded-3xl border border-subtle bg-[#120d09] text-white">
        {!heroFailed ? (
          <img
            src={studioHeroImg}
            alt="Wanluo 100.6 FM broadcast studio"
            referrerPolicy="no-referrer"
            onError={() => setHeroFailed(true)}
            className="absolute inset-0 h-full w-full object-cover object-center opacity-55"
          />
        ) : (
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-br from-[#2b170b] via-[#17110d] to-[#0a0a0c]"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/60 to-black/35"
        />

        <div className="relative z-10 flex flex-col gap-6 p-5 sm:p-8 lg:p-10">
          {/* Station Identity Row (unboxed metadata) */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-zinc-200">
              {isLiveHost && (
                <span className="inline-block h-2 w-2 rounded-full bg-red-500" aria-hidden="true" />
              )}
              <span className={isLiveHost ? 'font-semibold text-red-300' : 'font-medium text-zinc-100'}>
                {statusText}
              </span>
              <span aria-hidden="true" className="text-zinc-400">·</span>
              <span className="text-zinc-300 inline-flex items-center gap-1.5 tabular-nums">
                <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
                {state.listenerCount} {state.listenerCount === 1 ? 'listener' : 'listeners'}
              </span>
              <span aria-hidden="true" className="text-zinc-400 hidden sm:inline">·</span>
              <span className="text-zinc-300 hidden sm:inline">Free live stream</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {state.externalStream?.showShareLinks !== false && (
                <button
                  type="button"
                  onClick={() => setIsShareOpen(true)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-white/25 bg-black/45 px-4 py-2 text-xs font-semibold text-white hover:bg-black/65 transition-colors whitespace-nowrap shrink-0"
                >
                  <Share2 className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                  <span>Listen Outside</span>
                </button>
              )}

              {isAdmin && onOpenAdminStudio && (
                <button
                  type="button"
                  onClick={onOpenAdminStudio}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-white/25 bg-black/45 px-4 py-2 text-xs font-semibold text-white hover:bg-black/65 transition-colors whitespace-nowrap shrink-0"
                >
                  <Mic className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                  <span>Open Radio Studio</span>
                </button>
              )}
            </div>
          </div>

          {/* Center Dial + Live Details */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:items-end">
            <div className="space-y-3">
              <div className="flex items-baseline gap-2.5">
                <span className="font-display text-5xl sm:text-7xl font-bold tracking-tight text-white tabular-nums leading-none">
                  {state.station.frequency}
                </span>
                <span className="font-display text-xl sm:text-2xl font-semibold text-brand-secondary tracking-wide">
                  {state.station.unit}
                </span>
              </div>

              <div className="space-y-1">
                <p className="text-xs sm:text-sm font-medium text-brand-bright">
                  {state.station.name}
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-white leading-tight [text-wrap:balance]">
                  {headlineTitle}
                </h1>
                <p className="text-sm text-zinc-300 max-w-xl leading-relaxed">
                  {headlineSubtitle}
                </p>
              </div>
            </div>

            {/* Live Waveform Bars */}
            <div className="flex flex-col gap-2 lg:items-end">
              <div
                aria-hidden="true"
                className="flex h-16 w-full max-w-sm items-end justify-between gap-1.5 rounded-2xl bg-black/35 px-4 py-3 border border-white/10"
              >
                {levels.map((level, idx) => (
                  <span
                    key={idx}
                    className={`w-1.5 flex-1 rounded-full transition-transform duration-150 origin-bottom ${
                      isLiveHost
                        ? 'bg-gradient-to-t from-red-500 to-brand'
                        : isTunedIn && isPlaying
                        ? 'bg-gradient-to-t from-brand-ink to-brand-secondary'
                        : 'bg-white/25'
                    }`}
                    style={{
                      height: '100%',
                      transform: `scaleY(${isTunedIn ? Math.max(0.12, level) : 0.14})`,
                    }}
                  />
                ))}
              </div>
              <p className="text-xs text-zinc-300 tabular-nums">
                {isTunedIn
                  ? isBuffering
                    ? 'Connecting to live audio…'
                    : isPlaying
                    ? isLiveHost
                      ? 'Streaming live from admin studio'
                      : 'Synced live with Auto-DJ'
                    : state.mode === 'offline'
                    ? 'Waiting for next broadcast to begin'
                    : 'Ready to play'
                  : 'Press Listen Live to tune in free'}
              </p>
            </div>
          </div>

          {/* Primary Controls */}
          <div className="flex flex-wrap items-center gap-4 pt-1">
            <button
              type="button"
              onClick={() => void radio.toggleListen()}
              className="inline-flex min-h-[48px] items-center justify-center gap-2.5 rounded-full bg-brand px-7 py-2.5 text-sm font-bold text-brand-foreground hover:bg-brand-secondary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bright whitespace-nowrap shrink-0"
            >
              {isTunedIn ? (
                <>
                  <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                  <span>Stop Listening</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  <span>Listen Live</span>
                </>
              )}
            </button>

            <div className="flex items-center gap-2.5 rounded-full bg-black/40 border border-white/15 px-3.5 py-1.5 min-h-[44px]">
              <button
                type="button"
                onClick={radio.toggleMute}
                aria-label={isMuted ? 'Unmute radio' : 'Mute radio'}
                className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-200 hover:text-white hover:bg-white/10 transition-colors"
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={isMuted ? 0 : volume}
                aria-label="Radio volume"
                onChange={(e) => radio.setVolume(Number(e.target.value))}
                className="h-1.5 w-24 sm:w-28 accent-[#fb923c] cursor-pointer"
              />
            </div>

            {audioError && (
              <p role="alert" className="text-xs text-rose-300">
                {audioError}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* INTERACTION + SCHEDULE GRID */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)]">
        {/* Live Chat & Song Requests */}
        <section className="rounded-3xl border border-subtle bg-surface-strong p-5 sm:p-6 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 rounded-xl bg-surface p-1 border border-subtle">
              <button
                type="button"
                onClick={() => setActiveTab('chat')}
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                  activeTab === 'chat'
                    ? 'bg-surface-strong text-foreground shadow-sm'
                    : 'text-muted hover:text-foreground'
                }`}
              >
                <MessageSquare className="h-4 w-4" aria-hidden="true" />
                <span>Live Chat</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('request')}
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                  activeTab === 'request'
                    ? 'bg-surface-strong text-foreground shadow-sm'
                    : 'text-muted hover:text-foreground'
                }`}
              >
                <Music className="h-4 w-4" aria-hidden="true" />
                <span>Request Song</span>
              </button>
            </div>
            <span className="text-xs text-muted tabular-nums">
              {activeTab === 'chat'
                ? `${state.chat.length} shoutouts`
                : 'Sent directly to studio host'}
            </span>
          </div>

          {activeTab === 'chat' ? (
            <div className="flex flex-col gap-4">
              <div className="h-[320px] overflow-y-auto rounded-2xl border border-subtle bg-surface/60 p-4 space-y-3">
                {state.chat.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center text-center text-muted gap-2 px-4">
                    <Radio className="h-6 w-6 opacity-60" aria-hidden="true" />
                    <p className="text-sm font-medium text-foreground">No shoutouts yet</p>
                    <p className="text-xs">Say hello to everyone tuned in to {state.station.frequency} {state.station.unit}.</p>
                  </div>
                ) : (
                  state.chat.map((msg) => (
                    <div key={msg.id} className="space-y-0.5 border-b border-subtle/60 pb-2.5 last:border-b-0 last:pb-0">
                      <div className="flex items-center gap-2 text-xs">
                        <span className={`font-semibold ${msg.isHost ? 'text-brand-ink' : 'text-foreground'}`}>
                          {msg.senderName}
                        </span>
                        {msg.isHost && (
                          <span className="text-brand-ink font-medium">Host</span>
                        )}
                        <span aria-hidden="true" className="text-muted">·</span>
                        <span className="text-muted tabular-nums">{formatMessageTime(msg.createdAtMs)}</span>
                      </div>
                      <p className="text-sm text-foreground/95 leading-snug break-words">
                        {msg.message}
                      </p>
                    </div>
                  ))
                )}
                <div ref={chatEndRef} />
              </div>

              <form onSubmit={(e) => void handleChatSubmit(e)} className="space-y-2.5">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[160px_minmax(0,1fr)_auto]">
                  <input
                    type="text"
                    maxLength={40}
                    value={senderName}
                    onChange={(e) => setSenderName(e.target.value)}
                    placeholder="Your name"
                    aria-label="Your display name"
                    className="h-11 rounded-xl border border-subtle bg-surface px-3.5 text-sm text-foreground placeholder:text-muted focus:outline-none focus:border-brand"
                  />
                  <input
                    type="text"
                    maxLength={280}
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                    placeholder="Write a live shoutout..."
                    aria-label="Live chat message"
                    className="h-11 rounded-xl border border-subtle bg-surface px-3.5 text-sm text-foreground placeholder:text-muted focus:outline-none focus:border-brand"
                  />
                  <button
                    type="submit"
                    disabled={isSendingChat || !chatText.trim()}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-brand px-5 py-2 text-sm font-semibold text-brand-foreground hover:bg-brand-secondary disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                    <span>{isSendingChat ? 'Sending…' : 'Send'}</span>
                  </button>
                </div>
                {chatError && (
                  <p role="alert" className="text-xs text-rose-500">
                    {chatError}
                  </p>
                )}
              </form>
            </div>
          ) : (
            <form onSubmit={(e) => void handleRequestSubmit(e)} className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="radio-req-song" className="text-xs font-medium text-muted">
                    Song title
                  </label>
                  <input
                    id="radio-req-song"
                    type="text"
                    required
                    maxLength={120}
                    value={songTitle}
                    onChange={(e) => setSongTitle(e.target.value)}
                    placeholder="e.g. Kampala Nights"
                    className="h-11 w-full rounded-xl border border-subtle bg-surface px-3.5 text-sm text-foreground placeholder:text-muted focus:outline-none focus:border-brand"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="radio-req-artist" className="text-xs font-medium text-muted">
                    Artist (optional)
                  </label>
                  <input
                    id="radio-req-artist"
                    type="text"
                    maxLength={80}
                    value={songArtist}
                    onChange={(e) => setSongArtist(e.target.value)}
                    placeholder="Artist name"
                    className="h-11 w-full rounded-xl border border-subtle bg-surface px-3.5 text-sm text-foreground placeholder:text-muted focus:outline-none focus:border-brand"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="radio-req-name" className="text-xs font-medium text-muted">
                    Your name
                  </label>
                  <input
                    id="radio-req-name"
                    type="text"
                    maxLength={40}
                    value={senderName}
                    onChange={(e) => setSenderName(e.target.value)}
                    placeholder="Listener name"
                    className="h-11 w-full rounded-xl border border-subtle bg-surface px-3.5 text-sm text-foreground placeholder:text-muted focus:outline-none focus:border-brand"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="radio-req-note" className="text-xs font-medium text-muted">
                    Dedication note (optional)
                  </label>
                  <input
                    id="radio-req-note"
                    type="text"
                    maxLength={200}
                    value={songNote}
                    onChange={(e) => setSongNote(e.target.value)}
                    placeholder="Shoutout to Gulu or Kampala..."
                    className="h-11 w-full rounded-xl border border-subtle bg-surface px-3.5 text-sm text-foreground placeholder:text-muted focus:outline-none focus:border-brand"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="submit"
                  disabled={isSendingReq}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-brand px-5 py-2 text-sm font-semibold text-brand-foreground hover:bg-brand-secondary disabled:opacity-50 transition-colors"
                >
                  <Music className="h-4 w-4" aria-hidden="true" />
                  <span>{isSendingReq ? 'Sending…' : 'Send Song Request'}</span>
                </button>
                {reqFeedback && (
                  <p
                    role="status"
                    className={`text-xs font-medium ${
                      reqFeedback.type === 'ok'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-500'
                    }`}
                  >
                    {reqFeedback.text}
                  </p>
                )}
              </div>
            </form>
          )}
        </section>

        {/* Show Schedule & Up Next */}
        <aside className="space-y-6">
          <section className="rounded-3xl border border-subtle bg-surface-strong p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-foreground">Show Schedule</h2>
              <span className="text-xs text-muted inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                EAT
              </span>
            </div>

            {state.schedule.length === 0 ? (
              <p className="text-xs text-muted">
                No scheduled shows posted yet. The admin can add weekly programs from Radio Studio.
              </p>
            ) : (
              <ul className="divide-y divide-subtle/70">
                {state.schedule.map((slot) => {
                  const isNow = isScheduleSlotActiveNow(slot, nowDate);
                  return (
                    <li key={slot.id} className="py-3 first:pt-0 last:pb-0 space-y-0.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-muted tabular-nums">
                          {RADIO_DAY_LABELS[slot.day]} · {slot.startTime}–{slot.endTime}
                        </span>
                        {isNow && (
                          <span className="font-semibold text-brand-ink">On now</span>
                        )}
                      </div>
                      <p className="text-sm font-semibold text-foreground">{slot.title}</p>
                      <p className="text-xs text-muted">
                        {slot.host}
                        {slot.description ? ` · ${slot.description}` : ''}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {upNextTracks.length > 0 && (
            <section className="rounded-3xl border border-subtle bg-surface-strong p-5 sm:p-6 space-y-3">
              <h2 className="font-display text-lg font-bold text-foreground">Up Next</h2>
              <ul className="divide-y divide-subtle/70">
                {upNextTracks.map((track) => (
                  <li key={track.id} className="py-2.5 first:pt-0 last:pb-0">
                    <p className="text-sm font-medium text-foreground truncate">{track.title}</p>
                    <p className="text-xs text-muted truncate">{track.artist}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>

      <RadioShareDrawer
        isOpen={isShareOpen}
        state={state}
        onClose={() => setIsShareOpen(false)}
      />
    </main>
  );
}
