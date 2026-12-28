#!/usr/bin/env bash
set -euo pipefail
dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="${ORP_BENCH_ROOT:-$HOME/.local/share/orp-phase2}"
mkdir -p "$root/matrix-runs"
run="$(mktemp -d "$root/matrix-runs/run-XXXXXXXX")"
printf '%s\n' "$run" > "$root/matrix-runs/latest-run.txt"
echo "Run directory: $run"

measure() {
  local name="$1"; shift
  echo "Running $name"
  /usr/bin/time -v -o "$run/$name.time.txt" "$@" > "$run/$name.log" 2>&1
}

mkdir -p "$run/egypt" "$run/cairo"
ln "$root/maps/egypt-latest.osm.pbf" "$run/egypt/egypt.osm.pbf"
measure cairo-clip "$root/runtime/bin/osmium" extract --strategy complete_ways \
  --bbox 31.10,29.90,31.55,30.25 "$run/egypt/egypt.osm.pbf" -o "$run/cairo/cairo.osm.pbf"
for region in cairo egypt; do
  graph="$run/$region/$region"
  measure "$region-extract" bash "$dir/../env/osrm-command.sh" osrm-extract --threads 2 \
    -p "$root/osrm-image/opt/car.lua" "$graph.osm.pbf"
  measure "$region-partition" bash "$dir/../env/osrm-command.sh" osrm-partition --threads 2 "$graph.osrm"
  measure "$region-customize" bash "$dir/../env/osrm-command.sh" osrm-customize --threads 2 "$graph.osrm"
  find "$run/$region" -maxdepth 1 -type f -name '*.osrm*' -printf '%s\n' | \
    awk '{sum += $1} END {printf "%.0f\n", sum}' > "$run/$region-graph-bytes.txt"
done
echo "Prepared graphs: $run"
