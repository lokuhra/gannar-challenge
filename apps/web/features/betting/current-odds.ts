import type { DemoMatch } from 'contracts';
import type { SlipSelection } from './slip-store';

/** The price the match offers now for a pick of the slip, or undefined when the match is not loaded or no longer offers it. */
export function selectionOdds(
  match: DemoMatch | undefined,
  pick: Pick<SlipSelection, 'market' | 'selectionId'>,
): string | undefined {
  return match?.markets
    .find((market) => market.market === pick.market)
    ?.selections.find((selection) => selection.selectionId === pick.selectionId)?.odds;
}

export type PickStatus = 'offered' | 'notOffered' | 'suspended' | 'otherFixture';

/**
 * Whether the match still takes a pick of the slip (T68): the same fixture (T124), still offering it. A match
 * not loaded yet says nothing against it.
 */
export function pickStatus(
  match: DemoMatch | undefined,
  pick: Pick<SlipSelection, 'market' | 'selectionId' | 'startsAt'>,
): PickStatus {
  if (match === undefined) return 'offered';
  if (match.startsAt !== pick.startsAt) return 'otherFixture';
  if (selectionOdds(match, pick) === undefined) return 'notOffered';
  const market = match.markets.find((item) => item.market === pick.market);
  return market?.isSuspended === true ? 'suspended' : 'offered';
}
