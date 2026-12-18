# T18 measurement: lock-hold-low-rate

Started 2026-12-18T12:06:05.169Z, 110 s, 220 samples of pg_stat_activity/pg_locks every 0.5 s.

- Commits in the window: 5969 (54/s).
- Requests shed (503) by the replicas since start: 0.
- Pool (3 replicas summed, every 2 s): waiting p50 0, p95 0, max 0; open connections p50 6, max 15.
- API reserve stages (mean ms over the replica lifetime): parse 0.18, risk 0.01, db 5.62, total 5.82 (count 280191).

## API connections by state and wait event (mean per sample)

| state / wait | mean connections |
|---|---|
| idle|Client:ClientRead | 7.10 |
| active|CPU:- | 0.21 |
| active|IO:WalSync | 0.07 |
| idle|CPU:- | 0.02 |
| active|LWLock:WALWrite | 0.01 |
| idle in transaction|Client:ClientRead | 0.01 |

## Ungranted locks (mean per sample)

| locktype:relation | mean waiters |
|---|---|
| none | 0 |

## Container CPU % (mean / max over docker stats samples; 100% = one core)

| container | mean | max |
|---|---|---|
| gannar-stack-caddy-1 | 2 | 6 |
| gannar-stack-api-3-1 | 4 | 10 |
| gannar-stack-api-1-1 | 5 | 11 |
| gannar-stack-api-2-1 | 4 | 10 |
| gannar-stack-postgres-1 | 11 | 69 |
| gannar-dev-postgres-1 | 0 | 5 |
| otherproject-dev-sqlserver-1 | 1 | 1 |
| otherproject-dev-postgres-1 | 2 | 4 |
| otherproject-dev-redisdb-1 | 0 | 0 |
| otherproject-dev-mongodb-1 | 0 | 1 |
| otherproject-dev-mariadb-1 | 0 | 0 |
| otherproject-dev-mysql-1 | 0 | 0 |
| otherproject-dev-redis-1 | 0 | 0 |
| determined_blackwell | 5 | 6 |
| cool_williams | 4 | 22 |

## In-function db time (decisions.timings.dbMs: wallet_reserve body, before commit)

```
decisions | fn_p50_ms | fn_p99_ms | fn_max_ms 
-----------+-----------+-----------+-----------
      1792 |      1.13 |      3.01 |      15.6
(1 row)
```

## WAL (pg_stat_wal since reset)

```
wal_records | wal_bytes | wal_buffers_full | wal_write | wal_sync | write_ms | sync_ms | ms_per_sync 
-------------+-----------+------------------+-----------+----------+----------+---------+-------------
      109851 |  22857600 |                0 |      4985 |     4985 |       59 |    3093 |       0.620
(1 row)
```

## pg_stat_statements top 25 by total time (track = all: nested statements of the functions included)

```
calls | total_ms | mean_ms | max_ms |                                                     query                                                      
-------+----------+---------+--------+----------------------------------------------------------------------------------------------------------------
  1792 |     2941 |   1.641 |   20.1 | SELECT wallet_reserve($1::jsonb) AS result
     4 |      994 | 248.468 |  264.4 | WITH open_bets AS ( SELECT player_id, state, stake, net_liability, event_ids, liability_shard, rule_set_versio
   574 |      471 |   0.820 |    9.3 | SELECT wallet_debit($1::jsonb, $2) AS result
   552 |      455 |   0.823 |    4.1 | SELECT wallet_settle($1::jsonb, $2) AS result
  1792 |      360 |   0.201 |    1.7 | SELECT * FROM reserve_event_liability(v_event_ids, v_shard, v_net, v_limit)
  1792 |      313 |   0.175 |    1.1 | INSERT INTO decisions (reserve_id, player_id, decision, reason_codes, risk_level, score, explanation, rule_set
  1792 |      242 |   0.135 |    0.9 | INSERT INTO bets (reserve_id, player_id, currency, stake, potential_payout, event_ids, liability_shard, is_liv
  2292 |      197 |   0.086 |    0.5 | INSERT INTO player_risk (player_id) SELECT $1::text WHERE EXISTS (SELECT $2 FROM players WHERE player_id = $1:
  1792 |      181 |   0.101 |    0.8 | INSERT INTO ledger (player_id, reserve_id, kind, balance_delta, held_delta) VALUES (v_player_id, v_reserve_id,
  2292 |      165 |   0.072 |    0.4 | UPDATE player_risk SET score = $2, level = $3, below_threshold_since = $4, counters = $5, signals = $6, update
  4000 |      158 |   0.040 |    0.4 | INSERT INTO wallets (player_id, currency, opening_balance, balance) VALUES ($1, $2, $3::bigint, $3::bigint)
  4000 |      135 |   0.034 |    0.2 | INSERT INTO players (player_id, display_name, profile) VALUES ($1, $2, $3) ON CONFLICT (player_id) DO NOTHING
   574 |      131 |   0.229 |    1.7 | SELECT post_ledger(p_bet, $5, -p_bet.stake, -p_bet.stake)
  1792 |      105 |   0.059 |    0.6 | INSERT INTO operations (operation, reserve_id, payload_hash) VALUES ($12, v_reserve_id, v_hash) ON CONFLICT DO
   991 |       98 |   0.099 |    1.0 | INSERT INTO ledger (player_id, reserve_id, kind, balance_delta, held_delta) VALUES (p_bet.player_id, p_bet.res
   500 |       79 |   0.158 |    0.5 | SELECT close_bet_liability(p_bet)
  1792 |       75 |   0.042 |    0.6 | UPDATE operations SET http_status = $36, response = v_response WHERE operation = $37 AND reserve_id = v_reserv
  8181 |       69 |   0.008 |    0.2 | SELECT 1 FROM ONLY "public"."players" x WHERE "player_id"::pg_catalog.text OPERATOR(pg_catalog.=) $1::pg_catal
  1126 |       64 |   0.057 |    0.6 | INSERT INTO operations (operation, reserve_id, payload_hash) VALUES (p_operation, p_reserve_id, p_hash) ON CON
  1792 |       58 |   0.032 |    0.3 | INSERT INTO event_liability (event_id, shard) SELECT event_id, p_shard FROM unnest(p_event_ids) AS event_id OR
   250 |       56 |   0.223 |    1.0 | SELECT post_ledger(p_bet, 'PAYOUT', v_payout, 0)
  1792 |       52 |   0.029 |    0.6 | SELECT drain_inbox(p_request ->> $4, v_result #>> $5 = $6)
    66 |       50 |   0.759 |    3.3 | SELECT wallet_expire_holds($1) AS expired
  1075 |       48 |   0.045 |    0.9 | UPDATE operations SET http_status = p_status, response = p_response WHERE operation = p_operation AND reserve_
   574 |       43 |   0.075 |    0.4 | UPDATE bets SET state = $6, debited_at = now() WHERE reserve_id = p_bet.reserve_id
(25 rows)
```
