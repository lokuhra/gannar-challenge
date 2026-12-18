import { parseMoney, type CreateDemoPlayersRequest, type DemoPlayer } from 'contracts';
import { realClock, type Clock } from './clock';
import type { SimulationConfig } from './config';
import { createLimiter } from './limiter';
import { buildPlan, type PlannedBet, type Plan, type ResendKind, type WalletOp } from './plan';
import {
  checkWallets,
  fetchServerReconciliation,
  isReconciled,
  type ExpectedWallet,
  type ReconciliationReport,
} from './reconcile';
import { StatsCollector, type Summary } from './stats';
import type { HttpResponse, Transport } from './transport';

export type { ReconciliationReport } from './reconcile';

export interface SimulationReport {
  seed: number;
  summary: Summary;
  reconciliation: ReconciliationReport;
}

export interface RunDeps {
  transport: Transport;
  clock?: Clock;
  operator?: { username: string; password: string };
  /** Stops the run: bets not yet started are dropped; the reconciliation still runs. */
  signal?: AbortSignal;
  onProgress?: (progress: { sent: number }) => void;
}

const PLAYER_CHUNK = 1000;
const PATHS: Record<WalletOp, string> = {
  reserve: '/v1/wallet/reserve',
  debit: '/v1/wallet/debit',
  settle: '/v1/wallet/settle',
};

interface BetOutcome {
  accepted: boolean;
  charged: boolean;
  settled: boolean;
  failed: boolean;
}

function isOk(response: HttpResponse): boolean {
  return response.status >= 200 && response.status < 300;
}

function betState(body: unknown): unknown {
  return typeof body === 'object' && body !== null
    ? (body as Record<string, unknown>)['betState']
    : undefined;
}

function bodyFor(op: WalletOp, bet: PlannedBet): unknown {
  if (op === 'reserve') {
    return {
      reserveId: bet.reserveId,
      playerId: bet.playerId,
      currency: bet.currency,
      stake: bet.stake,
      potentialPayout: bet.potentialPayout,
      selections: bet.selections.map(({ eventId, market, odds, isLive }) => ({
        eventId,
        market,
        odds,
        isLive,
      })),
    };
  }
  if (op === 'debit')
    return { reserveId: bet.reserveId, playerId: bet.playerId, amount: bet.stake };
  return {
    reserveId: bet.reserveId,
    playerId: bet.playerId,
    result: bet.result,
    payout: bet.payout,
  };
}

export class Simulation {
  private readonly clock: Clock;
  private readonly stats = new StatsCollector();
  private readonly limit: <T>(task: () => Promise<T>) => Promise<T>;
  private readonly pending = new Set<Promise<unknown>>();
  private readonly outcomes = new Map<string, BetOutcome>();
  private readonly aborted: Promise<void>;
  private startedAt = 0;

  constructor(
    private readonly config: SimulationConfig,
    private readonly deps: RunDeps,
  ) {
    this.clock = deps.clock ?? realClock;
    this.limit = createLimiter(config.maxInFlight);
    this.aborted = new Promise<void>((resolve) => {
      if (deps.signal?.aborted) resolve();
      else
        deps.signal?.addEventListener(
          'abort',
          () => {
            resolve();
          },
          { once: true },
        );
    });
  }

  async run(): Promise<SimulationReport> {
    const plan = buildPlan(this.config);
    const baseline = await this.createPlayers(plan);
    this.startedAt = this.clock.now();
    await Promise.all(plan.bets.map((bet) => this.playBet(bet)));
    await Promise.all(this.pending);
    const summary = this.stats.summary(this.clock.now() - this.startedAt);
    const reconciliation = await this.reconcile(plan, baseline);
    return { seed: this.config.seed, summary, reconciliation };
  }

  private isStopped(): boolean {
    return this.deps.signal?.aborted === true;
  }

  private async waitUntil(offsetMs: number): Promise<void> {
    const remaining = this.startedAt + offsetMs - this.clock.now();
    if (remaining > 0) await Promise.race([this.clock.sleep(remaining), this.aborted]);
  }

  private async createPlayers(plan: Plan): Promise<Map<string, bigint>> {
    const baseline = new Map<string, bigint>();
    for (let from = 0; from < plan.players.length; from += PLAYER_CHUNK) {
      const players = plan.players.slice(from, from + PLAYER_CHUNK).map((player) => ({
        playerId: player.playerId,
        displayName: player.displayName,
        openingBalance: player.openingBalance,
        currency: player.currency,
        profile: player.profile,
      }));
      const body: CreateDemoPlayersRequest = { players };
      const response = await this.deps.transport({
        method: 'POST',
        path: '/v1/demo/players',
        body,
      });
      if (!isOk(response))
        throw new Error(`cannot create the simulated players (HTTP ${String(response.status)})`);
      for (const created of response.body as DemoPlayer[])
        baseline.set(created.playerId, parseMoney(created.balance.total));
    }
    return baseline;
  }

