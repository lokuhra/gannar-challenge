import type { ReactElement } from 'react';
import { cn } from './lib/cn';

export function LiveDot({ label, className }: { label: string; className?: string }): ReactElement {
  return (
    <span
      role="status"
      aria-label={label}
      className={cn('relative inline-flex size-2.5', className)}
    >
      <span
        aria-hidden="true"
        className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60 motion-reduce:animate-none"
      />
      <span aria-hidden="true" className="relative inline-flex size-2.5 rounded-full bg-success" />
    </span>
  );
}
