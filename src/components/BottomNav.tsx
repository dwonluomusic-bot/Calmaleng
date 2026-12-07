import { Home, Film, Tv, Radio, Music, UserCircle2 } from 'lucide-react';
import type { PublicNavigationId, PublicNavigationStyle } from '../data/siteAppearance';

export type NavTab = 'home' | 'movies' | 'series' | 'live-tv' | 'music' | 'login';

interface BottomNavProps {
  activeTab: NavTab;
  isLoginOpen: boolean;
  labels: Record<PublicNavigationId, string>;
  navigationStyle: PublicNavigationStyle;
  onSelectTab: (tab: NavTab) => void;
}

export function BottomNav({
  activeTab,
  isLoginOpen,
  labels,
  navigationStyle,
  onSelectTab,
}: BottomNavProps) {
  const tabs: { id: NavTab; labelKey: PublicNavigationId; icon: typeof Home }[] = [
    { id: 'home', labelKey: 'home', icon: Home },
    { id: 'movies', labelKey: 'movies', icon: Film },
    { id: 'series', labelKey: 'series', icon: Tv },
    { id: 'live-tv', labelKey: 'liveTv', icon: Radio },
    { id: 'music', labelKey: 'music', icon: Music },
    { id: 'login', labelKey: 'login', icon: UserCircle2 },
  ];

  return (
    <nav
      aria-label="Primary navigation"
      className={`fixed inset-x-0 bottom-0 z-40 backdrop-blur-md ${
        navigationStyle === 'floating'
          ? 'bg-transparent px-3 pb-[env(safe-area-inset-bottom)]'
          : 'border-t border-foreground/10 bg-background/95 pb-[env(safe-area-inset-bottom)]'
      }`}
    >
      <div
        className={`mx-auto grid grid-cols-6 ${
          navigationStyle === 'floating'
            ? 'mb-2 h-[58px] max-w-xl rounded-full border border-foreground/10 bg-background/95 px-2 shadow-2xl'
            : 'h-[54px] w-full max-w-3xl'
        }`}
      >
        {tabs.map(({ id, labelKey, icon: Icon }) => {
          const isActive = id === 'login' ? isLoginOpen : !isLoginOpen && activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              aria-current={isActive ? 'page' : undefined}
              className={`mx-0.5 my-1 flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ef4444] ${
                isActive
                  ? navigationStyle === 'floating'
                    ? 'bg-[#381519] text-[#ef4444]'
                    : 'text-[#ef4444]'
                  : 'text-[#687285] hover:text-[#a2acc0]'
              }`}
            >
              <Icon
                className="w-[18px] h-[18px]"
                strokeWidth={isActive ? 2.2 : 1.75}
                aria-hidden="true"
              />
              <span className="mt-0.5 w-full truncate px-0.5 text-center text-[11px] sm:text-xs font-medium leading-none">
                {labels[labelKey]}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
