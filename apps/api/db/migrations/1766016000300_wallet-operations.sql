-- Up Migration

-- Debit, settle and cancel, the out-of-order inbox and the expiry job (spec 003, D007, D008,
-- D105). One PL/pgSQL function per provider operation does the atomic part in one round trip.
--
-- Lock order (D103), shared with wallet_reserve, so no two transactions wait on each other in a
-- cycle: operations key -> wallet row -> bet row -> event_liability rows in ascending
-- (event_id, shard). The expiry jobs take bet, wallet and inbox rows with SKIP LOCKED, so they
-- never wait on a row an operation holds.
--
-- A refused operation (invalid transition, expired hold, payout above the potential payout,
-- amount or player that does not match the bet) RAISEs with SQLSTATE 'GW' || HTTP status and the
-- contract error code as message: the whole call rolls back, idempotency key included, so nothing
-- changes (CA-9) and a corrected request can still be applied. The API maps it to the contract
-- Error. Parking and applying always commit, with the response stored for replays.

-- A parked event that turned out invalid for its bet (amount, player or payout): never applied.
ALTER TYPE dead_letter_reason ADD VALUE 'INVALID_EVENT';

-- ---------------------------------------------------------------- small helpers

CREATE FUNCTION operation_problem(p_status integer, p_code text, p_detail text)
RETURNS jsonb LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT jsonb_build_object('status', p_status, 'code', p_code, 'detail', p_detail)
$$;

-- Raises a refusal built by operation_problem (rolls back the whole call).
CREATE FUNCTION raise_operation_problem(p_problem jsonb) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION USING ERRCODE = 'GW' || (p_problem ->> 'status'), MESSAGE = p_problem ->> 'code',
    DETAIL = p_problem ->> 'detail';
END;
$$;

-- True when the hold is gone or past its TTL: debit, settle and cancel answer RESERVE_EXPIRED
-- whether or not the job has run yet (spec 003 "Expiry").
CREATE FUNCTION is_hold_expired(p_bet bets) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT p_bet.state = 'EXPIRED' OR (p_bet.state = 'RESERVED' AND p_bet.expires_at <= now())
$$;

-- Refusals shared by every operation on a known bet, NULL when none applies.
CREATE FUNCTION common_problem(p_bet bets, p_request jsonb) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN p_bet.player_id <> p_request ->> 'playerId' THEN
      operation_problem(409, 'INVALID_STATE', 'playerId does not own this bet')
    WHEN is_hold_expired(p_bet) THEN
      operation_problem(409, 'RESERVE_EXPIRED', 'the hold of this bet expired')
  END
$$;

-- Why `p_bet` cannot take this debit now; NULL when it can. Used by the endpoint and the drain.
CREATE FUNCTION debit_problem(p_bet bets, p_request jsonb) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT coalesce(common_problem(p_bet, p_request), CASE
    WHEN p_bet.state = 'CANCELLED' THEN
      operation_problem(409, 'INVALID_STATE', 'the bet is cancelled')
    WHEN money_minor_of(p_request ->> 'amount') <> p_bet.stake THEN
      operation_problem(409, 'INVALID_STATE', 'amount must equal the reserved stake')
    WHEN p_bet.state = 'SETTLED' AND p_bet.debited_at IS NULL THEN
      operation_problem(409, 'INVALID_STATE', 'the bet was voided before it was charged')
  END)
$$;

-- Why `p_bet` cannot take this settle now; NULL when it can (spec 003, PAYOUT_EXCEEDS_POTENTIAL).
CREATE FUNCTION settle_problem(p_bet bets, p_request jsonb) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT coalesce(common_problem(p_bet, p_request), CASE
    WHEN p_bet.state IN ('CANCELLED', 'SETTLED') THEN
      operation_problem(409, 'INVALID_STATE', 'the bet is already ' || lower(p_bet.state::text))
    WHEN p_request ->> 'result' = 'WON' AND money_minor_of(p_request ->> 'payout') > p_bet.potential_payout THEN
      operation_problem(422, 'PAYOUT_EXCEEDS_POTENTIAL', 'payout is above the potential payout of the bet')
  END)
