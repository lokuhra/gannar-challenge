import { Logger, type OnModuleDestroy } from '@nestjs/common';
import type { DecisionCursor, DecisionsRepository } from '../decisions/decisions.repository';
import { toDecisionSummary } from '../decisions/decisions.service';
import type { OverviewService } from './overview.service';

/** One open SSE connection. */
export interface StreamClient {
  /** The session that opened the stream, to cap how many slots one session holds. */
  readonly session: string;
  /** Writes one event; false when the client cannot keep up (it is then closed). */
  send(event: 'overview' | 'decision', data: unknown): boolean;
  close(): void;
  /** Whether the session that opened the stream is still live (logout or expiry closes it). */
  isAuthorized(): Promise<boolean>;
}

export const STREAM_INTERVAL_MS = 1_000;
/** Decision events per tick at most; above that the newest are sent ("sampled under load"). */
export const DECISIONS_PER_TICK = 50;
/** Open streams per replica at most: each costs a socket, not a query (one shared ticker). */
export const MAX_STREAMS = 100;
/** Open streams one session may hold at most, so a single viewer cannot take every slot (S6). */
export const MAX_STREAMS_PER_SESSION = 5;
/** Sessions are re-checked every this many ticks. */
const SESSION_CHECK_TICKS = 15;
/** Before the first decision ever: every decision is newer than this. */
const ORIGIN: DecisionCursor = {
  createdAt: '1970-01-01T00:00:00.000000Z',
  decisionId: '00000000-0000-0000-0000-000000000000',
};

/**
 * Back-office live stream (contract `streamOverview`): one ticker per replica, running only while
 * someone listens, reads the overview and the decisions since the last tick once and fans them out
 * to every client. A decision is picked up by its `created_at` (transaction start), so one that
 * commits later than a newer one may be skipped: the stream is a sample, the decisions list is
 * the record (D112).
 */
export class BackofficeStream implements OnModuleDestroy {
  private readonly logger = new Logger(BackofficeStream.name);
  private readonly clients = new Set<StreamClient>();
  private timer: NodeJS.Timeout | undefined;
  /** Undefined while the first client's starting point is being read. */
  private cursor: DecisionCursor | undefined;
  private isTicking = false;
  private ticks = 0;

  constructor(
    private readonly overview: OverviewService,
    private readonly decisions: DecisionsRepository,
    private readonly intervalMs = STREAM_INTERVAL_MS,
  ) {}

  get isFull(): boolean {
    return this.clients.size >= MAX_STREAMS;
  }

  /** Whether this session already holds its share of streams. */
  isFullFor(session: string): boolean {
    let open = 0;
    for (const client of this.clients) if (client.session === session) open += 1;
    return open >= MAX_STREAMS_PER_SESSION;
  }

  /**
   * Adds a client, sends it the current overview at once, and returns its unsubscribe. The first
   * client starts the ticker from the newest decision, so only later decisions are streamed.
   */
  async subscribe(client: StreamClient): Promise<() => void> {
    this.clients.add(client);
    try {
      if (!this.timer) {
        this.timer = setInterval(() => void this.tick(), this.intervalMs);
        this.cursor = undefined;
        this.cursor = (await this.decisions.newestCursor()) ?? ORIGIN;
      }
      if (!client.send('overview', await this.overview.overview())) this.drop(client);
    } catch (error) {
      this.drop(client);
      throw error;
    }
    return () => {
      this.drop(client);
    };
  }

  onModuleDestroy(): void {
    for (const client of [...this.clients]) this.drop(client);
  }

  private drop(client: StreamClient): void {
    if (!this.clients.delete(client)) return;
    client.close();
    if (this.clients.size === 0 && this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  private async tick(): Promise<void> {
    // A slow database must not pile up overlapping ticks.
    if (this.isTicking) return;
    this.isTicking = true;
    try {
      this.ticks += 1;
      if (this.ticks % SESSION_CHECK_TICKS === 0) await this.dropUnauthorized();
      const cursor = this.cursor;
      const [overview, newest] = await Promise.all([
        this.overview.overview(),
        cursor ? this.decisions.listNewerThan(cursor, DECISIONS_PER_TICK) : Promise.resolve([]),
      ]);
      const first = newest[0];
      if (first) this.cursor = { createdAt: first.created_at_us, decisionId: first.decision_id };
      this.broadcast('overview', overview);
      for (const row of newest.reverse()) this.broadcast('decision', toDecisionSummary(row));
    } catch (error) {
      this.logger.warn({ err: error }, 'back-office stream tick failed');
    } finally {
      this.isTicking = false;
    }
  }

  private broadcast(event: 'overview' | 'decision', data: unknown): void {
    for (const client of [...this.clients]) {
      if (!client.send(event, data)) this.drop(client);
    }
  }

  private async dropUnauthorized(): Promise<void> {
    const clients = [...this.clients];
    const verdicts = await Promise.all(clients.map((client) => client.isAuthorized()));
    clients.forEach((client, index) => {
      if (!verdicts[index]) this.drop(client);
    });
  }
}
