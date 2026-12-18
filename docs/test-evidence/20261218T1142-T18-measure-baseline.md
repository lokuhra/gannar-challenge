# T18 measurement: baseline

Started 2026-12-18T11:42:05.788Z, 320 s, 640 samples of pg_stat_activity/pg_locks every 0.5 s.

- Commits in the window: 529199 (1654/s).
- Requests shed (503) by the replicas since start: 12638.
- Pool (3 replicas summed, every 2 s): waiting p50 0, p95 0, max 47; open connections p50 60, max 60.
- API reserve stages (mean ms over the replica lifetime): parse 0.18, risk 0.01, db 33.06, total 33.26 (count 242147).

## API connections by state and wait event (mean per sample)

| state / wait | mean connections |
|---|---|
| idle|Client:ClientRead | 39.40 |
| active|Lock:transactionid | 5.84 |
| active|CPU:- | 2.70 |
| active|LWLock:WALWrite | 2.47 |
| idle in transaction|Client:ClientRead | 1.33 |
| active|IO:WalSync | 0.71 |
| active|Lock:tuple | 0.27 |
| idle in transaction|CPU:- | 0.20 |
| active|LWLock:LockManager | 0.15 |
| idle|CPU:- | 0.15 |
| active|Client:ClientRead | 0.10 |
| active|LWLock:BufferContent | 0.03 |
| idle in transaction|LWLock:WALWrite | 0.02 |
| active|IO:DataFileExtend | 0.02 |
| active|LWLock:WALInsert | 0.01 |
| active|IO:WalWrite | 0.01 |
| idle in transaction|IO:WalSync | 0.01 |
| active|IO:WalInitSync | 0.00 |
| active|IO:WalInitWrite | 0.00 |
| -|CPU:- | 0.00 |
| idle in transaction|IO:WalWrite | 0.00 |
| active|Timeout:SpinDelay | 0.00 |

## Ungranted locks (mean per sample)

| locktype:relation | mean waiters |
|---|---|
| transactionid:- | 5.833 |
| tuple:event_liability | 0.200 |
| tuple:wallets | 0.067 |

## Container CPU % (mean / max over docker stats samples; 100% = one core)

| container | mean | max |
|---|---|---|
| gannar-stack-caddy-1 | 76 | 101 |
| gannar-stack-api-3-1 | 43 | 67 |
| gannar-stack-api-2-1 | 43 | 68 |
| gannar-stack-api-1-1 | 44 | 69 |
| gannar-stack-postgres-1 | 352 | 538 |
| gannar-dev-postgres-1 | 1 | 9 |
| otherproject-dev-sqlserver-1 | 1 | 3 |
| otherproject-dev-postgres-1 | 2 | 7 |
| otherproject-dev-redisdb-1 | 0 | 1 |
| otherproject-dev-mongodb-1 | 1 | 1 |
| otherproject-dev-mariadb-1 | 0 | 0 |
| otherproject-dev-mysql-1 | 0 | 1 |
| otherproject-dev-redis-1 | 0 | 1 |
| naughty_margulis | 65 | 83 |

## In-function db time (decisions.timings.dbMs: wallet_reserve body, before commit)

```
decisions | fn_p50_ms | fn_p99_ms | fn_max_ms 
-----------+-----------+-----------+-----------
    242147 |      1.71 |    271.20 |    1002.4
(1 row)
```

## WAL (pg_stat_wal since reset)

```
wal_records | wal_bytes  | wal_buffers_full | wal_write | wal_sync | write_ms | sync_ms | ms_per_sync 
-------------+------------+------------------+-----------+----------+----------+---------+-------------
     9947466 | 1727857432 |                0 |    299617 |   299617 |        0 |       0 |       0.000
(1 row)
```

## pg_stat_statements top 25 by total time (track = all: nested statements of the functions included)