$$;

-- Why `p_bet` cannot be cancelled now; NULL when it can.
CREATE FUNCTION cancel_problem(p_bet bets, p_request jsonb) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT coalesce(common_problem(p_bet, p_request), CASE
    WHEN p_bet.state IN ('CANCELLED', 'SETTLED') THEN
      operation_problem(409, 'INVALID_STATE', 'the bet is already ' || lower(p_bet.state::text))
  END)
$$;

-- ---------------------------------------------------------------- money movements

-- One ledger row and the same deltas on the wallet projection, always together, so
-- `balance = opening + sum(balance_delta)` and `held = sum(held_delta)` hold by construction.
-- The caller holds the wallet lock; the wallet CHECKs are the last line of defence.
CREATE FUNCTION post_ledger(p_bet bets, p_kind ledger_kind, p_balance_delta bigint, p_held_delta bigint)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO ledger (player_id, reserve_id, kind, balance_delta, held_delta)
  VALUES (p_bet.player_id, p_bet.reserve_id, p_kind, p_balance_delta, p_held_delta);
  UPDATE wallets SET balance = balance + p_balance_delta, held = held + p_held_delta, updated_at = now()
  WHERE player_id = p_bet.player_id;
$$;

-- The bet stops being open: its net liability leaves the player exposure and every event shard it
-- was charged to at reserve time. Event rows are locked in ascending event_id (D103).
CREATE FUNCTION close_bet_liability(p_bet bets) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE wallets SET exposure = exposure - p_bet.net_liability WHERE player_id = p_bet.player_id;
  PERFORM 1 FROM event_liability
    WHERE event_id = ANY (p_bet.event_ids) AND shard = p_bet.liability_shard
    ORDER BY event_id FOR UPDATE;
  UPDATE event_liability SET used = used - p_bet.net_liability
  WHERE event_id = ANY (p_bet.event_ids) AND shard = p_bet.liability_shard;
END;
$$;

-- Debit of a locked bet that passed debit_problem. Returns the contract outcome: ALREADY_APPLIED
-- when an earlier settle already charged it (implicit debit, CA-6), else APPLIED.
CREATE FUNCTION apply_debit(p_bet bets) RETURNS text
LANGUAGE plpgsql AS $$
BEGIN
  IF p_bet.debited_at IS NOT NULL THEN
    RETURN 'ALREADY_APPLIED';
  END IF;
  PERFORM post_ledger(p_bet, 'DEBIT', -p_bet.stake, -p_bet.stake);
  UPDATE bets SET state = 'DEBITED', debited_at = now() WHERE reserve_id = p_bet.reserve_id;
  RETURN 'APPLIED';
END;
$$;

-- Settle of a locked bet that passed settle_problem (spec 003 money model). WON/LOST on a bet not
-- charged yet charges it first in the same transaction (implicit debit, D008); VOID is a cancel.
-- LOST and VOID never pay, whatever the payout field says.
CREATE FUNCTION apply_settle(p_bet bets, p_request jsonb) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  v_result     settle_result := (p_request ->> 'result')::settle_result;
  v_payout     bigint := CASE WHEN p_request ->> 'result' = 'WON' THEN money_minor_of(p_request ->> 'payout') ELSE 0 END;
  v_is_charged boolean := p_bet.debited_at IS NOT NULL;
BEGIN
  IF v_result = 'VOID' THEN
    IF v_is_charged THEN
      PERFORM post_ledger(p_bet, 'REFUND', p_bet.stake, 0);
    ELSE
      PERFORM post_ledger(p_bet, 'RELEASE', 0, -p_bet.stake);
    END IF;
  ELSE
    IF NOT v_is_charged THEN
      PERFORM post_ledger(p_bet, 'DEBIT', -p_bet.stake, -p_bet.stake);
    END IF;
    IF v_payout > 0 THEN
      PERFORM post_ledger(p_bet, 'PAYOUT', v_payout, 0);
    END IF;
  END IF;
  PERFORM close_bet_liability(p_bet);
  UPDATE bets SET state = 'SETTLED', settle_result = v_result, payout = v_payout, settled_at = now(),
    debited_at = CASE WHEN v_result = 'VOID' THEN debited_at ELSE coalesce(debited_at, now()) END
  WHERE reserve_id = p_bet.reserve_id;
  RETURN 'APPLIED';
