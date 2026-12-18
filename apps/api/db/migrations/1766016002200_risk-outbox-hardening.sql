-- Up Migration

-- T56a (review of T56, D145): a poison event is retried a bounded number of times and then parked in
-- `risk_outbox_dead` instead of stalling the sweeper; the table is tuned as the queue it is.
ALTER TABLE risk_outbox
  ADD COLUMN attempts   integer NOT NULL DEFAULT 0,
  ADD COLUMN last_error text;

CREATE TABLE risk_outbox_dead (
  id         bigint      PRIMARY KEY,
  kind       text        NOT NULL,
  reserve_id external_id NOT NULL,
  player_id  external_id NOT NULL,
  payload    jsonb       NOT NULL,
  created_at timestamptz NOT NULL,
  attempts   integer     NOT NULL,
  last_error text,
  dead_at    timestamptz NOT NULL DEFAULT now()
);

-- Rows live for milliseconds: vacuum on a fixed small threshold, not on a fraction of a table that
-- is almost always empty, so dead tuples never pile up under a sweeper that keeps up.
ALTER TABLE risk_outbox SET (
  autovacuum_vacuum_scale_factor = 0,
  autovacuum_vacuum_threshold = 500,
  autovacuum_analyze_scale_factor = 0,
  autovacuum_analyze_threshold = 500
);

-- Down Migration

DROP TABLE risk_outbox_dead;
ALTER TABLE risk_outbox RESET (
  autovacuum_vacuum_scale_factor,
  autovacuum_vacuum_threshold,
  autovacuum_analyze_scale_factor,
  autovacuum_analyze_threshold
);
ALTER TABLE risk_outbox DROP COLUMN last_error, DROP COLUMN attempts;
