# Operations Research Platform (ORP)

An extensible, open-source-first platform for solving complex operational problems through Operations Research (OR), mathematical optimization, independent solution verification, and optional AI-assisted decision support.

## Vision & Product Direction

ORP is designed as a **complete logistics and distribution platform**, built in ordered engineering stages. The stages define build order only; completing Stage 1 alone does not authorize customer outreach:

1. **Stage 1 — Shared Foundations & Smart Dispatch / Route Optimization:** Canonical operational schemas, CSV/Excel ingestion, multi-depot constrained vehicle routing (`CVRPTW` + extensions), independent solution verification, optional schema-guided AI intake, and human approval. What-if scenario comparison remains proposed pending a scope decision.
2. **Stage 2 — Dispatch Execution & Monitoring:** Staff-entered delivery status and exception events, static-matrix ETA estimates, approval-gated replanning, and planned-versus-recorded reporting. Driver UI/GPS, customer portal and notifications, and live traffic are out of this release.
3. **Stage 3 — Broader Logistics Integration & OR Expansion:** Scope remains open for targeted research. Generic integration contracts, additional operational reports, and any further optimization domains are proposals, not approved release requirements. Named external connectors and a second OR domain require separate research and approval.

See [`docs/ORP-ENGINEERING-REFERENCE.md`](docs/ORP-ENGINEERING-REFERENCE.md#1-product-purpose-scope--user-direction) for the full scope table and completion criteria before customer outreach.

> **Commercial discovery note:** The project owner has decided to complete the full agreed logistics and distribution platform before contacting logistics companies or conducting customer interviews. Desk research is documented; market demand, customer fit, willingness to pay, and operational ROI remain unvalidated.

## Core Principles

- **Operations Research first:** Mathematical optimization models and solvers calculate solutions; AI never invents or verifies mathematical results.
- **AI-optional core:** Business logic and optimization workflows work independently of external AI providers. Optional AI is limited to schema-guided problem formulation.
- **Independent verification:** Every solver output must pass deterministic pre-solve validation and post-solve feasibility and objective checks before display.
- **Human review:** Critical operational dispatch decisions require explicit human review and approval.
- **Modular and cost-conscious:** Maintain a clean modular monolith using free, open-source technologies without mandatory paid external APIs.

## Current Status

**Phase 2 — Planning & Architecture:** A reviewable planning package has been prepared in [`docs/phase-2/`](docs/phase-2/). Phase 1 desk research remains the evidence base; solver, matrix, LLM, deployment, and licensing choices identified as candidates are not presented as measured or approved selections. Phase 3 implementation has not been authorized by the planning documents.

- Technical and product/market desk research reports are retained in [`research/`](research/).
- Engineering consolidation and Phase 2 starting context live in [`docs/ORP-ENGINEERING-REFERENCE.md`](docs/ORP-ENGINEERING-REFERENCE.md).
- Phase 2 scope, architecture, domain/API contracts, and benchmark/acceptance plans live in [`docs/phase-2/ORP-PHASE-2-PLAN.md`](docs/phase-2/ORP-PHASE-2-PLAN.md), [`docs/phase-2/ORP-ARCHITECTURE.md`](docs/phase-2/ORP-ARCHITECTURE.md), [`docs/phase-2/ORP-DATA-AND-API-CONTRACTS.md`](docs/phase-2/ORP-DATA-AND-API-CONTRACTS.md), and [`docs/phase-2/ORP-BENCHMARK-AND-ACCEPTANCE.md`](docs/phase-2/ORP-BENCHMARK-AND-ACCEPTANCE.md).
- Coding agent workflow and rules live in [`AGENTS.md`](AGENTS.md).

## Project Roadmap

1. Research & Discovery
2. Planning & Architecture
3. Implementation
4. Evaluation & Improvement

## Documentation & Research Map

- **Default Engineering Context:** [`docs/ORP-ENGINEERING-REFERENCE.md`](docs/ORP-ENGINEERING-REFERENCE.md)
- **Coding Agent Instructions:** [`AGENTS.md`](AGENTS.md)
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

To be determined.
