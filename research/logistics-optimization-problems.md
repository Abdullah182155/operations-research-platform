# Logistics Optimization Problems (VRP, CVRP, VRPTW & Extensions)

**Research Date:** 2026-12-09  
**Phase:** Phase 1 — Research & Discovery  

---

## 1. Research Objective

Understand the mathematical structure, constraints, assumptions, and practical variants of Vehicle Routing Problems (VRP) that underpin **Smart Dispatch & Route Optimization** for Logistics & Distribution. This report translates operational dispatch rules into explicit mathematical formulations and identifies which problem features are essential for ORP's initial MVP versus later expansion.

---

## 2. Key Questions Investigated

1. How is the classical Vehicle Routing Problem (VRP) defined and mathematically formulated?
2. How does the Capacitated Vehicle Routing Problem (CVRP) enforce load limits and prevent invalid disconnected loops (subtours)?
3. How does the Vehicle Routing Problem with Time Windows (VRPTW) model early arrivals, waiting time, service times, late arrivals, and temporal feasibility?
4. What real-world operational extensions (multiple depots, heterogeneous fleets, driver shifts, maximum route duration, unassigned orders) are required in commercial distribution?
5. What assumptions and limitations must ORP account for when modeling real dispatch operations?

---

## 3. Technical Findings

### 3.1 Vehicle Routing Problem (VRP) — Core Definition & Formulation

The **Vehicle Routing Problem (VRP)** generalizes the Traveling Salesperson Problem (TSP) from a single vehicle to a fleet of $K$ vehicles operating from a central depot to serve $n$ customer locations.

#### Graph Representation
- Let $G = (V, A)$ be a directed graph with **separate depot start and end nodes**:
  - $V = \{0, 1, \dots, n, n+1\}$, where $0$ = departure depot, $n+1$ = return depot (representing the same physical depot location), and $N = \{1, \dots, n\}$ = customers.
  - $A = \{(i, j) : i \in \{0\} \cup N,\; j \in N \cup \{n+1\},\; i \neq j,\; (i, j) \neq (0, n+1)\}$ is the set of valid travel arcs.
- Parameters:
  - $c_{ij} \ge 0$: travel cost (distance, travel time, or monetary cost) from node $i$ to node $j$ (with $c_{i,n+1} = c_{i,0}$).
  - $K$: maximum number of available vehicles.

#### Decision Variables
- $x_{ij} \in \{0, 1\}$: equals $1$ if a vehicle travels directly from node $i$ to node $j$, and $0$ otherwise. *(In multi-vehicle or heterogeneous formulations, this is indexed by vehicle $k$: $x_{ijk} \in \{0, 1\}$.)*

#### Objective Function
Minimize total routing cost across all vehicles:
$$\min \sum_{(i, j) \in A} c_{ij} \, x_{ij}$$

*(Alternative or combined objectives in commercial dispatch include minimizing number of vehicles used, total route duration, or fixed vehicle dispatch costs.)*

#### Core Constraints
1. **Customer Visit (Degree Constraints):** Each customer is visited exactly once (one incoming arc and one outgoing arc):
   $$\sum_{j \in N \cup \{n+1\},\, j \neq i} x_{ij} = 1 \quad \forall i \in N$$
   $$\sum_{j \in \{0\} \cup N,\, j \neq i} x_{ji} = 1 \quad \forall i \in N$$
2. **Depot Flow Conservation:** At most $K$ vehicles leave start depot $0$, and the exact same number return to end depot $n+1$:
   $$\sum_{j \in N} x_{0j} = \sum_{i \in N} x_{i,n+1} \le K$$
3. **Subtour Elimination Constraints (SECs):** Prevent disconnected cycles among customers that never pass through the depot.

---

### 3.2 Capacitated Vehicle Routing Problem (CVRP)

The **CVRP** extends VRP by introducing customer demand and finite vehicle capacity.

#### Additional Parameters
- $q_i > 0$: positive demand of customer $i \in N$ (e.g., weight in kg, volume in $\text{m}^3$, or pallet count), with $q_0 = q_{n+1} = 0$. *(When all orders are mandatory, feasibility requires $q_i \le Q$; when optional visits are enabled, oversized orders with $q_i > Q$ must either be pre-filtered or handled via conditional bounds as shown in §3.4.)*
- $Q > 0$: capacity of each homogeneous vehicle (baseline model; extended to $Q_k$ in §3.4).

