-- Up Migration
-- Naive idempotency: the key alone decides a replay; the payload hash is not compared, so the same
-- reserveId with another amount, result or payout answers the stored response as if it were a
-- retry instead of 409 IDEMPOTENCY_CONFLICT (spec 003 CA-5, D106).
-- Run: node scripts/evidence.ts T06 conflict-naive-red -- scripts\pnpm.cmd --filter api test test/idempotency/conflict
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
  RETURN jsonb_build_object('kind', 'REPLAY', 'status', v_existing.http_status,
    'response', CASE WHEN v_existing.http_status = 200
                     THEN v_existing.response || jsonb_build_object('idempotentReplay', true)
                     ELSE v_existing.response END);
END;
$$;
-- Down Migration
