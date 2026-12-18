# ORP Research Reference

**Document Purpose:** Historical **Phase 1 (Research & Discovery)** consolidated desk-research baseline for Operations Research Platform (ORP).  
**Last Updated:** 2026-12-18

**Current Phase & Hierarchy:** **Phase 2 — Planning & Architecture**. For active Phase 2 scope, architecture, contracts, benchmarks, and Phase 3 implementation work, use [`planning-reference.md`](planning-reference.md) and [`planning/`](../planning/) as the default, authoritative context (per [`AGENTS.md`](../AGENTS.md)).

> **Phase 1 vs. Phase 2 Hierarchy:** This file preserves Phase 1 desk research. Where the Phase 2 package ([`planning-reference.md`](planning-reference.md) and [`planning/product-scope-and-plan.md`](../planning/product-scope-and-plan.md)) records narrower scope exclusions or subsequent owner decisions, **the Phase 2 baseline governs**.

---

## 1. Product Purpose, Scope & User Direction

**Operations Research Platform (ORP)** is intended to be a commercial, extensible platform that helps organizations transform operational challenges into structured mathematical models, compute optimized plans with mathematical solvers, verify feasibility independently, and keep critical operational decisions under human control.

The initial target industry is **Logistics & Distribution**.

### Recorded User Direction (Not Research Findings)

The project owner has explicitly established the following strategic directions:

1. **Full Logistics Platform Vision (Built in Stages):** ORP is **not** a single route-optimization utility or isolated MVP tool. It is intended to become a **complete logistics and distribution platform** built in ordered engineering stages:
   - **Stage 1 (Build Order 1 — Shared Foundations & Smart Dispatch / Route Optimization):** Shared domain/platform foundations plus constrained dispatch and route optimization.
   - **Stage 2 (Build Order 2 — Dispatch Execution & Monitoring):** Staff-entered execution status, static-matrix ETA estimates, and approval-gated exception replanning.
   - **Stage 3 (Build Order 3 — Broader Logistics Integration & OR Expansion):** Scope remains open for targeted research. Generic integration contracts, additional operational reports, and further optimization domains are proposals, not approved release requirements.
   - **Stages Are Build Order Only:** Dividing implementation into Stages 1–3 governs engineering sequence and modularity; **completing Stage 1 alone does NOT authorize customer outreach**.
2. **Build-Full-Platform-First Commercial Sequence:** The user has explicitly decided **not** to contact logistics companies or conduct customer interviews before completing the **full agreed logistics and distribution platform**. Customer outreach begins only after the agreed platform scope passes its completion criteria.
3. **Evidence Boundary:** Because no primary customer interviews, historical company-data trials, or live deployments have been conducted, **market demand, customer fit, willingness to pay, pricing acceptance, and operational ROI are NOT validated**. Future agents and documents must never present desk-research hypotheses or vendor claims as validated customer evidence.
4. **Hardware & Cost Constraints:** Development targets free and open-source software capable of running on a single developer workstation (Windows + WSL2, 16 GB RAM, Intel Core i7-6810, 4 GB VRAM GPU, 50–100 GB available disk) without mandatory paid APIs or external AI vendor lock-in.

### Full Logistics Platform Scope & Completion Criteria (Before Customer Outreach)

Grounded strictly in the Phase 1 research reports, the planned full platform covers the modules below. Items marked **Open (Phase 2)** require formal scoping or additional targeted research before implementation—they are **not** pre-approved requirements:

