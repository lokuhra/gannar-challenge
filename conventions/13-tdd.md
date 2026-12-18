# Test-driven development (owner rule, 2026-12-17)

Every behaviour is built **red -> green -> refactor**, and the evidence proves the order.

1. **Red:** write the test for the acceptance criterion (spec CA-n) first. Run it and save the failing run:
   `node scripts/evidence.ts <task> <name>-red -- <test command>`
   The file `...-<task>-<name>-red-FAIL.txt` must show the new test failing **for the expected reason** (missing behaviour or wrong result), not a compile error in unrelated code or a broken setup.
2. **Green:** write the minimum code that makes it pass. Save the passing run:
   `node scripts/evidence.ts <task> <name> -- <test command>`
3. **Refactor:** clean up with the tests green; re-run and save if code changed.
4. Repeat per acceptance criterion. Small cycles; one CA (or one rule/edge case) per cycle.

Rules:
- A task is not done without at least one `-red-FAIL` evidence file committed **before or in the same commit** as its green evidence, for every CA it covers. The supervisor checks this before merging.
- Bug fixes start with a red test that reproduces the bug.
- Never change a test to make it pass unless the test itself was wrong; then say so in the commit and in `docs/decisions.md`.
- Exceptions (no red step required): pure scaffolding/config with nothing to assert yet, diagrams and docs, generated files. State the exception in the task's loop-log line.
- UI: component tests (Testing Library) red first; Playwright e2e written before wiring the flow end to end.
- Concurrency, idempotency and crash tests must fail against a deliberately naive implementation or a disabled guard at least once (record it in the red evidence), to prove the test can detect the bug it guards against.
