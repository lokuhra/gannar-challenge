// @vitest-environment node
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..');
const SOURCE_DIRS = ['app', 'components', 'features', 'lib'];
const FORBIDDEN = /^(simulator|undici|node:.*|fs|path|net|child_process)$/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

function resolveRelative(from: string, specifier: string): string | undefined {
  const base = path.resolve(path.dirname(from), specifier);
  return [
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
  ].find((candidate) => existsSync(candidate));
}

function importsOf(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  return [...text.matchAll(/^import\s+(?!type\b)[^;]*?from\s+'([^']+)'/gms)].map(
    (match) => match[1] ?? '',
  );
}

/** Walks the relative imports of a client component and returns the server-only packages it reaches. */
function leaks(entry: string): string[] {
  const seen = new Set<string>();
  const found: string[] = [];
  const queue = [entry];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (seen.has(file)) continue;
    seen.add(file);
    for (const specifier of importsOf(file)) {
      if (FORBIDDEN.test(specifier)) found.push(`${path.relative(ROOT, file)} -> ${specifier}`);
      const next = specifier.startsWith('.') ? resolveRelative(file, specifier) : undefined;
      if (next) queue.push(next);
    }
  }
  return found;
}

describe('client bundle', () => {
  it('no "use client" module reaches the simulator, undici or a Node built-in', () => {
    const clientFiles = SOURCE_DIRS.flatMap((dir) => sourceFiles(path.join(ROOT, dir))).filter(
      (file) => /^['"]use client['"]/.test(readFileSync(file, 'utf8')),
    );
    expect(clientFiles.length).toBeGreaterThan(10);
    expect(clientFiles.flatMap(leaks)).toEqual([]);
    // Walks every source file: slow when the whole suite runs in parallel (timed out at 5 s in two full runs)
  }, 30_000);
});
