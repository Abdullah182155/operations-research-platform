# Verification & Solution Reliability

**Research Date:** 2026-12-09  
**Phase:** Phase 1 — Research & Discovery  

---

## 1. Research Objective

Define a rigorous, deterministic verification architecture for ORP so that every optimization result is mathematically valid, operationally feasible, reproducible, and clearly explained—without ever relying on AI-generated judgments or unverified solver claims (`AGENTS.md`).

---

## 2. Key Questions Investigated

1. What input and constraint checks must run *before* invoking a solver?
2. How should ORP interpret official solver status codes (such as Google OR-Tools `RoutingSearchStatus`) without misleading users?
3. How does an independent, solver-agnostic feasibility & objective verifier validate solutions?
4. How can ORP detect infeasibility and explain why specific orders were left unassigned?
5. How can optimization runs be made reproducible and auditable across environments?

---

## 3. Technical Findings

### 3.1 Multi-Layer Verification Pipeline

Reliability requires verification **before**, **during**, and **after** optimization—never trusting a single step blindly:

1. **Layer 1 — Input & Structural Validation (Pre-Solve):**
   - Schema types, non-null IDs, unique order/vehicle IDs, valid geographic coordinates (`lat` $\in [-90, 90]$, `lon` $\in [-180, 180]$).
   - Non-negative demands ($q_i \ge 0$), capacities ($Q_k > 0$), service times ($s_i \ge 0$), and ordered time windows ($e_i \le l_i$).
   - Distance/time matrix sanity: exact $N \times N$ dimensions, zero diagonal ($t_{ii} = 0$), non-negative finite values (no `NaN` or `Inf`), and explicit unit normalization (e.g., all times converted to integer seconds or minutes).

