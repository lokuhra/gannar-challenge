-- Up Migration

-- T67 review (D146). H1: a bet with an `LM-` leg that is open at this upgrade was priced on an
-- instance of 90 minutes; it is decided, and closes its events, on that instance. `prefixture_bets`
-- marks them once (same pattern as `legacy_bets`): no request can add to it or change it.
CREATE TABLE prefixture_bets (
  reserve_id external_id PRIMARY KEY REFERENCES bets (reserve_id)
);
REVOKE INSERT, UPDATE, DELETE ON prefixture_bets FROM gannar_app;
SELECT apply_backoffice_grants();

INSERT INTO prefixture_bets (reserve_id)
SELECT reserve_id FROM bets
WHERE state IN ('RESERVED', 'DEBITED')
  AND EXISTS (SELECT 1 FROM unnest(event_ids) AS e WHERE e LIKE 'LM-%');

-- The instance formula of the previous version, frozen: 90 minutes from a per-event offset.
CREATE FUNCTION prefixture_event_instance(p_event_id text, p_at timestamptz) RETURNS bigint
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT floor((floor(extract(epoch FROM p_at) * 1000) - (
    (SELECT coalesce(sum(ascii(c)), 0) FROM regexp_split_to_table(p_event_id, '') AS c) % 90) * 60000)
    / 5400000)::bigint
$$;

CREATE FUNCTION bet_event_instance(p_bet bets, p_event_id text) RETURNS bigint
LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM prefixture_bets p WHERE p.reserve_id = p_bet.reserve_id)
      THEN prefixture_event_instance(p_event_id, p_bet.created_at)
    ELSE demo_event_instance(p_event_id, p_bet.created_at)
  END
$$;

-- M1: the match minute of a catalogue fixture at `p_at`: 0 before kickoff, 1..90 in play (45 at
-- half-time), -1 from the final whistle. Twin of `clockAt` + `matchMinute` (demo-clock.ts): one
-- match second is 300 ms of real time, half-time lasts 180 s. Null for any other event.
CREATE FUNCTION demo_match_minute(p_event_id text, p_at timestamptz) RETURNS integer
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

-- A price is stale when the match moved on before the decision: another match minute, or, for a
-- match in play, more than 5 seconds (a goal locks the markets for 8).
CREATE FUNCTION demo_price_is_stale(p_event_id text, p_priced_at timestamptz, p_decided_at timestamptz)
RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce(
    demo_match_minute(p_event_id, p_priced_at) <> demo_match_minute(p_event_id, p_decided_at)
    OR (demo_match_minute(p_event_id, p_decided_at) > 0
        AND abs(extract(epoch FROM p_decided_at - p_priced_at)) > 5),
    false)
$$;

CREATE OR REPLACE FUNCTION wallet_reserve_core(p_request jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_request jsonb := p_request;
  v_demo    integer;
  v_closed  integer;
  v_stale   integer := 0;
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
    -- The API priced the legs at its clock; this decision is made at the database clock. A bet
    -- priced in one instance of a match and decided in the next one is a price of another match.
    IF p_request ->> 'pricedAt' IS NOT NULL THEN
      SELECT count(*) INTO v_stale
      FROM (SELECT DISTINCT e FROM jsonb_array_elements_text(p_request -> 'eventIds') AS e
            WHERE is_demo_event(e)) AS demo_events
      WHERE demo_event_instance(e, (p_request ->> 'pricedAt')::timestamptz) <> demo_event_instance(e, now())
        OR demo_price_is_stale(e, (p_request ->> 'pricedAt')::timestamptz, clock_timestamp());
      IF v_stale > 0 THEN
        v_request := jsonb_set(v_request, '{precheckLimitChecks}',
          coalesce(v_request -> 'precheckLimitChecks', '[]'::jsonb)
          || limit_check('ODDS_CHANGED', v_stale::text, '0', false));
        v_request := jsonb_set(v_request, '{precheckReasons}',
          coalesce(v_request -> 'precheckReasons', '[]'::jsonb) || to_jsonb('ODDS_CHANGED'::text));
      END IF;
    END IF;
  END IF;
  v_result := decide_reserve(v_request);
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
  INSERT INTO closed_events (player_id, event_id, instance)
  SELECT p_bet.player_id, event_id, bet_event_instance(p_bet, event_id)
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

-- Down Migration

CREATE OR REPLACE FUNCTION wallet_reserve_core(p_request jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_request jsonb := p_request;
  v_demo    integer;
  v_closed  integer;
  v_stale   integer := 0;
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
    -- The API priced the legs at its clock; this decision is made at the database clock. A bet
    -- priced in one instance of a match and decided in the next one is a price of another match.
    IF p_request ->> 'pricedAt' IS NOT NULL THEN
      SELECT count(*) INTO v_stale
      FROM (SELECT DISTINCT e FROM jsonb_array_elements_text(p_request -> 'eventIds') AS e
            WHERE is_demo_event(e)) AS demo_events
      WHERE demo_event_instance(e, (p_request ->> 'pricedAt')::timestamptz) <> demo_event_instance(e, now());
      IF v_stale > 0 THEN
        v_request := jsonb_set(v_request, '{precheckLimitChecks}',
          coalesce(v_request -> 'precheckLimitChecks', '[]'::jsonb)
          || limit_check('ODDS_CHANGED', v_stale::text, '0', false));
        v_request := jsonb_set(v_request, '{precheckReasons}',
          coalesce(v_request -> 'precheckReasons', '[]'::jsonb) || to_jsonb('ODDS_CHANGED'::text));
      END IF;
    END IF;
  END IF;
  v_result := decide_reserve(v_request);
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

DROP FUNCTION demo_price_is_stale(text, timestamptz, timestamptz);
DROP FUNCTION demo_match_minute(text, timestamptz);
DROP FUNCTION bet_event_instance(bets, text);
DROP FUNCTION prefixture_event_instance(text, timestamptz);
DROP TABLE prefixture_bets;
