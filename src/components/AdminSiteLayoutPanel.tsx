import { ChangeEvent, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Phone,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  DEFAULT_POST_OPEN_SOUNDTRACK_URL,
  MUTED_SOUNDTRACK_SENTINEL,
  sanitizeSiteAssetUrl,
  type FooterContactItem,
  type SiteAppearanceSettings,
} from '../data/siteAppearance';
import { uploadAdminMediaFile } from '../services/firestoreService';
import { saveSiteLayout } from '../services/siteLayoutService';
import { hasUgandaNetworkBadge } from '../utils/ugandaPhone';
import { MtnPhoneBadge } from './MtnPhoneBadge';

interface AdminSiteLayoutPanelProps {
  siteAppearance: SiteAppearanceSettings;
  welcomeAudioOverride?: string;
  scrollingContactsOverride?: FooterContactItem[];
  showProducerStripOverride?: boolean;
  onSaveSiteAppearance: (settings: SiteAppearanceSettings) => Promise<void>;
  onLayoutSaved: (patch: {
    scrollingContacts?: FooterContactItem[];
    showProducerStrip?: boolean;
    welcomeAudioUrl?: string;
  }) => void;
}

export function AdminSiteLayoutPanel({
  siteAppearance,
  welcomeAudioOverride,
  scrollingContactsOverride,
  showProducerStripOverride,
  onSaveSiteAppearance,
  onLayoutSaved,
}: AdminSiteLayoutPanelProps) {
  const initialContacts =
    scrollingContactsOverride !== undefined
      ? scrollingContactsOverride
      : siteAppearance.footer.contacts;
  const initialShowStrip =
    showProducerStripOverride !== undefined
      ? showProducerStripOverride
      : siteAppearance.homeSections.showProducerStrip;
  const initialAudioRaw =
    welcomeAudioOverride !== undefined
      ? welcomeAudioOverride
      : siteAppearance.welcomeAd.audioUrl;

  const [contacts, setContacts] = useState<FooterContactItem[]>(
    initialContacts.length > 0 ? initialContacts : []
  );
  const [showStrip, setShowStrip] = useState<boolean>(initialShowStrip);
  const [audioUrl, setAudioUrl] = useState<string>(initialAudioRaw ?? DEFAULT_POST_OPEN_SOUNDTRACK_URL);
  const [isSavingContacts, setIsSavingContacts] = useState(false);
  const [isSavingAudio, setIsSavingAudio] = useState(false);
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [contactsNotice, setContactsNotice] = useState<string | null>(null);
  const [contactsError, setContactsError] = useState<string | null>(null);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);

  useEffect(() => {
    const next =
      scrollingContactsOverride !== undefined
        ? scrollingContactsOverride
        : siteAppearance.footer.contacts;
    setContacts(next);
  }, [scrollingContactsOverride, siteAppearance.footer.contacts]);

  useEffect(() => {
    setShowStrip(
      showProducerStripOverride !== undefined
        ? showProducerStripOverride
        : siteAppearance.homeSections.showProducerStrip
    );
  }, [showProducerStripOverride, siteAppearance.homeSections.showProducerStrip]);

  useEffect(() => {
    setAudioUrl(
      welcomeAudioOverride !== undefined
        ? welcomeAudioOverride
        : siteAppearance.welcomeAd.audioUrl
    );
  }, [welcomeAudioOverride, siteAppearance.welcomeAd.audioUrl]);

  const isAudioOff = !audioUrl.trim() || audioUrl.trim() === MUTED_SOUNDTRACK_SENTINEL;

  const moveContact = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= contacts.length) return;
    const next = [...contacts];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setContacts(next);
  };

  const handleSaveContacts = async () => {
    setContactsNotice(null);
    setContactsError(null);
    const cleaned = contacts
      .map((c) => ({ name: c.name.trim().slice(0, 60), phone: c.phone.trim().slice(0, 32) }))
      .filter((c) => c.name.length > 0 && c.phone.length > 0)
      .slice(0, 10);

    setIsSavingContacts(true);
    let serverSaved = false;
    let firestoreSaved = false;
    let serverErr: unknown = null;
    let firestoreErr: unknown = null;
    try {
      try {
        await saveSiteLayout({
          scrollingContacts: cleaned,
          showProducerStrip: showStrip,
        });
        serverSaved = true;
      } catch (err) {
        serverErr = err;
      }

      try {
        await onSaveSiteAppearance({
          ...siteAppearance,
          homeSections: {
            ...siteAppearance.homeSections,
            showProducerStrip: showStrip,
          },
          footer: {
            ...siteAppearance.footer,
            contacts: cleaned,
          },
        });
        firestoreSaved = true;
      } catch (err) {
        firestoreErr = err;
      }

      if (!serverSaved && !firestoreSaved) {
        const msg =
          firestoreErr instanceof Error
            ? firestoreErr.message
            : serverErr instanceof Error
            ? serverErr.message
            : 'Unable to save scrolling contacts.';
        setContactsError(msg);
        return;
      }

      onLayoutSaved({
        scrollingContacts: cleaned,
        showProducerStrip: showStrip,
      });
      setContacts(cleaned);

      if (firestoreSaved && serverSaved) {
        setContactsNotice('Scrolling names and phone numbers saved.');
      } else if (firestoreSaved) {
        setContactsNotice('Saved permanently to cloud settings (server mirror refresh pending).');
      } else {
        setContactsError(
          `Saved on live server only; cloud sync failed: ${
            firestoreErr instanceof Error ? firestoreErr.message : 'permission denied'
          }`
        );
      }
    } finally {
      setIsSavingContacts(false);
    }
  };

  const persistAudio = async (nextUrl: string, successMessage: string) => {
    setAudioNotice(null);
    setAudioError(null);
    const trimmed = nextUrl.trim();
    let sanitized: string;
    if (!trimmed || trimmed === MUTED_SOUNDTRACK_SENTINEL) {
      sanitized = MUTED_SOUNDTRACK_SENTINEL;
    } else {
      const checked = sanitizeSiteAssetUrl(trimmed, '');
      if (!checked) {
        setAudioError('Enter a valid audio URL (https://..., http://..., or /audio/...).');
        return;
      }
      sanitized = checked.slice(0, 500);
    }

    setIsSavingAudio(true);
    let serverSaved = false;
    let firestoreSaved = false;
    let serverErr: unknown = null;
    let firestoreErr: unknown = null;
    try {
      try {
        await saveSiteLayout({ welcomeAudioUrl: sanitized });
        serverSaved = true;
      } catch (err) {
        serverErr = err;
      }

      try {
        await onSaveSiteAppearance({
          ...siteAppearance,
          welcomeAd: {
            ...siteAppearance.welcomeAd,
            audioUrl: sanitized,
          },
        });
        firestoreSaved = true;
      } catch (err) {
        firestoreErr = err;
      }

      if (!serverSaved && !firestoreSaved) {
        const msg =
          firestoreErr instanceof Error
            ? firestoreErr.message
            : serverErr instanceof Error
            ? serverErr.message
            : 'Unable to save advert sound.';
        setAudioError(msg);
        return;
      }

      onLayoutSaved({ welcomeAudioUrl: sanitized });
      setAudioUrl(sanitized);

      if (firestoreSaved && serverSaved) {
        setAudioNotice(successMessage);
      } else if (firestoreSaved) {
        setAudioNotice(`${successMessage} (Saved to cloud settings.)`);
      } else {
        setAudioError(
          `Saved on live server only; cloud sync failed: ${
            firestoreErr instanceof Error ? firestoreErr.message : 'permission denied'
          }`
        );
      }
    } finally {
      setIsSavingAudio(false);
    }
  };

  const handleUploadAudio = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAudioNotice(null);
    setAudioError(null);
    setUploadPercent(0);
    try {
      const uploadedUrl = await uploadAdminMediaFile(file, 'audio', (pct) => {
        setUploadPercent(pct);
      });
      await persistAudio(uploadedUrl, 'New advert sound uploaded and saved.');
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'Audio upload failed.');
    } finally {
      setUploadPercent(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Scrolling Name & Phone Numbers */}
      <section className="rounded-xl border border-[#1f1f1f] bg-[#0a0a0a] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
              <Phone className="w-4 h-4 text-[#fdba74]" aria-hidden="true" />
              <span>Scrolling Name &amp; Phone Numbers</span>
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#8e98ad]">
              Edit the names and WhatsApp phone numbers that scroll across the home screen banner strip.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-white cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showStrip}
              onChange={(e) => setShowStrip(e.target.checked)}
              className="h-4 w-4 rounded accent-[#fb923c]"
            />
            <span>Show scrolling strip</span>
          </label>
        </div>

        {contactsNotice && (
          <div role="status" className="rounded-lg border border-[#2a5440] bg-[#162721] px-3 py-2 text-xs text-[#a7f3d0] inline-flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{contactsNotice}</span>
          </div>
        )}
        {contactsError && (
          <div role="alert" className="rounded-lg border border-[#ef4444]/40 bg-[#2a151b] px-3 py-2 text-xs text-[#fca5a5]">
            {contactsError}
          </div>
        )}

        <div className="space-y-2.5">
          {contacts.length === 0 && (
            <p className="text-xs text-[#7c869a] py-2">
              No scrolling contacts listed. Click Add Contact to add one, or save empty to hide all numbers.
            </p>
          )}
          {contacts.map((contact, idx) => (
            <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
              <input
                type="text"
                maxLength={60}
                value={contact.name}
                placeholder="Name (e.g. Producer Robinson)"
                onChange={(e) =>
                  setContacts((prev) =>
                    prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item))
                  )
                }
                className="sm:col-span-5 h-10 rounded-lg border border-[#2b2b2b] bg-[#111111] px-3 text-xs text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74]"
              />
              <div className="relative sm:col-span-4">
                <input
                  type="tel"
                  maxLength={32}
                  value={contact.phone}
                  placeholder="Phone (e.g. 0783018655)"
                  onChange={(e) =>
                    setContacts((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, phone: e.target.value } : item))
                    )
                  }
                  className={`w-full h-10 rounded-lg border border-[#2b2b2b] bg-[#111111] pl-3 text-xs text-white tabular-nums placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74] ${
                    hasUgandaNetworkBadge(contact.phone) ? 'pr-10' : 'pr-3'
                  }`}
                />
                <MtnPhoneBadge phone={contact.phone} size="sm" className="right-2" />
              </div>
              <div className="sm:col-span-3 flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => moveContact(idx, -1)}
                  aria-label="Move contact up"
                  className="h-10 w-10 rounded-lg border border-[#2b2b2b] bg-[#141414] hover:bg-[#1f1f1f] disabled:opacity-35 text-white flex items-center justify-center"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === contacts.length - 1}
                  onClick={() => moveContact(idx, 1)}
                  aria-label="Move contact down"
                  className="h-10 w-10 rounded-lg border border-[#2b2b2b] bg-[#141414] hover:bg-[#1f1f1f] disabled:opacity-35 text-white flex items-center justify-center"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setContacts((prev) => prev.filter((_, i) => i !== idx))}
                  aria-label="Remove contact"
                  className="h-10 w-10 rounded-lg border border-[#4a232b] bg-[#25171c] hover:bg-[#3a1f26] text-[#fca5a5] flex items-center justify-center"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {contacts.length < 10 && (
            <button
              type="button"
              onClick={() => setContacts((prev) => [...prev, { name: '', phone: '' }])}
              className="h-9 px-3 rounded-lg border border-[#2b2b2b] bg-[#141414] hover:bg-[#1f1f1f] text-xs font-medium text-white inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5 text-[#fdba74]" />
              <span>Add Name &amp; Phone</span>
            </button>
          )}
          <button
            type="button"
            disabled={isSavingContacts}
            onClick={() => void handleSaveContacts()}
            className="h-9 px-4 rounded-lg bg-[#fb923c] hover:brightness-110 disabled:opacity-60 text-xs font-bold text-[#1f1308] inline-flex items-center gap-1.5"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{isSavingContacts ? 'Saving...' : 'Save Scrolling Strip'}</span>
          </button>
        </div>
      </section>

      {/* Opening Advert Sound Controls */}
      <section className="rounded-xl border border-[#1f1f1f] bg-[#0a0a0a] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white inline-flex items-center gap-2">
              {isAudioOff ? (
                <VolumeX className="w-4 h-4 text-[#fca5a5]" aria-hidden="true" />
              ) : (
                <Volume2 className="w-4 h-4 text-[#34d399]" aria-hidden="true" />
              )}
              <span>Opening Advert Sound</span>
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#8e98ad]">
              Change, upload, or completely remove the sound that plays right after the app opens.
            </p>
          </div>
          <span
            className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide ${
              isAudioOff
                ? 'border-[#59262f] bg-[#25171c] text-[#fca5a5]'
                : 'border-[#2a5440] bg-[#162721] text-[#34d399]'
            }`}
          >
            {isAudioOff ? 'Sound Removed / Off' : 'Sound Active'}
          </span>
        </div>

        {audioNotice && (
          <div role="status" className="rounded-lg border border-[#2a5440] bg-[#162721] px-3 py-2 text-xs text-[#a7f3d0] inline-flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{audioNotice}</span>
          </div>
        )}
        {audioError && (
          <div role="alert" className="rounded-lg border border-[#ef4444]/40 bg-[#2a151b] px-3 py-2 text-xs text-[#fca5a5]">
            {audioError}
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
          <input
            type="text"
            maxLength={500}
            aria-label="Advert sound URL"
            value={isAudioOff ? '' : audioUrl}
            onChange={(e) => setAudioUrl(e.target.value)}
            placeholder="Paste audio URL (.mp3, .m4a, .wav) or leave empty to turn off"
            className="flex-1 h-10 rounded-lg border border-[#2b2b2b] bg-[#111111] px-3 text-xs text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fdba74]"
          />
          {!isAudioOff && (
            <audio controls src={audioUrl} className="h-10 max-w-full sm:w-64" />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isSavingAudio || uploadPercent !== null}
            onClick={() => void persistAudio(audioUrl, 'Advert sound saved.')}
            className="h-9 px-4 rounded-lg bg-[#fb923c] hover:brightness-110 disabled:opacity-60 text-xs font-bold text-[#1f1308] inline-flex items-center gap-1.5"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{isSavingAudio ? 'Saving...' : 'Save Sound'}</span>
          </button>

          <label className="h-9 px-3 rounded-lg border border-[#2b2b2b] bg-[#141414] hover:bg-[#1f1f1f] text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer">
            <Upload className="w-3.5 h-3.5 text-[#fdba74]" />
            <span>
              {uploadPercent !== null ? `Uploading ${uploadPercent}%` : 'Upload New Audio'}
            </span>
            <input
              type="file"
              accept=".mp3,.wav,.aac,.m4a,.ogg,.flac,audio/*"
              className="sr-only"
              disabled={isSavingAudio || uploadPercent !== null}
              onChange={(e) => void handleUploadAudio(e)}
            />
          </label>

          <button
            type="button"
            disabled={isSavingAudio || uploadPercent !== null}
            onClick={() =>
              void persistAudio(MUTED_SOUNDTRACK_SENTINEL, 'Advert sound removed and turned off.')
            }
            className="h-9 px-3 rounded-lg border border-[#59262f] bg-[#25171c] hover:bg-[#3a1f26] text-xs font-medium text-[#fca5a5] inline-flex items-center gap-1.5"
          >
            <VolumeX className="w-3.5 h-3.5" />
            <span>Remove Sound</span>
          </button>

          <button
            type="button"
            disabled={isSavingAudio || uploadPercent !== null}
            onClick={() =>
              void persistAudio(
                DEFAULT_POST_OPEN_SOUNDTRACK_URL,
                'Restored default opening sound.'
              )
            }
            className="h-9 px-3 rounded-lg border border-[#2b2b2b] bg-[#141414] hover:bg-[#1f1f1f] text-xs font-medium text-[#b7c0d1] hover:text-white inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Use Default</span>
          </button>
        </div>
      </section>
    </div>
  );
}
