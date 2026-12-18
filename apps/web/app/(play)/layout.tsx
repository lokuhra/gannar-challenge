import type { ReactElement, ReactNode } from 'react';
import { AppShell } from '../../components/app-shell';

export default function PlayLayout({ children }: { children: ReactNode }): ReactElement {
  return <AppShell section="play">{children}</AppShell>;
}
