import {
  parseMoney,
  parseOdds,
  type ReserveRequest,
  type ReserveResponse,
  type RuleSet,
  type SettleRequest,
} from 'contracts';
import { isLiveBet } from '../wallet/reserve-checks';
import type { RiskEvents } from '../wallet/risk-events';
import type { RuleSetSource } from '../wallet/rule-set.source';
import type { Clock } from './clock';
import { levelForScore, nextLevel } from './levels';
import {
  parseCounters,
  recordReserve,
  recordSettlement,
  type ReserveObservation,
  type RiskCounters,
} from './risk-counters';
import type { PlayerRiskRow, RiskRepository, RiskTransaction } from './risk.repository';
import { evaluateSignals, scoreOf } from './signals';

function observationOf(
  request: ReserveRequest,
  response: ReserveResponse,
  atMs: number,
): ReserveObservation {
  return {
    stakeMinor: parseMoney(request.stake),
    oddsScaled: request.selections.map((selection) => parseOdds(selection.odds)),
    isLive: isLiveBet(request),
    reasonCodes: response.reasonCodes,
    atMs,
  };
}

/**
 * Player risk engine (spec 002 "Player risk score and levels"): after each fresh reserve decision
 * and each applied settle, updates the player's rolling counters, re-evaluates the seven signals,
 * the score and the level, under the player's `player_risk` row lock. The reserve function reads
 * the stored level under the wallet lock, so a change applies from the next bet (lag of one event).
 */
export class RiskService implements RiskEvents {
  constructor(
    private readonly repository: RiskRepository,
    private readonly ruleSets: RuleSetSource,
    private readonly clock: Clock,
  ) {}

  async reserveDecided(request: ReserveRequest, response: ReserveResponse): Promise<void> {
    const { rules } = await this.ruleSets.current();
    const now = this.clock.now();
    await this.repository.inTransaction(async (transaction) => {
      const row = await transaction.lockPlayer(request.playerId);
      if (!row) return;
      const observation = observationOf(request, response, now.getTime());
      let counters = recordReserve(parseCounters(row.counters), observation, rules);
      // A settle parked before this reserve was applied by its inbox drain: count it once, here.
      if (response.decision === 'ACCEPTED') {
        const drained = await transaction.drainedSettlement(request.reserveId);
        if (drained) counters = recordSettlement(counters, drained);
      }
      await this.rescore(transaction, { playerId: request.playerId, row, counters, rules, now });
    });
  }

  async settled(request: SettleRequest): Promise<void> {
    const { rules } = await this.ruleSets.current();
    const now = this.clock.now();
    await this.repository.inTransaction(async (transaction) => {
      const row = await transaction.lockPlayer(request.playerId);
      const settlement = await transaction.settlement(request.reserveId);
      if (!row || !settlement) return;
      const counters = recordSettlement(parseCounters(row.counters), settlement);
      await this.rescore(transaction, { playerId: request.playerId, row, counters, rules, now });
    });
  }

  private async rescore(transaction: RiskTransaction, input: RescoreInput): Promise<void> {
    const { playerId, row, counters, rules, now } = input;
    const signals = evaluateSignals(counters, rules, now.getTime());
    const score = scoreOf(signals);
    const transition = nextLevel(
      { level: row.level, belowThresholdSince: row.belowThresholdSince },
      levelForScore(score, rules),
      now,
      rules.deEscalationCooldownSeconds,
    );
    await transaction.saveScore({
      playerId,
      score,
      ...transition.state,
      counters,
      signals,
      at: now,
    });
    if (!transition.change) return;
    await transaction.addHistory({
      playerId,
      fromLevel: transition.change.from,
      toLevel: transition.change.to,
      score,
      cause: transition.change.cause,
      actor: null,
      reason: null,
      at: now,
    });
  }
}

interface RescoreInput {
  readonly playerId: string;
  readonly row: PlayerRiskRow;
  readonly counters: RiskCounters;
  readonly rules: RuleSet;
  readonly now: Date;
}
