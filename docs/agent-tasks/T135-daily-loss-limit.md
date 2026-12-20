# T135 (lane A): daily net loss limit per player, and fewer false positives

Run `git merge main` first. Asked by the owner; rules and money path, so spec first, then red test, then code. Use the skills supabase-postgres-best-practices, nestjs-best-practices and sharp-edges.

1. Spec (specs/002, decision number): a daily (UTC) net loss limit per player: stakes charged and held today minus payouts received today, plus the new stake, must not exceed the limit; per level multiplier like the other limits. Define cancel, void, expiry, late settle of yesterday's bet and top-ups. Editable by the operator at runtime and versioned like the other rules.
2. Enforce it atomically inside wallet_reserve under the wallet lock (new migration, never edit an applied one; safe while old replicas serve; existing rule sets in production get a default). New reason code, additive in contracts and packages (you may edit contracts/ for this, additive only), translated en/es/pt, shown in the back office explanation and rules editor if that needs no new screen.
3. Default value justified with numbers (docs/risk-justification.md), high enough that the k6 scenarios, scripts/review-traffic.ts and the demo simulator still behave as documented.
4. Review the two false positives of D165 (high_roller, casual players at MEDIUM): propose and apply a change only if data supports it; never loosen a hard limit.
5. Measure the added reserve cost. All money, concurrency and rules tests, crash-mid-batch, smoke-prod, root lint. Lane B is working on this machine: no full-rate load. Save runs with `node scripts/evidence.ts T135 <name> -- <command>`, commit on your branch and report. Edit files only with Edit and Write.
