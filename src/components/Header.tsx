import { useRef } from 'react';
import { Check, Search, Shield, X } from 'lucide-react';
import { DEFAULT_SITE_BRANDING, type SiteBrandingSettings } from '../data/siteAppearance';

interface HeaderProps {
  branding?: SiteBrandingSettings;
  onLogoClick: () => void;
  onLiveTvClick?: () => void;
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
  const hasSearchQuery = Boolean(searchQuery.trim());

  return (
    <div className="sticky top-0 z-40 w-full">
      <header
        className="relative w-full border-b border-[#d8e3f5] bg-[#f0f5fc] pt-[max(6px,env(safe-area-inset-top))] pb-1.5 text-slate-800 shadow-[0_6px_18px_-8px_rgba(91,116,204,0.28)] transition-all lg:pt-2 lg:pb-2"
      >
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-2 px-3 sm:gap-3 sm:px-4 lg:gap-5 lg:px-6">
          {/* Left: Logo + Live TV badge */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={onLogoClick}
              className="group flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-black p-1 shadow-sm ring-1 ring-black/10 transition-transform active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6b86cf] sm:h-9 sm:w-9 lg:h-10 lg:w-10"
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
                className="h-full w-full shrink-0 object-contain animate-header-logo-wobble"
              />
            </button>

            <div
              className="pointer-events-none flex h-8 w-[50px] shrink-0 items-center justify-center overflow-hidden select-none sm:h-9 sm:w-[66px] lg:h-10 lg:w-[74px]"
              aria-hidden="true"
            >
              <img
                src="/assets/aistudio/live-tv-logo-free-vector_0a77ed25.jpg"
                alt="Live TV"
                decoding="async"
                draggable={false}
                className="aspect-square w-full scale-[1.24] object-contain mix-blend-multiply"
              />
            </div>
          </div>

          {/* Center: Minimal pill search bar matching the header color */}
          {onSearchChange && (
            <form
              role="search"
              onSubmit={(e) => e.preventDefault()}
              className="min-w-0 flex-1 max-w-md lg:max-w-lg"
            >
              <label className="relative flex h-8 items-center rounded-full border border-white bg-[#f0f5fc] shadow-[0_3px_12px_-3px_rgba(91,116,204,0.34),inset_0_1px_2px_rgba(255,255,255,0.9)] transition-all focus-within:border-[#6b86cf]/60 focus-within:ring-2 focus-within:ring-[#6b86cf]/30 sm:h-9">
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
                  className="h-full w-full rounded-full bg-transparent pl-3.5 pr-8 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none [&::-webkit-search-cancel-button]:hidden sm:pl-4 sm:pr-10 lg:pl-5 lg:text-sm"
                />
                {hasSearchQuery ? (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => onSearchChange('')}
                    aria-label="Clear search"
                    className="absolute right-1 flex h-6 w-6 items-center justify-center rounded-full text-[#6b86cf] transition-colors hover:bg-[#6b86cf]/15 hover:text-[#4c67b8] sm:right-1.5 sm:h-7 sm:w-7"
                  >
                    <X className="h-3.5 w-3.5 sm:h-4 sm:w-4" strokeWidth={2.5} aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => searchInputRef.current?.focus()}
                    aria-label="Focus search"
                    className="absolute right-1 flex h-6 w-6 items-center justify-center rounded-full text-[#6b86cf] transition-colors hover:bg-[#6b86cf]/15 hover:text-[#4c67b8] sm:right-1.5 sm:h-7 sm:w-7"
                  >
                    <Search className="h-4 w-4 sm:h-[18px] sm:w-[18px]" strokeWidth={2.75} aria-hidden="true" />
                  </button>
                )}
              </label>
            </form>
          )}

          {/* Right: Subscribe/Admin + Profile/Login */}
          <div className="flex shrink-0 items-center justify-end gap-1.5 lg:gap-2">
            {isAdmin ? (
              <button
                type="button"
                onClick={onAdminClick}
                aria-label="Open Admin Dashboard"
                title="Admin Dashboard"
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-[#6b86cf]/35 bg-white/85 px-2.5 text-[11px] font-semibold text-slate-800 whitespace-nowrap shadow-xs transition-colors hover:bg-white active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6b86cf] lg:h-9 lg:px-3.5 lg:text-xs"
              >
                <Shield className="h-3.5 w-3.5 text-[#5b74cc]" aria-hidden="true" />
                <span>Admin</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onSubscribeClick}
                className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-[11px] font-bold whitespace-nowrap shadow-xs transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 lg:h-9 lg:px-4 lg:text-xs ${
                  isSubscribed
                    ? 'border border-[#d8e3f5] bg-white/85 text-slate-800 hover:bg-white'
                    : 'border border-red-300/70 bg-red-400 text-white shadow-sm shadow-red-400/25 hover:bg-red-500'
                }`}
              >
                {isSubscribed && (
                  <Check className="h-3 w-3 text-red-400 lg:h-3.5 lg:w-3.5" strokeWidth={2.75} aria-hidden="true" />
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
              className={`inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full transition-[transform,opacity,background-color] active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6b86cf] lg:h-9 ${
                userEmail
                  ? 'w-8 border border-[#6b86cf]/45 bg-[#6b86cf]/15 text-xs font-bold uppercase text-[#4c67b8] lg:w-9'
                  : 'w-8 hover:opacity-85 lg:w-auto lg:border lg:border-[#d8e3f5] lg:bg-white/85 lg:px-3.5 lg:text-xs lg:font-semibold lg:text-slate-700 lg:hover:bg-white lg:hover:opacity-100'
              }`}
            >
              {userEmail ? (
                <span>{userEmail.charAt(0).toUpperCase()}</span>
              ) : (
                <>
                  <img
                    src="/assets/aistudio/6681204_ea0387bf.png"
                    alt=""
                    aria-hidden="true"
                    draggable={false}
                    className="pointer-events-none h-7 w-7 shrink-0 select-none object-contain lg:h-5 lg:w-5"
                  />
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
