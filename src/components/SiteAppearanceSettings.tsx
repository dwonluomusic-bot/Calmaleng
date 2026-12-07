import { FormEvent, useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import {
  DEFAULT_SITE_APPEARANCE,
  PublicNavigationId,
  SiteAppearanceSettings as AppearanceSettings,
} from '../data/siteAppearance';

interface SiteAppearanceSettingsProps {
  settings: AppearanceSettings;
  onSave: (settings: AppearanceSettings) => Promise<void>;
}

const navigationItems: { id: PublicNavigationId; label: string; hint: string }[] = [
  { id: 'home', label: 'Home', hint: 'Main catalog page' },
  { id: 'movies', label: 'Movies', hint: 'Movie filter' },
  { id: 'series', label: 'Series', hint: 'Series filter' },
  { id: 'liveTv', label: 'Live TV', hint: 'Live TV filter' },
  { id: 'music', label: 'Music', hint: 'Music audio filter' },
  { id: 'login', label: 'Login', hint: 'Login panel' },
];

export function SiteAppearanceSettings({ settings, onSave }: SiteAppearanceSettingsProps) {
  const [draft, setDraft] = useState(settings);
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice(null);
    setError(null);
    setIsSaving(true);
    try {
      await onSave({
        ...draft,
        navigationLabels: {
          home: draft.navigationLabels.home.trim(),
          movies: draft.navigationLabels.movies.trim(),
          series: draft.navigationLabels.series.trim(),
          liveTv: draft.navigationLabels.liveTv.trim(),
          music: draft.navigationLabels.music.trim(),
          login: draft.navigationLabels.login.trim(),
        },
      });
      setNotice('Navigation settings saved for everyone.');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save navigation settings.');
    } finally {
      setIsSaving(false);
    }
  };

  const resetDraft = () => {
    setDraft(DEFAULT_SITE_APPEARANCE);
    setNotice(null);
    setError(null);
  };

  return (
    <form onSubmit={handleSave} className="max-w-3xl space-y-5">
      <div>
        <h2 className="text-base font-semibold text-white">Site navigation</h2>
        <p className="mt-1 text-sm leading-relaxed text-[#8e98ad]">
          Changes apply to the public catalog for every visitor and are saved to the shared site settings.
        </p>
      </div>

      {notice && <p role="status" className="rounded-xl border border-[#2a5440] bg-[#162721] p-3.5 text-sm text-[#fca5a5]">{notice}</p>}
      {error && <p role="alert" className="rounded-xl border border-[#6b2d39] bg-[#2a151b] p-3.5 text-sm text-[#fda4af]">{error}</p>}

      <section className="rounded-xl border border-[#1f293b] bg-[#131a26] p-4 sm:p-5">
        <div className="mb-4">
          <h3 className="text-sm font-semibold text-white">Navigation labels</h3>
          <p className="mt-1 text-sm text-[#7c869a]">Rename each destination shown in the public bottom navigation.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {navigationItems.map((item) => (
            <label key={item.id} className="flex flex-col gap-1.5 text-sm font-medium text-[#b7c0d1]">
              <span>{item.label} <span className="font-normal text-[#6d778a]">· {item.hint}</span></span>
              <input
                type="text"
                required
                maxLength={24}
                value={draft.navigationLabels[item.id]}
                onChange={(event) => {
                  setNotice(null);
                  setDraft((current) => ({
                    ...current,
                    navigationLabels: {
                      ...current.navigationLabels,
                      [item.id]: event.target.value,
                    },
                  }));
                }}
                className="h-10 rounded-lg border border-[#2a364d] bg-[#0f1622] px-3 text-sm text-white outline-none transition-colors focus:border-[#fb954d]"
              />
            </label>
          ))}
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={resetDraft}
          className="h-10 rounded-full border border-[#2a364d] bg-[#182131] px-4 text-sm font-medium text-[#b7c0d1] transition-colors hover:bg-[#212c40]"
        >
          Reset defaults
        </button>
        <button
          type="submit"
          disabled={isSaving}
          className="inline-flex h-10 items-center gap-2 rounded-full bg-[#ef4444] px-5 text-sm font-semibold text-[#06120d] transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-60"
        >
          <Check className="size-4" aria-hidden="true" />
          <span>{isSaving ? 'Saving…' : 'Save appearance'}</span>
        </button>
      </div>
    </form>
  );
}
