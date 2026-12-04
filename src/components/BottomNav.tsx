import { Home, Film, Tv, UserCircle2 } from 'lucide-react';
import type { PublicNavigationId, PublicNavigationStyle } from '../data/siteAppearance';

export type NavTab = 'home' | 'movies' | 'series' | 'login';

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
  const tabs: { id: NavTab; icon: typeof Home }[] = [
    { id: 'home', icon: Home },
    { id: 'movies', icon: Film },
    { id: 'series', icon: Tv },
    { id: 'login', icon: UserCircle2 },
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
        className={`mx-auto grid grid-cols-4 ${
          navigationStyle === 'floating'
            ? 'mb-2 h-[58px] max-w-md rounded-full border border-foreground/10 bg-background/95 px-2 shadow-2xl'
            : 'h-[54px] w-full max-w-3xl'
        }`}
      >
        {tabs.map(({ id, icon: Icon }) => {
          const isActive = id === 'login' ? isLoginOpen : !isLoginOpen && activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              aria-current={isActive ? 'page' : undefined}
              className={`mx-1 my-1 flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#00e2a1] ${
                isActive
                  ? navigationStyle === 'floating'
                    ? 'bg-[#123027] text-[#00e2a1]'
                    : 'text-[#00e2a1]'
                  : 'text-[#687285] hover:text-[#a2acc0]'
              }`}
            >
              <Icon
                className="w-[19px] h-[19px]"
                strokeWidth={isActive ? 2.2 : 1.75}
                aria-hidden="true"
              />
              <span className="mt-0.5 w-full truncate px-1 text-center text-sm font-medium leading-none">
                {labels[id]}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
