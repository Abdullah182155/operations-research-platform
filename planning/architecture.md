# ORP Phase 2 — Architecture and Application Flow

**Status:** Proposed architecture for review; technology choices marked candidate remain subject to benchmark and implementation approval.

**Date:** 2026-12-15

## 1. Architecture goals

- Keep a modular monolith and explicit boundaries. Do not split into microservices without measured operational need.
- Keep optimization and business rules independent from AI providers and UI frameworks.
- Persist business truth and audit evidence in PostgreSQL using forward-only versioned SQL migrations (e.g., `Alembic` alongside SQLAlchemy models, finalized at Phase 3 setup) and `schema_version`-tagged JSON payloads for immutable `RunSnapshot` / `PlanVersion` records; use Valkey only for queue transport/transient worker coordination.
- Isolate external/replaceable technology behind interfaces: matrix provider, solver adapter, optional LLM provider, and export renderer.
- Treat plan versions as immutable once run; edits create a new version. Approval is tied to a specific verified version.
- Treat execution as recorded events entered by staff. There is no GPS/driver feed.

## 2. Logical components

| Component | Responsibility | Boundary / invariant |
|---|---|---|
| Web client | Staff screens, Arabic/English localization, RTL/LTR, map/table review, forms and status displays. | Sends authenticated requests; never supplies trusted tenant identity. |
| API / application services | Authentication/authorization, request validation, orchestration, import workflow, approvals, execution events, reports. | Derives company scope from authenticated membership; coordinates domain operations, not mathematical calculation. |
| Tenant and identity | Users, memberships, roles, company settings. | Company membership is checked on every query and command. |
| Import and data quality | Parse CSV/XLSX, map columns, row-level validation, duplicate review, correction history. | Preserve raw and accepted values with source references; no silent correction. |
| Canonical domain | Orders, customers, locations, depots, vehicles, planning runs, constraints, plan versions, events. | Uses normalized units and explicit hard/soft semantics. What-if scenarios (cloned snapshots, never mutating originals) are owner-confirmed in Stage 1. Independent of frontend, solver, and LLM types. |
| ProblemDefinition | Converts an approved scenario into a versioned normalized optimization input. | Contains source/constraint trace and explicit assumptions; rejects unresolved ambiguity. |
| MatrixProvider | Returns directed distance/time matrices plus provider metadata. | API includes matrix version/profile/hash and explicit unreachable/error cells; no silent Haversine fallback. |
| SolverAdapter | Converts ProblemDefinition to a candidate solver and maps its result/status back to a common result envelope. | OR-Tools/PyVRP/VROOM remain pluggable until benchmark selection. |
| SolutionVerifier | Replays candidate routes using canonical inputs, independent of solver internals. | Hard gate; recomputes constraints and objective. Failure prevents approval/export. |
| ExplanationBuilder | Combines deterministic diagnostics and verified facts into reason codes and summaries. | AI may phrase verified facts, never invent a reason or KPI. |
| Job coordinator / worker | Tracks job stages and runs matrix/solve/verify tasks asynchronously. | PostgreSQL is authoritative; Valkey message is a delivery mechanism. One heavy worker initially. |
| Approval and export | Records explicit approval, exact version, user/time; produces PDF/XLSX handoff. | Export only from approved exact version; a later edit invalidates approval for the new version. |
| Execution and reporting | Append-only manual status events; planned/actual and exception reports. | No causal inference, driver scoring, GPS or customer notifications. |
| Optional AI adapter | Draft import mappings/constraints and explain verified results. | Disabled/unavailable must not block standard flow; human review required. |

## 3. Architecture diagram

