# AGENTS.md

Practical engineering instructions for AI coding agents working on the **Operations Research Platform (ORP)**.

## 1. Required Startup Reading

Before proposing, planning, or implementing changes:

1. Read [`README.md`](README.md) for product vision, staged roadmap, and current status.
2. Read this file (`AGENTS.md`) for engineering constraints, lifecycle gates, and delivery rules.
3. Read [`docs/planning-reference.md`](docs/planning-reference.md) for the consolidated Phase 2 scope, architecture, data/API contracts, acceptance plan, and open owner gates.
4. Read [`docs/benchmark-reference.md`](docs/benchmark-reference.md) for consolidated Phase 2 benchmark structure, findings, git-hygiene rules, and reproduction paths (`benchmarks/phase-2/` and `benchmarks/phase-2-llm/`).
5. Read [`docs/research-reference.md`](docs/research-reference.md) when you need the consolidated Phase 1 research context.
6. Consult **only the specific document(s)** in `planning/`, `benchmarks/`, or `research/` needed for your current task (do not load all planning, benchmark, and research files by default).

## 2. Project Direction & Evidence Honesty

- **Staged Full-Platform Direction:** ORP is a staff-facing logistics and distribution web platform (Arabic/English RTL/LTR) built in ordered stages (Stage 1: shared foundations and Smart Dispatch & Route Optimization → Stage 2: staff-entered dispatch execution & monitoring → Stage 3: broader logistics integration & OR expansion, currently open for targeted research only). Stages represent **build order only**; completing Stage 1 alone does not authorize customer outreach.
- **Build-Full-Platform-First User Direction:** The owner has explicitly chosen to complete the **full agreed logistics and distribution platform** before contacting logistics companies or conducting customer interviews.
- **Strict Scope & Honesty Rules:**
  - Never claim that market demand, customer fit, willingness to pay, or ROI has been validated.
  - Treat [`planning/product-scope-and-plan.md`](planning/product-scope-and-plan.md) as the current release scope boundary: do **not** invent or sneak in excluded capabilities (driver app/UI, GPS, customer portal/notifications, live traffic, media POD, named ERP/TMS connectors, or a second OR domain) unless separately researched and approved.
  - Keep unbenchmarked/unselected choices (`OR-Tools/PyVRP/VROOM` winner, `OSRM` configuration, `Valkey`/`celery`/`redis-py` exact version pins, `Ollama/llama.cpp`, objective policy, soft-window defaults, Stage 2 `ExecutionEvent` transition/reversal policy, final hosting topology) framed as **candidates / open gates**, not finalized approvals or measured results.

## 3. Project Lifecycle & Phase Gates

Follow these phases in order:

1. **Research & Discovery** — Desk research documented in `research/` and consolidated in [`docs/research-reference.md`](docs/research-reference.md).
2. **Planning & Architecture** *(Baseline & Initial Benchmarks Documented — Open §10 Gates Pending)* — Scope, architecture, contracts, and acceptance plans live in [`planning/`](planning/) and [`docs/planning-reference.md`](docs/planning-reference.md); measured solver/OSRM/queue/LLM benchmark evidence lives in [`benchmarks/`](benchmarks/) and [`docs/benchmark-reference.md`](docs/benchmark-reference.md). **Do NOT begin Phase 3 application implementation** until the owner resolves the open gates in `planning/product-scope-and-plan.md` §10 and authorizes Phase 3 (or explicitly authorizes isolated Phase 2 benchmark prototypes).
3. **Implementation** — Build the approved platform in stages (Stage 1 → Stage 2 → Stage 3).
4. **Evaluation & Improvement** — Execute mathematical verifier mutation checks, solver/matrix benchmarks, security/tenant tests, E2E acceptance, and post-completion commercial readiness.

Do not skip phases or introduce major architectural decisions without documenting their rationale.

## 4. Architecture & Code Quality Rules

- Inspect relevant existing files and structure before editing.
- Keep a clean **modular monolith** (`ProblemDefinition` → `MatrixProvider` → `SolverAdapter` → `SolutionVerifier` → `ExplanationBuilder`); avoid premature microservices.
- Respect the Phase 2 stack baseline: **FastAPI** + **PostgreSQL** (authoritative truth for business data, immutable run snapshots, jobs, approvals, and events) + **Celery + Valkey (`BSD-3-Clause`)** (transient queue transport using `redis-py`/`redis://` unless `valkey://` is explicitly verified for pinned versions; idempotent retries, one heavy worker initially). Keep solver, matrix, export, and optional LLM libraries behind clean adapter interfaces.
- **Strict Multi-Tenant Isolation:** Every business record is company-scoped (`COMPANY_ADMIN` / `DISPATCHER`); always derive company membership from authenticated server identity—never trust a client-supplied `company_id` alone.
- **Canonical Units & Provenance:** Normalize weight to `kg`, volume to `m³`, distance to `metres`, duration to integer `seconds`, and times to UTC + company IANA timezone. Never silently overwrite, merge, delete, or geocode data; preserve original values, accepted values, actor, and timestamp.
- **Separate State Dimensions:** Never flatten job processing, solver outcome, verification state, and approval state into a single boolean; never convert malformed-data errors into solver infeasibility statuses.
- Keep core business logic and optimization pipelines **100% independent of external AI providers**, prioritize free and open-source tools, and avoid paid external APIs as required dependencies.
- Keep documentation synchronized whenever behavior, scope, interfaces, or architecture change.

