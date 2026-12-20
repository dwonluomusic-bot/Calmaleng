import type { NavigationItem, PublicNavigationStyle } from '../data/siteAppearance';
import { NavigationIcon } from './NavigationIcon';

export type NavTab = 'home' | 'movies' | 'series' | 'shorts' | 'live-tv' | 'agent' | 'login';

interface BottomNavProps {
  items: NavigationItem[];
  activeItemId: string;
  isLoginOpen: boolean;
  isSubscribeOpen?: boolean;
  navigationStyle: PublicNavigationStyle;
  onSelectItem: (item: NavigationItem) => void;
}

export function BottomNav({
  items,
  activeItemId,
  isLoginOpen,
  isSubscribeOpen = false,
  navigationStyle,
  onSelectItem,
}: BottomNavProps) {
  const safeItems = items.length > 0 ? items : [];
  const isScrollable = safeItems.length > 8;
  const isDenseGrid = safeItems.length >= 7 && safeItems.length <= 8;

  const iconClassName = isDenseGrid
    ? 'w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0'
    : 'w-[18px] h-[18px] shrink-0';

  const hasLongLabel = !isDenseGrid && safeItems.some((item) => item.label.trim().length > 9);

  const labelClassName = isDenseGrid
    ? 'mt-0.5 w-full truncate text-center text-[9px] min-[390px]:text-[10px] sm:text-xs font-medium tracking-[-0.025em] sm:tracking-normal leading-none'
    : hasLongLabel
    ? 'mt-0.5 w-full truncate px-0.5 text-center text-[9.5px] min-[390px]:text-[10.5px] sm:text-xs font-medium tracking-[-0.02em] sm:tracking-normal leading-none'
    : 'mt-0.5 w-full truncate px-0.5 text-center text-[11px] sm:text-xs font-medium leading-none';

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed inset-x-0 bottom-0 z-40 mx-auto w-full max-w-7xl border-t border-[var(--glass-edge)] bg-[var(--glass-strong)] [background-image:var(--glass-sheen)] backdrop-blur-2xl shadow-[0_1px_0_0_rgba(255,255,255,0.95)_inset,0_-10px_30px_-14px_rgba(0,0,0,0.18)] text-[var(--header-fg)] lg:hidden pb-[env(safe-area-inset-bottom)]"
    >
      <div
        className={`mx-auto ${
          isScrollable ? 'flex items-center overflow-x-auto' : 'grid'
        } h-[60px] w-full max-w-4xl`}
        style={
          !isScrollable && safeItems.length > 0
            ? { gridTemplateColumns: `repeat(${safeItems.length}, minmax(0, 1fr))` }
            : undefined
        }
      >
        {safeItems.map((item) => {
          const isActive =
            item.actionType === 'login'
              ? isLoginOpen
              : item.actionType === 'subscribe'
              ? !isLoginOpen && isSubscribeOpen
              : !isLoginOpen && !isSubscribeOpen && activeItemId === item.id;

          const baseClassName = `${
            isDenseGrid ? 'mx-0 px-[1px] sm:mx-0.5 sm:px-1' : 'mx-0.5'
          } my-1 flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand ${
            isScrollable ? 'min-w-[72px] flex-1 shrink-0 px-2' : 'min-w-0'
          } ${
            isActive
              ? 'text-[var(--header-accent-ink)] font-semibold'
              : 'text-[var(--header-muted)] hover:text-[var(--header-fg)]'
          }`;

          if (item.actionType === 'external-url' && item.url) {
            return (
              <a
                key={item.id}
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className={baseClassName}
              >
                <NavigationIcon icon={item.icon} className={iconClassName} />
                <span className={labelClassName}>{item.label}</span>
              </a>
            );
          }

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectItem(item)}
              aria-current={isActive ? 'page' : undefined}
              className={baseClassName}
            >
              <NavigationIcon icon={item.icon} className={iconClassName} />
              <span className={labelClassName}>{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