```mermaid
flowchart LR
  Staff[Dispatcher / Company Admin] --> Web[Staff Web UI<br/>React + TypeScript + Vite<br/>Arabic + English, RTL + LTR]
  Web --> API[FastAPI application services<br/>Auth, tenant scope, workflow]
  API --> Domain[Canonical domain modules<br/>Orders · Fleet · Planning · Execution]
  API --> PG[(PostgreSQL<br/>authoritative records)]
  API --> Queue[(Valkey<br/>job transport)]
  Queue --> Worker[Celery worker<br/>one heavy job initially]
  Worker --> Problem[ProblemDefinition]
  Problem --> Matrix[MatrixProvider]
  Matrix --> OSRM[Local OSRM candidate<br/>scoped OSM extract]
  Problem --> Solver[SolverAdapter<br/>OR-Tools / PyVRP / VROOM candidates]
  Matrix --> Solver
  Solver --> Verifier[Independent SolutionVerifier]
  Verifier --> Explain[ExplanationBuilder]
  Explain --> PG
  API --> Review[Human review / approval]
  Review --> Export[Approved-version PDF/XLSX handoff]
  API --> Events[Manual execution events]
  Events --> PG
  Events --> Reports[Planned vs actual reports]
  AI[Optional internal LLM adapter] -. reviewed drafts only .-> API
  AI -. verified facts only .-> Explain
```

## 4. End-to-end planning sequence

```mermaid
sequenceDiagram
  actor D as Dispatcher
  participant UI as Staff UI
  participant API as API / domain
  participant DB as PostgreSQL
  participant Q as Valkey queue
  participant W as Worker
  participant MP as MatrixProvider
  participant S as SolverAdapter
  participant V as SolutionVerifier
  D->>UI: Upload or enter data; review mappings/corrections
  UI->>API: Submit authenticated, company-scoped scenario
  API->>API: Validate rows, units, IDs, depot/location, ambiguity
  API->>DB: Save source values, accepted values, snapshot, job
  API->>Q: Enqueue idempotent job ID
  API-->>UI: Job ID and current stage
  Q->>W: Deliver job
  W->>MP: Build directed distance/time matrices
  MP-->>W: Matrix + version/profile/hash
  W->>S: Solve normalized ProblemDefinition
  S-->>W: Candidate + solver status + metadata
  W->>V: Replay candidate from canonical inputs
  V-->>W: Verification report and recomputed objective
  W->>DB: Save result, reasons, provenance, stage timings
  UI->>API: Poll/read job and result
  API-->>UI: Distinct job, solver, verification, approval states
  D->>UI: Review map/table, resolve every unassigned order
  D->>API: Approve exact verified version
  API->>DB: Record approver + timestamp + version
  D->>UI: Request route export/handoff
  API-->>UI: Export for that approved version only
```

## 5. Application navigation and user flow

```mermaid
flowchart TD
  Login[Sign in] --> Home[Overview: attention items]
  Home --> Orders[Orders]
  Orders --> Import[Import: map columns → validate rows → review corrections]
  Orders --> Manual[Manual create/edit]
  Home --> Fleet[Fleet & Depots]
  Home --> Plan[Planning]
  Plan --> Scenario[Create scenario / select orders and vehicles]
  Scenario --> Checks[Pre-checks and explicit constraint review]
  Checks --> Job[Async job: matrix → solve → verify → explain]
  Job --> Review[Map/table review]
  Review --> Compare[What-if scenario comparison]
  Review --> Partial{All orders served?}
  Partial -->|No| Resolve[Replan / defer / exclude each unassigned order]
  Resolve --> Review
  Partial -->|Yes| Approve[Approve exact verified version]
  Approve --> Export[PDF/XLSX route handoff]
  Export --> Execute[Execution: staff-recorded status events]
  Execute --> Reports[Planned vs actual and exceptions]
  Home --> Settings[Company settings: users, units, defaults, mappings]
```

## 6. Deployment and resource profile

**Initial developer/benchmark topology:** Windows workstation with Linux environment via WSL2 or containers for Celery; 16 GB RAM, Intel Core i7-6810, 4 GB VRAM, 50–100 GB available disk. CPU is the main solver resource; the GPU is not required for routing. Run one heavy Celery worker initially. Do not run OSRM preprocessing, model inference, and large solves concurrently until resource contention is measured.

```mermaid
flowchart LR
  Browser[Browser] --> App[Web + API modular monolith]
  App --> DB[(PostgreSQL volume<br/>snapshots, audit, events)]
  App --> Valkey[(Valkey volume/service<br/>queue transport)]
  Valkey --> Worker[Celery worker<br/>Linux / WSL2 or Linux container]
  Worker --> OSRM[OSRM service + scoped map data<br/>benchmark candidate]
  Worker --> DB
  App -. optional and isolated .-> LLM[Ollama / llama.cpp candidate]
  subgraph Host[Single developer workstation initially]
    App
    DB
    Valkey
    Worker
    OSRM
    LLM
  end
```

