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