| Build Stage | Planned Modules (Research-Grounded) | Open Decisions / Needs Further Research (Phase 2) |
| :--- | :--- | :--- |
| **Stage 1: Shared Foundations & Smart Dispatch / Route Optimization** | Canonical domain schemas; CSV/Excel order/fleet/depot ingestion (`lat, lon` primary intake); multi-depot `CVRPTW` with heterogeneous fleet + Hard/Soft time windows + optional/unassigned orders + max route duration; What-if scenario comparison; deterministic input validation & pre-solve diagnostics; `MatrixProvider` abstraction; async job execution; 5-layer `SolutionVerifier`; optional schema-guided AI formulation assistant; human review/approval gate. | Pinned package versions & `Celery`/`Valkey`/`redis-py` queue integration test; local `OR-Tools`/`PyVRP`/`VROOM` & OSRM benchmarks; objective policy; soft-window lateness cap/penalty defaults; coordinate map-pin UX. *(Direction settled: FastAPI, PostgreSQL, Celery+Valkey, React+TS+Vite.)* |
| **Stage 2: Dispatch Execution & Monitoring** | Dispatcher handoff through existing company channels; staff-entered status/progress events; static-matrix ETA estimates + buffer labelled as estimates; failed-delivery reason; approved re-planning of remaining deliveries; planned-vs-recorded actual and exception reporting. | Stage 2 `ExecutionEvent` transition/role/compensating-event policy (required before Stage 2 coding). Media POD, driver UI, GPS, customer notifications, live traffic, and driver messaging are excluded from this release. |
| **Stage 3: Broader Logistics Integration & OR Expansion** | No additional feature is approved yet. | Generic integration contracts, additional operational reports, and new OR domains remain deferred/open for targeted research and owner approval. Named connectors and extended routing variants are not approved requirements. OSM ODbL review is required before Phase 3 map/export persistence freeze and prior to commercial distribution *(provisional software license: `Proprietary — All Rights Reserved`)*. |

#### Completion Criteria Before Customer Outreach

Customer outreach and interviews remain blocked until **all four** criteria below are met:

1. **Formal Phase 2 Scope Lock:** Every open item in the table above is resolved or explicitly scoped into/out of the agreed Full Logistics Platform release specification.
2. **All Agreed Platform Modules Built & Integrated:** Stages 1, 2, and 3 modules included in the locked Phase 2 specification are implemented and integrated within the modular monolith.
3. **Verified Mathematical & Technical Reliability:** Pre-solve checks, `SolutionVerifier`, explicit infeasibility/timeout handling, and controlled local benchmarks (solvers + matrix engine) pass on representative test suites.
4. **End-to-End Operational Readiness:** The complete flow—intake → validation → modeling → optimization → independent verification → human approval → execution/monitoring → reporting—runs reliably end-to-end without paid-API or external-AI lock-in.

---

## 2. Proposed End-to-End Logistics Workflow

ORP's target operational pipeline separates intake, optimization, verification, and operational execution:

1. **Data Intake:** Import orders, depots, vehicles, and operating constraints via structured CSV/Excel uploads or UI forms (plus an optional AI natural-language formulation assistant).
2. **Deterministic Validation & Pre-Checks:** Validate schemas, units, coordinates, time-window bounds, and matrices; detect obvious constraint conflicts before invoking a solver.
3. **Structured Problem Modeling:** Populate canonical internal problem definitions decoupled from specific solver libraries and AI providers.
4. **Mathematical Optimization:** Run candidate routing/OR solvers asynchronously to generate feasible or partial plans within configured time/search limits.
5. **Independent Verification:** Re-simulate every returned route and recompute all constraints and objective terms independently outside the solver.
6. **Human Review & Approval:** Present verified plans, KPIs, and unassigned-order explanations to the operator/dispatcher for explicit review, overrides, and approval before operational dispatch.
7. **Execution & Monitoring *(Stage 2 Build Order)*:** Support staff route handoff via existing channels, append-only staff-entered execution/failure events, static-matrix ETA estimates, and approval-gated exception re-planning (media POD and driver/GPS feeds are excluded from the Phase 2 baseline).

---

## 3. Core OR Concepts & Routing Models

