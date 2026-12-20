# T131 (lane B): adversarial review of lane A's money-path change (read-only)

Review commit 7f79a94 (branch loop-a/phase-0, `git show 7f79a94`, read files with `git show 7f79a94:<path>`; do not merge it): migration 1766016006000_liability-single-wait.sql, its test and D168. It changes how wallet_reserve waits on event_liability rows.

Look for any path to: an event or player limit exceeded under concurrency, a double count or lost release of liability, a negative value, a duplicated charge, a new deadlock (reserve against reserve, expiry, settle, cancel, rule change, K=8 shards), a different reject reason or stored decision than before, a migration unsafe to apply while old replicas serve, or a test that would pass without the fix. Compare the new function with the previous definition line by line.

Write findings with severity and GO or NO-GO in docs/review-t127.md, commit on your branch and report. Change no product code. Lane A is working on this machine: run no stack, load or e2e. Edit files only with Edit and Write.
