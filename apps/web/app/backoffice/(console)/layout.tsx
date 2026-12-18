import type { ReactElement, ReactNode } from 'react';
import { AppShell } from '../../../components/app-shell';
import { crossLinks } from '../../../lib/host-routing';

export default function ConsoleLayout({ children }: { children: ReactNode }): ReactElement {
  return (
    <AppShell section="backoffice" crossLinks={crossLinks()}>
      {children}
    </AppShell>
  );
}
