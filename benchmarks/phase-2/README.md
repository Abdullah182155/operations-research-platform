# Phase 2 benchmark environment

Task 1 provides the environment. Results are in the [road matrix report](results/matrix/road-matrix-report.md), [solver report](results/solvers/solver-report.md), [queue report](results/queue/queue-report.md), and [queue recovery report](results/queue/queue-recovery-report.md). See the consolidated [benchmark reference](../../docs/benchmark-reference.md) for cross-suite status and hygiene rules. No Phase 3 application code is included.

The [consolidated delivery](results/benchmark-results.md) lists evidence and decisions for owner review.

## Layout

- `env/` — Python/Conda lockfiles, OSRM image & map download, runtime/service smoke checks.
- `matrix/` — OSRM road-matrix preparation, benchmark runner, comparison analyzer, report renderer & unit tests.
- `solvers/` — OR-Tools / PyVRP / VROOM harness, adapters, independent verifier, summarizer & tests.
- `queue/` — Celery + Valkey integration harness and isolated PostgreSQL + Valkey outbox recovery benchmark.
- `results/` — Reports, summaries, manifests, and raw outputs grouped into `matrix/`, `solvers/`, and `queue/`.

## Observed environment

Recorded 21 December 2026 on the Windows host and Ubuntu WSL2.

| Item | Observation |
| --- | --- |
| Host CPU | Intel Core i7-1165G7, 4 cores / 8 logical processors |
| Host physical RAM | 16,901,771,264 bytes |
| WSL | Ubuntu 22.04.1 LTS, WSL2 kernel 6.6.87.2-microsoft-standard-WSL2 |
| WSL RAM | 8,189,603,840 bytes reported by `free -b`; 2 GiB swap |
| `.wslconfig` | `[wsl2]`, `networkingMode=mirrored`, `dnsTunneling=true`; no explicit memory limit |
| Disk | D: had 63,143,518,208 bytes free; WSL filesystem reported 250,432,352,256 bytes available, which is virtual capacity |
| Python | 3.12.16, isolated `venv` using a separate Conda runtime |
| Solvers | `ortools==9.15.6755`, `pyvrp==0.14.1`, `pyvroom==1.15.2` |
| Queue clients | `celery==5.7.0`, `kombu==5.7.0`, `redis==8.2.1` |
| Services | Valkey 9.2.2, PostgreSQL 17.12 |
| OSRM | v26.11.0, official Linux amd64 image, `sha256:641770fc71eb46209353a547143b13237bb63bd984cc38ddaa20f6c666bda8dd` |
| Map tool | osmium 1.19.1, libosmium 2.23.1 |

The CPU differs from the planning target. No explicit WSL memory cap was configured. The observed limit is the Linux-reported value, and the virtual disk capacity is not a measure of physical free space.

## Map provenance

The download of Geofabrik's `egypt-latest.osm.pbf` resolved to [egypt-261220.osm.pbf](https://download.geofabrik.de/africa/egypt/egypt-261220.osm.pbf). Download completed at `2026-12-21T15:48:07Z`. Size was `179572245` bytes and SHA-256 was `4e1ed60d90b8551ccb7041ecb65a91a49e00b4a2a09b071716e36a8ce77e1590`. The pinned download script uses the dated file and checks its hash. OSM data is © OpenStreetMap contributors under ODbL. Distribution review remains open.

## Reproduction

Run from WSL with an existing Miniconda installation at `~/miniconda3`. The scripts store runtimes, map data, logs and database files under `~/.local/share/orp-phase2` by default. Set `ORP_BENCH_ROOT` to choose another directory. Use a Linux filesystem for the runtime and data.

```bash
bash benchmarks/phase-2/env/setup-python.sh
source "${ORP_BENCH_ROOT:-$HOME/.local/share/orp-phase2}/venv/bin/activate"
python benchmarks/phase-2/env/fetch-osrm-image.py
bash benchmarks/phase-2/env/fetch-map.sh
bash benchmarks/phase-2/env/osrm-command.sh osrm-extract --version
bash benchmarks/phase-2/env/inventory.sh
bash benchmarks/phase-2/env/check-services.sh
```

Run `bash benchmarks/phase-2/env/verify.sh` to repeat syntax, dependency, map hash, runtime and service smoke checks together. OSRM preprocessing uses a tiny synthetic road for the smoke check only.

`env/conda-linux-64.lock.txt` pins the runtime packages and `env/requirements.lock.txt` pins the installed Python packages. The OSRM script extracts verified layers from the [official image](https://github.com/Project-OSRM/osrm-backend/pkgs/container/osrm-backend) for execution with its bundled Linux loader. This avoids requiring a Docker daemon. Service checks start and stop a private PostgreSQL instance and a temporary Valkey process using Unix sockets.

## Remaining work

The local AI test is optional. Final technology approvals and production readiness remain open.
