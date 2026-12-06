import { useEffect, useRef, useState } from 'react';
import { Search, X, Check, User, Shield, Upload } from 'lucide-react';
import { BRAND_LOGO_FALLBACK, BRAND_LOGO_SOURCE } from '../data/brand';
import { PWAInstallButton } from './PWAInstallButton';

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
  isSplashAdOpen?: boolean;
}

export function Header({
  searchQuery,
  onSearchChange,
  onLogoClick,
  onUploadClick,
  onSubscribeClick,
  onLoginClick,
  onAdminClick,
  isSubscribed,
  isAdmin,
  userEmail,
  isSplashAdOpen = false,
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
    <header className="sticky top-0 z-30 w-full border-b border-foreground/10 bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-x-2.5 gap-y-2 px-4 py-2 sm:flex-nowrap sm:px-6 sm:py-2.5">
        <button
          type="button"
          onClick={onLogoClick}
          className="order-1 flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00e2a1]"
          aria-label="WANLUOMOVIES home"
        >
          <img
            src={BRAND_LOGO_SOURCE}
            onError={(event) => {
              event.currentTarget.onerror = null;
              event.currentTarget.src = BRAND_LOGO_FALLBACK;
            }}
            alt="WANLUOMOVIES logo"
            decoding="async"
            className="h-11 w-11 sm:h-14 sm:w-14 shrink-0 object-contain mix-blend-screen bg-transparent"
          />
        </button>

        {/* Primary Action Controls */}
        <div className="order-2 ml-auto flex items-center gap-2 sm:gap-2.5 shrink-0">
          <PWAInstallButton
            variant="header"
            autoCycle
            cyclePaused={isSplashAdOpen}
          />
          <button
            type="button"
            onClick={onUploadClick}
            aria-label="Upload Song"
            title="Upload Song (Audio Only)"
            className="h-10 sm:h-11 px-3.5 sm:px-4 rounded-full bg-[#131925] hover:bg-[#1a2232] border border-[#2f3541] hover:border-[#00e2a1]/60 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00e2a1]"
          >
            <Upload className="w-4 h-4 text-[#00e2a1]" aria-hidden="true" />
            <span>Upload</span>
          </button>

          {isAdmin ? (
            <button
              type="button"
              onClick={onAdminClick}
              aria-label="Open Admin Dashboard"
              title="Admin Dashboard"
              className="h-10 sm:h-11 px-3.5 sm:px-4 rounded-full bg-[#1b2438] hover:bg-[#24304a] border border-[#00c8d7]/50 text-[#c7cbff] text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors active:scale-95"
            >
              <Shield className="w-4 h-4 text-[#00e2a1]" aria-hidden="true" />
              <span>Admin</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSubscribeClick}
              className={`h-10 sm:h-11 px-3.5 sm:px-4 rounded-full text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-yellow-400 ${
                isSubscribed
                  ? 'bg-[#1a2b23] text-[#6ee7b7] border border-[#2c5e44]'
                  : 'bg-gradient-to-b from-yellow-400 to-amber-500 hover:from-yellow-300 hover:to-amber-400 text-gray-950 shadow-sm shadow-yellow-500/20'
              }`}
            >
              {isSubscribed && <Check className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />}
              <span>{isSubscribed ? 'Subscribed' : 'Subscribe'}</span>
            </button>
          )}
        </div>

        {/* Expanded Search Input (inline near Login on sm+, clean full-width row on mobile) */}
        {isSearchExpanded && (
          <div className="order-4 w-full min-w-0 sm:order-3 sm:w-64 md:w-80">
            <label className="relative flex items-center w-full">
              <Search
                className="w-4 h-4 text-[#6d778a] absolute left-3.5 pointer-events-none shrink-0"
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
                className="w-full h-10 sm:h-11 pl-10 pr-10 rounded-full bg-[#0e151f] border border-[#222a3a] text-sm text-white placeholder-[#6d778a] focus:outline-none focus:border-[#00e2a1]/70 focus:ring-1 focus:ring-[#00e2a1]/40 transition-colors"
              />
              <button
                type="button"
                onClick={handleClearOrClose}
                aria-label={searchQuery ? 'Clear search' : 'Close search'}
                className="absolute right-1.5 text-[#6d778a] hover:text-white p-1.5 rounded-full"
              >
                <X className="w-4 h-4" />
              </button>
            </label>
          </div>
        )}

        {/* Search Circle + Login Circle */}
        <div className="order-3 sm:order-4 flex items-center gap-2 sm:gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleSearchToggle}
            aria-label={isSearchExpanded ? 'Focus search' : 'Search movies and series'}
            aria-expanded={isSearchExpanded}
            title="Search"
            className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center shrink-0 transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00e2a1] ${
              isSearchExpanded ? 'sm:hidden ' : ''
            }${
              searchQuery.trim()
                ? 'bg-[#123027] border border-[#00e2a1]/70 text-[#00e2a1]'
                : 'bg-[#131925] hover:bg-[#1a2232] border border-[#2f3541] text-white'
            }`}
          >
            <Search className="w-4 h-4 sm:w-[18px] sm:h-[18px]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onLoginClick}
            aria-label={userEmail ? `Account: ${userEmail}` : 'Log in'}
            title={userEmail ? userEmail : 'Log in'}
            className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center shrink-0 transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00c8d7] ${
              userEmail
                ? 'bg-[#1c2438] border border-[#00c8d7] text-[#00c8d7] text-sm font-bold uppercase'
                : 'bg-[#131925] hover:bg-[#1a2232] border border-[#2f3541] text-white'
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
