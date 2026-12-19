# Signal hits per simulator profile

Self-check item 7 ([`self-check.md`](self-check.md)). Which of the seven signals of [spec 002](../specs/002-risk-model.md) each simulator profile triggers, and how often the profile ends up at each level.

**How it was measured.** [`profile-hit-table.test.ts`](../apps/api/test/risk/profile-hit-table.test.ts) builds the simulator's own seeded plan (`apps/simulator/src/plan.ts`, seed 7, 6 players per profile, 15 simulated minutes, 1,800 bets) and plays every reserve and settle through the real reserve, settle and risk code on a test PostgreSQL, with a manual clock (no HTTP, no stack). After each step it reads the stored score and signals of the player. The velocity cap is lifted (as in `signals.test.ts`) so the signals alone judge the traffic; every other hard limit stays on, which is why some bets are rejected. Saved run: [`T45-signal-hits-per-profile`](test-evidence/20261219T0322-T45-signal-hits-per-profile-pass.txt) (the run is deterministic: two runs gave the same table).

Cells are **players of the profile that scored above 0 on the signal, or reached the level, at least once** (out of 6).

| Profile | Bets | Rejected | STAKE_SPIKE | SHARP_PROFIT | LIVE_HEAVY | BURST_CADENCE | LIMIT_PROBING | LONGSHOT_ACCA | HIGH_REJECT_RATIO | MEDIUM+ | HIGH+ | BLOCKED |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| casual | 167 | 0 | 0/6 | 1/6 | 0/6 | 0/6 | 0/6 | 0/6 | 0/6 | 1/6 | 0/6 | 0/6 |
| high_roller | 140 | 56 | 0/6 | 0/6 | 0/6 | 0/6 | 6/6 | 5/6 | 3/6 | 4/6 | 0/6 | 0/6 |
| sharp | 165 | 0 | 0/6 | 6/6 | 0/6 | 0/6 | 0/6 | 0/6 | 0/6 | 6/6 | 0/6 | 0/6 |
| bot | 1018 | 0 | 0/6 | 6/6 | 6/6 | 6/6 | 0/6 | 0/6 | 0/6 | 6/6 | 6/6 | 0/6 |
| prober | 166 | 92 | 0/6 | 1/6 | 0/6 | 0/6 | 6/6 | 0/6 | 3/6 | 4/6 | 1/6 | 0/6 |
| chaser | 144 | 22 | 6/6 | 2/6 | 0/6 | 0/6 | 5/6 | 0/6 | 0/6 | 5/6 | 1/6 | 0/6 |

Rejections by reason: high_roller `STAKE_ABOVE_MAX` 56, `PAYOUT_ABOVE_MAX` 12; prober `STAKE_ABOVE_MAX` 91, `PAYOUT_ABOVE_MAX` 7, `PLAYER_EXPOSURE_LIMIT` 2; chaser `STAKE_ABOVE_MAX` 22; casual, sharp and bot none.

**Later, over many seeds (T117):** [`risk-justification.md`](risk-justification.md) gives the rates with intervals. The casual share is 19% over 15 simulated minutes, not 1 in 6 of one seed, and grows with the session.

## What it shows

- **Each profile hits the signal built for it:** sharp `SHARP_PROFIT` 6/6, bot `BURST_CADENCE`, `LIVE_HEAVY` and `SHARP_PROFIT` 6/6 (HIGH on 6/6, D154), prober `LIMIT_PROBING` 6/6 (and `HIGH_REJECT_RATIO` 3/6), chaser `STAKE_SPIKE` 6/6, high roller `LIMIT_PROBING` 6/6 and `LONGSHOT_ACCA` 5/6 (D153).
- **No profile is BLOCKED**, and only the bot (6/6) reaches HIGH in numbers; prober and chaser 1/6 each. Hard limits did the rest of the work (prober: 92 of 166 bets refused by the stake and payout caps).

## What it does not show well (read before relying on the thresholds)

1. **Casual false positives: 1 of 6 casual players reaches MEDIUM** (through `SHARP_PROFIT`, none HIGH; was 3 of 6 before D153). Simulator results now follow the odds (win probability = edge / combined odds), so the casual traffic is no longer profitable by construction. The remaining one is luck: a true variance false positive that cannot be removed without weakening the sharp rule. MEDIUM halves limits and never blocks. Not verified against real betting data, which we do not have.
2. **`LONGSHOT_ACCA` now fires** (5/6 high rollers, who play three-leg accumulators of long shots, D153); before, 0/36. Still tuned only against our own simulator.
3. **`STAKE_SPIKE` and `HIGH_REJECT_RATIO` fire on one profile each** (chaser, prober); that is what they were made for, but it also means they are tuned only against our own simulator.
4. **One seed, 6 players per profile, 15 minutes, velocity cap off.** It is a table of hits, not a false-positive rate with a confidence interval, and it does not state the loss the caps allow (self-check item 7 asked for that too; it is not done).

Reproduce: `scripts\pnpm.cmd --filter api exec vitest run test/risk/profile-hit-table.test.ts` (needs the dev PostgreSQL only).
