-- Up Migration

-- T47b (D137, review N2/N3): the closing of a demo event is per player, and it is serialised with
-- the settle. The outcome of a demo match is drawn from the timeline of one player (HMAC of the
-- secret, match, instance and player), so what a settle reveals is that player's own outcome:
-- nobody else is locked out and a second account learns nothing from the first.
DROP TABLE closed_events;
CREATE TABLE closed_events (
  player_id external_id NOT NULL,
  event_id  external_id NOT NULL,
  instance  bigint      NOT NULL,
  closed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (player_id, event_id, instance)
);
REVOKE UPDATE, DELETE ON closed_events FROM gannar_app;

-- Serialises the closing of one player: settle and reserve take this lock first, in that order,
-- before their idempotency claim and wallet lock, so there is no lock-order inversion. A reserve
-- then reads `closed_events` after any settle of the same player has committed (read committed
-- takes a new snapshot per statement) or before it has started.
CREATE FUNCTION lock_player_closing(p_player_id text) RETURNS void
LANGUAGE sql AS $$
  SELECT pg_advisory_xact_lock(hashtextextended('closing:' || p_player_id, 0))
$$;

CREATE OR REPLACE FUNCTION apply_settle(p_bet bets, p_request jsonb) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  v_result     settle_result := (p_request ->> 'result')::settle_result;
  v_payout     bigint := CASE WHEN p_request ->> 'result' = 'WON' THEN money_minor_of(p_request ->> 'payout') ELSE 0 END;
  v_is_charged boolean := p_bet.debited_at IS NOT NULL;
BEGIN
  INSERT INTO closed_events (player_id, event_id, instance)
  SELECT p_bet.player_id, event_id, demo_event_instance(event_id, p_bet.created_at)
  FROM unnest(p_bet.event_ids) AS event_id
  WHERE is_demo_event(event_id)
  ON CONFLICT DO NOTHING;

  IF v_result = 'VOID' THEN
    IF v_is_charged THEN
      PERFORM post_ledger(p_bet, 'REFUND', p_bet.stake, 0);
    ELSE
      PERFORM post_ledger(p_bet, 'RELEASE', 0, -p_bet.stake);
    END IF;
  ELSE
    IF NOT v_is_charged THEN
      PERFORM post_ledger(p_bet, 'DEBIT', -p_bet.stake, -p_bet.stake);
    END IF;
    IF v_payout > 0 THEN
      PERFORM post_ledger(p_bet, 'PAYOUT', v_payout, 0);
    END IF;
  END IF;
  PERFORM close_bet_liability(p_bet);
  UPDATE bets SET state = 'SETTLED', settle_result = v_result, payout = v_payout, settled_at = now(),
    debited_at = CASE WHEN v_result = 'VOID' THEN debited_at ELSE coalesce(debited_at, now()) END
  WHERE reserve_id = p_bet.reserve_id;
  RETURN 'APPLIED';
END;
$$;

ALTER FUNCTION wallet_settle(jsonb, text) RENAME TO decide_settle;
CREATE FUNCTION wallet_settle(p_request jsonb, p_payload_hash text) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM lock_player_closing(p_request ->> 'playerId');
  RETURN decide_settle(p_request, p_payload_hash);
END;
$$;

