-- Up Migration
-- Naive concurrency (T11, spec 002 CA-3): reserve_event_liability reads the event counters WITHOUT
-- `FOR UPDATE` and charges them without the conditional `used + net <= cap` (the last line of
-- defence). Bets of different players on one event (different wallet locks, so nothing else
-- serialises them) all read the same `used`, all pass the cap check, and every one is added: the
-- event liability ends above the cap. Built from the live function, so only these guards differ; a
-- 5 ms sleep widens the race window. Fails loudly if the real code drifted.
-- Applied by apps/api/test/concurrency/event-liability.test.ts (naive describe), or as a red run:
-- copy to apps/api/db/migrations/1766016000900_naive.sql, run
--   node scripts/evidence.ts T11 event-liability-naive-red -- scripts\pnpm.cmd --filter api test test/concurrency/event-liability -t real
-- then delete the copy.
DO $naive$
DECLARE
  v_source text := pg_get_functiondef(
    'reserve_event_liability(text[], smallint, bigint, bigint)'::regprocedure);
  v_naive  text;
BEGIN
  v_naive := regexp_replace(v_source, 'ORDER BY event_id\s+FOR UPDATE\s+\) AS locked;',
    'ORDER BY event_id) AS locked; PERFORM pg_sleep(0.005);');
  IF v_naive = v_source THEN
    RAISE EXCEPTION 'naive variant: event liability row lock not found';
  END IF;
  v_source := v_naive;
  v_naive := regexp_replace(v_source, '\s+AND used \+ p_net <= p_shard_cap;', ';');
  IF v_naive = v_source THEN
    RAISE EXCEPTION 'naive variant: conditional event liability update not found';
  END IF;
  EXECUTE v_naive;
END;
$naive$;
-- Down Migration
