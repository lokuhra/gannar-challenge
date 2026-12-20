-- Up Migration

-- T133 (D170, review T129 F1): functions created after migration 1766016002000 were executable by
-- PUBLIC, so by `gannar_backoffice`, `wallet_debit` and `wallet_cancel` included. A per-schema
-- `ALTER DEFAULT PRIVILEGES ... REVOKE` only removes per-schema grants: the built-in grant to PUBLIC
-- can only be removed by a global one (no IN SCHEMA), for the role that creates the functions (the
-- migrator). `gannar_app` keeps its grants by name, on existing and on future functions
-- (migration 900), and `gannar_backoffice` keeps the two it was given by name.
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;

-- Down Migration

-- Restores the built-in default only: nothing needs the functions that exist to be reopened.
ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO PUBLIC;
