-- Up Migration

-- wallet_reserve: the atomic part of POST /v1/wallet/reserve in one round trip (spec 003 hot path,
-- D007, D103). Money is bigint cents; limits come from the rule-set version chosen by the caller.
-- Lock order, shared by every money function: operations key -> wallet row -> event_liability
-- rows in ascending event_id (D016, spec 002 CA-3b), so no two transactions wait on each other
-- in a cycle.

-- 2000 -> '20.00'. Only for non-negative amounts (every amount reported here is >= 0).
CREATE FUNCTION money_text(p_minor bigint) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT (p_minor / 100)::text || '.' || lpad((p_minor % 100)::text, 2, '0')
$$;

-- '500.00' -> 50000. Rule-set money values are contract Money strings (exactly two decimals).
CREATE FUNCTION money_minor_of(p_text text) RETURNS bigint
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT (p_text::numeric * 100)::bigint
$$;

-- ISO 8601 in UTC with milliseconds, as the contract date-time.
CREATE FUNCTION iso_utc(p_at timestamptz) RETURNS text
LANGUAGE sql STABLE STRICT PARALLEL SAFE AS $$
  SELECT to_char(p_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

-- Contract Balance of a wallet.
CREATE FUNCTION balance_json(p_player_id text, p_currency text, p_balance bigint, p_held bigint)
RETURNS jsonb LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT jsonb_build_object('playerId', p_player_id, 'currency', p_currency,
    'total', money_text(p_balance), 'held', money_text(p_held), 'available', money_text(p_balance - p_held))
$$;

-- Contract LimitCheck.
CREATE FUNCTION limit_check(p_code text, p_value text, p_limit text, p_is_passed boolean)
RETURNS jsonb LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT jsonb_build_object('code', p_code, 'value', p_value, 'limit', p_limit, 'isPassed', p_is_passed)
$$;

-- A rule-set limit: the `live` value when the bet has a live selection and one is set, else `base`.
CREATE FUNCTION rule_limit(p_rules jsonb, p_name text, p_is_live boolean)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN p_is_live THEN coalesce(p_rules #>> ARRAY['limits', p_name, 'live'], p_rules #>> ARRAY['limits', p_name, 'base'])
              ELSE p_rules #>> ARRAY['limits', p_name, 'base'] END
$$;

-- A money limit scaled by the level multiplier, rounded down to the cent (never loosens a cap).
-- numeric arithmetic is exact decimal: no float touches money (conventions/03).
CREATE FUNCTION scaled_money_limit(p_rules jsonb, p_name text, p_is_live boolean, p_multiplier numeric)
RETURNS bigint LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT floor(money_minor_of(rule_limit(p_rules, p_name, p_is_live)) * p_multiplier)::bigint
$$;

-- Event liability (spec 002, D016): lock this bet's shard rows of every event in ascending event_id
-- order, then charge `p_net` to all of them only if every one stays within `p_shard_cap`. Returns
-- the highest resulting `used` (for the explanation) and whether it was applied.
CREATE FUNCTION reserve_event_liability(p_event_ids text[], p_shard smallint, p_net bigint, p_shard_cap bigint,
                                        OUT highest_used bigint, OUT is_applied boolean)
LANGUAGE plpgsql AS $$
DECLARE
  v_updated integer;
BEGIN
  INSERT INTO event_liability (event_id, shard)
    SELECT event_id, p_shard FROM unnest(p_event_ids) AS event_id ORDER BY event_id
    ON CONFLICT DO NOTHING;
  SELECT max(locked.used) INTO highest_used FROM (
    SELECT used FROM event_liability
    WHERE event_id = ANY (p_event_ids) AND shard = p_shard
    ORDER BY event_id
    FOR UPDATE
  ) AS locked;
  highest_used := highest_used + p_net;
  is_applied := highest_used <= p_shard_cap;
  IF NOT is_applied THEN
    RETURN;
  END IF;
  -- Conditional update as the last line of defence: under the row locks it always matches.
  UPDATE event_liability SET used = used + p_net
  WHERE event_id = ANY (p_event_ids) AND shard = p_shard AND used + p_net <= p_shard_cap;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> cardinality(p_event_ids) THEN
    RAISE EXCEPTION 'event liability cap would be exceeded';
  END IF;
END;
$$;

-- Decides and applies one reserve. Input (built by the API from a validated ReserveRequest):
--   reserveId, playerId, currency, stakeMinor, potentialPayoutMinor (decimal strings), isLive,
--   eventIds, selections, payloadHash (hex SHA-256), ruleSetVersion, precheckReasons,
--   precheckLimitChecks (pure checks done in TypeScript), timings {parseMs, riskMs}.
-- Output: {kind: DECIDED | REPLAY, response: ReserveResponse} or {kind: CONFLICT}.
CREATE FUNCTION wallet_reserve(p_request jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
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

DROP FUNCTION IF EXISTS wallet_reserve(jsonb);
DROP FUNCTION IF EXISTS reserve_event_liability(text[], smallint, bigint, bigint);
DROP FUNCTION IF EXISTS scaled_money_limit(jsonb, text, boolean, numeric);
DROP FUNCTION IF EXISTS rule_limit(jsonb, text, boolean);
DROP FUNCTION IF EXISTS limit_check(text, text, text, boolean);
DROP FUNCTION IF EXISTS balance_json(text, text, bigint, bigint);
DROP FUNCTION IF EXISTS iso_utc(timestamptz);
DROP FUNCTION IF EXISTS money_minor_of(text);
DROP FUNCTION IF EXISTS money_text(bigint);
