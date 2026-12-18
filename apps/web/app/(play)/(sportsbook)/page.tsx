import type { ReactElement } from 'react';
import { MatchListPage } from '../../../features/sportsbook/match-list-page';

export default function PlayPage(): ReactElement {
  return <MatchListPage scope="all" />;
}
