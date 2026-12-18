import type { ReactElement } from 'react';
import { Toaster as Sonner, toast, type ToasterProps } from 'sonner';

/** Sonner toast region themed with GANNAR tokens (the popover surface and border). */
export function Toaster(props: ToasterProps): ReactElement {
  return (
    <Sonner
      theme="dark"
      toastOptions={{
        classNames: {
          toast: 'border border-border bg-popover text-foreground',
          description: 'text-muted-foreground',
        },
      }}
      {...props}
    />
  );
}

export { toast };
