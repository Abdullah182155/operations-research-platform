
# AGENTS.md

## 1. Project Overview

Operations Research Platform (ORP) is a platform for modeling, solving, and optimizing complex operational problems using Operations Research, mathematical optimization, and AI-assisted decision support.

The initial focus is logistics and distribution, starting with Smart Dispatch & Route Optimization.

## 2. Core Engineering Principles

- Build a modular, maintainable, and scalable system.
- Prefer simple and reliable solutions over unnecessary complexity.
- Follow established software engineering practices.
- Use free and open-source technologies whenever possible.
- Do not introduce paid APIs or services as required dependencies.
- Keep business logic independent of external AI providers.

## 3. AI and Optimization Principles

- AI is responsible for understanding natural-language requirements and assisting with problem formulation.
- Mathematical models and optimization solvers are responsible for calculating solutions.
- Never rely on AI-generated answers alone for mathematical correctness.
- Validate input data, constraints, feasibility, and solver results.
- Preserve traceability between user requirements, mathematical constraints, and generated solutions.
- Require human approval before critical operational actions.

## 4. Development Workflow

Follow this project lifecycle:

1. Research & Discovery
2. Planning & Architecture
3. Implementation
4. Evaluation & Improvement

Do not skip approved phases or introduce major implementation decisions without documenting their rationale.

## 5. Code Quality

- Write clean, readable, and maintainable code.
- Use meaningful names for files, variables, classes, and functions.
- Avoid unnecessary dependencies.
- Follow the conventions of each language and framework.
- Handle errors explicitly.
- Add appropriate tests for implemented functionality.
- Do not claim functionality works unless it has been tested.

## 6. Architecture and Design

- Maintain clear separation of responsibilities.
- Keep modules loosely coupled.
- Define clear interfaces between components.
- Avoid premature microservices and unnecessary infrastructure.
- Document significant architectural decisions.

## 7. Documentation

- Keep documentation consistent with the actual implementation.
- Document important assumptions, constraints, and technical decisions.
- Update relevant documentation when behavior or architecture changes.

## 8. AI Agent Rules

Before making changes:

- Inspect the relevant project structure and existing files.
- Understand the task and its scope.
- Identify assumptions and potential risks.

While making changes:

- Modify only what is necessary.
- Do not overwrite existing work without justification.
- Do not invent requirements or make undocumented architectural decisions.

After making changes:

- Run relevant tests and checks.
- Summarize modified files and important decisions.
- Report any incomplete work or known limitations.
