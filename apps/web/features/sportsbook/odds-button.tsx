'use client';

import { useTranslations } from 'next-intl';
import { Lock } from 'lucide-react';
import type { ReactElement } from 'react';
import type { DemoMatch } from 'contracts';
import { cn } from 'ui';
import { useOddsText } from '../betting/format-odds';
import { SlipSkipLink } from '../betting/slip-skip-link';
import { useSlipStore } from '../betting/slip-store';
import { useLoginGate } from '../player-auth/use-login-gate';
import { useLabels } from './labels';
import { useNow } from './use-now';
import { useOddsFlash } from './use-odds-flash';
import type { Market } from './model';

type Selection = Market['selections'][number];

function Face({
  variant,
  active,
  text,
  odds,
  muted,
}: {
  variant: 'card' | 'wide';
  active: boolean;
  text: string;
  odds: string;
  muted: boolean;
}): ReactElement {
  const price = cn(
    'font-bold',
    variant === 'card' && !muted && 'text-base',
    muted ? 'text-muted-foreground' : active ? 'text-foreground' : 'text-success',
  );
  return variant === 'card' ? (
    <>
      <span className="w-full truncate text-xs">{text}</span>
      <span className={price}>{odds}</span>
    </>
  ) : (
    <>
      <span className="truncate">{text}</span>
      <span className={price}>{odds}</span>
    </>
  );
}

/** Locked while the market is suspended and the suspension time is still ahead; the next poll confirms (T67). */
function useLocked(match: DemoMatch, market: Market): boolean {
  const until = match.live?.suspension?.until;
  const now = useNow(market.isSuspended);
  return market.isSuspended && (until === undefined || Date.parse(until) > now);
}

/** Whether this odd is in the slip, and the click that adds or removes it (a session is needed to pick, T55). */
function useSlipPick(
  match: DemoMatch,
  market: Market,
  selection: Selection,
): { active: boolean; pick: () => void } {
  const t = useTranslations();
  const requireLogin = useLoginGate();
  const toggle = useSlipStore((state) => state.toggle);
  const active = useSlipStore((state) =>
    state.selections.some(
      (item) =>
        item.eventId === match.matchId &&
        item.startsAt === match.startsAt &&
        item.market === market.market &&
        item.selectionId === selection.selectionId,
    ),
  );
  const pick = (): void => {
    if (!requireLogin()) return;
    toggle({
      eventId: match.matchId,
      market: market.market,
      selectionId: selection.selectionId,
      label: selection.label,
      odds: selection.odds,
      isLive: market.isLive,
      startsAt: match.startsAt,
      eventName: t('sportsbook.vs', { home: match.homeTeam, away: match.awayTeam }),
    });
  };
  return { active, pick };
}

/**
 * One odd. `card` is the compact button of the match card (green odds above a truncated label);
 * `wide` is the event page one (label on the left, odds on the right). The selected state is brand blue.
 */
export function OddsButton({
  match,
  market,
  selection,
  variant,
}: {
  match: DemoMatch;
  market: Market;
  selection: Selection;
  variant: 'card' | 'wide';
}): ReactElement {
  const t = useTranslations();
  const labels = useLabels();
  const oddsText = useOddsText();
  const { active, pick } = useSlipPick(match, market, selection);
  const text = labels.selection(match, market.market, selection.label);
  const flash = useOddsFlash(selection.odds);
  const locked = useLocked(match, market);
  // Under the live floor the reserve refuses the bet (D182): say "Closed" instead of a price (T171)
  const closed = selection.closed === true;
  const button = (
    <button
      type="button"
      aria-pressed={active}
      disabled={locked || closed}
      title={closed ? t('sportsbook.closedHint') : undefined}
      data-flash={flash ?? undefined}
      onClick={pick}
      className={cn(
        'ui-odds min-w-0 rounded-md border border-transparent outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring',
        active
          ? 'bg-primary text-foreground enabled:hover:brightness-125'
          : 'bg-secondary text-foreground-alt enabled:hover:bg-secondary-hover',
        locked && 'opacity-50',
        variant === 'card'
          ? 'flex flex-1 flex-col-reverse items-center justify-center px-1 py-1.5 text-center'
          : 'flex h-10 items-center justify-between gap-3 px-3 text-left text-sm',
      )}
    >
      <Face
        variant={variant}
        active={active}
        text={text}
        odds={closed ? t('sportsbook.closed') : oddsText(selection.odds)}
        muted={closed}
      />
      {locked ? (
        <>
          <Lock aria-hidden={true} className="size-3.5 shrink-0" />
          <span className="sr-only">{t('sportsbook.marketLocked')}</span>
        </>
      ) : null}
    </button>
  );
  // Right after the picked odd, so the rest of the list is not tabbed through to reach the slip (T118)
  return (
    <>
      {button}
      {active ? <SlipSkipLink /> : null}
    </>
  );
}
