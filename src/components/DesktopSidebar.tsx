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
      className="hidden lg:block w-[210px] shrink-0 border-r border-[var(--header-border)] text-[var(--header-fg)]"
      style={{ backgroundColor: 'var(--header-bg)' }}
    >
      <nav
        aria-label="Primary navigation"
        className="sticky top-[77px] max-h-[calc(100dvh-77px)] overflow-y-auto px-3 py-4 space-y-1"
      >
        {safeItems.map((item) => {
          const isActive =
            item.actionType === 'login'
              ? isLoginOpen
              : item.actionType === 'subscribe'
              ? !isLoginOpen && isSubscribeOpen
              : !isLoginOpen && !isSubscribeOpen && activeItemId === item.id;

          const rowClassName = `group flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
            isActive
              ? 'bg-brand/20 text-[var(--header-accent-ink)] ring-1 ring-brand/45 font-semibold'
              : 'text-[var(--header-muted)] hover:bg-[var(--header-surface-hover)] hover:text-[var(--header-fg)] font-medium'
          }`;

          const iconClassName = `w-5 h-5 shrink-0 transition-colors ${
            isActive ? 'text-[var(--header-accent-ink)]' : 'text-[var(--header-muted)] group-hover:text-[var(--header-fg)]'
          }`;

          if (item.actionType === 'external-url' && item.url) {
            return (
              <a
                key={item.id}
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className={rowClassName}
              >
                <NavigationIcon icon={item.icon} className={iconClassName} />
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
              <NavigationIcon icon={item.icon} className={iconClassName} />
              <span className="truncate whitespace-nowrap">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </aside>
  );
}
