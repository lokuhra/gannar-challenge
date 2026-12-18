command:   scripts\pnpm.cmd install --frozen-lockfile && scripts\pnpm.cmd -r typecheck && scripts\pnpm.cmd -r lint && scripts\pnpm.cmd -r test
timestamp: 2026-12-18T17:58:30.858Z
commit:    65c13f6
exit code: 0
------------------------------------------------------------
Scope: all 8 workspace projects
Lockfile is up to date, resolution step is skipped
Already up to date

Done in 1.8s using pnpm v10.6.4
Scope: all 8 workspace projects
. typecheck$ tsc --noEmit -p tsconfig.json
packages/contracts typecheck$ tsc --noEmit -p tsconfig.json
packages/ui typecheck$ tsc --noEmit -p tsconfig.json
loadtest/k6 typecheck$ tsc --noEmit -p tsconfig.json
loadtest/k6 typecheck: Done
. typecheck: Done
packages/contracts typecheck: Done
packages/ui typecheck: Done
apps/simulator typecheck$ tsc --noEmit -p tsconfig.json
apps/api typecheck$ tsc --noEmit -p tsconfig.json
packages/i18n typecheck$ tsc --noEmit -p tsconfig.json
apps/simulator typecheck: Done
packages/i18n typecheck: Done
apps/api typecheck: Done
apps/web typecheck$ tsc --noEmit -p tsconfig.json
apps/web typecheck: Done
Scope: all 8 workspace projects
. lint$ eslint . --max-warnings 0 && prettier --check .
packages/contracts lint$ eslint . --max-warnings 0
packages/ui lint$ eslint . --max-warnings 0
loadtest/k6 lint$ eslint . --max-warnings 0
loadtest/k6 lint: Done
packages/contracts lint: Done
packages/ui lint: Done
. lint: Checking formatting...
. lint: All matched files use Prettier code style!
. lint: Done
packages/i18n lint$ eslint . --max-warnings 0
apps/simulator lint$ eslint . --max-warnings 0
packages/i18n lint: Done
apps/simulator lint: Done
apps/web lint$ eslint . --max-warnings 0
apps/web lint: Done
Scope: all 8 workspace projects
. test$ vitest run --project repo
packages/contracts test$ vitest run
packages/ui test$ vitest run
loadtest/k6 test$ vitest run
loadtest/k6 test: [1m[30m[46m RUN [49m[39m[22m [36mv5.1.2 [39m[90m/work/loadtest/k6[39m
packages/contracts test: [1m[30m[46m RUN [49m[39m[22m [36mv5.1.2 [39m[90m/work/packages/contracts[39m
packages/ui test: [1m[30m[46m RUN [49m[39m[22m [36mv5.1.2 [39m[90m/work/packages/ui[39m
loadtest/k6 test:  [32m✓[39m [30m[46m loadtest-k6 [49m[39m test/settle-plan.test.ts [2m([22m[2m6 tests[22m[2m)[22m[32m 8[2mms[22m[39m
loadtest/k6 test:  [32m✓[39m [30m[46m loadtest-k6 [49m[39m test/report.test.ts [2m([22m[2m8 tests[22m[2m)[22m[32m 10[2mms[22m[39m
loadtest/k6 test: [2m Test Files [22m [1m[32m2 passed[39m[22m[90m (2)[39m
loadtest/k6 test: [2m      Tests [22m [1m[32m14 passed[39m[22m[90m (14)[39m
loadtest/k6 test: [2m   Start at [22m 17:57:45
loadtest/k6 test: [2m   Duration [22m 310ms[2m (import 48%, transform 35%, tests 10%, worker 8%)[22m
loadtest/k6 test: Done
packages/contracts test:  [32m✓[39m [30m[46m contracts [49m[39m test/money.test.ts [2m([22m[2m15 tests[22m[2m)[22m[32m 69[2mms[22m[39m
packages/contracts test:  [32m✓[39m [30m[46m contracts [49m[39m test/enum-parity.test.ts [2m([22m[2m3 tests[22m[2m)[22m[32m 18[2mms[22m[39m
packages/contracts test:  [32m✓[39m [30m[46m contracts [49m[39m test/schemas.test.ts [2m([22m[2m7 tests[22m[2m)[22m[32m 46[2mms[22m[39m
packages/contracts test: [2m Test Files [22m [1m[32m3 passed[39m[22m[90m (3)[39m
packages/contracts test: [2m      Tests [22m [1m[32m25 passed[39m[22m[90m (25)[39m
packages/contracts test: [2m   Start at [22m 17:57:45
packages/contracts test: [2m   Duration [22m 647ms[2m (import 64%, transform 23%, tests 12%, worker 2%)[22m
packages/contracts test: Done
. test: [1m[30m[46m RUN [49m[39m[22m [36mv5.1.2 [39m[90m/work[39m
. test: (node:22) [MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///work/apps/web/postcss.config.ts?t=1797616666021 is not specified and it doesn't parse as CommonJS.
. test: Reparsing as ES module because module syntax was detected. This incurs a performance overhead.
. test: To eliminate this warning, add "type": "module" to /work/apps/web/package.json.
. test: (Use `node --trace-warnings ...` to show where the warning was created)
. test:  [32m✓[39m [30m[43m repo [49m[39m loadtest/chaos/timeline.test.ts [2m([22m[2m4 tests[22m[2m)[22m[32m 9[2mms[22m[39m
. test:  [32m✓[39m [30m[43m repo [49m[39m loadtest/chaos/replica-sampler.test.ts [2m([22m[2m3 tests[22m[2m)[22m[32m 9[2mms[22m[39m
. test:  [32m✓[39m [30m[43m repo [49m[39m loadtest/chaos/crash-mid-batch.test.ts [2m([22m[2m7 tests[22m[2m)[22m[32m 92[2mms[22m[39m
. test:  [32m✓[39m [30m[43m repo [49m[39m test/no-javascript-sources.test.ts [2m([22m[2m1 test[22m[2m)[22m[33m 408[2mms[22m[39m
. test:    [32m✓[39m repository hygiene [2m(1)[22m
. test:      [33m[2m✓[22m[39m contains no plain JavaScript source files (T01 criterion)[33m 405[2mms[22m[39m
packages/ui test:  [32m✓[39m [30m[45m ui [49m[39m test/tokens.test.ts [2m([22m[2m4 tests[22m[2m)[22m[32m 293[2mms[22m[39m
packages/ui test:  [32m✓[39m [30m[45m ui [49m[39m test/risk-level-badge.test.tsx [2m([22m[2m5 tests[22m[2m)[22m[32m 86[2mms[22m[39m
packages/ui test:  [32m✓[39m [30m[45m ui [49m[39m test/spinner.test.tsx [2m([22m[2m2 tests[22m[2m)[22m[32m 104[2mms[22m[39m
packages/ui test:  [32m✓[39m [30m[45m ui [49m[39m test/layout.test.tsx [2m([22m[2m3 tests[22m[2m)[22m[32m 149[2mms[22m[39m
packages/ui test:  [32m✓[39m [30m[45m ui [49m[39m test/components.test.tsx [2m([22m[2m11 tests[22m[2m)[22m[32m 201[2mms[22m[39m
packages/ui test:  [32m✓[39m [30m[45m ui [49m[39m test/overlays-and-data.test.tsx [2m([22m[2m5 tests[22m[2m)[22m[32m 291[2mms[22m[39m
packages/ui test: [2m Test Files [22m [1m[32m6 passed[39m[22m[90m (6)[39m
packages/ui test: [2m      Tests [22m [1m[32m30 passed[39m[22m[90m (30)[39m
packages/ui test: [2m   Start at [22m 17:57:45
packages/ui test: [2m   Duration [22m 2.20s[2m (environment 39%, import 25%, setup 14%, transform 11%, tests 10%, worker 1%)[22m
packages/ui test: Done
. test:  [32m✓[39m [30m[43m repo [49m[39m test/utf8-text-files.test.ts [2m([22m[2m1 test[22m[2m)[22m[33m 2472[2mms[22m[39m
. test:    [32m✓[39m repository hygiene [2m(1)[22m
. test:      [33m[2m✓[22m[39m has only valid UTF-8 text files[33m 2470[2mms[22m[39m
. test: [2m Test Files [22m [1m[32m5 passed[39m[22m[90m (5)[39m
. test: [2m      Tests [22m [1m[32m16 passed[39m[22m[90m (16)[39m
. test: [2m   Start at [22m 17:57:45
. test: [2m   Duration [22m 2.84s[2m (tests 82%, transform 10%, import 7%, worker 1%)[22m
. test: Done
apps/api test$ vitest run
apps/simulator test$ vitest run
packages/i18n test$ vitest run
apps/simulator test: [1m[30m[46m RUN [49m[39m[22m [36mv5.1.2 [39m[90m/work/apps/simulator[39m
packages/i18n test: [1m[30m[46m RUN [49m[39m[22m [36mv5.1.2 [39m[90m/work/packages/i18n[39m
apps/api test: [1m[30m[46m RUN [49m[39m[22m [36mv5.1.2 [39m[90m/work/apps/api[39m
packages/i18n test:  [32m✓[39m [30m[42m i18n [49m[39m test/format.test.ts [2m([22m[2m5 tests[22m[2m)[22m[32m 22[2mms[22m[39m
packages/i18n test:  [32m✓[39m [30m[42m i18n [49m[39m test/keys.test.ts [2m([22m[2m29 tests[22m[2m)[22m[32m 43[2mms[22m[39m
packages/i18n test: [2m Test Files [22m [1m[32m2 passed[39m[22m[90m (2)[39m
packages/i18n test: [2m      Tests [22m [1m[32m34 passed[39m[22m[90m (34)[39m
packages/i18n test: [2m   Start at [22m 17:57:49
packages/i18n test: [2m   Duration [22m 518ms[2m (transform 46%, import 39%, tests 13%, worker 2%)[22m
packages/i18n test: Done
apps/simulator test:  [32m✓[39m [30m[43m simulator [49m[39m test/determinism.test.ts [2m([22m[2m11 tests[22m[2m)[22m[32m 94[2mms[22m[39m
apps/simulator test:  [32m✓[39m [30m[43m simulator [49m[39m test/chaos-mode.test.ts [2m([22m[2m4 tests[22m[2m)[22m[32m 160[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/idempotency/ops-replay.test.ts [2m([22m[2m7 tests[22m[2m)[22m[33m 2483[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/concurrency/retry-storm.test.ts [2m([22m[2m2 tests[22m[2m)[22m[33m 5299[2mms[22m[39m
apps/api test:    [32m✓[39m real implementation: retry storm over whole bet lives [2m(1)[22m
apps/api test:      [33m[2m✓[22m[39m spec 003 CA-2/CA-3/CA-4: every request 3x (2 at once, 1 after the answer): one effect per operation key[33m 859[2mms[22m[39m
apps/api test:    [32m✓[39m naive check-then-insert idempotency without a unique operation key (detection) [2m(1)[22m
apps/api test:      [33m[2m✓[22m[39m concurrent copies are processed as new requests and the checks report it[33m 2268[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/http/graceful-shutdown.test.ts [2m([22m[2m1 test[22m[2m)[22m[33m 5560[2mms[22m[39m
apps/api test:    [32m✓[39m spec 005 CA-6: graceful shutdown [2m(1)[22m
apps/api test:      [33m[2m✓[22m[39m answers the request in flight, stops taking new ones, then exits 0[33m 756[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/concurrency/same-player.test.ts [2m([22m[2m4 tests[22m[2m)[22m[33m 5589[2mms[22m[39m
apps/api test:    [32m✓[39m real implementation: 200 concurrent reserves of one player [2m(2)[22m
apps/api test:      [33m[2m✓[22m[39m spec 002 CA-2 / spec 003 CA-2: holds exactly the affordable bets, charges each once, balance never negative[33m 1083[2mms[22m[39m
apps/api test:      [33m[2m✓[22m[39m spec 002 CA-2: the open exposure of one player never passes the cap[33m 533[2mms[22m[39m
apps/api test:    [32m✓[39m naive wallet_reserve without the wallet row lock (detection) [2m(2)[22m
apps/api test:      [33m[2m✓[22m[39m the funds burst over-holds and the checks and reconciliation report it[33m 2019[2mms[22m[39m
apps/api test:      [33m[2m✓[22m[39m the exposure burst passes the cap and the checks and reconciliation report it[33m 747[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/concurrency/multi-event-locks.test.ts [2m([22m[2m2 tests[22m[2m)[22m[33m 6018[2mms[22m[39m
apps/api test:    [32m✓[39m real implementation: multi-event bets crossing the same events [2m(1)[22m
apps/api test:      [33m[2m✓[22m[39m spec 002 CA-3b: 120 bets locking 3 of 4 events in crossing orders never deadlock[33m 627[2mms[22m[39m
apps/api test:    [32m✓[39m naive event locks taken in request order (detection) [2m(1)[22m
apps/api test:      [33m[2m✓[22m[39m crossing bets deadlock and the checks report the 40P01 victims[33m 2746[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/concurrency/event-liability.test.ts [2m([22m[2m4 tests[22m[2m)[22m[33m 6047[2mms[22m[39m
apps/api test:    [32m✓[39m real implementation: concurrent bets on one event against the liability cap [2m(2)[22m
apps/api test:      [33m[2m✓[22m[39m spec 002 CA-3, K = 1: 200 bets never take the event above the cap by even 1 cent, no deadlock[33m 691[2mms[22m[39m
apps/api test:    [32m✓[39m naive event liability without row lock or conditional update (detection) [2m(2)[22m
apps/api test:      [33m[2m✓[22m[39m K = 1: the event ends above the cap and the checks and reconciliation report it[33m 458[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/wallet/reserve-concurrency.test.ts [2m([22m[2m5 tests[22m[2m)[22m[33m 2095[2mms[22m[39m
apps/api test:    [32m✓[39m concurrent reserves of one player [2m(2)[22m
apps/api test:      [33m[2m✓[22m[39m never hold more than the balance: exactly balance / stake are accepted[33m 475[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/backoffice/login-rate-limit.test.ts [2m([22m[2m10 tests[22m[2m)[22m[33m 1935[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/demo/demo.http.test.ts [2m([22m[2m13 tests[22m[2m)[22m[33m 740[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/db/app-role.test.ts [2m([22m[2m18 tests[22m[2m)[22m[33m 1198[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/risk/signals.test.ts [2m([22m[2m28 tests[22m[2m)[22m[33m 1927[2mms[22m[39m
apps/api test:    [32m✓[39m spec 002 CA-4: a casual player stays LOW [2m(1)[22m
apps/api test:      [33m[2m✓[22m[39m 30 bets of normal stakes on mixed markets, some live, mostly lost: LOW throughout[33m 420[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/observability/client-ip.test.ts [2m([22m[2m4 tests[22m[2m)[22m[33m 1230[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/backoffice/overview.test.ts [2m([22m[2m5 tests[22m[2m)[22m[33m 1736[2mms[22m[39m
apps/api test:    [32m✓[39m GET /v1/backoffice/stream (SSE) [2m(1)[22m
apps/api test:      [33m[2m✓[22m[39m sends overview events every second and a decision event per new decision[33m 1024[2mms[22m[39m
apps/simulator test:  [32m✓[39m [30m[43m simulator [49m[39m test/match-end.test.ts [2m([22m[2m2 tests[22m[2m)[22m[33m 8799[2mms[22m[39m
apps/simulator test:    [32m✓[39m match-end mode [2m(2)[22m
apps/simulator test:      [33m[2m✓[22m[39m handles 20,000 results in 60 s (virtual time) and reconciles[33m 8706[2mms[22m[39m
apps/simulator test: [2m Test Files [22m [1m[32m3 passed[39m[22m[90m (3)[39m
apps/simulator test: [2m      Tests [22m [1m[32m17 passed[39m[22m[90m (17)[39m
apps/simulator test: [2m   Start at [22m 17:57:49
apps/simulator test: [2m   Duration [22m 9.44s[2m (tests 86%, transform 9%, import 4%)[22m
apps/simulator test: Done
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/db/decisions-risk.test.ts [2m([22m[2m7 tests[22m[2m)[22m[33m 1145[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/wallet/rejected-keeps-balance.test.ts [2m([22m[2m5 tests[22m[2m)[22m[33m 1067[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/out-of-order/settle-before-debit.test.ts [2m([22m[2m4 tests[22m[2m)[22m[33m 974[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/db/migrations.test.ts [2m([22m[2m3 tests[22m[2m)[22m[33m 1242[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/wallet/operations-concurrency.test.ts [2m([22m[2m4 tests[22m[2m)[22m[33m 1052[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/wallet/expiry.test.ts [2m([22m[2m8 tests[22m[2m)[22m[33m 1217[2mms[22m[39m
apps/api test:    [32m✓[39m spec 003 CA-10: expiry racing with settle and cancel [2m(2)[22m
apps/api test:      [33m[2m✓[22m[39m deadlines inside the race window: every bet is closed exactly once[33m 348[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/db/operations.test.ts [2m([22m[2m9 tests[22m[2m)[22m[33m 688[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/db/operators.test.ts [2m([22m[2m5 tests[22m[2m)[22m[33m 719[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/wallet/decision-explanation.test.ts [2m([22m[2m9 tests[22m[2m)[22m[33m 699[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/out-of-order/dead-lettered-retry.test.ts [2m([22m[2m6 tests[22m[2m)[22m[33m 621[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/rules/override.test.ts [2m([22m[2m6 tests[22m[2m)[22m[33m 586[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/backoffice/access.test.ts [2m([22m[2m33 tests[22m[2m)[22m[33m 1365[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/db/bets-liability.test.ts [2m([22m[2m13 tests[22m[2m)[22m[33m 1221[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/out-of-order/parked-then-rejected.test.ts [2m([22m[2m6 tests[22m[2m)[22m[33m 1248[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/risk/hard-limits.test.ts [2m([22m[2m29 tests[22m[2m)[22m[33m 1096[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/idempotency/reserve-replay.test.ts [2m([22m[2m3 tests[22m[2m)[22m[33m 900[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/observability/body-limits.test.ts [2m([22m[2m4 tests[22m[2m)[22m[33m 1113[2mms[22m[39m
apps/api test:    [32m✓[39m per-route body limits [2m(4)[22m
apps/api test:      [33m[2m✓[22m[39m POST /v1/demo/players accepts the contract maximum of 1,000 players[33m 678[2mms[22m[39m
apps/api test: [32m[Nest] 998  - [39m12/18/2026, 5:58:03 PM [32m    LOG[39m [38;5;3m[RuleSetCache] [39mObject(3) {
apps/api test:   message: [32m'rule set loaded'[39m,
apps/api test:   version: [33m1[39m,
apps/api test:   previous: [1mnull[22m
apps/api test: }
apps/api test: [32m[Nest] 998  - [39m12/18/2026, 5:58:03 PM [32m    LOG[39m [38;5;3m[RuleSetCache] [39mObject(3) {
apps/api test:   message: [32m'rule set loaded'[39m,
apps/api test:   version: [33m1[39m,
apps/api test:   previous: [1mnull[22m
apps/api test: }
apps/api test: [32m[Nest] 998  - [39m12/18/2026, 5:58:03 PM [32m    LOG[39m [38;5;3m[RuleSetCache] [39mObject(3) {
apps/api test:   message: [32m'rule set loaded'[39m,
apps/api test:   version: [33m2[39m,
apps/api test:   previous: [33m1[39m
apps/api test: }
apps/api test: [32m[Nest] 998  - [39m12/18/2026, 5:58:03 PM [32m    LOG[39m [38;5;3m[RuleSetCache] [39mObject(3) {
apps/api test:   message: [32m'rule set loaded'[39m,
apps/api test:   version: [33m2[39m,
apps/api test:   previous: [1mnull[22m
apps/api test: }
apps/api test: [32m[Nest] 998  - [39m12/18/2026, 5:58:03 PM [32m    LOG[39m [38;5;3m[RuleSetCache] [39mObject(3) {
apps/api test:   message: [32m'rule set loaded'[39m,
apps/api test:   version: [33m3[39m,
apps/api test:   previous: [33m2[39m
apps/api test: }
apps/api test: [32m[Nest] 998  - [39m12/18/2026, 5:58:03 PM [32m    LOG[39m [38;5;3m[RuleSetCache] [39mObject(3) {
apps/api test:   message: [32m'rule set loaded'[39m,
apps/api test:   version: [33m3[39m,
apps/api test:   previous: [1mnull[22m
apps/api test: }
apps/api test: [32m[Nest] 998  - [39m12/18/2026, 5:58:03 PM [32m    LOG[39m [38;5;3m[RuleSetCache] [39mObject(3) {
apps/api test:   message: [32m'rule set loaded'[39m,
apps/api test:   version: [33m4[39m,
apps/api test:   previous: [1mnull[22m
apps/api test: }
apps/api test: [33m[Nest] 998  - [39m12/18/2026, 5:58:03 PM [33m   WARN[39m [38;5;3m[RuleSetCache] [39mObject(2) {
apps/api test:   message: [32m'rule set listener lost; polling until it reconnects'[39m,
apps/api test:   error: [32m'error: terminating connection due to administrator command'[39m
apps/api test: }
apps/api test: [32m[Nest] 998  - [39m12/18/2026, 5:58:03 PM [32m    LOG[39m [38;5;3m[RuleSetCache] [39mObject(3) {
apps/api test:   message: [32m'rule set loaded'[39m,
apps/api test:   version: [33m5[39m,
apps/api test:   previous: [33m4[39m
apps/api test: }
apps/api test: [32m[Nest] 998  - [39m12/18/2026, 5:58:03 PM [32m    LOG[39m [38;5;3m[RuleSetCache] [39mObject(3) {
apps/api test:   message: [32m'rule set loaded'[39m,
apps/api test:   version: [33m6[39m,
apps/api test:   previous: [33m5[39m
apps/api test: }
apps/api test: [32m[Nest] 998  - [39m12/18/2026, 5:58:03 PM [32m    LOG[39m [38;5;3m[RuleSetCache] [39mObject(3) {
apps/api test:   message: [32m'rule set loaded'[39m,
apps/api test:   version: [33m6[39m,
apps/api test:   previous: [1mnull[22m
apps/api test: }
apps/api test: [32m[Nest] 998  - [39m12/18/2026, 5:58:03 PM [32m    LOG[39m [38;5;3m[RuleSetCache] [39mObject(3) {
apps/api test:   message: [32m'rule set loaded'[39m,
apps/api test:   version: [33m6[39m,
apps/api test:   previous: [1mnull[22m
apps/api test: }
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/db/ledger.test.ts [2m([22m[2m17 tests[22m[2m)[22m[33m 924[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/backoffice/rules.test.ts [2m([22m[2m9 tests[22m[2m)[22m[33m 1161[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/idempotency/conflict.test.ts [2m([22m[2m9 tests[22m[2m)[22m[33m 774[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/out-of-order/parked.test.ts [2m([22m[2m8 tests[22m[2m)[22m[33m 996[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/wallet/state-machine.test.ts [2m([22m[2m8 tests[22m[2m)[22m[33m 957[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/rules/cache.test.ts [2m([22m[2m8 tests[22m[2m)[22m[33m 1031[2mms[22m[39m
apps/api test:    [32m✓[39m rule set cache (spec 002: in-memory, LISTEN/NOTIFY plus 5 s poll fallback) [2m(5)[22m
apps/api test:      [33m[2m✓[22m[39m does not refresh without NOTIFY before the poll interval[33m 304[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/db/wallets.test.ts [2m([22m[2m7 tests[22m[2m)[22m[33m 1202[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/http/validation-auth.test.ts [2m([22m[2m11 tests[22m[2m)[22m[33m 982[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/observability/load-shedding.test.ts [2m([22m[2m1 test[22m[2m)[22m[33m 994[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/backoffice/decisions.test.ts [2m([22m[2m6 tests[22m[2m)[22m[33m 1066[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/risk/levels.test.ts [2m([22m[2m8 tests[22m[2m)[22m[33m 1266[2mms[22m[39m
apps/api test:    [32m✓[39m spec 002 CA-5: escalation and cool-down through reserve events [2m(3)[22m
apps/api test:      [33m[2m✓[22m[39m a new burst during the cool-down cancels it: the 15 min count again from scratch[33m 320[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/backoffice/auth.test.ts [2m([22m[2m14 tests[22m[2m)[22m[33m 1024[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/demo/demo-reset.test.ts [2m([22m[2m7 tests[22m[2m)[22m[33m 1580[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/wallet/operations-http.test.ts [2m([22m[2m5 tests[22m[2m)[22m[33m 1305[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/wallet/reconciliation.test.ts [2m([22m[2m15 tests[22m[2m)[22m[33m 1238[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/observability/metrics.test.ts [2m([22m[2m5 tests[22m[2m)[22m[33m 1223[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/rules/runtime-rules.test.ts [2m([22m[2m3 tests[22m[2m)[22m[33m 1270[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/backoffice/players.test.ts [2m([22m[2m13 tests[22m[2m)[22m[33m 1334[2mms[22m[39m
apps/api test: [32m[Nest] 1189  - [39m12/18/2026, 5:58:08 PM [32m    LOG[39m [38;5;3m[RuleSetCache] [39mObject(3) {
apps/api test:   message: [32m'rule set loaded'[39m,
apps/api test:   version: [33m1[39m,
apps/api test:   previous: [1mnull[22m
apps/api test: }
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/db/inbox.test.ts [2m([22m[2m6 tests[22m[2m)[22m[33m 926[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/db/rules.test.ts [2m([22m[2m7 tests[22m[2m)[22m[33m 873[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/rules/publish.test.ts [2m([22m[2m18 tests[22m[2m)[22m[33m 795[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/wallet/operations.test.ts [2m([22m[2m12 tests[22m[2m)[22m[33m 728[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/wallet/reserve-accept.test.ts [2m([22m[2m8 tests[22m[2m)[22m[33m 710[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/observability/explain.test.ts [2m([22m[2m4 tests[22m[2m)[22m[33m 526[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/rules/validation.test.ts [2m([22m[2m21 tests[22m[2m)[22m[32m 39[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/demo/demo-result-secret.test.ts [2m([22m[2m7 tests[22m[2m)[22m[32m 64[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/backoffice/password.test.ts [2m([22m[2m4 tests[22m[2m)[22m[33m 306[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/demo/match-generator.test.ts [2m([22m[2m11 tests[22m[2m)[22m[32m 196[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/rules/diff.test.ts [2m([22m[2m4 tests[22m[2m)[22m[32m 10[2mms[22m[39m
apps/api test: [33m[Nest] 1309  - [39m12/18/2026, 5:58:09 PM [33m   WARN[39m [38;5;3m[RiskEvents] [39mObject(4) {
apps/api test:   message: [32m'risk update failed, retrying'[39m,
apps/api test:   event: [32m'reserve'[39m,
apps/api test:   attempt: [33m1[39m,
apps/api test:   error: [32m'Error: transient failure 1'[39m
apps/api test: }
apps/api test: [33m[Nest] 1309  - [39m12/18/2026, 5:58:09 PM [33m   WARN[39m [38;5;3m[RiskEvents] [39mObject(4) {
apps/api test:   message: [32m'risk update failed, retrying'[39m,
apps/api test:   event: [32m'reserve'[39m,
apps/api test:   attempt: [33m2[39m,
apps/api test:   error: [32m'Error: transient failure 2'[39m
apps/api test: }
apps/api test: [33m[Nest] 1309  - [39m12/18/2026, 5:58:09 PM [33m   WARN[39m [38;5;3m[RiskEvents] [39mObject(4) {
apps/api test:   message: [32m'risk update failed, retrying'[39m,
apps/api test:   event: [32m'settle'[39m,
apps/api test:   attempt: [33m1[39m,
apps/api test:   error: [32m'Error: transient failure 1'[39m
apps/api test: }
apps/api test: [33m[Nest] 1309  - [39m12/18/2026, 5:58:09 PM [33m   WARN[39m [38;5;3m[RiskEvents] [39mObject(4) {
apps/api test:   message: [32m'risk update failed, retrying'[39m,
apps/api test:   event: [32m'settle'[39m,
apps/api test:   attempt: [33m2[39m,
apps/api test:   error: [32m'Error: transient failure 2'[39m
apps/api test: }
apps/api test: [31m[Nest] 1309  - [39m12/18/2026, 5:58:09 PM [31m  ERROR[39m [38;5;3m[RiskEvents] [39mObject(4) {
apps/api test:   message: [32m'risk update failed'[39m,
apps/api test:   event: [32m'settle'[39m,
apps/api test:   attempt: [33m3[39m,
apps/api test:   error: [32m'Error: transient failure 3'[39m
apps/api test: }
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/risk/risk-events.test.ts [2m([22m[2m4 tests[22m[2m)[22m[32m 15[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/health.test.ts [2m([22m[2m5 tests[22m[2m)[22m[32m 142[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/backoffice/service-layer.test.ts [2m([22m[2m2 tests[22m[2m)[22m[32m 7[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/wallet/expiry-batches.test.ts [2m([22m[2m4 tests[22m[2m)[22m[32m 5[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/http/db-down.test.ts [2m([22m[2m4 tests[22m[2m)[22m[32m 156[2mms[22m[39m
apps/api test: [2m Test Files [22m [1m[32m64 passed[39m[22m[90m (64)[39m
apps/api test: [2m      Tests [22m [1m[32m532 passed[39m[22m[90m (532)[39m
apps/api test: [2m   Start at [22m 17:57:49
apps/api test: [2m   Duration [22m 20.49s[2m (tests 76%, import 19%, transform 5%)[22m
apps/api test: [2m    Isolate [22m [33m64 workers spawned[39m[2m · ~128ms startup each (spawn + environment, per file)[22m
apps/api test: [2m            [22m [2mat least ~1.24s faster with [22m[33misolate: false[39m[2m — reuses workers across files instead of one per file[22m
apps/api test: Done
apps/web test$ vitest run
apps/web test: (node:1389) [MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///work/apps/web/postcss.config.ts?t=1797616690218 is not specified and it doesn't parse as CommonJS.
apps/web test: Reparsing as ES module because module syntax was detected. This incurs a performance overhead.
apps/web test: To eliminate this warning, add "type": "module" to /work/apps/web/package.json.
apps/web test: (Use `node --trace-warnings ...` to show where the warning was created)
apps/web test: [1m[30m[46m RUN [49m[39m[22m [36mv5.1.2 [39m[90m/work/apps/web[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/no-literals.test.ts [2m([22m[2m3 tests[22m[2m)[22m[33m 924[2mms[22m[39m
apps/web test:    [32m✓[39m no literal UI strings (CA-1) [2m(3)[22m
apps/web test:      [33m[2m✓[22m[39m finds no literal in apps/web sources[33m 898[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/login.test.tsx [2m([22m[2m3 tests[22m[2m)[22m[33m 335[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/locale-switcher.test.tsx [2m([22m[2m5 tests[22m[2m)[22m[33m 436[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/client-bundle.test.ts [2m([22m[2m1 test[22m[2m)[22m[33m 3034[2mms[22m[39m
apps/web test:    [32m✓[39m client bundle [2m(1)[22m
apps/web test:      [33m[2m✓[22m[39m no "use client" module reaches the simulator, undici or a Node built-in[33m 3029[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/shell.test.tsx [2m([22m[2m4 tests[22m[2m)[22m[33m 355[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/backoffice-account.test.tsx [2m([22m[2m1 test[22m[2m)[22m[33m 382[2mms[22m[39m
apps/web test:    [32m✓[39m back office account menu (T41b) [2m(1)[22m
apps/web test:      [33m[2m✓[22m[39m shows username and role, and signs out[33m 378[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/backoffice/overview.test.tsx [2m([22m[2m6 tests[22m[2m)[22m[33m 526[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/gannar-icons.test.tsx [2m([22m[2m3 tests[22m[2m)[22m[33m 424[2mms[22m[39m
apps/web test: [90mstderr[2m | test/backoffice/decisions.test.tsx[2m > [22m[2mDecisionsPage (CA-4, CA-9)[2m > [22m[2mloads the next page with the cursor
apps/web test: [22m[39mEncountered two children with the same key, `0b0f1e0a-1c3b-4d5e-8f70-123456789abc`. Keys should be unique so that components maintain their identity across updates. Non-unique keys may cause children to be duplicated and/or omitted — the behavior is unsupported and could change in a future version.
apps/web test: Encountered two children with the same key, `1c0f1e0a-1c3b-4d5e-8f70-123456789abc`. Keys should be unique so that components maintain their identity across updates. Non-unique keys may cause children to be duplicated and/or omitted — the behavior is unsupported and could change in a future version.
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/simulation/panel.test.tsx [2m([22m[2m7 tests[22m[2m)[22m[33m 1065[2mms[22m[39m
apps/web test:    [32m✓[39m SimulationPanel [2m(3)[22m
apps/web test:      [33m[2m✓[22m[39m starts a run with the values of the form[33m 350[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/backoffice/decisions.test.tsx [2m([22m[2m5 tests[22m[2m)[22m[33m 1122[2mms[22m[39m
apps/web test:    [32m✓[39m DecisionsPage (CA-4, CA-9) [2m(3)[22m
apps/web test:      [33m[2m✓[22m[39m sends the filters to the API[33m 462[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/player/guards.test.ts [2m([22m[2m5 tests[22m[2m)[22m[32m 56[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/player/crypto.test.ts [2m([22m[2m10 tests[22m[2m)[22m[32m 62[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/backoffice/players.test.tsx [2m([22m[2m8 tests[22m[2m)[22m[33m 1351[2mms[22m[39m
apps/web test:    [32m✓[39m PlayerDetail override (CA-5, CA-6) [2m(3)[22m
apps/web test:      [33m[2m✓[22m[39m lets the operator override the level with a required reason[33m 412[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/player/handlers.test.ts [2m([22m[2m15 tests[22m[2m)[22m[32m 133[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/player/routes.test.ts [2m([22m[2m5 tests[22m[2m)[22m[32m 148[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/player-shell.test.tsx [2m([22m[2m8 tests[22m[2m)[22m[33m 1713[2mms[22m[39m
apps/web test:    [32m✓[39m player header (T41b) [2m(3)[22m
apps/web test:      [33m[2m✓[22m[39m shows the available balance in the header pill and opens total, held and available[33m 442[2mms[22m[39m
apps/web test:    [32m✓[39m side menu drawer (T41b) [2m(2)[22m
apps/web test:      [33m[2m✓[22m[39m opens from the menu button with only real destinations and closes with Escape[33m 317[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/icons.test.ts [2m([22m[2m3 tests[22m[2m)[22m[32m 40[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/host-route-coverage.test.ts [2m([22m[2m8 tests[22m[2m)[22m[32m 35[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/responsible-gaming.test.tsx [2m([22m[2m3 tests[22m[2m)[22m[33m 376[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/sportsbook-model.test.ts [2m([22m[2m17 tests[22m[2m)[22m[32m 58[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/simulation/handlers.test.ts [2m([22m[2m11 tests[22m[2m)[22m[32m 77[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/simulation/manager.test.ts [2m([22m[2m10 tests[22m[2m)[22m[32m 259[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/host-routing.test.ts [2m([22m[2m55 tests[22m[2m)[22m[32m 53[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/betting-logic.test.ts [2m([22m[2m12 tests[22m[2m)[22m[32m 60[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/pointer-cursor.test.ts [2m([22m[2m2 tests[22m[2m)[22m[32m 19[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/sportsbook.test.tsx [2m([22m[2m16 tests[22m[2m)[22m[33m 2989[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/api-client.test.ts [2m([22m[2m4 tests[22m[2m)[22m[32m 36[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/bff.test.ts [2m([22m[2m5 tests[22m[2m)[22m[32m 27[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/locale.test.ts [2m([22m[2m6 tests[22m[2m)[22m[32m 21[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/proxy.test.ts [2m([22m[2m5 tests[22m[2m)[22m[32m 31[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/backoffice/rules.test.tsx [2m([22m[2m9 tests[22m[2m)[22m[33m 3775[2mms[22m[39m
apps/web test:    [32m✓[39m RulesPage editor (CA-5) [2m(1)[22m
apps/web test:      [33m[2m✓[22m[39m shows the active rule set in a form built from the schema[33m 564[2mms[22m[39m
apps/web test:    [32m✓[39m RulesPage publishing (CA-5) [2m(2)[22m
apps/web test:      [33m[2m✓[22m[39m requires a reason before it publishes anything[33m 507[2mms[22m[39m
apps/web test:      [33m[2m✓[22m[39m publishes the edited rules with the base version and the reason, then shows success[33m 897[2mms[22m[39m
apps/web test:    [32m✓[39m RulesPage validation and stale versions (CA-5) [2m(3)[22m
apps/web test:      [33m[2m✓[22m[39m flags an invalid field locally and does not call the API[33m 563[2mms[22m[39m
apps/web test:      [33m[2m✓[22m[39m maps API field errors (400) to the field they name[33m 552[2mms[22m[39m
apps/web test:      [33m[2m✓[22m[39m handles a stale version (409): explains, and reloads the current rules on demand[33m 562[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/simulation/limits.test.ts [2m([22m[2m7 tests[22m[2m)[22m[32m 17[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/simulation/authenticate.test.ts [2m([22m[2m3 tests[22m[2m)[22m[32m 18[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/route-guard.test.ts [2m([22m[2m5 tests[22m[2m)[22m[32m 8[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/env.test.ts [2m([22m[2m3 tests[22m[2m)[22m[32m 12[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/proxy-route.test.ts [2m([22m[2m2 tests[22m[2m)[22m[32m 9[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/csp.test.ts [2m([22m[2m4 tests[22m[2m)[22m[32m 7[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/real-api/real-api.test.ts [2m([22m[2m4 tests[22m[2m)[22m[33m 18245[2mms[22m[39m
apps/web test:    [32m✓[39m simulator over HTTP against the real API (T25 + T05 + T08) [2m(1)[22m
apps/web test:      [33m[2m✓[22m[39m ends a chaos run with zero reconciliation mismatches[33m 5384[2mms[22m[39m
apps/web test: [2m Test Files [22m [1m[32m38 passed[39m[22m[90m (38)[39m
apps/web test: [2m      Tests [22m [1m[32m283 passed[39m[22m[90m (283)[39m
apps/web test: [2m   Start at [22m 17:58:10
apps/web test: [2m   Duration [22m 20.13s[2m (tests 34%, environment 25%, transform 16%, import 14%, setup 11%)[22m
apps/web test: [2m    Isolate [22m [33m38 workers spawned[39m[2m · ~958ms startup each (spawn + environment, per file)[22m
apps/web test: [2m            [22m [2mat least ~1.47s faster with [22m[33misolate: false[39m[2m — reuses workers across files instead of one per file[22m
apps/web test: Done
