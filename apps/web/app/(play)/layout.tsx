import type { ReactElement, ReactNode } from 'react';
import { PlayerShell } from '../../components/player-shell';

export default function PlayLayout({ children }: { children: ReactNode }): ReactElement {
  return <PlayerShell>{children}</PlayerShell>;
}
