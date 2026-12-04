import { Search, X, Check, User, Shield } from 'lucide-react';
import { BRAND_LOGO_FALLBACK, BRAND_LOGO_SOURCE } from '../data/brand';

interface HeaderProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onLogoClick: () => void;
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
  return (
    <header className="sticky top-0 z-30 w-full border-b border-foreground/10 bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2 sm:px-6">
        {/* Brand Logo */}
        <button
          type="button"
          onClick={onLogoClick}
          className="flex items-center shrink-0 min-h-[44px] min-w-[44px] justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00e2a1] rounded-lg"
          aria-label="CALMALENG.NET Home"
        >
          <img
            src={BRAND_LOGO_SOURCE}
            onError={(event) => {
              event.currentTarget.onerror = null;
              event.currentTarget.src = BRAND_LOGO_FALLBACK;
            }}
            alt="Wanluo Movies logo"
            decoding="async"
            className="h-16 w-16 shrink-0 rounded-lg object-contain"
          />
        </button>

        {/* Search Input */}
        <div className="order-3 w-full min-w-0 max-w-none">
          <label className="relative flex items-center w-full">
            <Search
              className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#6d778a] absolute left-2.5 sm:left-3.5 pointer-events-none shrink-0"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search movies..."
              aria-label="Search movies and series"
              className={`w-full h-9 sm:h-10 pl-7 sm:pl-9 ${
                searchQuery ? 'pr-7 sm:pr-8' : 'pr-2.5 sm:pr-3.5'
              } rounded-full bg-[#0e151f] border border-[#222a3a] text-xs sm:text-[13px] text-white placeholder-[#6d778a] focus:outline-none focus:border-[#00e2a1]/70 focus:ring-1 focus:ring-[#00e2a1]/40 transition-colors`}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Clear search"
                className="absolute right-1.5 text-[#6d778a] hover:text-white p-1.5 rounded-full"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </label>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {isAdmin && (
            <button
              type="button"
              onClick={onAdminClick}
              aria-label="Open Admin Dashboard"
              title="Admin Dashboard"
              className="h-9 sm:h-10 px-2.5 sm:px-3.5 rounded-full bg-[#1b2438] hover:bg-[#24304a] border border-[#00c8d7]/50 text-[#c7cbff] text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-colors active:scale-95"
            >
              <Shield className="w-3.5 h-3.5 text-[#00e2a1]" aria-hidden="true" />
              <span className="hidden md:inline">Admin</span>
            </button>
          )}

          <button
            type="button"
            onClick={onSubscribeClick}
            className={`h-9 sm:h-10 px-2.5 sm:px-4 rounded-full text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00e2a1] ${
              isSubscribed
                ? 'bg-[#1a2b23] text-[#6ee7b7] border border-[#2c5e44]'
                : 'bg-gradient-to-b from-[#00e2a1] to-[#00c8d7] hover:from-[#00f0b1] hover:to-[#00e2a1] text-white shadow-sm shadow-[#00c8d7]/20'
            }`}
          >
            {isSubscribed && <Check className="w-3 h-3" aria-hidden="true" />}
            <span>{isSubscribed ? 'Subscribed' : 'Subscribe'}</span>
          </button>

          <button
            type="button"
            onClick={onLoginClick}
            aria-label={userEmail ? `Account: ${userEmail}` : 'Log in'}
            title={userEmail ? userEmail : 'Log in'}
            className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center shrink-0 transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00c8d7] ${
              userEmail
                ? 'bg-[#1c2438] border border-[#00c8d7] text-[#00c8d7] text-xs font-bold uppercase'
                : 'bg-[#131925] hover:bg-[#1a2232] border border-[#2f3541] text-white'
            }`}
          >
            {userEmail ? (
              <span>{userEmail.charAt(0).toUpperCase()}</span>
            ) : (
              <User className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
