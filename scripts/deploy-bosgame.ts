// Deploys a commit of this repository to the BOSGAME E5 (T19). The supervisor runs it with the owner's OK; nothing
// here runs by itself.
//
//   node scripts/deploy-bosgame.ts [--server user@host] [--ref <commit>] [--archive-only] [--public-url https://...]
//
// 1. `git archive` of the commit (so only tracked files, never .env or secrets, are packed), 2. scp, 3. runs
// infra/prod/bosgame/deploy.sh (of HEAD) there (build, up --wait, local health checks), 4. optionally checks the public URL:
// front, API health, and that /metrics is NOT public. Host Node, no dependencies.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const option = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const server = option('--server') ?? process.env.BOSGAME_SERVER ?? '';
const archiveOnly = args.includes('--archive-only');
const publicUrl = option('--public-url');
if (!server && !archiveOnly) {
  console.error('Pass --server user@host (or BOSGAME_SERVER), or --archive-only.');
  process.exit(2);
}

function run(command: string, commandArgs: string[]): string {
  const result = spawnSync(command, commandArgs, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  if (result.status !== 0)
    throw new Error(`${command} ${commandArgs.join(' ')} failed (${String(result.status)})`);
  return result.stdout.trim();
}

const ref = option('--ref') ?? run('git', ['rev-parse', 'HEAD']);
const commit = run('git', ['rev-parse', '--short', ref]);
const workdir = mkdtempSync(path.join(tmpdir(), 'gannar-deploy-'));
try {
  const archive = path.join(workdir, 'gannar-deploy.tar.gz');
  run('git', ['archive', '--format=tar.gz', '-o', archive, ref]);
  console.log(`archive of ${commit}: ${archive}`);
  if (archiveOnly) {
    console.log('archive-only: nothing uploaded');
  } else {
    const remote = `/tmp/gannar-deploy-${commit}.tar.gz`;
    run('scp', [archive, `${server}:${remote}`]);
    // The script of this checkout, never the one packed with `ref`: an older commit has no guard against being
    // older than the database (D166).
    const script = `${run('git', ['show', 'HEAD:infra/prod/bosgame/deploy.sh'])}\n`;
    const remoteCommand = `bash -s -- ${remote} ${commit}; status=$?; rm -f ${remote}; exit $status`;
    const deploy = spawnSync('ssh', [server, remoteCommand], {
      input: script,
      stdio: ['pipe', 'inherit', 'inherit'],
    });
    if (deploy.status !== 0) throw new Error(`remote deploy failed (${String(deploy.status)})`);
  }
  if (publicUrl) {
    const base = publicUrl.replace(/\/+$/, '');
    const expectations: [string, (status: number) => boolean][] = [
      ['/', (s) => s < 400],
      ['/health', (s) => s === 200],
      ['/ready', (s) => s === 200],
      ['/metrics', (s) => s !== 200],
    ];
    let failed = false;
    for (const [route, ok] of expectations) {
      const { status } = await fetch(`${base}${route}`, { redirect: 'manual' });
      console.log(`${ok(status) ? 'PASS' : 'FAIL'}  GET ${route} -> ${String(status)}`);
      failed ||= !ok(status);
    }
    if (failed) throw new Error('public URL checks failed');
  }
} finally {
  rmSync(workdir, { recursive: true, force: true });
}
