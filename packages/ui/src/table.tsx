import type { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes, ReactElement } from 'react';
import { cn } from './lib/cn';

export function TablePanel({ className, ...props }: HTMLAttributes<HTMLDivElement>): ReactElement {
  return <div className={cn('gnr-table-panel overflow-x-auto', className)} {...props} />;
}
export function Table({ className, ...props }: HTMLAttributes<HTMLTableElement>): ReactElement {
  return <table className={cn('gnr-table', className)} {...props} />;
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
export function TableCell(props: TdHTMLAttributes<HTMLTableCellElement>): ReactElement {
  return <td {...props} />;
}
