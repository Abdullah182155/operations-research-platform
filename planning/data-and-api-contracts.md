# ORP Phase 2 — Domain, Data, and API Contracts

**Status:** Conceptual contracts for Phase 3 implementation; names are provisional, invariants are the planning baseline.

**Date:** 2026-12-15

## 1. Contract principles

- Every business record is company-scoped. The authenticated user's membership determines the company context; a client-provided `company_id` is never sufficient authorization.
- Persist values in canonical units, but retain source text/value/unit for imported or corrected fields.
- Separate operational data errors, optimization outcomes, verification outcomes, and human decisions.
- Use stable IDs, UTC event timestamps plus company timezone context, explicit schema versions, and idempotency for create/run commands.
- Keep solver and matrix-specific request/response formats behind adapters. Never persist solver internals as the only representation of a plan.
- All order/plan mutations affecting reproducibility create an auditable revision or event. A plan version's input is immutable after submission.

## 2. Conceptual entity model

```mermaid
erDiagram
  COMPANY ||--o{ MEMBERSHIP : has
  USER ||--o{ MEMBERSHIP : joins
  COMPANY ||--o{ CUSTOMER : owns
  CUSTOMER ||--o{ LOCATION : has
  COMPANY ||--o{ DEPOT : owns
  COMPANY ||--o{ VEHICLE : owns
  DEPOT ||--o{ ORDER : sources
  LOCATION ||--o{ ORDER : destination
  COMPANY ||--o{ ORDER : owns
  ORDER ||--o{ ORDER_REVISION : records
  COMPANY ||--o{ IMPORT_BATCH : owns
  IMPORT_BATCH ||--o{ IMPORT_ROW : contains
  COMPANY ||--o{ PLANNING_RUN : owns
  PLANNING_RUN ||--|{ PLAN_VERSION : produces
  PLAN_VERSION ||--o{ ROUTE : contains
  ROUTE ||--o{ ROUTE_STOP : contains
  ORDER ||--o{ ROUTE_STOP : assigned_to
  PLAN_VERSION ||--o{ UNASSIGNED_ORDER : explains
  PLAN_VERSION ||--o| APPROVAL : approved_by
  PLAN_VERSION ||--o{ EXECUTION_EVENT : records
  ORDER ||--o{ EXECUTION_EVENT : concerns
  COMPANY ||--o{ AUDIT_EVENT : records
```

This is a logical model, not a final normalized SQL schema. Events may be separate typed tables or a shared event envelope with typed payloads; choose during migration design while preserving append-only history and tenant constraints.

## 3. Core records and required fields

### Company and membership

- `Company`: `id`, `name`, `timezone`, active capacity dimensions (`weight`, `volume`), default service duration, planning policy (including optional default `max_allowed_lateness_seconds` and soft-window `lateness_penalty_rate`), unit/display preferences, locale defaults, lifecycle timestamps.
- `Membership`: `company_id`, `user_id`, role set (`COMPANY_ADMIN`, `DISPATCHER`), active state, timestamps.
- Authorization scope comes from authenticated membership. A company admin may manage membership/settings; a dispatcher may work operational records. A user may hold both roles.

### Customer and delivery location

- `Customer`: company, internal ID, optional external reference, display name and source metadata.
- `Location`: company and customer, coordinates (`latitude`, `longitude`), optional address/label, review state (`CONFIRMED`, `NEEDS_REVIEW`), source, confirmation actor/time, revision history.
- Coordinates are finite and bounded. Missing/suspicious coordinates block planning until a human resolves them. No automated address correction.

### Order and source provenance

