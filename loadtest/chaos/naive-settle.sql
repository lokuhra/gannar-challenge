-- Naive settle applier for the T15 red run ONLY (conventions/13). Never a migration: applied by
-- `node loadtest/chaos/crash-mid-batch.ts --naive` to the throwaway stack database, which the run
-- removes at the end (`down -v`).
-- What it removes: the idempotency claim on (SETTLE, reserveId) and the terminal-state guard. Every
-- settle that reaches it is applied, so a result whose answer was lost in a crash and is sent again
-- by the provider (or by the load balancer's retry) pays a second time. The real wallet_settle
-- (migration 1766016000300) answers such a re-send with the stored response and moves no money.
CREATE OR REPLACE FUNCTION wallet_settle(p_request jsonb, p_payload_hash text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_bet    bets;
  v_payout bigint;
BEGIN
  v_bet := lock_bet(p_request);
  IF v_bet.reserve_id IS NULL THEN
    RETURN park_operation('SETTLE', p_request, decode(p_payload_hash, 'hex'));
  END IF;
  IF v_bet.state = 'SETTLED' THEN
    v_payout := CASE WHEN p_request ->> 'result' = 'WON' THEN money_minor_of(p_request ->> 'payout') ELSE 0 END;
    IF v_payout > 0 THEN
      PERFORM post_ledger(v_bet, 'PAYOUT', v_payout, 0);
    END IF;
    RETURN finish_operation('SETTLE', v_bet, 'APPLIED');
  END IF;
  IF settle_problem(v_bet, p_request) IS NOT NULL THEN
    PERFORM raise_operation_problem(settle_problem(v_bet, p_request));
  END IF;
  RETURN finish_operation('SETTLE', v_bet, apply_settle(v_bet, p_request));
END;
$$;