Production shared-hosting versus per-company installation is not selected. Tenant isolation is required in either model. Backup/restore, secrets handling, TLS, monitoring, retention, and capacity must be validated for the chosen production deployment before release.

## 7. Failure and state boundaries

Do not collapse these state dimensions:

1. **Job processing:** `QUEUED`, `VALIDATING`, `MATRIX`, `SOLVING`, `VERIFYING`, `EXPLAINING`, `COMPLETED`, `FAILED`, `CANCELLED`.
2. **Solver outcome:** `OPTIMAL`, `FEASIBLE`, `PARTIAL`, `INFEASIBLE`, `TIMEOUT_WITH_CANDIDATE`, `TIMEOUT_NO_CANDIDATE`, `INVALID`, `NO_SOLUTION`.
3. **Verification:** `PENDING`, `PASSED`, `FAILED`, `NOT_RUN`.
4. **Approval:** `NOT_REQUIRED` (draft only), `PENDING_REVIEW`, `APPROVED`, `REJECTED`, `SUPERSEDED`.

Only a verified result can enter review. A verifier failure is a system reliability failure, not user infeasibility. A timeout candidate may enter review only if independently verified and visibly marked as not proven optimal. Every retry uses the same idempotency key/job identity or creates an explicitly new run.

**DB-Commit vs. Queue-Publish Failure Recovery:** Because `PlanningRun` (`status = QUEUED`) is committed to PostgreSQL *before* enqueueing the task to Valkey, a broker outage or process crash between commit and publish leaves the run durable in PostgreSQL without a queue message. Recover this safely without duplicate business effects using a **durable outbox / reconciliation sweep**:
- Record `queued_at` and `broker_enqueued_at` (or a transactional `job_outbox` row written in the same PostgreSQL transaction as `PlanningRun`).
- A lightweight reconciliation sweep (startup + periodic check) finds `QUEUED` runs whose `broker_enqueued_at` is `NULL` past a short grace window and re-publishes the task using the **same `run_id` / `idempotency_key`**.
- The Celery worker performs an atomic PostgreSQL state transition (`UPDATE ... WHERE run_id = :id AND status = 'QUEUED' -> 'VALIDATING'`), so duplicate deliveries or client retries with the same `Idempotency-Key` are safely ignored without creating duplicate `PlanVersion`, `Approval`, or KPI records.

## 8. Security, audit, and privacy boundaries

- Authenticate before accessing tenant data. Derive tenant ID from validated membership on the server; enforce it in application services and persistence queries.
- Every mutation records actor, time, object/version, action, and relevant before/after values. Approval and execution events are append-only records.
- Keep original imported cells and accepted normalized values with provenance. Protect uploaded files and define deletion/retention policy before production.
- Do not log raw customer addresses, names, uploaded row contents, or full prompts by default. Use stable internal IDs, stage timings, error codes, and synthetic/anonymized fixtures for AI evaluation.
- Export links/data are access controlled and tied to approved version IDs. External API calls are authenticated, tenant-scoped, rate-limited, and idempotent.
- Human approval is mandatory before route dispatch/handoff and before exception replanning.

## 9. Architecture choices still pending

- Solver and versions, objective penalty details, soft-window lateness cap/penalty defaults, OSRM extract/profile and memory strategy, pinned `Valkey` (`BSD-3-Clause`, approved over Redis 7.4–7.8 `RSALv2/SSPLv1` and Redis 8+ tri-license `RSALv2 / SSPLv1 / AGPLv3`) + `celery`/`kombu`/`redis-py` versions and scheme (`redis://` unless `valkey://` is verified), local LLM runtime/model, final production hosting selection (architecture supports both shared multi-tenant and per-company installs), final pre-production legal retention durations, Stage 2 `ExecutionEvent` transition/role/compensating-event policy (required before Stage 2 coding), and OSM ODbL review (required before Phase 3 map/export persistence freeze and prior to commercial distribution). *(Frontend toolchain `React + TypeScript + Vite` owner-approved 2026-12-18.)*
- Exact API names and enum vocabulary may be refined while preserving the semantic distinctions in the companion contracts document.