#### Capacity & Subtour Elimination Formulations

1. **Generalized Capacity Cut Constraints (Set-based):**  
   For every non-empty customer subset $S \subseteq N$, let $q(S) = \sum_{i \in S} q_i$. With strictly positive demands ($q_i > 0$), $\lceil q(S)/Q \rceil \ge 1$, ensuring at least one vehicle enters/leaves $S$:
   $$\sum_{i \in S} \sum_{j \in S, j \neq i} x_{ij} \le |S| - \left\lceil \frac{q(S)}{Q} \right\rceil \quad \forall S \subseteq N, S \neq \emptyset$$
   - *Trade-off:* Tight LP relaxation, but exponentially many ($2^n$) constraints; requires **Branch-and-Cut** dynamic separation in exact MILP solvers.

2. **Miller–Tucker–Zemlin (MTZ) Compact Formulation (Mandatory Visits):**  
   Introduces continuous cumulative load variables $u_i \in \mathbb{R}$ representing vehicle load *after* serving customer $i$:
   $$u_i - u_j + Q \, x_{ij} \le Q - q_j \quad \forall i, j \in N, i \neq j$$
   $$q_i \le u_i \le Q \quad \forall i \in N$$
   *(For optional visits where $y_i \in \{0, 1\}$, these bounds must be conditioned on $y_i$ so unserved or oversized orders do not make the model infeasible; see §3.4.)*
   - *Trade-off:* Polynomial number of constraints $O(n^2)$, easy to write in standard MILP, though weaker LP bounds unless lifted (e.g., Kara–Laporte–Bektaş lifted MTZ inequalities).

**Zero-Demand Edge Case Note:** If zero-demand stops ($q_i = 0$) are permitted (e.g., empty pickups or paperwork drops), both $\lceil q(S)/Q \rceil = 0$ and $u_i - u_j \le 0$ fail to eliminate cycles entirely inside zero-demand subsets. Relying on time propagation to break zero-demand cycles requires **input validation guaranteeing $s_i + t_{ij} > 0$** for all customer transitions (because rounding travel times to integer minutes or co-located stops at identical coordinates can produce $t_{ij} = 0$). Otherwise, exact MILP formulations must explicitly include Dantzig–Fulkerson–Johnson (DFJ) connectivity cuts ($\le |S| - 1$).

**Multi-Dimensional Capacity Note:** Real logistics often constrain **both weight and volume** simultaneously (e.g., bulky light goods fill volume before weight), requiring multiple capacity dimensions.

---

### 3.3 Vehicle Routing Problem with Time Windows (VRPTW)

The **VRPTW** extends CVRP so each customer $i$ must be served within an operational time interval $[e_i, l_i]$.

#### Additional Parameters & Variables
- $[e_i, l_i]$: earliest ($e_i$) and latest ($l_i$) allowed service start time at node $i \in V$, where $[e_0, l_0] = [e_{n+1}, l_{n+1}]$ represents depot operating hours.
- $s_i \ge 0$: service duration at customer $i$ (unloading/handover time; $s_0 = s_{n+1} = 0$).
- $t_{ij} \ge 0$: travel time from node $i$ to node $j$ (with $t_{i,n+1} = t_{i,0}$). If VRPTW time variables are also expected to eliminate zero-demand cycles, input validation must enforce $s_i + t_{ij} > 0$ (e.g., $s_i > 0$ for customer stops) so co-located stops or rounding never yield zero-duration cycles.
- $W_i \ge 0$: continuous decision variable for service start time at customer $i \in N$, departure time $W_0$ from start depot $0$, and return time $W_{n+1}$ at end depot $n+1$. *(In multi-vehicle shift formulations, start/return times are indexed per vehicle $k$: $W_{0,k}$ and $W_{n+1,k}$.)*

#### Time Propagation & Window Constraints
1. **Temporal Consistency (Big-M Formulation):**  
   Separating start node $0$ from end node $n+1$ prevents contradictory round-trip depot bounds ($t_{0i} + s_i + t_{i0} \le 0$). For every valid arc $(i, j) \in A$:
   $$W_i + s_i + t_{ij} - W_j \le M_{ij}(1 - x_{ij}) \quad \forall (i, j) \in A$$
   where $M_{ij} = \max(0, l_i + s_i + t_{ij} - e_j)$.
