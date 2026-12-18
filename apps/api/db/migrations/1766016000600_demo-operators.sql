-- Up Migration

-- Demo back-office accounts for the reviewer login (spec 004 "Reviewer-friendly", D903, D112):
-- operator / operator-demo and viewer / viewer-demo. The passwords are public on purpose (the login
-- page shows them), so their argon2id hashes (m=19456 KiB, t=2, p=1, OWASP minimum) are not secrets.
-- Inserted only when the account does not exist yet: hashes rotated from the environment with
-- `db/cli.ts seed-operators` are never overwritten by a later migration run.
INSERT INTO operators (username, role, password_hash) VALUES
  ('operator', 'operator', '$argon2id$v=19$m=19456,t=2,p=1$mwO61Y2KAWoyo2IxDf92Yw$jO15Lm+Jyr/CQkKuBTRbG4s6DckYbDO+b7S3LK80254'),
  ('viewer', 'viewer', '$argon2id$v=19$m=19456,t=2,p=1$I8CTTw86asZ+PXcBsurtsw$GTvTQOdTZfkwR7wDecmilm/rSUjsQgKFGG9iBWQBJqI')
ON CONFLICT (username) DO NOTHING;

-- Down Migration

-- Sessions reference operators; deleting the accounts ends their sessions (ON DELETE CASCADE).
DELETE FROM operators WHERE username IN ('operator', 'viewer');
