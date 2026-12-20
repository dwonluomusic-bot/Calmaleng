import { useRef, useState } from 'react';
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
            className="group order-1 flex shrink-0 items-center rounded-full bg-transparent transition-transform active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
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

          {/* Search bar (compact middle slot on mobile, expands on focus; centered flexible slot on desktop) */}
          {onSearchChange && (
            <form
              role="search"
              onSubmit={(e) => e.preventDefault()}
              className={`order-2 min-w-0 justify-self-end w-full lg:max-w-lg lg:flex-1 lg:justify-self-auto ${
                searchExpanded
                  ? 'max-lg:absolute max-lg:inset-x-2 max-lg:top-1 max-lg:z-40 max-lg:w-[calc(100%-16px)]'
                  : ''
              }`}
            >
              <label
                className={`relative flex items-center rounded-full border border-[var(--glass-edge)] bg-[var(--glass-strong)] backdrop-blur-xl shadow-xs transition-colors focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/25 ${
                  searchExpanded ? 'max-lg:h-11 max-lg:bg-white/95' : 'h-8 lg:h-9'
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
                    searchExpanded ? 'max-lg:text-base max-lg:pr-10' : 'text-xs'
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
          <div className="order-3 flex shrink-0 items-center justify-end gap-1 lg:gap-2">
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
                className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-[10.5px] font-bold whitespace-nowrap transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:h-9 lg:px-4 lg:text-xs ${
                  isSubscribed
                    ? 'border border-brand/50 bg-brand/15 text-brand-ink'
                    : 'bg-gradient-to-r from-brand to-[var(--brand-secondary)] text-brand-foreground shadow-sm shadow-brand/30 hover:brightness-105'
                }`}
              >
                {isSubscribed && <Check className="h-3 w-3 lg:h-3.5 lg:w-3.5" aria-hidden="true" />}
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
