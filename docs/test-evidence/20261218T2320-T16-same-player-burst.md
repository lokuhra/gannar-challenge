# k6 run: same-player-burst

**PASS** - commit `57b1cf7`, started 2026-12-18T23:20:06.348Z.

- Target: `http://127.0.0.1:8080`; rate 400; duration 10s.
- Requests: 402 (204.7/s).
- Thresholds crossed: none.
- Reconciliation after the run: **OK** (2001 wallets, 0 mismatches, 0 negative, 0 cap breaches).

| endpoint | p50 ms | p95 ms | p99 ms | max ms |
|---|---|---|---|---|
| reserve | 197.6 | 499.6 | 623.6 | 710.3 |

**Proves:** no more bets accepted than the balance can hold, and no negative balance, when one player is hit concurrently (spec 003 CA-2).

**Does not prove:** behaviour on the multi-replica stack, under chaos, or from a remote client over the public tunnel. A run below the full rate (see the rate above) shows the suite works, not the SLO at 1,000 req/s.
