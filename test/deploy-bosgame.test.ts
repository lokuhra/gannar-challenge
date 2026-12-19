// `git`, `scp` and `ssh` are fakes on the PATH: nothing leaves this machine.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const dir = mkdtempSync(path.join(tmpdir(), 'deploy-bosgame-'));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function fake(name: string, body: string): void {
  writeFileSync(path.join(dir, name), `#!/bin/sh\n${body}\n`);
  chmodSync(path.join(dir, name), 0o755);
}

describe('deploy-bosgame', () => {
  it('runs the deploy.sh of the current checkout, not the one of the ref being deployed', () => {
    // An older ref has a deploy.sh without the guard against a tree older than the database (D166).
    fake(
      'git',
      'case "$*" in "show HEAD:infra/prod/bosgame/deploy.sh") echo CURRENT-SCRIPT ;; *) echo abc1234 ;; esac',
    );
    fake('scp', 'exit 0');
    fake('ssh', `echo "$2" > "${dir}/command"; cat > "${dir}/stdin"`);

    const result = spawnSync(
      process.execPath,
      ['scripts/deploy-bosgame.ts', '--server', 'user@host', '--ref', 'older'],
      { env: { ...process.env, PATH: `${dir}:${process.env.PATH ?? ''}` }, encoding: 'utf8' },
    );

    expect(result.status, result.stderr).toBe(0);
    expect(readFileSync(path.join(dir, 'stdin'), 'utf8')).toContain('CURRENT-SCRIPT');
    expect(readFileSync(path.join(dir, 'command'), 'utf8')).not.toContain('tar ');
  });
});