### 3.1 Optimization Foundations
- **Model Classes:**
  - **Linear Programming (LP):** Continuous decision variables with linear objective/constraints (fast in practice via Simplex—worst-case exponential—and polynomial-time worst-case guarantees via Interior-Point methods).
  - **Integer / Mixed-Integer Linear Programming (IP / MILP):** Discrete/binary decisions mixed with continuous variables (NP-hard in general). Core mathematical framing for routing (`x` arc decisions + arrival-time variables).
- **Exact vs. Heuristic Methods:**
  - **Exact Methods** (Branch & Bound / Cut / Price) prove global optimality or infeasibility and report optimality gaps, but typically degrade rapidly as NP-hard routing instances scale.
  - **Heuristic & Metaheuristic Methods** (constructive heuristics + Guided Local Search, Iterated Local Search, Tabu Search) trade optimality proofs for high-quality feasible routes within interactive time budgets.

### 3.2 Logistics Routing Baseline (CVRPTW + Practical Extensions)
- **VRP → CVRP → VRPTW Progression:**
  - **VRP:** Multi-vehicle route assignment and stop sequencing minimizing total cost.
  - **CVRP:** Adds vehicle capacities ($Q$) and customer demands ($q_i$). Standard capacity-cut and MTZ formulations assume strictly positive demands ($q_i > 0$); if zero-demand stops ($q_i = 0$) are permitted, explicit DFJ connectivity cuts or validated positive time propagation ($s_i + t_{ij} > 0$) are required to prevent disconnected zero-demand subtours.
  - **VRPTW:** Adds customer time windows $[e_i, l_i]$, service durations $s_i$, early-arrival waiting (`slack`), and shift bounds. Formal MILP models must separate departure depot node ($0$) from return depot node ($n+1$) (or per-vehicle start/end times) to avoid contradictory round-trip depot inequalities.
- **Essential MVP Modeling Extensions (Research Recommendation):**
  - **Optional / Unassigned Orders (`AddDisjunction` / $y_i \in \{0,1\}$):** Prevents complete solve failure on overloaded days; requires conditional MTZ bounds ($q_i y_i \le u_i \le Q y_i$) so oversized orders do not force global infeasibility. Maximizing served orders strictly requires either a **lexicographic objective** or calibrating drop penalties $\lambda_i$ above all dispatch cost terms (including vehicle fixed costs $F_k$).
  - **Heterogeneous Vehicle Fleets:** Vehicle-indexed capacities $Q_k$, fixed dispatch costs $F_k$, shift windows $[e_{0,k}, l_{0,k}]$, max route durations $D_{\max,k}$, and compatibility sets $N_k$ ($V_k = \{0\} \cup N_k \cup \{n+1\}$).
  - **Multi-Dimensional Capacity & Multi-Depot (MDVRP):** Weight + volume constraints and multiple hubs (`starts[k]`/`ends[k]`) are important extension points.

---

## 4. Solver Options & Research Recommendation

*Status: All solver choices below remain **research recommendations / candidates** and have **NOT yet been benchmarked locally** on ORP datasets or target hardware.*

| Candidate | Core Engine | License (Commercial Fit) | Primary Strengths | Key Limitations |
| :--- | :--- | :--- | :--- | :--- |
| **Google OR-Tools** *(Primary MVP Candidate)* | CP + First Solution + GLS/Metaheuristics; also CP-SAT, Glop/PDLP, MathOpt | **Apache 2.0** | One Python suite (`pip install ortools`) covering CVRPTW routing, CP-SAT scheduling, and LP/MILP wrappers for future OR modules. | C++-wrapped routing API (`pywrapcp`); route quality vs. PyVRP needs local benchmarking. |
| **PyVRP** | C++ core with **Iterated Local Search (ILS)** (originated from HGS-CVRP) | **MIT** | Clean Python `Model` API; strong academic benchmark lineage across rich VRP variants. | VRP-only (no general LP/MILP/CP engine). |
| **VROOM (`pyvroom`)** | Lightweight C++20 VRP heuristics | **BSD-2-Clause** | Fast execution; tight OSRM/Valhalla/ORS integration; automatic `unassigned` output. | Fixed VRP schema; VRP-only. |
| **Timefold Community** | Construction + Local Search (**JVM: Java/Kotlin**) | **Apache 2.0** (Enterprise tier is paid) | Strong JVM modeling for routing + scheduling. | Official Python wrapper repo archived Oct 2025; advanced scaling features gated in paid Enterprise edition. |
| **HiGHS / SCIP** | Exact LP / MILP / CIP (Branch & Cut / Price) | **MIT** (Apache 2.0 w/ HiPO) / **Apache 2.0** (v8.0.3+ core) | Strong exact solvers for future non-routing OR domains (allocation, network design, facility location). | Literature indicates poor scaling on larger interactive CVRPTW instances; SCIP suite builds require auditing bundled dependency licenses. |

