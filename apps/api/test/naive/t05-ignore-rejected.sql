-- Up Migration
-- Naive CA-7b: the drain only handles accepted reserves; when the reserve is rejected the parked
-- debit/settle stays pending in the inbox (payable by anything that later drains it) instead of
-- being dead-lettered.
-- Run: node scripts/evidence.ts T05 parked-then-rejected-naive-red -- scripts\pnpm.cmd --filter api test test/out-of-order/parked-then-rejected
CREATE OR REPLACE FUNCTION wallet_reserve(p_request jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_result jsonb := decide_reserve(p_request);
BEGIN
  IF v_result #>> '{response,decision}' = 'ACCEPTED' AND v_result ->> 'kind' = 'DECIDED' THEN
    PERFORM drain_inbox(p_request ->> 'reserveId', true);
  END IF;
  RETURN v_result;
END;
$$;
-- Down Migration
