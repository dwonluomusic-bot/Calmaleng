import { useEffect, useRef, useState } from 'react';
import { Search, X, Check, User, Shield } from 'lucide-react';
import { BRAND_LOGO_FALLBACK, BRAND_LOGO_SOURCE } from '../data/brand';

interface HeaderProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onLogoClick: () => void;
  onUploadClick: () => void;
  onSubscribeClick: () => void;
  onLoginClick: () => void;
  onAdminClick: () => void;
  isSubscribed: boolean;
  isAdmin: boolean;
  userEmail: string | null;
}

export function Header({
  searchQuery,
  onSearchChange,
  onLogoClick,
  onSubscribeClick,
  onLoginClick,
  onAdminClick,
  isSubscribed,
  isAdmin,
  userEmail,
}: HeaderProps) {
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const isSearchExpanded = isSearchOpen || searchQuery.trim().length > 0;

  useEffect(() => {
    if (isSearchOpen) {
      searchInputRef.current?.focus();
    }
  }, [isSearchOpen]);

  const handleSearchToggle = () => {
    if (isSearchExpanded && !searchQuery.trim()) {
      setIsSearchOpen(false);
      return;
    }
    setIsSearchOpen(true);
    window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
  };

  const handleClearOrClose = () => {
    onSearchChange('');
    setIsSearchOpen(false);
  };

  return (
    <header className="sticky top-0 z-30 w-full border-b border-white/10 bg-[#09090b]/95 text-white pt-[env(safe-area-inset-top)] backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-x-2 gap-y-2 px-3 py-1.5 sm:grid sm:grid-cols-[1fr_auto_1fr] sm:items-center sm:gap-x-4 sm:px-6 sm:py-2.5">
        <button
          type="button"
          onClick={onLogoClick}
          className="group order-1 flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md transition-transform active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c] sm:col-start-1 sm:justify-self-start"
          aria-label="Wanluomovies home"
        >
          <img
            src={BRAND_LOGO_SOURCE}
            onError={(event) => {
              event.currentTarget.onerror = null;
              event.currentTarget.src = BRAND_LOGO_FALLBACK;
            }}
            alt="Wanluomovies logo"
            decoding="async"
            className="h-11 w-11 sm:h-14 sm:w-14 shrink-0 object-contain mix-blend-screen bg-transparent animate-header-logo-wobble"
          />
        </button>

        {/* Centered Action Cluster: Subscribe/Admin + Expandable Search + Login */}
        <div className="contents sm:col-start-2 sm:row-start-1 sm:flex sm:items-center sm:justify-center sm:gap-2.5 sm:justify-self-center">
          <div className="order-2 flex flex-wrap items-center justify-center gap-2 sm:contents">
            <button
              type="button"
              onClick={handleSearchToggle}
              aria-label={isSearchExpanded ? 'Focus search' : 'Search movies and series'}
              aria-expanded={isSearchExpanded}
              title="Search"
              className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c] sm:order-1 ${
                isSearchExpanded ? 'sm:hidden ' : ''
              }${
                searchQuery.trim()
                  ? 'bg-[#ea580c]/20 border border-[#ea580c]/80 text-[#f97316]'
                  : 'bg-[#16161b] hover:bg-[#222229] border border-white/15 text-white'
              }`}
            >
              <Search className="w-4 h-4 sm:w-[18px] sm:h-[18px]" aria-hidden="true" />
            </button>

            {isAdmin ? (
              <button
                type="button"
                onClick={onAdminClick}
                aria-label="Open Admin Dashboard"
                title="Admin Dashboard"
                className="h-11 px-3.5 sm:px-4 rounded-full bg-[#16161b] hover:bg-[#222229] border border-[#ea580c]/60 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c] sm:order-2"
              >
                <Shield className="w-4 h-4 text-[#f97316]" aria-hidden="true" />
                <span>Admin</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onSubscribeClick}
                className={`h-11 px-3.5 sm:px-4 rounded-full text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#f97316] sm:order-2 ${
                  isSubscribed
                    ? 'bg-[#ea580c]/20 text-[#fdba74] border border-[#ea580c]/60'
                    : 'bg-[#ea580c] hover:bg-[#c2410c] text-white shadow-sm shadow-[#ea580c]/30'
                }`}
              >
                {isSubscribed && <Check className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />}
                <span>{isSubscribed ? 'Subscribed' : 'Subscribe'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onLoginClick}
              aria-label={userEmail ? `Account: ${userEmail}` : 'Log in'}
              title={userEmail ? userEmail : 'Log in'}
              className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c] sm:order-3 ${
                userEmail
                  ? 'bg-[#ea580c]/20 border border-[#ea580c] text-[#f97316] text-sm font-bold uppercase'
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

          {isSearchExpanded && (
            <div className="order-4 w-full max-w-md mx-auto min-w-0 sm:order-3 sm:mx-0 sm:w-56 md:w-64 lg:w-72">
              <label className="relative flex items-center w-full">
                <Search
                  className="w-4 h-4 text-zinc-400 absolute left-3.5 pointer-events-none shrink-0"
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      handleClearOrClose();
                    }
                  }}
                  placeholder="Search movies..."
                  aria-label="Search movies and series"
                  className="w-full h-11 pl-10 pr-10 rounded-full bg-[#16161b] border border-white/15 text-sm text-white placeholder-zinc-400 focus:outline-none focus:border-[#ea580c] focus:ring-1 focus:ring-[#ea580c]/50 transition-colors"
                />
                <button
                  type="button"
                  onClick={handleClearOrClose}
                  aria-label={searchQuery ? 'Clear search' : 'Close search'}
                  className="absolute right-1.5 text-zinc-400 hover:text-white p-1.5 rounded-full"
                >
                  <X className="w-4 h-4" />
                </button>
              </label>
            </div>
          )}
        </div>

        {/* Right Symmetry Spacer */}
        <div className="order-3 h-11 w-11 shrink-0 sm:col-start-3 sm:h-0 sm:w-0" aria-hidden="true" />
      </div>
    </header>
  );
}
