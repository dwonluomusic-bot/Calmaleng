import { Phone } from 'lucide-react';
import { DEFAULT_FOOTER_SETTINGS, type FooterContactItem } from '../data/siteAppearance';

interface ProducerCreditStripProps {
  contacts?: FooterContactItem[];
}

function MarqueePhrase({
  contacts,
  hiddenFromScreenReaders = false,
}: {
  contacts: FooterContactItem[];
  hiddenFromScreenReaders?: boolean;
}) {
  return (
    <div
      aria-hidden={hiddenFromScreenReaders || undefined}
      className="inline-flex shrink-0 items-center gap-3 px-6 text-[13px] sm:text-sm font-semibold tracking-[0.01em] text-zinc-100 whitespace-nowrap"
    >
      {contacts.map((producer, index) => (
        <span key={`${producer.phone}-${index}`} className="inline-flex items-center gap-3">
          {index > 0 && (
            <span className="text-zinc-500" aria-hidden="true">
              /
            </span>
          )}
          <a
            href={`tel:${producer.phone.replace(/\s+/g, '')}`}
            tabIndex={hiddenFromScreenReaders ? -1 : undefined}
            aria-label={
              hiddenFromScreenReaders
                ? undefined
                : `Call ${producer.name} on ${producer.phone}`
            }
            className="inline-flex min-h-[44px] items-center gap-2 rounded-sm transition-colors hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <Phone className="h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
            <span>{producer.name}</span>
            <span className="tabular-nums">{producer.phone}</span>
          </a>
        </span>
      ))}
    </div>
  );
}

export function ProducerCreditStrip({
  contacts = DEFAULT_FOOTER_SETTINGS.contacts,
}: ProducerCreditStripProps) {
  if (!contacts || contacts.length === 0) return null;

  return (
    <div className="border-y border-white/10 bg-[#121216]">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="group relative flex min-h-[44px] w-full items-center overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 z-10 w-6 bg-gradient-to-r from-[#121216] to-transparent sm:w-10"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 z-10 w-6 bg-gradient-to-l from-[#121216] to-transparent sm:w-10"
          />
          <div className="animate-producer-marquee flex w-max items-center group-hover:[animation-play-state:paused] group-focus-within:[animation-play-state:paused]">
            <div className="flex shrink-0 items-center">
              <MarqueePhrase contacts={contacts} />
              <MarqueePhrase contacts={contacts} hiddenFromScreenReaders />
              <MarqueePhrase contacts={contacts} hiddenFromScreenReaders />
            </div>
            <div className="flex shrink-0 items-center" aria-hidden="true">
              <MarqueePhrase contacts={contacts} hiddenFromScreenReaders />
              <MarqueePhrase contacts={contacts} hiddenFromScreenReaders />
              <MarqueePhrase contacts={contacts} hiddenFromScreenReaders />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
