import { APP_CONFIG, type AppConfig } from './config/app-config';
import { createApp } from './create-app';
import { installGracefulShutdown } from './observability/shutdown';
import { startApp } from './start-app';

async function bootstrap(): Promise<void> {
  const app = await createApp();
  const config = app.get<AppConfig>(APP_CONFIG);
  installGracefulShutdown(app, config.shutdownTimeoutMs);
  await startApp(app, config);
}

void bootstrap();
