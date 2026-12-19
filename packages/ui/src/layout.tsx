import type { ReactNode, ReactElement } from 'react';
import { cn } from './lib/cn';

export interface NavItem {
  href: string;
  label: string;
  current?: boolean;
  icon?: ReactNode;
}

/** Header with the permanent demo banner (D009): simulated balances, technical challenge. */
export function Header({
  brand,
  banner,
  actions,
  className,
}: {
  brand: ReactNode;
  banner: string;
  actions?: ReactNode;
  className?: string;
}): ReactElement {
  return (
    <header className={cn('gnr-header flex items-center gap-4 px-4', className)}>
      <div className="text-lg font-extrabold">{brand}</div>
      <p
        role="note"
        className="rounded-md bg-demo-banner px-3 py-1 text-xs font-semibold text-demo-banner-text"
      >
        {banner}
      </p>
      <div className="ml-auto flex items-center gap-2">{actions}</div>
    </header>
  );
}

export function Sidebar({
  label,
  items,
  className,
}: {
  label: string;
  items: readonly NavItem[];
  className?: string;
}): ReactElement {
  return (
    <nav aria-label={label} className={cn('gnr-sidebar hidden px-3 min-[1101px]:block', className)}>
      {/* Stuck below the header with its own scroll (T102); the padding keeps focus outlines unclipped. */}
      <div className="sticky top-20 -mx-0.5 flex max-h-[calc(100dvh-6.5rem)] flex-col gap-1 overflow-y-auto overscroll-contain p-0.5">
        {items.map((item) => (
          <a
            key={item.href}
            href={item.href}
            aria-current={item.current ? 'page' : undefined}
            className="gnr-sidebar-item"
          >
            {item.icon}
            {item.label}
          </a>
        ))}
      </div>
    </nav>
  );
}

export function MobileNav({
  label,
  items,
  className,
}: {
  label: string;
  items: readonly NavItem[];
  className?: string;
}): ReactElement {
  return (
    <nav
      aria-label={label}
      className={cn(
        'fixed inset-x-0 bottom-0 z-40 flex h-[67px] items-center justify-around border-t border-border bg-mobile-nav min-[1101px]:hidden',
        className,
      )}
    >
      {items.map((item) => (
        <a
          key={item.href}
          href={item.href}
          aria-current={item.current ? 'page' : undefined}
          className="flex flex-col items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-sidebar-text hover:bg-secondary hover:text-foreground aria-[current=page]:text-foreground"
        >
          {item.icon}
          {item.label}
        </a>
      ))}
    </nav>
  );
}
