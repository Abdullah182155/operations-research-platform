#!/usr/bin/env bash
set -euo pipefail
root="${ORP_BENCH_ROOT:-$HOME/.local/share/orp-phase2}"
echo '--- OS ---'
cat /etc/os-release
uname -a
echo '--- CPU / RAM / disk ---'
lscpu | grep -E 'Model name|^CPU\(s\):|Core\(s\) per socket|Socket\(s\)'
free -b
df -B1 "$root"
echo '--- Python packages ---'
"$root/venv/bin/python" - <<'PY'
import importlib
import importlib.metadata as metadata
import platform
print(platform.python_version())
for name, module in [('ortools', 'ortools'), ('pyvrp', 'pyvrp'), ('pyvroom', 'vroom'),
                     ('celery', 'celery'), ('kombu', 'kombu'), ('redis', 'redis')]:
    importlib.import_module(module)
    print(f'{name}=={metadata.version(name)} (import OK)')
PY
echo '--- Services and tools ---'
"$root/runtime/bin/valkey-server" --version
"$root/runtime/bin/postgres" --version
"$root/runtime/bin/osmium" --version | head -3
echo '--- Map ---'
cat "$root/maps/egypt-download.txt"
echo '--- OSRM image ---'
cat "$root/osrm-image-digest.txt"
find "$root/osrm-image" \( -name 'osrm-*' -o -name 'car.lua' -o -name 'ld-linux*' \) -print