END;
$$;

-- Cancel of a locked bet that passed cancel_problem: release the hold, or refund a charged stake.
CREATE FUNCTION apply_cancel(p_bet bets) RETURNS text
LANGUAGE plpgsql AS $$
BEGIN
  IF p_bet.debited_at IS NOT NULL THEN
    PERFORM post_ledger(p_bet, 'REFUND', p_bet.stake, 0);
  ELSE
    PERFORM post_ledger(p_bet, 'RELEASE', 0, -p_bet.stake);
  END IF;
  PERFORM close_bet_liability(p_bet);
  UPDATE bets SET state = 'CANCELLED', cancelled_at = now() WHERE reserve_id = p_bet.reserve_id;
  RETURN 'APPLIED';
END;
$$;

-- ---------------------------------------------------------------- idempotency and responses

-- Insert-first on (operation, reserveId): concurrent duplicates wait on the primary key. NULL when
-- this call owns the key; else the stored response (REPLAY) or CONFLICT for another payload.
CREATE FUNCTION claim_operation(p_operation operation_kind, p_reserve_id text, p_hash bytea)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_existing operations%ROWTYPE;
BEGIN
  INSERT INTO operations (operation, reserve_id, payload_hash) VALUES (p_operation, p_reserve_id, p_hash)
  ON CONFLICT DO NOTHING;
  IF FOUND THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_existing FROM operations WHERE operation = p_operation AND reserve_id = p_reserve_id;
  IF v_existing.payload_hash <> p_hash THEN
    RETURN jsonb_build_object('kind', 'CONFLICT');
  END IF;
  RETURN jsonb_build_object('kind', 'REPLAY', 'status', v_existing.http_status,
    'response', CASE WHEN v_existing.http_status = 200
                     THEN v_existing.response || jsonb_build_object('idempotentReplay', true)
                     ELSE v_existing.response END);
END;
$$;

-- Stores the response of a call that owns its key (write-once) and returns the result.
CREATE FUNCTION store_operation(p_operation operation_kind, p_reserve_id text, p_kind text,
                                p_status integer, p_response jsonb)
RETURNS jsonb LANGUAGE sql AS $$
  UPDATE operations SET http_status = p_status, response = p_response
  WHERE operation = p_operation AND reserve_id = p_reserve_id;
  SELECT jsonb_build_object('kind', p_kind, 'status', p_status, 'response', p_response);
$$;

-- Contract OperationResponse after an applied operation, read under the locks just used.
CREATE FUNCTION finish_operation(p_operation operation_kind, p_bet bets, p_outcome text)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_wallet wallets%ROWTYPE;
  v_state  bet_state;
BEGIN
  SELECT * INTO v_wallet FROM wallets WHERE player_id = p_bet.player_id;
  SELECT state INTO v_state FROM bets WHERE reserve_id = p_bet.reserve_id;
  RETURN store_operation(p_operation, p_bet.reserve_id, 'APPLIED', 200, jsonb_build_object(
    'reserveId', p_bet.reserve_id,
    'operation', p_operation,
    'outcome', p_outcome,
    'betState', v_state,
    'balance', balance_json(v_wallet.player_id, v_wallet.currency, v_wallet.balance, v_wallet.held),
    'idempotentReplay', false,
    'processedAt', iso_utc(now())));
END;
$$;

-- Locks the request player's wallet, then the bet (D103). All-NULL row when the bet is unknown.
-- Parking and draining both run under this wallet lock, so a parked event and its reserve are
-- serialised: either the reserve sees the event and drains it, or the event sees the bet.
CREATE FUNCTION lock_bet(p_request jsonb) RETURNS bets
LANGUAGE plpgsql AS $$
DECLARE
  v_bet bets;