```
calls  | total_ms | mean_ms | max_ms |                                                     query                                                      
---------+----------+---------+--------+----------------------------------------------------------------------------------------------------------------
  242147 |  2146285 |   8.864 | 1002.8 | SELECT wallet_reserve($1::jsonb) AS result
  242147 |   900343 |   3.718 |  917.1 | SELECT * FROM wallets WHERE player_id = v_player_id FOR UPDATE
  242147 |   718504 |   2.967 |  869.8 | SELECT * FROM reserve_event_liability(v_event_ids, v_shard, v_net, v_limit)
  242147 |   601943 |   2.486 |  869.5 | SELECT max(locked.used) FROM ( SELECT used FROM event_liability WHERE event_id = ANY (p_event_ids) AND shard =
  242147 |    70032 |   0.289 |   48.9 | INSERT INTO decisions (reserve_id, player_id, decision, reason_codes, risk_level, score, explanation, rule_set
  242147 |    68673 |   0.284 |  325.1 | INSERT INTO event_liability (event_id, shard) SELECT event_id, p_shard FROM unnest(p_event_ids) AS event_id OR
     193 |    62021 | 321.352 |  936.3 | SELECT wallet_expire_holds($1) AS expired
   42684 |    54294 |   1.272 |  735.2 | SELECT wallet_debit($1::jsonb, $2) AS result
  242147 |    53460 |   0.221 |   41.3 | INSERT INTO bets (reserve_id, player_id, currency, stake, potential_payout, event_ids, liability_shard, is_liv
  242147 |    44279 |   0.183 |   37.7 | INSERT INTO ledger (player_id, reserve_id, kind, balance_delta, held_delta) VALUES (v_player_id, v_reserve_id,
     194 |    31691 | 163.357 |  651.7 | SELECT $4 FROM event_liability el WHERE (el.event_id, el.shard) IN ( SELECT unnest(b.event_ids), b.liability_s
  242147 |    28837 |   0.119 |   43.7 | INSERT INTO player_risk (player_id) SELECT $1::text WHERE EXISTS (SELECT $2 FROM players WHERE player_id = $1:
  242147 |    26133 |   0.108 |   17.6 | UPDATE player_risk SET score = $2, level = $3, below_threshold_since = $4, counters = $5, signals = $6, update
  242147 |    24194 |   0.100 |   55.2 | INSERT INTO operations (operation, reserve_id, payload_hash) VALUES ($12, v_reserve_id, v_hash) ON CONFLICT DO
  242147 |    16955 |   0.070 |   27.6 | UPDATE operations SET http_status = $36, response = v_response WHERE operation = $37 AND reserve_id = v_reserv
   42684 |    14177 |   0.332 |   23.1 | SELECT post_ledger(p_bet, $5, -p_bet.stake, -p_bet.stake)
   59406 |    13075 |   0.220 |    3.2 | SELECT post_ledger(v_bet, $7, $8, -v_bet.stake)
  102091 |    12620 |   0.124 |   22.9 | INSERT INTO ledger (player_id, reserve_id, kind, balance_delta, held_delta) VALUES (p_bet.player_id, p_bet.res
  242147 |    10613 |   0.044 |   28.3 | SELECT count(*) + $6 FROM decisions WHERE player_id = v_player_id
 2179323 |     9824 |   0.005 |   29.1 | SELECT jsonb_build_object($5, p_code, $6, p_value, $7, p_limit, $8, p_is_passed)
  242147 |     9509 |   0.039 |   54.5 | SELECT drain_inbox(p_request ->> $4, v_result #>> $5 = $6)
   59406 |     9474 |   0.159 |   10.0 | SELECT close_bet_liability(v_bet)
  242147 |     8712 |   0.036 |   27.2 | UPDATE wallets SET held = held + v_stake, exposure = exposure + v_net, updated_at = now() WHERE player_id = v_
  242147 |     8533 |   0.035 |   12.7 | SELECT count(*) + $6 FROM decisions WHERE player_id = v_player_id AND created_at > now() - interval $7
  586384 |     7458 |   0.013 |   27.6 | SELECT $2 FROM ONLY "public"."wallets" x WHERE "player_id"::pg_catalog.text OPERATOR(pg_catalog.=) $1::pg_cata
(25 rows)
```
