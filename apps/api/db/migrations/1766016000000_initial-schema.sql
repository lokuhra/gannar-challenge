-- Up Migration

-- Money and consistency rules: conventions/03, specs/003 (money model), specs/002 (risk), D016.
-- Money is integer minor units (bigint cents). The database is the last line of defence:
-- every invariant that must never break in review traffic is a constraint here.

-- ---------------------------------------------------------------- types

CREATE DOMAIN external_id AS text CHECK (VALUE ~ '^[A-Za-z0-9_-]{1,64}$');
-- Contract Money: up to 12 integer digits and 2 decimals -> 0 .. 99,999,999,999,999 cents.
CREATE DOMAIN money_minor AS bigint CHECK (VALUE >= 0 AND VALUE <= 99999999999999);
CREATE DOMAIN currency_code AS text CHECK (VALUE ~ '^[A-Z]{3}$');
CREATE DOMAIN sha256_hash AS bytea CHECK (octet_length(VALUE) = 32);

-- Enum values mirror contracts/openapi.yaml (parity tested in apps/api/test/db).
CREATE TYPE risk_level AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'BLOCKED');
CREATE TYPE bet_state AS ENUM ('RESERVED', 'DEBITED', 'SETTLED', 'CANCELLED', 'EXPIRED');
CREATE TYPE decision_outcome AS ENUM ('ACCEPTED', 'REJECTED');
CREATE TYPE reason_code AS ENUM (
  'INSUFFICIENT_FUNDS', 'STAKE_BELOW_MIN', 'STAKE_ABOVE_MAX', 'PAYOUT_ABOVE_MAX',
  'PLAYER_EXPOSURE_LIMIT', 'EVENT_LIABILITY_LIMIT', 'VELOCITY_LIMIT', 'TOO_MANY_SELECTIONS',
  'ODDS_OUT_OF_RANGE', 'PAYOUT_MISMATCH', 'CURRENCY_MISMATCH', 'PLAYER_BLOCKED',
  'DUPLICATE_SELECTION', 'ALREADY_CANCELLED', 'UNKNOWN_PLAYER'
);
CREATE TYPE settle_result AS ENUM ('WON', 'LOST', 'VOID');
CREATE TYPE operation_kind AS ENUM ('RESERVE', 'DEBIT', 'SETTLE', 'CANCEL');
CREATE TYPE ledger_kind AS ENUM ('HOLD', 'RELEASE', 'DEBIT', 'PAYOUT', 'REFUND');
CREATE TYPE dead_letter_reason AS ENUM ('RESERVE_REJECTED', 'INBOX_EXPIRED');
CREATE TYPE rule_change_kind AS ENUM ('RULESET_PUBLISHED', 'LEVEL_OVERRIDE_SET', 'LEVEL_OVERRIDE_CLEARED');
CREATE TYPE operator_role AS ENUM ('viewer', 'operator');

-- ---------------------------------------------------------------- guards

-- Append-only tables: any UPDATE, DELETE or TRUNCATE raises.
CREATE FUNCTION reject_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only: % rejected', TG_TABLE_NAME, TG_OP;
END;
$$;

-- operations: key and payload hash never change; the response is written once.
CREATE FUNCTION guard_operation_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.operation IS DISTINCT FROM OLD.operation
     OR NEW.reserve_id IS DISTINCT FROM OLD.reserve_id
     OR NEW.payload_hash IS DISTINCT FROM OLD.payload_hash
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'operations: key and payload hash are immutable';
  END IF;
  IF OLD.response IS NOT NULL
     AND (NEW.response IS DISTINCT FROM OLD.response OR NEW.http_status IS DISTINCT FROM OLD.http_status) THEN
    RAISE EXCEPTION 'operations: the stored response is write-once';
  END IF;
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------- players and wallets

CREATE TABLE players (
  player_id    external_id PRIMARY KEY,
  display_name text        NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 64),
  profile      text        NULL CHECK (profile IN ('casual', 'high_roller', 'sharp', 'bot', 'prober', 'chaser')),
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- balance = opening_balance + sum(ledger.balance_delta); held = sum(ledger.held_delta).
-- exposure = open net liability (reserved + debited, unsettled), checked under the wallet lock.
CREATE TABLE wallets (
  player_id       external_id   PRIMARY KEY REFERENCES players (player_id),
  currency        currency_code NOT NULL,
  opening_balance money_minor   NOT NULL,
  balance         bigint        NOT NULL,
  held            bigint        NOT NULL DEFAULT 0,
  exposure        bigint        NOT NULL DEFAULT 0,
  created_at      timestamptz   NOT NULL DEFAULT now(),
  updated_at      timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT wallets_balance_non_negative  CHECK (balance >= 0),
  CONSTRAINT wallets_held_non_negative     CHECK (held >= 0),
  CONSTRAINT wallets_held_within_balance   CHECK (held <= balance),
  CONSTRAINT wallets_exposure_non_negative CHECK (exposure >= 0)
);

