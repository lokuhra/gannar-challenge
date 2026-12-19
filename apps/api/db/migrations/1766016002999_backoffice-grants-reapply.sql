-- Up Migration

-- T66 (D144): re-applies what the back-office role may read, so tables and columns added by the
-- migrations before it are covered. Production has applied this one and lane B's up to
-- 1766016003100, and the runner refuses a pending migration that sorts before an applied one
-- (checkOrder): new lane A migrations are numbered from 1766016004000. A new table must call
-- `SELECT apply_backoffice_grants()` itself; `backoffice-role.test.ts` fails until it does.
SELECT apply_backoffice_grants();

-- Down Migration

-- Nothing to undo: the grants are those of 1766016002000.
SELECT 1;
