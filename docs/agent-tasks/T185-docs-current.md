# T185: the delivery documents say what is true today (lane B)

Start with `git merge main`. Edit files only with Edit and Write. Documents only: no code change, no load test, no Lighthouse, nothing on the demo server, no push.

Read `README.md`, `README.es.md`, `AI.md`, `docs/brief-compliance.md`, `docs/self-check.md`, `docs/lighthouse.md`, `docs/video-script.md`, `docs/video/` notes and both diagram documents, and fix every statement that is stale against the repository and the saved evidence. The server runs `85fe4b8` (`docs/deployed-verification.md`); load results up to D188; Swagger at `/docs` (D189).

Record in `docs/lighthouse.md` the owner's runs on the deployed `85fe4b8` (2026-12-21, Chrome DevTools, **mobile**, one run each, said as such): performance / accessibility / best practices / SEO: `/` 99/100/100/100, `/live` 100/100/100/100, `/login` 97/100/100/100, back office login 99/100/100/100. No saved report file exists for them; say that too.

Rules: every figure links to its evidence or says it has none; never drop a failed result or a known limitation; do not re-score `docs/self-check.md`; `README.es.md` stays equivalent to `README.md`. Finish with `node scripts/check-links.ts`. Do not edit `docs/publish-check.md` or `scripts/prepare-publish.ts` (another agent has them). Report what you changed and anything you could not verify.
