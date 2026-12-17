import { Mail, Phone } from 'lucide-react';
import {
  DEFAULT_FOOTER_SETTINGS,
  type FooterLinkTarget,
  type FooterSettings,
} from '../data/siteAppearance';

export type FooterBrowseTarget = FooterLinkTarget;

interface HomeFooterProps {
  footerSettings?: FooterSettings;
  siteName?: string;
  onBrowseTab: (target: FooterBrowseTarget) => void;
}

export function HomeFooter({
  footerSettings = DEFAULT_FOOTER_SETTINGS,
  siteName = 'Wanluomovies',
  onBrowseTab,
}: HomeFooterProps) {
  if (!footerSettings.enabled) return null;
  const currentYear = new Date().getFullYear();

  return (
    <footer
      aria-label={`${siteName} footer`}
      className="mx-auto w-full max-w-7xl border-t border-white/10 text-white"
      style={{ backgroundColor: 'var(--footer-bg, #09090b)' }}
    >
      <div className="px-4 pt-8 pb-[calc(88px+env(safe-area-inset-bottom))] sm:px-6 sm:pt-10 lg:pb-10">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-2 md:gap-12">
          <nav aria-label="Footer catalog links">
            <h3 className="text-sm font-semibold tracking-[0.01em] text-white">
              {footerSettings.browseHeading}
            </h3>
            <ul className="mt-2 grid grid-cols-2 gap-x-4 sm:grid-cols-4 md:grid-cols-2">
              {footerSettings.links.map((link, idx) => (
                <li key={`${link.target}-${idx}`}>
                  <button
                    type="button"
                    onClick={() => onBrowseTab(link.target)}
                    className="inline-flex min-h-[44px] items-center text-sm font-medium text-zinc-300 whitespace-nowrap shrink-0 underline-offset-4 transition-colors duration-150 hover:text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded-sm"
                  >
                    {link.label}
                  </button>
                </li>
              ))}
            </ul>
          </nav>

          <div>
            <h3 className="text-sm font-semibold tracking-[0.01em] text-white">
              {footerSettings.supportHeading}
            </h3>
            <ul className="mt-2 space-y-0.5">
              {footerSettings.contacts.map((producer, idx) => (
                <li key={`${producer.phone}-${idx}`}>
                  <a
                    href={`tel:${producer.phone.replace(/\s+/g, '')}`}
                    aria-label={`Call ${producer.name} on ${producer.phone}`}
                    className="inline-flex min-h-[44px] w-full items-center gap-2.5 text-sm text-zinc-300 transition-colors duration-150 hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded-sm"
                  >
                    <Phone className="h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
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
              {footerSettings.supportEmail && (
                <li>
                  <a
                    href={`mailto:${footerSettings.supportEmail}`}
                    aria-label={`Email support at ${footerSettings.supportEmail}`}
                    className="inline-flex min-h-[44px] w-full items-center gap-2.5 text-sm text-zinc-300 transition-colors duration-150 hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded-sm"
                  >
                    <Mail className="h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
                    <span className="truncate">{footerSettings.supportEmail}</span>
                  </a>
                </li>
              )}
            </ul>
          </div>
        </div>

        <div className="mt-8 border-t border-white/10 pt-5 text-xs text-zinc-400">
          <p className="tabular-nums">
            © {currentYear} {footerSettings.copyrightText}
          </p>
        </div>
      </div>
    </footer>
  );
}
