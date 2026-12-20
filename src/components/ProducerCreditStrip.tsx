import type { FooterContactItem } from '../data/siteAppearance';

interface ProducerCreditStripProps {
  contacts?: FooterContactItem[];
}

const DEFAULT_PRODUCER_CONTACTS: FooterContactItem[] = [
  { name: 'Producer Robinson', phone: '0783018655' },
  { name: 'Producer Tommis Brown', phone: '0786037459' },
];

function sanitizeTelHref(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, '');
  return digits ? `tel:${digits}` : 'tel:0783018655';
}

function buildHalfTrack(contacts: FooterContactItem[]): FooterContactItem[] {
  const minItems = 8;
  const repeats = Math.max(1, Math.ceil(minItems / contacts.length));
  const result: FooterContactItem[] = [];
  for (let i = 0; i < repeats; i += 1) {
    result.push(...contacts);
  }
  return result;
}

export function ProducerCreditStrip({ contacts }: ProducerCreditStripProps) {
  const validContacts = (contacts ?? []).filter(
    (c) => Boolean(c?.name?.trim()) && Boolean(c?.phone?.trim())
  );
  const resolvedContacts = validContacts.length > 0 ? validContacts : DEFAULT_PRODUCER_CONTACTS;
  const halfTrack = buildHalfTrack(resolvedContacts);

  const renderTrackItems = (isClone: boolean) =>
    halfTrack.map((contact, idx) => (
      <div
        key={`${isClone ? 'clone' : 'main'}-${idx}-${contact.phone}`}
        className="inline-flex shrink-0 items-center"
      >
        <a
          href={sanitizeTelHref(contact.phone)}
          tabIndex={isClone ? -1 : undefined}
          aria-label={`Call ${contact.name} on ${contact.phone}`}
          className="inline-flex min-h-[32px] items-center gap-1.5 rounded px-2.5 transition-[filter,transform] duration-150 hover:brightness-115 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#fed7aa]"
        >
          <img
            src="/images/contact-gold-icon.png"
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="h-4 w-4 sm:h-[18px] sm:w-[18px] shrink-0 object-contain"
          />
          <span className="hero-marquee-text inline-flex items-baseline gap-2">
            <span>{contact.name}</span>
            <span className="tabular-nums">{contact.phone}</span>
          </span>
        </a>
        <span
          aria-hidden="true"
          className="mx-3 h-1.5 w-1.5 shrink-0 rounded-full bg-[#fed7aa]/65"
        />
      </div>
    ));

  return (
    <div
      role="region"
      aria-label="Producer contact numbers"
      className="hero-marquee-band producer-marquee-viewport pointer-events-auto relative flex h-8 sm:h-9 lg:h-10 w-full items-center overflow-hidden backdrop-blur-[3px]"
    >
      <div className="animate-producer-marquee flex w-max items-center hover:[animation-play-state:paused]">
        <div className="flex shrink-0 items-center">{renderTrackItems(false)}</div>
        <div
          className="producer-marquee-clone flex shrink-0 items-center"
          aria-hidden="true"
        >
          {renderTrackItems(true)}
        </div>
      </div>
    </div>
  );
}
