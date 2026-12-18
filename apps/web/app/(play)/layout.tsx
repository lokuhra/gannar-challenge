import type { ReactElement, ReactNode } from 'react';
import { AppShell } from '../../components/app-shell';
import { crossLinks } from '../../lib/host-routing';

export default function PlayLayout({ children }: { children: ReactNode }): ReactElement {
  return (
    <AppShell section="play" crossLinks={crossLinks()}>
      {children}
    </AppShell>
  );
}
