-- Up Migration

-- Fixed-window counters of the back-office login limiter (conventions/05), shared by every API
-- replica (T40a, security review L2: an in-memory limiter let an attacker multiply the allowed
-- attempts by the number of replicas). One row per key: `f:<client>:<sha256 of the account>` counts
-- failures, `a:<client>` counts attempts. Rows are disposable: expired windows are swept by the
-- limiter itself. Not an append-only table; it holds no money.
CREATE TABLE login_rate_windows (
  key        text PRIMARY KEY CHECK (length(key) <= 200),
  count      integer NOT NULL CHECK (count > 0),
  started_at timestamptz NOT NULL
);
CREATE INDEX login_rate_windows_started_at ON login_rate_windows (started_at);

-- Down Migration

DROP TABLE login_rate_windows;
