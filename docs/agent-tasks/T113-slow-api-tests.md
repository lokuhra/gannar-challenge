# T113 (lane A): API tests that time out on a busy machine

Run `git merge main` first.

`apps/api` test/demo/fixtures.test.ts and t47b-generator.test.ts take 2.6-2.9 s alone and hit the 5 s timeout when another run shares the machine. Measure where the time goes (ten live matches made the schedule and pricing work heavier: check whether the product itself does avoidable work, which also matters for the public list). Fix the cause; if the time is inherent to what the test proves, give that test its own longer timeout and say why in a comment. No assertion or case may be removed. Look for other tests above 1.5 s alone and handle them the same way.

Lane B is running the web e2e: no benchmarks, k6 or crash tests. Save runs with `node scripts/evidence.ts T113 <name> -- <command>`, commit on your branch and report. Edit files only with Edit and Write.