**Current Recommendation:** Target **Google OR-Tools** as the primary MVP candidate behind a solver-agnostic **`SolverAdapter` interface**, allowing Phase 2/3 benchmarking and pluggable substitution of **PyVRP** or **VROOM** without rewriting domain logic.

---

## 5. Feasibility & Architecture Recommendations

*Status: Architectural candidates pending formal design approval in Phase 2.*

1. **Modular Monolith (No Premature Microservices):** Keep API, canonical domain models, background optimization workers, matrix providers, solver adapters, and verifiers inside a single deployable backend with strict internal boundaries (`ProblemDefinition` → `MatrixProvider` → `SolverAdapter` → `SolutionVerifier` → `ExplanationBuilder`).
2. **Async Background Job Execution:** Optimization runs can take seconds to minutes and are CPU-bound; execute solves asynchronously (e.g., worker process pool + persistent job state and immutable scenario snapshots) so HTTP requests never block.
3. **Excel/CSV Ingestion & Canonical Data:** Parse tabular files (`openpyxl`/`pandas`), validate row/cross-field constraints (`Pydantic`), and standardize internal integer units (e.g., seconds, grams/scaled units) shared identically by solvers and verifiers.
4. **Road Distance/Time Matrices & Geocoding:**
   - **Primary Candidate:** Self-hosted regional **OSRM** (BSD-2-Clause) over scoped city/country OpenStreetMap extracts. Note: `osrm-routed` defaults to `--max-table-size=100` **locations** per `/table` request (up to $100 \times 100 = 10{,}000$ entries by default), whereas 500 delivery stops + 1 depot = **501 locations** ($501 \times 501 = 251{,}001$ cells; or $500 \times 500 = 250{,}000$ if depot is included in 500), requiring `--max-table-size` override or deterministic sub-matrix batching. RAM/disk requirements depend on extract/profile/options and **have not been benchmarked on the target workstation**. OSM data carries **ODbL** attribution and potential Share-Alike obligations (`Produced Work` vs. `Derivative Database`, depending on output form and reusability) requiring legal review before Phase 3 map/export persistence freeze and prior to commercial distribution.
   - **Prototyping Option Only:** **OpenRouteService (ORS)** public API limits matrices to 3,500 elements plus daily/per-minute account quotas; its self-hosted backend repo is **GPL-3.0**.
   - **Unit-Test Fallback:** Haversine + circuity factor (not accurate enough for production ETAs).
   - **Geocoding Constraint:** Public **Nominatim** limits queries to $\le 1\text{ req/sec}$, restricts bulk jobs to minor one-off tasks under strict caching/single-thread rules, and prohibits systematic queries and resale. **MVP intake should require `lat, lon` coordinates as the primary input.**

---

## 6. AI Boundaries & Formulation Safeguards

Per `AGENTS.md` and `ai-assisted-modeling.md`:

