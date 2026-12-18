import type { ReactElement, ReactNode } from 'react';
import { AppShell } from '../../../components/app-shell';

export default function ConsoleLayout({ children }: { children: ReactNode }): ReactElement {
  return <AppShell section="backoffice">{children}</AppShell>;
}
