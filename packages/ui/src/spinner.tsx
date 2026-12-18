import type { ReactElement } from 'react';
import { cn } from './lib/cn';

/** Circular brand-blue loading ring (an open arc), like the GANNAR sportsbook's. */
export function Spinner({ label, className }: { label: string; className?: string }): ReactElement {
  return (
    <span
      role="status"
      aria-label={label}
      className={cn('inline-flex size-12 items-center justify-center', className)}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 48 48"
        fill="none"
        className="size-full animate-spin text-primary motion-reduce:animate-pulse"
      >
        <circle
          cx="24"
          cy="24"
          r="20"
          stroke="currentColor"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray="100 26"
        />
      </svg>
    </span>
  );
}
