import type { INestApplication } from '@nestjs/common';
import type { AppConfig } from './config/app-config';
import { warmUp } from './warmup/warm-up';

/**
 * Listens only after the replica is warm (T173): nothing can reach it, `/ready` included, while its
 * connections are still to be opened.
 */
export async function startApp(
  app: INestApplication,
  config: Pick<AppConfig, 'host' | 'port'>,
): Promise<void> {
  await app.init();
  await warmUp(app);
  await app.listen(config.port, config.host);
}
