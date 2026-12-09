# AI-Assisted Problem Formulation & Modeling

**Research Date:** 2026-12-09  
**Phase:** Phase 1 — Research & Discovery  

---

## 1. Research Objective

Design a reliable, verifiable workflow where AI helps users express operational problems in natural language and converts them into structured optimization inputs—while preserving strict separation between **AI-assisted understanding** and **deterministic mathematical solving** (`AGENTS.md`).

---

## 2. Key Questions Investigated

1. How does Natural Language to Optimization (NL2Opt / LLM-assisted modeling) work in current research and practice?
2. What should AI handle versus what must remain strictly deterministic?
3. How can ORP extract constraints and validate data without generating silent mathematical errors?
4. How can ORP maintain end-to-end traceability between user requirements and mathematical constraints?
5. Can ORP's optimization engine operate 100% independently of any AI provider or LLM?

---

## 3. Technical Findings

### 3.1 Two Approaches to Natural Language → Mathematical Optimization

Academic benchmarks (such as **NL2OPT** and **OptiMUS**) reveal two distinct paradigms for using LLMs in Operations Research:

| Approach | How It Works | Strengths | Failure Modes & Commercial Risks | Suitability for ORP |
| :--- | :--- | :--- | :--- | :--- |
| **A. Free-Form Code / Model Generation** | LLM writes raw Python/OR-Tools/MILP code or mathematical equations directly from prose. | Flexible for arbitrary, novel academic problems. | High rate of silent semantic errors (flipped $\le / \ge$ signs, missing subtour/capacity terms, unit mismatches, hallucinated constraints) and code-execution security risks. | **Too risky for commercial MVP.** |
| **B. Schema-Guided Parameter & Constraint Extraction** | Engineers implement pre-tested, deterministic OR models (e.g., CVRPTW); LLM maps user language into a strict **Pydantic / JSON Schema** with explicit field descriptions and enums. | Eliminates syntax errors via constrained decoding; binds inputs to pre-engineered mathematical templates; supports deterministic validation and human review. | Limited to the supported problem catalog and schema fields until new templates are engineered; **schema compliance does not prove semantic intent**. | **Recommended for ORP.** |

*Note:* Even research frameworks like **OptiMUS** and dual-side verification systems highlight that unconstrained LLM modeling requires iterative debugging, structure-side checks, and solution-side checks to become trustworthy. For a commercial dispatch platform, parameterizing pre-verified OR templates is dramatically safer than executing LLM-written solver code.

---

### 3.2 Strict Responsibility Split: AI vs. Deterministic Core

| Stage | Handled By | Why |
| :--- | :--- | :--- |
| **Natural-Language Intake & Clarification** | **AI (LLM)** | Translates messy business language (*"Don't send heavy trucks downtown after 2 PM"*) into structured candidate rules or asks clarifying questions when ambiguous. |
| **Schema & Syntax Enforcement** | **Deterministic** (JSON Schema / Constrained Decoding + Pydantic) | Prevents malformed outputs, missing keys, invalid types, and out-of-bounds values. |
| **Data & Constraint Validation** | **Deterministic** (Domain Validators) | Checks unit consistency (kg, minutes), ID existence, time-window ordering ($e_i \le l_i$), and capacity feasibility. |
| **Human Review & Confirmation** | **Human Operator** | User inspects the structured summary (*"Trucks > 5t restricted from Zone A after 14:00"*) and approves before critical dispatch execution. |
| **Mathematical Model & Solving** | **Deterministic** (OR-Tools / Solver Engine) | Deterministically enforces the **encoded** template constraints (assuming validated parameters match user intent, confirmed via human review and verification). |
| **Result Verification & KPIs** | **Deterministic** (Independent Verifier) | Re-checks route loads, arrival times, distances, and totals independently—AI never invents or verifies numbers. |
| **Plain-Language Result Explanation** | **AI (Optional) / Templates** | Summarizes verified solver metrics and reason codes into readable dispatch notes without altering any numbers. |

---

### 3.3 Preventing Incorrect Formulations & Hallucinations

1. **Constrained Structured Outputs (Pydantic as Single Source of Truth):**
   - Define strict Pydantic models using `Literal` enums, numeric bounds (`ge`, `le`), and `@model_validator` cross-field checks (e.g., rejecting `end_time < start_time`).
   - Use bounded validation-repair retries (e.g., max 2–3 attempts) where exact `ValidationError` messages are returned to the LLM, or fall back to user clarification if validation still fails.
2. **Explicit Ambiguity Flagging (Never Guess Silently):**
   - The extraction schema should include an `ambiguities` / `missing_fields` list and `confidence` indicators.
   - Example: If a user writes *"deliver early morning"*, AI must flag `time_window` as ambiguous and ask *"Do you mean 06:00–09:00?"* rather than silently inventing timestamps.
