# Technical Feasibility Assessment

**Research Date:** 2026-12-09  
**Phase:** Phase 1 — Research & Discovery  

---

## 1. Research Objective

Evaluate whether ORP can realistically be built as a modular, reliable, and commercially viable platform using free and open-source technologies within the project's hardware and budget constraints (single-node development on 16 GB RAM, Intel Core i7-6810, 4 GB VRAM GPU, 50–100 GB storage, and near-zero external spend), without prematurely locking into a rigid architecture.

---

## 2. Key Questions Investigated

1. Can operational data (CSV/Excel sheets and structured parameters) be reliably validated and transformed into mathematical inputs?
2. How feasible is obtaining real road distance and travel-time matrices without paid APIs?
3. How should optimization jobs be executed (sync vs. async) without premature microservices?
4. How can ORP handle infeasible/partially feasible problems, validate outputs, and explain why specific orders went unassigned?
5. How can ORP support multi-scenario comparison and expand to future optimization problem types?
6. What are the primary technical bottlenecks, dependencies, and resource risks?

---

## 3. Technical Findings

### 3.1 Feasibility Breakdown by Core Capability

| Capability | Feasibility | Practical Open-Source Approach | Key Challenges & Notes |
| :--- | :--- | :--- | :--- |
| **1. Operational Data → Mathematical Inputs** | **High** | Canonical internal JSON/Pydantic domain models (Depots, Vehicles, Orders, Distance Matrix, Solver Config) decoupled from UI and solvers. | Unit mismatches (minutes vs. seconds, kg vs. tons, local timezones vs. relative minutes from shift start). |
| **2. Excel & CSV Data Imports** | **High** | Python `openpyxl` / `pandas` for parsing + `Pydantic` row-level schema validation + downloadable template + interactive column-mapping preview. | Dirty real-world sheets (missing coordinates, malformed time strings like `"9am-12"`, duplicate order IDs). |
| **3. Modeling Diverse Constraints** | **High** | Modular constraint toggles mapped cleanly to solver parameters (capacities, time windows, service duration, max route duration, vehicle compatibility). | Too many soft/hard rules interacting simultaneously can obscure why a solve fails unless surfaced explicitly. |
| **4. Executing Optimization Jobs** | **High** | **Modular Monolith** (e.g., FastAPI backend + local background job runner/queue + SQLite/PostgreSQL persistence) rather than premature microservices. | Solver runs take 1–60+ seconds and block HTTP requests if run synchronously; CPU-bound Python GIL requires running solver jobs in worker processes (`ProcessPoolExecutor` / lightweight worker). |
| **5. Infeasible & Partially Feasible Problems** | **High** | Two-tier handling: (a) allow optional dropping of orders with penalties (`AddDisjunction`), and (b) explicit feasibility status (`OPTIMAL`, `FEASIBLE`, `PARTIAL`, `INFEASIBLE`). | Choosing penalty magnitudes carefully so the solver never drops profitable orders unnecessarily while still avoiding complete crashes. |
| **6. Validating Solver Outputs** | **High** | Independent deterministic Python verifier re-checking every route against raw input rules (load sum $\le Q_k$, arrival times $\in [e_i, l_i]$, no duplicates/missing visits). | Must run outside the solver and outside any LLM so bugs in solver wrapping or penalty setup are caught immediately. |
| **7. Explaining Unassigned Orders** | **Medium-High** | Deterministic pre-solve checks (e.g., `order_demand > max_vehicle_capacity`, `unreachable_time_window`) + post-solve counterfactual insertion tests against returned routes. | Heuristic routing engines do not compute an Irreducible Infeasibility System (IIS) automatically; local insertion checks identify why an order failed in the current plan rather than proving global impossibility. |
| **8. Scenario Comparison (What-If)** | **High** | Versioned scenario snapshots (`Input Snapshot + Parameter Overrides -> Result KPIs`: total distance, total cost, vehicles used, served %, unassigned count). | Comparing scenarios fairly requires deterministic ordering, consistent solver search limits (`solution_limit` / `time_limit`), and saving exact input/matrix snapshots. |
| **9. Future Optimization Problem Types** | **High** | Clean separation via interfaces (`ProblemDefinition` → `SolverAdapter` → `SolutionVerifier` → `ExplanationBuilder`) registered per problem domain. | Requires keeping core data models generic at the job/orchestration layer while keeping problem schemas domain-specific. |

