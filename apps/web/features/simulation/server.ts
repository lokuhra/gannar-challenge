import { createHttpTransport, runSimulation } from 'simulator';
import { getServerSettings } from '../../lib/env';
import { createAuthenticator } from './authenticate';
import { createSimulationHandlers } from './handlers';
import { SimulationManager } from './manager';

type Handlers = ReturnType<typeof createSimulationHandlers>;

const KEY = Symbol.for('gannar.simulation.handlers');

/**
 * Server-only. One manager per Node process (kept on `globalThis` so dev reloads and route modules
 * share it): the run goes through the simulator library with the provider key, which stays here.
 */
export function getSimulationHandlers(): Handlers {
  const holder = globalThis as unknown as Record<symbol, Handlers | undefined>;
  holder[KEY] ??= build();
  return holder[KEY];
}

function build(): Handlers {
  const settings = getServerSettings();
  const manager = new SimulationManager({
    run: async (config, deps) => {
      const { transport, close } = createHttpTransport({
        baseUrl: settings.apiBaseUrl,
        providerKey: settings.providerApiKey,
      });
      try {
        return await runSimulation(config, { transport, ...deps });
      } finally {
        await close();
      }
    },
  });
  return createSimulationHandlers({ manager, authenticate: createAuthenticator(settings) });
}
