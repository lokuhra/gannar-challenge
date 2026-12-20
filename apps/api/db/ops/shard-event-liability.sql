-- Operations script (T54, D142): shards the event liability counter 1 -> 8 on a running system.
-- Run it as the owner role, once, after the hot-event experiment says it is needed:
--   psql "$OWNER_DATABASE_URL" -v ON_ERROR_STOP=1 -f apps/api/db/ops/shard-event-liability.sql
-- The shards are capped at floor(cap / K) and their sum must never pass the cap, so K cannot change
-- through the rule editor. This script publishes the same rules with K = 8 only if no event counter
-- already holds more than its new share of the smallest cap (the lowest risk-level multiplier
-- included); otherwise it stops and changes nothing. It does nothing when K is already 8 or more.
-- The experiment: docs/test-evidence/*-T54-hot-event-*, decision D142.

DO $$
DECLARE
  v_from   integer;
  v_rules  jsonb;
  v_shards integer;
  v_share  bigint;
  v_over   integer;
BEGIN
  SELECT version, rules INTO v_from, v_rules FROM active_rule_set;
  v_shards := (v_rules ->> 'eventLiabilityShards')::integer;
  IF v_shards >= 8 THEN
    RETURN;
  END IF;
  -- The smallest cap any bet can meet (base, live and the lowest level multiplier).
  v_share := floor(
    least(money_minor_of(rule_limit(v_rules, 'eventLiability', false)),
          money_minor_of(rule_limit(v_rules, 'eventLiability', true)))
    * (SELECT min(value::numeric) FROM jsonb_each_text(v_rules -> 'levelMultipliers') WHERE value::numeric > 0)
    / 8)::bigint;
  SELECT count(*) INTO v_over FROM event_liability WHERE used > v_share;
  IF v_over > 0 THEN
    RAISE EXCEPTION 'cannot shard event liability to 8: % event counters hold more than their new share (%)', v_over, v_share;
  END IF;
  INSERT INTO rule_sets (version, rules, published_by, reason)
  VALUES (v_from + 1, jsonb_set(v_rules, '{eventLiabilityShards}', '8'), 'system',
          'T54: event liability sharded 1 -> 8 (hot-event experiment, D142)');
  INSERT INTO rule_audit (kind, actor, reason, from_version, to_version, diff)
  VALUES ('RULESET_PUBLISHED', 'system', 'T54: event liability sharded 1 -> 8 (hot-event experiment, D142)',
          v_from, v_from + 1,
          jsonb_build_array(jsonb_build_object('path', 'eventLiabilityShards',
                                               'before', v_rules -> 'eventLiabilityShards', 'after', 8)));
END;
$$;
