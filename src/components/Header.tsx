import { useEffect, useRef, useState } from 'react';
import { Check, Search, Shield, User, X } from 'lucide-react';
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
  searchQuery?: string;
  onSearchChange?: (value: string) => void;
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
}: HeaderProps) {
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isSearchOpen) {
      searchInputRef.current?.focus();
    }
  }, [isSearchOpen]);

  const hasQuery = Boolean(searchQuery.trim());
  const siteName = branding.siteName || DEFAULT_SITE_BRANDING.siteName;
  const logoSrc = branding.logoUrl || DEFAULT_SITE_BRANDING.logoUrl;
  const logoFallback = branding.logoFallbackUrl || DEFAULT_SITE_BRANDING.logoFallbackUrl;

  const handleCloseSearch = () => {
    onSearchChange?.('');
    setIsSearchOpen(false);
  };

  return (
    <header
      className="sticky top-0 z-30 w-full border-b border-white/10 text-white pt-[env(safe-area-inset-top)] backdrop-blur-md"
      style={{ backgroundColor: 'color-mix(in srgb, var(--header-bg, #09090b) 95%, transparent)' }}
    >
      <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-2.5 px-3 py-1.5 sm:gap-4 sm:px-6 sm:py-2.5">
        <button
          type="button"
          onClick={() => {
            setIsSearchOpen(false);
            onLogoClick();
          }}
          className="group flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md bg-transparent transition-transform active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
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
            className="h-11 w-11 sm:h-14 sm:w-14 shrink-0 object-contain bg-transparent animate-header-logo-wobble"
          />
        </button>

        {/* Right Action Cluster: Circular Search + Subscribe/Admin + Right-Corner Login */}
        <div
          className={`flex items-center justify-end gap-2 sm:gap-2.5 ${
            isSearchOpen ? 'flex-1 sm:flex-initial' : ''
          }`}
        >
          {onSearchChange &&
            (isSearchOpen ? (
              <div className="flex flex-1 items-center gap-2 sm:flex-initial">
                <label className="relative flex flex-1 items-center sm:w-64 md:w-80">
                  <Search
                    className="pointer-events-none absolute left-3.5 h-4 w-4 shrink-0 text-zinc-400"
                    aria-hidden="true"
                  />
                  <input
                    ref={searchInputRef}
                    type="search"
                    value={searchQuery}
                    onChange={(e) => onSearchChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        if (searchQuery) {
                          onSearchChange('');
                        } else {
                          setIsSearchOpen(false);
                        }
                      }
                    }}
                    placeholder={branding.searchPlaceholder || DEFAULT_SITE_BRANDING.searchPlaceholder}
                    aria-label="Search movies and series"
                    className="h-11 w-full rounded-full border border-brand/60 bg-[#16161b] pl-10 pr-10 text-sm text-white placeholder-zinc-400 transition-colors focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand/50"
                  />
                  {hasQuery ? (
                    <button
                      type="button"
                      onClick={() => onSearchChange('')}
                      aria-label="Clear search"
                      className="absolute right-1.5 flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 transition-colors hover:text-white"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsSearchOpen(false)}
                      aria-label="Close search"
                      className="hidden sm:flex absolute right-1.5 h-8 w-8 items-center justify-center rounded-full text-zinc-400 transition-colors hover:text-white"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </label>

                <button
                  type="button"
                  onClick={handleCloseSearch}
                  aria-label="Close search"
                  className="sm:hidden w-11 h-11 rounded-full flex items-center justify-center shrink-0 bg-[#16161b] hover:bg-[#222229] border border-white/15 text-white transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setIsSearchOpen(true)}
                aria-label="Search titles"
                title="Search"
                className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                  hasQuery
                    ? 'bg-brand/20 border border-brand text-brand'
                    : 'bg-[#16161b] hover:bg-[#222229] border border-white/15 text-white'
                }`}
              >
                <Search className="w-4 h-4 sm:w-[18px] sm:h-[18px]" aria-hidden="true" />
              </button>
            ))}

          <PWAInstallButton
            variant="header"
            className={isSearchOpen ? 'hidden sm:inline-flex' : 'inline-flex'}
          />

          {isAdmin ? (
            <button
              type="button"
              onClick={onAdminClick}
              aria-label="Open Admin Dashboard"
              title="Admin Dashboard"
              className={`h-11 px-3.5 sm:px-4 rounded-full bg-[#16161b] hover:bg-[#222229] border border-brand/60 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 items-center gap-1.5 transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                isSearchOpen ? 'hidden sm:inline-flex' : 'inline-flex'
              }`}
            >
              <Shield className="w-4 h-4 text-brand" aria-hidden="true" />
              <span>Admin</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSubscribeClick}
              className={`h-9 px-3 sm:px-3.5 rounded-full text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 items-center gap-1 transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                isSearchOpen ? 'hidden sm:flex' : 'flex'
              } ${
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
            className={`w-11 h-11 rounded-full items-center justify-center shrink-0 transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
              isSearchOpen ? 'hidden sm:flex' : 'flex'
            } ${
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
