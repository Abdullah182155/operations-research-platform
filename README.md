# Operations Research Platform (ORP)

An extensible, open-source-first platform for solving complex operational problems through Operations Research (OR), mathematical optimization, independent solution verification, and optional AI-assisted decision support.

## Vision & Product Direction

ORP is designed to be a **complete logistics and distribution platform**, not a single isolated routing feature. By user direction, the platform is implemented in ordered stages—**where stages define engineering build order only, and completing Stage 1 alone does not authorize customer outreach**:

1. **Stage 1 (Build Order 1) — Shared Foundations & Smart Dispatch / Route Optimization:** Canonical operational schemas, CSV/Excel ingestion, constrained vehicle routing (`CVRPTW` + extensions), independent solution verification, What-If scenario comparison, optional schema-guided AI intake, and human approval.
2. **Stage 2 (Build Order 2) — Dispatch Execution & Live Monitoring:** Driver-ready route handoff, execution visibility and ETA updates, proof-of-delivery tracking, and exception re-planning *(exact interface/depth open for Phase 2 scope lock and further research)*.
3. **Stage 3 (Build Order 3) — Broader Logistics Integration & Multi-Problem OR Expansion:** Multi-depot/extended routing rules, business-system integration paths (API/ERP/order handoff), operational KPI reporting, and modular support for additional OR domains *(exact modules open for Phase 2 scoping/research)*.

See [`docs/ORP-ENGINEERING-REFERENCE.md`](docs/ORP-ENGINEERING-REFERENCE.md#1-product-purpose-scope--user-direction) for the full scope table and **Completion Criteria Before Customer Outreach**.

> **Commercial Discovery Note (User Direction):** The project owner has decided to complete the **full agreed logistics and distribution platform** (Stages 1–3 as formally locked in Phase 2) before contacting logistics companies or conducting customer interviews. Desk research is documented, while **market demand, customer fit, willingness to pay, and operational ROI remain unvalidated**.

## Core Principles

- **Operations Research First:** Mathematical optimization models and solvers calculate solutions; AI never invents or verifies mathematical results.
- **100% AI-Optional Core:** Business logic and optimization workflows work independently of external AI providers, with optional AI limited to schema-guided problem formulation.
- **Independent Verification:** Every solver output must pass deterministic pre-solve validation and post-solve feasibility/objective checks before display.
- **Human-in-the-Loop:** Critical operational dispatch decisions require explicit human review and approval.
- **Modular & Cost-Conscious:** Maintain a clean modular monolith using free, open-source technologies without mandatory paid external APIs.

## Current Status

**Phase 1 (Research & Discovery): Desk research documented; next phase is `Phase 2 — Planning & Architecture`.**

- Technical and product/market desk research reports are retained in [`research/`](research/).
- Engineering consolidation and Phase 2 starting context live in [`docs/ORP-ENGINEERING-REFERENCE.md`](docs/ORP-ENGINEERING-REFERENCE.md).
- Coding agent workflow and rules live in [`AGENTS.md`](AGENTS.md).

## Project Roadmap

1. **Phase 1 — Research & Discovery** *(Desk research documented; customer outreach deferred until the full agreed logistics and distribution platform is complete by user direction)*
2. **Phase 2 — Planning & Architecture** *(Next: full-platform scope lock across Stages 1–3, completion criteria verification, stack selection, interfaces, and local benchmarks)*
3. **Phase 3 — Implementation** *(Build order: Stage 1 foundations & dispatch/route optimization → Stage 2 execution & monitoring → Stage 3 broader logistics integration & OR expansion)*
4. **Phase 4 — Evaluation & Improvement** *(End-to-end verification, solution quality, performance benchmarks, and—once the full agreed platform is complete—field outreach with logistics companies)*

## Candidate Technology Direction *(Not Yet Formally Approved)*

The technologies identified during Phase 1 desk research remain **candidates/recommendations** pending local benchmarking and formal Phase 2 architecture sign-off:

- **Architecture Candidate:** Python modular monolith with asynchronous background job workers and canonical Pydantic domain schemas.
- **Primary Optimization Candidate:** Google OR-Tools (`Apache-2.0`) behind a solver-agnostic `SolverAdapter` interface (with PyVRP and VROOM as routing alternatives/benchmarks, and HiGHS/SCIP for future general LP/MILP modules).
- **Road Matrix Candidate:** Self-hosted regional OSRM (`BSD-2-Clause`) behind a `MatrixProvider` abstraction, with `lat/lon` coordinate-first intake.

## Documentation & Research Map

- **Default Engineering Context:** [`docs/ORP-ENGINEERING-REFERENCE.md`](docs/ORP-ENGINEERING-REFERENCE.md)
- **Coding Agent Instructions:** [`AGENTS.md`](AGENTS.md)
- **Technical Research (`research/`):**
  - [`operations-research-fundamentals.md`](research/operations-research-fundamentals.md) — OR fundamentals, LP/IP/MILP, NP-hardness, exact vs. heuristic methods
  - [`logistics-optimization-problems.md`](research/logistics-optimization-problems.md) — VRP, CVRP, VRPTW, optional visits, and heterogeneous fleet formulations
  - [`optimization-algorithms-solvers.md`](research/optimization-algorithms-solvers.md) — Open-source solvers evaluation, trade-offs, and licenses
  - [`technical-feasibility.md`](research/technical-feasibility.md) — Data ingestion, road matrices, geocoding, hardware assumptions, and risks
  - [`ai-assisted-modeling.md`](research/ai-assisted-modeling.md) — Schema-guided AI intake, traceability, and provider independence
  - [`verification-reliability.md`](research/verification-reliability.md) — Pre-solve checks, OR-Tools status mapping, and independent verification
- **Product & Market Research (`research/`):**
  - [`problem-market-research.md`](research/problem-market-research.md) — Operational dispatch challenges and decision roles
  - [`customer-research.md`](research/customer-research.md) — Candidate segments, buyers, requirements, and adoption barriers
  - [`competitor-analysis.md`](research/competitor-analysis.md) — OptimoRoute, Routific, Onfleet, and ORTEC comparison
  - [`existing-solutions.md`](research/existing-solutions.md) — Spreadsheets, basic planners, specialist dispatch tools, TMS, and in-house systems

## License

To be determined.
