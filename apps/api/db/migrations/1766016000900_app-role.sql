-- Up Migration

-- The API stops connecting as the database owner (T40a, D124; security review M1). Migrations keep
-- running as the owner; the API runs as a login role that is a member of `gannar_app`, which has
-- DML on the tables and EXECUTE on the functions and nothing else: no DDL, no TRUNCATE (it skips
-- the row triggers that make the ledger append-only), no ownership (so it cannot disable a trigger),
-- no role management, no write access to the migrations table. A SQL injection or a bug in the API
-- can then touch rows, never the schema or the guards.
-- `gannar_app` is a NOLOGIN group, created once per cluster (roles are cluster-wide; every
-- database of a test run executes this migration, so a concurrent create is tolerated).
DO $$
BEGIN
  CREATE ROLE gannar_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
EXCEPTION WHEN duplicate_object OR unique_violation THEN
  NULL;
END
$$;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO gannar_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO gannar_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO gannar_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO gannar_app;
-- Tables, sequences and functions of later migrations (created by the same owner) are covered too.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO gannar_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO gannar_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO gannar_app;

-- The migration history is the owner's.
REVOKE ALL ON TABLE pgmigrations FROM gannar_app;
-- Append-only tables: the triggers already refuse these statements, and the privilege is gone as
-- well (defence in depth: a dropped or disabled trigger would not reopen them).
REVOKE UPDATE, DELETE ON ledger, decisions, player_level_history, rule_audit, rule_sets FROM gannar_app;
REVOKE DELETE ON operations FROM gannar_app;

-- Creates (or rotates the password of) the login the API connects with and makes it a member of
-- `gannar_app`. Run by the migrate step of the stack and prod compose files as the owner; the API
-- role itself cannot run it (EXECUTE revoked, and it has no CREATEROLE).
CREATE FUNCTION provision_app_login(p_role text, p_password text) RETURNS void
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
    EXECUTE format('GRANT gannar_app TO %I', p_role);
  ELSE
    EXECUTE format('CREATE ROLE %I LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE IN ROLE gannar_app',
                   p_role, p_password);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION provision_app_login(text, text) FROM PUBLIC, gannar_app;

-- Down Migration

DROP FUNCTION provision_app_login(text, text);
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM gannar_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE USAGE, SELECT ON SEQUENCES FROM gannar_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM gannar_app;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM gannar_app;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM gannar_app;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM gannar_app;
REVOKE USAGE ON SCHEMA public FROM gannar_app;
-- The group role is cluster-wide and may serve other databases: it is not dropped here.
