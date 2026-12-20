-- NAIVE, never applied by the app (see README.txt). The decision function of migration
-- 1766016009000 without the wallet lock: concurrent reserves of one player all read the same held
-- amount and pass the daily loss limit together. Built from the live function; the pause widens the
-- window a real service has between a read and its write. Copy into apps/api/db/migrations as
-- 1766016009999_naive.sql, then:
--   node scripts/evidence.ts T135 daily-loss-naive-red -- "scripts\pnpm.cmd --filter api exec vitest run test/wallet/daily-loss.test.ts -t concurrent"

-- Up Migration

DO $naive$
DECLARE
  v_source text := pg_get_functiondef('decide_reserve(jsonb)'::regprocedure);
  v_naive  text;
BEGIN
  v_naive := replace(v_source,
    'SELECT * INTO v_wallet FROM wallets WHERE player_id = v_player_id FOR UPDATE;',
    'SELECT * INTO v_wallet FROM wallets WHERE player_id = v_player_id; PERFORM pg_sleep(0.05);');
  IF v_naive = v_source THEN
    RAISE EXCEPTION 'naive variant: wallet lock statement not found in decide_reserve';
  END IF;
  EXECUTE v_naive;
END;
$naive$;

-- Down Migration
