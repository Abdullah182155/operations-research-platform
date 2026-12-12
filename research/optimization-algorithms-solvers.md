# Optimization Algorithms & Open-Source Solvers

**Research Date:** 2026-12-09  
**Phase:** Phase 1 — Research & Discovery  

---

## 1. Research Objective

Evaluate optimization paradigms (Exact, Heuristic, Metaheuristic, Constraint Programming, and Mixed-Integer Linear Programming) and open-source optimization solvers to select a commercially viable, technically sound solver stack for ORP's **Smart Dispatch & Route Optimization** MVP—while preserving extensibility to future Operations Research problem domains.

---

## 2. Key Questions Investigated

1. How do Exact, Heuristic, Metaheuristic, Constraint Programming (CP), and MILP methods work and compare on logistics routing problems?
2. How do leading open-source solvers (**Google OR-Tools**, **PyVRP**, **VROOM**, **HiGHS**, and **SCIP**) handle constraints, problem scale, and Python integration?
3. What are the licensing and commercial-use terms for each candidate solver?
4. Which solver(s) best balance solution quality, speed, flexibility, development complexity, and future extensibility for ORP's MVP?

---

## 3. Technical Findings

### 3.1 Optimization Paradigms Overview

| Paradigm | How It Works | Strengths | Limitations | Best Use in ORP |
| :--- | :--- | :--- | :--- | :--- |
| **Exact MILP** (Branch & Bound, Branch & Cut, Branch & Price) | Explores a search tree using LP relaxations and valid cuts to prove global optimality or infeasibility. | Provably optimal solutions; reports exact optimality gap; general modeling for any linear problem. | Exponential worst-case runtime; struggles on large CVRPTW instances ($100+$ stops) under tight time limits. | Non-routing OR models (network flow, facility location, inventory) and small routing benchmarks. |
| **Constraint Programming (CP / CP-SAT)** | Combines constraint propagation, SAT clause learning (CDCL), and LP relaxations over discrete domains. | Expressive discrete/logical constraints; strong on scheduling, shifts, and resource assignment. | Less specialized for large-scale vehicle routing neighborhoods than dedicated VRP metaheuristics. | Driver shift scheduling, workforce assignment, and tightly constrained discrete problems. |
| **Constructive Heuristics** (e.g., Savings, Sweep, Path Cheapest Arc) | Builds a valid route step-by-step from scratch using greedy or structural rules. | Millisecond runtime; guarantees a starting baseline route when one is easy to find. | Easily trapped in suboptimal layouts; insufficient solution quality alone. | Phase 1 initialization inside routing solvers before local search. |
| **Metaheuristics** (e.g., Guided Local Search, Tabu Search, Iterated Local Search, Hybrid Genetic Search) | Iteratively modifies routes (swap, relocate, 2-opt, cross-exchange) and uses guidance, perturbation, or populations to escape local optima. | Produces high-quality near-optimal routes within configurable time limits; scales better than exact MILP on larger instances. | No mathematical proof of global optimality; requires time budgets, local benchmarking, and independent validation. | **Primary engine for daily commercial CVRPTW dispatch.** |

---

### 3.2 Candidate Open-Source Solvers Evaluation

#### A. Google OR-Tools (Routing Library + CP-SAT + Glop/MPSolver)
- **How It Works:**
  - *Routing Solver (`pywrapcp`):* Built on constraint programming + neighborhood search. Uses a two-stage pipeline: a **First Solution Strategy** (e.g., `PATH_CHEAPEST_ARC`, `SAVINGS`, `SWEEP`, `ALL_UNPERFORMED`) followed by local search guided by metaheuristics such as **Guided Local Search (GLS)**, Tabu Search, or Simulated Annealing.
  - *Broader Suite:* Includes **CP-SAT** (Constraint Programming), **Glop / PDLP** (Linear Programming), and **MPSolver / MathOpt** (unified interface to MILP solvers like SCIP/HiGHS/CBC) inside one suite.