2. **Time Window Bounds (Hard Time Windows):**
   $$e_i \le W_i \le l_i \quad \forall i \in V = \{0\} \cup N \cup \{n+1\}$$

#### Key Operational Behaviors in VRPTW
- **Early Arrival (Waiting / Slack):** If a vehicle arrives at $t_{\text{arr}} < e_i$, it waits until $e_i$ before starting service. In dimension-based solvers (such as Google OR-Tools), this waiting duration is modeled explicitly via a **slack variable**:
  $$\text{cumul}(j) = \text{cumul}(i) + \text{transit}(i, j) + \text{slack}(i)$$
- **Late Arrival (Hard vs. Soft Windows):**
  - *Hard Time Windows:* Arriving after $l_i$ is strictly forbidden; if unavoidable, the problem becomes **infeasible** (or the order must be dropped).
  - *Soft Time Windows:* Late arrival is permitted up to a limit (or unbounded) by introducing a lateness penalty variable into the objective function.
- **Feasibility Considerations:** Tight time windows drastically prune invalid routes, often making feasibility harder to satisfy than capacity alone—especially when service times $s_i$ or depot hours $[e_0, l_0]$ are underestimated.

---

### 3.4 Relevant Real-World Extensions for ORP

| Extension | Operational Meaning | Modeling Impact | MVP vs. Later Phase |
| :--- | :--- | :--- | :--- |
| **Unassigned Delivery Orders (Optional Visits)** | Fleet cannot serve all orders within capacity/time limits. | Add binary drop/skip option per order (disjunction) with penalty $\lambda_i$ calibrated above total route cost bounds (or lexicographic priority) to maximize served count, or tuned to commercial value trade-offs. | **Essential for MVP** (prevents silent failure on overloaded days). |
| **Heterogeneous Vehicle Fleet (HVRP)** | Vehicles differ in capacity $Q_k$, fixed dispatch cost $F_k$, per-km cost, or site compatibility (e.g., van vs. heavy truck). | Index variables/capacities by vehicle $k$; support vehicle-specific allowed-node sets and fixed costs. | **High Priority** (common even in small-to-medium fleets). |
| **Maximum Route Duration** | Legal/company limits on total shift length (driving + service + waiting). | Add a time/duration upper bound per vehicle route: $W_{\text{end}, k} - W_{\text{start}, k} \le D_{\max}$. | **Essential for MVP** (ties directly to VRPTW time dimension). |
| **Driver Availability & Shifts** | Drivers work staggered shifts, breaks, or specific days. | Enforce per-vehicle start/end time windows $[e_{0,k}, l_{0,k}]$ and optional mandatory break intervals. | **MVP (shifts)** / **Post-MVP (complex breaks)**. |
| **Multiple Depots (MDVRP)** | Orders dispatched from 2+ warehouses/hubs. | Assign vehicle-specific start/end depot nodes (`starts[k]`, `ends[k]`); track inventory/depot assignment if orders are tied to specific hubs. | **Post-MVP / Early Expansion** (straightforward in OR-Tools once single-depot works). |

#### Optional Visits & Heterogeneous Fleet Mathematical Extensions
1. **Optional Visits (Unassigned Orders) with Conditional MTZ Bounds:**  
   Introduce binary service indicators $y_i \in \{0, 1\}$ ($1$ = served, $0$ = unassigned) with drop penalty $\lambda_i > 0$:
   $$\min \sum_{(i, j) \in A} c_{ij} \, x_{ij} + \sum_{i \in N} \lambda_i (1 - y_i)$$
   subject to modified degree constraints and **conditional** MTZ bounds:
   $$\sum_{j \in N \cup \{n+1\},\, j \neq i} x_{ij} = y_i, \qquad \sum_{j \in \{0\} \cup N,\, j \neq i} x_{ji} = y_i \quad \forall i \in N$$
   $$u_i - u_j + Q \, x_{ij} \le Q - q_j y_j \quad \forall i, j \in N, i \neq j$$
   $$q_i y_i \le u_i \le Q y_i \quad \forall i \in N$$
   - *Oversized-Order Safety:* If $q_i > Q$, setting $y_i = 0$ keeps $0 \le u_i \le 0$ feasible while $y_i = 1$ is mathematically impossible—allowing the solver (and pre-solve filter) to drop $i$ cleanly rather than failing globally.
   - *Penalty Calibration Warning:* In a weighted-sum objective, an arbitrary $\lambda_i$ does **not** guarantee maximizing the number of served orders: if $\lambda_i$ is smaller than the marginal cost (including travel distance/time plus any triggered vehicle fixed cost $F_k$) saved by omitting customer $i$, the solver may skip a feasible stop. To strictly maximize served orders first, either use a **lexicographic objective** (Stage 1: minimize $\sum (1 - y_i)$; Stage 2: minimize total fixed + routing cost) or calibrate $\lambda_i$ strictly above a valid upper bound on **all** dispatch cost terms (fixed vehicle costs $\sum_{k \in K_{\text{set}}} F_k$ plus total routing cost, or max marginal detour + fixed cost). Alternatively, $\lambda_i$ can explicitly encode business priority / revenue loss per order.

