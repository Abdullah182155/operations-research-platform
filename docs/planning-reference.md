# ORP Planning Reference

**Document Purpose:** Default consolidated Phase 2 (Planning & Architecture) baseline for Operations Research Platform (ORP), summarizing scope, architecture, data/API contracts, benchmark/acceptance criteria, and open gates ahead of Phase 3 implementation.  
**Last Updated:** 2026-12-18  
**Current Phase:** **Phase 2 — Planning & Architecture** *(Baseline documented in [`planning/`](../planning/); owner sign-off on §7 open gates and local benchmarks remain pending before Phase 3 implementation).*

> **Relationship to Phase 1 Docs:** [`research-reference.md`](research-reference.md) and [`research/`](../research/) remain the Phase 1 desk-research baseline. Where the Phase 2 package ([`planning/product-scope-and-plan.md`](../planning/product-scope-and-plan.md)) introduces tighter owner-directed scope constraints or exclusions (e.g., staff-entered execution only, no driver/customer UI, no media POD, no named connectors or second OR domain in this release), **the Phase 2 baseline governs**.

---

## 1. Product Definition, Scope & Boundaries

ORP is a **staff-facing, tenant-aware logistics planning and dispatch operations web platform** supporting **Arabic and English (RTL and LTR)**.

### Recorded User Direction & Evidence Boundary
- **Staged Full-Platform Build Sequence:** Stages 1–3 define **engineering build order only**. All in-scope stages must be integrated and accepted before considering customer outreach; **completing Stage 1 alone does not authorize outreach**.
- **Build-Full-Platform-First:** No customer interviews or commercial outreach before completing the agreed platform scope and passing acceptance gates (`planning/product-scope-and-plan.md` §9).
- **Evidence Boundary:** Phase 1 desk research and Phase 2 planning envelopes do **not** validate market demand, customer fit, willingness to pay, pricing, or ROI. No benchmarks have been executed yet.

### Explicit Release Exclusions (Unless Separately Researched & Approved)
- **No driver or customer product surface:** No native driver mobile app, driver-facing web/mobile UI, driver GPS feed, driver messaging/voice, customer tracking portal, or customer notifications.
- **No live traffic / dynamic real-time dispatch:** ETAs use approved static matrices, recorded progress, and configured buffers (always labelled `estimated`).
- **No media POD capture:** No signature/photo uploads (staff manually record delivery/handover status and notes).
- **No unresearched routing variants or inventory:** No pickup-and-delivery, returns/reverse logistics, split deliveries, multi-trip/reload, driver breaks, or inventory management.
- **No named ERP/TMS/e-commerce connectors or second OR domain** (e.g., workforce scheduling, facility allocation) in this release; architectural seams remain non-committal.

---

## 2. Consolidated Staged Scope & Operating Rules

### Roles & Screen Areas
- **Roles:** `COMPANY_ADMIN` (users, roles, company config, units/dimensions, timezone, defaults, import mappings) and `DISPATCHER` (orders/customers/locations/fleet/depots, imports, planning runs/versions, diagnostics, unassigned resolution, approvals/exports, execution events, reports). A user may hold both roles; all checks are server-side and company-scoped.
- **Screen Areas:** Overview, Orders (import workflow, list/details, manual create/edit), Fleet & Depots (tabs), Planning (create, history, stages, map/table, version review, unassigned resolution, approval), Execution, Reports, and Company Settings.

### Stage Baseline (`Stage 1 → Stage 2 → Stage 3`)
1. **Stage 1 — Shared Foundations & Smart Dispatch / Route Optimization:**
   - Company-scoped auth/tenancy; RTL/LTR Arabic & English UI; distinct `Customer` and `Location` records; multi-depot planning runs with fixed source depot per order *(owner-confirmed in Stage 1)*.
   - Manual entry + CSV/XLSX import with row-level states (`READY`, `NEEDS_REVIEW`, `BLOCKED`), traceable provenance (`file/sheet/row/column`, raw vs. accepted values, actor/time), optional AI draft column mapping (manual mapping always available), deterministic duplicate review (`external_reference` or `(customer_id, delivery_location_id, requested_date)`) against open/in-progress orders (no auto-merge/reject), and validated `lat/lon` primary intake (no silent geocoding or correction).
   - Canonical capacity units (`kg`, `m³`) with company-active dimensions; company default service time + per-order override; vehicle regular hours + daily override; single trip per vehicle per run.
   - `CVRPTW` with heterogeneous fleet, vehicle compatibility, hard and soft time windows (explicit `window_type` required plus optional `max_allowed_lateness_seconds` and `lateness_penalty_rate`), maximum route duration (drive + wait + service), async planning jobs, independent 5-layer `SolutionVerifier`, deterministic/local unassigned explanations, optional local AI formulation/narration drafts, map/table version review, human approval gate, and exact-approved-version PDF/XLSX exports.
   - **What-if scenario comparison** *(owner-confirmed in Stage 1: cloned snapshot + rerun + side-by-side KPI comparison without mutating the original snapshot).*
