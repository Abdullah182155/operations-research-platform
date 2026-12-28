# ORP Benchmark Reference

**Document Purpose:** Default consolidated Phase 2 benchmark reference for the Operations Research Platform (ORP), summarizing repository benchmark structure, environment provenance, solver/matrix/queue/LLM evaluation findings, git-hygiene rules, reproduction paths, and remaining pre-Phase-3 gates.  
**Last Updated:** 2026-12-28  
**Current Status:** **Phase 2 Benchmark Evidence Recorded** *(PR #7 solver/OSRM/queue baseline merged `bc8b902`; PR #9 optional LLM evaluation merged `aea54f6`; isolated PostgreSQL/Valkey outbox recovery added on branch `phase-2/close-gates-and-cleanup`; **Phase 3 application coding remains gated on owner/legal sign-off in `planning/product-scope-and-plan.md` §10**).*

> **Relationship to Other Reference Docs:** [`research-reference.md`](research-reference.md) consolidates Phase 1 desk research (`research/`). [`planning-reference.md`](planning-reference.md) consolidates Phase 2 scope, architecture, contracts, and acceptance criteria (`planning/`). This file consolidates measured Phase 2 benchmark artifacts (`benchmarks/`) and replaces the standalone `benchmarks/README.md`. Where owner decisions or scope exclusions are concerned, [`planning/product-scope-and-plan.md`](../planning/product-scope-and-plan.md) governs.

---

## 1. Purpose & Evidence Boundary

All artifacts under [`benchmarks/`](../benchmarks/) are reproducible evaluation harnesses and recorded results. **No Phase 3 application code (`backend/` or `frontend/`) lives here.**

- **Synthetic workloads only:** All routing, matrix, queue, and LLM cases are deterministic synthetic fixtures; no real customer data is used or stored.
- **No commercial validation:** Benchmark numbers do **not** validate market demand, customer fit, willingness to pay, pricing, ROI, or production hosting SLOs.
- **Hardware disclosure:**
  - `phase-2/` routing/OSRM/queue baseline (`PR #7`): Ubuntu 22.04.1 WSL2 on `Intel Core i7-1165G7` (4C/8T), 16 GB host RAM (~7.6 GiB reported inside WSL2, no explicit `.wslconfig` memory cap). Differs from original planning target `i7-6810`.
  - `phase-2/queue/` recovery follow-up: Isolated `PostgreSQL 16.16` + `Valkey 7.2.14` over direct stdlib RESP2 TCP (`celery_tested: false`).
  - `phase-2-llm/` optional LLM evaluation (`PR #9`): Kaggle `T4 x2` (16 GB VRAM per GPU). **`T4 16 GB` results do not verify latency or fit on a 4 GB VRAM workstation GPU.**

---

## 2. Benchmarks Directory Structure & Git Hygiene Rules

`benchmarks/` is organized into two top-level suites with clean functional subfolders:

```text
benchmarks/
├── phase-2/
│   ├── README.md                  # Suite overview, environment & reproduction guide
│   ├── env/                       # Setup, lockfiles, OSRM image & service smoke checks
│   ├── matrix/                    # OSRM road-matrix benchmark, analysis, renderer & tests
│   ├── solvers/                   # OR-Tools / PyVRP / VROOM harness, verifier & summarizer
│   ├── queue/                     # Celery+Valkey integration & Postgres/Valkey outbox recovery
│   └── results/
│       ├── benchmark-results.md   # Consolidated PR #7 delivery summary
│       ├── matrix/                # road-matrix-report.md, matrix-results.json, matrix-comparison.json
│       ├── solvers/               # solver-report.md, summary CSV, cross-scores CSV, JSONL & manifests
│       └── queue/                 # queue-report.md, queue-results.json, queue-recovery-report.md/json
└── phase-2-llm/
    ├── benchmark-guide.md         # Complete LLM protocol, v3 results, provenance & Kaggle guide
    ├── eval-cases-heldout-r4.jsonl# 288 balanced EN/AR/EG/mixed synthetic cases
    ├── run-eval.py                # Prompt, schema validator, orp-score-v3 scorer & reporter
    ├── run-kaggle.py              # Kaggle input packager & orchestration
    ├── run-remote-benchmark.py    # Authenticated remote client with resume
    ├── remote_transport.py        # Bounded transport retry helper
    ├── kaggle/                    # Dual-T4 notebook, GPU pool & authenticated API proxy
    └── results/
        ├── eval-manifest.json     # Full provenance, hashes, runtime decision & gate status
        └── eval-results.jsonl.gz  # Compressed raw requests, responses & v3 scores (~1.42 MiB)
```

### Git Hygiene Rules (Enforced by `.gitignore`)

- **Keep committed artifacts compact & reproducible:** Scripts, lockfiles, small synthetic datasets, manifests, Markdown reports, and compressed raw archives (`eval-results.jsonl.gz`) stay in Git.
- **Keep out of Git (ignored):**
  - Map binaries & graphs: `*.osm.pbf`, `*.osrm*`
  - Model weights: `/benchmarks/phase-2-llm/**/models/`, `/benchmarks/phase-2-llm/**/*.gguf`
  - Uncompressed large outputs: `/benchmarks/phase-2-llm/results/eval-results.jsonl` *(superseded by `eval-results.jsonl.gz`)*
  - Logs & temporary files: `/benchmarks/**/*.log`, `/benchmarks/**/*.tmp`, `/benchmarks/phase-2-llm/results/*.tmp`
  - Ephemeral run directories & caches: `queue-*/`, `solver-runs/`, `matrix-runs/`, `local-run/`, `cloud-output/`, `tmp/`, `__pycache__/`, `*.py[cod]`
- **Line endings:** `.gitattributes` enforces `eol=lf` across `benchmarks/phase-2/**`.
- **Keep provenance intact:** Avoid renaming existing scripts or result files referenced by committed manifests, notebooks, or reproduction commands without updating every referencing file together.

---

## 3. Consolidated Findings Summary

### 3.1 Solver Comparison (`benchmarks/phase-2/results/solvers/solver-report.md`)

131 candidate solutions checked by independent `SolutionVerifier` (`0` objective differences; `TIMEOUT_WITH_CANDIDATE` not exercised by the 50 ms probe; 2.0 s wall-clock budget per solve; 2 repetitions):

| Solver | Version / Metadata* | Track A `S500` Hard-TW Score (lower = better) | Multi-Depot & Arbitrary Compatibility | Track B Soft TW + Total Route Span | Unreachable Arcs |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **OR-Tools** | `ortools==9.15.6755` (`Apache-2.0`) | `1,209,966` (`28` vehicles, `2,002 ms`) | Supported | **Supported** (all 3 policies) | `PARTIAL` (`1/1` verified) |
| **PyVRP OSS** | `pyvrp==0.14.1` (`MIT`) | **`1,039,558`** (`27` vehicles, `2,137 ms`) | Disjoint multi-depot split; arbitrary compatibility **`UNSUPPORTED`** | **`UNSUPPORTED`** | `UNSUPPORTED` in adapter |
| **VROOM** | `pyvroom==1.15.2` (`BSD-2-Clause`) | `1,109,238` (`26` vehicles, `2,059 ms`) | Supported via `skills` | **`UNSUPPORTED`** | `UNSUPPORTED` in adapter |

*\*Distribution-wide third-party license review remains open (`planning/product-scope-and-plan.md` §10 item 5).*

- **Key trade-offs (Track B `S500`, OR-Tools):** See [`planning/phase-2-decision-brief.md`](../planning/phase-2-decision-brief.md) §§2–3 for objective cross-scores (`distance`, `time`, `operating` proxy) and soft-window cap/rate sensitivity (`1,800` / `5,400` / `10,800 s`, rates `1` / `4` / `12`).
- **Verifier gate check:** `VROOM` dropped a mandatory order in `mandatory_infeasible` and was correctly rejected (`VERIFIER_FAILED`).

### 3.2 Road Matrix (`benchmarks/phase-2/results/matrix/road-matrix-report.md`)

Pinned extract `egypt-261220.osm.pbf` (`179,572,245` bytes, SHA-256 `4e1ed60d...`), `OSRM v26.11.0`, MLD, `car.lua`, 2 threads:

| Region | `.osrm*` Disk | Extract Peak RSS | Server RSS (default / `501`) | `S500` Batch (`121` req) | `S500` Full (`1` req) | Unreachable Cells (`501` loc) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| **Cairo clip** | `346.6 MB` | `853.6 MiB` *(clip `3.83 GiB`)* | `278 / 392 MiB` | `13,224 ms` | `2,676 ms` | `5,940` (`495 + 6` groups) |
| **Full Egypt** | `2.78 GB` | `6.12 GiB` | `1.96 / 2.08 GiB` | `14,750 ms` | `3,071 ms` | `5,940` (`495 + 6` groups) |

- Default `--max-table-size=100` rejects `101+` locations with HTTP 400 `TooBig`.
- Full vs. batched durations matched exactly; distance differences were `≤ 0.1 m`. Max snap distance was `749.3 m` with unlimited default snap radius.
- OSM data is © OpenStreetMap contributors under ODbL (`Produced Work` vs. `Derivative Database` legal review remains open before Phase 3 map/export persistence freeze).

### 3.3 Queue Integration & Outbox Recovery (`benchmarks/phase-2/results/queue/`)

1. **Base integration (`queue-report.md`, PR #7):** `celery==5.7.0`, `kombu==5.7.0`, `redis==8.2.1`, `Valkey 9.2.2`, `PostgreSQL 17.12` connected via `redis://` (`valkey://` raised `KeyError: 'No such transport: valkey'`). Normal enqueue, duplicate delivery, worker crash before/after commit, worker restart, and broker reconnect passed.
2. **Recovery follow-up (`queue-recovery-report.md`):** Isolated `PostgreSQL 16.16` + `Valkey 7.2.14` (direct stdlib RESP2 TCP, `celery_tested: false`) passed all 4 pending scenarios:
   - DB-commit-before-broker-publish durable `job_outbox` + reconciliation sweep (`run_id` / `idempotency_key`).
   - Atomic `QUEUED → VALIDATING` worker state guard + client replay + pre-claim and post-`COMPLETED` duplicate delivery with zero duplicate `plan_versions`, `approvals`, or `plan_kpis`.
   - Queued message survival across AOF-persistent Valkey restart (`LLEN == 1`).
   - Nonpersistent broker message loss (`LLEN == 0`) recovered by stale-`QUEUED` reconciliation sweep (`publish_attempts: 2`, `claim_attempts: 1`).
3. **Remaining pre-production check:** Re-run the recovery assertions inside the pinned `celery==5.7.0` / `kombu==5.7.0` / `redis==8.2.1` / `Valkey 9.2.2` stack with concurrent multi-worker race testing.

### 3.4 Optional LLM Evaluation (`benchmarks/phase-2-llm/benchmark-guide.md`)

13 `llama.cpp` (`llama-server`, commit `7b923e60af99239b876f33c192b736623ab573cf`) runs on Kaggle `T4 x2`, 288 balanced synthetic cases (`English`, `Arabic`, `Egyptian Arabic`, `Mixed Arabic/English` × `COLUMN_MAPPING`, `CONSTRAINT_DRAFT`, `RESULT_NARRATIVE`), rescored under tightened **`orp-score-v3`** (exact type-aware constraint parameter matching, non-empty verbatim quote association, and bound `assigned_count`/`unassigned_count` narrative grounding):

- **Automated gate result:** **No model passed** (`0` critical flags, valid non-truncated schema, and `≥ 0.90` per `GATE_METRICS` required).
- **Leading candidates (discussion scores only):**
  - `Qwen3.5 4B *` *(relaxed size)*: **`33.1/100`** (`187/288` critical flags; Apache-2.0 source evidence recorded; legal sign-off pending).
  - `Granite 4.2 3B` *(best in original `1–3B` range)*: **`9.4/100`** (`261/288` critical flags).
- **Runtime decision (`2026-12-28`):** Standardize Phase 2 LLM benchmarking on `llama.cpp` and skip separate `Ollama` comparison for this round (`--runtime ollama` remains available in `run-eval.py`).
- **Disabled-LLM baseline:** `HARNESS_CONTRACT_ONLY` (no call made, input hash unchanged); Phase 3 application-level fallback verification remains pending.
- **Stage 1 implication:** Core platform workflows launch **100% LLM-independent** (manual mapping/entry fallback); LLM improvement continues separately if desired.
- **Archive integrity (`eval-manifest.json`):** `eval-results.jsonl.gz` — `1,492,993` bytes (`SHA-256: 252dc272a7a06d57919c57c8266f47792970ed7543f600031e2501274e84896d`); uncompressed `47,838,948` bytes (`SHA-256: 3192fae116fa749151ae75ca793cc4ea8fc8004824db9ead1eb1249315ef4952`).

---

## 4. Quick Verification & Reproduction Commands

```bash
# Offline unit checks (no services required)
python3 benchmarks/phase-2/matrix/test-matrix-harness.py
python3 benchmarks/phase-2/solvers/test-solver-verifier.py
python3 benchmarks/phase-2-llm/run-eval.py --self-check
python3 benchmarks/phase-2-llm/run-eval.py --validate-dataset --dataset benchmarks/phase-2-llm/eval-cases-heldout-r4.jsonl
python3 benchmarks/phase-2-llm/run-eval.py --report-only \
  --results benchmarks/phase-2-llm/results/eval-results.jsonl.gz \
  --manifest benchmarks/phase-2-llm/results/eval-manifest.json \
  --report /tmp/orp-llm-report.md

# Isolated PostgreSQL + Valkey outbox recovery check (stdlib only)
python3 benchmarks/phase-2/queue/queue-recovery-benchmark.py --output /tmp/queue-recovery-results.json
```

Full environment setup (`env/setup-python.sh`, `env/verify.sh`), OSRM preparation (`matrix/prepare-matrices.sh`), solver runs (`solvers/run-solvers.py`), and Kaggle execution (`run-kaggle.py`) are documented in [`benchmarks/phase-2/README.md`](../benchmarks/phase-2/README.md) and [`benchmarks/phase-2-llm/benchmark-guide.md`](../benchmarks/phase-2-llm/benchmark-guide.md).

---

## 5. Benchmark Source Map

Consult only the specific artifact(s) needed for your task:

| Focus Area | Location | What It Contains |
| :--- | :--- | :--- |
| Owner §10 decision brief | [`planning/phase-2-decision-brief.md`](../planning/phase-2-decision-brief.md) | Consolidated PR #7 / PR #9 tables mapped directly to §10 sign-off items. |
| Phase 2 suite overview & env | [`benchmarks/phase-2/README.md`](../benchmarks/phase-2/README.md) · [`env/`](../benchmarks/phase-2/env/) | Hardware/software versions, lockfiles, OSRM image & map provenance, smoke checks. |
| Road matrix results & code | [`results/matrix/road-matrix-report.md`](../benchmarks/phase-2/results/matrix/road-matrix-report.md) · [`matrix/`](../benchmarks/phase-2/matrix/) | Cairo vs. Egypt preprocessing/latency/RSS, batch vs. full, unreachable/asymmetry stats. |
| Solver results & verifier | [`results/solvers/solver-report.md`](../benchmarks/phase-2/results/solvers/solver-report.md) · [`solvers/`](../benchmarks/phase-2/solvers/) | Track A/B tables, edge cases, cross-scores CSV, soft-window sensitivity, verifier tests. |
| Queue & recovery evidence | [`results/queue/queue-report.md`](../benchmarks/phase-2/results/queue/queue-report.md) · [`queue-recovery-report.md`](../benchmarks/phase-2/results/queue/queue-recovery-report.md) · [`queue/`](../benchmarks/phase-2/queue/) | Celery/Valkey `redis://` check plus outbox, atomic guard & restart/loss recovery. |
| Optional LLM evaluation | [`benchmarks/phase-2-llm/benchmark-guide.md`](../benchmarks/phase-2-llm/benchmark-guide.md) · [`eval-manifest.json`](../benchmarks/phase-2-llm/results/eval-manifest.json) | 288-case EN/AR/EG/mixed dataset, `orp-score-v3` tables, Kaggle dual-T4 scripts, license evidence. |
| Stage 2 `ExecutionEvent` draft | [`planning/execution-event-policy.md`](../planning/execution-event-policy.md) | Draft transition matrix, roles, compensating-reversal rules (pre-Stage-2 gate). |
