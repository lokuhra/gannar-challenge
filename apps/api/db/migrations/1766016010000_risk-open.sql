-- Up Migration
-- T147: the first half of one risk update (claim the outbox event, lock the player's risk row, read
-- the settlement) in one call, so the API sends it with its BEGIN as a single message. Each step is
-- still its own statement with its own snapshot, in the same order, inside the caller's transaction.
-- SECURITY INVOKER: it gives the caller nothing its own table grants do not. EXECUTE: `gannar_app`
-- by default privileges, nobody through PUBLIC (migrations 900 and 8000).
-- No row: nothing to claim. `has_player` false: claimed, but the player does not exist.
CREATE FUNCTION risk_open(p_kind text, p_reserve_id text)
RETURNS TABLE (
  kind text,
  reserve_id text,
  player_id text,
  payload jsonb,
  created_at timestamptz,
  has_player boolean,
  score smallint,
  level risk_level,
  below_threshold_since timestamptz,
  override_level risk_level,
  counters jsonb,
  stake text,
  payout text,
  settle_result settle_result
)
LANGUAGE plpgsql AS $$
#variable_conflict use_column
BEGIN
  -- Whoever deletes the row applies it: a concurrent claimer skips it and finds nothing.
  DELETE FROM risk_outbox o
  WHERE o.id = (SELECT q.id FROM risk_outbox q
                WHERE q.kind = p_kind AND q.reserve_id = p_reserve_id FOR UPDATE SKIP LOCKED)
  RETURNING o.kind, o.reserve_id, o.player_id, o.payload, o.created_at
  INTO kind, reserve_id, player_id, payload, created_at;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Locks (creating it on first use) the risk row of an existing player: the read-modify-write of
  -- the counters is serialised per player across replicas.
  INSERT INTO player_risk AS r (player_id)
  SELECT risk_open.player_id WHERE EXISTS (SELECT 1 FROM players p WHERE p.player_id = risk_open.player_id)
  ON CONFLICT (player_id) DO UPDATE SET player_id = EXCLUDED.player_id
  RETURNING r.score, r.level, r.below_threshold_since, r.override_level, r.counters
  INTO score, level, below_threshold_since, override_level, counters;
  has_player := FOUND;

  -- SETTLE: the bet's result. RESERVE: only a settle parked before an accepted reserve and applied
  -- by the reserve's inbox drain (spec 003 CA-7).
  IF has_player AND (p_kind = 'SETTLE' OR payload -> 'reasonCodes' = '[]'::jsonb) THEN
    SELECT b.stake::text, b.payout::text, b.settle_result
    INTO stake, payout, settle_result
    FROM bets b
    WHERE b.reserve_id = p_reserve_id AND b.state = 'SETTLED'
      AND (p_kind = 'SETTLE' OR EXISTS (
        SELECT 1 FROM inbox_events i
        WHERE i.reserve_id = b.reserve_id AND i.operation = 'SETTLE' AND i.applied_at IS NOT NULL));
  END IF;
  RETURN NEXT;
END;
$$;

-- Down Migration
DROP FUNCTION risk_open(text, text);
