# T132 (lane B): adversarial review of lane A's advisory lock (read-only)

Review commit 9f79a12 (branch loop-a/phase-0; `git show 9f79a12`, `git show 9f79a12:<path>`; do not merge it): migration 1766016007000, its tests, D169, spec 003 CA-7c.

Look for: any deadlock across reserve, debit, settle, cancel, expiry of holds and inbox, drain, closing lock, rule change, demo and top-up paths (check the stated order reserveId -> player closing -> operations key -> wallet -> bet -> event_liability against every function as finally defined); advisory key collisions with other advisory locks (4071219, 'closing:'); any path still taking a wallet or bet without the reserveId lock and racing; replay and idempotency answers changed; lock waits that could exhaust the pool under retries; safety of applying the migration while old replicas serve (old functions without the lock next to new ones); tests that would pass without the fix.

Write findings with severity and GO or NO-GO in docs/review-t129.md, commit on your branch and report. Change no product code. Run no stack, load or e2e. Edit files only with Edit and Write.
