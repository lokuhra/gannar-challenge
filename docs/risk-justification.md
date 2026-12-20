# Why each risk number is what it is

Companion of [spec 002](../specs/002-risk-model.md) (rule set v1). Task T117.

**All data here is simulated.** We have no real betting data. The traffic comes from our own seeded simulator ([`apps/simulator/src/plan.ts`](../apps/simulator/src/plan.ts)), so these rates say how the rules behave on players we invented. They are not evidence of how real players behave. The thresholds are starting values that an operator changes at runtime (spec 002, "Runtime editing").

**How the numbers were produced.** [`apps/api/bench/risk-analysis.ts`](../apps/api/bench/risk-analysis.ts) runs the real counters, signals, score and level code on many seeds, with no database. It restates in TypeScript the hard limits that SQL enforces, and first checks that restatement against the run through the real database ([signal hits](risk-signal-hits.md), seed 7): rejections and players at MEDIUM or more match on all six profiles, or the script stops. Saved output: [`T117-risk-analysis`](test-evidence/20261219T2120-T117-risk-analysis-pass.txt).

```
scripts\pnpm.cmd --filter contracts build && scripts\pnpm.cmd --filter api exec tsx bench/risk-analysis.ts
```

Profiles treated as legitimate: `casual`, `high_roller`. Profiles the signals should catch: `sharp`, `bot`, `prober`, `chaser`.

## 1. How much the house can lose

| Level | Max stake (live) | Max payout | Open net of one player | Net liability of one event | Bets per 10 s |
|---|---|---:|---:|---:|---:|
| LOW | 500 (250) | 50,000 | 100,000 | 2,000,000 | 20 |
| MEDIUM | 250 (125) | 25,000 | 50,000 | 1,000,000 | 10 |
| HIGH | 100 (50) | 10,000 | 20,000 | 400,000 | 4 |
| BLOCKED | 0 | 0 | 0 | 0 | 0 |

(USD. The event column is the cap applied to a bet of a player at that level; the counter is shared by everyone, so no event ever passes 2,000,000.)

| Scope | Worst case | Why |
|---|---|---|
| One bet | 49,999.90 (LOW) | Payout cap minus the minimum stake |
| One player on one event | 100,000 (LOW) | Open exposure cap; one leg per event and bet |
| One event, all players | 2,000,000 | Event liability, strict to the cent (spec 002 CA-3) |
| All events of a day | 2,000,000 x events settled: 20,000,000 for 10, 960,000,000 for the demo schedule's 480 | Each event has one result |
| What one player loses in a UTC day | 25,000 (LOW), 12,500 (MEDIUM), 5,000 (HIGH) | Daily net loss limit (T135, section 1.1) |
| What the house loses to one player in a day | **No direct limit** | See below |

**There is no daily limit on what one player can win.** Settling a bet frees exposure, so only velocity bounds how often a player can start again. The arithmetic ceiling (every bet at the payout cap, every one won, 24 hours without pause) is 8.6 billion at LOW, 2.2 billion at MEDIUM and 346 million at HIGH. It needs funds, odds on offer and perfect luck, but the rules do not forbid it; in practice the event caps above are what bound a day. Two related facts:

- `SHARP_PROFIT` needs 20 settled bets. A player who wins the first 19 at the payout cap (50.00 stake, odds 1000) takes 949,050 before the signal can fire.
- `SHARP_PROFIT` alone gives at most 40 points, so a consistent winner stays at MEDIUM and keeps betting at half limits. Going further needs a second signal or an operator override.

### 1.1 Daily net loss limit: why 25,000

Net loss = stakes charged today and on hold, minus payouts received today (spec 002). It protects the player, and it bounds what a stolen account or a chasing streak can take in a day. Highest net loss one player reaches in a session, 50 seeds, default rules and **unlimited funds** ([`T135-daily-loss-numbers`](test-evidence/20261220T1119-T135-daily-loss-numbers-pass.txt), `bench/risk-analysis.ts --daily-loss`), median / 99th percentile / maximum:

| Profile | 15 min | 60 min | 180 min |
|---|---|---|---|
| casual | 143 / 341 / 393 | 360 / 815 / 901 | 818 / 1,962 / 2,356 |
| high_roller | 1,845 / 4,534 / 5,547 | 3,878 / 8,969 / 12,893 | 7,068 / 14,041 / 14,203 |
| sharp | 103 / 464 / 473 | 98 / 411 / 576 | 104 / 446 / 533 |
| bot | 22 / 52 / 72 | 22 / 52 / 65 | 22 / 50 / 115 |
| prober | 2,442 / 9,245 / 9,857 | 2,458 / 15,099 / 17,359 | 2,448 / 15,162 / 19,162 |
| chaser | 771 / 5,084 / 6,821 | 2,322 / 11,007 / 13,337 | 4,961 / 19,976 / 28,653 |

