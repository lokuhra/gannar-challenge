# T173b (lane A): two low findings of the T173 review

Edit files only with Edit and Write. `git merge main` first (T173 is merged there). No load tests.
1. With `idleTimeoutMillis: 0` a silently half-open connection stays in the pool until a request uses it and fails once. Bound it: set TCP keepalive on the pg pool options (`keepAlive: true`, with a short initial delay such as 10 s) for the API pool (and the risk/expirer clients if they use their own options), documented in D185 or a new decision. A test that reads the pool options the app builds.
2. Pin the warm-up error path: a test where a statement fails between BEGIN and ROLLBACK (for example revoke or a forced error) and the client is destroyed (`release(true)`), never returned to the pool inside a transaction, and the replica still starts.
3. Full check (lint, typecheck, all tests, nestjs-doctor >= 98) on the committed tree with evidence via `node scripts/evidence.ts T173b <name> -- <command>`; counts non-zero. Commit and report.
