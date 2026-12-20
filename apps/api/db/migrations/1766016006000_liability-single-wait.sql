-- Up Migration

-- T127 (D168): one wait per reserve on an event counter. `INSERT ... ON CONFLICT DO NOTHING` of a
-- counter row that another reserve is updating waits for that transaction to end, and the reserve
-- then queues again on `FOR UPDATE`: on a hot event that second wait was about a third of the time
-- spent here. Rows are now inserted only when they do not exist (a plain read, which never waits);
-- ON CONFLICT still settles two first bets on a new event. The lock order, the cap check under the
-- row locks and the conditional update are unchanged. Counter rows are never deleted.
CREATE OR REPLACE FUNCTION reserve_event_liability(p_event_ids text[], p_shard smallint, p_net bigint, p_shard_cap bigint,
                                                   OUT highest_used bigint, OUT is_applied boolean)
LANGUAGE plpgsql AS $$
DECLARE
  v_updated integer;
BEGIN
  INSERT INTO event_liability (event_id, shard)
    SELECT e.event_id, p_shard FROM unnest(p_event_ids) AS e(event_id)
    WHERE NOT EXISTS (SELECT 1 FROM event_liability el WHERE el.event_id = e.event_id AND el.shard = p_shard)
    ORDER BY e.event_id
    ON CONFLICT DO NOTHING;
  SELECT max(locked.used) INTO highest_used FROM (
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
  -- Conditional update as the last line of defence: under the row locks it always matches.
  UPDATE event_liability SET used = used + p_net
  WHERE event_id = ANY (p_event_ids) AND shard = p_shard AND used + p_net <= p_shard_cap;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> cardinality(p_event_ids) THEN
    RAISE EXCEPTION 'event liability cap would be exceeded';
  END IF;
END;
$$;

-- Down Migration

CREATE OR REPLACE FUNCTION reserve_event_liability(p_event_ids text[], p_shard smallint, p_net bigint, p_shard_cap bigint,
                                                   OUT highest_used bigint, OUT is_applied boolean)
LANGUAGE plpgsql AS $$
DECLARE
  v_updated integer;
BEGIN
  INSERT INTO event_liability (event_id, shard)
    SELECT event_id, p_shard FROM unnest(p_event_ids) AS event_id ORDER BY event_id
    ON CONFLICT DO NOTHING;
  SELECT max(locked.used) INTO highest_used FROM (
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
  WHERE event_id = ANY (p_event_ids) AND shard = p_shard AND used + p_net <= p_shard_cap;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> cardinality(p_event_ids) THEN
    RAISE EXCEPTION 'event liability cap would be exceeded';
  END IF;
END;
$$;
