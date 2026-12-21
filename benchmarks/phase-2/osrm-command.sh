#!/usr/bin/env bash
set -euo pipefail
root="${ORP_BENCH_ROOT:-$HOME/.local/share/orp-phase2}"
image="$root/osrm-image"
command_name="${1:?Pass an osrm command name}"
shift
case "$command_name" in
  osrm-extract|osrm-partition|osrm-customize|osrm-contract|osrm-routed) ;;
  *) echo 'Unsupported OSRM command' >&2; exit 2 ;;
esac
exec "$image/usr/lib/x86_64-linux-gnu/ld-linux-x86-64.so.2" \
  --library-path "$image/usr/lib/x86_64-linux-gnu:$image/usr/local/lib:$image/lib/x86_64-linux-gnu" \
  "$image/usr/local/bin/$command_name" "$@"
