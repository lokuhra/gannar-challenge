-- Up Migration

-- T47c (D140, D141): bets of 18de93a that are still open keep their settlement basis, and a
-- reserve is rejected when it was priced in another instance of a match than the one deciding it.
-- `legacy_bets` marks the bets open at the upgrade (they carry no `selectionId`: that version did
-- not have it); their outcomes come from the function of 18de93a, not from the per-player
-- timelines. The table is only written here, once, never by a request.
CREATE TABLE legacy_bets (
  reserve_id external_id PRIMARY KEY REFERENCES bets (reserve_id)
);
REVOKE INSERT, UPDATE, DELETE ON legacy_bets FROM gannar_app;

CREATE FUNCTION mark_legacy_demo_bets() RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  v_marked integer;
BEGIN
  INSERT INTO legacy_bets (reserve_id)
  SELECT reserve_id FROM bets
  WHERE state IN ('RESERVED', 'DEBITED')
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(selections) AS leg WHERE leg ? 'selectionId')
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_marked = ROW_COUNT;
  RETURN v_marked;
END;
$$;
REVOKE EXECUTE ON FUNCTION mark_legacy_demo_bets() FROM PUBLIC, gannar_app;
SELECT mark_legacy_demo_bets();

CREATE OR REPLACE FUNCTION wallet_reserve(p_request jsonb) RETURNS jsonb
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


-- Down Migration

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

DROP FUNCTION mark_legacy_demo_bets();
DROP TABLE legacy_bets;
