# 14 Code quality doctors (react-doctor, nestjs-doctor)

Owner rule, 2026-12-18, taken from the method used in `D:\dev\oldproject` and extended to the API. The front and the backend are held to a measured bar, not to taste, and a push that misses it does not go up.

## The bar

| Target | Tool (pinned, `conventions/05`) | Bar | Baseline on main |
|---|---|---|---|
| `apps/web` | react-doctor 0.9.23 | **zero findings** (no error, no warning) | 53/100, 1 error, 16 warnings (`docs/test-evidence/20261218T1613-T41c-react-doctor-baseline-FAIL.txt`) |
| `apps/api` | nestjs-doctor 0.9.10 | **score >= 98 and zero errors** | 89/100, 5 errors, 6 warnings, 4 info (`docs/test-evidence/20261218T1621-T41d-nestjs-doctor-baseline-FAIL.txt`) |

- Every task that touches React or NestJS code **must not add findings**. Run the gate before reporting the task.
- **Both run offline** (`--no-telemetry`). react-doctor computes its 0-100 score only through a remote score API, so we do not use its score: the owner asked for >= 98, and zero findings is stricter and sends nothing out. nestjs-doctor computes its score locally; its anonymous telemetry is on by default and is always turned off.
- Bumping a version is a decision (D-number), with a fresh baseline.

## Push gate (owner rule, 2026-12-18)

- **Local:** `.githooks/pre-push` runs `node scripts/check-quality.ts` (both doctors). Enable it once per clone with `git config core.hooksPath .githooks` (worktrees share it).
- **CI:** `.github/workflows/code-quality.yml` runs the same script on every push and pull request, so `--no-verify` does not get code past the bar.
- Lowering a bar or skipping the gate needs the owner's OK and a D-number.

## How to run (container only, `conventions/09`)

```
node scripts/evidence.ts <task> quality-gate -- "node scripts/check-quality.ts"
node scripts/check-quality.ts react     (only apps/web)
node scripts/check-quality.ts nest      (only apps/api)
```

Save the run as evidence like any test (`conventions/04`). `--scope changed` does not work inside the container (a worktree's `.git` points to a host path), so the full scan is the check.

## How to treat findings

- A finding is a hypothesis: read the code, then fix the root cause. Do not disable a rule or add an inline suppression without a one-line reason in the code, and a D-number when it is a whole rule.
- Never trade correctness for the bar. An `await` in a loop that must keep the order of money operations stays sequential, documented with a suppression and its reason. Money rules (`conventions/03`) and security rules (`conventions/05`) win over any lint rule.
- React rules most relevant here: `rules-of-hooks` (hooks only in `use*` functions), no `fetch` in effects (TanStack Query), no derived state in `useState`/effects, hoisted `Intl` formatters, stable keys (never the array index for lists that change), `Set`/`Map` for lookups in loops, `fetch` responses checked for status, components <= 300 lines, `transition-colors`/`transition-opacity` instead of `transition-all`, `next/link` and `next/image`.
- NestJS rules most relevant here: no business logic in controllers (move branches to a service), no repository injected into a controller (service layer), every public endpoint explicitly marked as public (`@Public()` or equivalent that the tool recognises) while everything else stays guarded, no unused module exports, no `async` without `await`.
