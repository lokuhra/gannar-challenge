-- NAIVE, never applied by the app (see README.txt). The daily-loss check of migration
-- 1766016009000 without the wallet lock: concurrent reserves of one player all read the same held
-- amount and pass the limit together. Copy into apps/api/db/migrations as
-- 1766016009999_naive.sql, then:
--   node scripts/evidence.ts T135 daily-loss-naive-red -- "scripts\pnpm.cmd --filter api exec vitest run test/wallet/daily-loss.test.ts -t concurrent"

-- Up Migration

CREATE OR REPLACE FUNCTION decide_reserve(p_request jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_request jsonb := p_request;
  v_loss    bigint;
  v_limit   bigint;
BEGIN
  SELECT floor(money_minor_of(coalesce(rules #>> '{limits,dailyNetLoss,base}', '25000.00')))::bigint INTO v_limit
    FROM rule_sets WHERE version = (p_request ->> 'ruleSetVersion')::integer;
  SELECT w.held + (p_request ->> 'stakeMinor')::bigint INTO v_loss
    FROM wallets w WHERE w.player_id = p_request ->> 'playerId';
  -- The pause widens the window a real service has between a read and its write.
  PERFORM pg_sleep(0.05);
  IF v_loss > v_limit THEN
    v_request := jsonb_set(v_request, '{precheckReasons}',
      coalesce(v_request -> 'precheckReasons', '[]'::jsonb) || to_jsonb('DAILY_LOSS_LIMIT'::text));
  END IF;
  RETURN decide_reserve_before_daily_loss(v_request);
END;
$$;

-- Down Migration
