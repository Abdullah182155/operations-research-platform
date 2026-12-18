# ORP Phase 2 — Benchmarks, Verification, and Acceptance

**Status:** Evaluation plan; no benchmark has been executed and no performance result is claimed.

**Date:** 2026-12-15

## 1. Purpose

Specify how ORP will evaluate mathematical correctness, solution quality, runtime/resource use, resilience, AI safety, and end-to-end operation before accepting the full platform. Benchmark sizes are a test envelope, not customer demand or validated commercial scale. Do not set arbitrary latency targets before collecting a baseline.

## 2. Test environment and reproducibility record

Initial target: Windows + WSL2/Linux containers, 16 GB host RAM, Intel Core i7-6810, 4 GB VRAM, 50–100 GB available disk. Note: WSL2 defaults to ~50% of Windows host RAM (~7.7 GiB observable in WSL2) unless configured via `.wslconfig`, and Docker may need to be installed/enabled or replaced with native WSL2 services (`postgresql`, `valkey`/`redis-server`, `osrm-backend`). Run Celery in Linux and start with one heavy worker. Record machine/OS/container details, WSL2 RAM cap, worker concurrency, versions, commit/build ID, solver parameters, map extract date/region/profile, OSRM flags (including table-size/batching configuration), matrix hash, scenario snapshot hash, and whether the browser/IDE/other model was active.

Keep synthetic benchmark data deterministic and versioned. No real customer data is available or assumed. Any future customer data must be anonymized and authorized before benchmark use.

## 3. Solver comparison protocol

