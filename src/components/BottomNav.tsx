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
      className={`fixed inset-x-0 bottom-0 z-40 mx-auto w-full max-w-7xl text-[var(--header-fg)] lg:hidden bg-transparent pb-[max(10px,env(safe-area-inset-bottom))] ${
        navigationStyle === 'floating'
          ? isDenseGrid
            ? 'px-2 sm:px-3'
            : 'px-2.5 sm:px-4'
          : 'px-2.5 sm:px-4'
      }`}
    >
      <div
        className={`mx-auto ${
          isScrollable ? 'flex items-center overflow-x-auto' : 'grid'
        } ${
          isDenseGrid
            ? 'h-[64px] max-w-2xl rounded-full border border-[var(--glass-edge)] bg-[var(--glass-strong)] backdrop-blur-2xl px-1.5 sm:px-2 shadow-[var(--shadow-glass)]'
            : 'h-[64px] max-w-xl rounded-full border border-[var(--glass-edge)] bg-[var(--glass-strong)] backdrop-blur-2xl px-2 shadow-[var(--shadow-glass)]'
        }`}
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
          } my-1 flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand ${
            isScrollable ? 'min-w-[72px] flex-1 shrink-0 px-2' : 'min-w-0'
          } ${
            isActive
              ? 'bg-brand/15 text-[var(--header-accent-ink)] font-semibold'
              : 'text-[var(--header-muted)] hover:text-[var(--header-fg)]'
          }`;

          const iconCircleClassName = `${
            isDenseGrid ? 'h-6 w-6 sm:h-7 sm:w-7' : 'h-7 w-7'
          } flex shrink-0 items-center justify-center rounded-full bg-black transition-all ${
            isActive
              ? 'text-[#fdba74] ring-2 ring-[#fb923c] shadow-sm shadow-[#fb923c]/40'
              : 'text-white ring-1 ring-white/20'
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
                <span className={iconCircleClassName}>
                  <NavigationIcon icon={item.icon} className={iconClassName} />
                </span>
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
              <span className={iconCircleClassName}>
                <NavigationIcon icon={item.icon} className={iconClassName} />
              </span>
              <span className={labelClassName}>{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