-- ---------------------------------------------------------------- rule sets

-- Immutable versions; the active one is the highest version (one active by construction).
CREATE TABLE rule_sets (
  version      integer     PRIMARY KEY CHECK (version >= 1),
  rules        jsonb       NOT NULL CHECK (jsonb_typeof(rules) = 'object'),
  published_by text        NOT NULL CHECK (btrim(published_by) <> ''),
  published_at timestamptz NOT NULL DEFAULT now(),
  reason       text        NOT NULL CHECK (btrim(reason) <> '')
);
CREATE TRIGGER rule_sets_immutable BEFORE UPDATE OR DELETE ON rule_sets
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();
CREATE TRIGGER rule_sets_no_truncate BEFORE TRUNCATE ON rule_sets
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();

CREATE VIEW active_rule_set AS
  SELECT version, rules, published_by, published_at, reason
  FROM rule_sets ORDER BY version DESC LIMIT 1;

-- ---------------------------------------------------------------- bets and money

CREATE TABLE bets (
  reserve_id       external_id   PRIMARY KEY,
  player_id        external_id   NOT NULL REFERENCES wallets (player_id),
  state            bet_state     NOT NULL DEFAULT 'RESERVED',
  currency         currency_code NOT NULL,
  stake            money_minor   NOT NULL CHECK (stake > 0),
  potential_payout money_minor   NOT NULL,
  -- Net liability charged to the player exposure and to every event of the bet; a release
  -- subtracts exactly this amount from the shard recorded below (spec 002).
  net_liability    bigint        GENERATED ALWAYS AS (potential_payout - stake) STORED,
  event_ids        external_id[] NOT NULL CHECK (cardinality(event_ids) BETWEEN 1 AND 50),
  liability_shard  smallint      NOT NULL CHECK (liability_shard >= 0),
  is_live          boolean       NOT NULL,
  selections       jsonb         NOT NULL CHECK (jsonb_typeof(selections) = 'array'),
  rule_set_version integer       NOT NULL REFERENCES rule_sets (version),
  settle_result    settle_result NULL,
  payout           money_minor   NULL,
  created_at       timestamptz   NOT NULL DEFAULT now(),
  expires_at       timestamptz   NOT NULL,
  debited_at       timestamptz   NULL,
  settled_at       timestamptz   NULL,
  cancelled_at     timestamptz   NULL,
  expired_at       timestamptz   NULL,
  CONSTRAINT bets_payout_covers_stake      CHECK (potential_payout >= stake),
  CONSTRAINT bets_payout_within_potential  CHECK (payout IS NULL OR payout <= potential_payout),
  CONSTRAINT bets_settled_has_result       CHECK (state <> 'SETTLED' OR (settle_result IS NOT NULL AND settled_at IS NOT NULL)),
  CONSTRAINT bets_result_only_when_settled CHECK (settle_result IS NULL OR state = 'SETTLED'),
  CONSTRAINT bets_debited_has_time         CHECK (state <> 'DEBITED' OR debited_at IS NOT NULL),
  CONSTRAINT bets_cancelled_has_time       CHECK (state <> 'CANCELLED' OR cancelled_at IS NOT NULL),
  CONSTRAINT bets_expired_has_time         CHECK (state <> 'EXPIRED' OR expired_at IS NOT NULL)
);
CREATE INDEX bets_player_created_idx ON bets (player_id, created_at DESC);
-- Expiry job: RESERVED bets past their TTL, scanned with FOR UPDATE SKIP LOCKED.
CREATE INDEX bets_reserved_expiry_idx ON bets (expires_at) WHERE state = 'RESERVED';

CREATE TABLE ledger (
  entry_id      bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  player_id     external_id NOT NULL REFERENCES wallets (player_id),
  reserve_id    external_id NOT NULL REFERENCES bets (reserve_id),
  kind          ledger_kind NOT NULL,
  balance_delta bigint      NOT NULL,
  held_delta    bigint      NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  -- Each kind moves money in exactly one direction (spec 003 money model).
  CONSTRAINT ledger_kind_deltas CHECK (
       (kind = 'HOLD'    AND balance_delta = 0 AND held_delta > 0)
    OR (kind = 'RELEASE' AND balance_delta = 0 AND held_delta < 0)
    OR (kind = 'DEBIT'   AND balance_delta < 0 AND held_delta = balance_delta)
    OR (kind = 'PAYOUT'  AND balance_delta > 0 AND held_delta = 0)
    OR (kind = 'REFUND'  AND balance_delta > 0 AND held_delta = 0)
  )
);
CREATE INDEX ledger_player_idx ON ledger (player_id, entry_id);
CREATE INDEX ledger_reserve_idx ON ledger (reserve_id);
CREATE TRIGGER ledger_append_only BEFORE UPDATE OR DELETE ON ledger
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();
CREATE TRIGGER ledger_no_truncate BEFORE TRUNCATE ON ledger
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();

