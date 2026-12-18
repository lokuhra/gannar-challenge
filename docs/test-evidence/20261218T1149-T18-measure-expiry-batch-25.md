# T18 measurement: expiry-batch-25

Started 2026-12-18T11:49:57.718Z, 320 s, 640 samples of pg_stat_activity/pg_locks every 0.5 s.

- Commits in the window: 562689 (1758/s).
- Requests shed (503) by the replicas since start: 0.
- Pool (3 replicas summed, every 2 s): waiting p50 0, p95 0, max 0; open connections p50 60, max 60.
- API reserve stages (mean ms over the replica lifetime): parse 0.18, risk 0.01, db 5.82, total 6.01 (count 254972).

## API connections by state and wait event (mean per sample)

| state / wait | mean connections |
|---|---|
| idle|Client:ClientRead | 43.16 |
| active|CPU:- | 2.74 |
| active|LWLock:WALWrite | 1.85 |
| active|Lock:transactionid | 1.27 |
| idle in transaction|Client:ClientRead | 0.92 |
| active|IO:WalSync | 0.79 |
| idle in transaction|CPU:- | 0.28 |
| active|Client:ClientRead | 0.19 |
| idle|CPU:- | 0.18 |
| active|Lock:tuple | 0.06 |
| idle in transaction|LWLock:WALWrite | 0.05 |
| active|LWLock:LockManager | 0.02 |
| active|LWLock:BufferContent | 0.01 |
| active|IO:DataFileExtend | 0.01 |
| idle in transaction|IO:WalSync | 0.01 |
| active|IO:WalWrite | 0.00 |
| active|IO:WalInitWrite | 0.00 |
| active|LWLock:WALInsert | 0.00 |
| active|IO:WalInitSync | 0.00 |
| idle in transaction|IO:WalWrite | 0.00 |
| active|IPC:MessageQueueSend | 0.00 |
| -|CPU:- | 0.00 |
| active|LWLock:XidGen | 0.00 |
| active|LWLock:ProcArray | 0.00 |
| idle|LWLock:WALWrite | 0.00 |

## Ungranted locks (mean per sample)

| locktype:relation | mean waiters |
|---|---|
| transactionid:- | 1.264 |
| tuple:event_liability | 0.059 |
| tuple:wallets | 0.002 |

## Container CPU % (mean / max over docker stats samples; 100% = one core)

| container | mean | max |
|---|---|---|
| gannar-stack-caddy-1 | 73 | 83 |
| gannar-stack-api-3-1 | 42 | 63 |
| gannar-stack-api-1-1 | 42 | 60 |
| gannar-stack-api-2-1 | 41 | 59 |
| gannar-stack-postgres-1 | 407 | 548 |
| gannar-dev-postgres-1 | 2 | 9 |
| otherproject-dev-sqlserver-1 | 1 | 2 |
| otherproject-dev-postgres-1 | 2 | 6 |
| otherproject-dev-redisdb-1 | 0 | 1 |
| otherproject-dev-mongodb-1 | 0 | 1 |
| otherproject-dev-mariadb-1 | 0 | 0 |
| otherproject-dev-mysql-1 | 0 | 1 |
| otherproject-dev-redis-1 | 0 | 1 |
| great_montalcini | 64 | 71 |

## In-function db time (decisions.timings.dbMs: wallet_reserve body, before commit)

```
decisions | fn_p50_ms | fn_p99_ms | fn_max_ms 
-----------+-----------+-----------+-----------
    254972 |      1.78 |     36.78 |     310.5
(1 row)
```

## WAL (pg_stat_wal since reset)

```
wal_records | wal_bytes  | wal_buffers_full | wal_write | wal_sync | write_ms | sync_ms | ms_per_sync 
-------------+------------+------------------+-----------+----------+----------+---------+-------------
    11670492 | 1940057898 |                0 |    330399 |   330399 |        0 |       0 |       0.000
(1 row)
```

## pg_stat_statements top 25 by total time (track = all: nested statements of the functions included)

