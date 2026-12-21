-- Operations script (T164, D182): closes a near-certain side of a live match at the reserve.
-- Run it as the owner role, once per environment, after the migrations:
--   psql "$OWNER_DATABASE_URL" -v ON_ERROR_STOP=1 -f apps/api/db/ops/live-min-odds.sql
-- It publishes the active rules with limits.minOdds.live = 1.05 as a new audited version (the same
-- insert + audit pair the back office writes, diff in the contract format {path, before, after}).
-- 1.05 is the policy floor, `LIVE_ODDS_POLICY_FLOOR` in apps/api/src/demo/live-floor.ts (D182);
-- change both together. The hourly demo reset keeps a floor up to it (T164b, T164c).
-- The deploy runs this script every time, so a lower value set from the back office is raised to
-- 1.05 again on each deploy. It does nothing when the live floor is already 1.05 or higher: a
-- higher value is left alone here, and the demo reset brings it back to 1.05.
-- With no live value the floor of a live bet is `base`, so a base above 1.05 is written as live
-- (never looser than base, T164d).
-- It is a script and not a migration for the reason of D142: a migration that publishes a version
-- would take the next number from every environment and test database.

DO $$
DECLARE
  v_from    integer;
  v_rules   jsonb;
  v_current text;
  v_base    text;
  v_floor   text := '1.05';
  v_reason  constant text := 'T164: live floor 1.05 closes a near-certain side (D182)';
BEGIN
  SELECT version, rules INTO v_from, v_rules FROM active_rule_set;
  v_current := v_rules -> 'limits' -> 'minOdds' ->> 'live';
  IF v_current IS NOT NULL AND v_current::numeric >= 1.05 THEN
    RETURN;
  END IF;
  v_base := v_rules -> 'limits' -> 'minOdds' ->> 'base';
  IF v_current IS NULL AND v_base::numeric > 1.05 THEN
    v_floor := v_base;
  END IF;
  INSERT INTO rule_sets (version, rules, published_by, reason)
  VALUES (v_from + 1, jsonb_set(v_rules, '{limits,minOdds,live}', to_jsonb(v_floor)), 'system',
          v_reason);
  INSERT INTO rule_audit (kind, actor, reason, from_version, to_version, diff)
  VALUES ('RULESET_PUBLISHED', 'system', v_reason, v_from, v_from + 1,
          jsonb_build_array(jsonb_build_object('path', 'limits.minOdds.live',
                                               'before', to_jsonb(v_current), 'after', v_floor)));
END;
$$;
