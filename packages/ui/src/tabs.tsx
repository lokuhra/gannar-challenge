import { Tabs as TabsPrimitive } from 'radix-ui';
import type { ComponentProps, ReactElement } from 'react';
import { cn } from './lib/cn';

export const Tabs = TabsPrimitive.Root;

export function TabsList({
  className,
  ...props
}: ComponentProps<typeof TabsPrimitive.List>): ReactElement {
  return (
    <TabsPrimitive.List
      className={cn('inline-flex gap-1 rounded-md bg-secondary p-1', className)}
      {...props}
    />
  );
}

export function TabsTrigger({
  className,
  ...props
}: ComponentProps<typeof TabsPrimitive.Trigger>): ReactElement {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        'rounded-sm px-3 py-1.5 text-sm font-medium text-foreground-alt outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring hover:bg-secondary-hover hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-foreground data-[state=active]:hover:brightness-125',
        className,
      )}
      {...props}
    />
  );
}

export function TabsContent({
  className,
  ...props
}: ComponentProps<typeof TabsPrimitive.Content>): ReactElement {
  return <TabsPrimitive.Content className={cn('mt-4 outline-none', className)} {...props} />;
}
