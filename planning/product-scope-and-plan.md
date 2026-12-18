# ORP Phase 2 — Product Scope and Delivery Plan

**Status:** Planning baseline prepared for owner review; no application implementation is authorized by this document.

**Date:** 2026-12-15

**Inputs:** `README.md`, `AGENTS.md`, `docs/research-reference.md`, retained Phase 1 research, and owner-provided Phase 2 scoping inputs (rules recorded directly in this baseline; external scratch notes are not committed in the repository).

## 1. Purpose and evidence boundary

This package turns the project direction and owner scoping rules into a reviewable Phase 2 planning baseline: product scope, architecture, data/API contracts, staged delivery, and measurable acceptance/benchmark plans. Phase 1 desk research is evidence about technical options and public information only. It is not evidence of market demand, customer fit, willingness to pay, or ROI. No customer outreach is authorized until the complete agreed platform passes the gates in §9.

This baseline covers planning documents only; it does not authorize application code, local implementation, or a commit.

### Decision labels

- **Owner-directed:** explicit product/operating requirement in the repository or supplied context.
- **Planning recommendation:** proposed architecture or behavior based on retained research; confirm before implementation if material.
- **Open gate:** needs a benchmark, legal review, or a specific owner decision before the relevant implementation or release gate.

## 2. Product definition

ORP is a staff-facing, tenant-aware logistics planning and dispatch operations web platform. It imports and maintains orders, customers and delivery locations, depots, vehicles, plans, approvals, execution events, and reports. The deterministic OR pipeline creates and independently verifies plans. A dispatcher explicitly approves a plan version before its route handoff/export. After handoff, authorized staff record execution progress manually.

The platform supports Arabic and English, including RTL and LTR layouts. It is not a driver application, customer portal, inventory system, live-traffic product, or autonomous dispatch agent.

## 3. Scope baseline by stage

The stages define build order only. All in-scope stages must be integrated and accepted before the owner considers customer outreach.

### Stage 1 — Shared foundations and smart dispatch

**In scope**

- Company-aware users and roles; one company may be used in development, but persisted business data is company-scoped and authorization derives company membership from the authenticated identity.
- Staff web interface with Arabic/English and RTL/LTR; overview, orders/import, fleet/depot, planning, execution, reports, and company settings areas.
- Customer and delivery-location records are distinct; a customer can have multiple delivery locations. Orders reference one fixed source depot and one delivery location.
- Manual order entry/editing and CSV/XLSX import for orders, vehicles, and depots. AI may suggest column mapping; the dispatcher must review/accept it. Manual mapping always remains available. Approved mappings can be saved per company and re-reviewed when file structure changes.
- Row-level import outcomes: ready, needs review, or blocked. Findings include file/sheet, row, column, source value, and reason. Preserve source values, accepted/corrected values, actor, and time. Suggestions are never silently applied.
- Duplicate handling: flag duplicate external references within an upload and possible matches against open/in-progress orders for dispatcher review; do not auto-merge or auto-reject. Completed history is not automatically a duplicate.
- Primary location intake is validated latitude/longitude. Missing or suspicious locations require human review; no silent geocoding or correction. A dispatcher-confirmed map pin may be reused. Public Nominatim is not a bulk-ingestion dependency.
- Normalize weight to kg and volume to m³, converting only from explicit source units. Company config selects active capacity dimensions; every active dimension is required. Company default service time may be overridden per order. Vehicle regular hours allow date-specific overrides.
- CVRPTW baseline with heterogeneous vehicles, multi-depot planning where each order retains its fixed source depot *(owner-confirmed in Stage 1)*, vehicle compatibility, active capacity dimensions, hard and soft time windows *(both owner-confirmed in Stage 1; explicit `window_type` required)*, single trip per vehicle per planning run, and maximum route duration including drive, wait, and service.
- One objective policy per company/run remains to be selected after benchmarking trade-offs among configured operating cost, time, fleet size, and unassigned orders; no per-order priorities are required. Use configured operating rates when provided; otherwise show a clearly labelled distance/time proxy. Expose every unassigned order and reason; before partial-plan approval, dispatcher resolves each one by replan, defer, or exclude.
- Async plan jobs, immutable run inputs, explicit processing/solver/verification/approval states, deterministic prechecks, independent verification, diagnostic explanations, and run provenance. What-if scenario comparison (cloned snapshot + rerun + side-by-side KPI comparison without mutating the original snapshot) is owner-confirmed in Stage 1.
- Optional self-hosted LLM assistant for reviewed column mapping and draft constraint extraction before solve, plus grounded explanation after solve. Core flow remains usable with the LLM disabled. LLM cannot write solver code, alter results, determine correctness, or bypass human gates.
- Map and table plan review; plan-version editing creates a new version. PDF/XLSX route exports are available only for the exact approved version.
- Human approval records the approver and timestamp for the exact plan version. A failed verifier blocks approval and handoff.

