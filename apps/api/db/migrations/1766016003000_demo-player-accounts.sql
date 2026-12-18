-- Up Migration

-- Fixed demo player accounts (T55, D924): no registration. `player1`..`player5` log in with the public
-- demo password (simulated money; it is shown on the login page and in the README). The hash is
-- argon2id like the operators' (`db/hash-demo-players.ts` prints new ones). `token_version` is what
-- logout bumps: a session token carries the version it was issued with and is refused once the
-- player's version is higher. Players made by the simulator have no hash and cannot log in.
ALTER TABLE players
  ADD COLUMN password_hash text NULL,
  ADD COLUMN token_version integer NOT NULL DEFAULT 0 CHECK (token_version >= 0);

-- Fails loudly (T55a) when one of the ids is already taken: an account made by something else would
-- otherwise keep no password and nobody would notice. Nothing is skipped silently.
DO $$
DECLARE
  v_taken text;
BEGIN
  SELECT string_agg(player_id, ', ' ORDER BY player_id) INTO v_taken
    FROM players WHERE player_id IN ('player1', 'player2', 'player3', 'player4', 'player5');
  IF v_taken IS NOT NULL THEN
    RAISE EXCEPTION 'demo accounts: % already exist(s) in players; rename or remove them before this migration', v_taken;
  END IF;
END $$;

INSERT INTO players (player_id, display_name, profile, password_hash) VALUES
  ('player1', 'Player 1', 'casual', '$argon2id$v=19$m=19456,t=2,p=1$wKIK7uTXYO4nBHR3i0aU+Q$0aRkW7397qCUFkqnsYBoJmi8t1Ob7aD04WcMpRL2XgA'),
  ('player2', 'Player 2', 'casual', '$argon2id$v=19$m=19456,t=2,p=1$qf4KIR1OJYBFPVq+UFiTZw$6gjZf6peN39or1JpMYJtywfdgyXbnO6WI6l5wyuQCjk'),
  ('player3', 'Player 3', 'casual', '$argon2id$v=19$m=19456,t=2,p=1$a5cabQ7sku+rfOCtJrRYGw$xT0L1lTfnIviqDJ+zTOFrALgEUy8tVCBC6l2qHVPTNw'),
  ('player4', 'Player 4', 'casual', '$argon2id$v=19$m=19456,t=2,p=1$fNW/J9X3gR5yjx8bpaGBXw$EQu5CaJ67Zg8I9nNUF9EpBvVt7pnzQTUtwrLZez/LxY'),
  ('player5', 'Player 5', 'casual', '$argon2id$v=19$m=19456,t=2,p=1$iaOWjWRp4+JC9tYnttU5ew$1gPKcEai5YAlWvj7Y+/Ivzj3BfzNPVUFScmlsnk7fLk');

-- Each with its own wallet: 1000.00 USD (D133), as every demo player starts.
INSERT INTO wallets (player_id, currency, opening_balance, balance)
SELECT player_id, 'USD', 100000, 100000 FROM players
 WHERE player_id IN ('player1', 'player2', 'player3', 'player4', 'player5');

-- Down Migration

DELETE FROM wallets WHERE player_id IN ('player1', 'player2', 'player3', 'player4', 'player5')
  AND NOT EXISTS (SELECT 1 FROM ledger l WHERE l.player_id = wallets.player_id);
DELETE FROM players WHERE player_id IN ('player1', 'player2', 'player3', 'player4', 'player5')
  AND NOT EXISTS (SELECT 1 FROM wallets w WHERE w.player_id = players.player_id);
ALTER TABLE players DROP COLUMN token_version, DROP COLUMN password_hash;