Compare OR-Tools, PyVRP, and VROOM behind equivalent adapters against the same canonical problem instances across two explicit benchmark tracks:
- **Track A (Shared Open-Source Hard-TW Parity):** Benchmark `OR-Tools`, open-source `PyVRP` (MIT), and `VROOM` (`BSD-2-Clause`) on shared Hard-TW instances using identical directed matrices, active capacities, and optional-order penalties. *Important feature-parity limits:* open-source `PyVRP` supports multi-depot and multi-dimensional capacities, **but arbitrary vehicle-client compatibility constraints are a PyVRP Enterprise feature** (so arbitrary vehicle-order restrictions—or enforcing fixed source depot per order when depot fleets overlap—cannot be expressed natively in `PyVRP OSS` without per-depot splitting when depot fleets are strictly disjoint; unsupported multi-depot/compatibility constraints must be logged explicitly rather than silently altered); `VROOM` expresses compatibility/fixed-depot binding via `skills` and measures driving time (`max_travel_time`) rather than total route span (`drive + wait + service`), which must be noted transparently.
- **Track B (Full Stage 1 Feature Parity):** Evaluate full Stage 1 constraints including **soft time windows with lateness penalties** (`lateness_seconds * lateness_penalty_rate`), **total route duration (`drive + wait + service`)**, arbitrary vehicle-order compatibility, and fixed-depot multi-depot runs. *Audit note:* open-source core `PyVRP` lacks native penalized soft time windows (open upstream issue #631), and `VROOM`'s optimization mode enforces hard time windows only (`-c` custom plan mode evaluates soft/violated constraints only on a fixed pre-supplied route order, not free route optimization)—so unsupported features must be documented explicitly rather than weakening OR-Tools' benchmark cases.

### Instance sizes

| Case | Orders | Vehicles | Purpose |
|---|---:|---:|---|
| S10 | 10 | 2 | Smoke-scale model and route replay. |
| S50 | 50 | 5 | Small dispatch case. |
| S100 | 100 | 10 | Mid-size baseline. |
| S250 | 250 | 25 | Resource/solution-quality growth. |
| S500 | 500 | 50 | Upper initial engineering envelope and matrix scale. |

Add vehicle/order count combinations within 2–50 vehicles where appropriate; these sizes make no market or customer-volume claim.

### Scenario families

- Feasible baseline with heterogeneous capacities, shifts, service time, and hard/soft windows.
- Multi-depot run where each order has a fixed depot and routes start/end consistently.
- Weight-only, volume-only, and simultaneous active dimensions.
- Optional orders with one oversized item, aggregate deficit, and tight windows; verify every order is assigned or has an explicit reason.
- Hard infeasibility, soft-window lateness, no-compatible-vehicle and unreachable-from-depot cases.
- Zero-demand/co-located stops and directed/asymmetric matrix values to test subtour/route integrity assumptions.
- Matrix unreachable/error cells and malformed input; verify explicit failure with no silent fallback.
- Time-limit with verified candidate and time-limit without candidate.
- Compare candidate objective policies across configured operating cost, distance/time proxies, fleet size, and unassigned-order trade-offs. Do not assume served-count-first or lexicographic priority; do not require per-order priorities.
- **Celery + Valkey Queue Integration & Retry Benchmark:** Using the pinned `celery`, `kombu`, `redis-py`, and `valkey` versions and the verified broker scheme (`redis://` via `redis-py` unless upstream `valkey://` is verified), execute live queue enqueue, single heavy worker execution, broker/worker restart, duplicate message delivery, and idempotency checks against PostgreSQL before Phase 3 authorization.
- **DB-Commit vs. Broker-Publish Recovery Case (planned before Phase 3 authorization):** Persist a `PlanningRun` (`status = QUEUED`) and its durable outbox/reconciliation record (`broker_enqueued_at = NULL` or transactional `job_outbox` row per [`planning/architecture.md`](architecture.md#7-failure-and-state-boundaries) §7) in PostgreSQL, then simulate broker publication failure or publisher crash before successful acknowledgement. Verify that the outbox publisher or reconciliation process retries with the same `run_id` and `idempotency_key` until the job is eventually delivered. Simulate duplicate publication/delivery and verify there is no duplicate `PlanningRun`, `PlanVersion`, approval, result, or KPI effect. *(Planned acceptance requirement only—do not execute now or set arbitrary recovery-time thresholds before baseline measurement.)*
- Scenario retry, worker restart, duplicate queue delivery, and event/API idempotency cases.

### Measurements

- Candidate status and whether global optimality is actually proven.
- Independent verifier pass/fail and exact violation code; objective recomputation difference.
- Served/unassigned counts, reason codes, total directed distance/time, number of vehicles, route duration, lateness and configured monetary/proxy objective components.
- Solve and total pipeline wall time, stage timing, peak process/system RAM, CPU, disk used by matrix data, worker queue wait, and OSRM matrix latency.
- Repeated run variability. Preserve raw run metadata; do not promise identical wall-clock metaheuristic outcomes across machines.

Report quality and runtime trade-offs by instance, constraint family, and objective policy. The owner selects an objective policy after reviewing these trade-offs. Solver winner is a documented decision after results, license/package audit, and correctness pass. Do not select based only on one aggregate runtime or an unverified objective value.

What-if scenario comparison is owner-confirmed in Stage 1; include paired-scenario measurements using controlled changes to fleet availability, service durations, and order count, verifying original snapshots remain immutable.

## 4. Road matrix evaluation

- Use a scoped Cairo-area OpenStreetMap extract and local OSRM candidate (noting Geofabrik's public `egypt-latest.osm.pbf` snapshot was ~171 MB on 2026-12-18 and daily snapshot sizes vary; record exact downloaded filename, byte size, and date, and clip Cairo with `osmium` if testing a city-only extract vs. full Egypt). Record extract timestamp, source, profile, OSRM version, preprocessing command/configuration, storage footprint, peak RAM, preprocessing duration, query latency, and coverage/unreachable pairs.
- Exercise 10, 50, 100, 250, and 500 stops. Because `osrm-routed` defaults to `--max-table-size=100` **locations** per `/table` request ($100 \times 100 = 10{,}000$ cells max by default), 500 delivery stops + 1 depot = **501 locations** (`251,001` directed matrix cells; or `250,000` if 500 includes the depot), exceeding the default limit and requiring explicit `--max-table-size` tuning or deterministic sub-matrix batching and merge verification.
- Check matrix dimensions, diagonal, finite/nonnegative values, directional asymmetry, missing pairs, and units. Hash the final matrix and bind it to the planning snapshot.
- Haversine/circuity is only a deterministic test/demo provider and must be labelled approximate; it is not acceptance evidence for commercial road ETA.
- Compare matrix outputs against a small hand-inspected route sample for gross data/profile errors; this is not a traffic accuracy claim.
- Complete OSM attribution and ODbL review (`Produced Work` vs. `Derivative Database` classification for stored/exported routes and matrices) before Phase 3 map/export persistence design freeze, and re-verify prior to commercial distribution.

## 5. Independent mathematical verification suite

The verifier runs outside solver libraries and receives canonical raw inputs plus candidate routes. Require automated and hand-constructed cases for:

1. Exact partition and uniqueness across selected, assigned, and unassigned orders.
2. Correct fixed depot, vehicle compatibility, and one trip per vehicle.
3. Cumulative weight and volume separately and together.
4. Directed travel time/distance, early waiting, service time, hard-window rejection, soft-window lateness accounting, shift bounds, return-to-depot, and max route duration.
5. Vehicle activation/fixed cost, selected cost basis, drop/served-order objective, soft-window and route-span terms where configured; compare against independently recomputed objective.
6. Timeout candidate status and “optimality not proven” disclosure.
7. Verifier mutation tests: deliberately inject duplicate stop, dropped mandatory order, wrong depot, over-capacity load, late hard-window arrival, max-duration overrun, objective mismatch, and malformed matrix; each must fail with a stable violation code and block approval.
8. Counterfactual insertion diagnostics are labelled local to the current route set and never described as proof that a global re-route cannot serve the order.

Solver “success” alone is never acceptance. Any verifier defect is a release blocker.

## 6. Import, security, and application acceptance

- CSV/XLSX with multiple sheets, changed columns, duplicate external references, unknown units/depot/location, malformed time window, bad coordinates, formula/encoding edge cases, empty rows, and large-but-in-envelope files.
- Confirm AI mapping is preview-only; manual mapping works; row states and source locations are correct; original and accepted values and reviewer/time are retained.
- Possible duplicate against open/in-progress order prompts review and shows old status/date; completed history is not automatically treated as duplicate; no auto-merge or silent correction.
- Cross-company access tests for list/read/create/update/import/run/approval/export/events/reports, including guessed IDs and tampered company fields; deny access consistently and leave no cross-tenant side effect.
- Role tests for Admin/Dispatcher and users with both roles; API-side authorization must match UI affordances.
- Approval cannot occur for failed/unrun verification or unresolved unassigned orders. Export cannot occur for unapproved, edited, or superseded version.
- API and worker failure cases: matrix service unavailable, Valkey duplicate delivery, worker crash/retry, database interruption, solver exception, verifier exception. Failures retain stage/reason and do not create duplicate approval/run artifacts.
- Keyboard/screen layout and core workflow checks in Arabic RTL and English LTR; verify dates/timezone displays and no mixed-direction corruption in IDs/numeric values.
- Event history preserves entered time and optional occurrence time; failed delivery requires reason; reports summarize recorded facts only.

## 7. AI evaluation (optional subsystem)

Use a fixed synthetic/anonymized evaluation set with Arabic, Egyptian Arabic, English, and mixed-language examples for column mapping and constraint extraction. Compare model/runtime candidates separately from model quality (Ollama vs. llama.cpp first, focusing on 1B–3B `Q4_K_M` quantized models with bounded context such as `2048–4096` tokens that fit within 4 GB VRAM without system-RAM spill; vLLM only if company server needs justify it). Include disabled-LLM baseline.

Measure schema validity, correct supported-constraint extraction, source-quote fidelity, ambiguity detection/questioning, invented/omitted constraints, review edit rate, factual grounding of explanations, latency, peak RAM/VRAM, and interference with concurrent optimization. Critical failures include invented constraint, omitted mandatory constraint, failure to ask about ambiguity, unsupported schema output, any mathematical assertion treated as verified, or any core workflow blocked when AI is unavailable. Review exact model license and commercial/internal deployment rights before adoption.

## 8. Integrated resource and reliability test

Benchmark components independently first, then integrated stack. On the 16 GB workstation, start one heavy Celery worker. Measure baseline OS/app/browser use, OSRM preprocessing, matrix query, solver, local LLM, and combined API/DB/Valkey/worker usage. Avoid simultaneous heavy jobs until isolated baseline is recorded; then deliberately test overlap to quantify contention and define admission/concurrency policy.

Exercise backup and restore for PostgreSQL snapshots/results/approval/events and required map/provider metadata. Demonstrate restoration into a clean environment and confirm a restored plan retains version, audit, and export provenance. Set production SLOs only after baseline measurement and deployment topology selection.

## 9. Full-platform end-to-end acceptance

At least one representative synthetic flow must demonstrate:

1. Admin configures company, roles, units, defaults, timezone, and import mapping.
2. Dispatcher imports mixed-quality data, reviews row-level findings, and manually corrects/accepts/excludes rows with traceable provenance.
3. Dispatcher creates a Stage 1 multi-depot plan using explicit hard/soft rules and sees actual job stages.
4. Solver produces candidate/partial/infeasible/timeout outcomes accurately; verifier independently checks every candidate; unassigned reasons and objective basis are transparent.
5. Dispatcher resolves every unassigned order, reviews map/table, compares a what-if scenario (owner-confirmed in Stage 1), and approves an exact verified version.
6. PDF/XLSX route handoff corresponds to the approved version.
7. Staff manually record delivery and failure events; history and planned-versus-actual/exception reports reflect recorded times/reasons without driver-fault inference.
8. Security/tenant, retry/idempotency, backup/restore, Arabic/English and offline-AI paths pass.

## 10. Acceptance gate summary

- **Correctness:** zero known verifier escapes in required suite; all returned candidates either pass or are explicitly blocked.
- **Transparency:** no silent drops/fallbacks; state dimensions and data errors remain distinct; all partial outcomes have order-level explanations and mandatory human resolution before approval.
- **Performance:** baseline is recorded on target hardware across the stated envelope; owner reviews measured trade-offs and sets a release threshold based on intended deployment.
- **Resource fit:** no uncontrolled memory exhaustion or corruption in declared single-worker setup; concurrency limits documented.
- **Security and audit:** cross-tenant and role tests pass; snapshots, approvals, and events trace to actor/version; retries do not duplicate business effects.
- **Operational readiness:** end-to-end workflow, export, execution history, backup/restore, language layouts, and no-AI path pass.
- **Commercial readiness boundary:** technical acceptance does not validate market demand, willingness to pay, or ROI. Outreach still requires owner release approval after full platform completion.
