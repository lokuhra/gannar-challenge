// Micro-benchmark of the live pricing (T47c): what a catalogue list costs per viewer, with the cache
// cold and warm, and how the work grows with the number of players. Run:
//   node scripts/evidence.ts T47c bench-live -- "scripts\pnpm.cmd --filter api exec tsx bench/live-pricing.ts"
import { CATALOGUE_IDS } from 'contracts';
import {
  generateCatalogue,
  generateMatch,
  liveSimulationsRun,
  resetLiveCache,
} from '../src/demo/match-generator';

const RESULT_KEY = 'benchmark-seed-0123456789abcdef';
const NOW = new Date('2026-12-18T20:30:00.000Z');
const ms = (since: number): string => (performance.now() - since).toFixed(1);

function report(label: string, players: readonly string[], at: Date): void {
  resetLiveCache();
  const cold = performance.now();
  for (const player of players) generateCatalogue(at, RESULT_KEY, player);
  const coldMs = ms(cold);
  const sims = liveSimulationsRun();
  const warm = performance.now();
  for (const player of players) generateCatalogue(at, RESULT_KEY, player);
  console.log(
    `${label}: ${String(players.length)} players, cold ${coldMs} ms (${String(sims)} simulations), warm ${ms(warm)} ms`,
  );
}

const players = (count: number): string[] =>
  Array.from({ length: count }, (_, index) => `bench-${String(index)}`);

console.log(
  `live matches in the catalogue now: ${String(CATALOGUE_IDS.filter((id) => generateMatch(id, NOW, RESULT_KEY).live !== undefined).length)}`,
);
const early = new Date(NOW.getTime() - (NOW.getTime() % 5_400_000) + 120_000);
for (const count of [1, 5, 20, 100]) report('minute ~2', players(count), early);
for (const count of [1, 5, 20, 100])
  report('minute ~40', players(count), new Date(early.getTime() + 38 * 60_000));
