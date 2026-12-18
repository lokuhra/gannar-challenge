-- Up Migration

-- T52 (D133): GANNAR is Colombian, the demo currency is USD (it was EUR). Amounts keep their
-- numbers; only the currency label of the demo data changes. The ledger and the holds carry no
-- currency (they are amounts tied to a wallet and a bet), so they are not touched and stay
-- append-only. What carries the label: wallets.currency, bets.currency, and the explanation of
-- the recorded decisions (the balance before/after and the limit checks show the currency).
-- Operations keep the response stored when they ran (write-once); the retry window of those keys
-- is long gone and a replay of an old EUR key is not part of any flow.
--
-- The function is the whole migration: ONE transaction (the caller's), idempotent (it converts
-- only rows still in the old currency, so a second run changes nothing), audited (one append-only
-- row per run), and guarded by the reconciliation invariants of the ledger BEFORE and AFTER (it
-- refuses to convert a database that does not reconcile, and rolls everything back if the
-- conversion would leave one that does not). Owner only: the API role cannot run it.

CREATE TABLE currency_conversions (
  conversion_id        uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  from_currency        currency_code NOT NULL,
  to_currency          currency_code NOT NULL,
  actor                text          NOT NULL CHECK (btrim(actor) <> ''),
  wallets_converted    integer       NOT NULL CHECK (wallets_converted >= 0),
  bets_converted       integer       NOT NULL CHECK (bets_converted >= 0),
  decisions_converted  integer       NOT NULL CHECK (decisions_converted >= 0),
  total_balance        bigint        NOT NULL,
  total_held           bigint        NOT NULL,
  ledger_rows          bigint        NOT NULL,
  reconciled_before    boolean       NOT NULL,
  reconciled_after     boolean       NOT NULL,
  converted_at         timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT currency_conversions_differ CHECK (from_currency <> to_currency)
);
CREATE TRIGGER currency_conversions_append_only BEFORE UPDATE OR DELETE ON currency_conversions
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();
CREATE TRIGGER currency_conversions_no_truncate BEFORE TRUNCATE ON currency_conversions
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();
REVOKE UPDATE, DELETE ON currency_conversions FROM gannar_app;

-- The ledger identities per wallet (spec 003 CA-11, the part a relabel could break): balance =
-- opening + sum(balance_delta) and held = sum(held_delta), plus the non-negative checks.
CREATE FUNCTION wallets_reconcile_ok() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT NOT EXISTS (
    SELECT 1
    FROM wallets w
    LEFT JOIN (
      SELECT player_id, sum(balance_delta) AS balance_delta, sum(held_delta) AS held_delta
      FROM ledger GROUP BY player_id
    ) l USING (player_id)
    WHERE w.balance <> w.opening_balance + coalesce(l.balance_delta, 0)
       OR w.held <> coalesce(l.held_delta, 0)
       OR w.balance < 0 OR w.held < 0 OR w.held > w.balance OR w.exposure < 0
  );
$$;

CREATE FUNCTION convert_demo_currency(p_from text, p_to text, p_actor text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_ok_before boolean;
  v_ok_after  boolean;
  v_balance   bigint;
  v_held      bigint;
  v_ledger    bigint;
  v_balance2  bigint;
  v_held2     bigint;
  v_ledger2   bigint;
  v_wallets   integer;
  v_bets      integer;
  v_decisions integer := 0;
BEGIN
  IF p_from = p_to THEN
    RAISE EXCEPTION 'convert_demo_currency: source and target currency are the same';
  END IF;
  -- Serialise with the wallet writers: nobody moves money while the label changes.
  LOCK TABLE wallets IN SHARE ROW EXCLUSIVE MODE;

  v_ok_before := wallets_reconcile_ok();
  IF NOT v_ok_before THEN
    RAISE EXCEPTION 'convert_demo_currency: reconciliation fails before the conversion, nothing converted';
  END IF;
  SELECT coalesce(sum(balance), 0), coalesce(sum(held), 0) INTO v_balance, v_held FROM wallets;
  SELECT count(*) INTO v_ledger FROM ledger;

  UPDATE wallets SET currency = p_to, updated_at = now() WHERE currency = p_from;
  GET DIAGNOSTICS v_wallets = ROW_COUNT;
  UPDATE bets SET currency = p_to WHERE currency = p_from;
  GET DIAGNOSTICS v_bets = ROW_COUNT;

  -- Decisions are append-only: the guard is lifted for this statement only, inside this
  -- transaction (owner-only DDL), and only when a row still names the old currency.
  IF EXISTS (SELECT 1 FROM decisions WHERE explanation::text LIKE '%"' || p_from || '"%') THEN
    ALTER TABLE decisions DISABLE TRIGGER decisions_append_only;
    UPDATE decisions
       SET explanation = replace(explanation::text, '"' || p_from || '"', '"' || p_to || '"')::jsonb
     WHERE explanation::text LIKE '%"' || p_from || '"%';
    GET DIAGNOSTICS v_decisions = ROW_COUNT;
    ALTER TABLE decisions ENABLE TRIGGER decisions_append_only;
  END IF;

  v_ok_after := wallets_reconcile_ok();
  SELECT coalesce(sum(balance), 0), coalesce(sum(held), 0) INTO v_balance2, v_held2 FROM wallets;
  SELECT count(*) INTO v_ledger2 FROM ledger;
  IF NOT v_ok_after OR v_balance2 <> v_balance OR v_held2 <> v_held OR v_ledger2 <> v_ledger THEN
    RAISE EXCEPTION 'convert_demo_currency: money or ledger changed during the conversion, rolled back';
  END IF;

  INSERT INTO currency_conversions (from_currency, to_currency, actor, wallets_converted,
    bets_converted, decisions_converted, total_balance, total_held, ledger_rows,
    reconciled_before, reconciled_after)
  VALUES (p_from, p_to, p_actor, v_wallets, v_bets, v_decisions, v_balance2, v_held2, v_ledger2,
    v_ok_before, v_ok_after);

  RETURN jsonb_build_object('wallets', v_wallets, 'bets', v_bets, 'decisions', v_decisions,
    'totalBalance', v_balance2::text, 'totalHeld', v_held2::text, 'ledgerRows', v_ledger2,
    'reconciledBefore', v_ok_before, 'reconciledAfter', v_ok_after);
END;
$$;
REVOKE ALL ON FUNCTION convert_demo_currency(text, text, text) FROM PUBLIC, gannar_app;
REVOKE ALL ON FUNCTION wallets_reconcile_ok() FROM PUBLIC, gannar_app;

-- Production: the demo wallets were minted in EUR by the web demo, now USD.
SELECT convert_demo_currency('EUR', 'USD', 'migration 1766016001100 (T52, D133)');

-- Down Migration

-- The relabel is not reverted (the amounts never changed; the audit row stays with the table).
DROP FUNCTION convert_demo_currency(text, text, text);
DROP FUNCTION wallets_reconcile_ok();
DROP TABLE currency_conversions;
