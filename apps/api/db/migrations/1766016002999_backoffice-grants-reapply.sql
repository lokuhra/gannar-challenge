-- Up Migration

-- T66 (D144): last migration of the lane A range. Re-applies what the back-office role may read, so
-- tables and columns added by the migrations in between (and by lane B's earlier ones) are covered
-- whatever order the two lanes' migrations were merged in. A table added after this one by lane B
-- (3000 and up) must call `SELECT apply_backoffice_grants()` itself; `backoffice-role.test.ts`
-- fails until it does.
SELECT apply_backoffice_grants();

-- Down Migration

-- Nothing to undo: the grants are those of 1766016002000.
SELECT 1;
