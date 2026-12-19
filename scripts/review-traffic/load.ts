// Mixed load with retries: every player's final balance must be what the answers of the API imply.
import { Inconclusive, type Answer } from './client.ts';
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

const OPENING = 100_000;
const BASE_STAKE = 500;
/** A bet is a reserve, a debit and a settle or cancel: flows start at a third of the request rate. */
const REQUESTS_PER_FLOW = 3;
/** One bet in this many has its last operation sent again. */
const RETRY_EVERY = 4;
const MAX_PRINTED = 5;

interface Tally {
  requests: number;
  accepted: number;
  rejected: number;
  replays: number;
  serverErrors: number;
  unexpected: number;
  unknown: number;
  readonly latencies: number[];
  readonly problems: string[];
  /** Expected total of each player, in cents. */
  readonly expected: Map<string, number>;
  /** Players with an operation whose result is not known: their balance cannot be predicted. */
  readonly unreadable: Set<string>;
}

interface Flow {
  readonly scenario: Scenario;
  readonly tally: Tally;
  readonly index: number;
  readonly playerId: string;
}

async function send(flow: Flow, operation: Operation, body: Body): Promise<Answer> {
  const { scenario, tally } = flow;
  const answer = await scenario.provider.operate(operation, body);
  tally.requests += 1;
  tally.latencies.push(answer.milliseconds);
  if (answer.status !== 200) {
    if (answer.status >= 500) tally.serverErrors += 1;
    else tally.unexpected += 1;
    tally.problems.push(`${operation} ${String(body['reserveId'])}: ${describeAnswer(answer)}`);
    tally.unreadable.add(flow.playerId);
  }
  return answer;
}

/** The last operation of the bet and what it does to the player's total. */
function closing(flow: Flow, reserveId: string, stake: number): [Operation, Body, number] {
  const { playerId, index } = flow;
  if (index % 3 === 0) return ['settle', settleBody(reserveId, playerId, 2 * stake), stake];
  if (index % 3 === 1) return ['settle', settleBody(reserveId, playerId, 0), -stake];
  return ['cancel', cancelBody(reserveId, playerId), 0];
}

async function bet(flow: Flow): Promise<void> {
  const { scenario, tally, index, playerId } = flow;
  const reserveId = scenario.reserveId(String(index));
  const stake = BASE_STAKE + (index % 5) * 100;
  const reserved = await send(flow, 'reserve', reserveBody(reserveId, playerId, stake));
  if (reserved.status !== 200) return;
  if (reserved.body['decision'] !== 'ACCEPTED') {
    tally.rejected += 1;
    return;
  }
  tally.accepted += 1;
  const debit = await send(flow, 'debit', debitBody(reserveId, playerId, stake));
  if (debit.status !== 200) return;
  const [operation, body, delta] = closing(flow, reserveId, stake);
  const closed = await send(flow, operation, body);
  if (closed.status !== 200) return;
  tally.expected.set(playerId, (tally.expected.get(playerId) ?? OPENING) + delta);
  if (index % RETRY_EVERY !== 0) return;
  const again = await send(flow, operation, body);
  if (again.status === 200 && again.body['idempotentReplay'] === true) tally.replays += 1;
  else if (again.status === 200) {
    tally.unexpected += 1;
    tally.problems.push(`${operation} ${reserveId}: the retry was not answered as a replay`);
  }
}

async function guarded(flow: Flow): Promise<void> {
  try {
    await bet(flow);
  } catch (error) {
    if (!(error instanceof Inconclusive)) throw error;
    flow.tally.unknown += 1;
    flow.tally.unreadable.add(flow.playerId);
    flow.tally.problems.push(error.message);
  }
}

async function run(scenario: Scenario, playerIds: readonly string[]): Promise<Tally> {
  const { rps, seconds, sleep } = scenario.options;
  const tally: Tally = {
    requests: 0,
    accepted: 0,
    rejected: 0,
    replays: 0,
    serverErrors: 0,
    unexpected: 0,
    unknown: 0,
    latencies: [],
    problems: [],
    expected: new Map(),
    unreadable: new Set(),
  };
  const flows: Promise<void>[] = [];
  const count = Math.max(1, Math.floor((rps * seconds) / REQUESTS_PER_FLOW));
  const interval = (1_000 * REQUESTS_PER_FLOW) / rps;
  const started = performance.now();
  for (let index = 0; index < count; index += 1) {
    await sleep?.(Math.max(0, started + index * interval - performance.now()));
    const playerId = playerIds[index % playerIds.length] ?? '';
    flows.push(guarded({ scenario, tally, index, playerId }));
  }
  await Promise.all(flows);
  return tally;
}

function percentile(sorted: readonly number[], fraction: number): string {
  const at = Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1);
  return `${String(Math.round(sorted[Math.max(0, at)] ?? 0))} ms`;
}

async function checkBalances(
  scenario: Scenario,
  playerIds: readonly string[],
  tally: Tally,
): Promise<void> {
  const readable = playerIds.filter((playerId) => !tally.unreadable.has(playerId));
  let correct = 0;
  for (const playerId of readable) {
    const expected = tally.expected.get(playerId) ?? OPENING;
    const wallet = await scenario.provider.wallet(playerId);
    if (wallet?.total === expected && wallet.held === 0) correct += 1;
    else {
      const got =
        wallet === null ? 'no wallet' : `${money(wallet.total)} held ${money(wallet.held)}`;
      scenario.note(`${playerId}: expected ${money(expected)} held 0.00, got ${got}`);
    }
  }
  scenario.check(
    'final balance of every player',
    correct === readable.length,
    `${String(readable.length)} wallets as the answers imply`,
    `${String(correct)} wallets`,
  );
}

export async function load(scenario: Scenario): Promise<void> {
  const { options } = scenario;
  const playerIds = Array.from({ length: options.players }, (_, index) =>
    scenario.reserveId(`p${String(index)}`),
  );
  const created = await scenario.provider.createPlayers(playerIds, OPENING);
  scenario.check('create players', created.status === 201, '201', String(created.status));
  const tally = await run(scenario, playerIds);
  const sorted = tally.latencies.toSorted((a, b) => a - b);
  scenario.note(
    `${String(tally.requests)} requests: ${String(tally.accepted)} bets accepted, ${String(tally.rejected)} rejected, ` +
      `${String(tally.replays)} retries answered as replays; p50 ${percentile(sorted, 0.5)}, p99 ${percentile(sorted, 0.99)}`,
  );
  for (const problem of tally.problems.slice(0, MAX_PRINTED)) scenario.note(problem);
  scenario.check('bets accepted', tally.accepted > 0, 'at least 1', String(tally.accepted));
  scenario.check('5xx answers', tally.serverErrors === 0, '0', String(tally.serverErrors));
  scenario.check('unexpected answers', tally.unexpected === 0, '0', String(tally.unexpected));
  await checkBalances(scenario, playerIds, tally);
  if (tally.unknown > 0) {
    throw new Inconclusive(`${String(tally.unknown)} bets have an operation with no result`);
  }
}
