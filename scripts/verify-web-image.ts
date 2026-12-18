// Builds the web production image (apps/web/Dockerfile) and checks the container answers GET / without a 5xx.
// Guards the image build: `next build` must not type-check tests or e2e files that the image does not carry (T19).
// Usage: node scripts/verify-web-image.ts   (host Node, no dependencies; Docker only)
import { spawnSync } from 'node:child_process';

const suffix = String(Date.now());
const image = `gannar-web:verify-${suffix}`;
const container = `gannar-web-verify-${suffix}`;
const port = '3920';

function run(args: string[]): string {
  const result = spawnSync('docker', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0)
    throw new Error(`docker ${args.join(' ')} failed:\n${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

let failure: unknown;
try {
  console.log(`build ${image}`);
  run(['build', '-f', 'apps/web/Dockerfile', '-t', image, '.']);
  run([
    'run',
    '-d',
    '--name',
    container,
    '-p',
    `127.0.0.1:${port}:3000`,
    '-e',
    'API_BASE_URL=http://127.0.0.1:9',
    '-e',
    'PROVIDER_API_KEY=verify-image-provider-key-0123456789',
    image,
  ]);
  let status = 0;
  for (let i = 0; i < 30 && status === 0; i += 1) {
    await new Promise((r) => setTimeout(r, 1000));
    status = await fetch(`http://127.0.0.1:${port}/`, { redirect: 'manual' }).then(
      (r) => r.status,
      () => 0,
    );
  }
  if (status === 0 || status >= 500) throw new Error(`GET / answered ${String(status)}`);
  console.log(`web image ok: GET / -> ${String(status)}`);
} catch (error) {
  failure = error;
} finally {
  spawnSync('docker', ['rm', '-f', container]);
  spawnSync('docker', ['rmi', image]);
}
if (failure) {
  console.error(failure instanceof Error ? failure.message : failure);
  process.exit(1);
}
