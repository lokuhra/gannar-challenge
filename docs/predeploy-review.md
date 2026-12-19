# Pre-deploy review (T122): production 4dac5b4 against main b270039

**Verdict: GO.** No path found to a duplicated charge, a negative balance or a broken risk limit. No finding blocks the deploy. Deploy with `deploy.sh` only, and do not roll the code back once migration `1766016005000` is applied.

## Method

Read of `git diff 4dac5b4..main`: the migration, schedule, goal model and pricing, demo controller, BFF handlers, health probe, validation pipe, `deploy.sh`. Two checks were run:

- `infra/prod/bosgame/deploy.test.sh`: 0 failed checks. Run on the host with its fake `docker`, `rsync`, `openssl` and `curl`, not in the container its header asks for.
- Pre-match prices of the 240 catalogue ids and 3000 minted ids (throwaway script, removed): no selection with `probability x odds > 1`. The worst is 0.99985 (`LM-232`, over 0.5 goals at 1.01).

Not run: benchmarks, k6, crash tests, web e2e, the full workspace check (no code changed). Test files were not re-run or reviewed line by line, and the visual web changes were only skimmed.

## Checked and found sound

- **Bets placed before the deploy.** `prelive_bets` marks every bet with a demo leg, so it keeps its old instance and the old goal model, both in the results endpoint and in `closed_events`. `prefixture_bets` still wins for older ones. Old closed rows use instance numbers that no new fixture reaches. Corner and card rates and the draw order are unchanged, so old timelines are reproduced.
- **SQL and TypeScript twins** (instance, match minute, demo id pattern) agree on the constants of the 12-hour schedule.
- **During the deploy.** The three old api replicas stop (30 s grace) before the migration, so no reserve can be committed after the marking, and old and new api never run together. A retry with the same key after the deploy is a new decision only if the first attempt never committed.
- **Old tabs.** Old catalogue ids all still exist; old tickets settle through the marked path.
- **Outcomes.** Timelines stay per player and per instance under the secret. Live prices keep the 0.97 cut and the upper-bound estimate.
- **deploy.sh.** A failed migration restarts the old containers; a failure after a new migration, or an unreadable list, leaves them stopped.

## Findings (fixes for the supervisor)

| # | Severity | Finding | Fix |
|---|---|---|---|
| F1 | Low (partly older than this range) | A slip in a tab left open can place on **another fixture** than the one it names. Pre-match odds depend only on the match id, so they are equal in every instance; corner and card odds are also equal across this deploy. The price guard accepts them, while home and away may have swapped (`fixtureOf`, instance parity), so "home" is now the other club. The slip still shows the old `eventName`. Money and limits stay correct. It needs a tab open across the deploy or across a rollover, which is now every 12 h instead of 3 days. | Keep `startsAt` with each pick; drop the pick (or ask again) when the loaded match has another kickoff. |
| F2 | Low | The public list got slower: ten matches in play instead of one. Measured with one viewer through the production edge: p50 33 ms, p95 309 ms, max 620 ms, 570 KiB (34 KiB gzipped) (`*-T108-list-latency-pass.txt`). There is no matching "before" figure here, and it was not re-measured after the T113 pricing speed-up. | Measure once after the deploy and update the number in D161. |
| F3 | Low | The rollback ban across migrations is only written down. `checkOrder` probably does not stop an older commit, whose migration list is a prefix of the applied one (not verified), so redeploying it would run old code on the new schema. | In `deploy.sh`, before stopping the api, fail if `pgmigrations` holds a name that the tree does not have. |
| F4 | Info | The runbook (step 5) says web and proxy stay up. That holds during the migration; `up` then removes every changed container, web included, before starting the new ones, so expect a short full outage. | Correct the sentence. |

## Known and accepted (no action)

- Event liability is per event id: an unsettled demo bet counts against the same id's next fixture, now 12 h later (D161). It errs on the side of refusing bets.
- With many player ids, a holder of the provider key can use up the live pricing budget; live markets then show as closed (no price, no bet) (D161).

## After the deploy

1. `/health` shows the new commit; `pgmigrations` ends in `1766016005000_live-schedule`.
2. Settle one bet that was open before the deploy and place and settle one new live bet.
3. Reconcile: no negative balance, ledger equal to balances, liability equal to open bets.
