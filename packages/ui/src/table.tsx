import type { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes, ReactElement } from 'react';
import { cn } from './lib/cn';

export function TablePanel({ className, ...props }: HTMLAttributes<HTMLDivElement>): ReactElement {
  // Focusable so a keyboard user can scroll a table wider than the screen (WCAG 2.1.1, axe scrollable-region-focusable)
  return (
    <div
      tabIndex={0}
      className={cn(
        'gnr-table-panel relative overflow-x-auto outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring',
        className,
      )}
      {...props}
    />
  );
}
/** `stacked`: under 48rem each row becomes a card, every cell led by its `label` (see `.ui-stacked`). */
export function Table({
  className,
  stacked = false,
  ...props
}: HTMLAttributes<HTMLTableElement> & { stacked?: boolean }): ReactElement {
  return <table className={cn('gnr-table', stacked && 'ui-stacked', className)} {...props} />;
}
export function TableHeader(props: HTMLAttributes<HTMLTableSectionElement>): ReactElement {
  return <thead {...props} />;
}
export function TableBody(props: HTMLAttributes<HTMLTableSectionElement>): ReactElement {
  return <tbody {...props} />;
}
export function TableRow(props: HTMLAttributes<HTMLTableRowElement>): ReactElement {
  return <tr {...props} />;
}
export function TableHead({
  className,
  ...props
}: ThHTMLAttributes<HTMLTableCellElement>): ReactElement {
  return <th className={cn('text-left', className)} {...props} />;
}
/** `label` names the column; a stacked table shows it before the value on a phone. */
export function TableCell({
  label,
  ...props
}: TdHTMLAttributes<HTMLTableCellElement> & { label?: string }): ReactElement {
  return <td {...(label === undefined ? {} : { 'data-label': label })} {...props} />;
}
