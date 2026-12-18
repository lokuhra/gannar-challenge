-- Up Migration

-- T47a (D134, review C1/C2): a settled demo event is closed for new bets, and the two new reasons.
-- The outcomes of a demo match become public when a bet on it settles, and the timeline of a match
-- is the same for every player, so without this a player could settle a 1.00 bet, read every
-- winner and bet big on them. The closing is written in the transaction of the settle
-- (`apply_settle`, also used when a parked settle drains), and the reserve reads it in its own
-- transaction before deciding (`wallet_reserve`), so the rejection is recorded like any other.
ALTER TYPE reason_code ADD VALUE IF NOT EXISTS 'EVENT_CLOSED';
ALTER TYPE reason_code ADD VALUE IF NOT EXISTS 'SAME_EVENT_LEGS';

-- Demo events are the ones this API prices: the catalogue (LM-01..LM-24) and minted ids (M- and
-- twelve hex digits). Other events (provider, simulator, load tests) are never closed here.
CREATE FUNCTION is_demo_event(p_event_id text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT p_event_id ~ '^(LM-(0[1-9]|1[0-9]|2[0-4])|M-[0-9a-f]{12})$'
$$;

-- Twin of `instanceOf` in packages/contracts/src/demo-events.ts: instances of 90 minutes from a
-- per-event offset (sum of the character codes modulo 90 minutes). A parity test pins both.
CREATE FUNCTION demo_event_instance(p_event_id text, p_at timestamptz) RETURNS bigint
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT floor((floor(extract(epoch FROM p_at) * 1000) - (
    (SELECT coalesce(sum(ascii(c)), 0) FROM regexp_split_to_table(p_event_id, '') AS c) % 90) * 60000)
    / 5400000)::bigint
$$;

CREATE TABLE closed_events (
  event_id  external_id NOT NULL,
  instance  bigint      NOT NULL,
  closed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, instance)
);
REVOKE UPDATE, DELETE ON closed_events FROM gannar_app;

-- Settle of a locked bet: as before, plus the closing of its demo events (instance of the bet).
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

-- Reserve: a leg on a closed demo event rejects the bet (EVENT_CLOSED), decided by the same
-- function and recorded like any other rejection. A replay returns the stored answer first.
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

-- Down Migration

CREATE OR REPLACE FUNCTION wallet_reserve(p_request jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_result jsonb := decide_reserve(p_request);
BEGIN
  IF v_result ->> 'kind' = 'DECIDED' THEN
    PERFORM drain_inbox(p_request ->> 'reserveId', v_result #>> '{response,decision}' = 'ACCEPTED');
  END IF;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION apply_settle(p_bet bets, p_request jsonb) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  v_result     settle_result := (p_request ->> 'result')::settle_result;
  v_payout     bigint := CASE WHEN p_request ->> 'result' = 'WON' THEN money_minor_of(p_request ->> 'payout') ELSE 0 END;
  v_is_charged boolean := p_bet.debited_at IS NOT NULL;
BEGIN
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

DROP TABLE closed_events;
DROP FUNCTION demo_event_instance(text, timestamptz);
DROP FUNCTION is_demo_event(text);
-- Enum values cannot be dropped in PostgreSQL; the two reasons stay (unused after a rollback).
