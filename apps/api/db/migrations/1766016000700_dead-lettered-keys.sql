-- Up Migration

-- A parked event that was dead-lettered (RESERVE_REJECTED, INVALID_EVENT, INBOX_EXPIRED) will never
-- be applied, but its operations row still held the 202 PARKED it answered when it was parked, so
-- every retry of the key answered "parked, will be applied" forever (T40a, D120). Now a retry of a
-- dead-lettered key, with the same payload or a corrected one, is refused 409 INVALID_STATE with
-- the dead-letter reason in the detail; the raise rolls back, so nothing is stored or moved (D105).
-- A corrected payload is not applied: the key already answered 202 to another payload and its
-- stored response is write-once, so a second payload under it could not be replayed idempotently
-- (conventions/03: a different payload under a used key is refused, never applied). The bet is
-- not stranded: cancel has its own key (release or refund), and a RESERVED bet also expires.
-- Only the replay of a stored 202 looks at dead_letters (its unique (operation, reserve_id) index),
-- so first calls and 200 replays pay nothing extra. A parked event that was applied keeps
-- replaying its 202 (D106).
CREATE OR REPLACE FUNCTION claim_operation(p_operation operation_kind, p_reserve_id text, p_hash bytea)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_existing operations%ROWTYPE;
  v_reason   dead_letter_reason;
BEGIN
  INSERT INTO operations (operation, reserve_id, payload_hash) VALUES (p_operation, p_reserve_id, p_hash)
  ON CONFLICT DO NOTHING;
  IF FOUND THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_existing FROM operations WHERE operation = p_operation AND reserve_id = p_reserve_id;
  IF v_existing.http_status = 202 THEN
    SELECT reason INTO v_reason FROM dead_letters
    WHERE operation = p_operation AND reserve_id = p_reserve_id;
    IF FOUND THEN
      PERFORM raise_operation_problem(operation_problem(409, 'INVALID_STATE',
        'the parked ' || lower(p_operation::text) || ' was dead-lettered (' || v_reason::text
        || ') and will never be applied'));
    END IF;
  END IF;
  IF v_existing.payload_hash <> p_hash THEN
    RETURN jsonb_build_object('kind', 'CONFLICT');
  END IF;
  RETURN jsonb_build_object('kind', 'REPLAY', 'status', v_existing.http_status,
    'response', CASE WHEN v_existing.http_status = 200
                     THEN v_existing.response || jsonb_build_object('idempotentReplay', true)
                     ELSE v_existing.response END);
END;
$$;

-- Down Migration

CREATE OR REPLACE FUNCTION claim_operation(p_operation operation_kind, p_reserve_id text, p_hash bytea)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_existing operations%ROWTYPE;
BEGIN
  INSERT INTO operations (operation, reserve_id, payload_hash) VALUES (p_operation, p_reserve_id, p_hash)
  ON CONFLICT DO NOTHING;
  IF FOUND THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_existing FROM operations WHERE operation = p_operation AND reserve_id = p_reserve_id;
  IF v_existing.payload_hash <> p_hash THEN
    RETURN jsonb_build_object('kind', 'CONFLICT');
  END IF;
  RETURN jsonb_build_object('kind', 'REPLAY', 'status', v_existing.http_status,
    'response', CASE WHEN v_existing.http_status = 200
                     THEN v_existing.response || jsonb_build_object('idempotentReplay', true)
                     ELSE v_existing.response END);
END;
$$;
