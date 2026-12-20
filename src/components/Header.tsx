import { useRef, useState } from 'react';
import { Bell, Check, Search, Shield, User, X } from 'lucide-react';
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
  const [searchExpanded, setSearchExpanded] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const siteName = branding.siteName || DEFAULT_SITE_BRANDING.siteName;
  const logoSrc = branding.logoUrl || DEFAULT_SITE_BRANDING.logoUrl;
  const logoFallback = branding.logoFallbackUrl || DEFAULT_SITE_BRANDING.logoFallbackUrl;
  const resolvedPlaceholder =
    searchPlaceholder || branding.searchPlaceholder || DEFAULT_SITE_BRANDING.searchPlaceholder;

  return (
    <div className="sticky top-0 z-30 w-full px-2 pt-[max(6px,env(safe-area-inset-top))] sm:px-4 lg:px-6 lg:pt-2">
      <header
        className="luo-header-glass relative mx-auto w-full max-w-7xl rounded-full px-3 py-1.5 text-[var(--header-fg)] transition-all lg:px-4 lg:py-2"
      >
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 lg:flex lg:items-center lg:justify-between lg:gap-4">
          {/* Left: Circular Black Logo */}
          <button
            type="button"
            onClick={onLogoClick}
            className="group order-1 col-start-1 flex shrink-0 items-center rounded-full bg-transparent transition-transform active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            aria-label={`${siteName} home`}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#fb923c]/45 bg-black p-1 shadow-sm shadow-[#fb923c]/25 lg:h-10 lg:w-10">
              <img
                src={logoSrc}
                onError={(event) => {
                  event.currentTarget.onerror = null;
                  event.currentTarget.src = logoFallback;
                }}
                alt={`${siteName} logo`}
                decoding="async"
                className="h-full w-full shrink-0 object-contain bg-transparent animate-header-logo-wobble"
              />
            </span>
          </button>

          {/* Search bar (compact middle slot on mobile, drops under header on focus; centered flexible slot on desktop) */}
          {onSearchChange && (
            <form
              role="search"
              onSubmit={(e) => e.preventDefault()}
              className={`order-2 col-start-2 min-w-0 justify-self-end w-full lg:max-w-lg lg:flex-1 lg:justify-self-auto ${
                searchExpanded
                  ? 'max-lg:absolute max-lg:inset-x-0 max-lg:top-full max-lg:mt-2 max-lg:z-40 max-lg:w-full'
                  : ''
              }`}
            >
              <label
                className={`relative flex items-center rounded-full border border-[var(--glass-edge)] bg-[var(--glass-strong)] backdrop-blur-xl shadow-xs transition-colors focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/25 ${
                  searchExpanded
                    ? 'max-lg:h-11 max-lg:border-brand/50 max-lg:bg-[var(--surface-strong)] max-lg:shadow-lg'
                    : 'h-8 lg:h-9'
                }`}
              >
                <Search
                  className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-muted lg:left-3.5 lg:h-4 lg:w-4"
                  strokeWidth={2.25}
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={searchQuery}
                  onFocus={() => setSearchExpanded(true)}
                  onBlur={() => setSearchExpanded(false)}
                  onChange={(e) => onSearchChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      if (searchQuery) onSearchChange('');
                      searchInputRef.current?.blur();
                      setSearchExpanded(false);
                    }
                  }}
                  placeholder={resolvedPlaceholder}
                  aria-label="Search movies and series"
                  className={`h-full w-full rounded-full bg-transparent pl-8 pr-8 text-foreground placeholder:text-muted focus:outline-none [&::-webkit-search-cancel-button]:hidden lg:pl-10 lg:pr-10 lg:text-sm ${
                    searchExpanded ? 'max-lg:text-base max-lg:pl-10 max-lg:pr-10' : 'text-xs'
                  }`}
                />
                {(searchQuery.trim() || searchExpanded) && (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      if (searchQuery.trim()) {
                        onSearchChange('');
                      } else {
                        searchInputRef.current?.blur();
                        setSearchExpanded(false);
                      }
                    }}
                    aria-label={searchQuery.trim() ? 'Clear search' : 'Close search'}
                    className={`absolute right-1 flex h-7 w-7 items-center justify-center rounded-full text-muted hover:text-foreground transition-colors ${
                      !searchQuery.trim() ? 'lg:hidden' : ''
                    }`}
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </label>
            </form>
          )}

          {/* Right: Subscribe/Admin + Profile/Login */}
          <div className="order-3 col-start-3 flex shrink-0 items-center justify-end gap-1 lg:gap-2">
            {isAdmin ? (
              <button
                type="button"
                onClick={onAdminClick}
                aria-label="Open Admin Dashboard"
                title="Admin Dashboard"
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-brand/45 bg-[var(--surface-strong)] px-2.5 text-[11px] font-semibold text-foreground whitespace-nowrap shadow-xs transition-colors hover:bg-[var(--surface-hover)] active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:h-9 lg:px-3.5 lg:text-xs"
              >
                <Shield className="h-3.5 w-3.5 text-brand-ink" aria-hidden="true" />
                <span>Admin</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onSubscribeClick}
                className={`relative inline-flex h-8 shrink-0 items-center gap-1 overflow-hidden rounded-lg px-2.5 text-[10px] font-extrabold uppercase tracking-wider whitespace-nowrap transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-1 lg:h-9 lg:gap-1.5 lg:px-4 lg:text-xs ${
                  isSubscribed
                    ? 'border border-neutral-300 bg-neutral-100 text-neutral-800 shadow-xs hover:bg-neutral-200 dark:border-white/20 dark:bg-white/10 dark:text-white dark:hover:bg-white/15'
                    : 'bg-gradient-to-b from-[#ff3b30] via-[#e50914] to-[#b80008] text-white shadow-[0_2px_8px_rgba(229,9,20,0.45),inset_0_1px_0_rgba(255,255,255,0.4)] ring-1 ring-[#990000]/40 hover:brightness-110'
                }`}
              >
                {!isSubscribed && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/25 to-transparent"
                  />
                )}
                {isSubscribed ? (
                  <Check className="relative h-3 w-3 lg:h-3.5 lg:w-3.5" strokeWidth={2.75} aria-hidden="true" />
                ) : (
                  <Bell
                    className="relative h-3 w-3 fill-white text-white lg:h-3.5 lg:w-3.5"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                )}
                <span className="relative">
                  {isSubscribed
                    ? branding.subscribedLabel || DEFAULT_SITE_BRANDING.subscribedLabel
                    : branding.subscribeLabel || DEFAULT_SITE_BRANDING.subscribeLabel}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onLoginClick}
              aria-label={userEmail ? `Profile: ${userEmail}` : 'Login'}
              title={userEmail ? `Profile · ${userEmail}` : 'Login'}
              className={`inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:h-9 ${
                userEmail
                  ? 'w-8 border border-brand bg-brand/15 text-xs font-bold uppercase text-brand-ink lg:w-9'
                  : 'w-8 border border-[var(--border-subtle)] bg-[var(--surface-strong)] text-foreground hover:bg-[var(--surface-hover)] lg:w-auto lg:px-3.5 lg:text-xs lg:font-semibold'
              }`}
            >
              {userEmail ? (
                <span>{userEmail.charAt(0).toUpperCase()}</span>
              ) : (
                <>
                  <User className="h-4 w-4" aria-hidden="true" />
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
