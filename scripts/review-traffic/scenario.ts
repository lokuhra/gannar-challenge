// What a scenario gets to work with: the provider API, its own players, and checks that print what was
// expected and what came back.
import type { Answer } from './client.ts';
import {
  money,
  reserveBody,
  type Body,
  type Operation,
  type Provider,
  type Wallet,
} from './provider.ts';
import type { ReviewOptions } from './types.ts';

const walletText = (wallet: Wallet | null): string =>
  wallet === null
    ? 'no wallet'
    : `total ${money(wallet.total)} held ${money(wallet.held)}${wallet.available < 0 ? ' (NEGATIVE available)' : ''}`;

/** The status and the fields that explain it, never the whole body. */
export function describeAnswer(answer: Answer): string {
  const { decision, reasonCodes, outcome, status, code } = answer.body;
  const detail = [decision, reasonCodes, outcome, status, code]
    .filter((item) => item !== undefined && !(Array.isArray(item) && item.length === 0))
    .map((item) => String(item));
  return [String(answer.status), ...detail].join(' ');
}

export class Scenario {
  failures = 0;
  readonly name: string;
  readonly options: ReviewOptions;
  readonly provider: Provider;

  constructor(name: string, options: ReviewOptions, provider: Provider) {
    this.name = name;
    this.options = options;
    this.provider = provider;
  }

  note(line: string): void {
    this.options.log(`  ${line}`);
  }

  check(what: string, isOk: boolean, expected: string, got: string): boolean {
    if (!isOk) this.failures += 1;
    this.note(`${isOk ? 'ok  ' : 'FAIL'}  ${what}: expected ${expected}, got ${got}`);
    return isOk;
  }

  /** A player of this run, named after the scenario. */
  async player(openingBalance: number, suffix = ''): Promise<string> {
    const playerId = `${this.options.runId}-${this.name}${suffix}`;
    const answer = await this.provider.createPlayers([playerId], openingBalance);
    this.check('create player', answer.status === 201, '201', String(answer.status));
    return playerId;
  }

  reserveId(suffix: string): string {
    return `${this.options.runId}-${this.name}-${suffix}`;
  }

  async expectWallet(
    what: string,
    playerId: string,
    total: number,
    held: number,
  ): Promise<boolean> {
    const wallet = await this.provider.wallet(playerId);
    const isOk =
      wallet !== null && wallet.total === total && wallet.held === held && wallet.available >= 0;
    const expected = `total ${money(total)} held ${money(held)}`;
    return this.check(what, isOk, expected, walletText(wallet));
  }

  /** Sends one operation and checks its status (and, for a reserve, its decision). */
  async expect(operation: Operation, body: Body, expected: string): Promise<Answer> {
    const answer = await this.provider.operate(operation, body);
    const got = describeAnswer(answer);
    this.check(operation, `${got} `.startsWith(`${expected} `), expected, got);
    return answer;
  }

  /** An accepted reserve of `stake` cents. */
  async accept(playerId: string, reserveId: string, stake: number): Promise<Answer> {
    return this.expect('reserve', reserveBody(reserveId, playerId, stake), '200 ACCEPTED');
  }
}
