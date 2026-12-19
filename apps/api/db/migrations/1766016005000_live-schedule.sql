-- Up Migration

-- T107/T108 (D161): 240 catalogue slots, LM-01..LM-240. Slot n kicks off n x 3 minutes after the
-- anchor, every 12 hours; a fixture is one instance from 6 hours before its kickoff to 6 hours
-- after it. Twin of `instanceOf` (packages/contracts/src/demo-events.ts).
--
-- Every bet with a demo leg that exists now was priced on the previous schedule and goal model: it is
-- decided, and closes its events, on those. `prelive_bets` marks them once (as `prefixture_bets`),
-- whatever their state: the results of a finished bet can still be asked for and its settle retried,
-- and deciding them on the new schedule could show the result of a fixture still to be played (T109).
CREATE TABLE prelive_bets (
  reserve_id external_id PRIMARY KEY REFERENCES bets (reserve_id)
);
REVOKE INSERT, UPDATE, DELETE ON prelive_bets FROM gannar_app;
SELECT apply_backoffice_grants();

INSERT INTO prelive_bets (reserve_id)
SELECT reserve_id FROM bets
WHERE EXISTS (SELECT 1 FROM unnest(event_ids) AS e WHERE is_demo_event(e));

-- The instance formula of the previous schedule (1766016004000), frozen.
CREATE FUNCTION prelive_event_instance(p_event_id text, p_at timestamptz) RETURNS bigint
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN p_event_id ~ '^LM-(0[1-9]|[1-9][0-9]|1[0-3][0-9]|14[0-4])$' THEN
      floor((floor(extract(epoch FROM p_at) * 1000)
             - (1767571200000 + (substring(p_event_id FROM 4)::int - 1) * 1800000)
             + 129600000)::numeric / 259200000)::bigint
    ELSE prefixture_event_instance(p_event_id, p_at)
  END
$$;

CREATE OR REPLACE FUNCTION is_demo_event(p_event_id text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT p_event_id ~ '^(LM-(0[1-9]|[1-9][0-9]|1[0-9]{2}|2[0-3][0-9]|240)|M-[0-9a-f]{12})$'
$$;

CREATE OR REPLACE FUNCTION demo_event_instance(p_event_id text, p_at timestamptz) RETURNS bigint
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN p_event_id ~ '^LM-(0[1-9]|[1-9][0-9]|1[0-9]{2}|2[0-3][0-9]|240)$' THEN
      floor((floor(extract(epoch FROM p_at) * 1000)
             - (1767571200000 + (substring(p_event_id FROM 4)::int - 1) * 180000)
             + 21600000)::numeric / 43200000)::bigint
    ELSE prefixture_event_instance(p_event_id, p_at)
  END
$$;

CREATE OR REPLACE FUNCTION demo_match_minute(p_event_id text, p_at timestamptz) RETURNS integer
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN since IS NULL THEN NULL
    WHEN since < 0 THEN 0
    WHEN since < 810000 THEN (since / 300 / 60 + 1)::integer
    WHEN since < 990000 THEN 45
    WHEN since < 1800000 THEN least(90, (2700 + (since - 990000) / 300) / 60 + 1)::integer
    ELSE -1
  END
  FROM (SELECT CASE WHEN p_event_id ~ '^LM-(0[1-9]|[1-9][0-9]|1[0-9]{2}|2[0-3][0-9]|240)$' THEN
    floor(extract(epoch FROM p_at) * 1000)::bigint
      - (1767571200000 + (substring(p_event_id FROM 4)::int - 1) * 180000::bigint
         + demo_event_instance(p_event_id, p_at) * 43200000)
  END AS since) AS clock
$$;

CREATE OR REPLACE FUNCTION bet_event_instance(p_bet bets, p_event_id text) RETURNS bigint
LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM prefixture_bets p WHERE p.reserve_id = p_bet.reserve_id)
      THEN prefixture_event_instance(p_event_id, p_bet.created_at)
    WHEN EXISTS (SELECT 1 FROM prelive_bets p WHERE p.reserve_id = p_bet.reserve_id)
      THEN prelive_event_instance(p_event_id, p_bet.created_at)
    ELSE demo_event_instance(p_event_id, p_bet.created_at)
  END
$$;

-- Down Migration

CREATE OR REPLACE FUNCTION bet_event_instance(p_bet bets, p_event_id text) RETURNS bigint
LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM prefixture_bets p WHERE p.reserve_id = p_bet.reserve_id)
      THEN prefixture_event_instance(p_event_id, p_bet.created_at)
    ELSE demo_event_instance(p_event_id, p_bet.created_at)
  END
$$;

CREATE OR REPLACE FUNCTION is_demo_event(p_event_id text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT p_event_id ~ '^(LM-(0[1-9]|[1-9][0-9]|1[0-3][0-9]|14[0-4])|M-[0-9a-f]{12})$'
$$;

CREATE OR REPLACE FUNCTION demo_event_instance(p_event_id text, p_at timestamptz) RETURNS bigint
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN p_event_id ~ '^LM-(0[1-9]|[1-9][0-9]|1[0-3][0-9]|14[0-4])$' THEN
      floor((floor(extract(epoch FROM p_at) * 1000)
             - (1767571200000 + (substring(p_event_id FROM 4)::int - 1) * 1800000)
             + 129600000)::numeric / 259200000)::bigint
    ELSE
      floor((floor(extract(epoch FROM p_at) * 1000) - (
        (SELECT coalesce(sum(ascii(c)), 0) FROM regexp_split_to_table(p_event_id, '') AS c) % 90) * 60000)
        / 5400000)::bigint
  END
$$;

CREATE OR REPLACE FUNCTION demo_match_minute(p_event_id text, p_at timestamptz) RETURNS integer
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN since IS NULL THEN NULL
    WHEN since < 0 THEN 0
    WHEN since < 810000 THEN (since / 300 / 60 + 1)::integer
    WHEN since < 990000 THEN 45
    WHEN since < 1800000 THEN least(90, (2700 + (since - 990000) / 300) / 60 + 1)::integer
    ELSE -1
  END
  FROM (SELECT CASE WHEN p_event_id ~ '^LM-(0[1-9]|[1-9][0-9]|1[0-3][0-9]|14[0-4])$' THEN
    floor(extract(epoch FROM p_at) * 1000)::bigint
      - (1767571200000 + (substring(p_event_id FROM 4)::int - 1) * 1800000::bigint
         + demo_event_instance(p_event_id, p_at) * 259200000)
  END AS since) AS clock
$$;

DROP FUNCTION prelive_event_instance(text, timestamptz);
DROP TABLE prelive_bets;
