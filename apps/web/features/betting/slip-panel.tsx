'use client';

import { CircleCheck, CircleX, Flag, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type ReactElement } from 'react';
import { DEFAULT_LOCALE, formatMoneyForLocale, isLocale } from 'i18n';
import type { ReasonCode } from 'contracts';
import { Button, Input, Tabs, TabsContent, TabsList, TabsTrigger } from 'ui';
import { marketText, selectionText } from '../sportsbook/labels';
import { useOddsText } from './format-odds';
import { useOpenBetsStore } from './open-bets-store';
import type { PlaceBetResult } from './place-bet';
import { isValidStake, normalizeStake, potentialPayout, totalOdds } from './slip-math';
import { MAX_SELECTIONS, useSlipStore, type SlipSelection } from './slip-store';
import { useLoginGate } from '../player-auth/use-login-gate';
import {
  useFinishMatch,
  useMatchById,
  usePlaceBet,
  useSessionPlayer,
  useWallet,
} from './use-betting';
import { pickStatus, selectionOdds, type PickStatus } from './current-odds';

type Feedback =
  | { kind: 'accepted' }
  | { kind: 'rejected'; reasonCodes: ReasonCode[] }
  | { kind: 'error'; code: string }
  | { kind: 'finished' };

function useMoney(): (amount: string, currency: string) => string {
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  return (amount, currency) => formatMoneyForLocale(amount, currency, locale);
}

function SlipLines({ odds, statuses }: { odds: string[]; statuses: PickStatus[] }): ReactElement {
  const t = useTranslations();
  const oddsText = useOddsText();
  const selections = useSlipStore((state) => state.selections);
  const remove = useSlipStore((state) => state.remove);
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {t('slip.selectionCount', { count: selections.length })}
      </p>
      <ul aria-label={t('slip.title')} className="my-2 space-y-2">
        {selections.map((selection, index) => (
          <li
            key={`${selection.eventId}-${selection.market}`}
            className="flex items-center justify-between gap-2 rounded-lg bg-secondary p-2 text-sm"
          >
            <span className="min-w-0">
              {selection.eventName === undefined ? null : (
                <span className="block truncate text-xs text-muted-foreground">
                  {selection.eventName}
                </span>
              )}
              {marketText(t, selection.market)} ·{' '}
              {selectionText(t, selection.market, selection.label)}{' '}
              <strong className="text-success">{oddsText(selection.odds)}</strong>
              {statuses[index] === undefined || statuses[index] === 'offered' ? null : (
                <span role="status" className="block text-xs font-semibold text-warning">
                  {t(`slip.${statuses[index]}`)}
                </span>
              )}
            </span>
            <Button
              variant="ghost"
              aria-label={t('slip.remove')}
              onClick={() => {
                remove(selection.eventId, selection.market);
              }}
            >
              <Trash2 aria-hidden={true} className="size-4" />
            </Button>
          </li>
        ))}
      </ul>
      <p>
        {t('slip.totalOdds')}: <strong>{oddsText(totalOdds(odds))}</strong>
      </p>
    </>
  );
}

/**
 * The picks whose price moved since they were added (T67). Placing is blocked until the player accepts, so the
 * price they see is the price the bet is made at.
 */
function OddsChanged({
  changes,
}: {
  changes: { eventId: string; market: string; was: string; now: string }[];
}): ReactElement | null {
  const t = useTranslations();
  const oddsText = useOddsText();
  const acceptOdds = useSlipStore((state) => state.acceptOdds);
  if (changes.length === 0) return null;
  return (
    <div role="alert" className="gnr-card mt-2 p-3 text-sm">
      <p className="font-bold">{t('slip.oddsChanged')}</p>
      <ul className="mt-1">
        {changes.map((change) => (
          <li key={`${change.eventId}-${change.market}`}>
            {marketText(t, change.market)}: {oddsText(change.was)} →{' '}
            <strong>{oddsText(change.now)}</strong>
          </li>
        ))}
      </ul>
      <Button
        className="mt-2 w-full"
        variant="secondary"
        onClick={() => {
          for (const change of changes) acceptOdds(change.eventId, change.market, change.now);
        }}
      >
        {t('slip.acceptOdds')}
      </Button>
    </div>
  );
}

