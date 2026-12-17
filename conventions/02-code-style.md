# Code style and design

- TypeScript `strict` everywhere, plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`. No `any`, no non-null `!`, `as` only at a validated boundary.
- Descriptive full names (`playerId`, not `pid`). Booleans start with `is`/`has`/`can`. Functions are verbs, types are nouns.
- SOLID, KISS, YAGNI; DRY on the third repetition.
- Layers: route handler (validate and delegate) -> service (business logic) -> repository (SQL). SQL never lives in handlers.
- Small ports (interfaces) injected at the edge; in-memory and Postgres implementations honour the same contract.
- Validate at the boundary into branded types / zod schemas; do not revalidate inside.
- New behaviour extends a union or registry (e.g. a risk rule registry), not scattered `if`s. `switch` over unions is exhaustive (`never` check).
- No hidden side effects: a `get*` never writes.
- Functions ~40 lines, max 4 parameters (else an options object). Files ~300 lines. Max nesting 3 (early returns).
- No dead code, no commented-out code, no `TODO` without a task (`// TODO(T12): ...`), no magic numbers (named constants).
- Comments explain **why**, not what. Public functions have a doc comment. Risk and money decisions cite the spec (`// specs/002-risk.md CA-4`).
- Lint (ESLint, `--max-warnings 0`), Prettier and `tsc --noEmit` must be clean.
