# Operations Research Fundamentals

**Research Date:** 2026-12-06  
**Phase:** Phase 1 — Research & Discovery  

---

## 1. Research Objective

Establish a practical, shared foundation of Operations Research (OR) and Mathematical Optimization concepts required to design and build the Operations Research Platform (ORP), with an initial focus on **Logistics & Distribution (Smart Dispatch & Route Optimization)**.

Rather than serving as an academic textbook, this report focuses on how real-world operational problems are translated into mathematical models, solved by optimization engines, and validated for commercial reliability.

---

## 2. Key Questions Investigated

1. What is Operations Research (OR), and how does Mathematical Optimization fit within it?
2. What are the core building blocks of an optimization model (Decision Variables, Objective Functions, Constraints)?
3. What is the difference between Feasible, Optimal, and Infeasible solutions?
4. How does Optimization differ from Simulation, and how do they complement each other?
5. What are Linear Programming (LP), Integer Programming (IP), and Mixed-Integer Linear Programming (MILP)?
6. What is Combinatorial Optimization, and why are routing problems computationally hard?
7. What is the practical trade-off between Exact Methods and Heuristic/Metaheuristic Methods for ORP?

---

## 3. Technical Findings

### 3.1 Operations Research (OR) & Mathematical Optimization

- **Operations Research (OR):** Defined by INFORMS as the discipline that applies advanced analytical methods to help make better decisions. It combines mathematical modeling, statistics, and algorithms to transform complex operational data into actionable decisions.
- **Mathematical Optimization (Mathematical Programming):** A core prescriptive pillar of OR. While descriptive/predictive analytics estimate *what happened* or *what might happen*, mathematical optimization determines *what decision should be made* to achieve the best measurable outcome under real-world rules.

**Relevance to ORP:** In ORP, AI assists in understanding natural-language requirements and structuring inputs, while mathematical optimization engines compute the actual dispatch and routing decisions.

---

### 3.2 Core Components of an Optimization Model

Every mathematical optimization model consists of three primary elements:

1. **Decision Variables:**
   - The unknown quantities whose values the solver must choose.
   - *Logistics Example:* Binary assignment variables $x_{v,i} \in \{0, 1\}$ indicating whether vehicle $v$ serves order $i$, or route-arc variables $x_{v,i,j} \in \{0, 1\}$ indicating whether vehicle $v$ travels directly from stop $i$ to stop $j$.

2. **Objective Function:**
   - A mathematical expression to be minimized (e.g., total distance, fuel cost, late-delivery penalties, number of vehicles used) or maximized (e.g., profit, on-time deliveries).
   - *Logistics Example:* $\min \sum_{v,i,j} c_{i,j} \, x_{v,i,j}$ (minimize total travel cost/distance across all vehicles).

3. **Constraints:**
   - Hard or soft rules that restrict allowable variable values to reflect physical, operational, or business limits.
   - *Logistics Examples:*
     - **Capacity:** Total demand assigned to vehicle $v$ cannot exceed vehicle capacity $Q_v$.
     - **Assignment:** Each order must be visited at most once (or exactly once if mandatory).
     - **Time Windows:** Arrival time at customer $i$ must fall within $[e_i, l_i]$.

---

### 3.3 Feasible, Optimal, and Infeasible Solutions

- **Feasible Solution:** Any assignment of values to decision variables that satisfies **all** hard constraints simultaneously, regardless of cost.
- **Optimal Solution:** A feasible solution that achieves the best possible objective function value (e.g., minimum total cost).
- **Infeasible Problem / Solution:** Occurs when no combination of decision variables can satisfy all constraints at the same time.
  - *Logistics Example:* Total order weight is $3{,}500\text{ kg}$ while total fleet capacity is $3{,}000\text{ kg}$, or a customer's time window is unreachable given travel times.
  - *ORP Requirement:* ORP must explicitly detect infeasibility, report it clearly, and never fabricate a "valid" solution when constraints conflict.

---

### 3.4 Optimization vs. Simulation

| Dimension | Mathematical Optimization | Simulation |
| :--- | :--- | :--- |
| **Core Question** | *"What is the best decision to make?"* | *"What happens if we execute this decision?"* |
| **Output** | Prescribes an optimal or near-optimal plan/schedule. | Evaluates performance (e.g., delays, utilization) under uncertainty. |
| **Strength** | Searches vast decision spaces to find cost-minimizing plans. | Models stochastic/dynamic behavior (traffic, breakdowns, random demand). |
| **Role in ORP** | Primary engine for generating dispatch & route plans. | Optional/future layer for stress-testing plans against real-world variability. |

---

### 3.5 LP, IP, and MILP

The distinction between these model classes depends on the **domain of the decision variables** and the **linearity** of relationships:

