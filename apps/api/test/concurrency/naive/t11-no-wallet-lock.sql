-- Up Migration
-- Naive concurrency (T11, spec 002 CA-2 / spec 003 CA-2): decide_reserve (the decision part of
-- wallet_reserve since T05) reads the wallet WITHOUT `FOR UPDATE` and writes the projection back
-- from that stale read (read-modify-write), the classic "check in one statement, write in another"
-- bug. Concurrent reserves of one player all see the
-- same available balance and exposure, all pass INSUFFICIENT_FUNDS / PLAYER_EXPOSURE_LIMIT, and the
-- last writer wins: the ledger holds more than the balance and the wallet projection shows less.
-- Built from the live function, so it differs from the real one only in this guard; a 2 ms sleep
-- widens the race window without changing the logic. Fails loudly if the real code drifted.
-- Applied by apps/api/test/concurrency/same-player.test.ts (naive describe), or as a red run:
-- copy to apps/api/db/migrations/1766016000900_naive.sql, run
--   node scripts/evidence.ts T11 same-player-naive-red -- scripts\pnpm.cmd --filter api test test/concurrency/same-player -t real
-- then delete the copy.
DO $naive$
DECLARE
  -- Since T135 the decision body is wrapped by the daily loss check, which locks the wallet first:
  -- both locks go, or the wrapper would still serialise the player.
  v_wrapper text := pg_get_functiondef('decide_reserve(jsonb)'::regprocedure);
  v_source  text := pg_get_functiondef('decide_reserve_before_daily_loss(jsonb)'::regprocedure);
  v_naive   text;
BEGIN
  v_naive := replace(v_wrapper, 'WHERE player_id = v_player FOR UPDATE;', 'WHERE player_id = v_player;');
  IF v_naive = v_wrapper THEN
    RAISE EXCEPTION 'naive variant: wallet lock statement not found in decide_reserve';
  END IF;
  EXECUTE v_naive;
  v_naive := replace(v_source,
    'SELECT * INTO v_wallet FROM wallets WHERE player_id = v_player_id FOR UPDATE;',
    'SELECT * INTO v_wallet FROM wallets WHERE player_id = v_player_id; PERFORM pg_sleep(0.002);');
  IF v_naive = v_source THEN
    RAISE EXCEPTION 'naive variant: wallet lock statement not found in decide_reserve';
  END IF;
  v_source := v_naive;
  v_naive := replace(v_source,
    'UPDATE wallets SET held = held + v_stake, exposure = exposure + v_net,',
    'UPDATE wallets SET held = v_wallet.held + v_stake, exposure = v_wallet.exposure + v_net,');
  IF v_naive = v_source THEN
    RAISE EXCEPTION 'naive variant: wallet projection update not found in decide_reserve';
  END IF;
  EXECUTE v_naive;
END;
$naive$;
-- Down Migration
