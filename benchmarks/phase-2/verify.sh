#!/usr/bin/env bash
set -euo pipefail
dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="${ORP_BENCH_ROOT:-$HOME/.local/share/orp-phase2}"
for script in "$dir"/*.sh; do bash -n "$script"; done
"$root/venv/bin/python" - "$dir/fetch-osrm-image.py" <<'PY'
import pathlib
import sys
path = pathlib.Path(sys.argv[1])
compile(path.read_text(), str(path), 'exec')
PY
"$root/venv/bin/python" -m pip check
"$root/venv/bin/python" "$dir/fetch-osrm-image.py"
printf '%s  %s\n' 4e1ed60d90b8551ccb7041ecb65a91a49e00b4a2a09b071716e36a8ce77e1590 \
  "$root/maps/egypt-latest.osm.pbf" | sha256sum --check
bash "$dir/osrm-command.sh" osrm-extract --version
bash "$dir/check-osrm.sh"
bash "$dir/inventory.sh"
bash "$dir/check-services.sh"
