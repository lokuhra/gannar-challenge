# T99 (lane A): follow-ups from the independent review of T97 (verdict GO)

Stay on your branch. TDD, red run saved first. Containers allowed; no public URL.

1. (Medium) The drain rate and the release bound in specs/003 are wrong: a run stops after 80 batches and waits for a later tick, and a run over 5 s skips its own next tick, so the rate can fall to about 200 holds/s. Fix: while the last batch was full, continue without waiting for the next tick (keep the pause and give up the lock if you prefer to loop through runs), and correct the documented rate and bound with what you measure.
2. (Medium-low) Document in spec 003 and the README known limits (en/es) that never-debited holds arriving faster than the drain rate grow a backlog without limit: limits then reject more (fails closed), and give the rate.
3. (Low) Shutdown: `onModuleDestroy` sets a stop flag checked between batches, so a backlog cannot hold shutdown past SHUTDOWN_TIMEOUT_MS.
Run the full `-r test`, typecheck, lint, check-quality, the crash test, and the before/after `hot-event` measurement once to show the gain is kept; `down -v`, COMMIT and report. Edit files only with Edit and Write.
