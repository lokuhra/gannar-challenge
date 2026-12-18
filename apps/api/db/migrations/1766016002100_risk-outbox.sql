-- Up Migration

-- T56 (D145): the risk event of a decided reserve and of an applied settle is written in the same
-- transaction as the money, as a row of `risk_outbox`. The API applies it right after the commit
-- (as before) and a sweeper applies whatever is left, so a crash between the money commit and the
-- risk counters no longer loses an event. Whoever applies a row deletes it in the same transaction
-- that updates the counters, so each event is counted once. The score is still computed in
-- TypeScript, outside the wallet lock (D111): this row is all that goes into the money transaction.
CREATE TABLE risk_outbox (
  id         bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind       text        NOT NULL CHECK (kind IN ('RESERVE', 'SETTLE')),
  reserve_id external_id NOT NULL,
  player_id  external_id NOT NULL,
  payload    jsonb       NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kind, reserve_id)
);
CREATE INDEX risk_outbox_created_idx ON risk_outbox (created_at);

ALTER FUNCTION wallet_reserve(jsonb) RENAME TO wallet_reserve_core;
CREATE FUNCTION wallet_reserve(p_request jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_result jsonb := wallet_reserve_core(p_request);
BEGIN
  IF v_result ->> 'kind' = 'DECIDED' THEN
    INSERT INTO risk_outbox (kind, reserve_id, player_id, payload)
    VALUES ('RESERVE', p_request ->> 'reserveId', p_request ->> 'playerId',
      jsonb_build_object(
        'stakeMinor', p_request -> 'stakeMinor',
        'isLive', coalesce(p_request -> 'isLive', 'false'::jsonb),
        'odds', (SELECT coalesce(jsonb_agg(leg ->> 'odds'), '[]'::jsonb)
                 FROM jsonb_array_elements(p_request -> 'selections') AS leg),
        'reasonCodes', coalesce(v_result #> '{response,reasonCodes}', '[]'::jsonb)))
    ON CONFLICT (kind, reserve_id) DO NOTHING;
  END IF;
  RETURN v_result;
END;
$$;

ALTER FUNCTION wallet_settle(jsonb, text) RENAME TO wallet_settle_core;
CREATE FUNCTION wallet_settle(p_request jsonb, p_payload_hash text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_result jsonb := wallet_settle_core(p_request, p_payload_hash);
BEGIN
  -- A settle parked before its reserve is counted by the reserve's inbox drain, not here.
  IF v_result ->> 'kind' = 'APPLIED' THEN
    INSERT INTO risk_outbox (kind, reserve_id, player_id, payload)
    VALUES ('SETTLE', p_request ->> 'reserveId', p_request ->> 'playerId', '{}'::jsonb)
    ON CONFLICT (kind, reserve_id) DO NOTHING;
  END IF;
  RETURN v_result;
END;
$$;

-- Down Migration

DROP FUNCTION wallet_settle(jsonb, text);
ALTER FUNCTION wallet_settle_core(jsonb, text) RENAME TO wallet_settle;
DROP FUNCTION wallet_reserve(jsonb);
ALTER FUNCTION wallet_reserve_core(jsonb) RENAME TO wallet_reserve;
DROP TABLE risk_outbox;
