import type { HTMLAttributes, ReactElement } from 'react';
import { cn } from './lib/cn';

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>): ReactElement {
  return <div className={cn('gnr-card', className)} {...props} />;
}

export function CardBody({ className, ...props }: HTMLAttributes<HTMLDivElement>): ReactElement {
  return <div className={cn('gnr-card-body', className)} {...props} />;
}
