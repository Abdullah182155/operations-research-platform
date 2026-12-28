#!/usr/bin/env bash
set -euo pipefail

# Keep runtimes and generated data outside the Git working tree.
root="${ORP_BENCH_ROOT:-$HOME/.local/share/orp-phase2}"
script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
mkdir -p "$root"
source "$HOME/miniconda3/etc/profile.d/conda.sh"
if [[ ! -x "$root/runtime/bin/python3.12" ]]; then
  conda create --yes --prefix "$root/runtime" --file "$script_dir/conda-linux-64.lock.txt"
fi
if [[ ! -x "$root/venv/bin/python" ]]; then
  "$root/runtime/bin/python3.12" -m venv "$root/venv"
fi
"$root/venv/bin/python" -m pip install --requirement "$script_dir/requirements.lock.txt"
"$root/venv/bin/python" -m pip freeze > "$root/requirements.lock.txt"
conda list --prefix "$root/runtime" --explicit > "$root/conda-linux-64.lock.txt"
"$root/venv/bin/python" -m pip check
