import { Check, Search, Shield, User, X } from 'lucide-react';
import { DEFAULT_SITE_BRANDING, type SiteBrandingSettings } from '../data/siteAppearance';

interface HeaderProps {
  branding?: SiteBrandingSettings;
  onLogoClick: () => void;
  onSubscribeClick: () => void;
  onLoginClick: () => void;
  onAdminClick: () => void;
  isSubscribed: boolean;
  isAdmin: boolean;
  userEmail: string | null;
  searchQuery?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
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
  searchQuery = '',
  onSearchChange,
  searchPlaceholder,
}: HeaderProps) {
  const siteName = branding.siteName || DEFAULT_SITE_BRANDING.siteName;
  const logoSrc = branding.logoUrl || DEFAULT_SITE_BRANDING.logoUrl;
  const logoFallback = branding.logoFallbackUrl || DEFAULT_SITE_BRANDING.logoFallbackUrl;
  const resolvedPlaceholder =
    searchPlaceholder || branding.searchPlaceholder || DEFAULT_SITE_BRANDING.searchPlaceholder;

  return (
    <header
      className="sticky top-0 z-30 mx-auto w-full max-w-7xl border-b border-[var(--header-border)] text-[var(--header-fg)] pt-[env(safe-area-inset-top)] shadow-sm shadow-[#0077ff]/10 backdrop-blur-xl"
      style={{
        backgroundColor: 'color-mix(in srgb, var(--header-bg) 88%, transparent)',
      }}
    >
      <div className="flex w-full items-center justify-between gap-1.5 px-2.5 py-1.5 min-[380px]:gap-2.5 min-[380px]:px-3 sm:gap-4 sm:px-6 sm:py-2.5">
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

        {onSearchChange && (
          <form
            role="search"
            onSubmit={(e) => e.preventDefault()}
            className="flex-1 min-w-0 max-w-md mx-0.5 sm:mx-2"
          >
            <label className="relative flex items-center rounded-full bg-[var(--header-surface)] hover:bg-[var(--header-surface-hover)] focus-within:bg-[var(--header-surface-hover)] border border-[var(--header-border)] focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/30 transition-colors shadow-xs">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && searchQuery) {
                    onSearchChange('');
                  }
                }}
                placeholder={resolvedPlaceholder}
                aria-label="Search movies and series"
                className="h-9 sm:h-10 w-full rounded-full bg-transparent pl-3.5 sm:pl-4 pr-14 sm:pr-16 text-xs sm:text-sm font-medium text-[var(--header-fg)] placeholder:text-[var(--header-muted)] focus:outline-none [&::-webkit-search-cancel-button]:hidden"
              />
              {searchQuery.trim() && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="Clear search"
                  className="absolute right-8 sm:right-9 flex h-7 w-7 items-center justify-center rounded-full text-[var(--header-muted)] hover:text-[var(--header-fg)] transition-colors"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
              <button
                type="submit"
                aria-label="Search"
                className="absolute right-1.5 flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-full text-[var(--header-muted)] hover:text-[var(--header-accent-ink)] transition-colors"
              >
                <Search className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
              </button>
            </label>
          </form>
        )}

        {/* Right Action Cluster: Subscribe/Admin + Profile */}
        <div className="flex shrink-0 items-center justify-end gap-1 min-[380px]:gap-1.5 sm:gap-2.5">

          {isAdmin ? (
            <button
              type="button"
              onClick={onAdminClick}
              aria-label="Open Admin Dashboard"
              title="Admin Dashboard"
              className="h-10 min-[380px]:h-11 px-2.5 min-[380px]:px-3.5 sm:px-4 rounded-full bg-[var(--header-surface)] hover:bg-[var(--header-surface-hover)] border border-brand/60 text-[var(--header-fg)] text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <Shield className="w-4 h-4 text-[var(--header-accent-ink)]" aria-hidden="true" />
              <span>Admin</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSubscribeClick}
              className={`h-9 px-2.5 min-[380px]:px-3 sm:px-3.5 rounded-full text-[10.5px] min-[380px]:text-[11px] sm:text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-1 transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                isSubscribed
                  ? 'bg-brand/20 text-[var(--header-accent-ink)] border border-brand/60'
                  : 'bg-gradient-to-r from-brand to-[var(--brand-secondary)] hover:brightness-110 text-brand-foreground shadow-sm shadow-brand/30'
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
                ? 'bg-brand/20 border border-brand text-[var(--header-accent-ink)] text-sm font-bold uppercase'
                : 'bg-[var(--header-surface)] hover:bg-[var(--header-surface-hover)] border border-[var(--header-border)] text-[var(--header-fg)]'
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
