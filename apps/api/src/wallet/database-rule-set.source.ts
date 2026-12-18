import { Injectable } from '@nestjs/common';
import { RuleSetSchema } from 'contracts';
import { DatabaseService } from '../database/database.service';
import type { ActiveRuleSet, RuleSetSource } from './rule-set.source';

/** How long a replica trusts its cached rule set before re-reading it (spec 002: 5 s poll). */
const REFRESH_INTERVAL_MS = 5_000;

/**
 * Active rule set read from `active_rule_set` and cached for a few seconds, so the hot path does
 * not pay a query per request. The decision stores the version used, and `wallet_reserve` reads
 * the limits of exactly that version, so a publication mid-request can never mix two versions.
 * T09 adds LISTEN/NOTIFY so a publication applies on the next request.
 */
@Injectable()
export class DatabaseRuleSetSource implements RuleSetSource {
  private cached: ActiveRuleSet | undefined;
  private loadedAt = 0;

  constructor(private readonly database: DatabaseService) {}

  async current(): Promise<ActiveRuleSet> {
    const now = Date.now();
    if (this.cached && now - this.loadedAt < REFRESH_INTERVAL_MS) return this.cached;
    const { rows } = await this.database.pool.query<{ version: number; rules: unknown }>(
      'SELECT version, rules FROM active_rule_set',
    );
    const row = rows[0];
    if (!row) throw new Error('no rule set published');
    this.cached = { version: row.version, rules: RuleSetSchema.parse(row.rules) };
    this.loadedAt = now;
    return this.cached;
  }
}
