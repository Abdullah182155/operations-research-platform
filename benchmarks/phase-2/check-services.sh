#!/usr/bin/env bash
set -euo pipefail
root="${ORP_BENCH_ROOT:-$HOME/.local/share/orp-phase2}"
bin="$root/runtime/bin"
data="$root/postgres-data"
socket_dir="$root/service-check"
mkdir -p "$socket_dir"
chmod 700 "$socket_dir"
if [[ ! -f "$data/PG_VERSION" ]]; then
  "$bin/initdb" -D "$data" --locale=C --encoding=UTF8
fi
if "$bin/pg_ctl" -D "$data" status >/dev/null 2>&1; then
  echo 'Benchmark PostgreSQL is already running; leaving it untouched.' >&2
  exit 1
fi
pg_started=0
valkey_pid=''
cleanup() {
  if [[ -n "$valkey_pid" ]]; then kill "$valkey_pid" 2>/dev/null || true; wait "$valkey_pid" 2>/dev/null || true; fi
  if [[ "$pg_started" == 1 ]]; then "$bin/pg_ctl" -D "$data" -m fast -w stop; fi
}
trap cleanup EXIT
"$bin/pg_ctl" -D "$data" -l "$socket_dir/postgres.log" \
  -o "-k $socket_dir -p 15432 -c listen_addresses=''" -w start
pg_started=1
"$bin/psql" -h "$socket_dir" -p 15432 -d postgres -Atc 'SELECT version()'
"$bin/valkey-server" --port 0 --unixsocket "$socket_dir/valkey.sock" \
  --unixsocketperm 700 --save '' --appendonly no > "$socket_dir/valkey.log" 2>&1 &
valkey_pid=$!
for _ in {1..50}; do
  if "$bin/valkey-cli" -s "$socket_dir/valkey.sock" ping 2>/dev/null | grep -qx PONG; then
    echo 'Valkey PING: PONG'
    exit 0
  fi
  sleep 0.1
done
echo 'Valkey did not respond; see service-check/valkey.log' >&2
exit 1
