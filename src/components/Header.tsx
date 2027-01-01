import { useRef } from 'react';
import { Check, Search, Shield, X } from 'lucide-react';
import { DEFAULT_SITE_BRANDING, type SiteBrandingSettings } from '../data/siteAppearance';

interface HeaderProps {
  branding?: SiteBrandingSettings;
  onLogoClick: () => void;
  onLiveTvClick?: () => void;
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
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const siteName = branding.siteName || DEFAULT_SITE_BRANDING.siteName;
  const logoSrc = branding.logoUrl || DEFAULT_SITE_BRANDING.logoUrl;
  const logoFallback = branding.logoFallbackUrl || DEFAULT_SITE_BRANDING.logoFallbackUrl;
  const resolvedPlaceholder =
    searchPlaceholder || branding.searchPlaceholder || DEFAULT_SITE_BRANDING.searchPlaceholder;
  const hasSearchQuery = Boolean(searchQuery.trim());

  return (
    <div className="sticky top-0 z-40 w-full">
      <header
        className="luo-header-glass relative w-full pt-[max(6px,env(safe-area-inset-top))] pb-1.5 text-[var(--header-fg)] transition-all lg:pt-2 lg:pb-2"
      >
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-2 px-3 sm:gap-3 sm:px-4 lg:gap-5 lg:px-6">
          {/* Left: Logo + header illustration */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={onLogoClick}
              className="group flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-black shadow-sm ring-1 ring-white/40 transition-transform active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:h-9 sm:w-9 lg:h-10 lg:w-10"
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
                className="h-full w-full shrink-0 object-cover animate-header-logo-wobble"
              />
            </button>

            <div
              className="pointer-events-none -my-0.5 flex h-9 w-[42px] shrink-0 items-center justify-center overflow-hidden select-none sm:h-10 sm:w-[46px] lg:h-11 lg:w-[50px]"
              aria-hidden="true"
            >
              <img
                src="/images/live-tv-purple-transparent.png"
                alt="Live TV"
                decoding="async"
                draggable={false}
                className="h-full w-full object-contain py-0.5 dark:hidden"
              />
              <img
                src="/images/live-tv-purple-transparent-dark.png"
                alt="Live TV"
                decoding="async"
                draggable={false}
                className="hidden h-full w-full object-contain py-0.5 dark:block"
              />
            </div>
          </div>

          {/* Center: Minimal frosted glass pill search bar */}
          {onSearchChange && (
            <form
              role="search"
              onSubmit={(e) => e.preventDefault()}
              className="min-w-0 flex-1 max-w-md lg:max-w-lg"
            >
              <label className="relative flex h-8 items-center rounded-full border border-[var(--glass-edge)] bg-[var(--glass)] backdrop-blur-md shadow-[inset_0_1px_1px_rgba(255,255,255,0.68),0_4px_14px_-4px_rgba(37,65,130,0.2)] transition-all focus-within:border-brand/60 focus-within:bg-[var(--glass-strong)] focus-within:ring-2 focus-within:ring-brand/25 sm:h-9">
                <input
                  ref={searchInputRef}
                  type="search"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      if (searchQuery) onSearchChange('');
                      searchInputRef.current?.blur();
                    }
                  }}
                  placeholder={resolvedPlaceholder}
                  aria-label="Search Nigerians and Action"
                  className="h-full w-full rounded-full bg-transparent pl-3.5 pr-8 text-xs font-medium text-[var(--header-fg)] placeholder:text-[var(--header-muted)] focus:outline-none [&::-webkit-search-cancel-button]:hidden sm:pl-4 sm:pr-10 lg:pl-5 lg:text-sm"
                />
                {hasSearchQuery ? (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => onSearchChange('')}
                    aria-label="Clear search"
                    className="absolute right-1 flex h-6 w-6 items-center justify-center rounded-full text-[var(--header-muted)] transition-colors hover:bg-[var(--header-surface-hover)] hover:text-[var(--header-fg)] sm:right-1.5 sm:h-7 sm:w-7"
                  >
                    <X className="h-3.5 w-3.5 sm:h-4 sm:w-4" strokeWidth={2.5} aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => searchInputRef.current?.focus()}
                    aria-label="Focus search"
                    className="absolute right-1 flex h-6 w-6 items-center justify-center rounded-full text-[var(--header-muted)] transition-colors hover:bg-[var(--header-surface-hover)] hover:text-[var(--header-fg)] sm:right-1.5 sm:h-7 sm:w-7"
                  >
                    <Search className="h-4 w-4 sm:h-[18px] sm:w-[18px]" strokeWidth={2.75} aria-hidden="true" />
                  </button>
                )}
              </label>
            </form>
          )}

          {/* Right: Subscribe/Admin + Profile/Login */}
          <div className="flex shrink-0 items-center justify-end gap-1.5 lg:gap-2">
            {isAdmin ? (
              <button
                type="button"
                onClick={onAdminClick}
                aria-label="Open Admin Dashboard"
                title="Admin Dashboard"
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-[var(--glass-edge)] bg-[var(--header-surface)] px-2.5 text-[11px] font-semibold text-[var(--header-fg)] whitespace-nowrap shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] backdrop-blur-md transition-colors hover:bg-[var(--header-surface-hover)] active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:h-9 lg:px-3.5 lg:text-xs"
              >
                <Shield className="h-3.5 w-3.5 text-[var(--header-accent-ink)]" aria-hidden="true" />
                <span>Admin</span>
              </button>
            ) : isSubscribed ? (
              <button
                type="button"
                onClick={onSubscribeClick}
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-[var(--glass-edge)] bg-[var(--header-surface)] px-3 text-[11px] font-bold text-[var(--header-fg)] whitespace-nowrap shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] backdrop-blur-md transition-colors hover:bg-[var(--header-surface-hover)] active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 lg:h-9 lg:px-4 lg:text-xs"
              >
                <Check className="h-3 w-3 text-red-400 lg:h-3.5 lg:w-3.5" strokeWidth={2.75} aria-hidden="true" />
                <span>{branding.subscribedLabel || DEFAULT_SITE_BRANDING.subscribedLabel}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onSubscribeClick}
                aria-label={branding.subscribeLabel || DEFAULT_SITE_BRANDING.subscribeLabel}
                title={branding.subscribeLabel || DEFAULT_SITE_BRANDING.subscribeLabel}
                className="relative h-[26px] aspect-[3.45/1] shrink-0 overflow-hidden bg-transparent transition-transform hover:brightness-105 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 focus-visible:ring-offset-1 sm:h-8 lg:h-9"
              >
                <img
                  src="/assets/aistudio/pngtree-orange-subscribe-button-png-image_21052589_fedb2829.png"
                  alt={branding.subscribeLabel || DEFAULT_SITE_BRANDING.subscribeLabel}
                  decoding="async"
                  draggable={false}
                  className="pointer-events-none absolute left-1/2 top-1/2 w-[112%] max-w-none -translate-x-[49.8%] -translate-y-[47.84%] select-none"
                />
              </button>
            )}

            <button
              type="button"
              onClick={onLoginClick}
              aria-label={userEmail ? `Profile: ${userEmail}` : 'Login'}
              title={userEmail ? `Profile · ${userEmail}` : 'Login'}
              className={`inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full transition-[transform,opacity,background-color] active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:h-9 ${
                userEmail
                  ? 'w-8 border border-brand/45 bg-brand/20 text-xs font-bold uppercase text-[var(--header-accent-ink)] backdrop-blur-md lg:w-9'
                  : 'w-8 hover:opacity-85 lg:w-auto lg:border lg:border-[var(--glass-edge)] lg:bg-[var(--header-surface)] lg:px-3.5 lg:text-xs lg:font-semibold lg:text-[var(--header-fg)] lg:shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] lg:backdrop-blur-md lg:hover:bg-[var(--header-surface-hover)] lg:hover:opacity-100'
              }`}
            >
              {userEmail ? (
                <span>{userEmail.charAt(0).toUpperCase()}</span>
              ) : (
                <>
                  <img
                    src="/assets/aistudio/6681204_ea0387bf.png"
                    alt=""
                    aria-hidden="true"
                    draggable={false}
                    className="pointer-events-none h-7 w-7 shrink-0 select-none object-contain lg:h-5 lg:w-5"
                  />
                  <span className="hidden lg:inline">Login</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>
    </div>
  );
}
