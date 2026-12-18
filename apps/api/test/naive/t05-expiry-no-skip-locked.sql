-- Up Migration
-- Naive CA-10: the expiry job reads due bets without locking them (no FOR UPDATE SKIP LOCKED, no
-- state re-check), so two concurrent runs release the same hold twice.
-- Run: node scripts/evidence.ts T05 expiry-naive-red -- scripts\pnpm.cmd --filter api test test/wallet/expiry
CREATE OR REPLACE FUNCTION wallet_expire_holds(p_batch_size integer) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  v_bet   bets;
  v_count integer := 0;
BEGIN
  FOR v_bet IN
    SELECT * FROM bets WHERE state = 'RESERVED' AND expires_at <= now()
    ORDER BY expires_at LIMIT p_batch_size
  LOOP
    PERFORM pg_sleep(0.001);
    PERFORM post_ledger(v_bet, 'RELEASE', 0, -v_bet.stake);
    PERFORM close_bet_liability(v_bet);
    UPDATE bets SET state = 'EXPIRED', expired_at = now() WHERE reserve_id = v_bet.reserve_id;
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$$;
-- Down Migration
