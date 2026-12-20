-- Up Migration

-- T148 (D179): `decisions.request_count` was `count(*)` over every decision the player ever made,
-- run under the wallet lock. A counter per player, moved in the same transaction, replaces it.
-- No foreign key: unknown players have decisions too.
CREATE TABLE player_decision_count (
  player_id external_id PRIMARY KEY,
  requests  integer     NOT NULL
);
REVOKE INSERT, UPDATE, DELETE ON player_decision_count FROM gannar_app;
SELECT apply_backoffice_grants();

-- Every inserted decision moves the counter, so replicas and in-flight calls that still run the
-- old function are counted too. A row inserted with request_count 0 takes its number from here.
-- The row lock serialises the players without a wallet lock; for the others it is never contended.
-- It is taken after the wallet and event locks, and nothing is locked after it but the own rows of
-- the request. SECURITY DEFINER: the API role reads the counter and cannot write it.
CREATE FUNCTION count_decision() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_requests integer;
BEGIN
  INSERT INTO player_decision_count AS c (player_id, requests)
  VALUES (NEW.player_id, 1)
  ON CONFLICT (player_id) DO UPDATE SET requests = c.requests + 1
  RETURNING requests INTO v_requests;
  IF NEW.request_count = 0 THEN
    NEW.request_count := v_requests;
  END IF;
  RETURN NEW;
END;
$$;

-- The trigger fires without this grant; with it the app role could attach the function elsewhere.
REVOKE EXECUTE ON FUNCTION count_decision() FROM gannar_app;

-- CREATE TRIGGER blocks decision inserts until this migration commits, so the backfill misses none.
CREATE TRIGGER decisions_count BEFORE INSERT ON decisions
  FOR EACH ROW EXECUTE FUNCTION count_decision();

INSERT INTO player_decision_count (player_id, requests)
SELECT player_id, count(*) FROM decisions GROUP BY player_id;

-- Only the statement that counted the history changes in the reserve function: it now asks the
-- trigger for the number. CREATE OR REPLACE keeps the grants.
DO $$
DECLARE
  v_source text := pg_get_functiondef('decide_reserve(jsonb)'::regprocedure);
  v_count  text := 'SELECT count(*) + 1 INTO v_request_count FROM decisions WHERE player_id = v_player_id;';
BEGIN
  IF strpos(v_source, v_count) = 0 THEN
    RAISE EXCEPTION 'history count not found in decide_reserve';
  END IF;
  EXECUTE replace(v_source, v_count, 'v_request_count := 0;');
END
$$;

-- Down Migration

DO $$
DECLARE
  v_source text := pg_get_functiondef('decide_reserve(jsonb)'::regprocedure);
BEGIN
  IF strpos(v_source, 'v_request_count := 0;') = 0 THEN
    RAISE EXCEPTION 'counter placeholder not found in decide_reserve';
  END IF;
  EXECUTE replace(v_source, 'v_request_count := 0;',
    'SELECT count(*) + 1 INTO v_request_count FROM decisions WHERE player_id = v_player_id;');
END
$$;
DROP TRIGGER decisions_count ON decisions;
DROP FUNCTION count_decision();
DROP TABLE player_decision_count;