---

### 3.2 Critical Dependency Analysis: Road Matrices & Geocoding

A routing solver only optimizes over a **distance and travel-time matrix** ($d_{ij}, t_{ij}$). Using straight-line (Euclidean/Haversine) distances alone produces inaccurate ETAs in cities with rivers, highways, and one-way streets.

| Matrix / Geo Option | Cost & License | Hardware / Rate Considerations | Suitability for ORP |
| :--- | :--- | :--- | :--- |
| **Self-Hosted OSRM** (OpenStreetMap data) | Free / **BSD-2-Clause** (+ OSM ODbL terms; see below) | Default `osrm-routed` limits `/table` requests via `--max-table-size=100`. For 500 stops ($501 \times 501 \approx 251{,}001$ pairs), ORP must override `--max-table-size` or batch sub-matrices. *(Unverified working assumption: city/small-country PBFs generally fit on 16 GB RAM, whereas large countries/continents risk RAM exhaustion during preprocessing—requires local measurement.)* | **Strong fit** for scoped regional deployments once extract size and `--max-table-size` are benchmarked locally. |
| **OpenRouteService (ORS)** (Public API vs. Self-Hosted) | **Public API:** Free tier governed by ORS Hosted API Restrictions/Terms (NOT source license). **Self-Hosted backend:** **GPL-3.0** (copyleft implications if distributed). | Public API limits matrix queries to **3,500 elements** (e.g., $50 \times 50$ style) plus account-plan daily and per-minute quotas (linked from the ORS FAQ to HeiGIT Account FAQ). At 500 stops (~251k pairs), full matrix construction requires batched calls and can hit public quotas; also sends coordinates to external servers. | **Suitable only for small prototypes**; plan quotas, batching overhead, and GPL-3.0 self-hosting terms make OSRM preferable. |
| **Haversine + Road Circuity Factor** | Free / Built-in math | Zero external dependencies, sub-millisecond computation, minimal memory overhead. | **Useful fallback/test mode** for unit tests and offline demos, **not accurate enough** as the primary commercial routing engine. |
| **Geocoding (Addresses → Lat/Lon)** | Nominatim (OSM) or user-provided coordinates | Public Nominatim enforces $\le 1\text{ req/sec}$, supports low-volume user-initiated lookups, discourages large bulk jobs (allowing only small one-off tasks subject to strict single-thread and caching rules), and prohibits systematic queries and commercial resale of geocoding results. Self-hosting full-planet Nominatim requires substantial disk/RAM outside 50–100 GB comfortably. | **High-risk bottleneck:** MVP must treat `lat, lon` coordinates as the primary input rather than relying on public Nominatim for recurring customer-sheet batch geocoding. |

*OSM ODbL Note:* Under the **Open Database License (ODbL)**, using OpenStreetMap data carries attribution rules and potential **Share-Alike** obligations if derived geographic databases are publicly distributed (internal optimization usage vs. redistributed map/route data must be reviewed before commercial launch).

---

### 3.3 Hardware & Resource Feasibility (Target Dev Environment)

Developer workstation specs: **Windows + WSL2, 16 GB RAM, Intel Core i7-6810, 4 GB VRAM GPU, 50–100 GB free disk**.

- **CPU & RAM for Optimization (Unverified Working Estimates):** Google OR-Tools and PyVRP run on **CPU** (the 4 GB GPU is unneeded for VRP/MILP). For typical SME dispatch runs (50–300 stops), solver memory and runtime are expected to fit comfortably on an i7-class 16 GB RAM workstation, **but exact RAM usage, solve times, and matrix latency have NOT yet been measured on this machine** and must be benchmarked on a representative regional extract before finalizing production sizing.
- **Storage Budget (50–100 GB):** Python dependencies, OR-Tools, backend/frontend code, and a scoped regional OSM extract (rather than a global extract) should be sized and verified on disk before Phase 3; full-planet OSM/Nominatim stacks are excluded.
- **Main Memory Contention Risk:** Running VS Code, a browser, Docker, OSRM preprocessing (`osrm-extract`/`osrm-contract`), and a local LLM simultaneously on 16 GB RAM can exhaust memory. Scoping OSRM extracts to the target city/country, testing `--mmap`, and avoiding concurrent heavy builds/LLMs mitigates this risk.

