-- Up Migration

-- T135 (D171, spec 002 "Daily net loss limit"): a player's net loss of the UTC day, plus the new
-- stake, never exceeds the limit of their level. Net loss = stakes charged today + stakes on hold
-- - payouts received today. It is checked under the wallet lock, like every other player limit.
ALTER TYPE reason_code ADD VALUE IF NOT EXISTS 'DAILY_LOSS_LIMIT';

-- Money charged minus money received per player and UTC day (cents; negative on a winning day).
-- Holds are not here: they are `wallets.held`. No foreign key: the backfill below must not lock
-- wallet rows while old replicas hold them and wait for the ledger.
CREATE TABLE player_daily_loss (
  player_id external_id NOT NULL,
  day       date        NOT NULL,
  net       bigint      NOT NULL,
  PRIMARY KEY (player_id, day)
);
REVOKE INSERT, UPDATE, DELETE ON player_daily_loss FROM gannar_app;

-- Kept by a trigger on the ledger, so every path that moves money (and every running replica) is
-- covered, and each of them already holds the wallet lock. SECURITY DEFINER: the API role reads
-- the counter and cannot write it.
CREATE FUNCTION count_daily_loss() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_day date := (clock_timestamp() AT TIME ZONE 'UTC')::date;
BEGIN
  -- The refund of a charge of an earlier day (cancel, void) gives nothing back today.
  IF NEW.kind = 'REFUND' AND NOT EXISTS (
    SELECT 1 FROM ledger l WHERE l.reserve_id = NEW.reserve_id AND l.kind = 'DEBIT'
      AND (l.created_at AT TIME ZONE 'UTC')::date = v_day) THEN
    RETURN NULL;
  END IF;
  INSERT INTO player_daily_loss AS d (player_id, day, net)
  VALUES (NEW.player_id, v_day, -NEW.balance_delta)
  ON CONFLICT (player_id, day) DO UPDATE SET net = d.net + excluded.net;
  RETURN NULL;
END;
$$;

-- CREATE TRIGGER blocks ledger inserts until this migration commits, so the backfill misses none.
CREATE TRIGGER ledger_daily_loss AFTER INSERT ON ledger
  FOR EACH ROW WHEN (NEW.kind IN ('DEBIT', 'PAYOUT', 'REFUND'))
  EXECUTE FUNCTION count_daily_loss();

INSERT INTO player_daily_loss (player_id, day, net)
SELECT l.player_id, (now() AT TIME ZONE 'UTC')::date, -sum(l.balance_delta)
FROM ledger l
WHERE l.kind IN ('DEBIT', 'PAYOUT', 'REFUND')
  AND (l.created_at AT TIME ZONE 'UTC')::date = (now() AT TIME ZONE 'UTC')::date
  AND (l.kind <> 'REFUND' OR EXISTS (
    SELECT 1 FROM ledger d WHERE d.reserve_id = l.reserve_id AND d.kind = 'DEBIT'
      AND (d.created_at AT TIME ZONE 'UTC')::date = (now() AT TIME ZONE 'UTC')::date))
GROUP BY l.player_id;

-- The decision function keeps its body; the new limit is added in front of it as one more limit
-- check (and reason), the way EVENT_CLOSED is. The reserveId lock is already held by every caller
-- (D169), so taking the wallet row before the operations key cannot close a cycle.
ALTER FUNCTION decide_reserve(jsonb) RENAME TO decide_reserve_before_daily_loss;

CREATE FUNCTION decide_reserve(p_request jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  -- The default for rule sets published before the limit existed (contracts DEFAULT_DAILY_NET_LOSS).
  c_default_limit constant text := '25000.00';
  v_request  jsonb := p_request;
  v_player   text := p_request ->> 'playerId';
  v_stake    bigint := (p_request ->> 'stakeMinor')::bigint;
  v_is_live  boolean := (p_request ->> 'isLive')::boolean;
  v_held     bigint;
  v_level    risk_level;
  v_rules    jsonb;
  v_loss     bigint;
  v_limit    bigint;
BEGIN
  SELECT held INTO v_held FROM wallets WHERE player_id = v_player FOR UPDATE;
  -- An unknown player and a blocked one are rejected by the function below without limit checks.
  IF FOUND THEN
    SELECT coalesce(override_level, level) INTO v_level FROM player_risk WHERE player_id = v_player;
    v_level := coalesce(v_level, 'LOW');
    IF v_level <> 'BLOCKED' THEN
      SELECT rules INTO v_rules FROM rule_sets WHERE version = (p_request ->> 'ruleSetVersion')::integer;
      v_limit := floor(money_minor_of(coalesce(rule_limit(v_rules, 'dailyNetLoss', v_is_live), c_default_limit))
                       * (v_rules -> 'levelMultipliers' ->> v_level::text)::numeric)::bigint;
      -- The day is read after the lock, so it never goes back between two reserves of one player.
      SELECT net INTO v_loss FROM player_daily_loss
        WHERE player_id = v_player AND day = (clock_timestamp() AT TIME ZONE 'UTC')::date;
      v_loss := coalesce(v_loss, 0) + v_held + v_stake;
      v_request := jsonb_set(v_request, '{precheckLimitChecks}',
        coalesce(v_request -> 'precheckLimitChecks', '[]'::jsonb)
        || limit_check('DAILY_LOSS_LIMIT', money_text(greatest(v_loss, 0)), money_text(v_limit), v_loss <= v_limit));
      IF v_loss > v_limit THEN
        v_request := jsonb_set(v_request, '{precheckReasons}',
          coalesce(v_request -> 'precheckReasons', '[]'::jsonb) || to_jsonb('DAILY_LOSS_LIMIT'::text));
      END IF;
    END IF;
  END IF;
  RETURN decide_reserve_before_daily_loss(v_request);
END;
$$;

-- Down Migration

-- The enum value stays (PostgreSQL cannot drop one).
DROP FUNCTION decide_reserve(jsonb);
ALTER FUNCTION decide_reserve_before_daily_loss(jsonb) RENAME TO decide_reserve;
DROP TRIGGER ledger_daily_loss ON ledger;
DROP FUNCTION count_daily_loss();
DROP TABLE player_daily_loss;
