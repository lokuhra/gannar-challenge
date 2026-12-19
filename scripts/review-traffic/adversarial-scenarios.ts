// What a hostile or faulty provider does: retries, concurrent copies, conflicting payloads, bursts, bets
// against the rules and requests that are not valid.
import type { Answer } from './client.ts';
import {
  cancelBody,
  debitBody,
  money,
  reserveBody,
  settleBody,
  type Body,
  type Operation,
} from './provider.ts';
import { describeAnswer, type Scenario } from './scenario.ts';

const OPENING = 10_000;
const STAKE = 1_000;
const PAYOUT = 2_000;
const COPIES = 8;
/** Below the velocity cap of 20 bets per 10 s (spec 002), so only the balance decides. */
const BURST_REQUESTS = 10;
const BURST_BALANCE = 5_000;

/** The stored answer of an operation, without the flag that tells a replay apart. */
function stored(answer: Answer): string {
  const entries = Object.entries(answer.body).filter(([key]) => key !== 'idempotentReplay');
  return `${String(answer.status)} ${JSON.stringify(entries.sort(([a], [b]) => a.localeCompare(b)))}`;
}

/** Sends the same request `copies` times, one after the other or all at once: one stored answer. */
async function repeated(
  scenario: Scenario,
  operation: Operation,
  body: Body,
  mode: 'twice' | 'concurrent',
): Promise<void> {
  const send = (): Promise<Answer> => scenario.provider.operate(operation, body);
  const answers =
    mode === 'twice'
      ? [await send(), await send()]
      : await Promise.all(Array.from({ length: COPIES }, send));
  const distinct = new Set(answers.map(stored)).size;
  const first = answers[0];
  const isOk = distinct === 1 && first !== undefined && first.status === 200;
  const what = `${operation} sent ${mode === 'twice' ? 'twice' : `${String(COPIES)} times at once`}`;
  const got = `${String(distinct)} different answers (${answers.map(describeAnswer)[0] ?? ''})`;
  scenario.check(what, isOk, 'one stored answer with status 200', got);
}

export async function retries(scenario: Scenario): Promise<void> {
  const playerId = await scenario.player(OPENING);
  for (const [mode, total] of [
    ['twice', OPENING - STAKE + PAYOUT],
    ['concurrent', OPENING - 2 * STAKE + 2 * PAYOUT],
  ] as const) {
    const id = scenario.reserveId(mode);
    const before = total - PAYOUT + STAKE;
    await repeated(scenario, 'reserve', reserveBody(id, playerId, STAKE), mode);
    await scenario.expectWallet('one hold', playerId, before, STAKE);
    await repeated(scenario, 'debit', debitBody(id, playerId, STAKE), mode);
    await scenario.expectWallet('one charge', playerId, before - STAKE, 0);
    await repeated(scenario, 'settle', settleBody(id, playerId, PAYOUT), mode);
    await scenario.expectWallet('one payout', playerId, total, 0);
  }
  const total = OPENING - 2 * STAKE + 2 * PAYOUT;
  const id = scenario.reserveId('cancel');
  await scenario.accept(playerId, id, STAKE);
  await repeated(scenario, 'cancel', cancelBody(id, playerId), 'concurrent');
  await scenario.expectWallet('one release', playerId, total, 0);
}

export async function conflict(scenario: Scenario): Promise<void> {
  const playerId = await scenario.player(OPENING);
  const id = scenario.reserveId('1');
  const refused = '409 IDEMPOTENCY_CONFLICT';
  await scenario.accept(playerId, id, STAKE);
  await scenario.expect('reserve', reserveBody(id, playerId, STAKE + 100), refused);
  await scenario.expect('debit', debitBody(id, playerId, STAKE), '200 APPLIED');
  await scenario.expect('debit', debitBody(id, playerId, STAKE - 100), refused);
  await scenario.expect('settle', settleBody(id, playerId, PAYOUT), '200 APPLIED');
  await scenario.expect('settle', settleBody(id, playerId, PAYOUT - 500), refused);
  const other = scenario.reserveId('2');
  await scenario.accept(playerId, other, STAKE);
  await scenario.expect('cancel', cancelBody(other, playerId, 'first'), '200 APPLIED');
  await scenario.expect('cancel', cancelBody(other, playerId, 'second'), refused);
  await scenario.expectWallet('conflicts move nothing', playerId, OPENING - STAKE + PAYOUT, 0);
}

export async function burst(scenario: Scenario): Promise<void> {
  const playerId = await scenario.player(BURST_BALANCE);
  const answers = await Promise.all(
    Array.from({ length: BURST_REQUESTS }, (_, index) =>
      scenario.provider.operate(
        'reserve',
        reserveBody(scenario.reserveId(String(index)), playerId, STAKE),
      ),
    ),
  );
  const accepted = answers.filter((answer) => answer.body['decision'] === 'ACCEPTED').length;
  const decided = answers.filter((answer) => answer.status === 200).length;
  scenario.check(
    `${String(BURST_REQUESTS)} reserves at once, all decided`,
    decided === BURST_REQUESTS,
    `${String(BURST_REQUESTS)} decisions`,
    `${String(decided)} decisions`,
  );
  scenario.check(
    'accepted stakes within the balance',
    accepted > 0 && accepted * STAKE <= BURST_BALANCE,
    `between 1 and ${String(BURST_BALANCE / STAKE)} accepted`,
    `${String(accepted)} accepted`,
  );
  await scenario.expectWallet('held equals accepted', playerId, BURST_BALANCE, accepted * STAKE);
}

export async function rules(scenario: Scenario): Promise<void> {
  const playerId = await scenario.player(OPENING);
  const refusals = [
    ['STAKE_ABOVE_MAX', reserveBody(scenario.reserveId('max'), playerId, 100_000_000)],
    ['INSUFFICIENT_FUNDS', reserveBody(scenario.reserveId('funds'), playerId, OPENING + 100)],
    [
      'UNKNOWN_PLAYER',
      reserveBody(scenario.reserveId('who'), `${scenario.options.runId}-nobody`, STAKE),
    ],
  ] as const;
  for (const [reason, body] of refusals) {
    const answer = await scenario.provider.operate('reserve', body);
    const codes = answer.body['reasonCodes'];
    const isOk =
      answer.body['decision'] === 'REJECTED' && Array.isArray(codes) && codes.includes(reason);
    const expected = `200 REJECTED with ${reason} (stake ${String(body['stake'])})`;
    scenario.check('reserve', isOk, expected, describeAnswer(answer));
  }
  await scenario.expectWallet('rejected bets move nothing', playerId, OPENING, 0);
}

export async function input(scenario: Scenario): Promise<void> {
  const { options, provider } = scenario;
  const playerId = await scenario.player(OPENING);
  const valid = JSON.stringify(reserveBody(scenario.reserveId('1'), playerId, STAKE));
  const cases = [
    ['no provider key', undefined, valid, 401],
    ['wrong provider key', `wrong-${options.runId}`, valid, 401],
    ['body that is not JSON', options.providerKey, '{not json', 400],
    ['body without its fields', options.providerKey, JSON.stringify({ stake: money(STAKE) }), 400],
  ] as const;
  for (const [what, key, body, status] of cases) {
    const answer = await provider.raw(key, body);
    scenario.check(what, answer.status === status, String(status), describeAnswer(answer));
  }
  await scenario.expectWallet('refused requests move nothing', playerId, OPENING, 0);
}
