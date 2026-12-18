# Threat model (STRIDE, short)

| Id | Threat | Category | Mitigation | Proven by |
|---|---|---|---|---|
| T-01 | Concurrent requests of one player jointly exceed limits or drive balance negative | Tampering / Elevation | Limits checked under the wallet row lock; `CHECK` constraints; event liability in sharded counters updated with conditional UPDATE | spec 002 CA-2, CA-3 |
| T-02 | Duplicate charge by retry, concurrent duplicate or replay after restart | Tampering | Unique `(operation, reserveId)`, stored response, payload hash, 409 on mismatch | spec 003 CA-3, CA-4, CA-5 |
| T-03 | Lost or double-applied result (crash, out-of-order) | Repudiation / DoS | Durable inbox committed before 2xx, tombstones, exactly-once apply under unique keys | spec 003 CA-6, CA-7, CA-8 |
| T-04 | Rule tampering or an unaudited change | Tampering / Repudiation | Operator role, versioned immutable rule sets, append-only audit with reason, validation | spec 002 CA-6 |
| T-05 | Unauthorised use of provider API or back office | Spoofing / Elevation | `X-Provider-Key` constant-time compare; operator sessions `HttpOnly; Secure; SameSite`; roles; deny by default | spec 003 CA-12, spec 004 CA-6 |
| T-06 | Overload / traffic flood | DoS | Pool limits, load shedding 503 + Retry-After, body size limit, Cloudflare in front | spec 005 chaos plan |
| T-07 | Provider under-declares `potentialPayout` to hide liability | Tampering | `PAYOUT_MISMATCH` recomputation from stake and odds | spec 002 CA-1 |
| T-08 | Sensitive data in logs or the UI | Information disclosure | No keys or sessions in logs; UI output escaped; CSP | spec 004 |
| T-09 | Operator override abuse | Elevation | Override requires reason, is audited, visible in history | spec 002 CA-8 |
