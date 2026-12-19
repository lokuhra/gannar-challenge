// Reviewer traffic against the provider API (T93). Host Node 24, no dependencies:
//
//   PROVIDER_KEY=... node scripts/review-traffic.ts --url https://host [--only retries,burst]
//
// Creates its own players and checks every balance to the cent. Exit 0 all passed, 1 a check failed,
// 2 bad command line, 3 nothing failed but a result could not be read.
import { parseOptions, USAGE } from './review-traffic/options.ts';
import { runReview } from './review-traffic/run.ts';
import type { ReviewOptions } from './review-traffic/types.ts';

function options(): ReviewOptions {
  try {
    return parseOptions(process.argv.slice(2), process.env);
  } catch (error) {
    console.error(`${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`);
    process.exit(2);
  }
}

const report = await runReview(options());
process.exitCode = report.exitCode;
