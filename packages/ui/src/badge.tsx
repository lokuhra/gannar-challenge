import type { HTMLAttributes, ReactElement } from 'react';
import { cn } from './lib/cn';

export function Badge({ className, ...props }: HTMLAttributes<HTMLSpanElement>): ReactElement {
  return <span className={cn('gnr-badge', className)} {...props} />;
}

export function Pill({ className, ...props }: HTMLAttributes<HTMLSpanElement>): ReactElement {
  return <span className={cn('gnr-pill', className)} {...props} />;
}