-- House net liability per event. K = 1 shard by default (D016); the cap check is done by the
-- reserve function with a conditional UPDATE under lock (T04), never here.
CREATE TABLE event_liability (
  event_id external_id NOT NULL,
  shard    smallint    NOT NULL CHECK (shard >= 0),
  used     bigint      NOT NULL DEFAULT 0,
  CONSTRAINT event_liability_used_non_negative CHECK (used >= 0),
  PRIMARY KEY (event_id, shard)
);

-- ---------------------------------------------------------------- idempotency and out-of-order

-- Natural key (operation, reserveId). The response may be filled later in the same
-- transaction (insert-first serialises concurrent duplicates) but only once.
CREATE TABLE operations (
  operation    operation_kind NOT NULL,
  reserve_id   external_id    NOT NULL,
  payload_hash sha256_hash    NOT NULL,
  http_status  smallint       NULL CHECK (http_status BETWEEN 200 AND 599),
  response     jsonb          NULL,
  created_at   timestamptz    NOT NULL DEFAULT now(),
  CONSTRAINT operations_pkey PRIMARY KEY (operation, reserve_id),
  CONSTRAINT operations_status_with_response CHECK ((http_status IS NULL) = (response IS NULL))
);
CREATE TRIGGER operations_guard BEFORE UPDATE ON operations
  FOR EACH ROW EXECUTE FUNCTION guard_operation_update();
CREATE TRIGGER operations_no_delete BEFORE DELETE ON operations
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();
CREATE TRIGGER operations_no_truncate BEFORE TRUNCATE ON operations
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();

-- Debit/settle received before their reserve (202 PARKED), applied once when it is accepted.
CREATE TABLE inbox_events (
  operation    operation_kind NOT NULL CHECK (operation IN ('DEBIT', 'SETTLE')),
  reserve_id   external_id    NOT NULL,
  payload      jsonb          NOT NULL,
  payload_hash sha256_hash    NOT NULL,
  received_at  timestamptz    NOT NULL DEFAULT now(),
  applied_at   timestamptz    NULL,
  PRIMARY KEY (operation, reserve_id)
);
CREATE INDEX inbox_events_pending_idx ON inbox_events (received_at) WHERE applied_at IS NULL;

-- Cancel received before its reserve: the late reserve is rejected ALREADY_CANCELLED.
CREATE TABLE tombstones (
  reserve_id   external_id PRIMARY KEY,
  payload      jsonb       NOT NULL,
  payload_hash sha256_hash NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Parked events that must never be applied (reserve rejected, or stale after 24 h).
CREATE TABLE dead_letters (
  dead_letter_id bigint             GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  operation      operation_kind     NOT NULL,
  reserve_id     external_id        NOT NULL,
  payload        jsonb              NOT NULL,
  payload_hash   sha256_hash        NOT NULL,
  reason         dead_letter_reason NOT NULL,
  received_at    timestamptz        NOT NULL,
  created_at     timestamptz        NOT NULL DEFAULT now(),
  CONSTRAINT dead_letters_once UNIQUE (operation, reserve_id)
);
CREATE INDEX dead_letters_created_idx ON dead_letters (created_at DESC);

-- ---------------------------------------------------------------- risk

-- One row per reserve decision (accepted or rejected), with its explanation (spec 002).
CREATE TABLE decisions (
  decision_id      uuid             PRIMARY KEY DEFAULT gen_random_uuid(),
  reserve_id       external_id      NOT NULL UNIQUE,
  player_id        external_id      NOT NULL,
  decision         decision_outcome NOT NULL,
  reason_codes     reason_code[]    NOT NULL DEFAULT '{}',
  risk_level       risk_level       NOT NULL,
  score            smallint         NOT NULL CHECK (score BETWEEN 0 AND 100),
  explanation      jsonb            NOT NULL CHECK (jsonb_typeof(explanation) = 'object'),
  rule_set_version integer          NOT NULL REFERENCES rule_sets (version),
  request_count    integer          NOT NULL CHECK (request_count >= 0),
  timings          jsonb            NOT NULL CHECK (jsonb_typeof(timings) = 'object'),
  created_at       timestamptz      NOT NULL DEFAULT now(),
  CONSTRAINT decisions_reasons_match_outcome CHECK ((decision = 'ACCEPTED') = (cardinality(reason_codes) = 0))
);
CREATE INDEX decisions_player_created_idx ON decisions (player_id, created_at DESC);
CREATE INDEX decisions_created_idx ON decisions (created_at DESC);
CREATE TRIGGER decisions_append_only BEFORE UPDATE OR DELETE ON decisions
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();

-- Score, level and rolling counters of a player; effective level = coalesce(override_level, level).
CREATE TABLE player_risk (
  player_id             external_id PRIMARY KEY REFERENCES players (player_id),
  score                 smallint    NOT NULL DEFAULT 0 CHECK (score BETWEEN 0 AND 100),
  level                 risk_level  NOT NULL DEFAULT 'LOW',
  below_threshold_since timestamptz NULL,
  override_level        risk_level  NULL,
  override_reason       text        NULL CHECK (btrim(override_reason) <> ''),
  override_by           text        NULL,
  override_at           timestamptz NULL,
  counters              jsonb       NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(counters) = 'object'),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT player_risk_override_complete CHECK (
    (override_level IS NULL AND override_reason IS NULL AND override_by IS NULL AND override_at IS NULL)
    OR (override_level IS NOT NULL AND override_reason IS NOT NULL AND override_by IS NOT NULL AND override_at IS NOT NULL)
  )
);

