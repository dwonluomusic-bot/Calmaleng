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
    <div className="sticky top-0 z-40 w-full">
      <header
        className="relative w-full border-b border-white/15 bg-black pt-[max(6px,env(safe-area-inset-top))] pb-1.5 text-white shadow-lg transition-all lg:pt-2 lg:pb-2"
      >
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-1.5 px-3 sm:gap-2 sm:px-4 lg:gap-4 lg:px-6">
          {/* Left: Logo + WANLUOMOVIES Brand Name */}
          <button
            type="button"
            onClick={onLogoClick}
            className="group flex h-9 min-w-0 shrink items-center gap-1.5 rounded-full bg-transparent transition-transform active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:gap-2 lg:h-10"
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
              className="h-8 w-8 shrink-0 object-contain bg-transparent animate-header-logo-wobble lg:h-9 lg:w-9"
            />
            <svg
              viewBox="0 0 440 64"
              preserveAspectRatio="xMinYMid meet"
              role="img"
              aria-label="WANLUOMOVIES"
              className="block h-[20px] w-auto max-w-[148px] shrink-0 sm:h-[23px] sm:max-w-[185px] lg:h-[26px] lg:max-w-[220px]"
            >
              <defs>
                <linearGradient id="wanluo-color-fill" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#fff71a" />
                  <stop offset="46%" stopColor="#ffd012" />
                  <stop offset="100%" stopColor="#ff7c0f" />
                </linearGradient>
              </defs>
              {/* Deep maroon 3D inner extrusion */}
              <text
                x="14"
                y="46.8"
                fontSize="41"
                letterSpacing="1.6"
                fill="#4a0000"
                stroke="#4a0000"
                strokeWidth="9"
                strokeLinejoin="round"
                paintOrder="stroke fill"
                className="color-effect-text"
              >
                WANLUOMOVIES
              </text>
              {/* Crimson border + glossy yellow-to-orange fill */}
              <text
                x="14"
                y="45"
                fontSize="41"
                letterSpacing="1.6"
                fill="url(#wanluo-color-fill)"
                stroke="#b80000"
                strokeWidth="7.5"
                strokeLinejoin="round"
                paintOrder="stroke fill"
                className="color-effect-text"
              >
                WANLUOMOVIES
              </text>
            </svg>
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
                    ? 'border-brand bg-brand/25 text-brand-bright'
                    : 'border-white/20 bg-white/10 text-white hover:bg-white/20'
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
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-brand/60 bg-white/10 px-2.5 text-[11px] font-semibold text-white whitespace-nowrap shadow-xs transition-colors hover:bg-white/20 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:h-9 lg:px-3.5 lg:text-xs"
              >
                <Shield className="h-3.5 w-3.5 text-brand-bright" aria-hidden="true" />
                <span>Admin</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onSubscribeClick}
                className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-[11px] font-bold whitespace-nowrap shadow-xs transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:h-9 lg:px-4 lg:text-xs ${
                  isSubscribed
                    ? 'border border-white/20 bg-white/10 text-white hover:bg-white/20'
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
                  ? 'w-8 border border-brand bg-brand/25 text-xs font-bold uppercase text-brand-bright lg:w-9'
                  : 'w-8 border border-white/20 bg-white/10 text-white hover:bg-white/20 lg:w-auto lg:px-3.5 lg:text-xs lg:font-semibold'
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
          className="mx-auto mt-1.5 w-full max-w-7xl px-2 sm:px-4 lg:px-6"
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