- **Supported Problems:** TSP, CVRP, VRPTW, PDPTW, multi-depot, heterogeneous fleets, optional visits/penalties, plus general LP, MILP, and scheduling.
- **Constraint Handling:** Native **Dimensions** (`Capacity`, `Time`, `Distance`) with cumulative and slack variables, vehicle-specific cost/capacity callbacks, and `AddDisjunction` for unassigned orders.
- **Scalability:** Intended for small-to-medium commercial dispatch workloads (e.g., tens to hundreds of stops) within configurable time budgets on standard CPU hardware; exact runtime and solution quality on ORP's target datasets remain **unbenchmarked hypotheses** pending Phase 2/3 testing.
- **Advantages:** Single unified Python library (`pip install ortools`); rich constraint customization; strong documentation; covers both VRP and future non-routing OR problems via CP-SAT and MathOpt.
- **Limitations:** Routing API is C++-wrapped (`pywrapcp`) with a steeper learning curve than high-level wrappers; routing quality depends on First Solution + metaheuristic tuning and should be benchmarked against PyVRP on target workloads.
- **License:** **Apache License 2.0** — permissive, commercial-friendly, explicit patent grant, no copyleft restrictions.

#### B. PyVRP
- **How It Works:** Python-first package with a C++ core. PyVRP originated as a fork of Thibaut Vidal's **HGS-CVRP** (and placed 1st in the 12th DIMACS VRPTW challenge and EURO meets NeurIPS 2022 static track), and its current documented architecture implements **Iterated Local Search (ILS)** combined with granular neighborhood local search.
- **Supported Problems:** CVRP, VRPTW, heterogeneous fleets, multi-depot, multi-trip/reload, pickups and deliveries, prize collecting / optional clients, and mutually exclusive groups.
- **Constraint Handling:** High-level Python `Model` interface supporting capacities, time windows, release times, shift durations, vehicle types, and client prizes/optional visits.
- **Scalability:** Strong published benchmark performance across academic VRP suites; Python-exposed components allow algorithm customization without editing C++. *(Target ORP workload timings remain to be benchmarked locally.)*
- **Advantages:** Clean Pythonic modeling API; lightweight (`pip install pyvrp`); strong VRP benchmark lineage.
- **Limitations:** Strictly specialized for Vehicle Routing Problems—does not solve general LP/MILP or non-routing OR problems (unlike OR-Tools).
- **License:** **MIT License** — permissive, minimal restrictions, commercial-friendly.

#### C. VROOM (Vehicle Routing Open-source Optimization Machine)
- **How It Works:** Lightweight **C++20** heuristic and metaheuristic routing engine designed for ultra-fast dispatch computation (often milliseconds to a few seconds), usable in Python via `pyvroom` or as an HTTP service (`vroom-express`) paired with OSRM/Valhalla/OpenRouteService.
- **Supported Problems:** TSP, CVRP, VRPTW, PDPTW, multi-depot, heterogeneous fleets, driver breaks, and vehicle-job skill matching.
- **Constraint Handling:** Fixed schema covering capacities (multi-dimensional arrays), time windows, skills, breaks, and priorities; jobs that cannot fit are returned as `unassigned` automatically.
- **Scalability:** Very fast execution (`nb_threads`, `exploration_level`) for real-time dispatch APIs and tight latency budgets.
- **Advantages:** Cleanest out-of-the-box support for real-world GIS/road routing engines (OSRM/Valhalla); fast execution; automatic unassigned-job reporting.
- **Limitations:** Narrower flexibility for custom business constraints outside VROOM's predefined schema; VRP-only (no general MILP/CP support).
- **License:** **BSD 2-Clause License** — permissive, commercial-friendly.

#### D. Timefold Solver (Community & Enterprise)
- **How It Works:** Constraint satisfaction and planning engine (successor to OptaPlanner) using construction heuristics and local search / metaheuristics over domain models, built for the **JVM (Java/Kotlin)** (and accessible from other languages via an HTTP/REST solver service).
- **Supported Problems:** Vehicle routing (CVRPTW, skills, breaks), employee shift scheduling, task assignment, and general planning problems.
- **Advantages:** Clean domain-modeling paradigm covering both routing and workforce scheduling; **Community Edition** is **Apache 2.0**.
- **Limitations & Trade-Offs:** First-class execution and maintenance target **Java/Kotlin** on the JVM; Timefold's official companion Python wrapper (`TimefoldAI/timefold-solver-python`) was **archived (read-only) in October 2025**, and its **Enterprise Edition** (needed for advanced scalability features such as multithreaded solving, partitioned search, and nearby selection) is **commercial/proprietary**. Choosing Timefold natively would require a JVM backend or an additional JVM/REST solver service.

