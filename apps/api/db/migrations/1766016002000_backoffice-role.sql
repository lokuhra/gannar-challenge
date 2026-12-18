-- Up Migration

-- T66 (D144), lane A range 2000-2999: the back office connects as its own least-privilege role, apart from the player and
-- provider path (`gannar_app`). Both share one database (the back office has to see decisions as
-- they happen and the rules it edits apply on the next bet, CA-8), but a bug or an injection in the
-- operator API can no longer touch money. `gannar_backoffice` is a NOLOGIN group (a login role is a
-- member of it, see provision_backoffice_login):
--   - SELECT on every table and view (apply_backoffice_grants below), without the migrations table
--     and without any credential column of players.
--   - Writes only what an operator action writes: sessions and login throttling (operator data),
--     rule_sets and rule_audit (publishing rules), and for a level override player_risk (the
--     override columns), player_level_history and rule_audit.
--   - No INSERT/UPDATE/DELETE on wallets, ledger, bets, operations, holds, decisions or any other
--     money table, and no EXECUTE on the money functions.
-- Functions are executable by PUBLIC by default, which would hand the money functions to this role:
-- EXECUTE is taken from PUBLIC. `gannar_app` already has it by name (its grants of migration 900 and
-- its default privileges); migrations run as the owner, who keeps it.
DO $$
BEGIN
  CREATE ROLE gannar_backoffice NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
EXCEPTION WHEN duplicate_object OR unique_violation THEN
  NULL;
END
$$;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

GRANT USAGE ON SCHEMA public TO gannar_backoffice;

-- What the role may READ is computed, not listed, so it keeps working whatever order the migrations
-- of the two lanes run in: every table and view of the schema is readable, except the migrations
-- table and the revoked-token table of the player login (never needed), and `players` is readable
-- column by column without any password/secret/hash/salt column (the back office never reads player
-- credentials). The operators' own hash and the session token hash are the back office's data and
-- stay readable. Re-applied by the last migration of the lane A range, and the test
-- `backoffice-role.test.ts` fails when a table is neither readable nor on the exclusion list.
CREATE FUNCTION apply_backoffice_grants() RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  v_rel record;
  v_columns text;
BEGIN
  FOR v_rel IN
    SELECT c.oid, c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm')
  LOOP
    IF v_rel.relname IN ('pgmigrations', 'player_revoked_tokens') THEN
      EXECUTE format('REVOKE ALL ON TABLE %I FROM gannar_backoffice', v_rel.relname);
    ELSIF v_rel.relname = 'players' THEN
      REVOKE ALL ON TABLE players FROM gannar_backoffice;
      SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum) INTO v_columns
      FROM pg_attribute a
      WHERE a.attrelid = v_rel.oid AND a.attnum > 0 AND NOT a.attisdropped
        AND a.attname !~* '(password|secret|hash|salt)';
      EXECUTE format('GRANT SELECT (%s) ON TABLE players TO gannar_backoffice', v_columns);
    ELSE
      EXECUTE format('GRANT SELECT ON TABLE %I TO gannar_backoffice', v_rel.relname);
    END IF;
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION apply_backoffice_grants() FROM PUBLIC, gannar_app, gannar_backoffice;
SELECT apply_backoffice_grants();

-- Operator data.
GRANT INSERT, UPDATE ON sessions TO gannar_backoffice;
GRANT INSERT, UPDATE, DELETE ON login_rate_windows TO gannar_backoffice;
-- Rules: a publication is one rule_sets row plus its audit row (append-only for everyone).
GRANT INSERT ON rule_sets, rule_audit, player_level_history TO gannar_backoffice;
-- A level override: the override columns of the player's risk row (the row is created on first use;
-- the upsert touches player_id) and a level-history row. Score, level and counters stay the risk
-- engine's.
GRANT INSERT (player_id) ON player_risk TO gannar_backoffice;
GRANT UPDATE (player_id, override_level, override_reason, override_by, override_at, updated_at)
  ON player_risk TO gannar_backoffice;

-- Identity/serial columns of the tables it inserts into.
DO $$
DECLARE
  v_table text;
  v_sequence text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['rule_audit', 'player_level_history', 'rule_sets', 'sessions'] LOOP
    FOR v_sequence IN
      SELECT pg_get_serial_sequence(v_table, a.attname)
      FROM pg_attribute a
      WHERE a.attrelid = v_table::regclass AND a.attnum > 0 AND NOT a.attisdropped
        AND pg_get_serial_sequence(v_table, a.attname) IS NOT NULL
    LOOP
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE %s TO gannar_backoffice', v_sequence);
    END LOOP;
  END LOOP;
END
$$;

-- Pure helper the reconciliation report calls to read the caps out of a rule set (no table access).
GRANT EXECUTE ON FUNCTION money_minor_of(text) TO gannar_backoffice;

-- The overview counts the API replicas through the application_name of their connections. A role
-- sees that column only for its own sessions, so the count is a definer function instead of a
-- grant of pg_read_all_stats (which would expose every query text).
CREATE FUNCTION api_instances_connected(p_prefix text) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT count(DISTINCT application_name)::int FROM pg_stat_activity
  WHERE datname = current_database() AND application_name LIKE p_prefix || '%'
$$;
REVOKE ALL ON FUNCTION api_instances_connected(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api_instances_connected(text) TO gannar_backoffice;

-- Creates (or rotates the password of) the login of the back office pool, a member of
-- `gannar_backoffice` and of nothing else. Run by the migrate step as the owner, like
-- provision_app_login; neither API role can run it.
CREATE FUNCTION provision_backoffice_login(p_role text, p_password text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF p_role !~ '^[a-z_][a-z0-9_]{0,62}$' THEN
    RAISE EXCEPTION 'invalid role name' USING ERRCODE = '22023';
  END IF;
  IF p_password IS NULL OR length(p_password) < 12 THEN
    RAISE EXCEPTION 'password must have at least 12 characters' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = p_role) THEN
    EXECUTE format('ALTER ROLE %I LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE', p_role, p_password);
    EXECUTE format('GRANT gannar_backoffice TO %I', p_role);
  ELSE
    EXECUTE format('CREATE ROLE %I LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE IN ROLE gannar_backoffice',
                   p_role, p_password);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION provision_backoffice_login(text, text) FROM PUBLIC, gannar_app, gannar_backoffice;

-- Down Migration

DROP FUNCTION provision_backoffice_login(text, text);
DROP FUNCTION apply_backoffice_grants();
DROP FUNCTION api_instances_connected(text);
-- The group role is cluster-wide and may serve other databases: only its privileges here go.
DROP OWNED BY gannar_backoffice;
-- Dev only: this also reopens EXECUTE of the functions that migrations had closed to PUBLIC by name.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO PUBLIC;
