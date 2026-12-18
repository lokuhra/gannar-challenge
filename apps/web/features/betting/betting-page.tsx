'use client';

import { CircleCheck, CircleX, Flag, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type ReactElement } from 'react';
import { MARKET_KEYS, SELECTION_KEYS, formatMoneyForLocale, isLocale, DEFAULT_LOCALE } from 'i18n';
import type { Balance, DemoMatch, DemoPlayer, ReasonCode } from 'contracts';
import { Badge, Button, Card, CardBody, Input } from 'ui';
import { useUiStore } from '../../stores/ui-store';
import { ApiFailure } from './betting-api';
import { useOpenBetsStore } from './open-bets-store';
import type { PlaceBetResult } from './place-bet';
import { isValidStake, potentialPayout, totalOdds } from './slip-math';
import { MAX_SELECTIONS, useSlipStore, type SlipSelection } from './slip-store';
import { useFinishMatch, useMatch, usePlaceBet, usePlayers, useWallet } from './use-betting';

type Feedback =
  | { kind: 'accepted' }
  | { kind: 'rejected'; reasonCodes: ReasonCode[] }
  | { kind: 'error'; code: string }
  | { kind: 'finished' };

type Translate = ReturnType<typeof useTranslations>;

/** Stable keys from the API are translated; anything unknown is shown as the API sent it. */
function keyLabel(t: Translate, namespace: 'market' | 'selection', key: string): string {
  const known: readonly string[] = namespace === 'market' ? MARKET_KEYS : SELECTION_KEYS;
  return known.includes(key) ? t(`${namespace}.${key}`) : key;
}

function useMoney(): (amount: string, currency: string) => string {
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  return (amount, currency) => formatMoneyForLocale(amount, currency, locale);
}

function MarketGroup({
  match,
  market,
  onPick,
}: {
  match: DemoMatch;
  market: DemoMatch['markets'][number];
  onPick: (selection: SlipSelection) => void;
}): ReactElement {
  const t = useTranslations();
  const selections = useSlipStore((state) => state.selections);
  return (
    <div role="group" aria-label={keyLabel(t, 'market', market.market)} className="mt-4">
      <h3 className="mb-2 text-sm font-semibold text-muted-foreground">
        {keyLabel(t, 'market', market.market)}
        {market.isLive ? <Badge className="ml-2">{t('common.live')}</Badge> : null}
      </h3>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {market.selections.map((selection) => {
          const active = selections.some(
            (item) =>
              item.eventId === match.matchId &&
              item.market === market.market &&
              item.selectionId === selection.selectionId,
          );
          return (
            <Button
              key={selection.selectionId}
              variant={active ? 'primary' : 'outline'}
              aria-pressed={active}
              onClick={() => {
                onPick({
                  eventId: match.matchId,
                  market: market.market,
                  selectionId: selection.selectionId,
                  label: selection.label,
                  odds: selection.odds,
                  isLive: market.isLive,
                });
              }}
            >
              <span>{keyLabel(t, 'selection', selection.label)}</span>
              <span className="font-extrabold">{selection.odds}</span>
            </Button>
          );
        })}
      </div>
    </div>
  );
}

function MatchBoard({ match }: { match: DemoMatch }): ReactElement {
  const t = useTranslations();
  const toggle = useSlipStore((state) => state.toggle);
  const [full, setFull] = useState(false);
  return (
    <Card>
      <CardBody>
        <h2 className="text-lg font-bold">
          {match.homeTeam} · {match.awayTeam}
        </h2>
        {full ? (
          <p role="status" className="text-warning">
            {t('slip.maxSelections', { max: MAX_SELECTIONS })}
          </p>
        ) : null}
        {match.markets.map((market) => (
          <MarketGroup
            key={market.market}
            match={match}
            market={market}
            onPick={(selection) => {
              setFull(toggle(selection) === 'full');
            }}
          />
        ))}
      </CardBody>
    </Card>
  );
}