#### E. HiGHS & SCIP (General-Purpose MILP Solvers)
- **HiGHS (`highspy`):**
  - *How It Works:* High-performance C++ LP/MILP/QP solver (Simplex, Interior-Point including HiPO, Branch-and-Cut), integrated into SciPy, PuLP, and Pyomo.
  - *Strengths & Limits:* Fast open-source LP/MILP solver; ideal for general optimization models (network design, allocation, blending). Not competitive with specialized routing metaheuristics on medium/large VRPs.
  - *License:* **MIT License** for core HiGHS (note: builds including the **HiPO** interior-point solver may carry **Apache 2.0** terms).
- **SCIP (`PySCIPOpt`):**
  - *How It Works:* Constraint Integer Programming (CIP) solver supporting Branch-and-Cut-and-Price and deep search-tree customization.
  - *Strengths & Limits:* Excellent for custom decomposition (Branch-and-Price) and exact benchmarks; heavier setup than `highspy` and slower than routing metaheuristics on daily large-scale dispatch.
  - *License:* **Apache License 2.0** for SCIP (v8.0.3+); full SCIP Optimization Suite bundles third-party dependencies whose individual licenses must be checked per build.

---

### 3.3 Side-by-Side Comparison for ORP

| Criterion | Google OR-Tools | PyVRP | VROOM (`pyvroom`) | Timefold Community | HiGHS / SCIP |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Primary Engine** | CP + First Solution + GLS/Metaheuristics (+ CP-SAT & LP/MILP) | Iterated Local Search (ILS) (C++ core) | Custom C++20 VRP Heuristics | Construction + Local Search (JVM) | Exact LP / MILP (Branch & Cut) |
| **CVRPTW Support** | Strong | Strong (rich VRP focus) | Strong | Supported | Scales poorly on large VRP |
| **Unassigned Orders** | Supported via `AddDisjunction` penalties | Supported via optional clients / prizes | Built-in automatic `unassigned` list | Supported via overconstrained planning | Supported via slack/binary vars |
| **General OR Beyond VRP** | **Yes** (CP-SAT, Glop, MathOpt) | No (VRP only) | No (VRP only) | Yes (scheduling/planning) | **Yes** (LP / MILP) |
| **Primary Ecosystem** | Python / C++ (`pip install ortools`) | Python / C++ (`pip install pyvrp`) | Python / C++ (`pip install pyvroom`) | **Java / Kotlin (JVM)** (Python repo archived Oct 2025) | Python (`highspy` / `PySCIPOpt`) |
| **License (Commercial)** | **Apache 2.0** | **MIT** | **BSD-2-Clause** | **Apache 2.0** (Enterprise tier is paid) | **MIT** (Apache 2.0 w/ HiPO) / **Apache 2.0** |
| **MVP Suitability** | **High** (best Python platform fit) | **High** (strong pure VRP candidate) | **Medium-High** (fast GIS-coupled API) | **Medium** (better if JVM stack chosen) | **Low for VRP**, **High for future LP/MILP** |

---

## 4. Supporting References & Links

1. **Google OR-Tools Official Documentation (Routing, First Solution Strategies, GLS, CP-SAT):**  
   https://developers.google.com/optimization/routing  
   https://developers.google.com/optimization/routing/routing_options
2. **PyVRP Official Documentation, Architecture (ILS), History & GitHub Repository (MIT License):**  
   https://pyvrp.org/  
   https://pyvrp.org/stable/notebooks/pyvrp_implementation.html  
   https://pyvrp.org/about/about.html  
   https://github.com/PyVRP/PyVRP
3. **VROOM Official Repository & `pyvroom` Python Bindings (BSD-2-Clause):**  
   https://github.com/VROOM-Project/vroom  
   https://github.com/VROOM-Project/pyvroom
4. **Timefold Solver Documentation, Licensing FAQ & Archived Python Repo:**  
   https://docs.timefold.ai/timefold-solver/latest/introduction  
   https://docs.timefold.ai/timefold-solver/latest/frequently-asked-questions  
   https://github.com/TimefoldAI/timefold-solver-python
