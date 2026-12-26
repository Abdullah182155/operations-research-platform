#!/usr/bin/env bash
set -euo pipefail
dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="${ORP_BENCH_ROOT:-$HOME/.local/share/orp-phase2}"
smoke="$root/osrm-smoke"
mkdir -p "$smoke"
cat > "$smoke/roads.osm" <<'OSM'
<?xml version="1.0" encoding="UTF-8"?>
<osm version="0.6" generator="ORP synthetic smoke test">
  <node id="1" lat="30.0400" lon="31.2300"/>
  <node id="2" lat="30.0400" lon="31.2310"/>
  <node id="3" lat="30.0410" lon="31.2310"/>
  <way id="10"><nd ref="1"/><nd ref="2"/><nd ref="3"/><tag k="highway" v="residential"/></way>
</osm>
OSM
bash "$dir/osrm-command.sh" osrm-extract --threads 1 -p "$root/osrm-image/opt/car.lua" "$smoke/roads.osm"
bash "$dir/osrm-command.sh" osrm-partition --threads 1 "$smoke/roads.osrm"
bash "$dir/osrm-command.sh" osrm-customize --threads 1 "$smoke/roads.osrm"