CREATE TABLE player_level_history (
  entry_id   bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  player_id  external_id NOT NULL REFERENCES players (player_id),
  from_level risk_level  NULL,
  to_level   risk_level  NOT NULL,
  score      smallint    NOT NULL CHECK (score BETWEEN 0 AND 100),
  cause      text        NOT NULL CHECK (cause IN ('SCORE', 'COOLDOWN', 'OVERRIDE_SET', 'OVERRIDE_CLEARED')),
  actor      text        NULL,
  reason     text        NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX player_level_history_player_idx ON player_level_history (player_id, created_at DESC);
CREATE TRIGGER player_level_history_append_only BEFORE UPDATE OR DELETE ON player_level_history
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();

-- Every rule change (publication or level override): who, when, before/after, reason.
CREATE TABLE rule_audit (
  change_id    uuid             PRIMARY KEY DEFAULT gen_random_uuid(),
  kind         rule_change_kind NOT NULL,
  actor        text             NOT NULL CHECK (btrim(actor) <> ''),
  reason       text             NOT NULL CHECK (btrim(reason) <> ''),
  from_version integer          NULL REFERENCES rule_sets (version),
  to_version   integer          NULL REFERENCES rule_sets (version),
  player_id    external_id      NULL REFERENCES players (player_id),
  diff         jsonb            NOT NULL CHECK (jsonb_typeof(diff) = 'array'),
  changed_at   timestamptz      NOT NULL DEFAULT now(),
  CONSTRAINT rule_audit_target CHECK (
    (kind = 'RULESET_PUBLISHED' AND to_version IS NOT NULL AND player_id IS NULL)
    OR (kind <> 'RULESET_PUBLISHED' AND player_id IS NOT NULL)
  )
);
CREATE INDEX rule_audit_changed_idx ON rule_audit (changed_at DESC);
CREATE TRIGGER rule_audit_append_only BEFORE UPDATE OR DELETE ON rule_audit
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();
CREATE TRIGGER rule_audit_no_truncate BEFORE TRUNCATE ON rule_audit
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();

-- ---------------------------------------------------------------- back office auth

-- Password hashes come from the environment at seed time (db/seed-operators.ts), never from git.
CREATE TABLE operators (
  username      text          PRIMARY KEY CHECK (username ~ '^[a-z][a-z0-9_-]{2,31}$'),
  role          operator_role NOT NULL,
  password_hash text          NOT NULL CHECK (password_hash LIKE '$argon2id$%'),
  created_at    timestamptz   NOT NULL DEFAULT now(),
  updated_at    timestamptz   NOT NULL DEFAULT now()
);

-- Only the SHA-256 of the session token is stored; the cookie holds the token.
CREATE TABLE sessions (
  token_hash sha256_hash PRIMARY KEY,
  username   text        NOT NULL REFERENCES operators (username) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz NULL,
  CONSTRAINT sessions_expiry_after_creation CHECK (expires_at > created_at)
);
CREATE INDEX sessions_username_idx ON sessions (username);

-- Down Migration

DROP TABLE IF EXISTS sessions, operators, rule_audit, player_level_history, player_risk, decisions,
  dead_letters, tombstones, inbox_events, operations, event_liability, ledger, bets;
DROP VIEW IF EXISTS active_rule_set;
DROP TABLE IF EXISTS rule_sets, wallets, players;
DROP FUNCTION IF EXISTS guard_operation_update();
DROP FUNCTION IF EXISTS reject_mutation();
DROP TYPE IF EXISTS operator_role, rule_change_kind, dead_letter_reason, ledger_kind, operation_kind,
  settle_result, reason_code, decision_outcome, bet_state, risk_level;
DROP DOMAIN IF EXISTS sha256_hash, currency_code, money_minor, external_id;
