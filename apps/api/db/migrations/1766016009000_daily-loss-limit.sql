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
-- The back office reconciles the counter against the ledger.
SELECT apply_backoffice_grants();

-- Kept by a trigger on the ledger, so every path that moves money (and every running replica) is
-- covered, and each of them already holds the wallet lock. SECURITY DEFINER: the API role reads
-- the counter and cannot write it. The day of a movement is the day of its ledger row (D172), so
-- the counter, the ledger and the backfill agree for a transaction that straddles midnight.
CREATE FUNCTION count_daily_loss() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_day date := (NEW.created_at AT TIME ZONE 'UTC')::date;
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

-- The decision function gets the new limit inside its body (D172): the level is read once for every
-- limit, and a replay or a conflict is answered at the operations key, before the wallet lock.
-- The previous function is kept under another name, unused, so that the down step is a rename.
ALTER FUNCTION decide_reserve(jsonb) RENAME TO decide_reserve_before_daily_loss;
-- It reserves with no daily check: the app must not be able to run it.
REVOKE EXECUTE ON FUNCTION decide_reserve_before_daily_loss(jsonb) FROM gannar_app;

CREATE FUNCTION decide_reserve(p_request jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  -- The default for rule sets published before the limit existed (contracts DEFAULT_DAILY_NET_LOSS).
  c_default_daily_loss constant text := '25000.00';
  v_started     timestamptz := clock_timestamp();
  v_reserve_id  text := p_request ->> 'reserveId';
  v_player_id   text := p_request ->> 'playerId';
  v_currency    text := p_request ->> 'currency';
  v_stake       bigint := (p_request ->> 'stakeMinor')::bigint;
  v_payout      bigint := (p_request ->> 'potentialPayoutMinor')::bigint;
  v_net         bigint := (p_request ->> 'potentialPayoutMinor')::bigint - (p_request ->> 'stakeMinor')::bigint;
  v_is_live     boolean := (p_request ->> 'isLive')::boolean;
  v_hash        bytea := decode(p_request ->> 'payloadHash', 'hex');
  v_version     integer := (p_request ->> 'ruleSetVersion')::integer;
  v_event_ids   text[];
  v_reasons     text[];
  v_checks      jsonb := coalesce(p_request -> 'precheckLimitChecks', '[]'::jsonb);
  v_existing    operations%ROWTYPE;
  v_rules       jsonb;
  v_wallet      wallets%ROWTYPE;
  v_has_wallet  boolean;
  v_level       risk_level := 'LOW';
  v_multiplier  numeric;
  v_limit       bigint;
  v_loss        bigint;
  v_count       bigint;
  v_shards      integer;
  v_shard       smallint := 0;
  v_event       record;
  v_expires_at  timestamptz;
  v_is_accepted boolean;
  v_balance_before jsonb;
  v_balance_after  jsonb;
  v_request_count  integer;
  v_db_ms       numeric;
  v_decision_id uuid;
  v_decided_at  timestamptz;
  v_response    jsonb;
BEGIN
  -- 1. Idempotency: insert-first serialises concurrent duplicates on the primary key (spec 003).
  INSERT INTO operations (operation, reserve_id, payload_hash) VALUES ('RESERVE', v_reserve_id, v_hash)
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN
    SELECT * INTO v_existing FROM operations WHERE operation = 'RESERVE' AND reserve_id = v_reserve_id;
    IF v_existing.payload_hash <> v_hash THEN
      RETURN jsonb_build_object('kind', 'CONFLICT');
    END IF;
    RETURN jsonb_build_object('kind', 'REPLAY',
      'response', v_existing.response || jsonb_build_object('idempotentReplay', true));
  END IF;

  SELECT rules INTO v_rules FROM rule_sets WHERE version = v_version;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown rule set version %', v_version;
  END IF;
  SELECT coalesce(array_agg(DISTINCT event_id ORDER BY event_id), '{}') INTO v_event_ids
    FROM jsonb_array_elements_text(p_request -> 'eventIds') AS event_id;
  SELECT coalesce(array_agg(reason), '{}') INTO v_reasons
    FROM jsonb_array_elements_text(coalesce(p_request -> 'precheckReasons', '[]'::jsonb)) AS reason;

  -- 2. The wallet row lock: every check below sees the state no concurrent reserve can change.
  SELECT * INTO v_wallet FROM wallets WHERE player_id = v_player_id FOR UPDATE;
  v_has_wallet := FOUND;

  IF NOT v_has_wallet THEN
    v_reasons := v_reasons || 'UNKNOWN_PLAYER'::text;
    v_balance_before := balance_json(v_player_id, v_currency, 0, 0);
  ELSE
    v_balance_before := balance_json(v_player_id, v_wallet.currency, v_wallet.balance, v_wallet.held);
    -- Read once: every limit below and the stored decision use this level.
    SELECT coalesce(override_level, level) INTO v_level FROM player_risk WHERE player_id = v_player_id;
    v_level := coalesce(v_level, 'LOW');

    -- Cancel received before this reserve (spec 003 out of order): checked under the wallet lock.
    IF EXISTS (SELECT 1 FROM tombstones WHERE reserve_id = v_reserve_id) THEN
      v_reasons := v_reasons || 'ALREADY_CANCELLED'::text;
    END IF;

    -- 3. Hard limits against the stored level (spec 002), each recorded as a LimitCheck.
    v_checks := v_checks || limit_check('CURRENCY_MISMATCH', v_currency, v_wallet.currency, v_currency = v_wallet.currency);
    IF v_currency <> v_wallet.currency THEN v_reasons := v_reasons || 'CURRENCY_MISMATCH'::text; END IF;

    v_checks := v_checks || limit_check('INSUFFICIENT_FUNDS', money_text(v_stake),
      money_text(v_wallet.balance - v_wallet.held), v_stake <= v_wallet.balance - v_wallet.held);
    IF v_stake > v_wallet.balance - v_wallet.held THEN v_reasons := v_reasons || 'INSUFFICIENT_FUNDS'::text; END IF;

    -- Minimum stake is not scaled by the level (scaling a minimum down would loosen it, D103);
    -- a zero stake is always below the minimum.
    v_limit := greatest(money_minor_of(rule_limit(v_rules, 'minStake', v_is_live)), 1);
    v_checks := v_checks || limit_check('STAKE_BELOW_MIN', money_text(v_stake), money_text(v_limit), v_stake >= v_limit);
    IF v_stake < v_limit THEN v_reasons := v_reasons || 'STAKE_BELOW_MIN'::text; END IF;

    v_checks := v_checks || limit_check('PLAYER_BLOCKED', v_level::text, 'BLOCKED', v_level <> 'BLOCKED');
    IF v_level = 'BLOCKED' THEN
      v_reasons := v_reasons || 'PLAYER_BLOCKED'::text;
    ELSE
      v_multiplier := (v_rules -> 'levelMultipliers' ->> v_level::text)::numeric;

      v_limit := scaled_money_limit(v_rules, 'maxStake', v_is_live, v_multiplier);
      v_checks := v_checks || limit_check('STAKE_ABOVE_MAX', money_text(v_stake), money_text(v_limit), v_stake <= v_limit);
      IF v_stake > v_limit THEN v_reasons := v_reasons || 'STAKE_ABOVE_MAX'::text; END IF;

      v_limit := scaled_money_limit(v_rules, 'maxPayout', v_is_live, v_multiplier);
      v_checks := v_checks || limit_check('PAYOUT_ABOVE_MAX', money_text(v_payout), money_text(v_limit), v_payout <= v_limit);
      IF v_payout > v_limit THEN v_reasons := v_reasons || 'PAYOUT_ABOVE_MAX'::text; END IF;

      v_limit := scaled_money_limit(v_rules, 'playerExposure', v_is_live, v_multiplier);
      v_checks := v_checks || limit_check('PLAYER_EXPOSURE_LIMIT', money_text(v_wallet.exposure + greatest(v_net, 0)),
        money_text(v_limit), v_wallet.exposure + v_net <= v_limit);
      IF v_wallet.exposure + v_net > v_limit THEN v_reasons := v_reasons || 'PLAYER_EXPOSURE_LIMIT'::text; END IF;

      -- Velocity: decisions (accepted or not) of this player in the last 10 s, this one included.
      -- Consistent because every decision of the player is written under this same wallet lock.
      v_limit := floor(((rule_limit(v_rules, 'velocityPer10s', v_is_live))::numeric) * v_multiplier)::bigint;
      SELECT count(*) + 1 INTO v_count FROM decisions
        WHERE player_id = v_player_id AND created_at > now() - interval '10 seconds';
      v_checks := v_checks || limit_check('VELOCITY_LIMIT', v_count::text, v_limit::text, v_count <= v_limit);
      IF v_count > v_limit THEN v_reasons := v_reasons || 'VELOCITY_LIMIT'::text; END IF;

      -- Daily net loss (D171). The day is read after the lock, so it never goes back between two
      -- reserves of one player.
      v_limit := floor(money_minor_of(coalesce(rule_limit(v_rules, 'dailyNetLoss', v_is_live), c_default_daily_loss))
                       * v_multiplier)::bigint;
      SELECT net INTO v_loss FROM player_daily_loss
        WHERE player_id = v_player_id AND day = (clock_timestamp() AT TIME ZONE 'UTC')::date;
      v_loss := coalesce(v_loss, 0) + v_wallet.held + v_stake;
      v_checks := v_checks || limit_check('DAILY_LOSS_LIMIT', money_text(greatest(v_loss, 0)), money_text(v_limit),
        v_loss <= v_limit);
      IF v_loss > v_limit THEN v_reasons := v_reasons || 'DAILY_LOSS_LIMIT'::text; END IF;

      -- Event liability last, and only when everything else passed: its counters are shared by
      -- every player, so a bet that is rejected anyway never locks or touches them.
      IF cardinality(v_reasons) = 0 THEN
        v_shards := (v_rules ->> 'eventLiabilityShards')::integer;
        v_shard := mod(hashtext(v_reserve_id)::bigint + 2147483648, v_shards)::smallint;
        -- Each shard is capped at floor(cap / K): the shards can never sum above the cap (D016).
        v_limit := scaled_money_limit(v_rules, 'eventLiability', v_is_live, v_multiplier) / v_shards;
        SELECT * INTO v_event FROM reserve_event_liability(v_event_ids, v_shard, v_net, v_limit);
        v_checks := v_checks || limit_check('EVENT_LIABILITY_LIMIT', money_text(greatest(v_event.highest_used, 0)),
          money_text(v_limit), v_event.is_applied);
        IF NOT v_event.is_applied THEN v_reasons := v_reasons || 'EVENT_LIABILITY_LIMIT'::text; END IF;
      END IF;
    END IF;
  END IF;

  -- Reason codes once each, in the contract enum order.
  SELECT coalesce(array_agg(code::text ORDER BY code), '{}') INTO v_reasons
    FROM (SELECT DISTINCT reason::reason_code AS code FROM unnest(v_reasons) AS reason) AS distinct_reasons;
  v_is_accepted := cardinality(v_reasons) = 0;
  v_balance_after := v_balance_before;

  -- 4. Accepted: bet, HOLD ledger row and the wallet projection, all under the wallet lock.
  IF v_is_accepted THEN
    v_expires_at := now() + make_interval(secs => (v_rules ->> 'holdTtlSeconds')::integer);
    INSERT INTO bets (reserve_id, player_id, currency, stake, potential_payout, event_ids, liability_shard,
                      is_live, selections, rule_set_version, expires_at)
    VALUES (v_reserve_id, v_player_id, v_currency, v_stake, v_payout, v_event_ids::external_id[], v_shard,
            v_is_live, p_request -> 'selections', v_version, v_expires_at);
    INSERT INTO ledger (player_id, reserve_id, kind, balance_delta, held_delta)
    VALUES (v_player_id, v_reserve_id, 'HOLD', 0, v_stake);
    UPDATE wallets SET held = held + v_stake, exposure = exposure + v_net, updated_at = now()
    WHERE player_id = v_player_id
    RETURNING * INTO v_wallet;
    v_balance_after := balance_json(v_player_id, v_wallet.currency, v_wallet.balance, v_wallet.held);
  END IF;

  -- 5. The decision row (accepted or rejected) with its explanation and stage timings.
  SELECT count(*) + 1 INTO v_request_count FROM decisions WHERE player_id = v_player_id;
  v_db_ms := round((extract(epoch FROM clock_timestamp() - v_started) * 1000)::numeric, 3);
  INSERT INTO decisions (reserve_id, player_id, decision, reason_codes, risk_level, score, explanation,
                         rule_set_version, request_count, timings)
  VALUES (v_reserve_id, v_player_id,
    CASE WHEN v_is_accepted THEN 'ACCEPTED' ELSE 'REJECTED' END::decision_outcome,
    v_reasons::reason_code[], v_level, 0,
    jsonb_build_object(
      'stake', money_text(v_stake), 'potentialPayout', money_text(v_payout), 'currency', v_currency,
      'isLive', v_is_live, 'selections', p_request -> 'selections', 'limitChecks', v_checks,
      'signals', '[]'::jsonb, 'balanceBefore', v_balance_before, 'balanceAfter', v_balance_after),
    v_version, v_request_count,
    jsonb_build_object(
      'parseMs', (p_request #>> '{timings,parseMs}')::numeric,
      'riskMs', (p_request #>> '{timings,riskMs}')::numeric,
      'dbMs', v_db_ms,
      'totalMs', (p_request #>> '{timings,parseMs}')::numeric + (p_request #>> '{timings,riskMs}')::numeric + v_db_ms))
  RETURNING decision_id, created_at INTO v_decision_id, v_decided_at;

  v_response := jsonb_build_object(
    'reserveId', v_reserve_id,
    'decisionId', v_decision_id,
    'decision', CASE WHEN v_is_accepted THEN 'ACCEPTED' ELSE 'REJECTED' END,
    'reasonCodes', to_jsonb(v_reasons),
    'riskLevel', v_level,
    'ruleSetVersion', v_version,
    'balance', v_balance_after,
    'holdExpiresAt', CASE WHEN v_is_accepted THEN iso_utc(v_expires_at) END,
    'idempotentReplay', false,
    'decidedAt', iso_utc(v_decided_at));

  -- 6. The stored response is what every replay returns (write-once, guarded by trigger).
  UPDATE operations SET http_status = 200, response = v_response
  WHERE operation = 'RESERVE' AND reserve_id = v_reserve_id;
  RETURN jsonb_build_object('kind', 'DECIDED', 'response', v_response);
END;
$$;

-- Down Migration

-- The enum value stays (PostgreSQL cannot drop one).
DROP FUNCTION decide_reserve(jsonb);
ALTER FUNCTION decide_reserve_before_daily_loss(jsonb) RENAME TO decide_reserve;
GRANT EXECUTE ON FUNCTION decide_reserve(jsonb) TO gannar_app;
DROP TRIGGER ledger_daily_loss ON ledger;
DROP FUNCTION count_daily_loss();
DROP TABLE player_daily_loss;