3. **Source Grounding & Traceability (`ConstraintTrace`):**
   - Every extracted constraint must carry metadata linking it back to the user's original input:
     - `rule_id`: unique identifier (e.g., `RULE-003`)
     - `source_quote`: exact substring from the user prompt or CSV column
     - `constraint_type`: canonical enum (e.g., `VEHICLE_TIME_WINDOW`, `ZONE_RESTRICTION`, `MAX_ROUTE_DURATION`)
     - `parameters`: structured values (`max_duration_minutes: 480`)
   - Grounding validators verify that `source_quote` exists in the input text to reduce fabricated constraints, though they cannot guarantee semantic accuracy if the LLM misinterprets a subtle operational rule.
4. **Semantic Preview & Mandatory Review Before Solving:**
   - Because JSON/Pydantic schema validation only verifies data types and structural rules—not whether an extracted rule faithfully matches the user's operational intent—ORP must display extracted rules in plain human-readable tables before running the solver (`Human-in-the-Loop`).

---

### 3.4 Independence from External / Paid AI Providers

Consistent with `AGENTS.md`:
- **100% AI-Optional Core:** The optimization engine accepts canonical structured JSON/Pydantic problem definitions directly. Users can always upload CSV/Excel files and edit rules via standard UI forms **without using AI at all**.
- **Provider-Agnostic Adapter (`LLMProvider`):** Any AI intake component sits behind a thin adapter interface, allowing zero-cost operation without paid APIs (e.g., disabled by default, optional local models via Ollama on CPU/4 GB VRAM, or user-supplied API keys) with zero business logic tied to a vendor.

---

## 4. Supporting References & Links

1. **AhmadiTeshnizi, A. et al. (Stanford) — *OptiMUS: Optimization Modeling Using MIP Solvers and Large Language Models*:**  
   https://arxiv.org/abs/2310.06116
2. **AhmadiTeshnizi, A. et al. — *OptiMUS-0.3: Using Large Language Models to Model and Solve Optimization Problems at Scale*:**  
   https://arxiv.org/abs/2407.19633
3. **Mostajabdaveh, M. et al. — *Optimization modeling and verification from problem specifications using a multi-agent multi-stage LLM framework* (INFOR: Information Systems and Operational Research, 2024):**  
   https://doi.org/10.1080/03155986.2024.2381306
4. **Pydantic Official Documentation (Schema & Validation):**  
   https://docs.pydantic.dev/

---

## 5. Assumptions and Limitations

- **Catalog-Bound Modeling Scope:** Schema-guided extraction assumes the user's request maps to supported problem templates (starting with CVRPTW + extensions). Truly novel mathematical constraints outside the schema require engineering a new deterministic template rather than letting AI generate unverified code.
- **Small Local LLM Constraints:** On 16 GB RAM / 4 GB VRAM hardware, small quantized local models (e.g., 3B–7B parameters) can assist with simple structured JSON extraction, but latency and reasoning accuracy are lower than frontier models—making deterministic validation and human review even more essential.
- **No Unverified Natural-Language-to-Code Execution:** This report assumes ORP will not execute raw LLM-generated Python solver scripts in production.

---

## 6. Conclusions

1. **Schema-Guided Templates Beat Free-Form Code Generation:** Mapping natural language into strict, Pydantic-validated templates prevents syntax errors and unsafe code execution while keeping underlying optimization math engineered by humans—though **human confirmation remains essential to verify semantic intent**.
2. **Traceability Requires Explicit Metadata:** Linking every mathematical constraint to a `rule_id` and `source_quote` gives users clear auditability from prompt → constraint → solver outcome.
3. **AI Must Remain Strictly Optional:** Because the canonical problem schema decouples intake from optimization, ORP works fully via structured UI/Excel without AI and avoids mandatory paid LLM dependencies.

---

## 7. Recommendations for ORP

1. **Build the Canonical Problem Schema First (No AI Dependency):** Treat structured Pydantic schemas + CSV/Excel import + UI forms as the primary, self-sufficient intake path for the MVP.
2. **Add AI Intake as an Optional Formulation Assistant:** Implement natural-language constraint extraction behind a provider-agnostic interface that outputs structured drafts with `source_quote` traceability and explicit `ambiguities`.
3. **Enforce a Mandatory Review Gate:** Require human confirmation of extracted constraints and defaults before dispatching optimization results to operations.
4. **Proceed to Task 6 (`verification-reliability.md`):** Define the independent validation, infeasibility diagnosis, and reproducibility mechanisms that verify every solver output.
