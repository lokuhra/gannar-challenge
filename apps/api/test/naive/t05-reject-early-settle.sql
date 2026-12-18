-- Up Migration
-- Naive CA-6: a settle needs a confirmed debit (the alternative D008 discards). An early settle is
-- refused instead of charging implicitly, so the result is lost.
-- Run: node scripts/evidence.ts T05 settle-before-debit-naive-red -- scripts\pnpm.cmd --filter api test test/out-of-order/settle-before-debit
CREATE OR REPLACE FUNCTION settle_problem(p_bet bets, p_request jsonb) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT coalesce(common_problem(p_bet, p_request), CASE
    WHEN p_bet.state IN ('CANCELLED', 'SETTLED') THEN
      operation_problem(409, 'INVALID_STATE', 'the bet is already ' || lower(p_bet.state::text))
    WHEN p_bet.debited_at IS NULL AND p_request ->> 'result' <> 'VOID' THEN
      operation_problem(409, 'INVALID_STATE', 'naive: settle requires a debited bet')
    WHEN p_request ->> 'result' = 'WON' AND money_minor_of(p_request ->> 'payout') > p_bet.potential_payout THEN
      operation_problem(422, 'PAYOUT_EXCEEDS_POTENTIAL', 'payout is above the potential payout of the bet')
  END)
$$;
-- Down Migration
