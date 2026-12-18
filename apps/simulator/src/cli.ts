#!/usr/bin/env -S npx tsx
import { parseCliArgs } from './args';
import { formatReport } from './format';
import { createHttpTransport } from './http-transport';
import { runSimulation } from './runner';

async function main(): Promise<number> {
  const options = parseCliArgs(process.argv.slice(2), process.env);
  if (!options.providerKey) {
    console.error('A provider key is required: --provider-key or PROVIDER_API_KEY.');
    return 2;
  }
  const { transport, close } = createHttpTransport({
    baseUrl: options.baseUrl,
    providerKey: options.providerKey,
  });
  const controller = new AbortController();
  process.once('SIGINT', () => {
    controller.abort();
  });
  try {
    const report = await runSimulation(options.config, {
      transport,
      signal: controller.signal,
      ...(options.operator ? { operator: options.operator } : {}),
    });
    console.log(options.json ? JSON.stringify(report, null, 2) : formatReport(report));
    return report.reconciliation.ok ? 0 : 1;
  } finally {
    await close();
  }
}

main().then(
  (code) => {
    process.exit(code);
  },
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(2);
  },
);
