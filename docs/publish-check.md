# Is the repository safe to publish? (T115, 2026-12-19)

**Verdict: no real secret found. Publishing can leak no credential, but two content items (third-party material, the brief) and the personal and infrastructure names below need the owner's decision first.** Nothing was rewritten, deleted, published or sent out.

## What was checked
- Every object reachable from the three local refs (`main`, `loop-a/phase-0`, `loop-b/phase-0`), merge results and commit messages included, with our own patterns: tokens, private keys, connection strings, env assignments, e-mails, IPs, host names, user names, local paths, other projects, phone or ID numbers.
- `gitleaks git --log-opts=--all --redact` and `trufflehog git --no-verification`, both in containers with `--network none`. Gitleaks skips merge diffs (369 commits scanned); the pattern pass above covers them.
- Files read or looked at: env files, the brief PDF, a sample of the GANNAR reference screenshots, third-party notices, `skills-lock.json`.
- Not checked: the server's own `infra/prod/.env` (not on this machine's repository; no 48-hex string, the shape `deploy.sh` generates with `openssl rand -hex 24`, appears in history), every screenshot one by one, and the licences of the upstream skill repositories (offline).

## Secrets: none real

| Scanner hit | What it is |
|---|---|
| gitleaks, 390 `generic-api-key` | 382 are a React "duplicate key" warning with a test UUID in saved test logs; the rest are constants in test files (`apps/api/test/demo/*`, `loadtest/k6/test/public-plan.test.ts`, `test/latency-probe.test.ts`) |
| trufflehog, 6 `Postgres` (0 verified) | Local development and test connection strings (`scripts/pnpm.cmd`, `apps/api/test/db/test-database.ts`, `apps/web` e2e, `scripts/verify-api-image.ts`) and an example in a skill file |
| JWT-shaped strings | Unsigned-payload test bet tickets in `docs/test-evidence/20261219T0215-T69-web-red-FAIL.txt` |
| `infra/dev/stack-operators.env` | argon2id hashes of the demo passwords that are public on purpose |
| `.env` files | Only `.env.example`, `infra/prod/.env.example` (empty values) and the file above were ever committed |

## Findings

Commit = the first commit that added the material. Removing anything from a public repository needs a history rewrite (or a fresh repository), because the whole history is published: that is the owner's call.

| # | Finding | Where (path, commit) | Risk | Proposed fix |
|---|---|---|---|---|
| P1 | Screenshots of gannar.com with third-party material: casino game artwork and provider names, team and league data, truncated nicknames of other players in the live winnings ticker. `THIRD_PARTY_NOTICES.md` covers only the wordmark, tokens and font | `design/gannar/reference-home-sidebar.png`, `reference-header.png` (`e9dc0de`), `reference-currency-menu.png` (`90c5975`), `reference-loading.png` (`0bba333`), `design/gannar/reference/screens/` (`d9cea9c`); icons copied from the site's markup, `design/gannar/icons/` (`f4c738c`) | Medium: we have no right to redistribute it | Leave the screenshots out of the public history; keep the icons only with a notice line, or replace them |
| P2 | The challenge brief (company document with its requisition number) | `prueba-tecnica-senior-fullstack-developer-gannar-req-2026-0010.pdf` (`5b2f997`) | Medium: not ours to publish, and it hands the test to other candidates | Ask GANNAR; if not allowed, leave it out of the public history and keep `specs/001` |
| P3 | Vendored third-party skills without their licence text. Only three `SKILL.md` declare MIT; `THIRD_PARTY_NOTICES.md` says `skills-lock.json` records the licences and it records none | `.claude/skills/` except `loop-task` (`5b2f997` and later) | Medium: redistribution without the licence notice | Leave `.claude/skills/` out (the product does not need it), or add each upstream licence after checking it; correct the sentence in the notices |
| P4 | Server user, host name, LAN address and home path | `docs/test-evidence/*bosgame*` (the `--server` argument and home path in deploy commands and logs; from `9bf2319`), `BOSGAME` in README, plan, decisions, diagrams, `infra/prod/bosgame/`, `scripts/deploy-bosgame.ts` and several commit messages | Low: private LAN address, not reachable from outside | Accept, or replace user and address with placeholders in the files (history keeps them without a rewrite) |
| P5 | Windows user name in command lines | `docs/test-evidence/20261218T0027-T29-aws-cost-pass.txt` (`9e95e6c`), `20261218T1747-T48a-aws-cost-pass.txt` | Low | Accept or redact |
| P6 | Names and paths of the owner's other projects, and their running containers | `docs/test-evidence/20261218T1142-T18-measure-baseline.md` (`f20d2d1`), `docs/ai-log.md`, `.claude/skills/loop-task/SKILL.md` (`5b2f997`), `conventions/10` (`5b2f997`), `conventions/14` (`7c1e190`) | Low to medium, depending on whether those projects are private (the log also says deploy patterns were reused from one of them: confirm that is allowed) | Replace the names with "another project"; confirm the reuse |
| P7 | The owner's work e-mail (company domain) is the author and committer of every commit; it appears in no file | git metadata, all commits | Owner's choice: it becomes public | Publish as is, or rewrite authorship to a personal or no-reply address before publishing |
| P8 | `enableAllProjectMcpServers: true` and enabled plugins travel with the repository | `.claude/settings.json` | Low: whoever opens the clone with Claude Code gets those settings proposed | Remove the key before publishing |

## Clean
- No file over 5 MB (largest: 2.0 MB, a chaos-test log; packed history 82 MiB).
- No phone, national ID or tax ID numbers. No public IP address other than documentation ranges and `1.2.3.4` in tests.
- Public host names are the demo's own. The demo passwords in the README are public on purpose.
- Montserrat is under the OFL and attributed; the GANNAR wordmark and tokens are attributed and required by the brief.

## Quality gate on the same code
react-doctor: pass. nestjs-doctor: 100/100 after removing a useless `async` in `risk.repository.ts`. Four `info` notes about unused module exports are left: they are not scored, and at least `MetricsService` is used by other modules (false positive). Runs: `*-T115-quality-gate-*`, `*-T115-typecheck-lint-pass.txt`, `*-T115-risk-tests-pass.txt`.
