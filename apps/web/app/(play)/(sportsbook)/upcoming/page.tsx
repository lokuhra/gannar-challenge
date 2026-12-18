import type { ReactElement } from 'react';
import { MatchListPage } from '../../../../features/sportsbook/match-list-page';

export default function UpcomingPage(): ReactElement {
  return <MatchListPage scope="upcoming" />;
}