- `Order`: company, ORP ID, optional company external reference, customer, delivery location, fixed source depot, requested date, active demand dimensions in kg/m³, time window (`earliest`, `latest`), explicit type (`HARD`/`SOFT`), optional per-order `max_allowed_lateness_seconds` (`>= 0`, or explicit `null` with `uncapped_lateness: true` when uncapped) and `lateness_penalty_rate` (canonical minor currency/proxy units per second late) overrides (for `SOFT`), service override, compatibility requirements, `assignment_mode` (`MANDATORY` | `OPTIONAL`, default `OPTIONAL` when partial plans are permitted so overloaded days can surface unassigned orders with reasons rather than failing silently; `MANDATORY` prohibits leaving the order unassigned), status, source/import reference, lifecycle timestamps.
- Each order has exactly one delivery location and one source depot. Unknown depot/location is a data review/block state, not solver infeasibility.
- `OrderRevision`: original value, accepted value, unit, source (`MANUAL`, file/sheet/row/column, API), actor, time, reason. Preserve every correction.
- Possible duplicate references link the new row/order to the older open/in-progress order using explicit deterministic match criteria: exact normalized `external_reference` match (or, when `external_reference` is absent, exact `(customer_id, delivery_location_id, requested_date)` match) against open/in-progress orders, displaying older status/date for human review. Completed historical references are not auto-flagged as blocking duplicates. No merge/delete automation.

### Depot and vehicle

