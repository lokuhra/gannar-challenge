import type { ReactElement } from 'react';
import { EventPage } from '../../../../../features/sportsbook/event-page';

export default async function MatchPage({
  params,
}: {
  params: Promise<{ matchId: string }>;
}): Promise<ReactElement> {
  const { matchId } = await params;
  return <EventPage matchId={matchId} />;
}
