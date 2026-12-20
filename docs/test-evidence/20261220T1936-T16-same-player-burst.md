# k6 run: same-player-burst

**PASS** - commit `fe9d0e7`, started 2026-12-20T19:36:44.551Z.

- Target: `http://127.0.0.1:8080`; rate 400; duration 10s.
- Ran against: the local multi-replica stack (compose project `gannar-stack`): Caddy in front of 3 API replicas running when the run started, load generator on the same machine.
- Requests: 402 (342.9/s).
- Thresholds crossed: none.
- Reconciliation after the run: **OK** (4006 wallets, 0 mismatches, 0 negative, 0 cap breaches).

| endpoint | p50 ms | p95 ms | p99 ms | max ms |
|---|---|---|---|---|
| reserve | 127.2 | 225.8 | 286.3 | 295 |

**Proves:** no more bets accepted than the balance can hold, and no negative balance, when one player is hit concurrently (spec 003 CA-2).

**Does not prove:** behaviour with replicas on separate hosts; behaviour under chaos (this runner stops no container); behaviour from a remote client over the public tunnel. A run below the full rate (see the rate above) shows the suite works, not the SLO at 1,000 req/s.
