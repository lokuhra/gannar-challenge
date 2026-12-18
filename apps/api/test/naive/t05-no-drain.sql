-- Up Migration
-- Naive CA-7: events for an unknown bet are parked (202) but the reserve never drains them, so a
-- result received before its reserve is never applied.
-- Run: node scripts/evidence.ts T05 parked-naive-red -- scripts\pnpm.cmd --filter api test test/out-of-order/parked.test
CREATE OR REPLACE FUNCTION wallet_reserve(p_request jsonb) RETURNS jsonb
LANGUAGE sql AS $$ SELECT decide_reserve(p_request) $$;
-- Down Migration
