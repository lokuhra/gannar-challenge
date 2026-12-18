-- Up Migration

-- T55a (D925). Two things the public demo accounts need because anyone can use them.

-- 1. One session can end without ending the others: logout revokes the presented token id (`jti`) until the
--    token would have expired anyway. `players.token_version` stays for "log out everywhere".
CREATE TABLE player_revoked_tokens (
  player_id  external_id NOT NULL REFERENCES players (player_id),
  jti        text        NOT NULL CHECK (jti ~ '^[A-Za-z0-9_-]{1,64}$'),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (player_id, jti)
);
CREATE INDEX player_revoked_tokens_expiry_idx ON player_revoked_tokens (expires_at);

-- 2. Demo wallets can be drained by anyone, so a player can put theirs back to the opening amount. The credit
--    is its own append-only table (the ledger rows belong to a bet), and reconciliation counts it:
--    balance = opening_balance + sum(ledger.balance_delta) + sum(wallet_topups.amount).
CREATE TABLE wallet_topups (
  topup_id       bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  player_id      external_id NOT NULL REFERENCES wallets (player_id),
  topup_key      text        NOT NULL CHECK (char_length(topup_key) BETWEEN 1 AND 64),
  amount         bigint      NOT NULL CHECK (amount > 0),
  balance_before bigint      NOT NULL,
  balance_after  bigint      NOT NULL CHECK (balance_after = balance_before + amount),
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (player_id, topup_key)
);
CREATE INDEX wallet_topups_player_idx ON wallet_topups (player_id, created_at DESC);
CREATE TRIGGER wallet_topups_append_only BEFORE UPDATE OR DELETE ON wallet_topups
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();
CREATE TRIGGER wallet_topups_no_truncate BEFORE TRUNCATE ON wallet_topups
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();

-- Tops the wallet of a demo account up to `p_target` (minor units) when its available balance is below
-- `p_threshold`, at most once per `p_cooldown_seconds`. Idempotent by (player, key); every decision is made
-- under the wallet row lock, so it serialises with the reserve and settle functions and never double-credits.
-- outcome: TOPPED_UP, NOT_NEEDED, COOLDOWN or UNKNOWN (no such demo account).
CREATE FUNCTION demo_topup(
  p_player_id text, p_key text, p_threshold bigint, p_target bigint, p_cooldown_seconds integer
) RETURNS TABLE (outcome text, amount bigint, balance bigint, retry_after_seconds integer)
LANGUAGE plpgsql AS $$
DECLARE
  v_wallet wallets%ROWTYPE;
  v_last   timestamptz;
  v_prior  wallet_topups%ROWTYPE;
  v_amount bigint;
  v_wait   integer;
BEGIN
  SELECT w.* INTO v_wallet FROM wallets w JOIN players p USING (player_id)
   WHERE w.player_id = p_player_id AND p.password_hash IS NOT NULL
   FOR UPDATE OF w;
  IF NOT FOUND THEN
    RETURN QUERY SELECT 'UNKNOWN'::text, 0::bigint, 0::bigint, 0;
    RETURN;
  END IF;

  SELECT t.* INTO v_prior FROM wallet_topups t WHERE t.player_id = p_player_id AND t.topup_key = p_key;
  IF FOUND THEN
    RETURN QUERY SELECT 'TOPPED_UP'::text, v_prior.amount, v_wallet.balance, 0;
    RETURN;
  END IF;

  IF v_wallet.balance - v_wallet.held >= p_threshold OR v_wallet.balance >= p_target THEN
    RETURN QUERY SELECT 'NOT_NEEDED'::text, 0::bigint, v_wallet.balance, 0;
    RETURN;
  END IF;

  SELECT max(t.created_at) INTO v_last FROM wallet_topups t WHERE t.player_id = p_player_id;
  IF v_last IS NOT NULL AND v_last + p_cooldown_seconds * interval '1 second' > clock_timestamp() THEN
    v_wait := greatest(1, ceil(extract(epoch FROM (v_last + p_cooldown_seconds * interval '1 second' - clock_timestamp())))::integer);
    RETURN QUERY SELECT 'COOLDOWN'::text, 0::bigint, v_wallet.balance, v_wait;
    RETURN;
  END IF;

  v_amount := p_target - v_wallet.balance;
  UPDATE wallets w2 SET balance = w2.balance + v_amount, updated_at = now() WHERE w2.player_id = p_player_id;
  INSERT INTO wallet_topups (player_id, topup_key, amount, balance_before, balance_after)
  VALUES (p_player_id, p_key, v_amount, v_wallet.balance, v_wallet.balance + v_amount);
  RETURN QUERY SELECT 'TOPPED_UP'::text, v_amount, v_wallet.balance + v_amount, 0;
END;
$$;

-- Down Migration

DROP FUNCTION demo_topup(text, text, bigint, bigint, integer);
DROP TABLE wallet_topups;
DROP TABLE player_revoked_tokens;
