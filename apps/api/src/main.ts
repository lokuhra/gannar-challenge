import { APP_CONFIG, type AppConfig } from './config/app-config';
import { createApp } from './create-app';
import { installGracefulShutdown } from './observability/shutdown';

async function bootstrap(): Promise<void> {
  const app = await createApp();
  const config = app.get<AppConfig>(APP_CONFIG);
  installGracefulShutdown(app, config.shutdownTimeoutMs);
  await app.listen(config.port, config.host);
}

void bootstrap();
