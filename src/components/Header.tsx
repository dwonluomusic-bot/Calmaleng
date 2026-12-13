import { Check, Shield, User } from 'lucide-react';
import { DEFAULT_SITE_BRANDING, type SiteBrandingSettings } from '../data/siteAppearance';
import { PWAInstallButton } from './PWAInstallButton';

interface HeaderProps {
  branding?: SiteBrandingSettings;
  onLogoClick: () => void;
  onSubscribeClick: () => void;
  onLoginClick: () => void;
  onAdminClick: () => void;
  isSubscribed: boolean;
  isAdmin: boolean;
  userEmail: string | null;
}

export function Header({
  branding = DEFAULT_SITE_BRANDING,
  onLogoClick,
  onSubscribeClick,
  onLoginClick,
  onAdminClick,
  isSubscribed,
  isAdmin,
  userEmail,
}: HeaderProps) {
  const siteName = branding.siteName || DEFAULT_SITE_BRANDING.siteName;
  const logoSrc = branding.logoUrl || DEFAULT_SITE_BRANDING.logoUrl;
  const logoFallback = branding.logoFallbackUrl || DEFAULT_SITE_BRANDING.logoFallbackUrl;

  return (
    <header
      className="sticky top-0 z-30 w-full border-b border-white/10 text-white pt-[env(safe-area-inset-top)] backdrop-blur-md"
      style={{ backgroundColor: 'color-mix(in srgb, var(--header-bg, #09090b) 95%, transparent)' }}
    >
      <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-1.5 px-2.5 py-1.5 min-[380px]:gap-2.5 min-[380px]:px-3 sm:gap-4 sm:px-6 sm:py-2.5">
        <button
          type="button"
          onClick={onLogoClick}
          className="group flex min-h-[40px] min-w-[40px] min-[380px]:min-h-[44px] min-[380px]:min-w-[44px] shrink-0 items-center justify-center rounded-md bg-transparent transition-transform active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          aria-label={`${siteName} home`}
        >
          <img
            src={logoSrc}
            onError={(event) => {
              event.currentTarget.onerror = null;
              event.currentTarget.src = logoFallback;
            }}
            alt={`${siteName} logo`}
            decoding="async"
            className="h-10 w-10 min-[380px]:h-11 min-[380px]:w-11 sm:h-14 sm:w-14 shrink-0 object-contain bg-transparent animate-header-logo-wobble"
          />
        </button>

        {/* Right Action Cluster: Install App + Subscribe/Admin + Profile */}
        <div className="flex min-w-0 items-center justify-end gap-1 min-[380px]:gap-1.5 sm:gap-2.5">
          <PWAInstallButton variant="header" siteName={siteName} />

          {isAdmin ? (
            <button
              type="button"
              onClick={onAdminClick}
              aria-label="Open Admin Dashboard"
              title="Admin Dashboard"
              className="h-10 min-[380px]:h-11 px-2.5 min-[380px]:px-3.5 sm:px-4 rounded-full bg-[#16161b] hover:bg-[#222229] border border-brand/60 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <Shield className="w-4 h-4 text-brand" aria-hidden="true" />
              <span>Admin</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSubscribeClick}
              className={`h-9 px-2.5 min-[380px]:px-3 sm:px-3.5 rounded-full text-[10.5px] min-[380px]:text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                isSubscribed
                  ? 'bg-brand/20 text-brand border border-brand/60'
                  : 'bg-brand hover:opacity-90 text-white shadow-sm shadow-brand/30'
              }`}
            >
              {isSubscribed && <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5" aria-hidden="true" />}
              <span>
                {isSubscribed
                  ? branding.subscribedLabel || DEFAULT_SITE_BRANDING.subscribedLabel
                  : branding.subscribeLabel || DEFAULT_SITE_BRANDING.subscribeLabel}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onLoginClick}
            aria-label={userEmail ? `Profile: ${userEmail}` : 'Profile'}
            title={userEmail ? `Profile · ${userEmail}` : 'Profile'}
            className={`w-10 h-10 min-[380px]:w-11 min-[380px]:h-11 rounded-full flex items-center justify-center shrink-0 transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
              userEmail
                ? 'bg-brand/20 border border-brand text-brand text-sm font-bold uppercase'
                : 'bg-[#16161b] hover:bg-[#222229] border border-white/15 text-white'
            }`}
          >
            {userEmail ? (
              <span>{userEmail.charAt(0).toUpperCase()}</span>
            ) : (
              <User className="w-4 h-4 sm:w-[18px] sm:h-[18px]" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
