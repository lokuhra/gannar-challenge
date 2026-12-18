import path from 'node:path';

/** SQL migrations (`-- Up Migration` / `-- Down Migration` sections), applied in file-name order. */
export const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

const MIGRATIONS_TABLE = 'pgmigrations';

export type MigrationDirection = 'up' | 'down';

/**
 * Applies (or reverts) the schema migrations on `databaseUrl`. Each run takes node-pg-migrate's
 * advisory lock, so several replicas starting together migrate once.
 */
export async function migrate(
  databaseUrl: string,
  direction: MigrationDirection = 'up',
  count = Number.POSITIVE_INFINITY,
): Promise<void> {
  // node-pg-migrate is ESM-only; this package compiles to CommonJS, so load it dynamically.
  const { runner } = await import('node-pg-migrate');
  await runner({
    databaseUrl,
    dir: MIGRATIONS_DIR,
    direction,
    count,
    migrationsTable: MIGRATIONS_TABLE,
    checkOrder: true,
    singleTransaction: true,
    log: () => undefined,
  });
}