-- Reserve: a leg on a demo event this player already settled in this instance rejects the bet
-- (EVENT_CLOSED), decided by the same function and recorded like any other rejection.
CREATE OR REPLACE FUNCTION wallet_reserve(p_request jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_request jsonb := p_request;
  v_demo    integer;
  v_closed  integer;
  v_result  jsonb;
BEGIN
  IF EXISTS (SELECT 1 FROM jsonb_array_elements_text(p_request -> 'eventIds') AS e WHERE is_demo_event(e)) THEN
    PERFORM lock_player_closing(p_request ->> 'playerId');
  END IF;
  SELECT count(*), count(*) FILTER (WHERE EXISTS (
    SELECT 1 FROM closed_events c
    WHERE c.player_id = p_request ->> 'playerId' AND c.event_id = e
      AND c.instance = demo_event_instance(e, now())))
  INTO v_demo, v_closed
  FROM (SELECT DISTINCT e FROM jsonb_array_elements_text(p_request -> 'eventIds') AS e
        WHERE is_demo_event(e)) AS demo_events;
  IF v_demo > 0 THEN
    v_request := jsonb_set(v_request, '{precheckLimitChecks}',
      coalesce(v_request -> 'precheckLimitChecks', '[]'::jsonb)
      || limit_check('EVENT_CLOSED', v_closed::text, '0', v_closed = 0));
    IF v_closed > 0 THEN
      v_request := jsonb_set(v_request, '{precheckReasons}',
        coalesce(v_request -> 'precheckReasons', '[]'::jsonb) || to_jsonb('EVENT_CLOSED'::text));
    END IF;
  END IF;
  v_result := decide_reserve(v_request);
  IF v_result ->> 'kind' = 'DECIDED' THEN
    PERFORM drain_inbox(p_request ->> 'reserveId', v_result #>> '{response,decision}' = 'ACCEPTED');
  END IF;
  RETURN v_result;
END;
$$;

-- Down Migration

CREATE OR REPLACE FUNCTION apply_settle(p_bet bets, p_request jsonb) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  v_result     settle_result := (p_request ->> 'result')::settle_result;
  v_payout     bigint := CASE WHEN p_request ->> 'result' = 'WON' THEN money_minor_of(p_request ->> 'payout') ELSE 0 END;
  v_is_charged boolean := p_bet.debited_at IS NOT NULL;
BEGIN
  INSERT INTO closed_events (event_id, instance)
  SELECT event_id, demo_event_instance(event_id, p_bet.created_at)
  FROM unnest(p_bet.event_ids) AS event_id
  WHERE is_demo_event(event_id)
  ON CONFLICT DO NOTHING;

  IF v_result = 'VOID' THEN
    IF v_is_charged THEN
      PERFORM post_ledger(p_bet, 'REFUND', p_bet.stake, 0);
    ELSE
      PERFORM post_ledger(p_bet, 'RELEASE', 0, -p_bet.stake);
    END IF;
  ELSE
    IF NOT v_is_charged THEN
      PERFORM post_ledger(p_bet, 'DEBIT', -p_bet.stake, -p_bet.stake);
    END IF;
    IF v_payout > 0 THEN
      PERFORM post_ledger(p_bet, 'PAYOUT', v_payout, 0);
    END IF;
  END IF;
  PERFORM close_bet_liability(p_bet);
  UPDATE bets SET state = 'SETTLED', settle_result = v_result, payout = v_payout, settled_at = now(),
    debited_at = CASE WHEN v_result = 'VOID' THEN debited_at ELSE coalesce(debited_at, now()) END
  WHERE reserve_id = p_bet.reserve_id;
  RETURN 'APPLIED';
END;
$$;

DROP FUNCTION wallet_settle(jsonb, text);
ALTER FUNCTION decide_settle(jsonb, text) RENAME TO wallet_settle;
DROP FUNCTION lock_player_closing(text);
DROP TABLE closed_events;
CREATE TABLE closed_events (
  event_id  external_id NOT NULL,
  instance  bigint      NOT NULL,
  closed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, instance)
);
REVOKE UPDATE, DELETE ON closed_events FROM gannar_app;

CREATE OR REPLACE FUNCTION wallet_reserve(p_request jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_request jsonb := p_request;
  v_demo    integer;
  v_closed  integer;
  v_result  jsonb;
BEGIN
  SELECT count(*), count(*) FILTER (WHERE EXISTS (
    SELECT 1 FROM closed_events c
    WHERE c.event_id = e AND c.instance = demo_event_instance(e, now())))
  INTO v_demo, v_closed
  FROM (SELECT DISTINCT e FROM jsonb_array_elements_text(p_request -> 'eventIds') AS e
        WHERE is_demo_event(e)) AS demo_events;
  IF v_demo > 0 THEN
    v_request := jsonb_set(v_request, '{precheckLimitChecks}',
      coalesce(v_request -> 'precheckLimitChecks', '[]'::jsonb)
      || limit_check('EVENT_CLOSED', v_closed::text, '0', v_closed = 0));
    IF v_closed > 0 THEN
      v_request := jsonb_set(v_request, '{precheckReasons}',
        coalesce(v_request -> 'precheckReasons', '[]'::jsonb) || to_jsonb('EVENT_CLOSED'::text));
    END IF;
  END IF;
  v_result := decide_reserve(v_request);
  IF v_result ->> 'kind' = 'DECIDED' THEN
    PERFORM drain_inbox(p_request ->> 'reserveId', v_result #>> '{response,decision}' = 'ACCEPTED');
  END IF;
  RETURN v_result;
END;
$$;
