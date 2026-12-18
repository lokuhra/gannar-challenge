import { Controller, Get, Header, Inject } from '@nestjs/common';
import { MetricsService } from './metrics.service';

/** Prometheus scrape endpoint. Not routed publicly by Caddy; only the internal network scrapes it. */
@Controller()
export class MetricsController {
  constructor(@Inject(MetricsService) private readonly metrics: MetricsService) {}

  @Get('metrics')
  @Header('cache-control', 'no-store')
  async getMetrics(): Promise<string> {
    return this.metrics.registry.metrics();
  }
}
