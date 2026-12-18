import { X } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import type { ComponentProps, ReactElement } from 'react';
import { cn } from './lib/cn';

export const Drawer = DialogPrimitive.Root;
export const DrawerTitle = DialogPrimitive.Title;

/**
 * Slide-over panel, from the left or (`side="bottom"`) a bottom sheet: focus is trapped, Esc and the
 * overlay close it (Radix Dialog).
 */
export function DrawerContent({
  className,
  children,
  closeLabel,
  side = 'left',
  ...props
}: ComponentProps<typeof DialogPrimitive.Content> & {
  closeLabel: string;
  side?: 'left' | 'bottom';
}): ReactElement {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-overlay" />
      <DialogPrimitive.Content
        aria-describedby={undefined}
        className={cn(
          'fixed z-50 flex flex-col gap-2 overflow-y-auto bg-sidebar p-3 text-foreground shadow-lg',
          side === 'left'
            ? 'inset-y-0 left-0 w-[270px] max-w-[85vw] border-r border-sidebar-border'
            : 'inset-x-0 bottom-0 max-h-[85vh] rounded-t-2xl border-t border-sidebar-border',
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
