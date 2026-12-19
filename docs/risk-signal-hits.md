# Signal hits per simulator profile

Self-check item 7 ([`self-check.md`](self-check.md)). Which of the seven signals of [spec 002](../specs/002-risk-model.md) each simulator profile triggers, and how often the profile ends up at each level.

**How it was measured.** [`profile-hit-table.test.ts`](../apps/api/test/risk/profile-hit-table.test.ts) builds the simulator's own seeded plan (`apps/simulator/src/plan.ts`, seed 7, 6 players per profile, 15 simulated minutes, 1,800 bets) and plays every reserve and settle through the real reserve, settle and risk code on a test PostgreSQL, with a manual clock (no HTTP, no stack). After each step it reads the stored score and signals of the player. The velocity cap is lifted (as in `signals.test.ts`) so the signals alone judge the traffic; every other hard limit stays on, which is why some bets are rejected. Saved run: [`T45-signal-hits-per-profile`](test-evidence/20261219T0322-T45-signal-hits-per-profile-pass.txt) (the run is deterministic: two runs gave the same table).

Cells are **players of the profile that scored above 0 on the signal, or reached the level, at least once** (out of 6).

| Profile | Bets | Rejected | STAKE_SPIKE | SHARP_PROFIT | LIVE_HEAVY | BURST_CADENCE | LIMIT_PROBING | LONGSHOT_ACCA | HIGH_REJECT_RATIO | MEDIUM+ | HIGH+ | BLOCKED |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| casual | 167 | 0 | 0/6 | 3/6 | 0/6 | 0/6 | 0/6 | 0/6 | 0/6 | 3/6 | 0/6 | 0/6 |
| high_roller | 140 | 37 | 0/6 | 2/6 | 1/6 | 0/6 | 5/6 | 0/6 | 0/6 | 2/6 | 2/6 | 0/6 |
| sharp | 165 | 0 | 0/6 | 6/6 | 0/6 | 0/6 | 0/6 | 0/6 | 0/6 | 6/6 | 0/6 | 0/6 |
| bot | 1018 | 0 | 0/6 | 6/6 | 6/6 | 6/6 | 0/6 | 0/6 | 0/6 | 6/6 | 4/6 | 0/6 |
| prober | 166 | 133 | 0/6 | 0/6 | 0/6 | 0/6 | 6/6 | 0/6 | 5/6 | 5/6 | 0/6 | 0/6 |
| chaser | 144 | 5 | 6/6 | 4/6 | 0/6 | 0/6 | 0/6 | 0/6 | 0/6 | 5/6 | 2/6 | 0/6 |

Rejections by reason: high_roller `STAKE_ABOVE_MAX` 37, `PAYOUT_ABOVE_MAX` 4, `PLAYER_EXPOSURE_LIMIT` 1; prober `STAKE_ABOVE_MAX` 130, `PAYOUT_ABOVE_MAX` 13, `PLAYER_EXPOSURE_LIMIT` 6; chaser `STAKE_ABOVE_MAX` 5; casual, sharp and bot none.

## What it shows

- **Each profile hits the signal built for it:** sharp `SHARP_PROFIT` 6/6, bot `BURST_CADENCE` and `LIVE_HEAVY` 6/6, prober `LIMIT_PROBING` 6/6 (and `HIGH_REJECT_RATIO` 5/6), chaser `STAKE_SPIKE` 6/6, high roller `LIMIT_PROBING` 5/6 through its payout and stake rejections.
- **No profile is BLOCKED**, and only bot (4/6), high roller (2/6) and chaser (2/6) reach HIGH. Hard limits did the rest of the work (prober: 133 of 166 bets refused by the stake and payout caps).

## What it does not show well (read before relying on the thresholds)

1. **Casual false positives: 3 of 6 casual players reach MEDIUM**, all through `SHARP_PROFIT` (none reach HIGH). MEDIUM halves their limits; it never blocks. This is a real figure of the current thresholds on this traffic, not a rounding issue. The likely cause is the simulator, not only the rule: outcomes are drawn at a fixed win rate independent of the odds, and the odds are drawn between 1.30 and 6.00 (casual also takes 15% longshots at 8 to 30), so a 35% win rate at those odds is profitable and a lucky casual looks like a sharp. The same reason explains `SHARP_PROFIT` on bot (6/6), chaser (4/6) and high roller (2/6). It has not been verified against real betting data, which we do not have.
2. **`LONGSHOT_ACCA` fired for nobody (0/36).** Its threshold needs half of the last 50 bets to be combined odds of 50 or more; no simulator profile produces that. It is covered only by the hand-built cases of `signals.test.ts`, so there is no evidence of how it behaves on traffic.
3. **`STAKE_SPIKE` and `HIGH_REJECT_RATIO` fire on one profile each** (chaser, prober); that is what they were made for, but it also means they are tuned only against our own simulator.
4. **One seed, 6 players per profile, 15 minutes, velocity cap off.** It is a table of hits, not a false-positive rate with a confidence interval, and it does not state the loss the caps allow (self-check item 7 asked for that too; it is not done).

Reproduce: `scripts\pnpm.cmd --filter api exec vitest run test/risk/profile-hit-table.test.ts` (needs the dev PostgreSQL only).