2. **Heterogeneous Fleet Extension (Vehicle-Indexed CVRPTW with Optional Visits):**  
   While §3.1–§3.3 present the compact homogeneous baseline ($Q$), commercial dispatch uses a fleet $K_{\text{set}} = \{1, \dots, K\}$ with vehicle-specific capacities $Q_k$, fixed dispatch costs $F_k$, shift windows $[e_{0,k}, l_{0,k}]$, maximum durations $D_{\max, k}$, and compatible customer subsets $N_k \subseteq \{i \in N : q_i \le Q_k\}$. Define each vehicle's allowed node set $V_k = \{0\} \cup N_k \cup \{n+1\}$ and allowed arc set $A_k = \{(i, j) \in A : i \in V_k,\, j \in V_k\}$ (keeping depot departure/return arcs $(0, j)$ and $(i, n+1)$ enabled for $i, j \in N_k$), with binary arc variables $x_{ijk} \in \{0, 1\}$ for $(i, j) \in A_k$ and vehicle-activation indicators $z_k \in \{0, 1\}$:
   $$\min \sum_{k \in K_{\text{set}}} F_k z_k + \sum_{k \in K_{\text{set}}} \sum_{(i, j) \in A_k} c_{ijk} \, x_{ijk} + \sum_{i \in N} \lambda_i (1 - y_i)$$
   subject to:
   - Customer assignment & flow conservation: $\sum_{k \in K_{\text{set}} : i \in N_k} \sum_{j \in N_k \cup \{n+1\},\, j \neq i} x_{ijk} = y_i$ for all $i \in N$ (automatically forcing $y_i = 0$ if no vehicle is compatible), and $\sum_{j \in \{0\} \cup N_k,\, j \neq i} x_{jik} = \sum_{j \in N_k \cup \{n+1\},\, j \neq i} x_{ijk}$ for all $k \in K_{\text{set}}$ and $i \in N_k$.
   - Depot dispatch & return per vehicle $k$: $\sum_{j \in N_k} x_{0jk} = \sum_{i \in N_k} x_{i,n+1,k} = z_k$ for all $k \in K_{\text{set}}$.
   - Vehicle capacity & conditional MTZ: letting $\delta_{ik} = \sum_{j \in N_k \cup \{n+1\},\, j \neq i} x_{ijk} \in \{0, 1\}$ indicate service of $i \in N_k$ by vehicle $k$, enforce $u_{ik} - u_{jk} + Q_k x_{ijk} \le Q_k - q_j \delta_{jk}$ for all $i, j \in N_k, i \neq j$, $q_i \delta_{ik} \le u_{ik} \le Q_k \delta_{ik}$ for all $i \in N_k$, and $\sum_{i \in N_k} q_i \delta_{ik} \le Q_k z_k$ for all $k \in K_{\text{set}}$.
   - Vehicle shifts, time propagation & duration: define vehicle-effective node bounds $[e'_{ik}, l'_{ik}] = [e_{0,k}, l_{0,k}]$ for $i \in \{0, n+1\}$ and $[e'_{ik}, l'_{ik}] = [e_i, l_i]$ for $i \in N_k$. For all $k \in K_{\text{set}}$ and $(i, j) \in A_k$:
     $$W_{ik} + s_i + t_{ij} - W_{jk} \le M_{ijk}(1 - x_{ijk}), \qquad M_{ijk} = \max\bigl(0,\; l'_{ik} + s_i + t_{ij} - e'_{jk}\bigr)$$
     with $e'_{ik} \le W_{ik} \le l'_{ik}$ for all $i \in V_k$, and $W_{n+1,k} - W_{0,k} \le D_{\max, k}$ for all $k \in K_{\text{set}}$.

