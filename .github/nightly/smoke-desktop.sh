#!/usr/bin/env bash
# usage: smoke-desktop.sh <log file> <command...>
set -u
log=$1
shift
"$@" > "$log" 2>&1 &
pid=$!
for _ in $(seq 1 150); do
  for port in 8799 18799 28799; do
    health=$(curl -fsS --max-time 2 "http://127.0.0.1:$port/api/health" 2>/dev/null) || continue
    [[ $health == *'"app":"duskbot"'* ]] || continue
    echo "the app's server answered on 127.0.0.1:$port: $health"
    kill "$pid" 2>/dev/null
    exit 0
  done
  kill -0 "$pid" 2>/dev/null || break
  sleep 1
done
echo "::error::the app did not serve /api/health"
tail -n 200 "$log"
kill "$pid" 2>/dev/null
exit 1
