# AI usage

Required deliverable (CA-15). This file is the summary. The entry written after each task (asked, kept, discarded, verified, with its evidence files) is in [`docs/ai-log.md`](docs/ai-log.md).

## Tools

- **Claude Code** wrote almost all of the code, tests, diagrams and documents. Models: Claude Opus for the supervisor and for the tasks where a bug is disqualifying (money, idempotency, concurrency, crash durability, risk rules, auth, tuning, AWS design); Claude Sonnet for the rest.
- **Skills** for NestJS, Fastify, PostgreSQL, React, k6, diagrams, TDD and review, listed in [`CLAUDE.md`](CLAUDE.md) and pinned in `skills-lock.json`.
- **Checks the agents ran:** Vitest, Playwright with axe, k6 in a pinned image, react-doctor, nestjs-doctor, Redocly, mermaid-cli, `pnpm audit`, the public AWS price list.

## How the work was organised

Three kinds of session ([`conventions/10`](conventions/10-loop-and-autonomy.md), [`conventions/12`](conventions/12-models-and-orchestration.md), D011, D013, D014, D017):

- **Supervisor** on `main`: specs, the frozen OpenAPI contract, the plan, one task at a time to each lane, review of evidence and diffs, merges.
- **Lane A** (backend, database, load tests, infrastructure) and **lane B** (web, simulator, UI, diagrams), each in its own git worktree.

The git history shows it: 300 commits by the time of this pass, with the model in each commit trailer.

The owner set the requirements, the stack, the deploy target, the UI reference screens and the working rules (TDD, quality gates, token budget, lanes), and reviewed the running product. Choices inside the specs were made by the agents and written down with the discarded options in [`docs/decisions.md`](docs/decisions.md).

## Prompts that worked

- **A standing prompt in a file, not in chat** ([`PROMPT.md`](PROMPT.md)): "take the first unchecked task of your lane", "write the test of the acceptance criterion first and save its failing run", "never tick anything that is red", "decide with the safest simple option, record it, and continue".
- **One fresh session per task** with a short message naming the task and the limits of the moment, for example: "single test files and typecheck only, the supervisor is measuring on this machine".
- **Hard prohibitions stated once:** no push or deploy without permission, the JS toolchain only in a container, never weaken a test or a money rule.
- **Asking for the test to be able to fail:** "show it against a naive implementation". This found more than any instruction to "be careful".
- **Review with a fresh context** (spec and security), with each real finding turned into a test-first task.

## Answers discarded

| Proposed or first tried | Why it was discarded |
|---|---|
| Redis locks or in-memory queues for money | A second source of truth, lost on a crash (D007) |
| Parking an early settle until its debit arrives | A bet could stay pending forever; implicit debit instead (D008) |
| Trusting the API's own reconciliation in the crash test | It said OK while 613 bets had been paid twice (D116) |
| Tuning pools and PostgreSQL, relaxing durability, for the p99 of 1.1 s | Measured and rejected; the cause was the hold-expiry batch (D118) |
| Moving the decision row out of the wallet lock | Faster, but decision and money would no longer commit together |
| `DB_POOL_MAX` changes and WAL warm-up to fix failover p99 | Inside the run-to-run spread; the target is reported as not met (D147) |
| Changing code for the public p99 from 76 samples | The p99 was a single request; a measurement that splits the path came first (D148) |

## What the AI got wrong, and what caught it

| Mistake | Caught by |
|---|---|
| The player web server let any visitor move any player's money | Security review (D913) |
| The API connected to the database as its owner | Security review (D124) |
| The login limit could be passed with parallel requests | Security review, reproduced by a failing test (D149) |
| A very long accumulator answered `500` | Spec review (D123) |
| Lost replicas cost 20-27% of requests: the proxy retried POSTs with an empty body | Chaos test and the proxy log (D119) |
| A simulator run against the real API passed without checking anything | Reading the result; non-empty assertions added (T24a) |
| The bet page could place at a price the player had not seen, and a retried bet could be placed twice | Using the live UI and review (D929, D930) |

## How each thing was verified

- **Test first** for behaviour: the failing run is saved before the passing one (`docs/test-evidence/*-red-FAIL.txt`). Failed runs are never deleted. Exceptions, such as documents and some component tests, are said so in the log.
- **Every money test ends in a reconciliation**, and the races and crashes are also run against a naive implementation to prove the test can fail.
- **Load, chaos and crash runs** with k6 and `SIGKILL`, saved with their thresholds, including the ones that fail.
- **The supervisor** read the evidence and the risky part of each diff before merging.

## Not verified

- The `es` and `pt` texts have no native-speaker review.
- The AWS design and its cost are not deployed or load tested.
- A host power loss was not tested.
- The full-rate k6 suite was last run before the later money-path changes; after them only runs at 30% of the rate (see the README, "Known limitations").
- The `.drawio` file was checked as XML and through its exports, not opened in draw.io.