---

### 3.5 Comparison of Core VRP Variants

| Variant | Constraints Included | Primary Decision | Typical Real-World Failure Mode |
| :--- | :--- | :--- | :--- |
| **TSP** | 1 vehicle, visit all stops, return to depot | Stop sequence | Ignores fleet size, capacity, and schedules. |
| **VRP** | Multiple vehicles, visit all stops | Assignment + sequence | Overloads vehicles and misses customer hours. |
| **CVRP** | VRP + vehicle capacity $Q$ and demands $q_i$ | Assignment + sequence within load | Ignores traffic/time windows and shift limits. |
| **VRPTW / CVRPTW** | CVRP + time windows $[e_i, l_i]$, service times $s_i$, max duration | Assignment + sequence + schedule | Becomes infeasible when demand/time windows exceed fleet capacity unless dropping orders is supported. |

---

## 4. Supporting References & Links

1. **Google OR-Tools — Vehicle Routing Problem (VRP & CVRP):**  
   https://developers.google.com/optimization/routing/cvrp
2. **Google OR-Tools — Vehicle Routing Problem with Time Windows (VRPTW):**  
   https://developers.google.com/optimization/routing/vrptw
3. **Google OR-Tools — Penalties and Dropping Visits (Optional Nodes):**  
   https://developers.google.com/optimization/routing/penalties
4. **Google OR-Tools — Dimensions and Slack Variables:**  
   https://developers.google.com/optimization/routing/dimensions
5. **Google OR-Tools — Setting Start and End Locations for Routes:**  
   https://developers.google.com/optimization/routing/routing_tasks#setting-start-and-end-locations-for-routes
6. **Toth, P., & Vigo, D. (eds.) (2014). *Vehicle Routing: Problems, Methods, and Applications* (2nd ed.). MOS-SIAM Series on Optimization:**  
   https://epubs.siam.org/doi/book/10.1137/1.9781611973594

---

## 5. Assumptions and Limitations

- **Deterministic Travel Times:** Standard CVRP/VRPTW formulations assume travel times $t_{ij}$ and service times $s_i$ are known and deterministic; real-world traffic variability is not yet modeled dynamically (time-dependent travel times are a later extension).
- **Asymmetric Costs:** Road networks with one-way streets produce asymmetric matrices ($c_{ij} \neq c_{ji}$); formulations must assume directed graphs $A$ rather than undirected edges.
- **Distance/Time Matrix Dependency:** Optimization quality depends directly on an accurate routing matrix (e.g., OSRM/road-network distances rather than straight-line Euclidean approximations).
- **Pickup-and-Delivery & Split Deliveries:** This report focuses on single-stop deliveries (`depot -> customer`); paired Pickup-and-Delivery (PDVRP) and Split-Delivery VRP (SDVRP) are out of initial scope unless market research indicates immediate need.

---

## 6. Conclusions

1. **CVRPTW with Optional Visits and Heterogeneous Capacities** is the realistic mathematical baseline for commercial Smart Dispatch & Route Optimization—pure VRP or pure CVRP omits time windows and shift limits that real dispatchers face daily.
2. **Explicit Handling of Infeasibility is Mandatory:** Without optional-visit disjunctions (dropping orders with penalties) or soft time windows, minor data errors or peak order days cause hard solver failures instead of actionable partial plans.
3. **Compact MILP vs. Routing Solvers:** While MILP formulations clearly define the exact mathematical constraints and verification rules, raw MILP scales poorly on large CVRPTW instances, motivating specialized routing engines (evaluated in Task 3).

---

## 7. Recommendations for ORP

1. **Target CVRPTW + Heterogeneous Fleet + Unassigned Order Penalties as the Core Problem Model:** Support per-vehicle capacity, per-vehicle shift windows (`start`/`end`), customer time windows, service times, and penalty-based unassigned orders from the start.
2. **Use the Mathematical Constraints as the Verification Contract:** Even when solved by heuristic routing engines, ORP's independent verification layer should validate every route against the exact capacity ($\sum q_i \le Q_k$), time-window ($e_i \le W_i \le l_i$), and visit constraints defined above.
3. **Proceed to Task 3 (`optimization-algorithms-solvers.md`):** Evaluate Google OR-Tools, VROOM, PyVRP, and open-source MILP solvers (e.g., HiGHS/SCIP) against this CVRPTW baseline.