- **25,000** is 1.8 times the worst high roller over three hours, 50 lost bets at the maximum stake and a quarter of the open-exposure cap. Among these sessions only the tail of the chaser passes it.
- **Lower (10,000)** would stop some high rollers within an hour and most of their long sessions near the end. **Higher (50,000 and up)** would not be reached by any simulated player.
- The load scripts, the reviewers' traffic script and the demo simulator do not reach it: their players hold 1,000 or less, except the k6 players, who stake at most about 750 each in a five-minute run.
- It is a default for simulated players, not a recommendation for real ones: a house would set it per market and let each player lower their own.

## 2. Hard limits

"Cost" is the share of simulated bets of the legitimate profiles that exceed the value (50 seeds).

| Limit | Protects against | Cost to a legitimate player | If higher | If lower |
|---|---|---|---|---|
| Min stake 0.10 | Dust bets and free probing | None (smallest casual stake is 2.00) | Shuts out micro-bets | More rows per unit of money; velocity still bounds them |
| Max stake 500, live 250 | A large single position; live prices move, so half | Casual 0%. High roller: 50% of bets above 250, so half of their **live** bets in the upper range are refused | More money on a price that may be stale | At 100, every high-roller bet is refused |
| Max payout 50,000 | One bet's liability (long odds) | Casual 0%. High roller 2.4% above it | Single-bet worst case grows one for one | At 25,000, 27.1% of high-roller bets; at 10,000, 55.7% |
| Player open net 100,000 | One account winning a lot at once (two maximum payouts) | Not reached by either profile in the seed-7 run | Worst case per player grows one for one | A second large open bet is refused |
| Event net liability 2,000,000 | Correlated loss on one match (20 players at their full exposure) | Not reached in the seed-7 run | Worst case per event grows one for one | Popular matches close early for everyone |
| Velocity 20 per 10 s | Bots and floods; also bounds the level lag (D121) | None: casual bets are never refused | Larger burst at the old level | At 4 or less, quick manual betting is refused |
| Max selections 10 | Accumulators with a huge tail | None (simulator uses 3 at most) | Payouts depend on rarer events | Restricts ordinary accumulators |
| Odds 1.01 to 1000 | Broken price data | None | A bad price of 10,000 is accepted | Real long shots are refused |

## 3. Signals: thresholds and points

Points are chosen so that **no single signal reaches HIGH (50) or BLOCKED (75)**. Alone, only `SHARP_PROFIT` (25 or 40), `BURST_CADENCE` at 20 bets (30) and `STAKE_SPIKE` at 10x (35) reach MEDIUM; the rest (10 to 20 points) only count together with another. The quickest way to BLOCKED is two strong signals (40 + 35).

The "if" columns are the share of players reaching MEDIUM or more with one value changed (100 seeds, 15 minutes; defaults: casual 20%, high roller 89%, sharp 86%, bot 100%, prober 66%, chaser 66%).

| Signal (default) | Protects against | If lower | If higher |
|---|---|---|---|
| `STAKE_SPIKE` 5x / 10x of the player's average, 20 / 35 points, 5 bets of history | Chasing losses, account takeover | 3x/6x: chaser 100% | 8x/15x: chaser 34% |
| `SHARP_PROFIT` profit ratio 0.5 / 1.0 over the last 50, 20 settled, 25 / 40 points | Informed or arbitrage players | Ratio 0.25: casual 28%, sharp 93%. Sample 10: casual 30%, sharp 95% | Ratio 1.0: casual 11%, sharp 52%. Sample 30: casual 5%, sharp 30% (at 15 minutes) |
| `LIVE_HEAVY` 0.8 of the last 50, 10 points | Latency arbitrage | 0.5: high roller at HIGH 8% to 69% | 0.95: bot at HIGH 92% to 78% |
| `BURST_CADENCE` 10 / 20 in 10 s, 15 / 30 points | Automation | 5/10: bot at HIGH 92% to 100% | 15/30: bot at HIGH 85% |
| `LIMIT_PROBING` 3 refusals in 5 min, 20 points | Searching for the cap | 2: high roller 94% | 6: prober 53%, high roller 37% |
| `LONGSHOT_ACCA` half of the last 50 at combined odds 50+, 10 points | Exposure piled on tail payouts | 0.25: high roller 94% | 0.75: high roller 42% |
| `HIGH_REJECT_RATIO` half of the last 20 refused, 10 points | Persistent limit pushing | 0.3: prober 96% | 0.7: prober 13% |

Two changes would catch more on this traffic without moving either legitimate profile: `STAKE_SPIKE` at 25 points (chaser 66% to 100%) and, for `LIMIT_PROBING` at 25 points, prober 66% to 99% (high roller does move, 89% to 96%). We did not adopt them: it would be fitting the rules to players we wrote ourselves. An operator can publish either without a deploy.

## 4. Levels, multipliers and cool-down

