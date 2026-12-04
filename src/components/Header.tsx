import { Search, X } from 'lucide-react';

interface HeaderProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onLogoClick: () => void;
}

export function Header({ searchQuery, onSearchChange, onLogoClick }: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 h-[54px] sm:h-[60px] w-full bg-[#121824]/95 backdrop-blur-md border-b border-[#1c2332] pt-[env(safe-area-inset-top)]">
      <div className="w-full max-w-[1600px] mx-auto h-full px-3 sm:px-5 md:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-4">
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

        <div className="flex-1 min-w-0 max-w-xs sm:max-w-md lg:max-w-lg mx-0.5 sm:mx-2">
          <label className="relative flex items-center w-full">
            <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#6d778a] absolute left-2.5 sm:left-3.5 pointer-events-none shrink-0" aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder="Search movies..."
              aria-label="Search movies and series"
              className={`w-full h-9 sm:h-10 pl-7 sm:pl-9 ${searchQuery ? 'pr-7 sm:pr-8' : 'pr-2.5 sm:pr-3.5'} rounded-full bg-[#0e151f] border border-[#222a3a] text-xs sm:text-[13px] text-white placeholder-[#6d778a] focus:outline-none focus:border-[#fb954d]/70 focus:ring-1 focus:ring-[#fb954d]/40 transition-colors`}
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
      </div>
    </header>
  );
}
