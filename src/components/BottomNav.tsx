import { Home, Film, Tv, UserCircle2 } from 'lucide-react';

export type NavTab = 'home' | 'movies' | 'series' | 'login';

interface BottomNavProps {
  activeTab: NavTab;
  isLoginOpen: boolean;
  onSelectTab: (tab: NavTab) => void;
}

export function BottomNav({ activeTab, isLoginOpen, onSelectTab }: BottomNavProps) {
  const tabs: { id: NavTab; label: string; icon: typeof Home }[] = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'movies', label: 'Movies', icon: Film },
    { id: 'series', label: 'Series', icon: Tv },
    { id: 'login', label: 'Login', icon: UserCircle2 },
  ];

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed bottom-0 inset-x-0 z-40 border-t border-foreground/10 bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md"
    >
      <div className="w-full max-w-3xl mx-auto h-[54px] grid grid-cols-4">
        {tabs.map(({ id, label, icon: Icon }) => {
          const isActive = id === 'login' ? isLoginOpen : !isLoginOpen && activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              aria-current={isActive ? 'page' : undefined}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#00e2a1] ${
                isActive ? 'text-[#00e2a1]' : 'text-[#687285] hover:text-[#a2acc0]'
              }`}
            >
              <Icon
                className="w-[19px] h-[19px]"
                strokeWidth={isActive ? 2.2 : 1.75}
                aria-hidden="true"
              />
              <span className="text-[10px] font-medium tracking-tight leading-none mt-0.5">
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
