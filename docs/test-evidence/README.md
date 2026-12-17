# Test evidence

Every test run that counts is saved here by `node scripts/evidence.mjs <task-id> <name> -- <command>`.

File name: `<UTC timestamp>-<task>-<name>-<pass|FAIL>.txt`. Content: command, timestamp, commit, exit code and the full output. Failed runs are kept: they show the history.

Load, chaos and reconciliation runs also add a short `.md` next to the raw output saying which guarantee (CA-n) the run proves and which it does not.
