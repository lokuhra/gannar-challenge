# Testing and test evidence

- Development is test-first (`conventions/13-tdd.md`): the failing run is saved before the passing one.
- Every behaviour change ships with its test; every fixed bug ships with a test that reproduces it. **Never weaken or delete a test to make it pass.**
- Test names describe behaviour. Structure: arrange / act / assert.
- Layers: unit (pure logic: risk rules, state machine, money maths), integration (real PostgreSQL, one schema or database per test file), end-to-end (Playwright, fixed locale, wait for hydration), load (k6), chaos (kill/restart the service mid-run).
- **Every acceptance criterion in a spec cites at least one test** (`CA-4` appears in the test name or a comment). A check fails if one has none.
- **Every test run that counts is saved.** Run it through `node scripts/evidence.ts <task-id> <name> -- <command>`; it writes `docs/test-evidence/<timestamp>-<task>-<name>-<pass|FAIL>.txt` (command, commit, exit code, full output). Evidence files are committed with the task. Failed runs are kept too: they show the history. The console only shows a digest: the last lines of the output, plus the failure lines when the run fails. To find a detail, grep the evidence file; do not print it whole (token budget). Set `EVIDENCE_FULL=1` only when the whole output is needed.
- Load and chaos results are also summarised in `docs/test-evidence/` (k6 summary JSON + a short `.md` stating which guarantees it proves and which it does not).
- A task is done only when its verification command passes **and** its evidence file is committed.
- **Checks per task type** (owner decision 2026-12-18, to speed up the loops; nothing is dropped, the heavy runs move to the merge):

  | Task type | The lane runs before reporting | The supervisor runs at merge on `main` |
  |---|---|---|
  | UI, i18n, diagrams, docs (lane B) | root + workspace typecheck, lint, test, web e2e for the touched pages, `check-quality.ts` | everything (full main verification, including smoke-prod) |
  | Money, risk, API, DB, BFF money routes (lane A, or any task with a money exception) | root + workspace typecheck, lint, test, `check-quality.ts`, smoke-prod, T15 crash test, k6 at 30% with reconciliation | everything, plus the full web e2e |

  - A task that touches both kinds runs both lists.
  - Red runs and the TDD order do not change.
  - No task merges to `main` without the full main verification passing.
  - Crash tests and k6 never run in both lanes at the same time. A lane that needs one first checks that the other lane's stack is down (`docker ps`) and waits if it is not.
- Money guarantees must be tested by: concurrent requests of one player (same millisecond), retry storms with identical `reserveId`, replay after restart, settle-before-debit, crash mid-batch with 20,000 results, and a final reconciliation (`sum(ledger) == balance`, balance >= 0, exposure within limits).
