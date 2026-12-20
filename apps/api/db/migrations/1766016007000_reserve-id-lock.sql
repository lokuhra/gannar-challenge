-- Up Migration

-- T129 (D169): reserve, debit, settle and cancel of one reserveId are serialised. `lock_bet` locks
-- the wallet of the request's playerId (nothing when that player has none), so an operation that
-- arrives before its reserve with another or an unknown playerId shared no lock with the reserve:
-- it could be parked after the reserve drained the inbox, or leave its tombstone after the reserve
-- had looked for it. Every path now takes a transaction advisory lock on the reserveId first.
--
-- Lock order (extends D103 and D137): reserveId lock -> player closing lock (reserve with a demo
-- event, settle) -> operations key -> wallet row -> bet row -> event_liability rows ascending.
-- Each transaction takes one reserveId lock, and takes it before anything else, so whoever waits
-- for it holds nothing and no new cycle is possible. The expiry jobs and the top-up take none:
-- they create no bet and park nothing, and the drain runs inside the reserve that holds the lock.
CREATE FUNCTION lock_reserve_id(p_reserve_id text) RETURNS void
LANGUAGE sql AS $$
  SELECT pg_advisory_xact_lock(hashtextextended('reserve:' || p_reserve_id, 0))
$$;

-- The existing functions keep their bodies; each entry point takes the lock and then calls them.
ALTER FUNCTION wallet_reserve_core(jsonb) RENAME TO wallet_reserve_closing;
CREATE FUNCTION wallet_reserve_core(p_request jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM lock_reserve_id(p_request ->> 'reserveId');
  RETURN wallet_reserve_closing(p_request);
END;
$$;

ALTER FUNCTION wallet_debit(jsonb, text) RENAME TO decide_debit;
CREATE FUNCTION wallet_debit(p_request jsonb, p_payload_hash text) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM lock_reserve_id(p_request ->> 'reserveId');
  RETURN decide_debit(p_request, p_payload_hash);
END;
$$;

ALTER FUNCTION wallet_cancel(jsonb, text) RENAME TO decide_cancel;
CREATE FUNCTION wallet_cancel(p_request jsonb, p_payload_hash text) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM lock_reserve_id(p_request ->> 'reserveId');
  RETURN decide_cancel(p_request, p_payload_hash);
END;
$$;

CREATE OR REPLACE FUNCTION wallet_settle_core(p_request jsonb, p_payload_hash text) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM lock_reserve_id(p_request ->> 'reserveId');
  PERFORM lock_player_closing(p_request ->> 'playerId');
  RETURN decide_settle(p_request, p_payload_hash);
END;
$$;

-- Down Migration

CREATE OR REPLACE FUNCTION wallet_settle_core(p_request jsonb, p_payload_hash text) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM lock_player_closing(p_request ->> 'playerId');
  RETURN decide_settle(p_request, p_payload_hash);
END;
$$;

DROP FUNCTION wallet_cancel(jsonb, text);
ALTER FUNCTION decide_cancel(jsonb, text) RENAME TO wallet_cancel;
DROP FUNCTION wallet_debit(jsonb, text);
ALTER FUNCTION decide_debit(jsonb, text) RENAME TO wallet_debit;
DROP FUNCTION wallet_reserve_core(jsonb);
ALTER FUNCTION wallet_reserve_closing(jsonb) RENAME TO wallet_reserve_core;
DROP FUNCTION lock_reserve_id(text);
