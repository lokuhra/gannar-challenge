import type { ButtonHTMLAttributes, ReactElement } from 'react';
import { cn } from './lib/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'success' | 'outline' | 'ghost';

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary: 'gnr-btn-primary',
  secondary: 'gnr-btn-secondary',
  success: 'gnr-btn-success',
  outline: 'gnr-btn-outline',
  ghost: 'gnr-btn-ghost',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'md' | 'lg';
}

export function Button({
  variant = 'primary',
  size = 'md',
  type = 'button',
  className,
  ...props
}: ButtonProps): ReactElement {
  return (
    <button
      type={type}
      className={cn(
        'gnr-btn gnr-btn-rim',
        VARIANT_CLASS[variant],
        size === 'lg' && 'gnr-btn-lg',
        className,
      )}
      {...props}
    />
  );
}