| Model Class | Decision Variables | Objective & Constraints | Typical Speed | Logistics / ORP Relevance |
| :--- | :--- | :--- | :--- | :--- |
| **Linear Programming (LP)** | Continuous (real/decimal numbers, e.g., $2.5\text{ tons}$) | Linear | Fast in practice via Simplex (worst-case exponential); **polynomial-time** worst-case guarantees via Interior-Point methods | Useful for aggregate flow/allocation problems, not discrete routing. |
| **Integer Programming (IP)** | Integer only (e.g., $0/1$ yes/no, or whole vehicles) | Linear | Hard (NP-hard in general) | Purely discrete assignment/selection problems. |
| **Mixed-Integer Linear Programming (MILP)** | Mix of integer/binary variables and continuous variables | Linear | Hard (NP-hard in general) | **Core mathematical foundation** for many VRP/VRPTW formulations (discrete routes + continuous arrival times). |

---

### 3.6 Combinatorial Optimization

- **Definition:** Finding an optimal object (such as a sequence, subset, or assignment) from a finite but astronomically large discrete set of possibilities.
- **Why Routing is Hard:** For a single vehicle visiting $n$ total vertices starting and ending at a fixed depot, there are $(n-1)!$ directed tours (or $(n-1)!/2$ undirected tours for symmetric costs). For $n = 11$ total stops (depot + 10 customers), $10! = 3{,}628{,}800$; for $n = 21$ total stops, $20! \approx 2.43 \times 10^{18}$. Most real-world routing problems (TSP, VRP, VRPTW) are **NP-hard**, meaning no polynomial-time exact algorithm is known (unless $\text{P} = \text{NP}$), and standard exact approaches typically degrade rapidly on large instances.

---

### 3.7 Exact Methods vs. Heuristic / Metaheuristic Methods

| Criterion | Exact Methods (e.g., Branch & Bound, Branch & Cut) | Heuristic & Metaheuristic Methods (e.g., Local Search, Tabu Search, Guided Local Search) |
| :--- | :--- | :--- |
| **Optimality Guarantee** | Guarantees global optimality (or proves infeasibility) if run to completion. | No mathematical proof of global optimality; aims for high-quality near-optimal solutions. |
| **Runtime & Scalability** | Can time out or exhaust memory on large real-world instances. | Fast and scalable; produces usable plans within strict time budgets (seconds). |
| **Optimality Gap** | Reports exact upper/lower bounds and optimality gap if stopped early. | Does not inherently provide a global optimality gap. |
| **Role in ORP** | Valuable for small instances, benchmarking, and structured subproblems. | **Essential for daily commercial dispatch** (e.g., Google OR-Tools routing heuristics). |

*Note:* Modern solvers often combine both (e.g., primal heuristics inside exact MILP solvers, or matheuristics).

---

## 4. Supporting References & Links

1. **INFORMS — What is O.R. / Operations Research:**  
   https://www.informs.org/Explore/Operations-Research-Analytics
2. **Google OR-Tools — Linear Optimization, MIP, and Vehicle Routing Documentation:**  
   https://developers.google.com/optimization
3. **ZIB / SCIP Optimization Suite — Mixed-Integer Linear Programming Overview:**  
   https://www.scipopt.org/

---

## 5. Assumptions and Limitations

- **Scope Assumption:** This report covers foundational concepts needed for ORP's initial Logistics & Distribution MVP; non-linear programming (NLP) and stochastic/robust optimization are deferred to later phases.
- **Solver-Specific Behavior:** Exact performance characteristics depend on the specific problem formulation and solver chosen (to be evaluated in Task 3: `optimization-algorithms-solvers.md`).
- **Real-World Data Quality:** Mathematical optimality is only meaningful if input data (distances, travel times, capacities, time windows) is accurate and validated.

---

## 6. Conclusions

1. **MILP and Combinatorial Optimization** form the mathematical backbone of Smart Dispatch & Route Optimization.
2. **Infeasibility handling is mandatory:** Real-world dispatchers frequently encounter conflicting constraints; ORP must detect and explain infeasibility rather than failing silently.
3. **Exact vs. Heuristic trade-off:** Because VRP/VRPTW are NP-hard combinatorial problems, commercial dispatch responsiveness requires heuristic/metaheuristic engines (or hybrid approaches) for medium-to-large daily workloads, while exact methods remain useful for smaller benchmarks.

---

## 7. Recommendations for ORP

1. **Keep Modeling and Solving Decoupled from AI:** Use structured schemas (Decision Variables, Objectives, Constraints) as the strict contract between AI-assisted formulation and mathematical solvers.
2. **Build Explicit Infeasibility & Slack Reporting:** Design the platform to distinguish between *Feasible*, *Optimal*, and *Infeasible* states, and support dropping/penalizing orders when all constraints cannot be satisfied.
3. **Proceed to Task 2 (`logistics-optimization-problems.md`):** Apply these fundamentals directly to VRP, CVRP, and VRPTW mathematical formulations.