| Value | Number behind it | If changed |
|---|---|---|
| MEDIUM from 25 | One `SHARP_PROFIT` tier is enough to halve a consistent winner | From 20: prober 99% and chaser 100%, high roller 96%. From 35: casual 11% but sharp only 52% and prober 4% |
| HIGH from 50 | Needs two signals | From 40: casual at HIGH 0% to 11%, sharp 0% to 52%, high roller 8% to 74% |
| BLOCKED from 75 | Needs two strong signals; stops all betting, so it is the hardest to reach | Lower blocks more accounts (not measured) |
| Multipliers 1 / 0.5 / 0.2 | Halve on suspicion, keep a fifth when two signals agree | Loss bounds in section 1 scale one for one with them |
| Cool-down 15 min | A player cannot drop a level by pausing a moment (spec 002 CA-5) | Longer keeps false positives limited longer; shorter lets a prober retry sooner |

## 5. Detection and false positives

Defaults, 200 seeds, 1,200 players per profile, 15 simulated minutes.

| Profile | MEDIUM or more (95% interval) | HIGH or more | BLOCKED | Bets refused because of the level |
|---|---|---:|---:|---:|
| casual (legitimate) | **19.2%** (17.0 to 21.5) | 0% | 0% | **0.0%** |
| high_roller (legitimate) | **87.3%** (85.3 to 89.1) | 9.3% | 0.4% | **22.7%** |
| sharp | 84.4% (82.3 to 86.4) | 0% | 0% | 0.0% |
| bot | 99.9% (99.5 to 100) | 92.1% | 65.3% | 49.4% |
| prober | 65.2% (62.4 to 67.8) | 0.8% | 0% | 19.6% |
| chaser | 68.4% (65.7 to 71.0) | 7.8% | 1.1% | 7.9% |

Over 60 minutes (50 seeds) almost every profile meant to be caught reaches MEDIUM (sharp, bot 100%, prober 99%, chaser 84%), and so do **48% of casual** and 99% of high rollers. "Reaches" means at any moment of the session, so the share grows with its length.

**The high roller is the expensive false positive.** They play their normal stakes (100 to 400), hit the live cap of 250, which counts as `LIMIT_PROBING`, and play long accumulators (`LONGSHOT_ACCA`). At MEDIUM their cap is 250 (125 live), so more of their bets are refused. This is the model treating repeated cap hits as risk; a house that wants such players would raise their limits by override or raise the `LIMIT_PROBING` count.

## 6. The casual player: a real false positive, kept on purpose (D165)

The earlier report said 1 of 6 casual players reaches MEDIUM. Over many seeds it is **19% in 15 minutes and higher in longer sessions**. The cause is only `SHARP_PROFIT`: casual traffic includes long shots, and one lucky win lifts the profit ratio of a few dozen bets above 0.5.

Variants, casual / sharp share at MEDIUM or more (30 seeds, only these two profiles):

| `SHARP_PROFIT` | 15 min | 60 min | 180 min |
|---|---|---|---|
| Defaults (ratio 0.5, 20 settled) | 26% / 98% | 64% / 100% | 92% / 100% |
| 30 settled | 18% / 97% | 61% / 100% | 91% / 100% |
| 50 settled | 7% / 47% | 57% / 100% | 90% / 100% |
| Ratio 0.75 / 1.5 | 18% / 87% | 56% / 100% | 83% / 100% |
| Ratio 1.0 / 2.0 | 12% / 71% | 38% / 98% | 65% / 100% |

(These shares differ from section 5 because the seeds play a different mix.)

**Decision: keep the defaults.**

- It costs the casual player nothing: MEDIUM allows 250 per bet and 10 bets per 10 s, and casual stakes are 2 to 20. **0.0% of casual bets are refused because of the level.**
- No setting of this signal fixes it. A higher sample or ratio only delays it, or gives up early detection of the sharp player.
- What remains is a label in the back office, which falls back after the cool-down once the ratio drops, and an operator can override it.

**Reviewed again with the daily loss limit (T135):** no change to either false positive. The casual one is still a label that refuses nothing. For the high roller, the only values that lower their hit rate also give up detection (`LIMIT_PROBING` at 6 refusals: high roller 89% to 37%, prober 66% to 53%), and raising their room is a per-player override. No hard limit was loosened.

The proper fix is a different statistic: profit measured against what the odds predict (a z-score), so that one long shot does not count like a long run of wins. It needs the odds of each settled bet in the counters and its own tests. It is not built.

## Limits of this analysis

- Invented players: rates reflect the simulator's assumptions (win probability = edge / odds).
- The loss figures of section 1 are arithmetic from the rules, not a forecast of expected loss. Expected loss needs a real edge distribution, which we do not have.
- The level lag of D121 is not modelled: in the script every update applies before the next bet.
- `BLOCKED` shares were measured for the defaults only.
