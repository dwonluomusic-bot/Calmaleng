import type { FooterContactItem } from '../data/siteAppearance';

interface ProducerCreditStripProps {
  contacts?: FooterContactItem[];
}

const CONTACT_PHONE_DISPLAY = '0783018655';
const CONTACT_PHONE_HREF = 'tel:0783018655';

export function ProducerCreditStrip(_props: ProducerCreditStripProps) {
  return (
    <div
      role="region"
      aria-label="Contact us"
      className="hero-marquee-band pointer-events-auto relative flex h-11 lg:h-12 w-full items-center justify-center px-4 backdrop-blur-[3px]"
    >
      <a
        href={CONTACT_PHONE_HREF}
        aria-label={`Contact us on ${CONTACT_PHONE_DISPLAY}`}
        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded px-3 transition-[filter,transform] duration-150 hover:brightness-115 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#facc15]"
      >
        <img
          src="/images/contact-gold-icon.png"
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="h-5 w-5 sm:h-[22px] sm:w-[22px] shrink-0 object-contain"
        />
        <span className="hero-marquee-text inline-flex items-baseline gap-2.5">
          <span>Contact Us</span>
          <span className="tabular-nums">{CONTACT_PHONE_DISPLAY}</span>
        </span>
      </a>
    </div>
  );
}

