import { Check, Shield, User } from 'lucide-react';
import { BRAND_LOGO_FALLBACK, BRAND_LOGO_SOURCE } from '../data/brand';

interface HeaderProps {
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
  onLogoClick,
  onSubscribeClick,
  onLoginClick,
  onAdminClick,
  isSubscribed,
  isAdmin,
  userEmail,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 w-full border-b border-white/10 bg-[#09090b]/95 text-white pt-[env(safe-area-inset-top)] backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-2.5 px-3 py-1.5 sm:gap-4 sm:px-6 sm:py-2.5">
        <button
          type="button"
          onClick={onLogoClick}
          className="group flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md bg-transparent transition-transform active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c]"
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
            className="h-11 w-11 sm:h-14 sm:w-14 shrink-0 object-contain bg-transparent animate-header-logo-wobble"
          />
        </button>

        {/* Right Action Cluster: Subscribe/Admin + Right-Corner Login */}
        <div className="flex items-center justify-end gap-2 sm:gap-2.5">
          {isAdmin ? (
            <button
              type="button"
              onClick={onAdminClick}
              aria-label="Open Admin Dashboard"
              title="Admin Dashboard"
              className="h-11 px-3.5 sm:px-4 rounded-full bg-[#16161b] hover:bg-[#222229] border border-[#ea580c]/60 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c]"
            >
              <Shield className="w-4 h-4 text-[#f97316]" aria-hidden="true" />
              <span>Admin</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSubscribeClick}
              className={`h-9 px-3 sm:px-3.5 rounded-full text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#f97316] ${
                isSubscribed
                  ? 'bg-[#ea580c]/20 text-[#fdba74] border border-[#ea580c]/60'
                  : 'bg-[#ea580c] hover:bg-[#c2410c] text-white shadow-sm shadow-[#ea580c]/30'
              }`}
            >
              {isSubscribed && <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5" aria-hidden="true" />}
              <span>{isSubscribed ? 'Subscribed' : 'Subscribe'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onLoginClick}
            aria-label={userEmail ? `Account: ${userEmail}` : 'Log in'}
            title={userEmail ? userEmail : 'Log in'}
            className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c] ${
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
      </div>
    </header>
  );
}