```
calls  | total_ms | mean_ms | max_ms |                                                     query                                                      
---------+----------+---------+--------+----------------------------------------------------------------------------------------------------------------
  254972 |   879239 |   3.448 |  311.6 | SELECT wallet_reserve($1::jsonb) AS result
  254972 |   255342 |   1.001 |  306.5 | SELECT * FROM reserve_event_liability(v_event_ids, v_shard, v_net, v_limit)
    5636 |   254836 |  45.216 |  270.9 | SELECT wallet_expire_holds($1) AS expired
  254972 |   159410 |   0.625 |  306.3 | SELECT max(locked.used) FROM ( SELECT used FROM event_liability WHERE event_id = ANY (p_event_ids) AND shard =
    5637 |   153578 |  27.245 |  245.8 | SELECT 1 FROM event_liability el WHERE (el.event_id, el.shard) IN ( SELECT unnest(b.event_ids), b.liability_sh
  254972 |    89090 |   0.349 |  180.3 | SELECT * FROM wallets WHERE player_id = v_player_id FOR UPDATE
  254972 |    71920 |   0.282 |   30.9 | INSERT INTO decisions (reserve_id, player_id, decision, reason_codes, risk_level, score, explanation, rule_set
  254972 |    53877 |   0.211 |   20.5 | INSERT INTO bets (reserve_id, player_id, currency, stake, potential_payout, event_ids, liability_shard, is_liv
   44990 |    50129 |   1.114 |  123.6 | SELECT wallet_debit($1::jsonb, $2) AS result
  254972 |    44712 |   0.175 |  170.5 | INSERT INTO event_liability (event_id, shard) SELECT event_id, p_shard FROM unnest(p_event_ids) AS event_id OR
  254972 |    42711 |   0.168 |   32.6 | INSERT INTO ledger (player_id, reserve_id, kind, balance_delta, held_delta) VALUES (v_player_id, v_reserve_id,
  137742 |    40877 |   0.297 |   13.4 | SELECT post_ledger(v_bet, $7, $8, -v_bet.stake)
  137742 |    30015 |   0.218 |   28.9 | SELECT close_bet_liability(v_bet)
  254972 |    27225 |   0.107 |   14.1 | UPDATE player_risk SET score = $2, level = $3, below_threshold_since = $4, counters = $5, signals = $6, update
  254972 |    26585 |   0.104 |   24.5 | INSERT INTO player_risk (player_id) SELECT $1::text WHERE EXISTS (SELECT $2 FROM players WHERE player_id = $1:
  182732 |    25779 |   0.141 |   15.7 | INSERT INTO ledger (player_id, reserve_id, kind, balance_delta, held_delta) VALUES (p_bet.player_id, p_bet.res
  254972 |    22210 |   0.087 |   42.5 | INSERT INTO operations (operation, reserve_id, payload_hash) VALUES ($12, v_reserve_id, v_hash) ON CONFLICT DO
  137742 |    16976 |   0.123 |   12.2 | UPDATE bets SET state = $8, expired_at = now() WHERE reserve_id = v_bet.reserve_id
  254972 |    16733 |   0.066 |   36.1 | UPDATE operations SET http_status = $36, response = v_response WHERE operation = $37 AND reserve_id = v_reserv
   44990 |    13708 |   0.305 |   15.8 | SELECT post_ledger(p_bet, $5, -p_bet.stake, -p_bet.stake)
  254972 |    12452 |   0.049 |   10.1 | SELECT count(*) + $6 FROM decisions WHERE player_id = v_player_id
 2294748 |    10011 |   0.004 |   10.3 | SELECT jsonb_build_object($5, p_code, $6, p_value, $7, p_limit, $8, p_is_passed)
  254972 |     9669 |   0.038 |   15.1 | SELECT count(*) + $6 FROM decisions WHERE player_id = v_player_id AND created_at > now() - interval $7
  254972 |     9340 |   0.037 |   14.4 | SELECT drain_inbox(p_request ->> $4, v_result #>> $5 = $6)
  692676 |     9166 |   0.013 |   14.7 | SELECT $2 FROM ONLY "public"."wallets" x WHERE "player_id"::pg_catalog.text OPERATOR(pg_catalog.=) $1::pg_cata
(25 rows)
```
