import type { ReactElement } from 'react';

/** Hamburger icon, exactly design/gannar/icons/menu.svg (folder not part of the public copy). */
export function MenuIcon(): ReactElement {
  return (
    <svg viewBox="0 0 17 12" fill="none" aria-hidden="true" className="size-5 text-white">
      <rect y="0" width="16.89" height="1.88" rx=".94" fill="currentColor" />
      <rect y="5.05" width="16.89" height="1.88" rx=".94" fill="currentColor" />
      <rect y="10.09" width="8.44" height="1.88" rx=".94" fill="currentColor" />
    </svg>
  );
}

/** Account avatar, exactly design/gannar/icons/user-avatar.html (folder not part of the public copy). */
export function UserAvatar(): ReactElement {
  return (
    <span
      data-testid="user-avatar"
      className="flex size-8 items-center justify-center rounded-full border border-border bg-accent"
    >
      <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true" className="size-4 text-white">
        <path d="M9.893 2C7.282 2 5.157 4.01 5.157 6.482s2.125 4.483 4.736 4.483 4.736-2.011 4.736-4.483S12.504 2 9.893 2m5.892 11.893a6.94 6.94 0 0 0-4.84-1.932H8.84A6.94 6.94 0 0 0 4 13.893c-1.29 1.24-2 2.877-2 4.609 0 .275.236.498.526.498H17.26c.29 0 .526-.223.526-.498 0-1.732-.71-3.369-2.001-4.609" />
      </svg>
    </span>
  );
}
