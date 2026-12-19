import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { DATABASE_PROBE, type DatabaseProbe } from '../database/database.service';
import { Public } from '../http/public.decorator';

@Controller()
export class HealthController {
  private probe: Promise<boolean> | null = null;

  constructor(@Inject(DATABASE_PROBE) private readonly database: DatabaseProbe) {}

  /** Liveness: the process answers, and which commit it is. Never touches the database. */
  @Get('health')
  @Public()
  getHealth(): { status: 'ok'; commit: string } {
    // The deploy sets GANNAR_COMMIT (compose passes the image tag, which is the commit): what is
    // running is visible without logging in to the host (T54).
    const commit = process.env['GANNAR_COMMIT'];
    return { status: 'ok', commit: commit === undefined || commit === '' ? 'unknown' : commit };
  }

  /** Readiness: the database is reachable, so the load balancer may send traffic. */
  @Get('ready')
  @Public()
  async getReady(): Promise<{ status: 'ready' }> {
    if (!(await this.isDatabaseReachable())) {
      throw new ServiceUnavailableException({
        status: 'unavailable',
        reason: 'DATABASE_UNREACHABLE',
      });
    }
    return { status: 'ready' };
  }

  /**
   * One probe at a time per replica (T116): the route is public and never shed, so requests that arrive
   * together share the answer instead of each queueing for a pool client behind the bets. Nothing is
   * cached: the next request after the answer probes again.
   */
  private isDatabaseReachable(): Promise<boolean> {
    this.probe ??= this.database.isReachable().finally(() => {
      this.probe = null;
    });
    return this.probe;
  }
}