/** How the slip compares with the match as it is now: gone or locked picks, and moved prices. */
function useSlipCheck(
  matchId: string,
  selections: SlipSelection[],
): {
  statuses: PickStatus[];
  changes: { eventId: string; market: string; was: string; now: string }[];
} {
  const live = useMatchById(matchId);
  const statuses = selections.map((selection) => pickStatus(live.data, selection));
  const changes = selections.flatMap((selection, index) => {
    const now = selectionOdds(live.data, selection);
    return statuses[index] !== 'offered' || now === undefined || now === selection.odds
      ? []
      : [{ eventId: selection.eventId, market: selection.market, was: selection.odds, now }];
  });
  return { statuses, changes };
}

function StakeField({ stake, valid }: { stake: string; valid: boolean }): ReactElement {
  const t = useTranslations();
  const setStake = useSlipStore((state) => state.setStake);
  return (
    <>
      <label className="mt-3 block text-sm font-semibold" htmlFor="stake">
        {t('slip.stakeLabel')}
      </label>
      <Input
        id="stake"
        inputMode="decimal"
        value={stake}
        aria-invalid={!valid}
        aria-describedby={valid ? undefined : 'stake-error'}
        onChange={(event) => {
          setStake(event.target.value);
        }}
      />
      {valid ? null : (
        <p id="stake-error" className="text-sm text-destructive">
          {t('player.invalidStake')}
        </p>
      )}
    </>
  );
}

/** What the slip holds too much of: it is full, or it has more than the one selection a bet takes (C2). */
function SlipLimits({ full, count }: { full: boolean; count: number }): ReactElement {
  const t = useTranslations();
  return (
    <>
      {full ? (
        <p role="status" className="text-warning">
          {t('slip.maxSelections', { max: MAX_SELECTIONS })}
        </p>
      ) : null}
      {count > 1 ? (
        <p role="status" className="text-warning">
          {t('slip.oneSelection')}
        </p>
      ) : null}
    </>
  );
}

function BetSlip({
  currency,
  onResult,
}: {
  currency: string;
  onResult: (feedback: Feedback) => void;
}): ReactElement {
  const t = useTranslations();
  const money = useMoney();
  const requireLogin = useLoginGate();
  const selections = useSlipStore((state) => state.selections);
  const stake = useSlipStore((state) => state.stake);
  const full = useSlipStore((state) => state.full);
  const matchId = selections[0]?.eventId ?? '';
  const placing = usePlaceBet(matchId, (result: PlaceBetResult) => {
    if (result.kind === 'accepted') onResult({ kind: 'accepted' });
    else if (result.kind === 'rejected')
      onResult({ kind: 'rejected', reasonCodes: result.reasonCodes });
    else onResult({ kind: 'error', code: result.code });
  });
  const { statuses, changes } = useSlipCheck(matchId, selections);
  const offered = statuses.every((status) => status === 'offered');
  const odds = selections.map((selection) => selection.odds);
  // The field keeps what the player typed; everything below works on the Money string it means
  const amount = normalizeStake(stake);
  const payout = potentialPayout(amount, odds);
  const stakeOk = isValidStake(amount);
  const canPlace =
    selections.length === 1 && stakeOk && !placing.isPending && offered && changes.length === 0;

  return (
    <div>
      {selections.length === 0 ? (
        <p className="text-muted-foreground">{t('slip.empty')}</p>
      ) : (
        <SlipLines odds={odds} statuses={statuses} />
      )}
      <SlipLimits full={full} count={selections.length} />
      <OddsChanged changes={changes} />
      <StakeField stake={stake} valid={stakeOk} />
      <p className="mt-2">
        {t('slip.potentialPayout')}:{' '}
        <strong>{payout === null ? '—' : money(payout, currency)}</strong>
      </p>
      <Button
        size="lg"
        className="mt-3 w-full"
        disabled={!canPlace}
        onClick={() => {
          // A session that ended meanwhile sends the player to log in and back here
          if (requireLogin()) {
            const key = useSlipStore.getState().attemptKey();
            placing.mutate({ key, matchId, stake: amount, selections });
          }
        }}
      >
        {placing.isPending ? t('slip.placing') : t('slip.place')}
      </Button>
    </div>
  );
}

