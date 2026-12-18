-- Up Migration
-- Naive T40a (item 5): a multi-event bet is checked against the event with the most room (min
-- instead of max of the locked rows) and charged to every event without the conditional backstop,
-- so a bet whose other event is at its cap is accepted and takes that event above the cap.
-- Run: node scripts/evidence.ts T40a multi-event-naive-red -- scripts\pnpm.cmd --filter api exec vitest run test/risk/hard-limits.test.ts
CREATE OR REPLACE FUNCTION reserve_event_liability(p_event_ids text[], p_shard smallint, p_net bigint,
                                                   p_shard_cap bigint,
                                                   OUT highest_used bigint, OUT is_applied boolean)
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO event_liability (event_id, shard)
    SELECT event_id, p_shard FROM unnest(p_event_ids) AS event_id ORDER BY event_id
    ON CONFLICT DO NOTHING;
  SELECT min(locked.used) INTO highest_used FROM (
    SELECT used FROM event_liability
    WHERE event_id = ANY (p_event_ids) AND shard = p_shard
    ORDER BY event_id
    FOR UPDATE
  ) AS locked;
  highest_used := highest_used + p_net;
  is_applied := highest_used <= p_shard_cap;
  IF NOT is_applied THEN
    RETURN;
  END IF;
  UPDATE event_liability SET used = used + p_net
  WHERE event_id = ANY (p_event_ids) AND shard = p_shard;
END;
$$;
-- Down Migration
