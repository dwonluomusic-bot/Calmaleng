import { Search, X, Check, User, Shield } from 'lucide-react';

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
    <header className="sticky top-0 z-30 h-[54px] sm:h-[60px] w-full bg-[#121824]/95 backdrop-blur-md border-b border-[#1c2332] pt-[env(safe-area-inset-top)]">
      <div className="w-full max-w-[1600px] mx-auto h-full px-3 sm:px-5 md:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-4">
        {/* Brand Logo */}
        <button
          type="button"
          onClick={onLogoClick}
          className="flex items-center shrink-0 min-h-[44px] min-w-[44px] justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#fb954d] rounded-lg"
          aria-label="CALMALENG.NET Home"
        >
          <img
            src="/images/logo.jpg"
            alt="CALMALENG.NET"
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-full object-cover ring-1 ring-white/15 shrink-0"
          />
        </button>

        {/* Search Input */}
        <div className="flex-1 min-w-0 max-w-xs sm:max-w-md lg:max-w-lg mx-0.5 sm:mx-2">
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
              } rounded-full bg-[#0e151f] border border-[#222a3a] text-xs sm:text-[13px] text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fb954d]/70 focus:ring-1 focus:ring-[#fb954d]/40 transition-colors`}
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
              className="h-9 sm:h-10 px-2.5 sm:px-3.5 rounded-full bg-[#1b2438] hover:bg-[#24304a] border border-[#8b93f8]/50 text-[#c7cbff] text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-colors active:scale-95"
            >
              <Shield className="w-3.5 h-3.5 text-[#fb954d]" aria-hidden="true" />
              <span className="hidden md:inline">Admin</span>
            </button>
          )}

          <button
            type="button"
            onClick={onSubscribeClick}
            className={`h-9 sm:h-10 px-2.5 sm:px-4 rounded-full text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#fb954d] ${
              isSubscribed
                ? 'bg-[#1a2b23] text-[#6ee7b7] border border-[#2c5e44]'
                : 'bg-gradient-to-b from-[#fb954d] to-[#fa8a40] hover:from-[#fca161] hover:to-[#fb954d] text-white shadow-sm shadow-[#fa8a40]/20'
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
            className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center shrink-0 transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8b93f8] ${
              userEmail
                ? 'bg-[#1c2438] border border-[#8b93f8] text-[#8b93f8] text-xs font-bold uppercase'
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
