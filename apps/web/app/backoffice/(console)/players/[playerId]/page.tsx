import type { ReactElement } from 'react';
import { PlayerDetail } from '../../../../../features/backoffice/player-detail';

export default async function Page({
  params,
}: {
  params: Promise<{ playerId: string }>;
}): Promise<ReactElement> {
  const { playerId } = await params;
  return <PlayerDetail playerId={playerId} />;
}
