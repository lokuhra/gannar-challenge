# k6 run: same-player-burst

**PASS** - commit `622d5dd`, started 2026-12-18T09:58:48.483Z.

- Target: `http://127.0.0.1:8080`; rate 20; duration 20s.
- Requests: 22 (106.7/s).
- Thresholds crossed: none.
- Reconciliation after the run: **OK** (13003 wallets, 0 mismatches, 0 negative, 0 cap breaches).

| endpoint | p50 ms | p95 ms | p99 ms | max ms |
|---|---|---|---|---|
| reserve | 115.7 | 174.5 | 181.6 | 183.4 |

**Proves:** no more bets accepted than the balance can hold, and no negative balance, when one player is hit concurrently (spec 003 CA-2).

**Does not prove:** behaviour on the multi-replica stack, under chaos, or from a remote client over the public tunnel. A run below the full rate (see the rate above) shows the suite works, not the SLO at 1,000 req/s.
