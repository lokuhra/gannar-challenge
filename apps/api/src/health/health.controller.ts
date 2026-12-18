import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { DATABASE_PROBE, type DatabaseProbe } from '../database/database.service';
import { Public } from '../http/public.decorator';

@Controller()
export class HealthController {
  constructor(@Inject(DATABASE_PROBE) private readonly database: DatabaseProbe) {}

  /** Liveness: the process answers. Never touches the database. */
  @Get('health')
  @Public()
  getHealth(): { status: 'ok' } {
    return { status: 'ok' };
  }

  /** Readiness: the database is reachable, so the load balancer may send traffic. */
  @Get('ready')
  @Public()
  async getReady(): Promise<{ status: 'ready' }> {
    if (!(await this.database.isReachable())) {
      throw new ServiceUnavailableException({
        status: 'unavailable',
        reason: 'DATABASE_UNREACHABLE',
      });
    }
    return { status: 'ready' };
  }
}
