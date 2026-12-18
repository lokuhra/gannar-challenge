Deliberately naive versions of T05 and T06 functions (conventions/13: concurrency, idempotency and
out-of-order tests must be shown to fail against a naive implementation at least once).

They are NOT migrations and are never applied by the app or the normal test run. To reproduce a
naive red run, copy one file into apps/api/db/migrations as 1766016000900_naive.sql, run the
command listed in its header through scripts/evidence.ts, then delete the copy.