### Stage 2 — Dispatch execution and monitoring

**In scope**

- Dispatcher-facing approved-plan handoff and route details for use through the company's existing driver communication channels outside ORP.
- Staff-entered order/stop status events, execution progress, optional actual occurrence time, and recorded-entry time. Status history is append-only from the product perspective.
- Failed-delivery event requires a reason; a note is optional. Display the history in related order and plan details.
- Planned-versus-recorded actual time reporting and summaries of recorded exception reasons. Reports do not infer driver fault or causal delay.
- Exception replanning for remaining deliveries is permitted only after human review and approval. Do not assume a departed vehicle can load new orders unless the dispatcher confirms it is physically possible.
- ETA is limited to deterministic estimates based on the approved static matrix, recorded progress, and configured buffers. It is labelled estimated; no live traffic feed or driver GPS is implied.

### Stage 3 — Broader logistics integration and OR expansion

**Open for targeted research; no feature is approved as a release requirement yet.**

Generic versioned integration contracts, further operational reports, and additional OR problem domains may be considered after targeted research and owner approval. They are proposals, not approved release requirements. Named ERP/TMS/e-commerce connectors and extended logistics workflows require separately selected targets and scope.

**Not approved for this release unless separately researched and approved**

- Pickup-and-delivery, returns/reverse logistics, split deliveries, multi-trip/reload, inventory management, driver breaks, and unresearched routing variants.
- A second non-routing optimization domain (for example workforce scheduling or facility allocation). A registry seam is architectural only, not a hidden module commitment.
- Named external ERP/TMS/e-commerce integrations. Add a connector only after target systems and formats are selected.
- Live traffic, real-time dynamic optimization, driver GPS, native driver app, driver-facing web/mobile UI, direct driver messaging/audio/voice collection, customer tracking portal, and customer notifications.
- Direct POD media capture or signature/photo evidence. Staff may record delivery/handover status and notes under the manual event model; richer POD needs a separate scope decision.

## 4. Confirmed operating rules

| Area | Baseline rule |
|---|---|
| Order/depot relationship | Every order has one fixed source depot; a run can contain orders from multiple depots. ORP does not select a depot from inventory. |
| Customer location | Customer identity and delivery location are separate; each order points to one location. |
| IDs and duplicates | ORP ID is assigned; external reference is retained. Possible duplicates are surfaced for human review, never merged/deleted automatically. |
| Data corrections | Preserve original and accepted values, source, actor, and timestamp. No silent correction. |
| Capacity | kg and m³ canonical units; company activates dimensions; active dimensions must be populated. |
| Time | Company service-time default with order override; vehicle regular shift plus daily override; duration includes travel, waiting, and service. |
| Time windows | Hard and soft are supported. An unspecified window type is ambiguous and must be clarified, not inferred. |
| Trips | One trip per vehicle per planning run. |
| Objective | One policy per company/run; configured operating cost rates where supplied, otherwise labelled proxy. No per-order priorities required. |
| Partial plan | Every input order is accounted for. Each unassigned order has a deterministic/local diagnostic; human resolves every unassigned order before approval. |
| Execution | Staff enter events; no driver feed/GPS. Exception replan is approval-gated. |
| Security | Tenant ownership is derived from authenticated membership, never a browser-supplied company ID alone. |

## 5. Planning decisions and pending gates