2. **Layer 2 — Constraint Feasibility Pre-Checks (Pre-Solve Diagnostics):**
   - Catch obvious impossibilities *before* running the solver so users receive instant explanations:
     - **Single-Order Overload:** $\exists i: q_i > \max_k Q_k$ (order exceeds every vehicle's capacity).
     - **Aggregate Capacity Deficit:** $\sum_i q_i > \sum_k Q_k$ (when single-trip routes are used; guarantees partial/unassigned orders).
     - **Unreachable Time Window:** $e_0 + t_{0i} > l_i$ or $\max(e_0 + t_{0i}, e_i) + s_i + t_{i0} > l_0$ (impossible to visit customer $i$ and return to depot within shift hours).
     - **Vehicle Compatibility Dead-End:** No available vehicle matches the order's required capability/vehicle type.

3. **Layer 3 — Solver Execution & Status Interpretation:**
   - Interpret solver status codes explicitly rather than collapsing everything into "success/failure."

4. **Layer 4 — Independent Post-Solve Verification (Solver-Agnostic Checker):**
   - Re-simulate every route from raw inputs completely outside the solver library.

5. **Layer 5 — Human Review & Approval Gate:**
   - Present verified routes, KPIs, violation/warning flags, and unassigned-order explanations to the dispatcher for approval prior to execution.

---

### 3.2 Solver Status Interpretation (Google OR-Tools Reference)

Google OR-Tools `RoutingModel` defines eight `RoutingSearchStatus` values (`0`–`7` in current `routing_enums.proto`, with `ROUTING_OPTIMAL` added in v9.9). ORP must translate them into explicit business states:

| Code | OR-Tools Status | Meaning | Required ORP Handling |
| :--- | :--- | :--- | :--- |
| **0** | `ROUTING_NOT_SOLVED` | Search has not executed yet. | Internal error if returned after a solve attempt; never display as a plan. |
| **1** | `ROUTING_SUCCESS` | Solution found within search strategy/metaheuristic completion (not proven globally optimal). | Pass to Independent Verifier; mark `VERIFIED_SUCCESS` (or `VERIFIED_PARTIAL` if optional orders were dropped). |
| **2** | `ROUTING_PARTIAL_SUCCESS_LOCAL_OPTIMUM_NOT_REACHED` | Valid solution found, but time/search limit cut off local optimization before reaching a local optimum. | Pass to Independent Verifier; surface notice to user (*"Valid plan found; additional solve time may reduce cost"*). |
| **3** | `ROUTING_FAIL` | No solution found by the solver. | Report failure explicitly; return pre-solve diagnostics and suggest relaxing constraints or enabling optional order dropping. |
| **4** | `ROUTING_FAIL_TIMEOUT` | Time limit expired *before* any initial feasible solution was found. | Report timeout explicitly; suggest increasing `time_limit` or checking tight time windows. |
| **5** | `ROUTING_INVALID` | Invalid model configuration, negative matrix values, or malformed parameters. | Log developer bug/validation gap; never present as user infeasibility. |
| **6** | `ROUTING_INFEASIBLE` | Mathematically proven infeasible under hard constraints. | Report `INFEASIBLE`; trigger infeasibility diagnostics and optional-drop re-run if user requests a partial plan. |
| **7** | `ROUTING_OPTIMAL` | Solution found and **mathematically proven globally optimal** (added in OR-Tools v9.9). | Pass to Independent Verifier; mark `VERIFIED_OPTIMAL` (note: rare on large metaheuristic CVRPTW runs, common on small/exact runs). |

---

### 3.3 Independent Solution & Objective Verification

Even when a solver returns `ROUTING_SUCCESS`, an **independent Python verifier** must recompute all constraints from raw problem inputs (never reading cumulative variables back from the solver as proof):

1. **Assignment, Completeness & Uniqueness Check:**
   - Verify no customer appears more than once across routes (duplicate visit bug).
   - Verify **strict partition completeness**: every input order must be accounted for in `assigned ∪ unassigned`, and **zero mandatory orders** may appear in `unassigned` unless optional dropping was explicitly enabled.
   - Verify every route starts and ends at the assigned vehicle's designated depot.
2. **Capacity Replay:**
   - Walk each route step-by-step and verify $\sum_{i \in R_k} q_i \le Q_k$ across all capacity dimensions (weight, volume, pallets).
3. **Timeline & Time-Window Replay:**
   - Starting from vehicle shift start $t = e_{0,k}$, simulate for each arc $(i \to j)$:
     - $\text{arrive}_j = \text{depart}_i + t_{ij}$
     - Assert $\text{arrive}_j \le l_j$ (no late arrival violation)
     - $\text{wait}_j = \max(0, e_j - \text{arrive}_j)$
     - $\text{start}_j = \max(\text{arrive}_j, e_j)$
     - $\text{depart}_j = \text{start}_j + s_j$
   - Assert final depot return $\text{depart}_{\text{last}} + t_{\text{last}, 0} \le l_{0,k}$ and total duration $\le D_{\max, k}$.
4. **Independent Objective Verification:**
   - Recompute **every objective contribution configured in the model**—arc travel costs, vehicle fixed dispatch costs, dropped-order penalties, and any soft-window/span costs—directly from raw scaled inputs and compare against the solver-reported objective value (catching integer-scaling, rounding, or penalty-weight bugs).
5. **Hard Gate Rule:** If any independent check fails, **block the solution from being marked valid**, log the exact violation (`CAPACITY_VIOLATION`, `TIME_WINDOW_VIOLATION`, `DUPLICATE_VISIT`, `OBJECTIVE_MISMATCH`), and flag a system verification error.

---

### 3.4 Infeasibility Detection & Explaining Unassigned Orders

When orders are unassigned (either in a `PARTIAL` solution using disjunction penalties, or when `ROUTING_INFEASIBLE` occurs):

1. **MILP vs. VRP Diagnostics:**
   - Exact LP solvers (e.g., **HiGHS `getIis`**) natively compute an **Irreducible Infeasibility System (IIS)**—a subset of conflicting constraints/bounds that cannot be reduced further by removing a single constraint (not necessarily minimum by constraint count). For MIP models, HiGHS IIS support is currently limited to experimental/relaxation-based IIS rather than full integer-conflict explanations.
   - Heuristic routing solvers (OR-Tools Routing) do not emit an IIS automatically; ORP must combine **pre-solve rule checks** with **post-solve counterfactual insertion tests**.
2. **Practical Unassigned Reason Codes for ORP:**
   - `EXCEEDS_MAX_VEHICLE_CAPACITY`: Order demand exceeds every available vehicle's capacity.
   - `TIME_WINDOW_UNREACHABLE`: Cannot be reached from depot and returned within shift bounds even on an empty vehicle.
   - `NO_COMPATIBLE_VEHICLE`: Required vehicle attributes/skills exclude all active vehicles.
   - `FAILED_INSERTION_INTO_CURRENT_ROUTES`: Order is individually feasible, but could not be inserted into **any route of the current returned solution** without violating remaining capacity or downstream customer time windows (reported transparently as a local insertion finding, not proof of global infeasibility under full re-routing).

---

### 3.5 Reproducibility & Auditability

To support auditable and repeatable optimization runs across environments:
- **Immutable Input Snapshot:** Persist the canonical input JSON, distance/time matrix hash (SHA-256), solver package version, and exact `RoutingSearchParameters` fields (`first_solution_strategy`, `local_search_metaheuristic`, `time_limit`, `solution_limit`, `lns_time_limit`). *(Note: `RoutingSearchParameters` in OR-Tools' official `.proto` does **not** expose a `random_seed` field; ORP must not assume a seed flag exists without testing.)*
- **Deterministic Ordering:** Sort input orders, vehicles, and nodes deterministically before building `RoutingIndexManager` indices so graph construction order never varies.
- **Practical Limits on Cross-Environment Determinism:** Even with deterministic search strategies, strict wall-clock `time_limit` cutoffs under varying CPU load can halt local search at different iterations, and solver version upgrades can alter trajectories. For strict single-environment repeatability, prefer deterministic `solution_limit` bounds alongside persisted solution artifacts rather than promising identical re-runs across different hardware or solver versions.

---

## 4. Supporting References & Links

1. **Google OR-Tools — `RoutingSearchStatus` Enum (`routing_enums.proto`) & Release Notes (v9.9 `ROUTING_OPTIMAL = 7`):**  
   https://github.com/google/or-tools/blob/stable/ortools/constraint_solver/routing_enums.proto  
   https://developers.google.com/optimization/support/release_notes
2. **Google OR-Tools — `RoutingSearchParameters` Proto & `RoutingModel` C++ API Reference:**  
   https://github.com/google/or-tools/blob/stable/ortools/constraint_solver/routing_parameters.proto  
   https://or-tools.github.io/docs/cpp/classoperations__research_1_1RoutingModel.html
3. **Google OR-Tools — Routing Options & Penalties:**  
   https://developers.google.com/optimization/routing/routing_options  
   https://developers.google.com/optimization/routing/penalties
4. **HiGHS Documentation — IIS (`getIis`) Scope for LP & MIP:**  
   https://ergo-code.github.io/HiGHS/stable/guide/advanced/  
   https://ergo-code.github.io/HiGHS/dev/interfaces/c_api/

---

## 5. Assumptions and Limitations

- **Metaheuristic Non-Optimality:** Because CVRPTW is solved with metaheuristics in production, the independent verifier proves **feasibility and exact KPI math**, not global mathematical optimality.
- **Counterfactual Insertion Explanations:** Testing why an unassigned order could not fit into existing routes is a strong practical diagnostic, though it assumes existing routes are held fixed during the diagnostic check (global re-routing might occasionally trade off multiple orders).
- **Matrix Rounding Consistency:** Floating-point travel times must be scaled consistently (e.g., rounded to integer seconds) before both solving and independent verification so tiny rounding differences do not trigger false violations.

---

## 6. Conclusions

1. **Independent Verification Is Non-Negotiable:** A lightweight, deterministic Python replay checker is inexpensive to build, solver-agnostic, and catches integration/unit/constraint bugs that solvers or LLMs would miss.
2. **Two-Stage Infeasibility Strategy Works Best:** Running deterministic pre-solve checks first and using penalty-based optional dropping (`PARTIAL` solutions) second prevents total dead-ends while giving dispatchers actionable reasons for every unassigned order.
3. **Full Traceability Builds Commercial Trust:** Combining solver status translation, independent verification reports, and SHA-256 input snapshots makes every dispatch plan auditable and repeatable.

---

## 7. Recommendations for ORP

1. **Build `SolutionVerifier` as a First-Class Core Module:** Enforce a hard invariant in code—no optimization result may reach `COMPLETED` / user display without passing independent route, capacity, time-window, and objective verification.
2. **Standardize Output Envelopes:** Every solve job should return `{status, verification_report, routes, unassigned_orders_with_reasons, kpis, run_metadata_hash}`.
3. **Integer Scaling Standard:** Standardize internal solver units (e.g., travel times in integer seconds, weights in integer grams or scaled units) shared identically by both the solver adapter and the independent verifier.
4. **Phase 1 Completion:** With Tasks 1–6 drafted, consolidate technical findings with Product & Market Research findings before moving into **Phase 2 — Planning & Architecture**.
