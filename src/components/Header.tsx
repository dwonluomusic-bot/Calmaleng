import { useEffect, useRef, useState } from 'react';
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
  const searchContainerRef = useRef<HTMLFormElement | null>(null);
  const searchToggleRef = useRef<HTMLButtonElement | null>(null);
  const [isSearchOpen, setIsSearchOpen] = useState(false);

  const siteName = branding.siteName || DEFAULT_SITE_BRANDING.siteName;
  const logoSrc = branding.logoUrl || DEFAULT_SITE_BRANDING.logoUrl;
  const logoFallback = branding.logoFallbackUrl || DEFAULT_SITE_BRANDING.logoFallbackUrl;
  const resolvedPlaceholder =
    searchPlaceholder || branding.searchPlaceholder || DEFAULT_SITE_BRANDING.searchPlaceholder;
  const hasSearchQuery = Boolean(searchQuery.trim());

  useEffect(() => {
    if (!isSearchOpen) return;
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [isSearchOpen]);

  useEffect(() => {
    if (!isSearchOpen) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(target) &&
        !searchToggleRef.current?.contains(target) &&
        !searchQuery.trim()
      ) {
        setIsSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [isSearchOpen, searchQuery]);

  const handleCloseSearch = () => {
    if (onSearchChange && searchQuery) {
      onSearchChange('');
    }
    setIsSearchOpen(false);
  };

  return (
    <div className="sticky top-0 z-40 w-full px-2 pt-[max(6px,env(safe-area-inset-top))] sm:px-4 lg:px-6 lg:pt-2">
      <header
        className="luo-header-glass relative mx-auto w-full max-w-7xl rounded-full px-3 py-1.5 text-[var(--header-fg)] transition-all lg:px-4 lg:py-2"
      >
        <div className="flex items-center justify-between gap-1.5 sm:gap-2 lg:gap-4">
          {/* Left: Circular Black Logo + WANLUOMOVIES Brand Name */}
          <button
            type="button"
            onClick={onLogoClick}
            className="group flex min-w-0 shrink items-center gap-1.5 rounded-full bg-transparent transition-transform active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:gap-2"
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
            <span className="racer-header-title truncate text-[clamp(7.2px,1.92vw,12px)] font-extrabold uppercase leading-[1.1] tracking-[0.05em]">
              WANLUOMOVIES
            </span>
          </button>

          {/* Right: Search Icon + Subscribe/Admin + Profile/Login */}
          <div className="flex shrink-0 items-center justify-end gap-1 lg:gap-2">
            {onSearchChange && (
              <button
                ref={searchToggleRef}
                type="button"
                onClick={() => setIsSearchOpen((prev) => !prev)}
                aria-label={isSearchOpen ? 'Hide search' : 'Open search'}
                aria-expanded={isSearchOpen}
                title="Search"
                className={`relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:h-9 lg:w-9 ${
                  isSearchOpen || hasSearchQuery
                    ? 'border-brand bg-brand/15 text-brand-ink'
                    : 'border-[var(--header-border)] bg-[var(--header-surface)] text-foreground hover:bg-[var(--header-surface-hover)]'
                }`}
              >
                <Search className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" />
                {!isSearchOpen && hasSearchQuery && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-brand"
                  />
                )}
              </button>
            )}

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
                    ? 'border border-[var(--header-border)] bg-[var(--header-surface)] text-foreground hover:bg-[var(--header-surface-hover)]'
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

      {/* Dropdown search bar rendered directly underneath the header */}
      {onSearchChange && isSearchOpen && (
        <form
          ref={searchContainerRef}
          role="search"
          onSubmit={(e) => e.preventDefault()}
          className="mx-auto mt-1.5 w-full max-w-7xl"
        >
          <label className="luo-header-glass relative flex h-10 items-center rounded-full border border-brand bg-[var(--surface-strong)] ring-2 ring-brand/20 shadow-md transition-all lg:h-11">
            <Search
              className="pointer-events-none absolute left-3.5 h-4 w-4 text-muted lg:left-4"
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
                  handleCloseSearch();
                }
              }}
              placeholder={resolvedPlaceholder}
              aria-label="Search Nigerians and Action"
              className="h-full w-full rounded-full bg-transparent pl-10 pr-10 text-sm text-foreground placeholder:text-muted focus:outline-none [&::-webkit-search-cancel-button]:hidden lg:pl-11"
            />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleCloseSearch}
              aria-label={hasSearchQuery ? 'Clear and close search' : 'Close search'}
              className="absolute right-1.5 flex h-7 w-7 items-center justify-center rounded-full text-muted hover:text-foreground transition-colors lg:h-8 lg:w-8"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </label>
        </form>
      )}
    </div>
  );
}
