import type { ReactElement } from 'react';

/** A football (lucide has none): outline, centre patch and the seams to the edge. Decorative. */
export function BallIcon({ className }: { className?: string }): ReactElement {
  return (
    <svg
      aria-hidden={true}
      focusable="false"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <circle cx="12" cy="12" r="9.5" />
      <path d="M12 8.2l3.4 2.5-1.3 4h-4.2l-1.3-4z" fill="currentColor" />
      <path d="M12 8.2V2.6M15.4 10.7l5.3-1.7M14.1 14.7l3.3 4.5M9.9 14.7l-3.3 4.5M8.6 10.7L3.3 9" />
    </svg>
  );
}
