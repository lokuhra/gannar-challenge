SELECT json_build_object(
  't', extract(epoch FROM clock_timestamp()),
  'gauges', (
    WITH others AS (
      SELECT *, CASE WHEN application_name LIKE 'gannar-api:%' THEN 'api'
                     WHEN application_name LIKE 'gannar-api-bo:%' THEN 'backoffice'
                     ELSE 'other' END AS app
        FROM pg_stat_activity
       WHERE pid <> pg_backend_pid() AND application_name <> 'gannar-stalls'),
    figures (key, value) AS (
      SELECT 'conn.' || app || '.' || coalesce(state, 'none'), count(*)::float8
        FROM others WHERE backend_type = 'client backend' GROUP BY 1
      UNION ALL
      SELECT 'wait.' || wait_event_type || '.' || wait_event, count(*) FROM others
       WHERE wait_event IS NOT NULL AND wait_event_type <> 'Activity'
         AND (backend_type <> 'client backend' OR state <> 'idle')
       GROUP BY 1
      UNION ALL
      SELECT 'active.no_wait', count(*) FROM others WHERE state = 'active' AND wait_event IS NULL
      UNION ALL
      SELECT 'xact.longest_ms',
             coalesce(max(extract(epoch FROM clock_timestamp() - xact_start)) * 1000, 0)
        FROM others WHERE backend_type = 'client backend' AND state <> 'idle'
      UNION ALL
      SELECT 'lockwait.total', count(*) FROM pg_locks WHERE NOT granted
      UNION ALL
      SELECT 'lockwait.' || locktype, count(*) FROM pg_locks WHERE NOT granted GROUP BY 1
      UNION ALL
      SELECT 'lockwait.longest_ms',
             coalesce(max(extract(epoch FROM clock_timestamp() - waitstart)) * 1000, 0)
        FROM pg_locks WHERE NOT granted
      UNION ALL
      SELECT 'autovacuum.workers', count(*) FROM others WHERE backend_type = 'autovacuum worker'
      UNION ALL
      SELECT 'vacuum.running', count(*) FROM pg_stat_progress_vacuum
      UNION ALL
      SELECT 'analyze.running', count(*) FROM pg_stat_progress_analyze
      UNION ALL
      SELECT 'expiry.active', count(*) FROM others
       WHERE state = 'active' AND query LIKE '%wallet_expire_holds(%'
      UNION ALL
      SELECT 'expiry.due_holds', count(*) FROM bets
       WHERE state = 'RESERVED' AND expires_at <= now()
    )
    SELECT json_object_agg(key, value) FROM figures),
  'counters', (
    SELECT json_build_object(
      'checkpoint.timed', c.num_timed,
      'checkpoint.requested', c.num_requested,
      'checkpoint.buffers_written', c.buffers_written,
      'checkpoint.write_ms', c.write_time,
      'checkpoint.sync_ms', c.sync_time,
      'wal.bytes', w.wal_bytes,
      'wal.fpi', w.wal_fpi,
      'wal.buffers_full', w.wal_buffers_full,
      'wal.syncs', w.wal_sync,
      'db.commits', d.xact_commit,
      'db.rollbacks', d.xact_rollback,
      'db.deadlocks', d.deadlocks,
      'db.read_ms', d.blk_read_time,
      'db.write_ms', d.blk_write_time,
      'autovacuum.runs', (SELECT coalesce(sum(autovacuum_count), 0) FROM pg_stat_user_tables),
      'analyze.runs', (SELECT coalesce(sum(autoanalyze_count), 0) FROM pg_stat_user_tables),
      'expiry.batches', (SELECT coalesce(sum(calls), 0) FROM pg_stat_statements
                          WHERE query LIKE 'SELECT wallet_expire_holds(%'),
      'expiry.batch_ms', (SELECT coalesce(sum(total_exec_time), 0) FROM pg_stat_statements
                           WHERE query LIKE 'SELECT wallet_expire_holds(%'))
      FROM pg_stat_checkpointer c, pg_stat_wal w, pg_stat_database d
     WHERE d.datname = current_database()),
  'blockers', (
    SELECT coalesce(json_agg(line), '[]'::json) FROM (
      SELECT count(*) || 'x behind [' || b.state || '] ' ||
             left(regexp_replace(b.query, '\s+', ' ', 'g'), 90) AS line
        FROM pg_stat_activity a
       CROSS JOIN LATERAL unnest(pg_blocking_pids(a.pid)) AS p (pid)
        JOIN pg_stat_activity b ON b.pid = p.pid
       WHERE a.wait_event_type = 'Lock'
       GROUP BY b.state, b.query
       ORDER BY count(*) DESC
       LIMIT 3) top)
)
