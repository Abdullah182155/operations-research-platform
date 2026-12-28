# Operations Research Platform (ORP)

A modular platform built on open-source optimization, data, and infrastructure dependencies for solving complex operational problems through Operations Research (OR), mathematical optimization, independent solution verification, and optional AI-assisted decision support.

## Vision & Product Direction

ORP is designed as a **complete, staff-facing logistics and distribution web platform** (Arabic/English with RTL/LTR), built in ordered engineering stages. **The stages define build order only; completing Stage 1 alone does not authorize customer outreach:**

1. **Stage 1 — Shared Foundations & Smart Dispatch / Route Optimization:** Company-scoped web foundations, canonical operational schemas, CSV/XLSX ingestion with traceable review, `lat/lon` coordinate-first intake, multi-depot constrained vehicle routing (`CVRPTW` + heterogeneous fleet + both Hard/Soft time windows + optional unassigned-order resolution + max duration), What-if scenario comparison, independent solution verification, optional local AI intake drafts, and human approval before PDF/XLSX export.
2. **Stage 2 — Dispatch Execution & Monitoring:** Dispatcher handoff via existing company channels, append-only staff-entered delivery/failure events, static-matrix estimated ETAs, approval-gated replanning, and planned-versus-recorded actual reporting. *Driver UI/GPS, customer portal/notifications, live traffic, and media POD capture are out of this release.*
3. **Stage 3 — Broader Logistics Integration & OR Expansion:** *Open for targeted research; no feature is approved as a release requirement yet.* Generic integration contracts, extra operational reports, named external connectors, and any second OR domain require separate research and owner approval.