2. **Stage 2 — Dispatch Execution & Monitoring:**
   - Dispatcher handoff of approved routes via external company channels.
   - Append-only staff-entered `ExecutionEvent` history (`OUT_FOR_DELIVERY`, `DELIVERED`, `FAILED_DELIVERY` with required reason, `DEFERRED`, `CANCELLED`), retaining `entered_at` and optional `occurred_at`.
   - Static-matrix estimated ETAs; planned-vs-recorded actual and exception-reason reports (no causal driver-fault inference); approval-gated exception replanning for remaining orders.
3. **Stage 3 — Broader Logistics Integration & OR Expansion:**
   - **Open for targeted research; zero features approved yet.** Generic versioned integration contracts, extended operational reports, and extra OR domains require separate research and owner approval.

---

## 3. Architecture & Technology Baseline

### Logical Architecture (Modular Monolith)
Keep a single modular monolith with strict internal boundaries (no microservices without measured need):
- **Web Client** (`React + TypeScript + Vite`, owner-approved 2026-12-18) → **API / Application Services** (`FastAPI` owner direction) → **Canonical Domain & `ProblemDefinition`** → **`MatrixProvider`** (`Local OSRM` candidate on Cairo-area/Egypt OSM extract) + **`SolverAdapter`** (`OR-Tools`, `PyVRP`, `VROOM` candidates) → **`SolutionVerifier`** (hard gate outside solver) → **`ExplanationBuilder`** → **Approval/Export** & **Execution/Reporting**.
- **Async Workers & Storage:** **PostgreSQL** (owner direction) is the authoritative system of truth for business data, immutable run snapshots, jobs, results, approvals, and events. **Celery + Valkey (`BSD-3-Clause`)** *(owner-approved 2026-12-18 over Redis 7.4–7.8 `RSALv2/SSPLv1` and Redis 8+ tri-license `RSALv2 / SSPLv1 / AGPLv3`)* act strictly as transient queue transport/coordination, starting with **one heavy Celery worker** on Linux/WSL2/container. Because upstream Kombu's Redis transport communicates via `redis-py` using `redis://` (while `valkey://` scheme support remains unverified upstream—see Kombu issue #2245), Phase 2 must pin compatible `celery`, `kombu`, `redis-py`, and `valkey` versions, verify the chosen broker scheme (`redis://` unless `valkey://` is verified), and pass a real enqueue/retry benchmark test.
- **Optional AI Subsystem:** `LLMProvider` adapter (`Ollama` vs. `llama.cpp` candidates, focusing on 1B–3B `Q4_K_M` quantized models with bounded context that fit 4 GB VRAM; disabled baseline must pass all workflows). Tracing via `OpenTelemetry` direction without logging raw customer names, addresses, row payloads, or full prompts by default.
- **Target Workstation Envelope:** Windows + WSL2/Linux containers, 16 GB host RAM (noting WSL2 defaults to ~50% host RAM / ~7.7 GiB unless `.wslconfig` adjusts it, and Docker may need setup vs. native WSL2 services), Intel Core i7-6810, 4 GB VRAM GPU, 50–100 GB disk. Do not run OSRM preprocessing, local LLM inference, and large solves concurrently until measured.

