# Is the repository safe to publish? (T115, redone on the clean copy in T184, 2026-12-21)

**Verdict: no real secret found, and the clean copy installs, type-checks, lints, tests and builds both images. Publishing can leak no credential. What is left is what a stranger can read about people and machines (below), and two points where the repository disagrees with itself (O1, O2).** Nothing was pushed, deployed or sent out.

## The copy
Built by `node scripts/prepare-publish.ts --out <new dir>`: one branch (`main`), no tags, no remote, history rewritten. `--branch <name>` copies another branch before it is merged. Removed from the whole history, and checked absent:

| Was | Removed |
|---|---|
| P1 third-party screenshots and icons of gannar.com | `design/gannar/reference*`, `design/gannar/reference/`, `design/gannar/icons/` |
| P2 the challenge brief (see O1) | the `prueba-tecnica-...pdf` |
| P3 third-party skills without licence text | `.claude/skills/` except `loop-task` |
| P8 harness settings | `.claude/settings.json` |

## Checks run on the copy (`docs/test-evidence/*-T184-*`)

| Check | Result |
|---|---|
| gitleaks, all commits | 531 `generic-api-key` hits, none real: 520 a React "duplicate key" warning with a test UUID in saved logs, 9 constants in test files, 2 a test value in a saved failing run. It skips merge diffs; the pattern pass covers them |
| trufflehog, offline | 5 `Postgres`, 0 verified: local development and test connection strings |
| Own patterns over every commit, merge diffs and messages (private keys, cloud and provider tokens, JWT, the 48-hex secret `deploy.sh` generates, connection strings) | No key or token. 11 files with connection strings: development passwords, placeholders, or a dead port in a test |
| `check-links` | 37 files, 786 relative links, 0 broken |
| `install --frozen-lockfile`, `-r typecheck`, `-r lint`, `-r test` | pass; 5 web tests skipped on purpose (they compare with the removed icons) |
| Web image | builds, `GET /` 200 |
| API image | builds, `/ready` 200 and one reserve accepted. The check script failed first (`*-T184-api-image-FAIL.txt`): it was out of date with the migrations and the production variables, and is fixed |

Not checked: the server's own `infra/prod/.env` (not in the repository), every screenshot one by one, the licences of the upstream skill repositories (offline), Playwright end-to-end and load tests.

## Needs the owner's decision

| # | Point | Where |
|---|---|---|
| O1 | **The brief: D019 says it stays and becomes public; the script, `CLAUDE.md` and other documents say it is not part of the public copy.** This copy is built without it. To follow D019, build with `--keep-brief` and correct those sentences; otherwise record a decision that replaces D019 | `docs/decisions.md` (D019), `scripts/prepare-publish.ts` |
| O2 | `THIRD_PARTY_NOTICES.md` says `skills-lock.json` records the skills' licences. It records none. Proposed: say "source repositories and commits" | `THIRD_PARTY_NOTICES.md`, `skills-lock.json` |

## Still visible in the copy
Values are not repeated here. "Evidence" = `docs/test-evidence/`. A file can be edited, but the old version stays in history unless the script rewrites it.

| # | What a stranger sees | Where | Proposed |
|---|---|---|---|
| V1 | The author's name and work e-mail (company domain) on every commit. No file contains either | git metadata | Owner's decision taken: keep the author as it is |
| V2 | The server's user name and home path, and its LAN address. Private address, not reachable from outside | Evidence only: the `*bosgame*` deploy and measurement logs, `*-T59-latency-public-from-bosgame-*`, `*-T159-failover-deployed-*` (about 30 files) | Accept, or ask for a redaction step in the script |
| V3 | The server's host name (BOSGAME) | `README.md`, `README.es.md`, `IMPLEMENTATION_PLAN.md`, `docs/decisions.md`, `docs/diagrams/` (also the SVGs) and other documents and task files under `docs/`, `specs/005`, `conventions/10`, `infra/prod/`, `scripts/deploy-bosgame.ts`, `scripts/verify-deploy-ops.ts`, `test/deploy-bosgame.test.ts`, about 90 evidence files, commit messages | Accept |
| V4 | The Windows user name, inside local paths | About 150 evidence files, `docs/agent-tasks/T165-public-copy-check.md` | Accept, or redaction step (many more files than the 2 first reported) |
| V5 | Local folder layout (`D:\dev\...`) | `.claude/skills/loop-task/SKILL.md`, `conventions/10`, `12`, `14`, `specs/005`, `IMPLEMENTATION_PLAN.md`, `docs/agent-tasks/T184-publish-copy.md`, evidence | Accept |
| V6 | Names of the owner's other projects, and their running containers. `docs/ai-log.md` says deploy patterns were reused from one | `.claude/skills/loop-task/SKILL.md`, `conventions/14`, `specs/005`, `docs/decisions.md`, `docs/ai-log.md`, `IMPLEMENTATION_PLAN.md`, `infra/prod/docker-compose.yml`, `scripts/launch-agent.ts` (session name); containers: `*-T18-measure-*`, `*-T24a-merged-main-FAIL.txt`, `*-T159-failover-deployed-*` | Accept if those projects may be named; confirm the reuse is allowed |
| V7 | Mentions of removed files (no broken link): the GANNAR reference screenshots and icons, the brief's file name | Comments and tests in `apps/web/` (`components/`, `e2e/`, `test/`), `apps/web/Dockerfile.dockerignore`, `IMPLEMENTATION_PLAN.md`, `docs/decisions.md`, `docs/agent-tasks/`, `docs/brief-compliance.md`, `docs/security-review.md`, `specs/001`, `CLAUDE.md`, `conventions/`, evidence | Accept: each says or implies the file is not included. The end-to-end comparisons return early when the image is missing |
| V8 | That the work was done with AI agents: prompts, agent rules, task files | `CLAUDE.md`, `PROMPT.md`, `AI.md`, `conventions/`, `docs/agent-tasks/`, `docs/ai-log.md` | Intended: the challenge asks for AI use |

No mention of other candidates was found. No phone, national ID or tax ID numbers were found in T115; not searched again. Public host names are the demo's own, and the demo passwords in the README are public on purpose.

## Licences kept
Montserrat is under the OFL and attributed; the GANNAR wordmark and tokens are attributed and required by the brief.
