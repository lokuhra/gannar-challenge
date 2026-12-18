import type { ReactElement, ReactNode } from 'react';
import { SportsbookFrame } from '../../../components/sportsbook-frame';

/** Football pages (list, live, upcoming, event) share the bet slip; `/bets` and the rest do not. */
export default function SportsbookLayout({ children }: { children: ReactNode }): ReactElement {
  return <SportsbookFrame>{children}</SportsbookFrame>;
}
