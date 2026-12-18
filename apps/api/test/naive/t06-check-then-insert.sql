-- Up Migration
-- Naive idempotency: no unique key on (operation, reserveId) and a check-then-insert claim. Each
-- request looks for its key with a plain SELECT, sleeps 3 ms (the race window), then inserts; every
-- concurrent duplicate sees "no key yet" and is processed as new (several decisions, 500s on the
-- bet key, 409 INVALID_STATE instead of the stored response). The real code inserts first and lets
-- the primary key serialise duplicates (spec 003, D106).
-- Run: node scripts/evidence.ts T06 idempotency-naive-red -- scripts\pnpm.cmd --filter api test test/idempotency
ALTER TABLE operations DROP CONSTRAINT operations_pkey;

CREATE OR REPLACE FUNCTION claim_operation(p_operation operation_kind, p_reserve_id text, p_hash bytea)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_existing operations%ROWTYPE;
BEGIN
  SELECT * INTO v_existing FROM operations
  WHERE operation = p_operation AND reserve_id = p_reserve_id AND response IS NOT NULL LIMIT 1;
  IF FOUND THEN
    IF v_existing.payload_hash <> p_hash THEN
      RETURN jsonb_build_object('kind', 'CONFLICT');
    END IF;
    RETURN jsonb_build_object('kind', 'REPLAY', 'status', v_existing.http_status,
      'response', CASE WHEN v_existing.http_status = 200
                       THEN v_existing.response || jsonb_build_object('idempotentReplay', true)
                       ELSE v_existing.response END);
  END IF;
  PERFORM pg_sleep(0.003);
  INSERT INTO operations (operation, reserve_id, payload_hash) VALUES (p_operation, p_reserve_id, p_hash);
  RETURN NULL;
END;
$$;
-- Down Migration