### Separate State Dimensions (Never Flatten)
1. **Job Processing:** `QUEUED`, `VALIDATING`, `MATRIX`, `SOLVING`, `VERIFYING`, `EXPLAINING`, `COMPLETED`, `FAILED`, `CANCELLED`.
2. **Solver Outcome:** `OPTIMAL` (only when solver proves optimality), `FEASIBLE`, `PARTIAL`, `INFEASIBLE`, `TIMEOUT_WITH_CANDIDATE`, `TIMEOUT_NO_CANDIDATE`, `INVALID`, `NO_SOLUTION`.
3. **Verification:** `PENDING`, `PASSED`, `FAILED`, `NOT_RUN` (failure is a reliability error, not user infeasibility).
4. **Approval:** `NOT_REQUIRED` (draft only), `PENDING_REVIEW`, `APPROVED`, `REJECTED`, `SUPERSEDED` (later edits supersede approval and block old exports).

---

## 4. Data, Unit & API Contract Highlights

- **Multi-Tenant Security Invariant:** Company scope is derived solely from authenticated server membership (`COMPANY_ADMIN` / `DISPATCHER`); client-supplied `company_id` is never trusted alone.
- **Canonical Units & Time:** `WGS84` decimal degrees (`lat/lon`), weight in `kg`, volume in `m³`, distance in `metres`, duration in `integer seconds` (shared rounding across solver and verifier), zoned local datetimes mapped to UTC + company IANA timezone (ambiguous/non-existent DST local times enter `NEEDS_REVIEW`), and minor currency units / clearly labelled proxy.
- **Core Envelopes (`planning/data-and-api-contracts.md`):**
  - *Soft Time Windows (`§4`):* Measured relative to service start (`start = max(arrive, earliest)` with `earliest <= latest`), yielding `lateness_seconds = max(0, arrive - latest)` (equivalently `max(0, start - latest)`), `lateness_penalty_rate` in canonical minor currency/proxy units per second late, and explicit `max_allowed_lateness_seconds` (`>= 0`, or explicit `null` with `uncapped_lateness: true`).
  - *Vehicle Overrides (`VehicleDailyOverride`):* Date-specific overrides inherit omitted/`null` fields from regular `Vehicle` settings, strictly replace any provided non-null field, treat `available=false` explicitly with no fallback, and freeze the resolved schedule in `RunSnapshot`.
  - *Mandatory vs. Optional Orders:* `Order.assignment_mode` (`MANDATORY` | `OPTIONAL`, default `OPTIONAL` when partial plans are allowed) distinguishes orders that must be served from optional orders that may be left in `unassigned_orders` with diagnostics.
  - *Persistence, Migrations & Queue Recovery:* Forward-only versioned PostgreSQL migrations (e.g., `Alembic` at Phase 3 setup) + `schema_version`-tagged snapshots; DB-commit-before-broker-publish gaps are recovered via a durable outbox / reconciliation sweep + atomic worker state guards with zero duplicate effects.
  - *What-If Scenarios (`POST /planning-runs/{id}/versions/{version}/scenarios`):* Requires `Idempotency-Key`, `scenario_label`, `parent_plan_version_id`, and allowed override payload; returns new child `PlanningRun`/`run_id` linked to parent lineage without mutating the parent snapshot.
  - *Contract Invariants:* All **9 invariants** (`§9`), including #1 (no unassigned `MANDATORY` order; every unassigned `OPTIONAL` order explicitly reported), #8 (idempotent retries + broker-publication recovery), and #9 (forbidding AI drafts from mutating inputs/outputs or bypassing `SolutionVerifier` or human approval).
- **API Resource Groups (`/api/v1`):** `/me`, `/companies/current`, `/orders`, `/customers`, `/locations`, `/imports`, `/vehicles`, `/depots`, `/planning-runs`, `/plan-versions/{id}/exports/{format}`, `/plan-versions/{id}/execution-events`, `/reports/*`, `/company/*` (with `Idempotency-Key` on run creation and event submission).

---

## 5. Benchmarks, Verification & Acceptance Plan

*All items below come from [`planning/benchmark-and-acceptance.md`](../planning/benchmark-and-acceptance.md); **no benchmarks have been executed yet**.*