- **100% AI-Optional Architecture:** All business logic, CSV/Excel intake, structured UI modeling, optimization, and verification must operate without any AI/LLM call or paid external API.
- **Schema-Guided Intake Only (No Raw Code Generation):** If enabled, AI acts strictly as a formulation assistant translating natural language into **pre-engineered Pydantic / JSON Schema templates**—never generating or executing raw Python/solver code.
- **Semantic Limits & Traceability:** Schema validation enforces types and structure, **not** business-intent correctness. Every AI-extracted rule must record `ConstraintTrace` metadata (`rule_id`, `source_quote`, `constraint_type`, `parameters`), flag `ambiguities` instead of guessing, and pass through a **mandatory human preview/confirmation gate** before solving.
- **Provider Independence:** Any optional LLM support (local or BYOK) must sit behind a thin `LLMProvider` adapter.

---

## 7. Reliability & Independent Verification Requirements

1. **Pre-Solve Validation & Diagnostics:** Reject malformed inputs ($e_i > l_i$, negative/NaN matrix cells, duplicate IDs) and surface deterministic pre-solve conflicts immediately (single-order capacity overload, aggregate deficit, depot-unreachable time windows, vehicle incompatibility).
2. **Explicit Solver Status Mapping:** Interpret all official OR-Tools `RoutingSearchStatus` codes (`0`–`7`, including `ROUTING_OPTIMAL = 7` added in v9.9) into clear platform statuses (`OPTIMAL`, `FEASIBLE`, `PARTIAL`, `INFEASIBLE`, `TIMEOUT`, `INVALID`).
3. **Independent `SolutionVerifier` (Hard Gate):** Re-simulate every returned route from raw inputs completely outside the solver:
   - Partition completeness (`assigned ∪ unassigned = all input orders`, zero duplicate visits, zero dropped mandatory orders).
   - Cumulative capacities ($\le Q_k$), arrival/waiting/departure/depot-return timelines ($\in [e_i, l_i]$), and max shift durations ($\le D_{\max,k}$).
   - Full objective recomputation (travel costs + vehicle fixed costs + drop penalties + configured soft/span costs) using identical integer scaling.
4. **Unassigned-Order Explanations:** Combine pre-solve deterministic checks with post-solve counterfactual insertion tests, explicitly labeling insertion failures as local to the returned routes rather than proof of global impossibility.
5. **Reproducibility & Auditability:** Persist canonical input snapshots, SHA-256 matrix hashes, solver versions, and exact `RoutingSearchParameters` fields (noting `RoutingSearchParameters` does **not** expose `random_seed`, and wall-clock `time_limit` cutoffs can vary under CPU load).
6. **Human Approval Gate:** Require explicit human review/approval before dispatching routes or executing critical operational actions.

---

## 8. Product / Market Landscape & Unverified Gaps

*All items below come from public desk research and vendor pages; **no primary customer interviews or hands-on product trials were conducted**.*

