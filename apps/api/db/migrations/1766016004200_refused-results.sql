-- Up Migration

-- F3 of the self-check (D150): a settle the wallet refuses (expired hold, payout above the
-- potential payout, amount or player that does not match) rolls back whole (CA-9, D105), so it left
-- nothing behind but an HTTP status. The API now keeps it in dead_letters with this reason, after
-- the rollback and in its own statement: the money, the bet and the idempotency key stay exactly as
-- the refusal left them, so a corrected request under the same key is still applied.
-- IF NOT EXISTS: a label cannot be dropped, so the Down below cannot take it back and a later Up must not fail on it.
ALTER TYPE dead_letter_reason ADD VALUE IF NOT EXISTS 'REFUSED_RESULT';

-- A kept refusal is a record, not a verdict on the key (D120 answers "dead-lettered" only to a
-- replay of a parked 202): it must not turn a later parked or applied result into a dead letter.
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
    WHERE operation = p_operation AND reserve_id = p_reserve_id AND reason <> 'REFUSED_RESULT';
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

-- A parked event that is dead-lettered later (reserve rejected, invalid, stale) replaces a kept
-- refusal of the same key instead of being lost behind the unique (operation, reserve_id).
CREATE OR REPLACE FUNCTION dead_letter_event(p_event inbox_events, p_reason dead_letter_reason) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO dead_letters (operation, reserve_id, payload, payload_hash, reason, received_at)
  VALUES (p_event.operation, p_event.reserve_id, p_event.payload, p_event.payload_hash, p_reason,
          p_event.received_at)
  ON CONFLICT ON CONSTRAINT dead_letters_once DO UPDATE
    SET payload = EXCLUDED.payload, payload_hash = EXCLUDED.payload_hash,
        reason = EXCLUDED.reason, received_at = EXCLUDED.received_at
    -- ::text on purpose: a LANGUAGE sql body is checked when the function is created, and the new enum
    -- label cannot be used before the transaction that added it commits (the deploy applies every
    -- pending migration in one transaction; prod-upgrade.test.ts runs exactly that).
    WHERE dead_letters.reason::text = 'REFUSED_RESULT';
  DELETE FROM inbox_events WHERE operation = p_event.operation AND reserve_id = p_event.reserve_id;
$$;

-- Down Migration

CREATE OR REPLACE FUNCTION dead_letter_event(p_event inbox_events, p_reason dead_letter_reason) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO dead_letters (operation, reserve_id, payload, payload_hash, reason, received_at)
  VALUES (p_event.operation, p_event.reserve_id, p_event.payload, p_event.payload_hash, p_reason,
          p_event.received_at)
  ON CONFLICT DO NOTHING;
  DELETE FROM inbox_events WHERE operation = p_event.operation AND reserve_id = p_event.reserve_id;
$$;

DELETE FROM dead_letters WHERE reason = 'REFUSED_RESULT';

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

-- The REFUSED_RESULT value of dead_letter_reason stays (PostgreSQL cannot drop an enum value).
