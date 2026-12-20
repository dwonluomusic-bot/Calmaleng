import type { NavigationItem } from '../data/siteAppearance';
import { NavigationIcon } from './NavigationIcon';

interface DesktopSidebarProps {
  items: NavigationItem[];
  activeItemId: string;
  isLoginOpen: boolean;
  isSubscribeOpen?: boolean;
  onSelectItem: (item: NavigationItem) => void;
}

export function DesktopSidebar({
  items,
  activeItemId,
  isLoginOpen,
  isSubscribeOpen = false,
  onSelectItem,
}: DesktopSidebarProps) {
  const safeItems = items.length > 0 ? items : [];

  return (
    <aside
      aria-label="Desktop sidebar navigation"
      className="hidden lg:block w-[224px] shrink-0 pl-3 py-3 text-[var(--header-fg)]"
    >
      <nav
        aria-label="Primary navigation"
        className="sticky top-[77px] max-h-[calc(100dvh-92px)] overflow-y-auto rounded-[28px] glass-panel backdrop-blur-2xl px-2.5 py-3.5 space-y-1.5"
      >
        {safeItems.map((item) => {
          const isActive =
            item.actionType === 'login'
              ? isLoginOpen
              : item.actionType === 'subscribe'
              ? !isLoginOpen && isSubscribeOpen
              : !isLoginOpen && !isSubscribeOpen && activeItemId === item.id;

          const rowClassName = `group flex min-h-[44px] w-full items-center gap-3 rounded-full px-3 py-2 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
            isActive
              ? 'bg-brand/20 text-[var(--header-accent-ink)] ring-1 ring-brand/45 font-semibold'
              : 'text-[var(--header-muted)] hover:bg-[var(--header-surface-hover)] hover:text-[var(--header-fg)] font-medium'
          }`;

          const iconCircleClassName = `flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black transition-all ${
            isActive
              ? 'text-[#fdba74] ring-2 ring-[#fb923c] shadow-sm shadow-[#fb923c]/35'
              : 'text-white ring-1 ring-white/20 group-hover:ring-[#fb923c]/50'
          }`;

          const iconClassName = 'w-[18px] h-[18px] shrink-0';

          if (item.actionType === 'external-url' && item.url) {
            return (
              <a
                key={item.id}
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className={rowClassName}
              >
                <span className={iconCircleClassName}>
                  <NavigationIcon icon={item.icon} className={iconClassName} />
                </span>
                <span className="truncate whitespace-nowrap">{item.label}</span>
              </a>
            );
          }

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectItem(item)}
              aria-current={isActive ? 'page' : undefined}
              className={rowClassName}
            >
              <span className={iconCircleClassName}>
                <NavigationIcon icon={item.icon} className={iconClassName} />
              </span>
              <span className="truncate whitespace-nowrap">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </aside>
  );
}