function FeedbackBanner({ feedback }: { feedback: Feedback | null }): ReactElement | null {
  const t = useTranslations();
  if (feedback === null) return null;
  if (feedback.kind === 'rejected') {
    return (
      <div role="alert" className="gnr-card p-3 text-sm">
        <p className="flex items-center gap-2 font-bold">
          <CircleX aria-hidden={true} className="size-5 text-destructive" />
          {t('player.betRejected')}
        </p>
        <ul className="list-disc pl-6">
          {feedback.reasonCodes.map((code) => (
            <li key={code}>{t(`reason.${code}`)}</li>
          ))}
        </ul>
        <p className="text-muted-foreground">{t('player.balanceUnchanged')}</p>
      </div>
    );
  }
  if (feedback.kind === 'error') {
    const known = feedback.code in (t.raw('error') as Record<string, string>);
    return (
      <p role="alert" className="gnr-card p-3 text-sm">
        {known ? t(`error.${feedback.code}`) : t('common.unexpectedError')}
      </p>
    );
  }
  return (
    <p role="status" className="gnr-card flex items-center gap-2 p-3 text-sm font-bold">
      <CircleCheck aria-hidden={true} className="size-5 text-success" />
      {feedback.kind === 'accepted' ? t('player.betAccepted') : t('player.finished')}
    </p>
  );
}

function FinishMatchButton({
  matchId,
  onFinished,
}: {
  matchId: string;
  onFinished: (feedback: Feedback) => void;
}): ReactElement {
  const t = useTranslations();
  const finish = useFinishMatch(matchId, () => {
    onFinished({ kind: 'finished' });
  });
  return (
    <Button
      className="mt-2"
      variant="secondary"
      disabled={finish.isPending}
      onClick={() => {
        finish.mutate();
      }}
    >
      <Flag aria-hidden={true} className="size-4" />
      {finish.isPending ? t('player.finishing') : t('player.finishMatch')}
    </Button>
  );
}

/** Open bets of this browser, grouped by match; finishing a match settles its tickets (spec 004, unchanged). */
function OpenBets({
  currency,
  onFinished,
}: {
  currency: string;
  onFinished: (feedback: Feedback) => void;
}): ReactElement {
  const t = useTranslations();
  const money = useMoney();
  const bets = useOpenBetsStore((state) => state.bets);
  const matchIds = [...new Set(bets.map((bet) => bet.matchId))];
  return (
    <section aria-labelledby="open-bets-title">
      <h2 id="open-bets-title" className="text-base font-bold">
        {t('player.openBets')}
      </h2>
      {bets.length === 0 ? (
        <p className="text-muted-foreground">{t('player.noOpenBets')}</p>
      ) : (
        matchIds.map((matchId) => {
          const ofMatch = bets.filter((bet) => bet.matchId === matchId);
          return (
            <div key={matchId} className="mt-2">
              {ofMatch[0]?.matchName === undefined ? null : (
                <p className="text-xs text-muted-foreground">{ofMatch[0].matchName}</p>
              )}
              <ul className="space-y-1 text-sm">
                {ofMatch.map((bet) => (
                  <li key={bet.reserveId}>
                    {t('player.betLine', {
                      stake: money(bet.stake, currency),
                      selections: bet.selections
                        .map((s) => selectionText(t, s.market, s.label))
                        .join(' + '),
                    })}
                  </li>
                ))}
              </ul>
              <FinishMatchButton matchId={matchId} onFinished={onFinished} />
            </div>
          );
        })
      )}
    </section>
  );
}

/**
 * The bet slip: tabs Slip / My bets over the same reserve -> debit and settle flow as before (T48 only
 * moved it). On desktop it is the right panel, on mobile the bottom sheet (see `SportsbookFrame`).
 */
export function SlipPanel(): ReactElement {
  const t = useTranslations();
  const session = useSessionPlayer();
  const wallet = useWallet(session.data != null);
  const currency = (wallet.data ?? session.data?.balance)?.currency ?? 'USD';
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  return (
    <div className="space-y-3">
      <FeedbackBanner feedback={feedback} />
      <Tabs defaultValue="slip">
        <TabsList className="w-full">
          <TabsTrigger value="slip" className="flex-1">
            {t('slip.tabSlip')}
          </TabsTrigger>
          <TabsTrigger value="bets" className="flex-1">
            {t('slip.tabMyBets')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="slip">
          <BetSlip currency={currency} onResult={setFeedback} />
        </TabsContent>
        <TabsContent value="bets">
          <OpenBets currency={currency} onFinished={setFeedback} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
