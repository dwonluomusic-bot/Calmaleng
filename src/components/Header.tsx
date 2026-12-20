import { useRef } from 'react';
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
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const siteName = branding.siteName || DEFAULT_SITE_BRANDING.siteName;
  const logoSrc = branding.logoUrl || DEFAULT_SITE_BRANDING.logoUrl;
  const logoFallback = branding.logoFallbackUrl || DEFAULT_SITE_BRANDING.logoFallbackUrl;
  const resolvedPlaceholder =
    searchPlaceholder || branding.searchPlaceholder || DEFAULT_SITE_BRANDING.searchPlaceholder;

  return (
    <div className="sticky top-0 z-40 w-full px-2 pt-[max(6px,env(safe-area-inset-top))] sm:px-4 lg:px-6 lg:pt-2">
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
            <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-brand/45 bg-slate-950/90 p-1 shadow-sm shadow-brand/25 lg:h-10 lg:w-10">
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

          {/* Search bar (stays fixed inside header at constant size while searching) */}
          {onSearchChange && (
            <form
              role="search"
              onSubmit={(e) => e.preventDefault()}
              className="order-2 col-start-2 min-w-0 justify-self-end w-full lg:max-w-lg lg:flex-1 lg:justify-self-auto"
            >
              <label className="relative flex h-8 items-center rounded-full border border-[var(--glass-edge)] bg-[var(--glass-strong)] [background-image:var(--glass-sheen)] backdrop-blur-xl shadow-[0_1px_0_0_rgba(255,255,255,0.92)_inset,0_0_0_1px_rgba(0,0,0,0.06)] transition-colors focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/25 lg:h-9">
                <Search
                  className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-muted lg:left-3.5 lg:h-4 lg:w-4"
                  strokeWidth={2.25}
                  aria-hidden="true"
                />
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
                  className="h-full w-full rounded-full bg-transparent pl-8 pr-8 text-xs text-foreground placeholder:text-muted focus:outline-none [&::-webkit-search-cancel-button]:hidden lg:pl-10 lg:pr-10 lg:text-sm"
                />
                {searchQuery.trim() && (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => onSearchChange('')}
                    aria-label="Clear search"
                    className="absolute right-1 flex h-7 w-7 items-center justify-center rounded-full text-muted hover:text-foreground transition-colors"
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
                className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-[11px] font-bold whitespace-nowrap shadow-xs transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:h-9 lg:px-4 lg:text-xs ${
                  isSubscribed
                    ? 'border border-[var(--glass-edge)] bg-[var(--surface-strong)] backdrop-blur-md text-foreground hover:bg-[var(--surface-hover)]'
                    : 'border border-white/35 bg-brand text-white shadow-sm shadow-brand/25 hover:brightness-110'
                }`}
              >
                {isSubscribed && (
                  <Check className="h-3 w-3 lg:h-3.5 lg:w-3.5" strokeWidth={2.75} aria-hidden="true" />
                )}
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
