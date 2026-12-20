# T18 measurement: t127-control-after

Started 2026-12-20T01:28:26.200Z, 75 s, 150 samples of pg_stat_activity/pg_locks every 0.5 s.

- Commits in the window: 122421 (1632/s).
- Requests shed (503) by the replicas since they started: 0.
- Pool (3 replicas summed, every 2 s): waiting p50 0, p95 177, max 222; open connections p50 60, max 60.
- API reserve stages (mean ms over the replicas' lifetime): parse 0.18, risk 0.02, db 9.63, total 9.83 (count 212740).

## API connections by state and wait event

| state / wait | mean per sample |
|---|---|
| idle / Client:ClientRead | 42.900 |
| active / CPU:- | 3.467 |
| active / Lock:transactionid | 3.000 |
| active / LWLock:WALWrite | 2.753 |
| active / Lock:tuple | 1.593 |
| idle in transaction / Client:ClientRead | 1.527 |
| active / IO:WalSync | 0.640 |
| idle in transaction / CPU:- | 0.307 |
| active / LWLock:LockManager | 0.187 |
| idle / CPU:- | 0.173 |
| active / Client:ClientRead | 0.113 |
| active / IO:WalWrite | 0.020 |
| idle in transaction / LWLock:WALWrite | 0.013 |
| active / IO:DataFileExtend | 0.013 |
| active / IO:WalInitSync | 0.013 |
| idle in transaction / IO:WalSync | 0.007 |
| active / IO:WalInitWrite | 0.007 |
| active / LWLock:BufferContent | 0.007 |

## Ungranted locks

| locktype:relation | mean per sample |
|---|---|
| transactionid:- | 2.800 |
| tuple:event_liability | 1.493 |

## Container CPU % (docker stats; 100% = one core; the unnamed one is k6)

| container | mean | max |
|---|---|---|
| gannar-stack-caddy-1 | 53 | 74 |
| gannar-stack-api-3-1 | 39 | 56 |
| gannar-stack-api-2-1 | 40 | 60 |
| gannar-stack-api-1-1 | 40 | 59 |
| gannar-stack-postgres-1 | 403 | 689 |
| gallant_einstein | 63 | 77 |

## In-function db time (decisions.timings.dbMs: wallet_reserve body incl. lock waits, before commit)

```
decisions | fn_p50_ms | fn_p99_ms | fn_max_ms 
-----------+-----------+-----------+-----------
     59806 |      2.59 |    102.70 |     513.7
(1 row)
```

## WAL (pg_stat_wal since reset)

```
wal_records | wal_bytes | wal_buffers_full | wal_write | wal_sync | write_ms | sync_ms | ms_per_sync 
-------------+-----------+------------------+-----------+----------+----------+---------+-------------
     2541988 | 398853909 |                0 |     58647 |    58647 |        0 |       0 |       0.000
(1 row)
```

## pg_stat_statements top 25 by total time (track = all: nested statements of the functions included)

```
calls  | total_ms | mean_ms | max_ms |                                                     query                                                      
--------+----------+---------+--------+----------------------------------------------------------------------------------------------------------------
  59806 |   537974 |   8.995 |  514.4 | SELECT wallet_reserve($1::jsonb) AS result
  59806 |   357908 |   5.984 |  511.6 | SELECT * FROM reserve_event_liability(v_event_ids, v_shard, v_net, v_limit)
  59806 |   332293 |   5.556 |  510.8 | SELECT max(locked.used) FROM ( SELECT used FROM event_liability WHERE event_id = ANY (p_event_ids) AND shard =
  59806 |    20001 |   0.334 |   19.6 | INSERT INTO decisions (reserve_id, player_id, decision, reason_codes, risk_level, score, explanation, rule_set
  59806 |    15814 |   0.264 |   19.3 | INSERT INTO bets (reserve_id, player_id, currency, stake, potential_payout, event_ids, liability_shard, is_liv
  59806 |    15510 |   0.259 |   11.0 | INSERT INTO ledger (player_id, reserve_id, kind, balance_delta, held_delta) VALUES (v_player_id, v_reserve_id,
  59806 |    10568 |   0.177 |   10.5 | DELETE FROM risk_outbox WHERE id = (SELECT id FROM risk_outbox WHERE kind = $1 AND reserve_id = $2 FOR UPDATE 
  59806 |     8878 |   0.148 |  342.7 | SELECT * FROM wallets WHERE player_id = v_player_id FOR UPDATE
  59806 |     7266 |   0.121 |   17.6 | UPDATE player_risk SET score = $2, level = $3, below_threshold_since = $4, counters = $5, signals = $6, update
  59806 |     7168 |   0.120 |   15.0 | INSERT INTO risk_outbox (kind, reserve_id, player_id, payload) VALUES ('RESERVE', p_request ->> 'reserveId', p
  59806 |     6832 |   0.114 |   19.8 | INSERT INTO player_risk (player_id) SELECT $1::text WHERE EXISTS (SELECT $2 FROM players WHERE player_id = $1:
  59806 |     5946 |   0.099 |   14.6 | INSERT INTO operations (operation, reserve_id, payload_hash) VALUES ('RESERVE', v_reserve_id, v_hash) ON CONFL
  59806 |     4513 |   0.075 |   13.6 | UPDATE operations SET http_status = 200, response = v_response WHERE operation = 'RESERVE' AND reserve_id = v_
  59806 |     3125 |   0.052 |    8.3 | SELECT count(*) + 1 FROM decisions WHERE player_id = v_player_id
  59806 |     2674 |   0.045 |   14.4 | SELECT drain_inbox(p_request ->> 'reserveId', v_result #>> '{response,decision}' = 'ACCEPTED')
 538254 |     2652 |   0.005 |    4.6 | SELECT jsonb_build_object($5, p_code, $6, p_value, $7, p_limit, $8, p_is_passed)
  59806 |     2608 |   0.044 |    9.3 | UPDATE wallets SET held = held + v_stake, exposure = exposure + v_net, updated_at = now() WHERE player_id = v_
  59806 |     2565 |   0.043 |    8.1 | SELECT count(*) + 1 FROM decisions WHERE player_id = v_player_id AND created_at > now() - interval '10 seconds
  59806 |     2176 |   0.036 |    8.5 | UPDATE event_liability SET used = used + p_net WHERE event_id = ANY (p_event_ids) AND shard = p_shard AND used
 119612 |     1868 |   0.016 |    4.1 | SELECT 1 FROM ONLY "public"."wallets" x WHERE "player_id"::pg_catalog.text OPERATOR(pg_catalog.=) $1::pg_catal
  59806 |     1569 |   0.026 |    9.6 | SELECT coalesce(override_level, level) FROM player_risk WHERE player_id = v_player_id
 119612 |     1482 |   0.012 |    9.3 | SELECT 1 FROM ONLY "public"."rule_sets" x WHERE "version" OPERATOR(pg_catalog.=) $1 FOR KEY SHARE OF x
  59806 |     1410 |   0.024 |   10.7 | SELECT b.stake::text AS stake, b.payout::text AS payout, b.settle_result FROM bets b JOIN inbox_events i ON i.
  59806 |     1400 |   0.023 |   10.6 | INSERT INTO event_liability (event_id, shard) SELECT e.event_id, p_shard FROM unnest(p_event_ids) AS e(event_i
  59806 |     1290 |   0.022 |    5.0 | SELECT score, signals FROM player_risk WHERE player_id = NEW.player_id
(25 rows)
```
