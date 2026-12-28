# Stage 2 — `ExecutionEvent` Operational Policy (Draft)

**Status:** Draft for owner sign-off (must be finalized **before Stage 2 implementation**, per [`planning/product-scope-and-plan.md`](product-scope-and-plan.md) §10 item 8 and [`planning/architecture.md`](architecture.md) §9).  
**Date:** 2026-12-28  
**Governing Contracts:** [`planning/data-and-api-contracts.md`](data-and-api-contracts.md) §§3, 6, 7, 9 · [`planning/product-scope-and-plan.md`](product-scope-and-plan.md) §4

> **Scope boundary:** All Stage 2 execution events are **staff-entered only** (via `STAFF_UI` or authenticated company-scoped API). Driver mobile UI/GPS feeds, customer tracking portals/notifications, live traffic, and media POD (photo/signature uploads) remain **out of scope**.

---

## 1. Core Data & Append-Only Principles

1. **Append-only immutable history:** `ExecutionEvent` rows are never updated or deleted in place. A stop's effective current status is derived deterministically from its ordered event chain (`effective_events`), excluding events explicitly superseded by a valid compensating event.
2. **Dual timestamps (timezone-aware):**
   - `entered_at`: authoritative server-assigned UTC timestamp when staff recorded the event.
   - `occurred_at`: optional staff-entered event timestamp (UI accepts company IANA local time, converted to UTC). Ambiguous or non-existent DST local times must be flagged `NEEDS_REVIEW` for explicit UTC offset confirmation—never silently shifted.
   - Reporting must clearly distinguish `entered_at` from `occurred_at` and never back-date audit order.
3. **Exact plan-version binding:** Every event references the exact **approved, non-superseded** `plan_version_id` and `order_id` / stop on that version. Events against draft, unverified, rejected, or superseded plan versions are rejected with HTTP `409` / `VALIDATION_ERROR`.
4. **Idempotency:** Every `POST /api/v1/plan-versions/{id}/execution-events` requires an `Idempotency-Key` scoped to `(company_id, plan_version_id)`. Replays with the same key and identical payload return the original event without creating duplicates; same key with a different payload returns `409 IDEMPOTENCY_CONFLICT`.
5. **No causal driver-fault inference:** Reason codes capture operational observations only. Reports must never label or score a driver as "at fault".

---

## 2. Canonical Event & Derived Stop Status Vocabulary

| Status / Event | Meaning | Required Fields | Optional Fields |
| :--- | :--- | :--- | :--- |
| `PENDING_DISPATCH` *(derived initial state)* | Order is assigned on an approved, non-superseded `PlanVersion`; no execution event recorded yet. | — | — |
| `OUT_FOR_DELIVERY` | Staff confirms the assigned vehicle/stop has been dispatched/is en route. | `plan_version_id`, `order_id`, `event_type`, `actor`, `entered_at`, `source`, `idempotency_key` | `occurred_at`, `note` |
| `DELIVERED` | Staff confirms handover/delivery completed (no photo/signature media POD). | Same base fields | `occurred_at`, `note` |
| `FAILED_DELIVERY` | Delivery attempt could not be completed. | Same base fields + **`reason_code`** *(required)* | `occurred_at`, `note` |
| `DEFERRED` | Stop postponed by staff to a future run/date before completion. | Same base fields + **`reason_code`** *(recommended; required if compensating or policy-configured)* | `occurred_at`, `note` |
| `CANCELLED` | Order delivery cancelled on this plan version. | Same base fields + **`reason_code`** *(required)* | `occurred_at`, `note` |
| `REVERSAL` *(compensating event)* | Undoes/reopens the immediately preceding effective event so the stop returns to the target prior status without deleting history. | Same base fields + **`supersedes_event_id`**, **`reason_code`**, **`note`** *(required)* | `occurred_at` |

### Initial Proposed Failure / Cancellation Reason Codes *(Company-extensible list; pending owner confirmation)*

- `CUSTOMER_UNAVAILABLE`
- `ADDRESS_OR_ACCESS_ISSUE`
- `REFUSED_BY_CUSTOMER`
- `TIME_WINDOW_MISSED`
- `VEHICLE_BREAKDOWN_OR_DELAY`
- `ORDER_CANCELLED_BY_CUSTOMER`
- `DATA_ENTRY_ERROR` *(used for `REVERSAL` compensating events)*
- `OTHER` *(requires non-empty `note`)*

---

## 3. Allowed State-Transition Matrix

Rows = current derived stop status; Columns = requested next event.

| Current Derived State | `OUT_FOR_DELIVERY` | `DELIVERED` | `FAILED_DELIVERY` | `DEFERRED` | `CANCELLED` | `REVERSAL` (Compensating) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **`PENDING_DISPATCH`** | **Allow** | *Reject*¹ | *Reject*¹ | **Allow** | **Allow** | N/A |
| **`OUT_FOR_DELIVERY`** | *No-op / Reject*² | **Allow** | **Allow** | **Allow** | **Allow** | **Allow** → `PENDING_DISPATCH` |
| **`DELIVERED`** | *Reject* | *No-op / Reject*² | *Reject* | *Reject* | *Reject* | **Allow** *(Admin only, §4)* → `OUT_FOR_DELIVERY` |
| **`FAILED_DELIVERY`** | **Reject**³ | *Reject* | *No-op / Reject*² | **Allow** | **Allow** | **Allow** → `OUT_FOR_DELIVERY` |
| **`DEFERRED`** | *Reject* | *Reject* | *Reject* | *No-op / Reject*² | **Allow** | **Allow** → prior effective state |
| **`CANCELLED`** | *Reject* | *Reject* | *Reject* | *Reject* | *No-op / Reject*² | **Allow** *(Admin only, §4)* → prior effective state |

