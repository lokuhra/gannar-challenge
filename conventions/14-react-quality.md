# 14 React quality (react-doctor)

Owner rule, 2026-12-18, taken from the method used in `D:\dev\oldproject`. The front is part of the rubric (GANNAR style, performance), so React code is held to a measured bar, not to taste.

## The bar

- `apps/web` keeps a **react-doctor score >= 98** and **zero errors**. Baseline on main 9bf2319: 53/100, 1 error, 16 warnings (`docs/test-evidence/20261218T1613-T41c-react-doctor-baseline-FAIL.txt`).
- Every task that touches `.tsx`/React code **must not lower the score**. Check the changed scope before reporting the task.
- The version is pinned (supply chain, `conventions/05`): **react-doctor 0.9.23**. Bumping it is a decision (D-number), with a fresh baseline.

## Push gate (owner rule, 2026-12-18)

A push is blocked when `apps/web` scores below 98 or has any error:

- **Local:** `.githooks/pre-push` runs `node scripts/check-react-doctor.ts --min 98`. Enable it once per clone with `git config core.hooksPath .githooks` (worktrees share it).
- **CI:** `.github/workflows/react-quality.yml` runs the same script on every push and pull request, so `--no-verify` does not get code past the bar.
- Lowering the minimum or skipping the gate needs the owner's OK and a D-number.

## How to run (container only, `conventions/09`)

```
node scripts/evidence.ts <task> react-doctor -- "scripts\pnpm.cmd dlx react-doctor@0.9.23 apps/web --verbose --no-ami"
node scripts/evidence.ts <task> react-doctor-changed -- "scripts\pnpm.cmd dlx react-doctor@0.9.23 apps/web --verbose --no-ami --scope changed --base main"
```

Save the run as evidence like any test (`conventions/04`).

## How to treat findings

- A finding is a hypothesis: read the code, then fix the root cause. Do not disable a rule or add an inline suppression without a one-line reason in the code and a D-number when it is a whole rule.
- Never trade correctness for the score. Example: an `await` in a loop that must keep the order of money operations stays sequential, documented with a suppression and its reason. Money rules (`conventions/03`) win over any lint rule.
- Rules most relevant here: `rules-of-hooks` (hooks only in `use*` functions), no `fetch` in effects (TanStack Query), no derived state in `useState`/effects, hoisted `Intl` formatters, stable keys (never the array index for lists that change), `Set`/`Map` for lookups in loops, `fetch` responses checked for status, components <= 300 lines, `transition-colors`/`transition-opacity` instead of `transition-all`, `next/link` and `next/image`.
