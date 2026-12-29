import { FormEvent, useEffect, useState } from 'react';
import { Phone, Play, Radio, X } from 'lucide-react';
import type { AuthUser as User } from '../types/auth';
import type { CatalogItem } from '../data/catalog';
import {
  isValidLiveTvPhone,
  readPrefillPhone,
  submitLiveTvPhone,
} from '../services/liveTvPhoneService';
import { hasUgandaNetworkBadge } from '../utils/ugandaPhone';
import { MtnPhoneBadge } from './MtnPhoneBadge';

interface LiveTvPhoneModalProps {
  channel: CatalogItem | null;
  user: User | null;
  onSuccess: (channel: CatalogItem) => void;
  onClose: () => void;
}

export function LiveTvPhoneModal({
  channel,
  user,
  onSuccess,
  onClose,
}: LiveTvPhoneModalProps) {
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!channel) return;
    setPhone(readPrefillPhone());
    setError('');
    setSubmitting(false);
  }, [channel]);

  useEffect(() => {
    if (!channel) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [channel, submitting, onClose]);

  if (!channel) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = phone.trim();
    if (!isValidLiveTvPhone(trimmed)) {
      setError('Enter a valid phone number (e.g. 0771 234 567).');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await submitLiveTvPhone({
        phone: trimmed,
        channelId: channel.id,
        channelTitle: channel.title,
        user,
      });
      onSuccess(channel);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save your phone number.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/55 p-0 sm:p-4"
      onClick={() => {
        if (!submitting) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="live-tv-phone-title"
    >
      <div
        className="w-full max-w-[400px] rounded-t-3xl sm:rounded-2xl border border-subtle bg-surface-strong text-foreground p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand/15 text-brand-ink">
              <Radio className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 id="live-tv-phone-title" className="font-display text-lg font-bold text-foreground leading-tight">
                Watch Live Tv
              </h2>
              <p className="mt-0.5 text-xs text-muted truncate">
                {channel.title}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-subtle bg-surface text-muted hover:text-foreground hover:bg-surface-hover transition-colors disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="text-xs sm:text-sm text-muted leading-relaxed">
          Enter your phone number to start watching <span className="font-semibold text-foreground">{channel.title}</span> live for free.
        </p>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label htmlFor="live-tv-phone-input" className="block text-xs font-semibold text-foreground">
              Phone Number
            </label>
            <div className="relative mt-1.5">
              <Phone
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                id="live-tv-phone-input"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                autoFocus
                required
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (error) setError('');
                }}
                placeholder="e.g. 0771 234 567"
                className={`h-11 w-full rounded-xl border border-subtle bg-background pl-10 text-base text-foreground placeholder:text-muted tabular-nums focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/30 ${
                  hasUgandaNetworkBadge(phone) ? 'pr-12' : 'pr-3.5'
                }`}
              />
              <MtnPhoneBadge phone={phone} size="md" />
            </div>
          </div>

          {error && (
            <p className="text-xs font-medium text-rose-600 dark:text-rose-400" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 rounded-full bg-brand hover:brightness-110 disabled:opacity-60 text-brand-foreground text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.98]"
          >
            <Play className="h-4 w-4 fill-current" aria-hidden="true" />
            <span>{submitting ? 'Opening Live Tv…' : 'Start Watching Live Tv'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
