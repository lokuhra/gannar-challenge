-- Up Migration

-- Player risk engine (T10, spec 002, D111). The score, level and rolling counters are computed in
-- TypeScript after each reserve and settle (risk/RiskService) and stored in player_risk; the
-- signal values that produced the score are kept next to it.
ALTER TABLE player_risk
  ADD COLUMN signals jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(signals) = 'array');

-- Every decision records the score and signals behind the level it was decided at (spec 002
-- "Decision explanation"). wallet_reserve already reads that level from player_risk under the
-- wallet lock; this BEFORE INSERT trigger copies the stored score and signals in the same
-- transaction, a few statements later. A risk update of the same player committing in between
-- (READ COMMITTED) can make them one event newer than the level; the level is what the limits
-- used and is never affected. A player without a risk row keeps score 0 and no signals.
CREATE FUNCTION stamp_decision_risk() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_score   smallint;
  v_signals jsonb;
BEGIN
  SELECT score, signals INTO v_score, v_signals FROM player_risk WHERE player_id = NEW.player_id;
  IF FOUND THEN
    NEW.score := v_score;
    NEW.explanation := jsonb_set(NEW.explanation, '{signals}', v_signals);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER decisions_risk_snapshot BEFORE INSERT ON decisions
  FOR EACH ROW EXECUTE FUNCTION stamp_decision_risk();

-- Down Migration

DROP TRIGGER IF EXISTS decisions_risk_snapshot ON decisions;
DROP FUNCTION IF EXISTS stamp_decision_risk();
ALTER TABLE player_risk DROP COLUMN IF EXISTS signals;
