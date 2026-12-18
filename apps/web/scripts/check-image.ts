// Builds the web production image, runs it and checks `/` and `/api/simulation` (401 without session).
// Usage (host Node 24, needs Docker): node apps/web/scripts/check-image.ts
import { spawnSync } from 'node:child_process';

const IMAGE = 'gannar-web:t27a-check';
const NAME = 'gannar-web-t27a-check';
const PORT = '3217';
const ATTEMPTS = 40;
const POLL_MS = 500;

function docker(args: string[], allowFail = false): string {
  const result = spawnSync('docker', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  if (result.status !== 0 && !allowFail) throw new Error(`docker ${args.join(' ')} failed`);
  return result.stdout;
}

async function expectStatus(path: string, expected: number): Promise<void> {
  const response = await fetch(`http://127.0.0.1:${PORT}${path}`, { redirect: 'manual' });
  console.log(`GET ${path} -> ${String(response.status)}`);
  if (response.status !== expected)
    throw new Error(`${path}: expected ${String(expected)}, got ${String(response.status)}`);
}

async function waitUntilUp(): Promise<void> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    try {
      await fetch(`http://127.0.0.1:${PORT}/`);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
  }
  throw new Error('the container did not start serving in time');
}

try {
  docker(['build', '-f', 'apps/web/Dockerfile', '-t', IMAGE, '.']);
  docker(['rm', '-f', NAME], true);
  docker([
    'run',
    '-d',
    '--name',
    NAME,
    '-p',
    `127.0.0.1:${PORT}:3000`,
    '-e',
    'API_BASE_URL=http://host.docker.internal:3000',
    '-e',
    'PROVIDER_API_KEY=check-image-provider-key',
    IMAGE,
  ]);
  await waitUntilUp();
  await expectStatus('/', 200);
  await expectStatus('/api/simulation', 401);
  console.log(`user: ${docker(['exec', NAME, 'id', '-un']).trim()}`);
  console.log('web image OK');
} catch (error) {
  console.error(String(error));
  console.error(docker(['logs', NAME], true));
  process.exitCode = 1;
} finally {
  docker(['rm', '-f', NAME], true);
}
