import type { InputHTMLAttributes, ReactElement } from 'react';
import { cn } from './lib/cn';

export function Input({
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement>): ReactElement {
  return <input className={cn('gnr-input', className)} {...props} />;
}
