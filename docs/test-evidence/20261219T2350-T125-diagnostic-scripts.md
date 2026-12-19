# T125: the one-off scripts behind three evidence files

The `ab`, `disk-vs-tmpfs` and `hot-event-k8-3runs` runs were driven by the scripts below, kept outside the repository while they ran. Their `command:` line shows `<scratchpad>` in place of that local folder (the only change made to those files). Run them with `sh <file>` from the repository root.

The `old` image of the A/B was built from `git archive 935299a` and tagged `gannar-api:t125-old`; `new` is the image of `db353d0`. Both were run with today's k6 scripts, so `/health` answers `commit: stack` for both. The A/B and disk files end in `-pass` because the script exits 0; the thresholds of each run are inside.

## ab.sh

```sh
C=infra/dev/docker-compose.stack.yml
for variant in old new old new; do
  docker compose -f $C down -v >/dev/null 2>&1
  docker tag gannar-api:t125-$variant gannar-api:stack
  docker compose -f $C up -d --wait >/dev/null 2>&1 || { echo "stack up failed ($variant)"; exit 1; }
  docker exec -i gannar-stack-postgres-1 psql -U gannar -d gannar -q -v ON_ERROR_STOP=1 -f - < apps/api/db/ops/shard-event-liability.sql || exit 1
  echo "===== $variant ($(curl -s http://127.0.0.1:8080/health))"
  node loadtest/timeline.ts reserve-1000rps --duration 170s 2>&1 | awk '
    /PASS|FAIL/ { print }
    NF == 9 && $1 ~ /^-?[0-9]+$/ { drop += $3; if ($7 > 300) { slow++; at = at " " $1 } }
    END { print "dropped=" drop " seconds_with_p99_over_300ms=" slow+0 " at:" at }'
done
docker compose -f $C down -v >/dev/null 2>&1
docker tag gannar-api:t125-new gannar-api:stack
```

## disk.sh and tmpfs.yml

`tmpfs.yml` (diagnosis only, never a deployment setting):

```yaml
services:
  postgres:
    volumes: !override []
    tmpfs:
      - /var/lib/postgresql/data:size=8g
```

```sh
S=$(dirname "$0")
C=infra/dev/docker-compose.stack.yml
for disk in volume tmpfs volume tmpfs; do
  over=""; [ $disk = tmpfs ] && over="-f $S/tmpfs.yml"
  docker compose -f $C down -v >/dev/null 2>&1
  docker compose -f $C $over up -d --wait >/dev/null 2>&1 || { echo "stack up failed ($disk)"; exit 1; }
  docker exec -i gannar-stack-postgres-1 psql -U gannar -d gannar -q -v ON_ERROR_STOP=1 -f - < apps/api/db/ops/shard-event-liability.sql || exit 1
  MSYS_NO_PATHCONV=1 docker exec gannar-stack-postgres-1 sh -c 'while true; do echo "$(date +%s) $(sed -n "s/^some.*total=//p" /proc/pressure/io) $(sed -n "s/^some.*total=//p" /proc/pressure/cpu) $(sed -n "s/^some.*total=//p" /proc/pressure/memory)"; sleep 1; done' > "$S/psi.txt" 2>/dev/null &
  sampler=$!
  echo "===== postgres data on $disk"
  node loadtest/timeline.ts reserve-1000rps --duration 170s > "$S/timeline.txt" 2>&1
  kill $sampler 2>/dev/null
  grep -E "PASS|FAIL" "$S/timeline.txt"
  awk '
    FILENAME ~ /psi/ { if (t) { io[$1] = ($2 - a) / 10000; cpu[$1] = ($3 - b) / 10000; mem[$1] = ($4 - c) / 10000 } t = $1; a = $2; b = $3; c = $4; next }
    /unix time/ { zero = $NF; next }
    NF == 9 && $1 ~ /^-?[0-9]+$/ {
      s = zero + $1; drop += $3; k = ($7 > 300) ? "slow" : "normal"
      if (s in io) { n[k]++; I[k] += io[s]; P[k] += cpu[s]; M[k] += mem[s] }
      if ($7 > 300) at = at " " $1
    }
    END {
      print "dropped=" drop+0 " seconds_with_p99_over_300ms=" n["slow"]+0 " at:" at
      for (k in n) printf "  %s seconds (%d): stalled %% of time, io %.1f, cpu %.1f, memory %.1f\n", k, n[k], I[k]/n[k], P[k]/n[k], M[k]/n[k]
    }' "$S/psi.txt" "$S/timeline.txt"
done
docker compose -f $C down -v >/dev/null 2>&1
```

## hot.sh

```sh
C=infra/dev/docker-compose.stack.yml
code=0
for run in 1 2 3; do
  docker compose -f $C down -v >/dev/null 2>&1
  docker compose -f $C up -d --wait >/dev/null 2>&1 || exit 1
  docker exec -i gannar-stack-postgres-1 psql -U gannar -d gannar -q -v ON_ERROR_STOP=1 -f - < apps/api/db/ops/shard-event-liability.sql || exit 1
  echo "===== hot-event run $run"
  node loadtest/run.ts hot-event || code=1
done
docker compose -f $C down -v >/dev/null 2>&1
exit $code
```

Environment of `hot.sh`: `PROVIDER_KEY`, `OPERATOR_USER`, `OPERATOR_PASSWORD` of the local stack.
