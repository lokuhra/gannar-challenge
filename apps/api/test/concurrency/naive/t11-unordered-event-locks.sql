-- Up Migration
-- Naive lock order (T11, spec 002 CA-3b): multi-event bets lock their event_liability rows in the
-- order the selections arrive instead of ascending event_id. Two bets touching the same events in
-- opposite orders each hold one row and wait for the other's: PostgreSQL kills one of them with a
-- deadlock (SQLSTATE 40P01), a 500 for a valid bet. decide_reserve (the decision part of
-- wallet_reserve since T05) keeps the request order of the event ids (no sort) and
-- reserve_event_liability locks row by row in that order, with a 5 ms sleep between rows to make
-- the overlap deterministic. Everything else (cap check, conditional update)
-- is as in the real function. Fails loudly if the real code drifted.
-- Applied by apps/api/test/concurrency/multi-event-locks.test.ts (naive describe), or as a red run:
-- copy to apps/api/db/migrations/1766016000900_naive.sql, run
--   node scripts/evidence.ts T11 multi-event-locks-naive-red -- scripts\pnpm.cmd --filter api test test/concurrency/multi-event-locks -t real
-- then delete the copy.
DO $naive$
DECLARE
  v_source text := pg_get_functiondef('decide_reserve_before_daily_loss(jsonb)'::regprocedure);
  v_naive  text;
BEGIN
  v_naive := replace(v_source, 'array_agg(DISTINCT event_id ORDER BY event_id)', 'array_agg(event_id)');
  IF v_naive = v_source THEN
    RAISE EXCEPTION 'naive variant: sorted event ids not found in decide_reserve';
  END IF;
  EXECUTE v_naive;
END;
$naive$;

CREATE OR REPLACE FUNCTION reserve_event_liability(p_event_ids text[], p_shard smallint, p_net bigint, p_shard_cap bigint,
                                                   OUT highest_used bigint, OUT is_applied boolean)
LANGUAGE plpgsql AS $$
DECLARE
  v_event_id text;
  v_used     bigint;
  v_updated  integer;
BEGIN
  highest_used := 0;
  FOREACH v_event_id IN ARRAY p_event_ids LOOP
    INSERT INTO event_liability (event_id, shard) VALUES (v_event_id, p_shard) ON CONFLICT DO NOTHING;
    SELECT used INTO v_used FROM event_liability WHERE event_id = v_event_id AND shard = p_shard FOR UPDATE;
    highest_used := greatest(highest_used, v_used);
    PERFORM pg_sleep(0.005);
  END LOOP;
  highest_used := highest_used + p_net;
  is_applied := highest_used <= p_shard_cap;
  IF NOT is_applied THEN
    RETURN;
  END IF;
  UPDATE event_liability SET used = used + p_net
  WHERE event_id = ANY (p_event_ids) AND shard = p_shard AND used + p_net <= p_shard_cap;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> cardinality(p_event_ids) THEN
    RAISE EXCEPTION 'event liability cap would be exceeded';
  END IF;
END;
$$;
-- Down Migration
