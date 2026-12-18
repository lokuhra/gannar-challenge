import { Inject, Injectable } from '@nestjs/common';
import { Counter, Gauge, Histogram, Registry } from 'prom-client';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { DatabaseService } from '../database/database.service';
import { RULE_SET_SOURCE, type RuleSetSource } from '../wallet/rule-set.source';

/** Latency buckets in seconds, dense around the 300 ms p99 target. */
const BUCKETS = [0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.2, 0.3, 0.5, 1, 2.5, 5];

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