- **Operational Pain Points Hypothesized (`problem-market-research.md`):** Multi-order vehicle assignment under capacity/time/service-time rules, fixed-zone rigidity vs. daily volume swings, narrow time windows, vehicle/driver matching, real-time disruptions making static plans stale, and low execution visibility.
- **Target Segments & Decision Roles (`customer-research.md`):** Candidate segments include local/regional parcel/courier firms, food/beverage/grocery/wholesale distributors, own-fleet retailers/e-commerce, field-service fleets, and large 3PLs. Operational classification (daily stops, depots, vehicles, dispatchers) is preferred over generic headcount cutoffs (`"small/medium/large"`). Typical roles hypothesized: dispatcher/drivers (daily users), fleet/transport manager (operational owner), owner/GM/ops director + IT/finance (buyers).
- **Competitor Landscape (`competitor-analysis.md`):**  
  *Dated Pricing & Feature Snapshot (Accessed 12 December 2026):* Public pricing, plan tiers, and feature limits below reflect a **dated desk-research snapshot from 12 December 2026** and **must be reconfirmed directly with each vendor before any commercial comparison or decision**.
  - **OptimoRoute:** Broad planning/scheduling constraints + tracking/driver app/POD + API; snapshot of public annual pricing listed Lite `$35.10` / Pro `$44.10` per driver/month (as of 12 December 2026; reconfirm).
  - **Routific:** Delivery routing with configurable soft/strict constraints + tracking/POD + integrations; snapshot listed a free tier up to 100 orders/month and paid plans from `$150/month` up to 1,000 orders (as of 12 December 2026; reconfirm).
  - **Onfleet:** Strong last-mile dispatch, auto-dispatch (higher plans), driver app, tracking/ETA, POD + route optimization; snapshot listed Launch `$619/month` (up to 2,500 deliveries/month) and Scale `$1,349/month` (5,000) (as of 12 December 2026; reconfirm).
  - **ORTEC:** Enterprise-oriented route optimization portfolio (capacity, windows, live traffic, dynamic routing); pricing, deployment scale, and integration terms remain **Not publicly verified**.
  - *Strategic Implication:* Core constrained routing already exists in market tools (alongside execution/tracking/POD). Any competitive edge in affordability, local maps/workflows, explainability, or full-platform integration remains an **untested hypothesis**.
- **Existing Alternatives (`existing-solutions.md`):** Spreadsheets/manual dispatch, basic mapping tools, specialist VRP/dispatch SaaS, broader TMS platforms, and custom in-house systems. Industry articles report cost, resource/data issues, and implementation effort as adoption barriers, though cited survey/study samples are directional/qualitative only.

---

## 9. Decision Ledger (Directed vs. Recommended vs. Unresolved)

### A. Decisions Directed by the User
- Position ORP as a **full logistics & distribution platform** built in ordered stages (shared foundations + dispatch/route optimization → execution & monitoring → broader logistics integration & OR expansion).
- Complete the **full agreed logistics and distribution platform** (per the Completion Criteria in §1) **before** approaching logistics companies or conducting customer interviews; completing Stage 1 alone does not authorize outreach.
- Keep the platform cost-conscious (free/open-source first, no mandatory paid external APIs or AI vendor lock-in).
- Maintain strict separation between AI assistance and deterministic mathematical solving + independent verification.

### B. Research Recommendations (Candidates Pending Phase 2 Approval)
- Core optimization baseline for Stage 1: **CVRPTW + heterogeneous fleet + optional/unassigned orders + max duration**.
- Primary solver candidate: **Google OR-Tools** behind a solver-agnostic `SolverAdapter` (benchmarking against **PyVRP** / **VROOM**).
- Architecture candidate: Python-based **modular monolith** with async background job execution and canonical Pydantic schemas.
- Road matrix candidate: self-hosted scoped regional **OSRM** via a `MatrixProvider` abstraction; coordinate-first intake.
- Verification candidate: deterministic 5-layer pipeline with a mandatory **`SolutionVerifier`** gate.

