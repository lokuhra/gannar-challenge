import { Inject, Injectable } from '@nestjs/common';
import { Counter, Gauge, Histogram, Registry } from 'prom-client';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { DatabaseService } from '../database/database.service';
import { RULE_SET_SOURCE, type RuleSetSource } from '../wallet/rule-set.source';

/** Latency buckets in seconds, dense around the 300 ms p99 target. */
const BUCKETS = [0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.2, 0.3, 0.5, 1, 2.5, 5];

/** How often the outbox figures are refreshed; a scrape never waits for the database. */
const OUTBOX_REFRESH_MS = 5_000;

/**
 * Backlog of the risk outbox (T56a): events written with the money and not yet applied, how old
 * the oldest is, and the events parked after repeated failures. A sweeper that keeps up shows a
 * few rows and an age of a couple of seconds at most. The figures are read in the background and
 * cached: a scrape answers from memory, so it still answers when the pool is saturated (the
 * load-shedding probes of T20 rely on that).
 */
function registerOutboxGauges(registry: Registry, pool: DatabaseService['pool']): void {
  const figures = { pending: 0, oldestAge: 0, dead: 0 };
  const gauge = (name: string, help: string, read: () => number): void => {
    new Gauge({
      name,
      help,
      registers: [registry],
      collect() {
        this.set(read());
      },
    });
  };
  gauge('gannar_risk_outbox_pending', 'Risk events not yet applied', () => figures.pending);
  gauge(
    'gannar_risk_outbox_oldest_age_seconds',
    'Age of the oldest risk event not yet applied (0 when none)',
    () => figures.oldestAge,
  );
  gauge(
    'gannar_risk_outbox_dead',
    'Risk events parked in the dead letters after repeated failures',
    () => figures.dead,
  );
  let isRefreshing = false;
  const refresh = async (): Promise<void> => {
    if (isRefreshing) return;
    isRefreshing = true;
    try {
      const { rows } = await pool.query<{ pending: string; age: number; dead: string }>(
        `SELECT (SELECT count(*) FROM risk_outbox) AS pending,
                (SELECT coalesce(extract(epoch FROM now() - min(created_at)), 0)::float8
                   FROM risk_outbox) AS age,
                (SELECT count(*) FROM risk_outbox_dead) AS dead`,
      );
      figures.pending = Number(rows[0]?.pending ?? 0);
      figures.oldestAge = rows[0]?.age ?? 0;
      figures.dead = Number(rows[0]?.dead ?? 0);
    } catch {
      // The database is down or closing: keep the last figures; the readiness probe reports it.
    } finally {
      isRefreshing = false;
    }
  };
  void refresh();
  setInterval(() => void refresh(), OUTBOX_REFRESH_MS).unref();
}

export type Stage = 'parse' | 'risk' | 'db' | 'total';

/** Prometheus registry of one replica (spec 005 CA-5). */
@Injectable()
export class MetricsService {
  readonly registry = new Registry();
  private readonly operations = new Counter({
    name: 'gannar_operations_total',
    help: 'Wallet operations by name and outcome',
    labelNames: ['operation', 'outcome'],
    registers: [this.registry],
  });
  private readonly stages = new Histogram({
    name: 'gannar_stage_duration_seconds',
    help: 'Time spent per stage of an operation',
    labelNames: ['operation', 'stage'],
    buckets: BUCKETS,
    registers: [this.registry],
  });
  private readonly http = new Histogram({
    name: 'gannar_http_request_duration_seconds',
    help: 'HTTP request duration by route pattern and status',
    labelNames: ['method', 'route', 'status'],
    buckets: BUCKETS,
    registers: [this.registry],
  });
  private readonly inFlight = new Gauge({
    name: 'gannar_http_in_flight_requests',
    help: 'HTTP requests being served',
    registers: [this.registry],
  });
  private readonly shed = new Counter({
    name: 'gannar_requests_shed_total',
    help: 'Requests answered 503 because the pool queue passed the threshold',
    registers: [this.registry],
  });

  constructor(
    @Inject(DatabaseService) database: DatabaseService,
    @Inject(APP_CONFIG) config: AppConfig,
    @Inject(RULE_SET_SOURCE) ruleSets: RuleSetSource,
  ) {
    const { pool } = database;
    new Gauge({
      name: 'gannar_db_pool_connections',
      help: 'Pool connections by state',
      labelNames: ['state'],
      registers: [this.registry],
      collect() {
        this.set({ state: 'total' }, pool.totalCount);
        this.set({ state: 'idle' }, pool.idleCount);
        this.set({ state: 'waiting' }, pool.waitingCount);
      },
    });
    new Gauge({
      name: 'gannar_db_pool_max',
      help: 'Configured pool size',
      registers: [this.registry],
      collect() {
        this.set(config.databasePoolMax);
      },
    });
    registerOutboxGauges(this.registry, pool);
    new Gauge({
      name: 'gannar_rule_set_version',
      help: 'Active rule-set version',
      registers: [this.registry],
      async collect() {
        this.set((await ruleSets.current()).version);
      },
    });
  }

  recordOperation(operation: string, outcome: string): void {
    this.operations.inc({ operation, outcome });
  }

  recordStage(operation: string, stage: Stage, milliseconds: number): void {
    this.stages.observe({ operation, stage }, milliseconds / 1000);
  }

  recordHttp(method: string, route: string, status: number, seconds: number): void {
    this.http.observe({ method, route, status: String(status) }, seconds);
  }

  requestStarted(): void {
    this.inFlight.inc();
  }

  requestFinished(): void {
    this.inFlight.dec();
  }

  recordShed(): void {
    this.shed.inc();
  }
}
