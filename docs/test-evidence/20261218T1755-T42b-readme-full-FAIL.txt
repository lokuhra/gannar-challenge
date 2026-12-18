command:   scripts\pnpm.cmd install --frozen-lockfile && scripts\pnpm.cmd -r typecheck && scripts\pnpm.cmd -r lint && scripts\pnpm.cmd -r test
timestamp: 2026-12-18T17:55:59.392Z
commit:    65c13f6
exit code: 1
------------------------------------------------------------
Scope: all 8 workspace projects
Lockfile is up to date, resolution step is skipped
Already up to date

Done in 3.7s using pnpm v10.6.4
Scope: all 8 workspace projects
. typecheck$ tsc --noEmit -p tsconfig.json
packages/contracts typecheck$ tsc --noEmit -p tsconfig.json
packages/ui typecheck$ tsc --noEmit -p tsconfig.json
loadtest/k6 typecheck$ tsc --noEmit -p tsconfig.json
loadtest/k6 typecheck: Done
. typecheck: Done
packages/contracts typecheck: Done
packages/ui typecheck: Done
apps/api typecheck$ tsc --noEmit -p tsconfig.json
apps/simulator typecheck$ tsc --noEmit -p tsconfig.json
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
apps/simulator lint$ eslint . --max-warnings 0
packages/i18n lint$ eslint . --max-warnings 0
packages/i18n lint: Done
apps/simulator lint: Done
apps/web lint$ eslint . --max-warnings 0
apps/web lint: Done
Scope: all 8 workspace projects
. test$ vitest run --project repo
packages/contracts test$ vitest run
packages/ui test$ vitest run
loadtest/k6 test$ vitest run
packages/contracts test: [1m[30m[46m RUN [49m[39m[22m [36mv5.1.2 [39m[90m/work/packages/contracts[39m
loadtest/k6 test: [1m[30m[46m RUN [49m[39m[22m [36mv5.1.2 [39m[90m/work/loadtest/k6[39m
packages/ui test: [1m[30m[46m RUN [49m[39m[22m [36mv5.1.2 [39m[90m/work/packages/ui[39m
loadtest/k6 test:  [32m✓[39m [30m[46m loadtest-k6 [49m[39m test/settle-plan.test.ts [2m([22m[2m6 tests[22m[2m)[22m[32m 8[2mms[22m[39m
loadtest/k6 test:  [32m✓[39m [30m[46m loadtest-k6 [49m[39m test/report.test.ts [2m([22m[2m8 tests[22m[2m)[22m[32m 12[2mms[22m[39m
loadtest/k6 test: [2m Test Files [22m [1m[32m2 passed[39m[22m[90m (2)[39m
loadtest/k6 test: [2m      Tests [22m [1m[32m14 passed[39m[22m[90m (14)[39m
loadtest/k6 test: [2m   Start at [22m 17:55:01
loadtest/k6 test: [2m   Duration [22m 392ms[2m (transform 50%, import 39%, tests 6%, worker 5%)[22m
loadtest/k6 test: Done
packages/contracts test:  [32m✓[39m [30m[46m contracts [49m[39m test/money.test.ts [2m([22m[2m15 tests[22m[2m)[22m[32m 94[2mms[22m[39m
packages/contracts test:  [32m✓[39m [30m[46m contracts [49m[39m test/schemas.test.ts [2m([22m[2m7 tests[22m[2m)[22m[32m 47[2mms[22m[39m
packages/contracts test:  [32m✓[39m [30m[46m contracts [49m[39m test/enum-parity.test.ts [2m([22m[2m3 tests[22m[2m)[22m[32m 17[2mms[22m[39m
packages/contracts test: [2m Test Files [22m [1m[32m3 passed[39m[22m[90m (3)[39m
packages/contracts test: [2m      Tests [22m [1m[32m25 passed[39m[22m[90m (25)[39m
packages/contracts test: [2m   Start at [22m 17:55:01
packages/contracts test: [2m   Duration [22m 758ms[2m (import 59%, transform 30%, tests 10%, worker 1%)[22m
packages/contracts test: Done
. test: [1m[30m[46m RUN [49m[39m[22m [36mv5.1.2 [39m[90m/work[39m
. test: (node:22) [MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///work/apps/web/postcss.config.ts?t=1797616503035 is not specified and it doesn't parse as CommonJS.
. test: Reparsing as ES module because module syntax was detected. This incurs a performance overhead.
. test: To eliminate this warning, add "type": "module" to /work/apps/web/package.json.
. test: (Use `node --trace-warnings ...` to show where the warning was created)
. test:  [32m✓[39m [30m[43m repo [49m[39m loadtest/chaos/timeline.test.ts [2m([22m[2m4 tests[22m[2m)[22m[32m 7[2mms[22m[39m
. test:  [32m✓[39m [30m[43m repo [49m[39m loadtest/chaos/replica-sampler.test.ts [2m([22m[2m3 tests[22m[2m)[22m[32m 7[2mms[22m[39m
. test:  [32m✓[39m [30m[43m repo [49m[39m loadtest/chaos/crash-mid-batch.test.ts [2m([22m[2m7 tests[22m[2m)[22m[32m 58[2mms[22m[39m
. test:  [32m✓[39m [30m[43m repo [49m[39m test/no-javascript-sources.test.ts [2m([22m[2m1 test[22m[2m)[22m[33m 316[2mms[22m[39m
. test:    [32m✓[39m repository hygiene [2m(1)[22m
. test:      [33m[2m✓[22m[39m contains no plain JavaScript source files (T01 criterion)[33m 314[2mms[22m[39m
packages/ui test:  [32m✓[39m [30m[45m ui [49m[39m test/tokens.test.ts [2m([22m[2m4 tests[22m[2m)[22m[32m 267[2mms[22m[39m
packages/ui test:  [32m✓[39m [30m[45m ui [49m[39m test/risk-level-badge.test.tsx [2m([22m[2m5 tests[22m[2m)[22m[32m 77[2mms[22m[39m
packages/ui test:  [32m✓[39m [30m[45m ui [49m[39m test/spinner.test.tsx [2m([22m[2m2 tests[22m[2m)[22m[32m 96[2mms[22m[39m
packages/ui test:  [32m✓[39m [30m[45m ui [49m[39m test/layout.test.tsx [2m([22m[2m3 tests[22m[2m)[22m[32m 138[2mms[22m[39m
packages/ui test:  [32m✓[39m [30m[45m ui [49m[39m test/components.test.tsx [2m([22m[2m11 tests[22m[2m)[22m[32m 209[2mms[22m[39m
packages/ui test:  [32m✓[39m [30m[45m ui [49m[39m test/overlays-and-data.test.tsx [2m([22m[2m5 tests[22m[2m)[22m[32m 290[2mms[22m[39m
packages/ui test: [2m Test Files [22m [1m[32m6 passed[39m[22m[90m (6)[39m
packages/ui test: [2m      Tests [22m [1m[32m30 passed[39m[22m[90m (30)[39m
packages/ui test: [2m   Start at [22m 17:55:02
packages/ui test: [2m   Duration [22m 2.24s[2m (environment 41%, import 23%, setup 14%, transform 12%, tests 10%, worker 1%)[22m
packages/ui test: Done
. test:  [32m✓[39m [30m[43m repo [49m[39m test/utf8-text-files.test.ts [2m([22m[2m1 test[22m[2m)[22m[33m 2369[2mms[22m[39m
. test:    [32m✓[39m repository hygiene [2m(1)[22m
. test:      [33m[2m✓[22m[39m has only valid UTF-8 text files[33m 2367[2mms[22m[39m
. test: [2m Test Files [22m [1m[32m5 passed[39m[22m[90m (5)[39m
. test: [2m      Tests [22m [1m[32m16 passed[39m[22m[90m (16)[39m
. test: [2m   Start at [22m 17:55:02
. test: [2m   Duration [22m 2.70s[2m (tests 81%, transform 9%, import 9%, worker 1%)[22m
. test: Done
apps/simulator test$ vitest run
apps/api test$ vitest run
packages/i18n test$ vitest run
apps/simulator test: [1m[30m[46m RUN [49m[39m[22m [36mv5.1.2 [39m[90m/work/apps/simulator[39m
packages/i18n test: [1m[30m[46m RUN [49m[39m[22m [36mv5.1.2 [39m[90m/work/packages/i18n[39m
apps/api test: [1m[30m[46m RUN [49m[39m[22m [36mv5.1.2 [39m[90m/work/apps/api[39m
packages/i18n test:  [32m✓[39m [30m[42m i18n [49m[39m test/format.test.ts [2m([22m[2m5 tests[22m[2m)[22m[32m 29[2mms[22m[39m
packages/i18n test:  [32m✓[39m [30m[42m i18n [49m[39m test/keys.test.ts [2m([22m[2m29 tests[22m[2m)[22m[32m 52[2mms[22m[39m
packages/i18n test: [2m Test Files [22m [1m[32m2 passed[39m[22m[90m (2)[39m
packages/i18n test: [2m      Tests [22m [1m[32m34 passed[39m[22m[90m (34)[39m
packages/i18n test: [2m   Start at [22m 17:55:06
packages/i18n test: [2m   Duration [22m 574ms[2m (transform 45%, import 38%, tests 14%, worker 2%)[22m
packages/i18n test: Done
apps/simulator test:  [32m✓[39m [30m[43m simulator [49m[39m test/determinism.test.ts [2m([22m[2m11 tests[22m[2m)[22m[32m 166[2mms[22m[39m
apps/simulator test:  [32m✓[39m [30m[43m simulator [49m[39m test/chaos-mode.test.ts [2m([22m[2m4 tests[22m[2m)[22m[32m 260[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/idempotency/ops-replay.test.ts [2m([22m[2m7 tests[22m[2m)[22m[33m 4090[2mms[22m[39m
apps/api test:    [32m✓[39m CA-4: operation replays move money once [2m(7)[22m
apps/api test:      [33m[2m✓[22m[39m settle WON before debit, then the late debit (ALREADY_APPLIED): concurrent duplicates, later replays and replays after restart[33m 349[2mms[22m[39m
apps/api test:      [33m[2m✓[22m[39m cancel before debit: concurrent duplicates, later replays and replays after restart[33m 309[2mms[22m[39m
apps/api test:      [33m[2m✓[22m[39m debit then cancel (refund): concurrent duplicates, later replays and replays after restart[33m 386[2mms[22m[39m
apps/api test:      [33m[2m✓[22m[39m debit then settle VOID: concurrent duplicates, later replays and replays after restart[33m 369[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/concurrency/multi-event-locks.test.ts [2m([22m[2m2 tests[22m[2m)[22m[33m 7332[2mms[22m[39m
apps/api test:    [32m✓[39m real implementation: multi-event bets crossing the same events [2m(1)[22m
apps/api test:      [33m[2m✓[22m[39m spec 002 CA-3b: 120 bets locking 3 of 4 events in crossing orders never deadlock[33m 1202[2mms[22m[39m
apps/api test:    [32m✓[39m naive event locks taken in request order (detection) [2m(1)[22m
apps/api test:      [33m[2m✓[22m[39m crossing bets deadlock and the checks report the 40P01 victims[33m 1547[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/concurrency/retry-storm.test.ts [2m([22m[2m2 tests[22m[2m)[22m[33m 7860[2mms[22m[39m
apps/api test:    [32m✓[39m real implementation: retry storm over whole bet lives [2m(1)[22m
apps/api test:      [33m[2m✓[22m[39m spec 003 CA-2/CA-3/CA-4: every request 3x (2 at once, 1 after the answer): one effect per operation key[33m 1341[2mms[22m[39m
apps/api test:    [32m✓[39m naive check-then-insert idempotency without a unique operation key (detection) [2m(1)[22m
apps/api test:      [33m[2m✓[22m[39m concurrent copies are processed as new requests and the checks report it[33m 3802[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/http/graceful-shutdown.test.ts [2m([22m[2m1 test[22m[2m)[22m[33m 9399[2mms[22m[39m
apps/api test:    [32m✓[39m spec 005 CA-6: graceful shutdown [2m(1)[22m
apps/api test:      [33m[2m✓[22m[39m answers the request in flight, stops taking new ones, then exits 0[33m 822[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/concurrency/same-player.test.ts [2m([22m[2m4 tests[22m[2m)[22m[33m 10278[2mms[22m[39m
apps/api test:    [32m✓[39m real implementation: 200 concurrent reserves of one player [2m(2)[22m
apps/api test:      [33m[2m✓[22m[39m spec 002 CA-2 / spec 003 CA-2: holds exactly the affordable bets, charges each once, balance never negative[33m 1822[2mms[22m[39m
apps/api test:      [33m[2m✓[22m[39m spec 002 CA-2: the open exposure of one player never passes the cap[33m 646[2mms[22m[39m
apps/api test:    [32m✓[39m naive wallet_reserve without the wallet row lock (detection) [2m(2)[22m
apps/api test:      [33m[2m✓[22m[39m the funds burst over-holds and the checks and reconciliation report it[33m 3700[2mms[22m[39m
apps/api test:      [33m[2m✓[22m[39m the exposure burst passes the cap and the checks and reconciliation report it[33m 2112[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/concurrency/event-liability.test.ts [2m([22m[2m4 tests[22m[2m)[22m[33m 11340[2mms[22m[39m
apps/api test:    [32m✓[39m real implementation: concurrent bets on one event against the liability cap [2m(2)[22m
apps/api test:      [33m[2m✓[22m[39m spec 002 CA-3, K = 1: 200 bets never take the event above the cap by even 1 cent, no deadlock[33m 838[2mms[22m[39m
apps/api test:      [33m[2m✓[22m[39m spec 002 CA-3, K = 4: every shard within floor(cap / 4), their sum within the cap, no deadlock[33m 381[2mms[22m[39m
apps/api test:    [32m✓[39m naive event liability without row lock or conditional update (detection) [2m(2)[22m
apps/api test:      [33m[2m✓[22m[39m K = 1: the event ends above the cap and the checks and reconciliation report it[33m 602[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/wallet/reserve-concurrency.test.ts [2m([22m[2m5 tests[22m[2m)[22m[33m 3798[2mms[22m[39m
apps/api test:    [32m✓[39m concurrent reserves of one player [2m(2)[22m
apps/api test:      [33m[2m✓[22m[39m never hold more than the balance: exactly balance / stake are accepted[33m 720[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/risk/signals.test.ts [2m([22m[2m28 tests[22m[2m)[22m[33m 2744[2mms[22m[39m
apps/api test:    [32m✓[39m spec 002 CA-4: a casual player stays LOW [2m(1)[22m
apps/api test:      [33m[2m✓[22m[39m 30 bets of normal stakes on mixed markets, some live, mostly lost: LOW throughout[33m 546[2mms[22m[39m
apps/api test:    [32m✓[39m spec 002 CA-4: each signal flags the simulator profile it targets (sharp, bot, prober) [2m(3)[22m
apps/api test:      [33m[2m✓[22m[39m sharp (wins 85% on singles) -> SHARP_PROFIT once 20 bets are settled, level MEDIUM[33m 443[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/backoffice/overview.test.ts [2m([22m[2m5 tests[22m[2m)[22m[33m 2490[2mms[22m[39m
apps/api test:    [32m✓[39m GET /v1/backoffice/stream (SSE) [2m(1)[22m
apps/api test:      [33m[2m✓[22m[39m sends overview events every second and a decision event per new decision[33m 1031[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/backoffice/auth.test.ts [2m([22m[2m14 tests[22m[2m)[22m[33m 1221[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/wallet/reconciliation.test.ts [2m([22m[2m15 tests[22m[2m)[22m[33m 955[2mms[22m[39m
apps/api test: [32m[Nest] 786  - [39m12/18/2026, 5:55:20 PM [32m    LOG[39m [38;5;3m[RuleSetCache] [39mObject(3) {
apps/api test:   message: [32m'rule set loaded'[39m,
apps/api test:   version: [33m1[39m,
apps/api test:   previous: [1mnull[22m
apps/api test: }
apps/api test: [32m[Nest] 786  - [39m12/18/2026, 5:55:20 PM [32m    LOG[39m [38;5;3m[RuleSetCache] [39mObject(3) {
apps/api test:   message: [32m'rule set loaded'[39m,
apps/api test:   version: [33m1[39m,
apps/api test:   previous: [1mnull[22m
apps/api test: }
apps/api test: [32m[Nest] 786  - [39m12/18/2026, 5:55:20 PM [32m    LOG[39m [38;5;3m[RuleSetCache] [39mObject(3) {
apps/api test:   message: [32m'rule set loaded'[39m,
apps/api test:   version: [33m2[39m,
apps/api test:   previous: [33m1[39m
apps/api test: }
apps/api test: [32m[Nest] 786  - [39m12/18/2026, 5:55:20 PM [32m    LOG[39m [38;5;3m[RuleSetCache] [39mObject(3) {
apps/api test:   message: [32m'rule set loaded'[39m,
apps/api test:   version: [33m2[39m,
apps/api test:   previous: [1mnull[22m
apps/api test: }
apps/simulator test:  [32m✓[39m [30m[43m simulator [49m[39m test/match-end.test.ts [2m([22m[2m2 tests[22m[2m)[22m[33m 13649[2mms[22m[39m
apps/simulator test:    [32m✓[39m match-end mode [2m(2)[22m
apps/simulator test:      [33m[2m✓[22m[39m handles 20,000 results in 60 s (virtual time) and reconciles[33m 13498[2mms[22m[39m
apps/simulator test: [2m Test Files [22m [1m[32m3 passed[39m[22m[90m (3)[39m
apps/simulator test: [2m      Tests [22m [1m[32m17 passed[39m[22m[90m (17)[39m
apps/simulator test: [2m   Start at [22m 17:55:06
apps/simulator test: [2m   Duration [22m 14.38s[2m (tests 89%, transform 7%, import 3%)[22m
apps/api test: [32m[Nest] 786  - [39m12/18/2026, 5:55:20 PM [32m    LOG[39m [38;5;3m[RuleSetCache] [39mObject(3) {
apps/api test:   message: [32m'rule set loaded'[39m,
apps/api test:   version: [33m3[39m,
apps/api test:   previous: [33m2[39m
apps/api test: }
apps/api test: [32m[Nest] 786  - [39m12/18/2026, 5:55:20 PM [32m    LOG[39m [38;5;3m[RuleSetCache] [39mObject(3) {
apps/api test:   message: [32m'rule set loaded'[39m,
apps/api test:   version: [33m3[39m,
apps/api test:   previous: [1mnull[22m
apps/api test: }
apps/simulator test: Done
apps/api test: [32m[Nest] 809  - [39m12/18/2026, 5:55:20 PM [32m    LOG[39m [38;5;3m[RuleSetCache] [39mObject(3) {
apps/api test:   message: [32m'rule set loaded'[39m,
apps/api test:   version: [33m1[39m,
apps/api test:   previous: [1mnull[22m
apps/api test: }
apps/api test: [32m[Nest] 786  - [39m12/18/2026, 5:55:20 PM [32m    LOG[39m [38;5;3m[RuleSetCache] [39mObject(3) {
apps/api test:   message: [32m'rule set loaded'[39m,
apps/api test:   version: [33m4[39m,
apps/api test:   previous: [1mnull[22m
apps/api test: }
apps/api test: [33m[Nest] 786  - [39m12/18/2026, 5:55:20 PM [33m   WARN[39m [38;5;3m[RuleSetCache] [39mObject(2) {
apps/api test:   message: [32m'rule set listener lost; polling until it reconnects'[39m,
apps/api test:   error: [32m'error: terminating connection due to administrator command'[39m
apps/api test: }
apps/api test: [32m[Nest] 786  - [39m12/18/2026, 5:55:20 PM [32m    LOG[39m [38;5;3m[RuleSetCache] [39mObject(3) {
apps/api test:   message: [32m'rule set loaded'[39m,
apps/api test:   version: [33m5[39m,
apps/api test:   previous: [33m4[39m
apps/api test: }
apps/api test: [32m[Nest] 786  - [39m12/18/2026, 5:55:20 PM [32m    LOG[39m [38;5;3m[RuleSetCache] [39mObject(3) {
apps/api test:   message: [32m'rule set loaded'[39m,
apps/api test:   version: [33m6[39m,
apps/api test:   previous: [33m5[39m
apps/api test: }
apps/api test: [32m[Nest] 786  - [39m12/18/2026, 5:55:21 PM [32m    LOG[39m [38;5;3m[RuleSetCache] [39mObject(3) {
apps/api test:   message: [32m'rule set loaded'[39m,
apps/api test:   version: [33m6[39m,
apps/api test:   previous: [1mnull[22m
apps/api test: }
apps/api test: [32m[Nest] 786  - [39m12/18/2026, 5:55:21 PM [32m    LOG[39m [38;5;3m[RuleSetCache] [39mObject(3) {
apps/api test:   message: [32m'rule set loaded'[39m,
apps/api test:   version: [33m6[39m,
apps/api test:   previous: [1mnull[22m
apps/api test: }
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/out-of-order/parked-then-rejected.test.ts [2m([22m[2m6 tests[22m[2m)[22m[33m 1506[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/wallet/expiry.test.ts [2m([22m[2m8 tests[22m[2m)[22m[33m 1712[2mms[22m[39m
apps/api test:    [32m✓[39m spec 003 CA-10: concurrent expiry jobs [2m(2)[22m
apps/api test:      [33m[2m✓[22m[39m 8 jobs at once release every hold exactly once[33m 381[2mms[22m[39m
apps/api test:    [32m✓[39m spec 003 CA-10: expiry racing with settle and cancel [2m(2)[22m
apps/api test:      [33m[2m✓[22m[39m deadlines inside the race window: every bet is closed exactly once[33m 397[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/rules/publish.test.ts [2m([22m[2m18 tests[22m[2m)[22m[33m 926[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/risk/levels.test.ts [2m([22m[2m8 tests[22m[2m)[22m[33m 1241[2mms[22m[39m
apps/api test:    [32m✓[39m spec 002 CA-5: escalation and cool-down through reserve events [2m(3)[22m
apps/api test:      [33m[2m✓[22m[39m a new burst during the cool-down cancels it: the 15 min count again from scratch[33m 318[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/rules/cache.test.ts [2m([22m[2m8 tests[22m[2m)[22m[33m 1323[2mms[22m[39m
apps/api test:    [32m✓[39m rule set cache (spec 002: in-memory, LISTEN/NOTIFY plus 5 s poll fallback) [2m(5)[22m
apps/api test:      [33m[2m✓[22m[39m does not refresh without NOTIFY before the poll interval[33m 305[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/observability/client-ip.test.ts [2m([22m[2m4 tests[22m[2m)[22m[33m 2091[2mms[22m[39m
apps/api test:    [32m✓[39m client IP and trusted proxies [2m(4)[22m
apps/api test:      [33m[2m✓[22m[39m ignores a spoofed X-Forwarded-For from an untrusted peer: rotating it does not reset the limit[33m 303[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/out-of-order/parked.test.ts [2m([22m[2m8 tests[22m[2m)[22m[33m 1355[2mms[22m[39m
apps/api test:    [32m✓[39m spec 003 CA-7: reserve and settle racing [2m(1)[22m
apps/api test:      [33m[2m✓[22m[39m 15 races: the settle is applied exactly once whichever arrives first[33m 367[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/backoffice/decisions.test.ts [2m([22m[2m6 tests[22m[2m)[22m[33m 1275[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/risk/hard-limits.test.ts [2m([22m[2m29 tests[22m[2m)[22m[33m 1502[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/wallet/operations-concurrency.test.ts [2m([22m[2m4 tests[22m[2m)[22m[33m 1652[2mms[22m[39m
apps/api test:    [32m✓[39m concurrent operations across bets of one wallet [2m(1)[22m
apps/api test:      [33m[2m✓[22m[39m debits and settles of many bets of one player add up exactly[33m 356[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/observability/body-limits.test.ts [2m([22m[2m4 tests[22m[2m)[22m[33m 1443[2mms[22m[39m
apps/api test:    [32m✓[39m per-route body limits [2m(4)[22m
apps/api test:      [33m[2m✓[22m[39m POST /v1/demo/players accepts the contract maximum of 1,000 players[33m 789[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/wallet/operations.test.ts [2m([22m[2m12 tests[22m[2m)[22m[33m 718[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/db/rules.test.ts [2m([22m[2m7 tests[22m[2m)[22m[33m 758[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/rules/override.test.ts [2m([22m[2m6 tests[22m[2m)[22m[33m 1523[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/wallet/state-machine.test.ts [2m([22m[2m8 tests[22m[2m)[22m[33m 1315[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/rules/runtime-rules.test.ts [2m([22m[2m3 tests[22m[2m)[22m[33m 996[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/backoffice/players.test.ts [2m([22m[2m13 tests[22m[2m)[22m[33m 1121[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/db/ledger.test.ts [2m([22m[2m17 tests[22m[2m)[22m[33m 1306[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/db/migrations.test.ts [2m([22m[2m3 tests[22m[2m)[22m[33m 1630[2mms[22m[39m
apps/api test:    [32m✓[39m migrations [2m(3)[22m
apps/api test:      [33m[2m✓[22m[39m are reversible and re-runnable[33m 353[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/db/operators.test.ts [2m([22m[2m5 tests[22m[2m)[22m[33m 1520[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/backoffice/login-rate-limit.test.ts [2m([22m[2m10 tests[22m[2m)[22m[33m 2796[2mms[22m[39m
apps/api test:    [32m✓[39m POST /v1/backoffice/auth/login rate limit [2m(2)[22m
apps/api test:      [33m[2m✓[22m[39m after the allowed failures even the right password is answered 429 with Retry-After[33m 302[2mms[22m[39m
apps/api test:    [32m✓[39m login rate limit across replicas (T40a, L2) [2m(1)[22m
apps/api test:      [33m[2m✓[22m[39m failures counted by one replica block the same client on another one[33m 325[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/db/app-role.test.ts [2m([22m[2m18 tests[22m[2m)[22m[33m 1991[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/out-of-order/settle-before-debit.test.ts [2m([22m[2m4 tests[22m[2m)[22m[33m 1586[2mms[22m[39m
apps/api test:    [32m✓[39m spec 003 CA-6: debit and settle racing on one bet [2m(1)[22m
apps/api test:      [33m[2m✓[22m[39m 15 races: the stake is charged exactly once whichever wins[33m 793[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/wallet/decision-explanation.test.ts [2m([22m[2m9 tests[22m[2m)[22m[33m 1583[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/backoffice/rules.test.ts [2m([22m[2m9 tests[22m[2m)[22m[33m 1435[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/demo/demo.http.test.ts [2m([22m[2m13 tests[22m[2m)[22m[33m 1807[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/wallet/rejected-keeps-balance.test.ts [2m([22m[2m5 tests[22m[2m)[22m[33m 1753[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/idempotency/conflict.test.ts [2m([22m[2m9 tests[22m[2m)[22m[33m 1422[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/idempotency/reserve-replay.test.ts [2m([22m[2m3 tests[22m[2m)[22m[33m 1500[2mms[22m[39m
apps/api test:    [32m✓[39m CA-3: 100 concurrent identical reserves [2m(2)[22m
apps/api test:      [33m[2m✓[22m[39m accepted: one hold, one decision, one bet; 99 replays of the stored response[33m 395[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/out-of-order/dead-lettered-retry.test.ts [2m([22m[2m6 tests[22m[2m)[22m[33m 1525[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/http/validation-auth.test.ts [2m([22m[2m11 tests[22m[2m)[22m[33m 1166[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/observability/load-shedding.test.ts [2m([22m[2m1 test[22m[2m)[22m[33m 1215[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/wallet/operations-http.test.ts [2m([22m[2m5 tests[22m[2m)[22m[33m 994[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/demo/demo-reset.test.ts [2m([22m[2m7 tests[22m[2m)[22m[33m 1146[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/backoffice/access.test.ts [2m([22m[2m33 tests[22m[2m)[22m[33m 1508[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/db/wallets.test.ts [2m([22m[2m7 tests[22m[2m)[22m[33m 1151[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/db/decisions-risk.test.ts [2m([22m[2m7 tests[22m[2m)[22m[33m 1600[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/db/operations.test.ts [2m([22m[2m9 tests[22m[2m)[22m[33m 1572[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/db/bets-liability.test.ts [2m([22m[2m13 tests[22m[2m)[22m[33m 1453[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/observability/metrics.test.ts [2m([22m[2m5 tests[22m[2m)[22m[33m 973[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/observability/explain.test.ts [2m([22m[2m4 tests[22m[2m)[22m[33m 840[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/backoffice/password.test.ts [2m([22m[2m4 tests[22m[2m)[22m[33m 468[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/demo/match-generator.test.ts [2m([22m[2m11 tests[22m[2m)[22m[33m 334[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/wallet/reserve-accept.test.ts [2m([22m[2m8 tests[22m[2m)[22m[33m 712[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/db/inbox.test.ts [2m([22m[2m6 tests[22m[2m)[22m[33m 584[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/health.test.ts [2m([22m[2m5 tests[22m[2m)[22m[32m 214[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/rules/diff.test.ts [2m([22m[2m4 tests[22m[2m)[22m[32m 17[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/rules/validation.test.ts [2m([22m[2m21 tests[22m[2m)[22m[32m 68[2mms[22m[39m
apps/api test: [33m[Nest] 1352  - [39m12/18/2026, 5:55:35 PM [33m   WARN[39m [38;5;3m[RiskEvents] [39mObject(4) {
apps/api test:   message: [32m'risk update failed, retrying'[39m,
apps/api test:   event: [32m'reserve'[39m,
apps/api test:   attempt: [33m1[39m,
apps/api test:   error: [32m'Error: transient failure 1'[39m
apps/api test: }
apps/api test: [33m[Nest] 1352  - [39m12/18/2026, 5:55:35 PM [33m   WARN[39m [38;5;3m[RiskEvents] [39mObject(4) {
apps/api test:   message: [32m'risk update failed, retrying'[39m,
apps/api test:   event: [32m'reserve'[39m,
apps/api test:   attempt: [33m2[39m,
apps/api test:   error: [32m'Error: transient failure 2'[39m
apps/api test: }
apps/api test: [33m[Nest] 1352  - [39m12/18/2026, 5:55:35 PM [33m   WARN[39m [38;5;3m[RiskEvents] [39mObject(4) {
apps/api test:   message: [32m'risk update failed, retrying'[39m,
apps/api test:   event: [32m'settle'[39m,
apps/api test:   attempt: [33m1[39m,
apps/api test:   error: [32m'Error: transient failure 1'[39m
apps/api test: }
apps/api test: [33m[Nest] 1352  - [39m12/18/2026, 5:55:35 PM [33m   WARN[39m [38;5;3m[RiskEvents] [39mObject(4) {
apps/api test:   message: [32m'risk update failed, retrying'[39m,
apps/api test:   event: [32m'settle'[39m,
apps/api test:   attempt: [33m2[39m,
apps/api test:   error: [32m'Error: transient failure 2'[39m
apps/api test: }
apps/api test: [31m[Nest] 1352  - [39m12/18/2026, 5:55:35 PM [31m  ERROR[39m [38;5;3m[RiskEvents] [39mObject(4) {
apps/api test:   message: [32m'risk update failed'[39m,
apps/api test:   event: [32m'settle'[39m,
apps/api test:   attempt: [33m3[39m,
apps/api test:   error: [32m'Error: transient failure 3'[39m
apps/api test: }
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/risk/risk-events.test.ts [2m([22m[2m4 tests[22m[2m)[22m[32m 15[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/demo/demo-result-secret.test.ts [2m([22m[2m7 tests[22m[2m)[22m[32m 118[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/http/db-down.test.ts [2m([22m[2m4 tests[22m[2m)[22m[33m 313[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/backoffice/service-layer.test.ts [2m([22m[2m2 tests[22m[2m)[22m[32m 6[2mms[22m[39m
apps/api test:  [32m✓[39m [30m[46m api [49m[39m test/wallet/expiry-batches.test.ts [2m([22m[2m4 tests[22m[2m)[22m[32m 5[2mms[22m[39m
apps/api test: [2m Test Files [22m [1m[32m64 passed[39m[22m[90m (64)[39m
apps/api test: [2m      Tests [22m [1m[32m532 passed[39m[22m[90m (532)[39m
apps/api test: [2m   Start at [22m 17:55:06
apps/api test: [2m   Duration [22m 29.63s[2m (tests 76%, import 19%, transform 5%)[22m
apps/api test: [2m    Isolate [22m [33m64 workers spawned[39m[2m · ~190ms startup each (spawn + environment, per file)[22m
apps/api test: [2m            [22m [2mat least ~1.84s faster with [22m[33misolate: false[39m[2m — reuses workers across files instead of one per file[22m
apps/api test: Done
apps/web test$ vitest run
apps/web test: (node:1390) [MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///work/apps/web/postcss.config.ts?t=1797616536318 is not specified and it doesn't parse as CommonJS.
apps/web test: Reparsing as ES module because module syntax was detected. This incurs a performance overhead.
apps/web test: To eliminate this warning, add "type": "module" to /work/apps/web/package.json.
apps/web test: (Use `node --trace-warnings ...` to show where the warning was created)
apps/web test: [1m[30m[46m RUN [49m[39m[22m [36mv5.1.2 [39m[90m/work/apps/web[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/no-literals.test.ts [2m([22m[2m3 tests[22m[2m)[22m[33m 1236[2mms[22m[39m
apps/web test:    [32m✓[39m no literal UI strings (CA-1) [2m(3)[22m
apps/web test:      [33m[2m✓[22m[39m finds no literal in apps/web sources[33m 1202[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/login.test.tsx [2m([22m[2m3 tests[22m[2m)[22m[33m 465[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/locale-switcher.test.tsx [2m([22m[2m5 tests[22m[2m)[22m[33m 676[2mms[22m[39m
apps/web test:    [32m✓[39m locale switcher with flags (T41b) [2m(5)[22m
apps/web test:      [33m[2m✓[22m[39m lists flag and name per language, checks the current one and switches the cookie[33m 363[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/backoffice-account.test.tsx [2m([22m[2m1 test[22m[2m)[22m[33m 514[2mms[22m[39m
apps/web test:    [32m✓[39m back office account menu (T41b) [2m(1)[22m
apps/web test:      [33m[2m✓[22m[39m shows username and role, and signs out[33m 509[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/shell.test.tsx [2m([22m[2m4 tests[22m[2m)[22m[33m 461[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/backoffice/overview.test.tsx [2m([22m[2m6 tests[22m[2m)[22m[33m 731[2mms[22m[39m
apps/web test:    [32m✓[39m OverviewPage (spec 004 overview) [2m(2)[22m
apps/web test:      [33m[2m✓[22m[39m shows rps, accepted vs rejected, p99, players by level, reconciliation and dead letters[33m 377[2mms[22m[39m
apps/web test: [90mstderr[2m | test/backoffice/decisions.test.tsx[2m > [22m[2mDecisionsPage (CA-4, CA-9)[2m > [22m[2mloads the next page with the cursor
apps/web test: [22m[39mEncountered two children with the same key, `0b0f1e0a-1c3b-4d5e-8f70-123456789abc`. Keys should be unique so that components maintain their identity across updates. Non-unique keys may cause children to be duplicated and/or omitted — the behavior is unsupported and could change in a future version.
apps/web test: Encountered two children with the same key, `1c0f1e0a-1c3b-4d5e-8f70-123456789abc`. Keys should be unique so that components maintain their identity across updates. Non-unique keys may cause children to be duplicated and/or omitted — the behavior is unsupported and could change in a future version.
apps/web test:  [31m❯[39m [30m[46m web [49m[39m test/client-bundle.test.ts [2m([22m[2m1 test[22m[2m | [22m[31m1 failed[39m[2m)[22m[33m 5076[2mms[22m[39m
apps/web test:    [31m❯[39m client bundle [2m(1)[22m
apps/web test: [31m     [31m×[31m no "use client" module reaches the simulator, undici or a Node built-in[39m[33m 5072[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/simulation/panel.test.tsx [2m([22m[2m7 tests[22m[2m)[22m[33m 1270[2mms[22m[39m
apps/web test:    [32m✓[39m SimulationPanel [2m(3)[22m
apps/web test:      [33m[2m✓[22m[39m starts a run with the values of the form[33m 382[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/backoffice/decisions.test.tsx [2m([22m[2m5 tests[22m[2m)[22m[33m 1379[2mms[22m[39m
apps/web test:    [32m✓[39m DecisionsPage (CA-4, CA-9) [2m(3)[22m
apps/web test:      [33m[2m✓[22m[39m sends the filters to the API[33m 659[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/gannar-icons.test.tsx [2m([22m[2m3 tests[22m[2m)[22m[33m 506[2mms[22m[39m
apps/web test:    [32m✓[39m GANNAR icons (T41e) [2m(3)[22m
apps/web test:      [33m[2m✓[22m[39m both hamburger buttons render exactly design/gannar/icons/menu.svg[33m 389[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/backoffice/players.test.tsx [2m([22m[2m8 tests[22m[2m)[22m[33m 1958[2mms[22m[39m
apps/web test:    [32m✓[39m PlayersPage (CA-4) [2m(2)[22m
apps/web test:      [33m[2m✓[22m[39m shows risk, level badge, score, top signals, requests analysed, balance and exposure[33m 387[2mms[22m[39m
apps/web test:    [32m✓[39m PlayerDetail override (CA-5, CA-6) [2m(3)[22m
apps/web test:      [33m[2m✓[22m[39m lets the operator override the level with a required reason[33m 481[2mms[22m[39m
apps/web test:      [33m[2m✓[22m[39m offers to clear an existing override[33m 396[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/player/crypto.test.ts [2m([22m[2m10 tests[22m[2m)[22m[32m 79[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/player/handlers.test.ts [2m([22m[2m15 tests[22m[2m)[22m[32m 158[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/player/guards.test.ts [2m([22m[2m5 tests[22m[2m)[22m[32m 70[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/player/routes.test.ts [2m([22m[2m5 tests[22m[2m)[22m[32m 138[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/icons.test.ts [2m([22m[2m3 tests[22m[2m)[22m[32m 34[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/betting-logic.test.ts [2m([22m[2m12 tests[22m[2m)[22m[32m 40[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/responsible-gaming.test.tsx [2m([22m[2m3 tests[22m[2m)[22m[33m 327[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/player-shell.test.tsx [2m([22m[2m8 tests[22m[2m)[22m[33m 1754[2mms[22m[39m
apps/web test:    [32m✓[39m player header (T41b) [2m(3)[22m
apps/web test:      [33m[2m✓[22m[39m shows the available balance in the header pill and opens total, held and available[33m 772[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/simulation/manager.test.ts [2m([22m[2m10 tests[22m[2m)[22m[32m 232[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/host-route-coverage.test.ts [2m([22m[2m8 tests[22m[2m)[22m[32m 37[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/simulation/handlers.test.ts [2m([22m[2m11 tests[22m[2m)[22m[32m 93[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/backoffice/rules.test.tsx [2m([22m[2m9 tests[22m[2m)[22m[33m 3637[2mms[22m[39m
apps/web test:    [32m✓[39m RulesPage editor (CA-5) [2m(1)[22m
apps/web test:      [33m[2m✓[22m[39m shows the active rule set in a form built from the schema[33m 635[2mms[22m[39m
apps/web test:    [32m✓[39m RulesPage publishing (CA-5) [2m(2)[22m
apps/web test:      [33m[2m✓[22m[39m requires a reason before it publishes anything[33m 554[2mms[22m[39m
apps/web test:      [33m[2m✓[22m[39m publishes the edited rules with the base version and the reason, then shows success[33m 760[2mms[22m[39m
apps/web test:    [32m✓[39m RulesPage validation and stale versions (CA-5) [2m(3)[22m
apps/web test:      [33m[2m✓[22m[39m flags an invalid field locally and does not call the API[33m 572[2mms[22m[39m
apps/web test:      [33m[2m✓[22m[39m maps API field errors (400) to the field they name[33m 423[2mms[22m[39m
apps/web test:      [33m[2m✓[22m[39m handles a stale version (409): explains, and reloads the current rules on demand[33m 506[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/sportsbook-model.test.ts [2m([22m[2m17 tests[22m[2m)[22m[32m 51[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/pointer-cursor.test.ts [2m([22m[2m2 tests[22m[2m)[22m[32m 15[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/host-routing.test.ts [2m([22m[2m55 tests[22m[2m)[22m[32m 46[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/sportsbook.test.tsx [2m([22m[2m16 tests[22m[2m)[22m[33m 2847[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/api-client.test.ts [2m([22m[2m4 tests[22m[2m)[22m[32m 36[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/bff.test.ts [2m([22m[2m5 tests[22m[2m)[22m[32m 26[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/proxy.test.ts [2m([22m[2m5 tests[22m[2m)[22m[32m 26[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/simulation/limits.test.ts [2m([22m[2m7 tests[22m[2m)[22m[32m 23[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/locale.test.ts [2m([22m[2m6 tests[22m[2m)[22m[32m 32[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/simulation/authenticate.test.ts [2m([22m[2m3 tests[22m[2m)[22m[32m 19[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/route-guard.test.ts [2m([22m[2m5 tests[22m[2m)[22m[32m 10[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/env.test.ts [2m([22m[2m3 tests[22m[2m)[22m[32m 11[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/csp.test.ts [2m([22m[2m4 tests[22m[2m)[22m[32m 8[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/proxy-route.test.ts [2m([22m[2m2 tests[22m[2m)[22m[32m 8[2mms[22m[39m
apps/web test:  [32m✓[39m [30m[46m web [49m[39m test/real-api/real-api.test.ts [2m([22m[2m4 tests[22m[2m)[22m[33m 19840[2mms[22m[39m
apps/web test:    [32m✓[39m simulator over HTTP against the real API (T25 + T05 + T08) [2m(1)[22m
apps/web test:      [33m[2m✓[22m[39m ends a chaos run with zero reconciliation mismatches[33m 5387[2mms[22m[39m
apps/web test: [31m⎯⎯⎯⎯⎯⎯⎯[39m[1m[41m Failed Tests 1 [49m[22m[31m⎯⎯⎯⎯⎯⎯⎯[39m
apps/web test: [41m[1m FAIL [22m[49m [30m[46m web [49m[39m test/client-bundle.test.ts[2m > [22mclient bundle[2m > [22mno "use client" module reaches the simulator, undici or a Node built-in
apps/web test: [31m[1mTestTimeoutError[22m: Test timed out in 5000ms.
apps/web test: If this is a long-running test, pass a timeout value as the last argument or configure it globally with "testTimeout".[39m
apps/web test: [36m [2m❯[22m test/client-bundle.test.ts:[2m53:3[22m[39m
apps/web test:     [90m 51|[39m
apps/web test:     [90m 52|[39m [34mdescribe[39m([32m'client bundle'[39m[33m,[39m () [33m=>[39m {
apps/web test:     [90m 53|[39m   it('no "use client" module reaches the simulator, undici or a Node b…
apps/web test:     [90m   |[39m   [31m^[39m
apps/web test:     [90m 54|[39m     const clientFiles = SOURCE_DIRS.flatMap((dir) => sourceFiles(path.…
apps/web test:     [90m 55|[39m       (file) [33m=>[39m [36m/^['"]use client['"]/[39m[33m.[39m[34mtest[39m([34mreadFileSync[39m(file[33m,[39m [32m'utf8'[39m))[33m,[39m
apps/web test: [31m[2m⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯[22m[39m
apps/web test: [2m Test Files [22m [1m[31m1 failed[39m[22m[2m | [22m[1m[32m37 passed[39m[22m[90m (38)[39m
apps/web test: [2m      Tests [22m [1m[31m1 failed[39m[22m[2m | [22m[1m[32m282 passed[39m[22m[90m (283)[39m
apps/web test: [2m   Start at [22m 17:55:36
apps/web test: [2m   Duration [22m 22.45s[2m (tests 31%, environment 23%, transform 22%, import 14%, setup 10%)[22m
apps/web test: [2m    Isolate [22m [33m38 workers spawned[39m[2m · ~1.08s startup each (spawn + environment, per file)[22m
apps/web test: [2m            [22m [2mat least ~1.65s faster with [22m[33misolate: false[39m[2m — reuses workers across files instead of one per file[22m
apps/web test: Failed
/work/apps/web:
 ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL  web@0.0.0 test: `vitest run`
Exit status 1
