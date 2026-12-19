// The life of a bet, to the cent: players, settle won and lost, cancel, and events out of order.
import { cancelBody, debitBody, reserveBody, settleBody } from './provider.ts';
import type { Scenario } from './scenario.ts';

const OPENING = 10_000;
const STAKE = 1_000;
const PAYOUT = 2_000;
const AFTER_WIN = OPENING - STAKE + PAYOUT;
const PARKED_POLLS = 10;
const PARKED_POLL_MS = 200;

export async function players(scenario: Scenario): Promise<void> {
  const { options, provider } = scenario;
  const ids = Array.from(
    { length: options.players },
    (_, index) => `${options.runId}-players-${String(index)}`,
  );
  for (const what of ['create players', 'create the same players again']) {
    const answer = await provider.createPlayers(ids, OPENING);
    scenario.check(what, answer.status === 201, '201', String(answer.status));
    let correct = 0;
    for (const id of ids) {
      const wallet = await provider.wallet(id);
      if (wallet?.total === OPENING && wallet.held === 0) correct += 1;
    }
    const expected = `${String(ids.length)} wallets at the opening balance`;
    scenario.check(what, correct === ids.length, expected, `${String(correct)} wallets`);
  }
}

export async function settleWon(scenario: Scenario): Promise<void> {
  const playerId = await scenario.player(OPENING);
  const id = scenario.reserveId('1');
  await scenario.accept(playerId, id, STAKE);
  await scenario.expectWallet('stake held after reserve', playerId, OPENING, STAKE);
  await scenario.expect('debit', debitBody(id, playerId, STAKE), '200 APPLIED');
  await scenario.expectWallet('charged after debit', playerId, OPENING - STAKE, 0);
  await scenario.expect('settle', settleBody(id, playerId, PAYOUT), '200 APPLIED');
  await scenario.expectWallet('paid after settle WON', playerId, AFTER_WIN, 0);
}

export async function settleLost(scenario: Scenario): Promise<void> {
  const playerId = await scenario.player(OPENING);
  const id = scenario.reserveId('1');
  await scenario.accept(playerId, id, STAKE);
  await scenario.expect('debit', debitBody(id, playerId, STAKE), '200 APPLIED');
  await scenario.expect('settle', settleBody(id, playerId, 0), '200 APPLIED');
  await scenario.expectWallet('after settle LOST', playerId, OPENING - STAKE, 0);
}

export async function cancel(scenario: Scenario): Promise<void> {
  const playerId = await scenario.player(OPENING);
  const held = scenario.reserveId('held');
  await scenario.accept(playerId, held, STAKE);
  await scenario.expect('cancel', cancelBody(held, playerId), '200 APPLIED');
  await scenario.expectWallet('hold released', playerId, OPENING, 0);
  const charged = scenario.reserveId('charged');
  await scenario.accept(playerId, charged, STAKE);
  await scenario.expect('debit', debitBody(charged, playerId, STAKE), '200 APPLIED');
  await scenario.expect('cancel', cancelBody(charged, playerId), '200 APPLIED');
  await scenario.expectWallet('charged stake refunded', playerId, OPENING, 0);
}

export async function settleBeforeDebit(scenario: Scenario): Promise<void> {
  const playerId = await scenario.player(OPENING);
  const id = scenario.reserveId('1');
  await scenario.accept(playerId, id, STAKE);
  await scenario.expect('settle', settleBody(id, playerId, PAYOUT), '200 APPLIED');
  await scenario.expectWallet('settle charges the stake itself', playerId, AFTER_WIN, 0);
  await scenario.expect('debit', debitBody(id, playerId, STAKE), '200 ALREADY_APPLIED');
  await scenario.expectWallet('late debit does not charge again', playerId, AFTER_WIN, 0);
}

export async function parked(scenario: Scenario): Promise<void> {
  const playerId = await scenario.player(OPENING);
  const id = scenario.reserveId('1');
  const settle = settleBody(id, playerId, PAYOUT);
  await scenario.expect('settle', settle, '202 PARKED');
  await scenario.expect('settle', settle, '202 PARKED');
  await scenario.expectWallet('nothing moves while parked', playerId, OPENING, 0);
  await scenario.expect('reserve', reserveBody(id, playerId, STAKE), '200 ACCEPTED');
  for (let poll = 1; poll < PARKED_POLLS; poll += 1) {
    const wallet = await scenario.provider.wallet(playerId);
    if (wallet?.total === AFTER_WIN) break;
    await scenario.options.sleep?.(PARKED_POLL_MS);
  }
  await scenario.expectWallet('parked settle applied once', playerId, AFTER_WIN, 0);
}
