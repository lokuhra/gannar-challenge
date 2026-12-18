-- Up Migration
-- Naive concurrency: operations read the bet without locking the wallet and bet rows, so two
-- operations on one bet both see it RESERVED and both apply (double charge, settle and cancel).
-- Run: node scripts/evidence.ts T05 concurrency-naive-red -- scripts\pnpm.cmd --filter api test test/wallet/operations-concurrency test/out-of-order
CREATE OR REPLACE FUNCTION lock_bet(p_request jsonb) RETURNS bets
LANGUAGE plpgsql AS $$
DECLARE
  v_bet bets;
BEGIN
  SELECT * INTO v_bet FROM bets WHERE reserve_id = p_request ->> 'reserveId';
  PERFORM pg_sleep(0.005);
  RETURN v_bet;
END;
$$;
-- Down Migration