| Topic | Phase 2 baseline | Status / next gate |
|---|---|---|
| Application shape | Modular monolith with API, domain modules, worker process, and internal adapters. | Planning recommendation; avoid distributed services until measured need. |
| Backend | FastAPI direction. | Owner-provided technology direction; confirm supported versions during implementation setup. |
| Persistence | PostgreSQL source of truth for business data, snapshots, jobs, results, approvals, and events. | Owner-provided direction; baseline migration/schema strategy is recorded in [`planning/architecture.md`](architecture.md#1-architecture-goals) §1 (forward-only versioned migrations, e.g., Alembic, finalized at Phase 3 setup). |
| Jobs | Celery worker + **Valkey (`BSD-3-Clause`)** broker/result transport; start with one heavy worker. | **Owner-approved (2026-12-18)** over Redis 7.4–7.8 (`RSALv2/SSPLv1`) and Redis 8+ (tri-license: `RSALv2 / SSPLv1 / AGPLv3`). Pin compatible `celery`, `kombu`, `redis-py`, and `valkey` versions and verify broker scheme (`redis://` via `redis-py` unless upstream `valkey://` is verified) in Phase 2 integration tests. PostgreSQL remains authoritative. |
| Frontend | **React + TypeScript + Vite** SPA for staff web client. | **Owner-approved (2026-12-18)**; exact package versions pinned at setup. |
| Routing matrix | `MatrixProvider` boundary; local OSRM over a scoped Cairo-area OSM extract is the benchmark candidate. | Must benchmark matrix size/build/RAM/latency (clipping Cairo from Geofabrik `egypt-latest.osm.pbf` `~171 MB` on 2026-12-18 or testing full Egypt extract) and complete OSM ODbL review (`Produced Work` vs. `Derivative Database`) before Phase 3 map/export persistence freeze and prior to commercial distribution. Haversine may be used only for tests/demo, not production ETA claims. |
| Solver | `SolverAdapter` boundary; benchmark OR-Tools, PyVRP, and VROOM on equal Hard-TW cases and test full Stage 1 parity (including soft time windows). | No winner selected until controlled benchmark (noting open-source PyVRP lacks native vehicle-client compatibility and penalized soft time windows, and VROOM optimizes hard time windows only with driving-only `max_travel_time`). |
| Planning objective | Benchmark candidate policies and their trade-offs across configured cost, time, fleet size, and partial service. Use configured operating costs when provided; otherwise label a proxy. No per-order priority is required. | Open owner decision after benchmark; no default policy is approved. |
| What-if scenarios | Cloned snapshot + rerun + side-by-side KPI comparison (original snapshot immutable). | Owner-confirmed in Stage 1. |
| Time-window semantics | Require explicit hard/soft selection per window; allow soft-window lateness penalty with optional `max_allowed_lateness_seconds` and recorded lateness/penalty amount. | Owner-directed ambiguity rule; objective scale, default lateness cap, and penalty policy remain open. |
| LLM | Optional internal LLM adapter; compare Ollama and llama.cpp (e.g., 1B–3B `Q4_K_M` models suited to 4 GB VRAM) using fixed Arabic/Egyptian Arabic/English/mixed cases. | No model/runtime selected. Never a dependency for planning or solving. |
| Tracing | OpenTelemetry instrumentation direction; avoid sensitive prompt/address payloads by default. | Jaeger/Phoenix/Langfuse remain optional visualization choices. |
| Hosting | Linux container/WSL2 for Celery; tenant-aware design supporting **both** shared multi-tenant and per-company installs. | **Owner-approved architectural support for both (2026-12-18)**; develop single-company locally, defer final hosting selection until deployment. |
| Data retention | Company-configurable; no automatic deletion by default until legal/production policy is set. | **Owner-approved default (2026-12-18)**; final legal durations remain pre-production. |
| Legal/license | Track third-party notices; review OSM ODbL (`Produced Work` vs. `Derivative Database`); ORP software license recorded as `Proprietary — All Rights Reserved` pending final commercial review. | OSM ODbL and map/export artifact assessment required before Phase 3 persistence freeze and again alongside third-party dependency checks before commercial distribution. |

## 6. Roles and screens

- **Company Admin:** manage company users, role membership, units/capacity dimensions, timezone, planning defaults, import mappings, and company configuration.
- **Dispatcher:** manage orders/locations/fleet/depots, imports, plan runs and versions, review diagnostics, resolve unassigned items, approve/export plans, record execution events, and view reports.
- A person may have both roles. Authorization is checked server-side for every company-scoped operation.

Required screen areas: Overview; Orders (separate import workflow, list/details, manual create/edit); Fleet and Depots (one area, separate tabs); Planning (create/history/job stages/map/table/version review/unassigned handling/approval); Execution; Reports; Company Settings (users/roles/config/import mappings). Access may be role-limited; final detailed permission matrix is an implementation artifact derived from these responsibilities.

## 7. Delivery sequence and decision gates

1. **Planning sign-off:** owner reviews this package and resolves the remaining owner/legal decisions listed in §10. Sign-off is a gate to Phase 3; this document alone does not start implementation.
2. **Stage 1 foundations:** tenant/auth boundary, canonical schemas, audit/source provenance, import review, manual entry, fleet/depots, localization and layout foundation.
3. **Stage 1 optimization:** matrix benchmark, solver benchmark, job lifecycle, independent verifier, explanations, map/table review, what-if scenario comparison *(owner-confirmed in Stage 1)*, approval and exact-version exports.
4. **Stage 2 execution:** append-only staff events, execution UI, exception handling, approved replanning, and reports.
5. **Stage 3 research gate:** conduct targeted research and seek owner approval before adding integration contracts, additional operational reports, or further OR domains to release scope.
6. **Evaluation:** mathematical correctness, security/tenant isolation, resource/performance benchmarks, operational end-to-end run, backup/restore exercise, dependency/legal review.

Each stage must integrate with earlier stages; stage completion does not permit customer outreach by itself.

## 8. Cross-cutting quality requirements

- Deterministic validation runs before solver invocation; distinguish bad input from valid-but-unserved orders.
- Persist immutable canonical input and scenario snapshot, matrix hash, solver and matrix-provider versions/settings, and actor/event provenance for every run.
- Keep processing state, solver outcome, verification state, and human approval state independent. Show actual stage and elapsed time; never fabricate percent complete.
- Explicitly represent feasible, partial, infeasible, timeout/no-candidate, invalid, and verifier-failed outcomes. A feasible candidate found at timeout can be reviewed only after verification and must disclose that optimality was not proved.
- No solver result is approved or handed off unless independent verification passes. Verification includes partition/uniqueness, route/depot, compatibility, every active capacity dimension, windows, wait/service/shift/max-duration, and independently recomputed objective.
- Retries are idempotent. PostgreSQL is authoritative; queue messages are not the business record.
- AI traces avoid customer names, addresses, full prompts, and order text by default; only synthetic/anonymized content is used for model evaluation.
- No paid external API is required for the product's core intake, optimization, verification, approval, execution, or reporting path.

## 9. Definition of complete platform before customer outreach

Outreach remains blocked until all conditions pass:

1. Owner has approved a release scope covering every open in/out decision and deployment/legal policies; out-of-scope items are explicitly listed.
2. All included Stage 1–3 flows are integrated and usable end-to-end by staff roles, including Arabic/English layouts, import correction review, approval, export, execution events, and reports.
3. Representative benchmark and adversarial suites pass independent verification, explicit status handling, tenant/security checks, and declared resource envelope; no market or ROI claim is inferred from technical results.
4. A complete run from intake through reporting is operational without paid API or external AI dependencies; backup/restore and audit provenance are demonstrated.
5. Required dependency, OSM data attribution/ODbL, ORP software license, privacy, retention, and deployment reviews are complete.

## 10. Open owner/research decisions before Phase 3 or outreach

1. *(Owner-confirmed 2026-12-18: Stage 1 includes multi-depot with fixed source depot per order, Hard & Soft time windows with explicit `window_type`, and What-if scenario comparison. Stage 3 remains deferred/open for targeted research — Stage 1 + Stage 2 form the agreed pre-outreach release scope.)*
2. Select the planning objective after benchmarking trade-offs among configured monetary cost, distance/time proxies, fleet size, and unassigned orders; also decide the soft-window lateness cap and penalty policy. Do not assume served-count-first.
3. *(Owner-confirmed 2026-12-18: support both shared hosted multi-tenant and per-company installs architecturally; choose final hosting topology at deployment. Account recovery/user management is handled by `COMPANY_ADMIN` without requiring a paid external email service.)*
4. *(Owner-confirmed 2026-12-18: retention is company-configurable with no automatic deletion by default; ambiguous/non-existent DST local times enter `NEEDS_REVIEW` for explicit resolution. Final legal retention durations remain pre-production.)*
5. Complete OSRM/OSM ODbL (`Produced Work` vs. `Derivative Database` for persisted/exported artifacts) and third-party dependency review before Phase 3 map/export persistence freeze and again prior to commercial distribution. *(Valkey `BSD-3-Clause` approved over Redis 7.4–7.8 `RSALv2/SSPLv1` and Redis 8+ tri-license `RSALv2 / SSPLv1 / AGPLv3`; ORP software license provisionally set to `Proprietary — All Rights Reserved` on 2026-12-18.)*
6. Benchmark and approve the solver (accounting for Hard-TW vs. Soft-TW and compatibility parity), matrix provider configuration, `Celery` + `Valkey` + `redis-py` pinned versions/scheme (`redis://` unless `valkey://` is verified) via live queue integration tests, and optional LLM runtime/model. *(Frontend toolchain `React + TypeScript + Vite` owner-approved on 2026-12-18.)*
7. *(Owner-confirmed 2026-12-18: production ETA may use documented static OSRM travel-time profiles + configurable buffer, always labelled `estimated`; live traffic remains excluded absent a suitable, reviewed source.)*
8. Finalize the **Stage 2 `ExecutionEvent` policy** before Stage 2 implementation: allowed state-transition matrix, role permissions, and compensating-event rules for manual reversals/corrections on append-only history.

## 11. Source map

- Mathematical scope and edge cases: `research/logistics-optimization-problems.md`
- Solver candidates/licensing: `research/optimization-algorithms-solvers.md`
- Matrix, geocoding, resource feasibility: `research/technical-feasibility.md`
- AI boundaries: `research/ai-assisted-modeling.md`
- Verification and audit: `research/verification-reliability.md`
- Consolidated Phase 1 research direction: `docs/research-reference.md`
- Consolidated Phase 2 planning reference: `docs/planning-reference.md`
- Note on repo structure: All Phase 2 planning artifacts reside in top-level `planning/` (using standard `lowercase-kebab-case.md` naming matching `research/`), and consolidated phase references reside in `docs/`; owner scoping rules from initial planning prep are consolidated directly in this package rather than stored as a separate raw scratch file.
