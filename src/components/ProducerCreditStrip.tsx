import type { FooterContactItem } from '../data/siteAppearance';

interface ProducerCreditStripProps {
  contacts?: FooterContactItem[];
}

const DEFAULT_PRODUCER_CONTACTS: FooterContactItem[] = [
  { name: 'Producer Robinson', phone: '0783018655' },
  { name: 'Producer Tommis Brown', phone: '0786037459' },
];

function buildWhatsAppHref(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return 'https://wa.me/256783018655';
  if (/^0\d{9}$/.test(digits)) return `https://wa.me/256${digits.slice(1)}`;
  if (/^(7\d{8}|39\d{7})$/.test(digits)) return `https://wa.me/256${digits}`;
  return `https://wa.me/${digits}`;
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
  if (Array.isArray(contacts) && validContacts.length === 0) {
    return null;
  }
  const resolvedContacts = validContacts.length > 0 ? validContacts : DEFAULT_PRODUCER_CONTACTS;
  const halfTrack = buildHalfTrack(resolvedContacts);

  const renderTrackItems = (isClone: boolean) =>
    halfTrack.map((contact, idx) => (
      <div
        key={`${isClone ? 'clone' : 'main'}-${idx}-${contact.phone}`}
        className="inline-flex shrink-0 items-center"
      >
        <a
          href={buildWhatsAppHref(contact.phone)}
          target="_blank"
          rel="noopener noreferrer"
          tabIndex={isClone ? -1 : undefined}
          aria-label={`Chat with ${contact.name} on WhatsApp (${contact.phone})`}
          className="inline-flex min-h-[32px] items-center gap-1.5 rounded px-2.5 transition-[filter,transform] duration-150 hover:brightness-115 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bright"
        >
          <img
            src="/assets/aistudio/ddddddddddddddddd_92dbd961.png"
            alt=""
            aria-hidden="true"
            className="h-5 w-5 sm:h-[22px] sm:w-[22px] shrink-0 rounded-full object-contain"
          />
          <span className="hero-marquee-text inline-flex items-baseline gap-2">
            <span>{contact.name}</span>
            <span className="tabular-nums">{contact.phone}</span>
          </span>
        </a>
        <span
          aria-hidden="true"
          className="mx-3 h-1.5 w-1.5 shrink-0 rounded-full bg-white/65"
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
