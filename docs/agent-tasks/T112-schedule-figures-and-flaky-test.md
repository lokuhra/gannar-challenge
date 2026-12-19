# T112 (lane A): schedule figures and the slow UTF-8 test

Run `git merge main` first.

1. `test/utf8-text-files.test.ts` takes 4-5 s of its 5 s timeout and fails on a busy machine. Make it fast (measure why it is slow) while still checking every file it checks today. Prove it still fails on a bad file.
2. Find every statement in AI.md, README.md, README.es.md, specs/ and docs/ (not docs/test-evidence or the historical logs) that no longer matches T107-T110: 144 slots, 3 days cycle, one match in play, goals per match, deploy order. Correct them.
3. Lane B is running the web e2e at the same time: run no benchmarks, k6 or crash tests. Save runs with `node scripts/evidence.ts T112 <name> -- <command>`, commit on your branch and report. Edit files only with Edit and Write.
