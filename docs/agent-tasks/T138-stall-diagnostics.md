# T138 (lane A): tooling to find the cause of the latency stalls

Run `git merge main` first. Owner's request. Use the skills supabase-postgres-best-practices and k6-load-testing. Your T135 commit stays on your branch (under review).

Short stalls of a few seconds spoil p99 at 1,000 req/s on the developer PC and already appear at 300 req/s on the demo host; the typical request stays at 6 to 10 ms. Cause not identified (read D167 and the T125, T127, T128 evidence).

Build a script (host Node without dependencies, like loadtest/timeline.ts, which it extends) that runs a k6 scenario and samples every second on the same clock: PostgreSQL wait events and lock waits, checkpoints and autovacuum/analyze (server log or pg_stat views), hold expiry batches, connections per state and API pool queueing, CPU and memory per container and of the Docker VM (pressure stall information if available). It ends with a report that lists the slow seconds and what differs in them from the normal ones. Unit tests for the parsing and correlation. Never changes durability or thresholds. Try it only at a low rate (lane B is running browser tests): the full-rate runs are done later by the supervisor on a quiet machine.

Save runs with `node scripts/evidence.ts T138 <name> -- <command>`, commit on your branch and report. Edit files only with Edit and Write.