function SlipLines({ odds }: { odds: string[] }): ReactElement {
  const t = useTranslations();
  const selections = useSlipStore((state) => state.selections);
  const remove = useSlipStore((state) => state.remove);
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {t('slip.selectionCount', { count: selections.length })}
      </p>
      <ul className="my-2 space-y-2">
        {selections.map((selection) => (
          <li
            key={`${selection.eventId}-${selection.market}`}
            className="flex items-center justify-between gap-2"
          >
            <span>
              {keyLabel(t, 'market', selection.market)} ·{' '}
              {keyLabel(t, 'selection', selection.label)} <strong>{selection.odds}</strong>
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
        {t('slip.totalOdds')}: <strong>{totalOdds(odds)}</strong>
      </p>
    </>
  );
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

function BetSlip({
  playerId,
  currency,
  matchId,
  onResult,
}: {
  playerId: string | null;
  currency: string;
  matchId: string;
  onResult: (feedback: Feedback) => void;
}): ReactElement {
  const t = useTranslations();
  const money = useMoney();
  const selections = useSlipStore((state) => state.selections);
  const stake = useSlipStore((state) => state.stake);
  const placing = usePlaceBet(matchId, (result: PlaceBetResult) => {
    if (result.kind === 'accepted') onResult({ kind: 'accepted' });
    else if (result.kind === 'rejected')
      onResult({ kind: 'rejected', reasonCodes: result.reasonCodes });
    else onResult({ kind: 'error', code: result.code });
  });
  const odds = selections.map((selection) => selection.odds);
  const payout = potentialPayout(stake, odds);
  const stakeOk = isValidStake(stake);
  const canPlace = playerId !== null && selections.length > 0 && stakeOk && !placing.isPending;

  return (
    <Card>
      <CardBody>
        <h2 className="text-lg font-bold">{t('slip.title')}</h2>
        {selections.length === 0 ? (
          <p className="text-muted-foreground">{t('slip.empty')}</p>
        ) : (
          <SlipLines odds={odds} />
        )}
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
            if (playerId === null) return;
            placing.mutate({ playerId, currency, stake, selections });
          }}
        >
          {placing.isPending ? t('slip.placing') : t('slip.place')}
        </Button>
      </CardBody>
    </Card>
  );
}

function FeedbackBanner({ feedback }: { feedback: Feedback | null }): ReactElement | null {
  const t = useTranslations();
  if (feedback === null) return null;
  if (feedback.kind === 'rejected') {
    return (
      <div role="alert" className="gnr-card p-4">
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
      <p role="alert" className="gnr-card p-4">
        {known ? t(`error.${feedback.code}`) : t('common.unexpectedError')}
      </p>
    );
  }
  return (
    <p role="status" className="gnr-card flex items-center gap-2 p-4 font-bold">
      <CircleCheck aria-hidden={true} className="size-5 text-success" />
      {feedback.kind === 'accepted' ? t('player.betAccepted') : t('player.finished')}
    </p>
  );
}

function OpenBets({
  matchId,
  currency,
  onFinished,
}: {
  matchId: string;
  currency: string;
  onFinished: (feedback: Feedback) => void;
}): ReactElement {
  const t = useTranslations();
  const money = useMoney();
  const bets = useOpenBetsStore((state) => state.bets);
  const finish = useFinishMatch(matchId, () => {
    onFinished({ kind: 'finished' });
  });
  return (
    <section aria-labelledby="open-bets-title">
      <Card>
        <CardBody>
          <h2 id="open-bets-title" className="text-lg font-bold">
            {t('player.openBets')}
          </h2>
          {bets.length === 0 ? (
            <p className="text-muted-foreground">{t('player.noOpenBets')}</p>
          ) : (
            <ul className="space-y-1">
              {bets.map((bet) => (
                <li key={bet.reserveId}>
                  {t('player.betLine', {
                    stake: money(bet.stake, currency),
                    selections: bet.selections
                      .map((s) => keyLabel(t, 'selection', s.label))
                      .join(' + '),
                  })}
                </li>
              ))}
            </ul>
          )}
          <Button
            className="mt-3"
            variant="secondary"
            disabled={finish.isPending}
            onClick={() => {
              finish.mutate();
            }}
          >
            <Flag aria-hidden={true} className="size-4" />
            {finish.isPending ? t('player.finishing') : t('player.finishMatch')}
          </Button>
        </CardBody>
      </Card>
    </section>
  );
}

function PlayerBar({
  players,
  playerId,
  balance,
  onSelect,
}: {
  players: DemoPlayer[];
  playerId: string | null;
  balance: Balance | undefined;
  onSelect: (playerId: string) => void;
}): ReactElement {
  const t = useTranslations();
  const money = useMoney();
  return (
    <div className="flex flex-wrap items-end gap-4">
      <div>
        <label htmlFor="player-picker" className="block text-sm font-semibold">
          {t('player.picker')}
        </label>
        {players.length === 0 ? (
          <p>{t('player.noPlayers')}</p>
        ) : (
          <select
            id="player-picker"
            className="gnr-input"
            value={playerId ?? ''}
            onChange={(event) => {
              onSelect(event.target.value);
            }}
          >
            {players.map((player) => (
              <option key={player.playerId} value={player.playerId}>
                {player.displayName}
              </option>
            ))}
          </select>
        )}
      </div>
      <p>
        {t('player.balance')}:{' '}
        <strong aria-live="polite">
          {balance ? money(balance.available, balance.currency) : '—'}
        </strong>
      </p>
    </div>
  );
}

export function BettingPage(): ReactElement {
  const t = useTranslations();
  const match = useMatch();
  const players = usePlayers();
  const selectedId = useUiStore((state) => state.selectedPlayerId);
  const selectPlayer = useUiStore((state) => state.selectPlayer);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const playerId = selectedId ?? players.data?.[0]?.playerId ?? null;
  const wallet = useWallet(playerId);
  const currency = wallet.data?.currency ?? players.data?.[0]?.balance.currency ?? 'USD';

  if (match.isError || players.isError) {
    const code = match.error instanceof ApiFailure ? match.error.code : null;
    return (
      <p role="alert">
        {code === null ? t('player.loadError') : t(`error.${code}` as 'error.INTERNAL')}
      </p>
    );
  }
  if (!match.data || !players.data) return <p>{t('common.loading')}</p>;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-extrabold">{t('player.title')}</h1>
        <p className="text-muted-foreground">{t('player.newMatchHint')}</p>
      </div>
      <PlayerBar
        players={players.data}
        playerId={playerId}
        balance={wallet.data}
        onSelect={(id) => {
          selectPlayer(id);
          setFeedback(null);
        }}
      />
      <FeedbackBanner feedback={feedback} />
      <div className="grid gap-4 min-[1101px]:grid-cols-[2fr_1fr]">
        <MatchBoard match={match.data} />
        <div className="space-y-4">
          <BetSlip
            playerId={playerId}
            currency={currency}
            matchId={match.data.matchId}
            onResult={setFeedback}
          />
          <OpenBets matchId={match.data.matchId} currency={currency} onFinished={setFeedback} />
        </div>
      </div>
    </div>
  );
}
