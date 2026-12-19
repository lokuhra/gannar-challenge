# T93 (lane B): reviewer traffic tool and provider API walkthrough (owner request 2026-12-19)

Goal: do before the reviewers what they are likely to do: create players and throw provider traffic at the public URL.

First `git merge main`. Lane A is measuring latency with k6: **do not start containers** until the supervisor says so (unit tests only; the dev PostgreSQL is not needed). Do not call the public URL.

## 1. `scripts/review-traffic.ts` (dependency-free, host Node 24, like scripts/smoke-public.ts)
`node scripts/review-traffic.ts --url https://host [--players 20] [--rps 20] [--seconds 60] [--only <scenario,...>]`, provider key from env `PROVIDER_KEY` only (never a flag, never printed), operator login from `OPERATOR_USER`/`OPERATOR_PASSWORD` if the reconciliation is read. Contract: contracts/openapi.yaml (`x-provider-key`, `POST /v1/demo/players`, `/v1/wallet/reserve|debit|settle|cancel`). Players get a unique run prefix and an opening balance.
Subcommand-like scenarios, each printing PASS/FAIL with what was expected and what came back, exit 1 on any FAIL:
- create players; happy path reserve -> debit -> settle WON, balance checked to the cent; settle LOST; cancel refunds;
- retries: same reserve/debit/settle/cancel sent twice and N concurrent copies: one money movement, identical stored answer; same key with a different payload is rejected (409);
- out of order: settle before debit, debit after settle; settle for an unknown bet;
- same player, many reserves in the same millisecond with balance for only a few: never negative, accepted total <= balance;
- rules: stake above max, unknown player, insufficient funds: rejected, balance unchanged;
- bad input: missing/wrong key 401, malformed body 400;
- mixed load for `--seconds` at `--rps` (capped, default low) with retries mixed in: counts, p50/p99, 5xx, and every player's final balance equal to what the accepted operations imply.
TDD: the scenario logic in a testable module with a fake HTTP server test (test/review-traffic.test.ts), red run saved first. The tool must work when the API answers a documented 429/503 (report it, retry with the same key, never count it as a money error).

## 2. docs/reviewer-guide.md
A "Provider API walkthrough" section with copy-paste `curl` commands (create player, reserve, debit, settle, the same request again, conflicting payload, cancel) and the expected response of each, taken from the contract and the tests, plus how to run the tool. The key is a placeholder `$PROVIDER_KEY` (sent privately). Link it from README.md and README.es.md.

Run `scripts\pnpm.cmd -r test`, typecheck, `-r lint` (add the script to tsconfig include), save as evidence, COMMIT and report. Edit files only with Edit and Write.