BEGIN
  PERFORM 1 FROM wallets WHERE player_id = p_request ->> 'playerId' FOR UPDATE;
  SELECT * INTO v_bet FROM bets WHERE reserve_id = p_request ->> 'reserveId' FOR UPDATE;
  RETURN v_bet;
END;
$$;

-- The bet is unknown: park a debit/settle in inbox_events, or leave a tombstone for a cancel, and
-- answer 202 PARKED (spec 003 CA-7). A reserve that was already decided without a bet was
-- rejected, so there is nothing to wait for: 409, nothing stored.
CREATE FUNCTION park_operation(p_operation operation_kind, p_request jsonb, p_hash bytea)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_reserve_id text := p_request ->> 'reserveId';
BEGIN
  IF EXISTS (SELECT 1 FROM decisions WHERE reserve_id = v_reserve_id) THEN
    PERFORM raise_operation_problem(
      operation_problem(409, 'INVALID_STATE', 'the reserve of this bet was rejected'));
  END IF;
  IF p_operation = 'CANCEL' THEN
    INSERT INTO tombstones (reserve_id, payload, payload_hash) VALUES (v_reserve_id, p_request, p_hash);
  ELSE
    INSERT INTO inbox_events (operation, reserve_id, payload, payload_hash)
    VALUES (p_operation, v_reserve_id, p_request, p_hash);
  END IF;
  RETURN store_operation(p_operation, v_reserve_id, 'PARKED', 202, jsonb_build_object(
    'reserveId', v_reserve_id, 'operation', p_operation, 'status', 'PARKED', 'parkedAt', iso_utc(now())));
END;
$$;

-- ---------------------------------------------------------------- the three operations

