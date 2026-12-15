# AGENTS.md

Practical engineering instructions for AI coding agents working on the **Operations Research Platform (ORP)**.

## 1. Required Startup Reading

Before proposing or implementing changes:

1. Read [`README.md`](README.md) for product vision, staged roadmap, and current status.
2. Read this file (`AGENTS.md`) for engineering constraints and delivery rules.
3. Read [`docs/ORP-ENGINEERING-REFERENCE.md`](docs/ORP-ENGINEERING-REFERENCE.md) as the default consolidated project context.
4. Consult **only the specific retained research report(s)** in `research/` needed for your current task (do not load all 10 research files by default).

## 2. Project Direction & Evidence Honesty

- **Staged Full-Platform Direction:** ORP is intended to be a complete logistics and distribution platform built in ordered engineering stages (Stage 1: shared foundations and Smart Dispatch & Route Optimization → Stage 2: dispatch execution & monitoring → Stage 3: broader logistics integration & OR expansion). Stages represent **build order only**; completing Stage 1 alone does not authorize customer outreach.
- **Build-Full-Platform-First User Direction:** The owner has explicitly chosen to complete the **full agreed logistics and distribution platform** before contacting logistics companies or conducting customer interviews.
- **Strict Honesty Rule:** Never claim that market demand, customer fit, willingness to pay, or ROI has been validated, do not invent unresearched modules as approved requirements (mark open areas explicitly), and keep Phase 1 technology choices framed as **research candidates** until formally approved in Phase 2.

## 3. Project Lifecycle

Follow these phases in order:

1. **Research & Discovery** — Desk research documented in `research/`.
2. **Planning & Architecture** *(Current Next Phase)* — Define full agreed logistics platform scope across Stages 1–3, completion criteria before outreach, architecture, interfaces, data schemas, and local benchmarks (explicitly flagging open items needing more research).
3. **Implementation** — Build the platform in planned stages.
4. **Evaluation & Improvement** — Verify mathematical correctness, solution quality, performance, and commercial readiness.

Do not skip phases or introduce major architectural decisions without documenting their rationale.

## 4. Architecture & Code Quality Rules

- Inspect relevant existing files and structure before editing.
- Prefer a clean **modular monolith** with explicit component boundaries (`ProblemDefinition` → `MatrixProvider` → `SolverAdapter` → `SolutionVerifier` → `ExplanationBuilder`); avoid premature microservices or unnecessary infrastructure.
- Keep modules loosely coupled and avoid unnecessary third-party dependencies.
- Prioritize free and open-source tools; do not introduce paid APIs or services as required dependencies.
- Keep all core business logic and optimization pipelines **100% independent of external AI providers**.
- Handle errors explicitly, normalize/validate all inputs before optimization, and avoid silent fallbacks.
- Keep documentation synchronized whenever behavior, interfaces, or architecture change.

## 5. Mathematical Optimization & AI Reliability Rules

- **Solvers Calculate; AI Assists Only:** Mathematical models and optimization solvers compute solutions. AI may assist natural-language problem formulation into pre-engineered, schema-validated templates, and must never act as the mathematical correctness authority or execute unverified generated solver code.
- **Independent Verification:** Validate inputs pre-solve and verify returned routes, capacities, time windows, partition completeness, and objective values independently outside the solver (`SolutionVerifier`).
- **Explicit Infeasibility & Partial Solutions:** Handle conflicting constraints, timeouts, and unassigned orders transparently with clear status codes and diagnostic explanations.
- **Traceability:** Preserve clear traceability between user requirements/constraints, solver inputs, and verified solutions.
- **Human Approval Gate:** Require explicit human review and approval before critical operational actions (such as committing/dispatching routes).

## 6. Topic-to-Research Map

Consult the relevant file(s) in `research/` when deeper detail is needed:

- **OR fundamentals, LP/IP/MILP, and routing math (VRP/CVRP/VRPTW):**
  - [`research/operations-research-fundamentals.md`](research/operations-research-fundamentals.md)
  - [`research/logistics-optimization-problems.md`](research/logistics-optimization-problems.md)
- **Solver selection, metaheuristics, and open-source licensing:**
  - [`research/optimization-algorithms-solvers.md`](research/optimization-algorithms-solvers.md)
- **Data ingestion, road distance/time matrices, geocoding, and system feasibility:**
  - [`research/technical-feasibility.md`](research/technical-feasibility.md)
- **AI-assisted problem formulation, schema constraints, and traceability:**
  - [`research/ai-assisted-modeling.md`](research/ai-assisted-modeling.md)
- **Verification architecture, status interpretation, diagnostics, and auditability:**
  - [`research/verification-reliability.md`](research/verification-reliability.md)
- **Product, operational challenges, customers, competitors, and alternatives:**
  - [`research/problem-market-research.md`](research/problem-market-research.md)
  - [`research/customer-research.md`](research/customer-research.md)
  - [`research/competitor-analysis.md`](research/competitor-analysis.md)
  - [`research/existing-solutions.md`](research/existing-solutions.md)

## 7. Review & Delivery Checklist

Before concluding any task, explicitly verify and report:

- **Files Modified:** Exact list of created, edited, or deleted files.
- **Key Decisions:** Any design, modeling, or scope decisions and their rationale.
- **Checks Performed:** Exact tests, linters, schema checks, or verification runs actually executed after the final edit (never claim functionality works unless tested).
- **Limitations & Open Items:** Known gaps, unverified assumptions, or incomplete work.
