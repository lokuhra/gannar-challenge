import { Logger } from '@nestjs/common';
import {
  parseOdds,
  ReasonCodeSchema,
  type ReserveRequest,
  type RuleSet,
  type SettleRequest,
} from 'contracts';
import { z } from 'zod';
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
import type { OutboxEvent, PlayerRiskRow, RiskRepository, RiskWrite } from './risk.repository';
import { evaluateSignals, scoreOf } from './signals';

const PayloadSchema = z.object({
  stakeMinor: z.string().regex(/^[0-9]{1,20}$/),
  isLive: z.boolean(),
  odds: z.array(z.string()),
  reasonCodes: z.array(ReasonCodeSchema),
});

function observationOf(event: OutboxEvent, atMs: number): ReserveObservation {
  const payload = PayloadSchema.parse(event.payload);
  return {
    stakeMinor: BigInt(payload.stakeMinor),
    oddsScaled: payload.odds.map((odds) => parseOdds(odds)),
    isLive: payload.isLive,
    reasonCodes: payload.reasonCodes,
    atMs,
  };
}

const logger = new Logger('RiskService');

/** Pending events fetched per sweep pass; the sweeper repeats while a pass comes back full. */
const SWEEP_BATCH = 100;

/**
 * Player risk engine (spec 002 "Player risk score and levels"): after each fresh reserve decision
 * and each applied settle, updates the player's rolling counters, re-evaluates the seven signals,
 * the score and the level, under the player's `player_risk` row lock. The reserve function reads
 * the stored level under the wallet lock, so a change applies from the next bet.
 *
 * The event itself is a `risk_outbox` row written inside the money transaction (T56, D145); it is
 * applied here right after the commit, or by `drainOutbox` if the process died in between. Applying
 * deletes the row in the same transaction as the counters update, so each event counts once.
 */
export class RiskService implements RiskEvents {
  constructor(
    private readonly repository: RiskRepository,
    private readonly ruleSets: RuleSetSource,
    private readonly clock: Clock,
  ) {}

  async reserveDecided(request: ReserveRequest): Promise<void> {
    await this.apply('RESERVE', request.reserveId);
  }

  async settled(request: SettleRequest): Promise<void> {
    await this.apply('SETTLE', request.reserveId);
  }

  /**
   * Applies the events no one applied (the process died after the money commit, or every attempt
   * failed). `minAgeMs` leaves a fresh event to its inline update first. Returns how many this call
   * applied; an event a concurrent sweeper took is not counted twice.
   */
  async drainOutbox(minAgeMs: number, limit = SWEEP_BATCH): Promise<number> {
    const events = await this.repository.pendingOutbox(minAgeMs, limit);
    let applied = 0;
    for (const event of events) {
      try {
        if (await this.apply(event.kind, event.reserveId, 'sweep')) applied += 1;
      } catch (error) {
        // One failing event must not stall the others: count the attempt, park it after a few.
        const isParked = await this.repository
          .recordOutboxFailure(event.kind, event.reserveId, String(error))
          .catch(() => false);
        logger[isParked ? 'error' : 'warn']({
          message: isParked ? 'risk event parked in the dead letters' : 'risk event failed',
          kind: event.kind,
          reserveId: event.reserveId,
          error: String(error),
        });
      }
    }
    return applied;
  }

  /**
   * `source` decides the time of a reserve event: inline it is now (the bet was just placed); swept
   * it is the time of the money transaction, so a backlog applied after a crash does not look like a
   * burst of requests at the time of the sweep (T56a).
   */
  private async apply(
    kind: OutboxEvent['kind'],
    reserveId: string,
    source: 'inline' | 'sweep' = 'inline',
  ): Promise<boolean> {
    const { rules } = await this.ruleSets.current();
    const now = this.clock.now();
    // False: applied already, by the inline update or by another replica.
    return this.repository.applyEvent(kind, reserveId, ({ event, player, settlement }) => {
      if (!player) return undefined;
      let counters = parseCounters(player.counters);
      if (event.kind === 'RESERVE') {
        const atMs = source === 'sweep' ? event.createdAt.getTime() : now.getTime();
        counters = recordReserve(counters, observationOf(event, atMs), rules);
        // A settle parked before this reserve was applied by its inbox drain: count it once, here.
        if (settlement) counters = recordSettlement(counters, settlement);
      } else {
        if (!settlement) return undefined;
        counters = recordSettlement(counters, settlement);
      }
      return this.rescore({ playerId: event.playerId, row: player, counters, rules, now });
    });
  }

  private rescore(input: RescoreInput): RiskWrite {
    const { playerId, row, counters, rules, now } = input;
    const signals = evaluateSignals(counters, rules, now.getTime());
    const score = scoreOf(signals);
    const transition = nextLevel(
      { level: row.level, belowThresholdSince: row.belowThresholdSince },
      levelForScore(score, rules),
      now,
      rules.deEscalationCooldownSeconds,
    );
    const { change } = transition;
    return {
      update: { playerId, score, ...transition.state, counters, signals, at: now },
      history: change
        ? {
            playerId,
            fromLevel: change.from,
            toLevel: change.to,
            score,
            cause: change.cause,
            actor: null,
            reason: null,
            at: now,
          }
        : undefined,
    };
  }
}

interface RescoreInput {
  readonly playerId: string;
  readonly row: PlayerRiskRow;
  readonly counters: RiskCounters;
  readonly rules: RuleSet;
  readonly now: Date;
}