**Footnotes & rationale (owner to confirm):**
1. Direct `PENDING_DISPATCH → DELIVERED` / `FAILED_DELIVERY` is rejected by default to keep dispatch handoff auditable (if company workflows need a single-step entry when staff forget to mark `OUT_FOR_DELIVERY`, owner can add an explicit company setting rather than relaxing the default).
2. Duplicate identical transitions with a new `Idempotency-Key` return `409 INVALID_TRANSITION` (replays with the **same** `Idempotency-Key` remain idempotent `200`).
3. Re-attempting a `FAILED_DELIVERY` stop must happen via **approval-gated exception replanning** (creating a new `PlanningRun` / `PlanVersion` for remaining orders), not by reusing the old stop silently—unless correcting a data-entry error via `REVERSAL`.

---

## 4. Role Permissions Matrix (Server-Enforced, Company-Scoped)

| Action | `DISPATCHER` | `COMPANY_ADMIN` | User with Both Roles | Cross-Company / Unauthenticated |
| :--- | :---: | :---: | :---: | :---: |
| Record `OUT_FOR_DELIVERY`, `DELIVERED`, `FAILED_DELIVERY`, `DEFERRED`, `CANCELLED` | **Allow** | **Allow** *(provisional)* | **Allow** | **Deny (`403`/`404`)** |
| Issue `REVERSAL` for **`OUT_FOR_DELIVERY` / `FAILED_DELIVERY` / `DEFERRED`** | **Allow** *(with `reason_code` + `note`)* | **Allow** | **Allow** | **Deny** |
| Issue `REVERSAL` for terminal **`DELIVERED` / `CANCELLED`** | **Deny** *(escalate to Admin)* | **Allow** *(with `reason_code` + `note`)* | **Allow** | **Deny** |
| Trigger **exception replanning** for remaining `PENDING_DISPATCH` / `FAILED_DELIVERY` / `DEFERRED` orders | **Allow** *(creates draft run; requires standard approval gate)* | **Allow** *(if also holding approval policy)* | **Allow** | **Deny** |
| Modify or delete an existing `ExecutionEvent` | **Deny** *(immutable)* | **Deny** *(immutable)* | **Deny** *(immutable)* | **Deny** |
| View order/plan execution history & exception reports | **Allow** | **Allow** | **Allow** | **Deny** |

*All role checks derive `company_id` and roles solely from authenticated server identity—never from client-supplied `company_id` or role claims.*

---

## 5. Compensating-Event (`REVERSAL`) Rules

1. A `REVERSAL` event **only** targets the **single latest effective non-reversed event** (`supersedes_event_id`) for that `(plan_version_id, order_id)`. Out-of-order or already-reversed targets return `409 INVALID_REVERSAL_TARGET`.
2. Mandatory fields: `supersedes_event_id`, `reason_code` (e.g., `DATA_ENTRY_ERROR`), and non-empty `note` explaining the correction.
3. Upon commit, PostgreSQL records the `REVERSAL` row **and** an `AuditEvent` in the same transaction.
4. UI displays the full chain transparently: original event marked visually as *Reversed (by `<event_id>`, `<actor>`, `<entered_at>`, `<reason>`)*—never hidden or deleted.
5. **Post-replanning guard:** If a stop has already been carried forward into a newer approved replanned `PlanVersion`, reversing its `FAILED_DELIVERY` / `DEFERRED` event on the older `PlanVersion` is **blocked** (`409 STOP_ALREADY_REPLANNED`) unless the newer plan is explicitly superseded/cancelled first.

---

## 6. Exception Replanning Eligibility

- **Eligible orders for remaining-order replanning:** `PENDING_DISPATCH` (not yet departed), `FAILED_DELIVERY`, and `DEFERRED` stops whose current effective state on the active approved `PlanVersion` has not been carried into a newer active approved plan.
- **Excluded by default:** `DELIVERED`, `CANCELLED`, and `OUT_FOR_DELIVERY` stops (must reach `FAILED_DELIVERY` / `DEFERRED` or be reversed before replanning).
- **Mandatory gate:** Exception replanning creates a **new** `PlanningRun` linked via `parent_plan_version_id` and must pass pre-solve validation, independent `SolutionVerifier`, unassigned resolution, and human `Approval` before dispatch handoff or export.

---

## 7. Open Confirmation Points for Owner Before Stage 2 Coding

1. Confirm whether `PENDING_DISPATCH → DELIVERED` (skipping `OUT_FOR_DELIVERY`) stays rejected by default or becomes a company setting.
2. Confirm whether `COMPANY_ADMIN` holds terminal-reversal privilege only, or whether `DISPATCHER` may reverse `DELIVERED` / `CANCELLED` within a short undo window (e.g., 5–15 minutes).
3. Confirm the initial `reason_code` taxonomy (and Arabic/English display labels) and whether `note` is required on `OTHER` only or on all `FAILED_DELIVERY` entries.
4. Confirm retention duration alignment with §10 item 4 (no automatic deletion by default).