## 5. Mathematical Optimization, AI & Reliability Rules

- **Solvers Calculate; AI Assists Only:** Mathematical models and optimization solvers compute solutions. Optional AI is restricted to non-executable drafts (column mapping, schema-guided constraint extraction with `source_quote` and explicit `ambiguities`, and grounded post-solve narration). AI must never write/execute solver code, alter results, invent KPIs, or determine correctness.
- **Independent Verification Gate:** Run deterministic pre-solve validation and verify returned routes, partition completeness (`assigned ∪ unassigned = selected`, zero duplicates, zero silent drops), fixed depots, compatibility, active capacities, time-window semantics (`HARD`/`SOFT`), shift/max-duration bounds, and recomputed objective values outside the solver (`SolutionVerifier`). Failed verification blocks display, approval, and export.
- **Explicit Infeasibility, Partiality & Local Diagnostics:** Surface `OPTIMAL`, `FEASIBLE`, `PARTIAL`, `INFEASIBLE`, `TIMEOUT_WITH_CANDIDATE`, `TIMEOUT_NO_CANDIDATE`, and `INVALID` transparently. Label counterfactual insertion checks as local to returned routes, never global proof.
- **Human Approval & Exact-Version Export:** Require explicit human resolution of unassigned orders and approval of an exact verified `PlanVersion` before PDF/XLSX export, dispatch handoff, or exception replanning. Any edit supersedes prior approval.
- **Privacy in Telemetry:** Avoid logging raw customer names, addresses, uploaded rows, or full prompts in OpenTelemetry traces by default.

## 6. Topic-to-Document Map

Consult the specific file(s) needed for your task:

- **Phase 2 Planning Baseline (`planning/`):**
  - Scope, stages, exclusions, roles/screens, open owner gates → [`planning/product-scope-and-plan.md`](planning/product-scope-and-plan.md)
  - Logical components, Mermaid flows, worker topology, state/security boundaries → [`planning/architecture.md`](planning/architecture.md)
  - Entities, canonical units, envelopes, status enums, `/api/v1` endpoints, invariants → [`planning/data-and-api-contracts.md`](planning/data-and-api-contracts.md)
  - Solver/OSRM benchmark protocol, verifier mutation suite, acceptance tests → [`planning/benchmark-and-acceptance.md`](planning/benchmark-and-acceptance.md)
- **Phase 2 Benchmarks (`benchmarks/`, consolidated in [`docs/benchmark-reference.md`](docs/benchmark-reference.md)):**
  - Owner §10 decision brief & Stage 2 `ExecutionEvent` draft → [`planning/phase-2-decision-brief.md`](planning/phase-2-decision-brief.md), [`planning/execution-event-policy.md`](planning/execution-event-policy.md)
  - Environment setup, lockfiles, OSRM/service checks → `benchmarks/phase-2/env/` ([`README.md`](benchmarks/phase-2/README.md))
  - OSRM road-matrix harness & results → `benchmarks/phase-2/matrix/`, [`road-matrix-report.md`](benchmarks/phase-2/results/matrix/road-matrix-report.md)
  - Solver comparison, verifier & results → `benchmarks/phase-2/solvers/`, [`solver-report.md`](benchmarks/phase-2/results/solvers/solver-report.md)
  - Queue integration & PostgreSQL/Valkey outbox recovery → `benchmarks/phase-2/queue/`, [`queue-report.md`](benchmarks/phase-2/results/queue/queue-report.md), [`queue-recovery-report.md`](benchmarks/phase-2/results/queue/queue-recovery-report.md)
  - Optional local LLM evaluation (`llama.cpp`, `orp-score-v3`) → `benchmarks/phase-2-llm/`, [`benchmark-guide.md`](benchmarks/phase-2-llm/benchmark-guide.md)
- **Phase 1 Technical Research (`research/`):**
  - OR fundamentals, LP/IP/MILP, and routing math (VRP/CVRP/VRPTW) → [`research/operations-research-fundamentals.md`](research/operations-research-fundamentals.md), [`research/logistics-optimization-problems.md`](research/logistics-optimization-problems.md)
  - Solver selection, metaheuristics, and open-source licensing → [`research/optimization-algorithms-solvers.md`](research/optimization-algorithms-solvers.md)
  - Data ingestion, road matrices, geocoding, and workstation feasibility → [`research/technical-feasibility.md`](research/technical-feasibility.md)
  - AI-assisted problem formulation, schema constraints, and traceability → [`research/ai-assisted-modeling.md`](research/ai-assisted-modeling.md)
  - Verification architecture, status interpretation, diagnostics, and auditability → [`research/verification-reliability.md`](research/verification-reliability.md)
- **Phase 1 Product & Market Research (`research/`):**
  - Operational challenges, target segments, competitors, and market alternatives → [`research/problem-market-research.md`](research/problem-market-research.md), [`research/customer-research.md`](research/customer-research.md), [`research/competitor-analysis.md`](research/competitor-analysis.md), [`research/existing-solutions.md`](research/existing-solutions.md)

## 7. Review & Delivery Checklist

Before concluding any task, explicitly verify and report:

- **Files Modified:** Exact list of created, edited, or deleted files.
- **Key Decisions:** Any design, modeling, or scope decisions and their rationale.
- **Checks Performed:** Exact tests, linters, schema checks, or verification runs actually executed after the final edit (never claim functionality works unless tested).
- **Limitations & Open Items:** Known gaps, unverified assumptions, or incomplete work.
