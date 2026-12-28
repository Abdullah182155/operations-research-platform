# ORP Phase 2 — Owner Decision Brief (§10 Gate Review)

**Status:** Draft decision brief for owner sign-off (consolidates verified Phase 2 benchmark evidence; **no unapproved decision is treated as finalized**).  
**Date:** 2026-12-28  
**Sources:**
- Solver, OSRM, and base queue benchmarks (`PR #7`, merged `bc8b902`): [`benchmarks/phase-2/results/benchmark-results.md`](../benchmarks/phase-2/results/benchmark-results.md), [`solver-report.md`](../benchmarks/phase-2/results/solvers/solver-report.md), [`road-matrix-report.md`](../benchmarks/phase-2/results/matrix/road-matrix-report.md), [`policy-cross-scores.csv`](../benchmarks/phase-2/results/solvers/policy-cross-scores.csv), [`queue-report.md`](../benchmarks/phase-2/results/queue/queue-report.md)
- Queue recovery benchmark (`this branch`): [`benchmarks/phase-2/results/queue/queue-recovery-report.md`](../benchmarks/phase-2/results/queue/queue-recovery-report.md)
- Optional LLM evaluation (`PR #9`, merged `aea54f6`, `orp-score-v3`): [`benchmarks/phase-2-llm/benchmark-guide.md`](../benchmarks/phase-2-llm/benchmark-guide.md), [`eval-manifest.json`](../benchmarks/phase-2-llm/results/eval-manifest.json)
- Consolidated benchmark reference: [`docs/benchmark-reference.md`](../docs/benchmark-reference.md)
- Open gates reference: [`planning/product-scope-and-plan.md`](product-scope-and-plan.md#10-open-ownerresearch-decisions-before-phase-3-or-outreach) §10

> **Evidence boundary:** All benchmarks use deterministic synthetic workloads on single workstations (`i7-1165G7` with no explicit WSL2 RAM cap for PR #7; `Kaggle T4 x2` for PR #9). None of these results validate market demand, customer fit, willingness to pay, commercial ROI, or production hosting SLOs.

---

## 1. Solver Comparison Summary (Track A & Track B, 2.0 s budget)

*Source: [`benchmarks/phase-2/results/solvers/solver-report.md`](../benchmarks/phase-2/results/solvers/solver-report.md) (131 candidates checked by independent verifier, 0 objective differences; `TIMEOUT_WITH_CANDIDATE` not exercised by the 50 ms probe).*

| Solver | Package / License Metadata* | Track A: Hard-TW Baseline `S500` (lower = better) | Multi-Depot & Arbitrary Compatibility | Track B: Soft TW + Total Route Span (`drive+wait+service`) | Unreachable Arcs | Key Limitation Observed |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **OR-Tools** | `ortools==9.15.6755` (`Apache-2.0`) | `1,209,966` (`28` vehicles, `2,002 ms`, `102.8 MiB`) | Supported (`multi_depot` + `compatibility`) | **Supported** (all 3 policies tested) | `PARTIAL` (`1/1` verified) | Highest baseline `S500` distance score in 2 s budget. |
| **PyVRP OSS** | `pyvrp==0.14.1` (`MIT`) | **`1,039,558`** (`27` vehicles, `2,137 ms`, `98.5 MiB`) | `multi_depot` via disjoint split; **arbitrary compatibility `UNSUPPORTED`** | **`UNSUPPORTED`** (no native penalized soft TW) | `UNSUPPORTED` in adapter | Cannot express full Stage 1 constraints natively in OSS core. |
| **VROOM** | `pyvroom==1.15.2` (`BSD-2-Clause`) | `1,109,238` (`26` vehicles, `2,059 ms`, `114.4 MiB`) | Supported via `skills` | **`UNSUPPORTED`** (hard TW only in optimization mode) | `UNSUPPORTED` in adapter | Native optimization lacks exact drop-penalty parity; returned `MANDATORY_UNASSIGNED` (`VERIFIER_FAILED` caught by verifier). |

*\*Distribution-wide third-party dependency and license review remains open (§10 item 5).*

**Decision prompt for owner:** Approve primary `SolverAdapter` candidate (e.g., `OR-Tools` as the only tested OSS candidate covering full Stage 1 constraints natively, keeping `SolverAdapter` decoupled so `PyVRP` / `VROOM` remain optional future hard-TW adapters if ever justified).

---

## 2. Objective Policy Cross-Score Comparison (`S500`, Full Track B, OR-Tools)

*Source: [`benchmarks/phase-2/results/solvers/solver-report.md`](../benchmarks/phase-2/results/solvers/solver-report.md) & [`policy-cross-scores.csv`](../benchmarks/phase-2/results/solvers/policy-cross-scores.csv) (2-run medians on synthetic integer scales; **not** real monetary costs or savings).*

| Optimized For | Distance (m) | Driving (s) | Vehicles | Unassigned | Soft Late (s) | Distance Score | Time Score | Operating Proxy Score |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Distance** (`1/m`, fixed `1,500`, drop `50,000`, late `4/s`) | **`1,843,161`** | **`166,556`** | `32` (`32–33`) | `0` | `549,459` | `4,089,747` | `2,383,892` | `6,465,078` |
| **Time** (`1/s`, fixed `600`, drop `30,000`, late `4/s`) | `1,952,415` | `167,068` | `32` (`31–34`) | `0` | `571,806` | `4,288,387` | `2,473,790` | `6,774,506` |
| **Operating Proxy** (`2/m + 3/s`, fixed `2,500`, drop `90,000`, late `4/s`) | `1,866,560` | `167,662` | `33` | `0` | **`486,539`** | **`3,862,216`** | **`2,133,618`** | **`6,264,762`** |

**Observation (synthetic instance only):** On this 500-stop full-constraint case, `Operating Proxy` reduced total lateness (`-11.5%` vs. `distance`) at `+1.3%` distance and `+0–1` vehicle, and scored lowest across all three evaluation columns because lateness (`4/s`) dominated the scale. Do **not** treat synthetic weights as business defaults—owner must explicitly pick the policy structure and proxy labels.

---

## 3. Soft Time-Window Sensitivity Summary (`S500`, OR-Tools, Common Rate 4)

*Source: [`benchmarks/phase-2/results/solvers/solver-report.md`](../benchmarks/phase-2/results/solvers/solver-report.md) (one-factor-at-a-time around `cap=10,800 s`, `rate=4`).*

| `max_allowed_lateness_seconds` | `lateness_penalty_rate` | `S50` Outcome (Served) | `S500` Served | `S500` Late (s) | `S500` Vehicles | `S500` Common Score |
| ---: | ---: | :--- | ---: | ---: | ---: | ---: |
| `1,800` (30 min) | `4` | `PARTIAL` (`47/50`) | `500` | **`107,659`** | `37` | **`2,812,308`** |
| `5,400` (90 min) | `4` | `FEASIBLE` (`50/50`) | `500` | `346,515` | `32` | `3,479,105` |
| `10,800` (180 min) | `4` | `FEASIBLE` (`50/50`) | `500` | `549,459` | `32` (`32–33`) | `4,089,747` |
| `10,800` (180 min) | `1` | `FEASIBLE` (`50/50`) | `500` | `563,558` | `31` | `4,129,536` |
| `10,800` (180 min) | `12` | `PARTIAL` (`48/50`) | `500` | `547,658` | `35` | `4,119,965` |

**Observation:** Tighter caps (`1,800 s`) cut lateness dramatically on `S500` (`549k → 108k s`) at the cost of more vehicles (`32 → 37`) and partial drops on tighter `S50` windows (`47/50`). `5,400 s` kept `50/50` served on `S50` while cutting `S500` lateness by ~37%. Owner must choose explicit company-configurable defaults (plus confirm whether `uncapped_lateness: true` is allowed only via explicit opt-in).

---

## 4. OSRM Matrix Configuration Summary (`OSRM v26.11.0`, MLD, `car.lua`)

*Source: [`benchmarks/phase-2/results/matrix/road-matrix-report.md`](../benchmarks/phase-2/results/matrix/road-matrix-report.md) (pinned `egypt-261220.osm.pbf`, `179,572,245` bytes, SHA-256 `4e1ed60d...`).*

| Extract | Disk (`.osrm*`) | Extract Peak RSS | Server Peak RSS (default / `501`) | `S500` (`501` loc) Batch `121` reqs | `S500` (`501` loc) Full `1` req | Unreachable Cells (`501` loc) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| **Cairo clip** | **`346.6 MB`** | **`853.6 MiB`** *(clip step `3.83 GiB`)* | **`278 MiB` / `392 MiB`** | `13,224 ms` | **`2,676 ms`** | `5,940` (`495 + 6` groups) |
| **Full Egypt** | `2.78 GB` | `6.12 GiB` | `1.96 GiB` / `2.08 GiB` | `14,750 ms` | `3,071 ms` | `5,940` (`495 + 6` groups) |

- Full durations matched batched durations exactly; distance cells differed by at most `0.1 m` (`≤ 23` cells on `501` locations).
- Default `--max-table-size=100` rejects `≥ 101` locations with HTTP 400 `TooBig`.
- **Decision prompt:** Select regional extract (`Cairo` clip vs. `Egypt` full), `--max-table-size` override vs. deterministic batching above `100` locations, distance rounding/canonical matrix hash policy, and max snap-radius warning threshold (`749.3 m` max observed with unlimited snap radius).

---

## 5. §10 Gate Status Tracker (Pre-Phase-3 Checklist)

| §10 Item | Status | Summary / Action Needed |
| :--- | :--- | :--- |
| **1. Stage scope** | Confirmed (`2026-12-18`) | Stage 1 includes multi-depot (fixed source depot), Hard+Soft TW (`window_type`), and What-if scenarios. Stage 3 deferred; Stage 1+2 = pre-outreach scope. |
| **2. Objective policy & Soft-TW defaults** | **OPEN — Owner sign-off** | Pick default objective policy structure (cost vs. proxy basis + drop penalty) and Soft-TW defaults (`max_allowed_lateness_seconds`, `lateness_penalty_rate`) using §§2–3 above. |
| **3. Hosting & account recovery** | Partially confirmed | Supports both shared multi-tenant & per-company installs; `COMPANY_ADMIN` handles account recovery without paid email. Final hosting topology chosen at deployment. |
| **4. Retention & DST** | Partially confirmed | Company-configurable retention (no auto-delete default); ambiguous/non-existent DST → `NEEDS_REVIEW`. Legal retention durations remain pre-production. |
| **5. OSM ODbL & license review** | **OPEN — Legal/License review** | Classify persisted/exported matrices & routes (`Produced Work` vs. `Derivative Database`) and check third-party notices before Phase 3 map/export persistence freeze & commercial distribution. ORP license provisionally `Proprietary — All Rights Reserved`. |
| **6a. Solver & OSRM config** | **OPEN — Owner sign-off** | Confirm solver (`OR-Tools` candidate, §1) and OSRM extract/table-size/rounding/snap policy (§4). |
| **6b. Queue (`Celery` + `Valkey` + `redis-py`)** | **Partially verified** | Base Celery `5.7.0` / Kombu `5.7.0` / `redis-py 8.2.1` / Valkey `9.2.2` passed over `redis://` (PR #7); **3 recovery scenarios verified on PostgreSQL 16.16 + Valkey 7.2.14 via stdlib RESP transport** (see [`queue-recovery-report.md`](../benchmarks/phase-2/results/queue/queue-recovery-report.md)). Re-run recovery tests over pinned Celery/Kombu/`redis-py`/Valkey before production freeze. |
| **6c. Optional LLM (`LLMProvider`)** | **Benchmarked — Not Ready for Gate** | 13 `llama.cpp` runs scored under `orp-score-v3` (PR #9): **no model passed the automated gate** (`Qwen3.5 4B`: `33.1/100`, `187/288` critical; `Granite 4.2 3B`: `9.4/100`). Owner standardized benchmarking on `llama.cpp` (`2026-12-28`). **Stage 1 core launches with `disabled-LLM` / manual fallback**; LLM improvement proceeds as a separate optional track. |
| **7. Static ETA policy** | Confirmed (`2026-12-18`) | Static OSRM travel-time profile + configurable buffer, always labelled `estimated`; live traffic excluded. |
| **8. Stage 2 `ExecutionEvent` policy** | **DRAFTED — Pending Owner sign-off** | Draft policy prepared in [`planning/execution-event-policy.md`](execution-event-policy.md) (required before Stage 2 coding). |
