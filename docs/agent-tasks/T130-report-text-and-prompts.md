# T130 (lane B): two small findings of an outside review

Run `git merge main` first. Lane A is measuring on this machine: run only focused unit tests and lint, no e2e, builds of the stack or load.

1. The k6 reports print "Does not prove: behaviour on the multi-replica stack" for runs that did use it (loadtest/k6/src/report.ts or where the text lives; lane A is editing loadtest/expiring.ts, do not touch it). Say what each run really used. Red test first. Do not edit saved evidence.
2. AI.md: add a few literal prompts that worked (take them from PROMPT.md, docs/agent-tasks/ and docs/ai-log.md; invent none, include nothing personal or secret), or link where they are.
3. Save runs with `node scripts/evidence.ts T130 <name> -- <command>`, commit on your branch and report. Edit files only with Edit and Write.
