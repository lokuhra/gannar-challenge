-- Up Migration

-- T47: a bet on a market the server has closed (the live play already decided it) or at a price the
-- server no longer offers is rejected with its own reason, recorded like any other decision.
ALTER TYPE reason_code ADD VALUE IF NOT EXISTS 'MARKET_SUSPENDED';
ALTER TYPE reason_code ADD VALUE IF NOT EXISTS 'ODDS_CHANGED';

-- Down Migration

-- Enum values cannot be dropped in PostgreSQL; the two reasons stay (unused after a rollback).
SELECT 1;
