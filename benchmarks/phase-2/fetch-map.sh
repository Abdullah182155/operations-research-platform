#!/usr/bin/env bash
set -euo pipefail
root="${ORP_BENCH_ROOT:-$HOME/.local/share/orp-phase2}"
mkdir -p "$root/maps"
url=https://download.geofabrik.de/africa/egypt/egypt-261220.osm.pbf
expected=4e1ed60d90b8551ccb7041ecb65a91a49e00b4a2a09b071716e36a8ce77e1590
curl --fail --location --retry 3 --dump-header "$root/maps/egypt-download-headers.txt" \
  --output "$root/maps/egypt-latest.osm.pbf" "$url"
printf '%s  %s\n' "$expected" "$root/maps/egypt-latest.osm.pbf" | sha256sum --check
{
  date -u '+download_utc=%Y-%m-%dT%H:%M:%SZ'
  printf 'source=%s\n' "$url"
  stat --printf='bytes=%s\n' "$root/maps/egypt-latest.osm.pbf"
  sha256sum "$root/maps/egypt-latest.osm.pbf"
} > "$root/maps/egypt-download.txt"
