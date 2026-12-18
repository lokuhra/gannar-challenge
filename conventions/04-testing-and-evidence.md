# Testing and test evidence

- Development is test-first (`conventions/13-tdd.md`): the failing run is saved before the passing one.
- Every behaviour change ships with its test; every fixed bug ships with a test that reproduces it. **Never weaken or delete a test to make it pass.**
- Test names describe behaviour. Structure: arrange / act / assert.
- Layers: unit (pure logic: risk rules, state machine, money maths), integration (real PostgreSQL, one schema or database per test file), end-to-end (Playwright, fixed locale, wait for hydration), load (k6), chaos (kill/restart the service mid-run).
- **Every acceptance criterion in a spec cites at least one test** (`CA-4` appears in the test name or a comment). A check fails if one has none.
- **Every test run that counts is saved.** Run it through `node scripts/evidence.ts <task-id> <name> -- <command>`; it writes `docs/test-evidence/<timestamp>-<task>-<name>-<pass|FAIL>.txt` (command, commit, exit code, full output). Evidence files are committed with the task. Failed runs are kept too: they show the history.
- Load and chaos results are also summarised in `docs/test-evidence/` (k6 summary JSON + a short `.md` stating which guarantees it proves and which it does not).
- A task is done only when its verification command passes **and** its evidence file is committed.
- Money guarantees must be tested by: concurrent requests of one player (same millisecond), retry storms with identical `reserveId`, replay after restart, settle-before-debit, crash mid-batch with 20,000 results, and a final reconciliation (`sum(ledger) == balance`, balance >= 0, exposure within limits).
