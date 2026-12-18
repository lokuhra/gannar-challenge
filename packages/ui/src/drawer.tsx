import { X } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import type { ComponentProps, ReactElement } from 'react';
import { cn } from './lib/cn';

export const Drawer = DialogPrimitive.Root;
export const DrawerTitle = DialogPrimitive.Title;

/** Slide-over panel from the left: focus is trapped, Esc and the overlay close it (Radix Dialog). */
export function DrawerContent({
  className,
  children,
  closeLabel,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content> & { closeLabel: string }): ReactElement {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-overlay" />
      <DialogPrimitive.Content
        aria-describedby={undefined}
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-[270px] max-w-[85vw] flex-col gap-2 overflow-y-auto border-r border-sidebar-border bg-sidebar p-3 text-foreground shadow-lg',
          className,
        )}
        {...props}
      >
        {children}
        <DialogPrimitive.Close
          aria-label={closeLabel}
          className="absolute right-3 top-3 grid size-10 place-items-center rounded-lg bg-secondary-active text-foreground-alt outline-none hover:text-foreground focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
        >
          <X aria-hidden={true} className="size-5" />
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export type DrawerContentProps = ComponentProps<typeof DrawerContent>;