-- POST /v1/wallet/debit. Input: validated DebitRequest and the hex SHA-256 of its canonical JSON.
-- Output: {kind: APPLIED | PARKED | REPLAY, status, response} or {kind: CONFLICT}; refusals raise.
CREATE FUNCTION wallet_debit(p_request jsonb, p_payload_hash text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_hash  bytea := decode(p_payload_hash, 'hex');
  v_claim jsonb := claim_operation('DEBIT', p_request ->> 'reserveId', v_hash);
  v_bet   bets;
BEGIN
  IF v_claim IS NOT NULL THEN
    RETURN v_claim;
  END IF;
  v_bet := lock_bet(p_request);
  IF v_bet.reserve_id IS NULL THEN
    RETURN park_operation('DEBIT', p_request, v_hash);
  END IF;
  IF debit_problem(v_bet, p_request) IS NOT NULL THEN
    PERFORM raise_operation_problem(debit_problem(v_bet, p_request));
  END IF;
  RETURN finish_operation('DEBIT', v_bet, apply_debit(v_bet));
END;
$$;

-- POST /v1/wallet/settle (same input and output shape as wallet_debit).
CREATE FUNCTION wallet_settle(p_request jsonb, p_payload_hash text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_hash  bytea := decode(p_payload_hash, 'hex');
  v_claim jsonb := claim_operation('SETTLE', p_request ->> 'reserveId', v_hash);
  v_bet   bets;
BEGIN
  IF v_claim IS NOT NULL THEN
    RETURN v_claim;
  END IF;
  v_bet := lock_bet(p_request);
  IF v_bet.reserve_id IS NULL THEN
    RETURN park_operation('SETTLE', p_request, v_hash);
  END IF;
  IF settle_problem(v_bet, p_request) IS NOT NULL THEN
    PERFORM raise_operation_problem(settle_problem(v_bet, p_request));
  END IF;
  RETURN finish_operation('SETTLE', v_bet, apply_settle(v_bet, p_request));
END;
$$;

-- POST /v1/wallet/cancel (same input and output shape as wallet_debit).
CREATE FUNCTION wallet_cancel(p_request jsonb, p_payload_hash text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_hash  bytea := decode(p_payload_hash, 'hex');
  v_claim jsonb := claim_operation('CANCEL', p_request ->> 'reserveId', v_hash);
  v_bet   bets;
BEGIN
  IF v_claim IS NOT NULL THEN
    RETURN v_claim;
  END IF;
  v_bet := lock_bet(p_request);
  IF v_bet.reserve_id IS NULL THEN
    RETURN park_operation('CANCEL', p_request, v_hash);
  END IF;
  IF cancel_problem(v_bet, p_request) IS NOT NULL THEN
    PERFORM raise_operation_problem(cancel_problem(v_bet, p_request));
  END IF;
  RETURN finish_operation('CANCEL', v_bet, apply_cancel(v_bet));
END;
$$;

-- ---------------------------------------------------------------- inbox drain on reserve

-- Moves a parked event to dead_letters (it will never be applied).
CREATE FUNCTION dead_letter_event(p_event inbox_events, p_reason dead_letter_reason) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO dead_letters (operation, reserve_id, payload, payload_hash, reason, received_at)
  VALUES (p_event.operation, p_event.reserve_id, p_event.payload, p_event.payload_hash, p_reason,
          p_event.received_at)
  ON CONFLICT DO NOTHING;
  DELETE FROM inbox_events WHERE operation = p_event.operation AND reserve_id = p_event.reserve_id;
$$;

-- Runs in the reserve's transaction, under its wallet lock (spec 003 CA-7, CA-7b). Accepted: the
-- parked debit, then the parked settle, are applied exactly once (an event invalid for the bet is
-- dead-lettered INVALID_EVENT). Rejected: every parked event is dead-lettered RESERVE_REJECTED, so
-- a rejected bet is never charged or paid.
CREATE FUNCTION drain_inbox(p_reserve_id text, p_is_accepted boolean) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  v_event   inbox_events;
  v_bet     bets;
  v_problem jsonb;
BEGIN
  FOR v_event IN
    SELECT * FROM inbox_events WHERE reserve_id = p_reserve_id AND applied_at IS NULL
    ORDER BY operation FOR UPDATE
  LOOP
    IF NOT p_is_accepted THEN
      PERFORM dead_letter_event(v_event, 'RESERVE_REJECTED');
      CONTINUE;
    END IF;
    SELECT * INTO v_bet FROM bets WHERE reserve_id = p_reserve_id FOR UPDATE;
    v_problem := CASE v_event.operation WHEN 'DEBIT' THEN debit_problem(v_bet, v_event.payload)
                                        ELSE settle_problem(v_bet, v_event.payload) END;
    IF v_problem IS NOT NULL THEN
      PERFORM dead_letter_event(v_event, 'INVALID_EVENT');
      CONTINUE;
    END IF;
    IF v_event.operation = 'DEBIT' THEN
      PERFORM apply_debit(v_bet);
    ELSE
      PERFORM apply_settle(v_bet, v_event.payload);
    END IF;
    UPDATE inbox_events SET applied_at = now()
    WHERE operation = v_event.operation AND reserve_id = p_reserve_id;
  END LOOP;
END;
$$;

-- wallet_reserve keeps its decision logic (T04) and drains the inbox in the same transaction.
ALTER FUNCTION wallet_reserve(jsonb) RENAME TO decide_reserve;

CREATE FUNCTION wallet_reserve(p_request jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_result jsonb := decide_reserve(p_request);
BEGIN
  IF v_result ->> 'kind' = 'DECIDED' THEN
    PERFORM drain_inbox(p_request ->> 'reserveId', v_result #>> '{response,decision}' = 'ACCEPTED');
  END IF;
  RETURN v_result;
END;
$$;

-- ---------------------------------------------------------------- expiry jobs

-- Expires up to p_batch_size reserved bets past their TTL (spec 003 CA-10): RELEASE, exposure and
-- event liability back, state EXPIRED. Bet and wallet rows are claimed with SKIP LOCKED, so
-- concurrent job instances split the work and an operation in progress is never waited on (the
-- bet is picked up by a later run). Event rows of the whole batch are then locked in ascending
-- order before any is changed (D103). Returns the number of bets expired.
CREATE FUNCTION wallet_expire_holds(p_batch_size integer) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  v_reserve_ids text[];
  v_bet         bets;
BEGIN
  SELECT coalesce(array_agg(claimed.reserve_id), '{}') INTO v_reserve_ids FROM (
    SELECT b.reserve_id FROM bets b JOIN wallets w ON w.player_id = b.player_id
    WHERE b.state = 'RESERVED' AND b.expires_at <= now()
    ORDER BY b.expires_at
    LIMIT p_batch_size
    FOR UPDATE OF b, w SKIP LOCKED
  ) AS claimed;
  PERFORM 1 FROM event_liability el
    WHERE (el.event_id, el.shard) IN (
      SELECT unnest(b.event_ids), b.liability_shard FROM bets b WHERE b.reserve_id = ANY (v_reserve_ids))
    ORDER BY el.event_id, el.shard
    FOR UPDATE;
  FOR v_bet IN SELECT * FROM bets WHERE reserve_id = ANY (v_reserve_ids) ORDER BY reserve_id LOOP
    PERFORM post_ledger(v_bet, 'RELEASE', 0, -v_bet.stake);
    PERFORM close_bet_liability(v_bet);
    UPDATE bets SET state = 'EXPIRED', expired_at = now() WHERE reserve_id = v_bet.reserve_id;
  END LOOP;
  RETURN cardinality(v_reserve_ids);
END;
$$;

-- Parked events not applicable after p_max_age_seconds move to dead letters (INBOX_EXPIRED).
CREATE FUNCTION wallet_expire_inbox(p_max_age_seconds integer, p_batch_size integer) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  v_event inbox_events;
  v_count integer := 0;
BEGIN
  FOR v_event IN
    SELECT * FROM inbox_events
    WHERE applied_at IS NULL AND received_at <= now() - make_interval(secs => p_max_age_seconds)
    ORDER BY received_at
    LIMIT p_batch_size
    FOR UPDATE SKIP LOCKED
  LOOP
    PERFORM dead_letter_event(v_event, 'INBOX_EXPIRED');
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$$;

-- Down Migration

-- The INVALID_EVENT value of dead_letter_reason stays (PostgreSQL cannot drop an enum value).
DROP FUNCTION IF EXISTS wallet_expire_inbox(integer, integer);
DROP FUNCTION IF EXISTS wallet_expire_holds(integer);
DROP FUNCTION IF EXISTS wallet_reserve(jsonb);
ALTER FUNCTION decide_reserve(jsonb) RENAME TO wallet_reserve;
DROP FUNCTION IF EXISTS drain_inbox(text, boolean);
DROP FUNCTION IF EXISTS dead_letter_event(inbox_events, dead_letter_reason);
DROP FUNCTION IF EXISTS wallet_cancel(jsonb, text);
DROP FUNCTION IF EXISTS wallet_settle(jsonb, text);
DROP FUNCTION IF EXISTS wallet_debit(jsonb, text);
DROP FUNCTION IF EXISTS park_operation(operation_kind, jsonb, bytea);
DROP FUNCTION IF EXISTS lock_bet(jsonb);
DROP FUNCTION IF EXISTS finish_operation(operation_kind, bets, text);
DROP FUNCTION IF EXISTS store_operation(operation_kind, text, text, integer, jsonb);
DROP FUNCTION IF EXISTS claim_operation(operation_kind, text, bytea);
DROP FUNCTION IF EXISTS apply_cancel(bets);
DROP FUNCTION IF EXISTS apply_settle(bets, jsonb);
DROP FUNCTION IF EXISTS apply_debit(bets);
DROP FUNCTION IF EXISTS close_bet_liability(bets);
DROP FUNCTION IF EXISTS post_ledger(bets, ledger_kind, bigint, bigint);
DROP FUNCTION IF EXISTS cancel_problem(bets, jsonb);
DROP FUNCTION IF EXISTS settle_problem(bets, jsonb);
DROP FUNCTION IF EXISTS debit_problem(bets, jsonb);
DROP FUNCTION IF EXISTS common_problem(bets, jsonb);
DROP FUNCTION IF EXISTS is_hold_expired(bets);
DROP FUNCTION IF EXISTS raise_operation_problem(jsonb);
DROP FUNCTION IF EXISTS operation_problem(integer, text, text);
