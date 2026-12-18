import type { ReactElement } from 'react';
import { MatchListPage } from '../../../../features/sportsbook/match-list-page';

export default function LivePage(): ReactElement {
  return <MatchListPage scope="live" />;
}
