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
    ? 'w-[18px] h-[18px] sm:w-5 sm:h-5 shrink-0'
    : 'w-5 h-5 shrink-0';

  const hasLongLabel = !isDenseGrid && safeItems.some((item) => item.label.trim().length > 9);

  const labelClassName = isDenseGrid
    ? 'mt-0.5 w-full truncate text-center text-[9px] min-[390px]:text-[10px] sm:text-xs font-medium tracking-[-0.025em] sm:tracking-normal leading-none'
    : hasLongLabel
    ? 'mt-0.5 w-full truncate px-0.5 text-center text-[9.5px] min-[390px]:text-[10.5px] sm:text-xs font-medium tracking-[-0.02em] sm:tracking-normal leading-none'
    : 'mt-0.5 w-full truncate px-0.5 text-center text-[11px] sm:text-xs font-medium leading-none';

  const headerMatchedBgStyle = {
    backgroundColor: 'var(--header-bg)',
  };

  return (
    <nav
      aria-label="Primary navigation"
      className={`fixed inset-x-0 bottom-0 z-40 mx-auto w-full max-w-7xl text-[var(--header-fg)] lg:hidden ${
        navigationStyle === 'floating'
          ? isDenseGrid
            ? 'bg-transparent px-1.5 sm:px-3 pb-[env(safe-area-inset-bottom)]'
            : 'bg-transparent px-3 pb-[env(safe-area-inset-bottom)]'
          : 'border-t border-[var(--header-border)] shadow-lg pb-[env(safe-area-inset-bottom)]'
      }`}
      style={navigationStyle === 'floating' ? undefined : headerMatchedBgStyle}
    >
      <div
        className={`mx-auto ${
          isScrollable ? 'flex items-center overflow-x-auto' : 'grid'
        } ${
          navigationStyle === 'floating'
            ? isDenseGrid
              ? 'mb-2 h-[58px] max-w-2xl rounded-full border border-[var(--header-border)] backdrop-blur-xl px-1 sm:px-2 shadow-xl shadow-black/25'
              : 'mb-2 h-[58px] max-w-xl rounded-full border border-[var(--header-border)] backdrop-blur-xl px-2 shadow-xl shadow-black/25'
            : 'h-[54px] w-full max-w-4xl'
        }`}
        style={{
          ...(!isScrollable && safeItems.length > 0
            ? { gridTemplateColumns: `repeat(${safeItems.length}, minmax(0, 1fr))` }
            : {}),
          ...(navigationStyle === 'floating' ? headerMatchedBgStyle : {}),
        }}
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
              ? navigationStyle === 'floating'
                ? 'bg-brand/20 text-[var(--header-accent-ink)] font-semibold'
                : 'text-[var(--header-accent-ink)] font-semibold'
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
