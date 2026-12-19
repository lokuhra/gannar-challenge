# T122 (lane A): adversarial review of everything since production

Production runs commit 4dac5b4. Run `git merge main` first, then review `git diff 4dac5b4..main` (product and infra code, not evidence files) as an attacker and as a strict reviewer, with fresh eyes, including your own work.

Look for: any path to a duplicated charge, negative balance or broken limit; bets placed before the deploy that change meaning after it (migration 1766016005000, schedule, goal model, pricing); what happens while the deploy runs (old and new replicas, old browser tabs); foreseeable outcomes or positive-EV prices; regressions in the public list latency; deploy.sh and its rollback.

Write the findings and a GO or NO-GO in docs/predeploy-review.md. Do not change code; list fixes for the supervisor. Lane B is running the web e2e: no benchmarks, k6 or crash tests. Commit on your branch and report. Edit files only with Edit and Write.