  private async exec(op: WalletOp, bet: PlannedBet): Promise<HttpResponse> {
    return this.limit(async () => {
      const started = this.clock.now();
      const response = await this.deps.transport({
        method: 'POST',
        path: PATHS[op],
        body: bodyFor(op, bet),
      });
      this.stats.record({
        status: response.status,
        body: response.body,
        latencyMs: this.clock.now() - started,
      });
      this.deps.onProgress?.({ sent: this.stats.sent });
      return response;
    });
  }

  private resendLater(op: WalletOp, bet: PlannedBet): void {
    const task = this.clock.sleep(this.config.chaos.resendDelayMs).then(async () => {
      if (!this.isStopped()) await this.exec(op, bet);
    });
    this.pending.add(task);
    void task.finally(() => this.pending.delete(task));
  }

  /** Sends one operation of a bet plus the chaos resends planned for it; returns the first answer. */
  private async send(op: WalletOp, bet: PlannedBet): Promise<HttpResponse> {
    const kinds: readonly ResendKind[] = bet.resends[op];
    if (kinds.includes('after_delay')) this.resendLater(op, bet);
    const main = kinds.includes('duplicate')
      ? (await Promise.all([this.exec(op, bet), this.exec(op, bet)]))[0]
      : await this.exec(op, bet);
    if (kinds.includes('after_response')) await this.exec(op, bet);
    return main;
  }

  private async playBet(bet: PlannedBet): Promise<void> {
    const outcome: BetOutcome = { accepted: false, charged: false, settled: false, failed: false };
    this.outcomes.set(bet.reserveId, outcome);
    await this.waitUntil(bet.placeAtMs);
    if (this.isStopped()) return;
    const reserved = await this.send('reserve', bet);
    if (!isOk(reserved)) {
      outcome.failed = true;
      return;
    }
    const body = reserved.body as { decision?: string };
    if (body.decision !== 'ACCEPTED') return;
    outcome.accepted = true;
    if (bet.settleBeforeDebit) {
      await this.waitUntil(bet.settleAtMs);
      await this.finish(bet, outcome, 'settle');
      await this.finish(bet, outcome, 'debit');
    } else {
      await this.finish(bet, outcome, 'debit');
      await this.waitUntil(bet.settleAtMs);
      if (!this.isStopped()) await this.finish(bet, outcome, 'settle');
    }
  }

  private async finish(
    bet: PlannedBet,
    outcome: BetOutcome,
    op: 'debit' | 'settle',
  ): Promise<void> {
    const response = await this.send(op, bet);
    if (!isOk(response)) {
      outcome.failed = true;
      return;
    }
    const state = betState(response.body);
    if (state === 'DEBITED' || state === 'SETTLED') outcome.charged = true;
    if (state === 'SETTLED') outcome.settled = true;
  }

  private expectedWallets(plan: Plan, baseline: Map<string, bigint>): ExpectedWallet[] {
    const betsOf = Map.groupBy(plan.bets, (bet) => bet.playerId);
    return plan.players.map((player) => {
      let total = baseline.get(player.playerId) ?? 0n;
      let conclusive = baseline.has(player.playerId);
      for (const bet of betsOf.get(player.playerId) ?? []) {
        const outcome = this.outcomes.get(bet.reserveId);
        if (
          !outcome ||
          outcome.failed ||
          (outcome.accepted && !(outcome.charged && outcome.settled))
        ) {
          conclusive = false;
        }
        if (outcome?.charged) total -= parseMoney(bet.stake);
        if (outcome?.settled) total += parseMoney(bet.payout);
      }
      return { playerId: player.playerId, total, conclusive };
    });
  }

  private async reconcile(
    plan: Plan,
    baseline: Map<string, bigint>,
  ): Promise<ReconciliationReport> {
    const expected = this.expectedWallets(plan, baseline);
    const client = await checkWallets(this.deps.transport, expected, this.config.maxInFlight);
    const server = this.deps.operator
      ? await fetchServerReconciliation(this.deps.transport, this.deps.operator)
      : { server: null };
    const partial = { ...server, ...client };
    return { ...partial, ok: isReconciled(partial) };
  }
}

export function runSimulation(config: SimulationConfig, deps: RunDeps): Promise<SimulationReport> {
  return new Simulation(config, deps).run();
}
