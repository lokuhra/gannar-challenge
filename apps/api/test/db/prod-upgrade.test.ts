import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, migrate } from '../../db/migrate';
import { useTestDatabase } from './test-database';

// The deploy of 83900ef left production with every migration up to 1766016003100 applied. The
// runner refuses (checkOrder) a pending migration that sorts before an applied one, so what comes
// after that deploy must be numbered above it.
const db = useTestDatabase();
const LAST_IN_PRODUCTION = '1766016003100';
/** Written out: a migration added below the last applied one must not slip into this list. */
const IN_PRODUCTION = [
  '1766016000000',
  '1766016000100',
  '1766016000200',
  '1766016000300',
  '1766016000400',
  '1766016000500',
  '1766016000600',
  '1766016000700',
  '1766016000800',
  '1766016000900',
  '1766016001000',
  '1766016001100',
  '1766016001200',
  '1766016001300',
  '1766016001400',
  '1766016002000',
  '1766016002100',
  '1766016002200',
  '1766016002999',
  '1766016003000',
  LAST_IN_PRODUCTION,
];
let productionDir: string | undefined;

afterAll(async () => {
  if (productionDir !== undefined) await rm(productionDir, { recursive: true, force: true });
});

async function applied(): Promise<string[]> {
  const { rows } = await db.pool.query<{ name: string }>(
    'SELECT name FROM pgmigrations ORDER BY id',
  );
  return rows.map((row) => row.name.slice(0, LAST_IN_PRODUCTION.length));
}

describe('upgrading the database of production', () => {
  it('applies the rest on top of everything up to 1766016003100', async () => {
    await migrate(db.url, 'down');
    productionDir = await mkdtemp(path.join(tmpdir(), 'gannar-prod-'));
    const files = (await readdir(MIGRATIONS_DIR)).sort();
    for (const file of files) {
      if (IN_PRODUCTION.includes(file.slice(0, LAST_IN_PRODUCTION.length))) {
        await copyFile(path.join(MIGRATIONS_DIR, file), path.join(productionDir, file));
      }
    }
    const { runner } = await import('node-pg-migrate');
    await runner({
      databaseUrl: db.url,
      dir: productionDir,
      direction: 'up',
      migrationsTable: 'pgmigrations',
      checkOrder: true,
      singleTransaction: true,
      log: () => undefined,
    });
    expect(await applied()).toEqual(IN_PRODUCTION);

    await expect(migrate(db.url, 'up')).resolves.toBeUndefined();
    expect(await applied()).toHaveLength(files.length);
  }, 60_000);
});
