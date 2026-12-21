// T153: builds a publish copy of main in a NEW directory, with the material that
// docs/publish-check.md flags removed from the whole history. It never touches this repository,
// never adds a remote and never pushes: publishing is a separate step that needs the owner's OK.
// Usage (host Node, no dependencies):
//   node scripts/prepare-publish.ts --out <new dir> [--author "Name <email>"] [--keep-brief] [--branch <name>]
// --branch (default main) copies another branch; in the copy it is always called main.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

function flag(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1] : undefined;
}
const out = flag('out');
if (!out)
  throw new Error(
    'usage: node scripts/prepare-publish.ts --out <new dir> [--author "Name <email>"] [--keep-brief] [--branch <name>]',
  );
const branch = flag('branch') ?? 'main';
const target = path.resolve(out);
if (existsSync(target)) throw new Error(`${target} exists: pass a new directory`);
const source = path.resolve(import.meta.dirname, '..');

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
    stdio: ['ignore', 'pipe', 'inherit'],
  });

// P1 third-party screenshots and icons, P2 the brief, P3 skills without licence, P8 harness settings.
const removed = [
  'design/gannar/reference',
  'design/gannar/reference-currency-menu.png',
  'design/gannar/reference-header.png',
  'design/gannar/reference-home-sidebar.png',
  'design/gannar/reference-loading.png',
  'design/gannar/icons',
  '.claude/settings.json',
  ...(process.argv.includes('--keep-brief')
    ? []
    : ['prueba-tecnica-senior-fullstack-developer-gannar-req-2026-0010.pdf']),
];
const keptSkill = '.claude/skills/loop-task/';

git(source, 'clone', '--no-local', '--branch', branch, '--single-branch', source, target);
if (branch !== 'main') git(target, 'branch', '-m', branch, 'main');
const indexFilter = [
  `git rm -r -q --cached --ignore-unmatch ${removed.map((p) => `'${p}'`).join(' ')}`,
  `git ls-files -z .claude/skills | grep -zv '^${keptSkill}' | xargs -0 -r git rm -q --cached --ignore-unmatch`,
].join(' && ');
const env: string[] = [];
const author = flag('author');
if (author) {
  const [, name = '', email = ''] = /^(.*) <(.*)>$/.exec(author) ?? [];
  if (!name || !email) throw new Error('--author wants "Name <email>"');
  env.push(
    `export GIT_AUTHOR_NAME='${name}' GIT_AUTHOR_EMAIL='${email}' GIT_COMMITTER_NAME='${name}' GIT_COMMITTER_EMAIL='${email}'`,
  );
}
const args = ['filter-branch', '-f', '--index-filter', indexFilter, '--prune-empty'];
if (env.length > 0) args.push('--env-filter', env.join('; '));
args.push('--', 'main');
execFileSync('git', args, {
  cwd: target,
  stdio: 'inherit',
  env: { ...process.env, FILTER_BRANCH_SQUELCH_WARNING: '1' },
});
git(target, 'remote', 'remove', 'origin');
// The single-branch clone still carries our tags, which point at the unfiltered history.
for (const tag of git(target, 'tag', '--list').split('\n').filter(Boolean))
  git(target, 'tag', '-d', tag);
git(target, 'for-each-ref', '--format=delete %(refname)', 'refs/original');
execFileSync('git', ['update-ref', '-d', 'refs/original/refs/heads/main'], {
  cwd: target,
  stdio: 'ignore',
});
git(target, 'reflog', 'expire', '--expire=now', '--all');
git(target, 'gc', '--prune=now', '--aggressive', '-q');

const count = git(target, 'rev-list', '--count', 'main').trim();
const authors = git(target, 'log', '--format=%ae', 'main').split('\n').filter(Boolean);
console.log(`publish copy: ${target}`);
console.log(`commits: ${count} (source ${git(source, 'rev-list', '--count', branch).trim()})`);
// Counted, not printed: this output is saved as evidence, which is itself published.
console.log(`distinct author e-mails: ${String(new Set(authors).size)}`);
for (const p of removed) {
  const left = git(target, 'rev-list', 'main', '--', p).trim();
  console.log(`${left === '' ? 'gone from history' : 'STILL IN HISTORY'}: ${p}`);
}
const leftovers = git(target, 'ls-files', '.claude').trim().split('\n').filter(Boolean);
console.log(`.claude files left: ${leftovers.join(', ') || 'none'}`);
console.log('remote: none (the copy is not connected to anything)');
