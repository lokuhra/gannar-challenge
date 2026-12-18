-- Up Migration

-- Rule set v1: the defaults of specs/002-risk-model.md. Money values are decimal strings
-- (contract Money), counts are integer strings. K = 1 event-liability shard (D016).
INSERT INTO rule_sets (version, rules, published_by, reason) VALUES (1, $json$
{
  "limits": {
    "minStake":       { "base": "0.10" },
    "maxStake":       { "base": "500.00", "live": "250.00" },
    "maxPayout":      { "base": "50000.00" },
    "playerExposure": { "base": "100000.00" },
    "eventLiability": { "base": "2000000.00" },
    "velocityPer10s": { "base": "20" },
    "maxSelections":  { "base": "10" },
    "minOdds":        { "base": "1.01" },
    "maxOdds":        { "base": "1000.00" }
  },
  "levelMultipliers": { "LOW": 1, "MEDIUM": 0.5, "HIGH": 0.2 },
  "levelThresholds": { "MEDIUM": 25, "HIGH": 50, "BLOCKED": 75 },
  "signals": {
    "STAKE_SPIKE":       { "isEnabled": true, "minSample": 5,  "tiers": [{ "threshold": 5, "points": 20 }, { "threshold": 10, "points": 35 }] },
    "SHARP_PROFIT":      { "isEnabled": true, "minSample": 20, "tiers": [{ "threshold": 0.5, "points": 25 }, { "threshold": 1.0, "points": 40 }] },
    "LIVE_HEAVY":        { "isEnabled": true, "minSample": 10, "tiers": [{ "threshold": 0.8, "points": 10 }] },
    "BURST_CADENCE":     { "isEnabled": true, "windowSeconds": 10, "tiers": [{ "threshold": 10, "points": 15 }, { "threshold": 20, "points": 30 }] },
    "LIMIT_PROBING":     { "isEnabled": true, "windowSeconds": 300, "tiers": [{ "threshold": 3, "points": 20 }] },
    "LONGSHOT_ACCA":     { "isEnabled": true, "minSample": 10, "tiers": [{ "threshold": 0.5, "points": 10 }] },
    "HIGH_REJECT_RATIO": { "isEnabled": true, "minSample": 10, "tiers": [{ "threshold": 0.5, "points": 10 }] }
  },
  "deEscalationCooldownSeconds": 900,
  "eventLiabilityShards": 1,
  "holdTtlSeconds": 120
}
$json$::jsonb, 'system', 'Initial rule set: spec 002 defaults');

INSERT INTO rule_audit (kind, actor, reason, from_version, to_version, diff)
VALUES ('RULESET_PUBLISHED', 'system', 'Initial rule set: spec 002 defaults', NULL, 1, '[]');

-- Down Migration

-- rule_sets and rule_audit are append-only by trigger; reverting this seed is only allowed
-- while the triggers are briefly disabled inside the migration transaction.
ALTER TABLE rule_audit DISABLE TRIGGER rule_audit_append_only;
DELETE FROM rule_audit WHERE to_version = 1 AND actor = 'system';
ALTER TABLE rule_audit ENABLE TRIGGER rule_audit_append_only;
ALTER TABLE rule_sets DISABLE TRIGGER rule_sets_immutable;
DELETE FROM rule_sets WHERE version = 1;
ALTER TABLE rule_sets ENABLE TRIGGER rule_sets_immutable;