See [`docs/planning-reference.md`](docs/planning-reference.md) for the consolidated Phase 2 baseline and [`planning/product-scope-and-plan.md`](planning/product-scope-and-plan.md#9-definition-of-complete-platform-before-customer-outreach) for the completion criteria before customer outreach.

> **Commercial discovery note:** The project owner has decided to complete the full agreed logistics and distribution platform before contacting logistics companies or conducting customer interviews. Desk research is documented; **market demand, customer fit, willingness to pay, and operational ROI remain unvalidated**.

## Core Principles

- **Operations Research first:** Mathematical optimization models and solvers calculate solutions; AI never invents or verifies mathematical results.
- **AI-optional core:** Business logic and optimization workflows work independently of external AI providers. Optional local AI is limited to reviewed draft column mapping, schema-guided constraint extraction, and grounded result narration.
- **Independent verification:** Every solver output must pass deterministic pre-solve checks and post-solve feasibility and objective verification before approval or export.
- **Human review:** Critical operational dispatch decisions, data corrections, unassigned-order resolution, and exception replanning require explicit human review and approval.
- **Modular and cost-conscious:** Maintain a clean modular monolith using free, open-source technologies without mandatory paid external APIs.

## Current Status

**Phase 2 — Planning & Architecture (Baseline Documented; Pending Owner Sign-Off & Benchmarks):**

- The Phase 2 planning package lives in [`planning/`](planning/) and is consolidated in [`docs/planning-reference.md`](docs/planning-reference.md).
- Phase 1 technical and product desk research remains retained in [`research/`](research/) and consolidated in [`docs/research-reference.md`](docs/research-reference.md).
- **Phase 3 (Implementation) is NOT yet authorized** pending owner decisions (`planning/product-scope-and-plan.md` §10), local solver/matrix benchmarks (`planning/benchmark-and-acceptance.md`), and legal/licensing reviews.

## Project Roadmap

1. **Phase 1 — Research & Discovery** *(Desk research documented in `research/` and consolidated in `docs/research-reference.md`; customer outreach deferred until full agreed platform completion)*
2. **Phase 2 — Planning & Architecture** *(Baseline documented in `planning/` and `docs/planning-reference.md`; open owner gates and local benchmarks remain before Phase 3 authorization)*
3. **Phase 3 — Implementation** *(Build order: Stage 1 foundations & dispatch/route optimization → Stage 2 execution & monitoring → Stage 3 only if scoped and approved)*
4. **Phase 4 — Evaluation & Improvement** *(Correctness, verifier mutation tests, security, resource benchmarks, E2E acceptance, and post-completion commercial outreach)*

## Technology Direction (Phase 2 Baseline)

- **Owner-Approved Stack Direction:** **FastAPI** (backend API/services), **PostgreSQL** (authoritative source of truth), **Celery + Valkey (`BSD-3-Clause`)** *(over Redis 7.4+/8 for async job queue transport using `redis-py` / `redis://` wire compatibility unless native `valkey://` is verified for pinned versions; exact versions pinned and integration-tested in Phase 2)*, and **React + TypeScript + Vite** (staff web SPA). Architecturally supports both shared multi-tenant and per-company installs.
- **Candidates Pending Benchmarks / Final Approval:** Local **OSRM** over a scoped Cairo-area/Egypt OSM extract (`MatrixProvider`), **Google OR-Tools / PyVRP / VROOM** (`SolverAdapter` benchmark — noting `OR-Tools` is currently the only OSS candidate natively covering Soft TW + total route span), and optional **Ollama / llama.cpp** (`LLMProvider`).

## Documentation Map

- **Phase 2 Benchmark Reference (Consolidated Evidence & Structure):** [`docs/benchmark-reference.md`](docs/benchmark-reference.md)
- **Phase 2 Planning Context (Default for Planning & Pre-Implementation):** [`docs/planning-reference.md`](docs/planning-reference.md)
- **Phase 1 Research Context:** [`docs/research-reference.md`](docs/research-reference.md)
- **Coding Agent Instructions:** [`AGENTS.md`](AGENTS.md)
- **Phase 2 Planning Baseline (`planning/`):**
  - [`product-scope-and-plan.md`](planning/product-scope-and-plan.md) — Product scope, stages, exclusions, operating rules, roles/screens, open decisions, outreach gates
  - [`architecture.md`](planning/architecture.md) — Modular monolith components, architecture/sequence/deployment diagrams, state boundaries, security/privacy
  - [`data-and-api-contracts.md`](planning/data-and-api-contracts.md) — Logical ER model, canonical units, envelopes, status vocabularies, `/api/v1` resource map, invariants
  - [`benchmark-and-acceptance.md`](planning/benchmark-and-acceptance.md) — Solver/OSRM benchmarks, verifier mutation tests, security/AI/resource/E2E acceptance gates
  - [`phase-2-decision-brief.md`](planning/phase-2-decision-brief.md) — Consolidated PR #7 / PR #9 evidence brief mapped to §10 owner decisions
  - [`execution-event-policy.md`](planning/execution-event-policy.md) — Draft Stage 2 `ExecutionEvent` transition, role, and compensating-reversal policy
- **Phase 2 Benchmarks (`benchmarks/`):**
  - [`phase-2/README.md`](benchmarks/phase-2/README.md) — Solver (`solvers/`), OSRM matrix (`matrix/`), queue/outbox recovery (`queue/`), and env/lockfiles (`env/`)
  - [`phase-2-llm/benchmark-guide.md`](benchmarks/phase-2-llm/benchmark-guide.md) — Optional `llama.cpp` LLM evaluation (`288` balanced EN/AR/EG/mixed cases, `orp-score-v3`)
- **Technical Research (`research/`):**
  - [`operations-research-fundamentals.md`](research/operations-research-fundamentals.md) — OR fundamentals, LP/IP/MILP, NP-hardness, exact vs. heuristic methods
  - [`logistics-optimization-problems.md`](research/logistics-optimization-problems.md) — VRP, CVRP, VRPTW, optional visits, and heterogeneous fleet formulations
  - [`optimization-algorithms-solvers.md`](research/optimization-algorithms-solvers.md) — Open-source solver evaluation, trade-offs, and licenses
  - [`technical-feasibility.md`](research/technical-feasibility.md) — Data ingestion, road matrices, geocoding, hardware assumptions, and risks
  - [`ai-assisted-modeling.md`](research/ai-assisted-modeling.md) — Schema-guided AI intake, traceability, and provider independence
  - [`verification-reliability.md`](research/verification-reliability.md) — Pre-solve checks, OR-Tools status mapping, and independent verification
- **Product & Market Research (`research/`):**
  - [`problem-market-research.md`](research/problem-market-research.md) — Operational dispatch challenges and decision roles
  - [`customer-research.md`](research/customer-research.md) — Candidate segments, buyers, requirements, and adoption barriers
  - [`competitor-analysis.md`](research/competitor-analysis.md) — OptimoRoute, Routific, Onfleet, and ORTEC comparison
  - [`existing-solutions.md`](research/existing-solutions.md) — Spreadsheets, basic planners, specialist dispatch tools, TMS, and in-house systems

## License

Proprietary — All Rights Reserved *(provisional commercial license subject to final review alongside OSM ODbL review—required before Phase 3 map/export persistence freeze and again before commercial distribution—and third-party dependency checks).*