1. **Solver Comparison (Two Benchmark Tracks):**
   - **Track A (Shared Open-Source Baseline — Hard-TW Parity):** Benchmark `OR-Tools`, open-source `PyVRP` (MIT), and `VROOM` (`BSD-2-Clause`) on shared Hard-TW instances (`S10`–`S500` stops; `2–50` vehicles). *Important parity notes:* open-source `PyVRP` supports multi-depot and multi-dimensional loads, **but arbitrary vehicle-client compatibility constraints are an Enterprise feature** (so arbitrary vehicle-order restrictions—or enforcing fixed source depot per order across overlapping depot fleets—cannot be assumed natively in `PyVRP OSS` without per-depot splitting when fleets are disjoint, and must be marked unsupported where inapplicable); `VROOM` uses `skills` for compatibility/depot binding and its `max_travel_time` measures driving time only rather than total route span.
   - **Track B (Full Stage 1 Feature Parity):** Test `Soft Time Windows` (penalized lateness) and `drive + wait + service` max route duration alongside arbitrary vehicle compatibility and fixed-depot multi-depot runs. *Audit note:* open-source core `PyVRP` does not support penalized soft time windows (open upstream issue #631), and `VROOM`'s optimization mode enforces hard time windows (`-c` custom plan mode only evaluates violations on a fixed pre-supplied sequence, not free route optimization)—making `OR-Tools` (`Apache-2.0`) the primary candidate supporting full Stage 1 constraints natively.
2. **Road Matrix Evaluation & Queue Integration Test:**
   - Test scoped Cairo-area OSM extract (clipped via `osmium` from Geofabrik `egypt-latest.osm.pbf`, snapshot `~171 MB` observed 2026-12-18; record exact download byte size and date) or full Egypt extract with local OSRM across `10–500` locations (`500` stops + 1 depot = `501` locations / `251,001` cells, exceeding OSRM's default `--max-table-size=100` **locations** per request and requiring override or deterministic sub-matrix batching). `Haversine` is restricted to deterministic tests/demos.
   - Execute a real **Celery + Valkey + `redis-py` integration & retry test** using the pinned versions and broker scheme (`redis://` unless `valkey://` is verified) to confirm queue delivery, worker restart, **DB-commit-before-broker-publish outbox/reconciliation recovery** (same `run_id`/`idempotency_key`), and duplicate-delivery checks with zero duplicate `PlanningRun`, `PlanVersion`, approval, result, or KPI effects before Phase 3 authorization.
3. **Independent Verifier Mutation Suite:** Inject deliberate violations (duplicate visit, dropped mandatory stop, wrong depot, overload, late hard window, max-duration overrun, objective mismatch, bad matrix); every mutation must fail with a stable code and block approval.
4. **Application, Security, AI & Resource Acceptance:** Cross-tenant access-denial tests, Arabic RTL / English LTR layout checks, idempotent Celery/Valkey crash/retry tests, synthetic Arabic/Egyptian-Arabic/English AI eval (+ disabled-AI path), single-worker RAM contention testing, PostgreSQL backup/restore drill, and full E2E synthetic walk-through (`§9`).

---

## 6. Inspection Notes: Consistency, Structure & Gaps Verified

Review of the Phase 2 package verified overall alignment across the 4 files in [`planning/`](../planning/) with the following concrete notes for future agents:

1. **Standardized Directory & Naming Structure:** All Phase 2 planning documents reside in top-level [`planning/`](../planning/) and consolidated references reside in [`docs/`](../docs/) using consistent `lowercase-kebab-case.md` naming matching [`research/`](../research/).
2. **External Scoping Reference Resolved:** Earlier drafts referenced an external `PrePlanOpreationResearch.txt` scratch file not committed in the repository; Phase 2 docs now state that owner scoping inputs are consolidated directly inside [`planning/product-scope-and-plan.md`](../planning/product-scope-and-plan.md).
3. **Stage 1 Scope Confirmation Resolved (2026-12-18):** Owner explicitly confirmed **Stage 1 multi-depot planning** (fixed source depot per order), **What-if scenario comparison**, and **both Hard and Soft time windows** (explicit `window_type` required per window). Remaining Stage 1/2/3 open gates stay listed in §7.
4. **Phase 1 vs. Phase 2 Reference Evolution:** [`research-reference.md`](research-reference.md) preserves Phase 1 research (where earlier wording mentioned open POD scope and Phase 1 research leaned toward served-count-first drop penalties). Always follow this stricter Phase 2 baseline (`planning/` and `docs/planning-reference.md`) for scope exclusions, stack direction, and open objective policy.
5. **Implementation Not Yet Authorized:** Even though the Phase 2 baseline is documented, **Phase 3 coding must wait** for explicit owner sign-off on the open decisions below (plus Stage 2 `ExecutionEvent` transition/reversal policy before Stage 2 coding) and execution of required Phase 2 benchmarks.

---

## 7. Open Decisions & Pre-Phase-3 / Pre-Outreach Gates

*(Consolidated from `planning/product-scope-and-plan.md` §9–§10 and `planning/architecture.md` §9)*

1. **Stage 3 & Pre-Outreach Scope:** *(Owner-confirmed 2026-12-18: Stage 1 multi-depot, What-if scenario comparison, and Hard + Soft time windows are in Stage 1; Stage 3 stays deferred for targeted research, so **Stage 1 + Stage 2** define the agreed pre-outreach release scope.)*
2. **Planning Objective, Soft-Window & Stage 2 Event Policies:** Benchmark trade-offs among operating cost, distance/time proxy, fleet size, and unassigned orders; owner selects one objective policy and soft-window defaults (`max_allowed_lateness_seconds`, `lateness_penalty_rate` units/defaults). Before Stage 2 implementation, finalize the **`ExecutionEvent` state-transition matrix, role permissions, and compensating-event reversal policy** (also tracked in `planning/product-scope-and-plan.md` §10 & `planning/architecture.md` §9).
3. **Technology Finalization & Benchmarks:** Benchmark and approve solver winner (accounting for `OR-Tools` vs. `PyVRP`/`VROOM` Hard-TW vs. Soft-TW/compatibility parity), local Cairo/Egypt OSRM extract configuration, pin exact **`Valkey` + `celery` + `kombu` + `redis-py` versions & scheme (`redis://` unless `valkey://` is verified)** and pass queue retry tests, and evaluate optional local LLM runtime/model (`Ollama` vs. `llama.cpp`, 1B–3B `Q4_K_M`, measuring VRAM/KV-cache vs. offload). *(Frontend toolchain `React + TypeScript + Vite` owner-approved 2026-12-18.)*
4. **Pre-Production Legal Retention Policy:** *(Owner-confirmed 2026-12-18: support both shared multi-tenant and per-company installs architecturally; `COMPANY_ADMIN` handles account recovery without paid email; retention is company-configurable with no auto-deletion by default; ambiguous/non-existent DST times enter `NEEDS_REVIEW`.)* Final legal retention/deletion durations remain open before production.
5. **ETA Policy:** *(Owner-confirmed 2026-12-18: documented static OSRM travel-time profile + configurable buffer, always labelled `estimated`; live traffic excluded.)*
6. **Legal & Licensing Review (Unified Timing):** Complete OSM data attribution and `ODbL` classification review (`Produced Work` vs. `Derivative Database` depending on stored/exported map/route artifacts) and third-party dependency checks **before Phase 3 map/export persistence design freeze, and re-verify before commercial distribution**. *(ORP software license provisionally set to `Proprietary — All Rights Reserved` on 2026-12-18 pending final commercial review.)*

---

## 8. Phase 2 Source Map

Consult only the specific Phase 2 document(s) needed for your task:

| Focus Area | Planning Document | What It Specifies |
| :--- | :--- | :--- |
| Product scope, stages & gates | [`planning/product-scope-and-plan.md`](../planning/product-scope-and-plan.md) | Product definition, Stage 1–3 scope & exclusions, operating rules, screen/role map, open owner decisions, and outreach completion criteria. |
| System architecture & flows | [`planning/architecture.md`](../planning/architecture.md) | Modular monolith components, Mermaid architecture/sequence/navigation/deployment diagrams, separated state dimensions, security/privacy boundaries. |
| Data models & API contracts | [`planning/data-and-api-contracts.md`](../planning/data-and-api-contracts.md) | Logical ER model, core records, canonical units/temporal rules, `ProblemDefinition`/`PlanResult`/AI/error envelopes, status vocabularies, `/api/v1` endpoints, invariants. |
| Benchmarks & acceptance tests | [`planning/benchmark-and-acceptance.md`](../planning/benchmark-and-acceptance.md) | Solver comparison protocol (`S10`–`S500`), Cairo OSRM tests, verifier mutation suite, security/import/AI tests, resource contention, E2E acceptance gates. |
