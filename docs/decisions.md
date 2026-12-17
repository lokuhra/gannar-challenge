# Decisions

Every decision numbered, with reason and discarded alternatives. Autonomous loops add theirs here.

Format:

```
## Dxxx - short title (YYYY-MM-DD, Txx)
**Context:** what was missing or ambiguous.
**Decision:** what was chosen.
**Alternatives discarded:** which and why.
**How to revert:** what would change.
```

---

## D001 - Repository language is English; UI via i18n en/es/pt (2026-12-17, setup)
**Context:** owner asked for no Spanish word in code or comments, and i18n in English, Portuguese and Spanish.
**Decision:** everything in the repo is English (also docs, specs, commits). Spanish and Portuguese only in locale files. Rule lives in `conventions/01-language-and-i18n.md`.
**Alternatives discarded:** Spanish docs/commits as in the base method (conflicts with the owner's request).
**How to revert:** edit conventions/01 and translate the docs.

## D002 - Method copied from another-project, adapted to Node/TypeScript (2026-12-17, setup)
**Context:** owner wants the same Ralph-loop method, with every test saved.
**Decision:** `CLAUDE.md` + `conventions/`, `PROMPT.md`, `loop-task` skill, `IMPLEMENTATION_PLAN.md`, `opusplan`, JS toolchain only in a container, plus `scripts/evidence.mjs` which saves every counted test run under `docs/test-evidence/`.
**Alternatives discarded:** copying the Rust tooling (not used here).
**How to revert:** n/a.

## D003 - Skills added (2026-12-17, setup)
**Decision:** installed `fastify-best-practices` (mcollina), `vercel-react-best-practices` (vercel-labs), `k6-load-testing` (sickn33), `aws-architecture-diagram` (awslabs), pinned in `skills-lock.json`; content scanned for suspicious instructions. Playwright skill install did not complete; Playwright is driven directly (it is in the dev container).
**Alternatives discarded:** installing every search hit (unvetted authors).
