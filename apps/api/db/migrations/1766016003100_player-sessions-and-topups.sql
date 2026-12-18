-- Up Migration

-- T55a/T55b (D925). Two things the public demo accounts need because anyone can use them.

-- 1. One session can end without ending the others: logout revokes the presented token id (`jti`) until the
--    token would have expired anyway. `players.token_version` stays for "log out everywhere". Rows are inserted
--    and cleaned up (DELETE), never rewritten.
CREATE TABLE player_revoked_tokens (
  player_id  external_id NOT NULL REFERENCES players (player_id),
  jti        text        NOT NULL CHECK (jti ~ '^[A-Za-z0-9_-]{1,64}$'),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (player_id, jti)
);
CREATE INDEX player_revoked_tokens_expiry_idx ON player_revoked_tokens (expires_at);
REVOKE UPDATE ON player_revoked_tokens FROM gannar_app;

-- 2. Demo wallets can be drained by anyone, so a player can put theirs back to 1,000.00. The credit is a ledger
--    row of its own kind, so `balance = opening_balance + sum(ledger.balance_delta)` keeps holding everywhere
--    (reconciliation, the chaos harness, wallets_reconcile_ok) and the ledger stays append-only through its
--    triggers and REVOKEs. A top-up belongs to no bet: reserve_id is null for this kind and for no other, and
--    `topup_id` (the caller's idempotency key) is set for this kind and for no other.
ALTER TYPE ledger_kind ADD VALUE IF NOT EXISTS 'DEMO_TOPUP';

ALTER TABLE ledger DROP CONSTRAINT ledger_kind_deltas;
ALTER TABLE ledger ALTER COLUMN reserve_id DROP NOT NULL;
ALTER TABLE ledger ADD COLUMN topup_id text;
-- `kind::text`: a value added to an enum in this transaction cannot be named as an enum literal yet.
ALTER TABLE ledger ADD CONSTRAINT ledger_kind_deltas CHECK (
     (kind = 'HOLD'    AND balance_delta = 0 AND held_delta > 0)
  OR (kind = 'RELEASE' AND balance_delta = 0 AND held_delta < 0)
  OR (kind = 'DEBIT'   AND balance_delta < 0 AND held_delta = balance_delta)
  OR (kind = 'PAYOUT'  AND balance_delta > 0 AND held_delta = 0)
  OR (kind = 'REFUND'  AND balance_delta > 0 AND held_delta = 0)
  OR (kind::text = 'DEMO_TOPUP' AND balance_delta > 0 AND held_delta = 0)
);
ALTER TABLE ledger ADD CONSTRAINT ledger_topup_shape CHECK (
  (kind::text = 'DEMO_TOPUP') = (reserve_id IS NULL)
  AND (kind::text = 'DEMO_TOPUP') = (topup_id IS NOT NULL)
  AND (topup_id IS NULL OR char_length(topup_id) BETWEEN 1 AND 64)
);
CREATE UNIQUE INDEX ledger_topup_key_idx ON ledger (player_id, topup_id) WHERE topup_id IS NOT NULL;
CREATE INDEX ledger_topup_recent_idx ON ledger (player_id, entry_id DESC) WHERE topup_id IS NOT NULL;

-- Tops the wallet of a demo account up to `p_target` (minor units) when the player has lost it: balance plus
-- the stake of bets still open is below `p_threshold` (so staking the money on an open bet and asking again
-- is refused), at most once per `p_cooldown_seconds`. Idempotent by (player, key); every decision is made under
-- the wallet row lock, so it serialises with the reserve and settle functions and never double-credits.
-- outcome: TOPPED_UP, NOT_NEEDED, COOLDOWN or UNKNOWN (no such demo account). On a replay of a key the
-- answer is the one given then: the amount, and the balance and held amount right after that top-up.
CREATE FUNCTION demo_topup(
  p_player_id text, p_key text, p_threshold bigint, p_target bigint, p_cooldown_seconds integer
) RETURNS TABLE (outcome text, amount bigint, balance bigint, held bigint, retry_after_seconds integer)
LANGUAGE plpgsql AS $$
DECLARE
  v_wallet wallets%ROWTYPE;
  v_last   timestamptz;
  v_prior  ledger%ROWTYPE;
  v_open   bigint;
  v_amount bigint;
  v_wait   integer;
BEGIN
  SELECT w.* INTO v_wallet FROM wallets w JOIN players p USING (player_id)
   WHERE w.player_id = p_player_id AND p.password_hash IS NOT NULL
   FOR UPDATE OF w;
  IF NOT FOUND THEN
    RETURN QUERY SELECT 'UNKNOWN'::text, 0::bigint, 0::bigint, 0::bigint, 0;
    RETURN;
  END IF;

  SELECT l.* INTO v_prior FROM ledger l WHERE l.player_id = p_player_id AND l.topup_id = p_key;
  IF FOUND THEN
    RETURN QUERY
      SELECT 'TOPPED_UP'::text, v_prior.balance_delta,
             v_wallet.opening_balance + coalesce(sum(l.balance_delta), 0)::bigint,
             coalesce(sum(l.held_delta), 0)::bigint, 0
        FROM ledger l WHERE l.player_id = p_player_id AND l.entry_id <= v_prior.entry_id;
    RETURN;
  END IF;

  -- Debited bets are money that left the balance but may still come back; held stakes are still in it.
  SELECT coalesce(sum(b.stake), 0) INTO v_open FROM bets b WHERE b.player_id = p_player_id AND b.state = 'DEBITED';
  IF v_wallet.balance + v_open >= p_threshold OR v_wallet.balance >= p_target THEN
    RETURN QUERY SELECT 'NOT_NEEDED'::text, 0::bigint, v_wallet.balance, v_wallet.held, 0;
    RETURN;
  END IF;

  SELECT max(l.created_at) INTO v_last FROM ledger l WHERE l.player_id = p_player_id AND l.topup_id IS NOT NULL;
  IF v_last IS NOT NULL AND v_last + p_cooldown_seconds * interval '1 second' > clock_timestamp() THEN
    v_wait := greatest(1, ceil(extract(epoch FROM (v_last + p_cooldown_seconds * interval '1 second' - clock_timestamp())))::integer);
    RETURN QUERY SELECT 'COOLDOWN'::text, 0::bigint, v_wallet.balance, v_wallet.held, v_wait;
    RETURN;
  END IF;

  v_amount := p_target - v_wallet.balance;
  INSERT INTO ledger (player_id, reserve_id, topup_id, kind, balance_delta, held_delta)
  VALUES (p_player_id, NULL, p_key, 'DEMO_TOPUP', v_amount, 0);
  UPDATE wallets w2 SET balance = w2.balance + v_amount, updated_at = now() WHERE w2.player_id = p_player_id;
  RETURN QUERY SELECT 'TOPPED_UP'::text, v_amount, v_wallet.balance + v_amount, v_wallet.held, 0;
END;
$$;

-- Back office role: the table above is covered by the grants helper that lane A's T66 adds
-- (apply_backoffice_grants); until that migration is merged the function does not exist.
DO $$
BEGIN
  IF to_regproc('apply_backoffice_grants') IS NOT NULL THEN
    PERFORM apply_backoffice_grants();
  END IF;
END $$;

-- Down Migration

DROP FUNCTION demo_topup(text, text, bigint, bigint, integer);
DROP INDEX ledger_topup_recent_idx;
DROP INDEX ledger_topup_key_idx;
ALTER TABLE ledger DROP CONSTRAINT ledger_topup_shape;
ALTER TABLE ledger DROP CONSTRAINT ledger_kind_deltas;
-- Fails when a top-up exists: the ledger is append-only and those rows have no bet. The enum value stays
-- (PostgreSQL cannot drop one) and is harmless without the constraint branch.
ALTER TABLE ledger DROP COLUMN topup_id;
ALTER TABLE ledger ALTER COLUMN reserve_id SET NOT NULL;
ALTER TABLE ledger ADD CONSTRAINT ledger_kind_deltas CHECK (
     (kind = 'HOLD'    AND balance_delta = 0 AND held_delta > 0)
  OR (kind = 'RELEASE' AND balance_delta = 0 AND held_delta < 0)
  OR (kind = 'DEBIT'   AND balance_delta < 0 AND held_delta = balance_delta)
  OR (kind = 'PAYOUT'  AND balance_delta > 0 AND held_delta = 0)
  OR (kind = 'REFUND'  AND balance_delta > 0 AND held_delta = 0)
);
DROP TABLE player_revoked_tokens;