### C. Remaining Decisions and Gates *(Aligned with Phase 2 Baseline in [`planning-reference.md`](planning-reference.md) §7)*
1. **Scope status (`Stage 1`–`Stage 3`):** Detailed release scope lives in [`planning/product-scope-and-plan.md`](../planning/product-scope-and-plan.md). Owner confirmed **Stage 1 multi-depot, What-if scenario comparison, and Hard + Soft time windows** on 2026-12-18; driver UI, customer portal, GPS, live traffic, media POD, named connectors, and a second OR domain are excluded, and Stage 3 remains open for targeted research.
2. **Technology status (Approved vs. Open):** `FastAPI`, `PostgreSQL`, `Valkey (BSD-3-Clause)` (approved 2026-12-18 over Redis 7.4+ `RSALv2/SSPLv1` and Redis 8+ tri-license `RSALv2/SSPLv1/AGPLv3`), `React + TypeScript + Vite` (approved 2026-12-18), and architectural support for both shared multi-tenant and per-company hosting (approved 2026-12-18) are settled directions; exact pinned versions/client scheme (`Celery`/`kombu`/`redis-py` integration test), OSRM configuration, local LLM choice, and final deployment hosting selection remain open.
3. **Local benchmarks & sizing:** Controlled comparison of OR-Tools vs. PyVRP vs. VROOM (accounting for Hard-TW vs. Soft-TW feature parity), Celery/Valkey queue integration/retry tests, and local OSRM extract RAM/build/latency tests on target hardware remain unexecuted.
4. **Objective, soft-window & Stage 2 event policies:** Objective policy, soft-window default lateness cap/penalty rate, and Stage 2 `ExecutionEvent` transition/role/compensating-event policy remain open before implementation.
5. **Coordinate/data UX & policies:** Coordinate-first intake, review of suspicious/missing locations, `COMPANY_ADMIN` account recovery, company-configurable retention (no auto-deletion default), and `DST -> NEEDS_REVIEW` are settled defaults; detailed map-pin UX and final legal retention durations remain open before production.
6. **Legal & licensing review:** Provisional software license is `Proprietary — All Rights Reserved` (owner-approved 2026-12-18 subject to final commercial review); OSM ODbL assessment (`Produced Work` vs. `Derivative Database`) and third-party dependency checks remain required before Phase 3 map/export persistence freeze and prior to commercial distribution.

---

## 10. Source Map (Retained Phase 1 Research Reports)

Consult only the specific report(s) relevant to your task. Phase 2 planning artifacts are linked at the start of this reference and are the detailed planning baseline:

| Topic | Retained Report | What It Covers |
| :--- | :--- | :--- |
| OR fundamentals & complexity | [operations-research-fundamentals.md](../research/operations-research-fundamentals.md) | OR definitions, variables/objectives/constraints, feasibility, optimization vs. simulation, LP/IP/MILP, NP-hardness, exact vs. heuristics. |
| Routing math & extensions | [logistics-optimization-problems.md](../research/logistics-optimization-problems.md) | Formal VRP, CVRP, VRPTW (split depot start/end), zero-demand subtour guards, optional visits + conditional MTZ, heterogeneous fleet math. |
| Solvers & open-source licenses | [optimization-algorithms-solvers.md](../research/optimization-algorithms-solvers.md) | Evaluation & licenses of OR-Tools, PyVRP (ILS), VROOM, Timefold (JVM/archived Python), HiGHS, and SCIP. |
| System feasibility & geo stack | [technical-feasibility.md](../research/technical-feasibility.md) | Excel/CSV intake, async jobs, OSRM vs. ORS vs. Haversine, Nominatim & ODbL constraints, workstation assumptions, risks. |
| AI formulation & guardrails | [ai-assisted-modeling.md](../research/ai-assisted-modeling.md) | Schema-guided NL extraction vs. raw code generation, `ConstraintTrace`, ambiguity detection, human gate, AI-optional decoupling. |
| Verification & reliability | [verification-reliability.md](../research/verification-reliability.md) | Pre-solve checks, OR-Tools statuses (`0–7`), independent `SolutionVerifier`, unassigned diagnostics, SHA-256 auditability. |
| Operational pain points | [problem-market-research.md](../research/problem-market-research.md) | Daily dispatch challenges, exceptions, disruption dynamics, decision roles, simulation caveats. |
| Segments, buyers & barriers | [customer-research.md](../research/customer-research.md) | Target logistics verticals, operational sizing signals, user/buyer personas, adoption barriers, directional survey limits. |
| Competitor comparison | [competitor-analysis.md](../research/competitor-analysis.md) | Feature, execution, integration, and pricing snapshot for OptimoRoute, Routific, Onfleet, and ORTEC. |
| Market alternatives | [existing-solutions.md](../research/existing-solutions.md) | Spreadsheets, basic mappers, specialist optimizers, TMS, and custom in-house systems. |