- `Depot`: company, ID/reference, coordinates, operating window and source/provenance.
- `Vehicle`: company, ID/reference, active capacities for configured dimensions, regular `work_window`, `max_route_duration_seconds`, optional fixed/variable operating rates, compatibility attributes, active flag.
- `VehicleDailyOverride`: `vehicle_id`, `service_date`, `available` boolean (defaults to `true` if omitted; `available=false` explicitly excludes the vehicle from that date's run with no fallback to regular `active` status), optional `work_window_override`, optional `max_route_duration_override`, `actor`, `updated_at`. Precedence rule: when a `VehicleDailyOverride` exists for `requested_date` and `available=true`, any provided non-null override field strictly replaces the corresponding regular `Vehicle` field, while any omitted/`null` override field **inherits** the corresponding regular `Vehicle` value (partial overrides of only `work_window` or only `max_route_duration_seconds` are valid; at least one of `available=false`, `work_window_override`, or `max_route_duration_override` must be supplied). The resolved per-date schedule is frozen inside `RunSnapshot`.
- One vehicle may participate in one route/trip at most in a planning run. Breaks and multi-trip are excluded.

### Import batch and row review

- `ImportBatch`: company, file metadata/checksum, type, mapping template/version, uploader/time, parser version, lifecycle state.
- `ImportRow`: file/sheet/row, original cells, proposed mapping, accepted values, row state (`READY`, `NEEDS_REVIEW`, `BLOCKED`), field findings (`column`, `original_value`, `code`, `message`, optional suggestion), reviewer/acceptance timestamps.
- AI mapping output is a draft only. Manual mapping and corrections are always available. Mapping-template mismatch requires review. Ready rows can be planned while unresolved rows remain visible, but unresolved rows must be resolved or explicitly excluded before approving a plan.

### Planning run and plan version

- `PlanningRun`: company, stable run ID, idempotency key, requester, scenario, order/vehicle/depot selection, normalized policy, timestamps and job-stage timings.
- `RunSnapshot`: canonical input snapshot/hash, schema version, matrix metadata/hash, solver adapter/version/settings, code/build version where available.
- `PlanVersion`: immutable candidate output version, routes/stops, unassigned orders/reasons, KPIs, solver status, verification state/report, creation time. Editing creates a new version derived from the prior version and requires new verification/approval.
- `Route`: plan version, vehicle, start/end depot, ordered stop references, scheduled arrival/service/departure estimates, load/cost summaries.
- `UnassignedOrder`: order ID, deterministic reason code, evidence/context, whether a counterfactual insertion test was performed and its scope. A current-route insertion failure is not represented as proof of global infeasibility.
- `Approval`: plan version, approver, decision, timestamp, optional note, policy/version reference. Only one active approval for the exact current version; superseded versions do not transfer approval.

### Execution and audit event

- `ExecutionEvent`: company, plan version, order/stop, event type, status, required reason for failed delivery, optional note, `entered_at` (server timestamp), optional `occurred_at`, actor, source (`STAFF_UI` or authenticated API), idempotency key, prior event reference where needed.
- Status is derived from history under explicit transition rules; do not overwrite previous events. No driver/GPS feed is accepted in this release.
- `AuditEvent`: actor, company, resource type/ID/version, action, time, trace/request ID, and safe change summary. Avoid sensitive raw payload logging.

## 4. Canonical units and temporal rules

| Value | Canonical representation | Input rule |
|---|---|---|
| Latitude/longitude | Decimal degrees WGS84 | Validate finite bounds; require human confirmation when suspicious. |
| Weight | Kilograms | Convert only when source unit is explicit. Unknown unit requires review. |
| Volume | Cubic metres | Convert only when source unit is explicit. Unknown unit requires review. |
| Travel distance | Metres (integer or documented scaled integer) | Matrix provider records profile/version and source. |
| Travel/service/route duration | Integer seconds | One conversion/rounding policy shared by solver and verifier. |
| Time windows/shifts | Zoned local datetime at UI/API boundary; normalized UTC instants plus company timezone context internally | Store timezone and DST interpretation; ambiguous/non-existent local times enter `NEEDS_REVIEW` for explicit dispatcher resolution (owner-approved 2026-12-18). |
| Cost/objective | Integer minor units or documented scaled integer | Preserve currency and scale; do not present proxy distance/time as actual cost or savings. |

For every order time window, `window_type` is explicit and measured relative to service start time (`start = max(arrive, earliest)`), where `earliest <= latest`. Hard windows prohibit lateness (`arrive <= latest`, hence `start <= latest`). Soft windows permit late arrival with `lateness_seconds = max(0, arrive - latest)` (equivalently `max(0, start - latest)` when `earliest <= latest`), bounded by `lateness_seconds <= max_allowed_lateness_seconds` unless explicitly represented as `uncapped_lateness: true` (`max_allowed_lateness_seconds: null`), and incur `lateness_seconds * lateness_penalty_rate` (canonical minor currency or labelled proxy units per second late) in the objective. Both planned `lateness_seconds` and `lateness_penalty` are recorded per stop and checked identically by `SolutionVerifier`. Missing window type or ambiguous uncapped vs. capped state is unresolved input. Route duration counts driving, waiting, service, and return-to-depot time.

## 5. Optimization input and result envelopes

### `ProblemDefinition` (conceptual)

```json
{
  "schema_version": "1",
  "company_scope": "server-derived",
  "run_id": "stable-id",
  "source_snapshot_hash": "sha256:...",
  "time_zone": "company-configured-IANA-zone",
  "depots": [],
  "vehicles": [],
  "orders": [],
  "matrix_ref": {"provider": "candidate", "profile": "configured", "version": "...", "hash": "sha256:..."},
  "objective": {"policy": "owner-selected-after-benchmark", "cost_basis": "configured-rates-or-labelled-proxy", "currency": null},
  "limits": {"solver_time_seconds": 0},
  "constraint_trace": [],
  "assumptions": []
}
```

Exact field names are provisional. Input must include only human-reviewed constraints. Internal coordinates/demands/times are normalized before adapter invocation. No unreviewed LLM field is executable.

### `PlanResult` (conceptual)

```json
{
  "run_id": "stable-id",
  "plan_version_id": "version-id",
  "job": {"status": "COMPLETED", "stage_timings_seconds": {}},
  "solver": {"outcome": "FEASIBLE", "candidate_found": true, "optimality_proven": false, "adapter": "...", "version": "..."},
  "verification": {"state": "PASSED", "checks": [], "objective_recomputed": 0, "objective_difference": 0},
  "approval": {"state": "PENDING_REVIEW"},
  "routes": [],
  "unassigned_orders": [],
  "kpis": {"served_count": 0, "unassigned_count": 0, "total_distance_m": 0, "estimated_cost": null, "cost_basis": "distance_proxy"},
  "provenance": {"snapshot_hash": "sha256:...", "matrix_hash": "sha256:..."}
}
```

Job state, solver outcome, verification, and approval are separate fields and are never flattened to a single success flag.

## 6. Status vocabularies

### Job lifecycle

`QUEUED → VALIDATING → MATRIX → SOLVING → VERIFYING → EXPLAINING → COMPLETED`; failures retain `failed_stage` and stable `error_code`. `CANCELLED` is explicit where cancellation is supported. Stage timing is observed, not synthesized.

### Solver outcome

`OPTIMAL`, `FEASIBLE`, `PARTIAL`, `INFEASIBLE`, `TIMEOUT_WITH_CANDIDATE`, `TIMEOUT_NO_CANDIDATE`, `INVALID`, `NO_SOLUTION`. Solver-native codes remain in provenance and are mapped by an adapter. `OPTIMAL` is used only when the solver actually proves optimality. A feasible result at timeout can be considered only after verifier pass.

### Verification and approval

- Verification: `PENDING`, `PASSED`, `FAILED`, `NOT_RUN`.
- Approval: `PENDING_REVIEW`, `APPROVED`, `REJECTED`, `SUPERSEDED`.
- Failed verification blocks display as an actionable plan, approval, export, and dispatch handoff. Draft diagnostic output may show the failure reason.

### Import row states

- `READY`: all required fields valid and accepted.
- `NEEDS_REVIEW`: a human decision is required (ambiguous unit/window, location confirmation, possible duplicate, AI mapping suggestion, correction).
- `BLOCKED`: structurally invalid or required reference missing so the row cannot enter a planning input.

### Unassigned reason codes (initial set)

`EXCEEDS_MAX_VEHICLE_CAPACITY`, `TIME_WINDOW_UNREACHABLE`, `NO_COMPATIBLE_VEHICLE`, `AGGREGATE_CAPACITY_DEFICIT`, `FAILED_INSERTION_INTO_CURRENT_ROUTES`, `SOLVER_LEFT_UNASSIGNED`, `UNKNOWN_DIAGNOSTIC`. Diagnostic scope and evidence accompany the code. `FAILED_INSERTION_INTO_CURRENT_ROUTES` is explicitly local to returned routes, not a global infeasibility proof.

### Execution status events (initial conceptual set)

`OUT_FOR_DELIVERY`, `DELIVERED`, `FAILED_DELIVERY`, `DEFERRED`, `CANCELLED`. Baseline transition flow: dispatched stop (`PENDING` / assigned in approved `PlanVersion`) → `OUT_FOR_DELIVERY` → terminal/exception state (`DELIVERED`, `FAILED_DELIVERY`, `DEFERRED`, or `CANCELLED`); `FAILED_DELIVERY` and `DEFERRED` stops remain eligible for approval-gated exception replanning. Because history is append-only, manual correction/reversal must append a compensating event with reason and actor rather than overwriting prior records; exact role permissions and reversal/reopen transition rules must be finalized in the Stage 2 operational policy before implementation. `FAILED_DELIVERY` requires a reason; note is optional.

## 7. API resource map (versioned, conceptual)

All endpoints below are authenticated, tenant-scoped, and versioned under `/api/v1`. Exact URLs and naming are implementation choices; semantics and gates are required.

| Resource/operation | Intent and key rules |
|---|---|
| `GET /me`, `GET /companies/current` | Return authenticated identity and permitted company context; no browser-selected tenant trust. |
| `GET/POST/PATCH /orders`, `/customers`, `/locations` | List and edit company-scoped operational data; updates preserve revisions/provenance. |
| `POST /imports`, `GET /imports/{id}`, `PATCH /imports/{id}/mapping`, `POST /imports/{id}/rows/{row}/review` | Upload, preview/map, review row validation and corrections, accept ready rows. AI mapping is draft-only. Upload size/type and retention policy must be configured. |
| `GET/POST/PATCH /vehicles`, `/depots` | Fleet/depot management with unit, schedule, and coordinate validations. |
| `POST /planning-runs` | Create immutable scenario/run with `Idempotency-Key`; reject unresolved required reviews/ambiguous constraints. Return run ID promptly. |
| `GET /planning-runs/{id}`, `GET /planning-runs/{id}/events`, `GET /planning-runs/{id}/versions/{version}` | Read stage/status/result and provenance; authorization checked for owning company. |
| `POST /planning-runs/{id}/versions/{version}/scenarios` | Owner-confirmed Stage 1 what-if child scenario operation (clone + rerun + side-by-side KPI comparison). Requires `Idempotency-Key` header, `scenario_label`, `parent_plan_version_id`, and explicit allowed overrides (`excluded_order_ids`, `added_order_ids`, `vehicle_ids`, `vehicle_daily_overrides`, `service_duration_overrides`, `objective_policy_override`, `solver_time_seconds`). Returns the new child `PlanningRun` (`run_id`, `parent_run_id`, `parent_plan_version_id`, async `job.status`) and links to side-by-side KPI deltas without ever mutating the parent snapshot. |
| `POST /planning-runs/{id}/versions/{version}/approval` | Approve/reject exact version. Require passed verification and explicit resolution of all unassigned orders. |
| `GET /plan-versions/{id}/exports/{format}` | PDF/XLSX export only when exact version is approved and not superseded. |
| `POST /plan-versions/{id}/execution-events` | Append staff-entered status event; `FAILED_DELIVERY` requires reason; idempotency key prevents duplicate submission. |
| `GET /orders/{id}/history`, `GET /plan-versions/{id}/history` | Show corrections, approvals, and execution history in context. No separate global audit page requirement. |
| `GET /reports/planned-vs-actual`, `/reports/exceptions`, `/reports/operations` | Tenant-scoped, time-zone aware reports with metric definitions and provenance; no causal/driver-fault inference. |
| `GET/PATCH /company/settings`, `/company/memberships`, `/company/import-mappings` | Admin settings and roles; server-enforced role checks. |

### Error envelope (conceptual)

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "A human-readable summary",
    "request_id": "trace-id",
    "details": [{"path": "orders[3].weight", "source": "sheet:Orders,row:4,column:F", "code": "UNKNOWN_UNIT", "message": "Unit must be confirmed."}]
  }
}
```

Use distinct codes for authentication/authorization, malformed schema, unresolved review, duplicate candidate, operational infeasibility, solver timeout, matrix failure, worker failure, verifier failure, and idempotency conflict. Never translate a data error into a solver infeasibility status.

## 8. AI draft contract

Optional AI operations return a non-executable draft envelope:

- `draft_type`: `COLUMN_MAPPING`, `CONSTRAINT_DRAFT`, or `RESULT_NARRATIVE`.
- `proposals`: schema-valid candidate fields.
- `constraint_trace`: `rule_id`, exact `source_quote`, canonical `constraint_type`, parameters.
- `ambiguities` and `missing_fields`: explicit questions; no invented defaults.
- `provider/model/version` and safe request metadata.
- `review_state`: `DRAFT`, `ACCEPTED`, `EDITED`, `REJECTED`.

Only a human-reviewed, deterministic-domain-validated result may become part of a planning input. AI is never allowed to change solver output or verification data. Result narration receives verified facts/reason codes and cannot create KPIs.

## 9. Contract-level invariants

1. `assigned_order_ids ∪ unassigned_order_ids = selected_order_ids`; sets are disjoint; no duplicated visit; no order with `assignment_mode = MANDATORY` is unassigned or omitted, and every unassigned `OPTIONAL` order is explicitly reported in `unassigned_orders` with a diagnostic reason code.
2. Every route uses a selected, compatible vehicle and the order's fixed source depot; capacities respect every company-active dimension.
3. Schedule replay includes departure, directed travel, waiting, service, return, vehicle shift and max duration. Hard and soft window semantics are distinguished.
4. Objective is independently recomputed using the exact documented integer scale and cost basis. Distance proxy is labelled and not described as actual spend, savings, or ROI.
5. An approval references one plan version and actor/time. Any subsequent edited plan requires a new verification and approval.
6. A company-scoped request cannot read or mutate another company's record even if an ID is guessed or submitted.
7. Every row-level import finding is traceable to original file/sheet/row/column/value. Every correction has actor/time.
8. Job retries, broker-publication reconciliation, and execution event retries are idempotent; PostgreSQL records the durable result and prevents duplicate business effects if queue publication fails after DB commit.
9. AI outputs remain non-executable drafts only: AI cannot mutate canonical inputs, solver outputs, or verification metrics, and cannot bypass deterministic validation, `SolutionVerifier`, or mandatory human approval.
