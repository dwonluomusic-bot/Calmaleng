import { Mail, Phone } from 'lucide-react';

export type FooterBrowseTarget = 'movies' | 'series' | 'live-tv' | 'music';

interface HomeFooterProps {
  onBrowseTab: (target: FooterBrowseTarget) => void;
}

const BROWSE_LINKS: ReadonlyArray<{ id: FooterBrowseTarget; label: string }> = [
  { id: 'movies', label: 'Nigerian' },
  { id: 'series', label: 'Action' },
  { id: 'live-tv', label: 'Live TV' },
  { id: 'music', label: 'Music' },
];

const PRODUCER_CONTACTS = [
  { name: 'Producer Robinson', phone: '0783018655' },
  { name: 'Producer Tommis Brown', phone: '0786037459' },
] as const;

const SUPPORT_EMAIL = 'wanluomovies@gmail.com';

export function HomeFooter({ onBrowseTab }: HomeFooterProps) {
  const currentYear = new Date().getFullYear();

  return (
    <footer
      aria-label="Wanluomovies footer"
      className="w-full border-t border-white/10 bg-[#09090b] text-white"
    >
      <div className="mx-auto max-w-7xl px-4 pt-8 pb-[calc(88px+env(safe-area-inset-bottom))] sm:px-6 sm:pt-10">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-2 md:gap-12">
          <nav aria-label="Footer catalog links">
            <h3 className="text-sm font-semibold tracking-[0.01em] text-white">
              Browse Catalog
            </h3>
            <ul className="mt-2 grid grid-cols-2 gap-x-4 sm:grid-cols-4 md:grid-cols-2">
              {BROWSE_LINKS.map((link) => (
                <li key={link.id}>
                  <button
                    type="button"
                    onClick={() => onBrowseTab(link.id)}
                    className="inline-flex min-h-[44px] items-center text-sm font-medium text-zinc-300 whitespace-nowrap shrink-0 underline-offset-4 transition-colors duration-150 hover:text-[#f97316] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c] rounded-sm"
                  >
                    {link.label}
                  </button>
                </li>
              ))}
            </ul>
          </nav>

          <div>
            <h3 className="text-sm font-semibold tracking-[0.01em] text-white">
              Production &amp; Support
            </h3>
            <ul className="mt-2 space-y-0.5">
              {PRODUCER_CONTACTS.map((producer) => (
                <li key={producer.phone}>
                  <a
                    href={`tel:${producer.phone}`}
                    aria-label={`Call ${producer.name} on ${producer.phone}`}
                    className="inline-flex min-h-[44px] w-full items-center gap-2.5 text-sm text-zinc-300 transition-colors duration-150 hover:text-[#f97316] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c] rounded-sm"
                  >
                    <Phone className="h-4 w-4 shrink-0 text-[#f97316]" aria-hidden="true" />
                    <span className="truncate font-medium text-white">{producer.name}</span>
                    <span aria-hidden="true" className="text-zinc-500">
                      ·
                    </span>
                    <span className="tabular-nums whitespace-nowrap text-zinc-300">
                      {producer.phone}
                    </span>
                  </a>
                </li>
              ))}
              <li>
                <a
                  href={`mailto:${SUPPORT_EMAIL}`}
                  aria-label={`Email support at ${SUPPORT_EMAIL}`}
                  className="inline-flex min-h-[44px] w-full items-center gap-2.5 text-sm text-zinc-300 transition-colors duration-150 hover:text-[#f97316] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c] rounded-sm"
                >
                  <Mail className="h-4 w-4 shrink-0 text-[#f97316]" aria-hidden="true" />
                  <span className="truncate">{SUPPORT_EMAIL}</span>
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-8 border-t border-white/10 pt-5 text-xs text-zinc-400">
          <p className="tabular-nums">© {currentYear} Wanluomovies</p>
        </div>
      </div>
    </footer>
  );
}