---

### 3.4 Major Technical Challenges & Risks

1. **Address Quality & Geocoding Limits:** Many SMEs store messy text addresses without latitude/longitude coordinates; public geocoders strictly throttle bulk requests.
2. **Real-World Travel Time Variability:** Static OSM road speeds differ from rush-hour traffic; ETAs must include configurable safety buffers / speed factors.
3. **Solver Nondeterminism & Timeouts:** Metaheuristics with wall-clock time limits can yield slightly different solutions across runs unless thread counts and deterministic strategies are controlled.
4. **Premature Complexity Risk:** Introducing Kubernetes, microservices, or distributed message brokers in the MVP would burn development time with no benefit for single-tenant or initial pilot workloads.

---

## 4. Supporting References & Links

1. **Project OSRM — Official Site, CLI/Tools (`--max-table-size`), & GitHub (BSD-2-Clause):**  
   https://project-osrm.org/  
   https://project-osrm.org/docs/v26.6.1/tools  
   https://github.com/Project-OSRM/osrm-backend
2. **OpenRouteService (ORS) — Public Hosted API Restrictions, Quotas FAQ, HeiGIT Account FAQ & Backend Repository (GPL-3.0):**  
   https://openrouteservice.org/restrictions/  
   https://giscience.github.io/openrouteservice/frequently-asked-questions.html  
   https://account.heigit.org/info/faq-and-contact  
   https://github.com/GIScience/openrouteservice/blob/main/LICENSE
3. **Nominatim — Public Usage Policy:**  
   https://operations.osmfoundation.org/policies/nominatim/
4. **Google OR-Tools Routing — Penalties & Time Windows:**  
   https://developers.google.com/optimization/routing/penalties
5. **OpenStreetMap — Open Database License (ODbL) & Attribution Guidelines:**  
   https://opendatacommons.org/licenses/odbl/  
   https://osmfoundation.org/wiki/Licence/Attribution_Guidelines

---

## 5. Assumptions and Limitations

- **Pilot Scale Assumption:** Initial commercial pilots are assumed to involve ~10–500 daily orders and ~2–50 vehicles per dispatch run; city-wide real-time ride-hailing (thousands of live orders/second) is out of scope.
- **Coordinate Availability:** Assumes pilot customers can either provide `latitude`/`longitude` or have a small recurring customer master list that can be geocoded once and cached.
- **AI Provider Independence:** Feasibility assumes the core optimization pipeline works 100% without AI/LLM calls, avoiding paid AI API lock-in (`AGENTS.md`).

---

## 6. Conclusions

1. **Building the MVP is Highly Feasible at Near-Zero Cost:** Every critical layer—Excel/CSV ingestion, Pydantic validation, async job execution, Google OR-Tools optimization, deterministic verification, and regional OSRM road matrices—can run locally on 16 GB RAM using permissive open-source software.
2. **Data Quality & Road Matrices Are Larger Risks Than Solver Math:** The hardest practical friction in pilot deployments will be dirty customer addresses/coordinates and unrealistic time-window expectations, not solver capability.
3. **A Modular Monolith Is the Optimal Early Architecture:** Separating domain models, matrix providers, solver adapters, and verifiers inside one clean codebase satisfies extensibility without distributed-systems overhead.

---

## 7. Recommendations for ORP

1. **Adopt a Modular Monolith with Async Background Jobs:** Run optimization jobs asynchronously in background worker processes while keeping API, persistence, and solver in a single deployable backend initially.
2. **Abstract the Distance/Time Matrix Behind a `MatrixProvider` Interface:** Support (a) self-hosted regional OSRM as the primary free road engine, (b) ORS free API for quick cloud/lightweight demos, and (c) Haversine fallback for automated unit tests.
3. **Require Coordinate Caching & Pre-Solve Validation:** Validate Excel/CSV uploads strictly before optimization, cache geocoded customer locations, and surface clear pre-solve warnings (e.g., demand > max truck capacity, impossible travel times from depot).
4. **Proceed to Task 5 (`ai-assisted-modeling.md`):** Define how LLMs/AI can safely assist with natural-language problem intake and formulation without compromising mathematical determinism.
