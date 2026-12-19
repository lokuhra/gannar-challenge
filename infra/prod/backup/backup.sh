#!/usr/bin/env bash
# Nightly logical backup loop for the `backup` service (infra/prod/docker-compose.yml).
# Dumps at BACKUP_HOUR_UTC every day into /backups/gannar-<UTC stamp>.dump and prunes files older than
# BACKUP_KEEP_DAYS. Also dumps once at start-up when /backups has no dump yet, so a fresh deploy has one.
set -euo pipefail
# The dumps hold password hashes: files readable by the backup user only (T40 finding S9). They are not
# encrypted and stay on this host (D932).
umask 077
hour=${BACKUP_HOUR_UTC:-6}
keep=${BACKUP_KEEP_DAYS:-14}

dump() {
  local file="/backups/gannar-$(date -u +%Y%m%dT%H%M%SZ).dump"
  pg_dump --format=custom --file "$file.partial" && mv "$file.partial" "$file"
  echo "backup written: $file"
  find /backups -name 'gannar-*.dump' -mtime +"$keep" -delete
}

if ! ls /backups/gannar-*.dump >/dev/null 2>&1; then dump; fi
while true; do
  now=$(date -u +%s)
  next=$(date -u -d "$(date -u +%Y-%m-%d) ${hour}:00:00" +%s)
  [ "$next" -le "$now" ] && next=$((next + 86400))
  sleep $((next - now))
  dump || echo "backup failed" >&2
done
