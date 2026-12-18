import { Pool } from 'pg';
import { migrate } from './migrate';
import { seedOperators } from './seed-operators';

/**
 * `tsx db/cli.ts migrate` applies pending migrations; `tsx db/cli.ts seed-operators` upserts the
 * back-office accounts from OPERATOR_*_PASSWORD_HASH. Both read DATABASE_URL.
 */
async function main(command: string | undefined): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  if (command === 'migrate') {
    await migrate(databaseUrl);
    return;
  }
  if (command === 'seed-operators') {
    const pool = new Pool({ connectionString: databaseUrl, max: 1 });
    try {
      await seedOperators(pool, process.env);
    } finally {
      await pool.end();
    }
    return;
  }
  throw new Error('usage: cli.ts migrate | seed-operators');
}

main(process.argv[2]).catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
