// T165: checks that every relative markdown link in README*.md, AI.md, docs/*.md and specs/*.md points to a file
// that exists. Used on the public copy, where some files are removed on purpose.
// Usage (host Node): node scripts/check-links.ts [root dir, default: this repo]
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '..'));
const files = [
  'README.md',
  'README.es.md',
  'AI.md',
  ...['docs', 'specs'].flatMap((d) =>
    readdirSync(path.join(root, d))
      .filter((f) => f.endsWith('.md'))
      .map((f) => `${d}/${f}`),
  ),
];

let checked = 0;
const broken: string[] = [];
for (const file of files) {
  const text = readFileSync(path.join(root, file), 'utf8').replace(/```[\s\S]*?```/g, '');
  for (const m of text.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    const raw = m[1] ?? '';
    if (/^([a-z][a-z0-9+.-]*:|#|\/\/)/i.test(raw)) continue;
    const target = decodeURIComponent(raw.split('#')[0]?.split('?')[0] ?? '');
    if (!target) continue;
    checked += 1;
    if (!existsSync(path.resolve(root, path.dirname(file), target))) broken.push(`${file}: ${raw}`);
  }
}
console.log(
  `files: ${String(files.length)}, relative links checked: ${String(checked)}, broken: ${String(broken.length)}`,
);
for (const b of broken) console.log(`BROKEN ${b}`);
process.exit(broken.length > 0 ? 1 : 0);