5. **HiGHS Official Website & GitHub License (`MIT` / HiPO `Apache 2.0`):**  
   https://highs.dev/  
   https://github.com/ERGO-Code/HiGHS/blob/master/LICENSE.txt
6. **SCIP Optimization Suite & Apache 2.0 Licensing (v8.0.3+):**  
   https://www.scipopt.org/index.php#license
7. **Toth, P., & Vigo, D. (eds.) (2014). *Vehicle Routing: Problems, Methods, and Applications* (2nd ed.). MOS-SIAM Series on Optimization (MILP vs. Metaheuristic Scaling on VRP/VRPTW):**  
   https://epubs.siam.org/doi/book/10.1137/1.9781611973594

---

## 5. Assumptions and Limitations

- **No Local Benchmarking Yet (Critical Gap):** All runtime, scalability, and route-quality comparisons in this report are qualitative expectations from documentation and academic literature—NOT reproducible benchmarks measured on ORP's target 16 GB RAM workstation or customer data. Controlled benchmarking (OR-Tools vs. PyVRP vs. VROOM) should run before locking the Phase 2/3 solver.
- **Distance/Time Matrix External Dependency:** None of OR-Tools, PyVRP, or `pyvroom` alone computes real-road travel times without an external road-routing engine (e.g., OSRM, OpenRouteService, or Valhalla).
- **Deterministic Hardware Assumption:** Evaluation assumes execution on local/single-node CPU hardware (e.g., 16 GB RAM, Intel i7-class CPU) without paid cloud solver APIs, consistent with `AGENTS.md`.

---

## 6. Conclusions

1. **Core Open-Source Solver Licenses Are Commercially Viable (Subject to Build Verification):** Under standard core distributions, Google OR-Tools (Apache 2.0), PyVRP (MIT), VROOM (BSD-2-Clause), core HiGHS (MIT; Apache 2.0 when built with HiPO), Timefold Community (Apache 2.0), and SCIP core v8.0.3+ (Apache 2.0) impose no paid royalties or copyleft terms—provided bundled third-party dependencies in any full suite build (such as SCIP Optimization Suite) are audited per release artifact.
2. **Specialized Metaheuristics Are Preferred Over Pure MILP for Commercial Routing:** Standard routing literature (e.g., Toth & Vigo, 2014) indicates that exact MILP formulations scale poorly relative to specialized metaheuristics as CVRPTW stop counts grow under tight interactive latency budgets, though exact thresholds and runtimes on ORP's own hardware and target datasets remain unmeasured hypotheses awaiting local benchmarking; MILP solvers remain strong candidates for future non-routing OR domains.
3. **Google OR-Tools offers the strongest platform alignment:** While PyVRP often leads pure VRP benchmark quality and VROOM excels at lightweight GIS-coupled speed, Google OR-Tools uniquely combines a mature CVRPTW routing solver with **CP-SAT**, **Glop**, and **MathOpt** under one Python dependency—matching ORP's long-term goal of supporting multiple OR problem classes.

---

## 7. Recommendations for ORP

1. **Select Google OR-Tools as the Primary MVP Solver Suite (with a Solver-Agnostic Adapter Interface):** Build ORP's optimization engine behind a clean internal solver interface so the MVP uses OR-Tools Routing (`pywrapcp` + GLS), while allowing **PyVRP** or **VROOM** to be plugged in or benchmarked later without rewriting business logic.
2. **Reserve HiGHS / CP-SAT for Phase 2+ Problem Expansion:** Use HiGHS (via `highspy`) and OR-Tools `CP-SAT` when ORP expands into facility location, inventory allocation, or complex shift scheduling.
3. **Verify Every Metaheuristic Output Independently:** Because metaheuristics do not provide optimality proofs and rely on time budgets and penalty tuning, pair the solver with a deterministic feasibility checker (explored in Task 6: `verification-reliability.md`).
4. **Proceed to Task 4 (`technical-feasibility.md`):** Evaluate end-to-end technical feasibility (Excel/CSV ingestion, road distance matrices, job execution, infeasibility explanations, and hardware limits).
