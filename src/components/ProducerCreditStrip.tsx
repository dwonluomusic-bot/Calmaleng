import { DEFAULT_FOOTER_SETTINGS, type FooterContactItem } from '../data/siteAppearance';

interface ProducerCreditStripProps {
  contacts?: FooterContactItem[];
}

function formatTelHref(phone: string): string {
  const sanitized = phone.replace(/[^\d+]/g, '');
  return `tel:${sanitized || phone.replace(/\s+/g, '')}`;
}

function MarqueePhrase({
  contacts,
  hiddenFromScreenReaders = false,
  className = '',
}: {
  contacts: FooterContactItem[];
  hiddenFromScreenReaders?: boolean;
  className?: string;
}) {
  return (
    <div
      aria-hidden={hiddenFromScreenReaders || undefined}
      className={`inline-flex shrink-0 items-center whitespace-nowrap ${className}`}
    >
      {contacts.map((producer, index) => (
        <span
          key={`${producer.phone}-${index}`}
          className="inline-flex items-center"
        >
          <a
            href={formatTelHref(producer.phone)}
            tabIndex={hiddenFromScreenReaders ? -1 : undefined}
            aria-label={
              hiddenFromScreenReaders
                ? undefined
                : `Call ${producer.name} on ${producer.phone}`
            }
            className="inline-flex min-h-[44px] items-center rounded px-2 transition-[filter,transform] duration-150 hover:brightness-115 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7dd3fc]"
          >
            <span className="hero-marquee-text inline-flex items-baseline gap-2.5">
              <span>{producer.name}</span>
              <span className="tabular-nums">{producer.phone}</span>
            </span>
          </a>
          <span
            aria-hidden="true"
            className="hero-marquee-text mx-3 sm:mx-4 opacity-80 select-none"
          >
            ·
          </span>
        </span>
      ))}
    </div>
  );
}

export function ProducerCreditStrip({
  contacts = DEFAULT_FOOTER_SETTINGS.contacts,
}: ProducerCreditStripProps) {
  const validContacts = (contacts ?? []).filter(
    (c) => Boolean(c?.name?.trim()) && Boolean(c?.phone?.trim())
  );
  if (validContacts.length === 0) return null;

  return (
    <div
      role="region"
      aria-label="Producer contact numbers"
      className="hero-marquee-band group pointer-events-auto relative flex h-11 lg:h-12 w-full items-center overflow-hidden backdrop-blur-[3px]"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 z-10 w-5 bg-gradient-to-r from-[#050811]/90 to-transparent sm:w-8"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 z-10 w-5 bg-gradient-to-l from-[#050811]/90 to-transparent sm:w-8"
      />

      <div className="producer-marquee-viewport flex h-full w-full items-center overflow-hidden">
        <div className="animate-producer-marquee flex w-max items-center group-hover:[animation-play-state:paused] group-focus-within:[animation-play-state:paused]">
          <div className="flex shrink-0 items-center">
            <MarqueePhrase contacts={validContacts} />
            <MarqueePhrase
              contacts={validContacts}
              hiddenFromScreenReaders
              className="producer-marquee-clone"
            />
            <MarqueePhrase
              contacts={validContacts}
              hiddenFromScreenReaders
              className="producer-marquee-clone"
            />
          </div>
          <div
            className="producer-marquee-clone flex shrink-0 items-center"
            aria-hidden="true"
          >
            <MarqueePhrase contacts={validContacts} hiddenFromScreenReaders />
            <MarqueePhrase contacts={validContacts} hiddenFromScreenReaders />
            <MarqueePhrase contacts={validContacts} hiddenFromScreenReaders />
          </div>
        </div>
      </div>
    </div>
  );
}
