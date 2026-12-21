# T182: clear two Lighthouse warnings of the owner's run (lane B)

Start with `git merge main`. Edit files only with Edit and Write. No push, no deploy. Measure as in [T179](T179-lighthouse.md) (only the page under work, 3 runs; all pages once at the end).

The owner ran Lighthouse on the deployed `7f56b0c` (mobile and desktop, `/`) and wants these gone. Both are unscored, so the bar is: **the warning shrinks or disappears and no median drops**, not that a score rises.

1. **Legacy JavaScript, 14 KiB** (`Array.prototype.at`, `flat`, `flatMap`, `Object.fromEntries`, `Object.hasOwn`, `trimStart`, `trimEnd`): Next's polyfill module. You cleared it with a stub in T179 and reverted it for lack of gain; bring it back, and say in the decision which browsers lose support.
2. **Unused JavaScript, about 78 KiB** on `/` (React, menus, validation): load on demand what is not visible at load (header menus, drawers, bet slip panel, combos), with `next/dynamic`. No flash, no layout shift, keyboard and screen-reader behaviour unchanged, nothing removed. Do not rewrite the contract schemas. Stop when a change gains nothing.

Leave the back/forward cache warning: `no-store` stays.

Follow `conventions/13`. At the end, once: `scripts\pnpm.cmd -r typecheck`, `-r lint`, `-r test`, react-doctor with no findings (`--no-telemetry`) and the whole e2e suite, saved as evidence. Run e2e from your worktree and do not commit regenerated screenshots. Add the before and after figures to `docs/lighthouse.md`, one commit per change, and report to the supervisor.
