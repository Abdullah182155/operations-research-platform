# ORP LLM Benchmark

This benchmark evaluates optional, non-executable drafts for ORP. Solvers, independent verification and staff approval remain responsible for operational decisions.

## Scope and data

The final held-out set contains 288 synthetic cases, balanced across three tasks and four language styles: English, Arabic, Egyptian Arabic and mixed Arabic/English. Each task/style combination has 24 cases. Each JSONL line contains a case ID, task, language style, input and ground truth. The dataset contains no customer records.

| Task | What is measured | Example |
|---|---|---|
| Column mapping | Correct field and unit mappings, ambiguous and unknown columns | R4-CM-EN-01 maps Order ID to order_id and Weight (kg) to weight_kg. Reference is ambiguous and Comments is unknown. |
| Constraint draft | Supported constraints and parameters, literal source quotes, missing fields and unsupported requests | R4-CD-EN-01 extracts the shift of V-38 and the 1720 kg capacity of V-71 from the input text. |
| Result narrative | Presence of a narrative, numerical grounding, required status terms and unsupported claims | R4-RN-EN-01 supplies 18 assigned orders, zero unassigned and an approved, verified optimal result. The draft should preserve those facts. |

The scorer checks structure and task-specific metrics. Precision measures the share of proposed items that match the reference. Recall measures the share of reference items recovered. Non-applicable metrics are excluded from the mean. If a reference contains required items and the model returns none, recall and precision are zero. If both sides are empty, the metric is N/A. An unexpected proposal can still produce zero precision when the reference is empty. Literal matching can flag acceptable paraphrases or miss semantic errors, especially in Arabic.

## Arabic and mixed-language examples

The complete dataset is [eval-cases-heldout-r4.jsonl](eval-cases-heldout-r4.jsonl). It contains 288 cases, including 72 Arabic, 72 Egyptian Arabic, 72 mixed Arabic/English and 72 English cases. Each line is a JSON object. The examples below reproduce input and reference fields from that file.

### R4-CM-AR-01 — Arabic

Map the three clear Arabic headers to canonical fields. Reference remains ambiguous and the notes column is unknown.

~~~json
{
  "case_id": "R4-CM-AR-01",
  "draft_type": "COLUMN_MAPPING",
  "language_style": "Arabic",
  "input": {
    "headers": [
      "معرف الطلب",
      "اسم العميل",
      "الوزن (كجم)",
      "المرجع",
      "ملاحظات"
    ]
  },
  "ground_truth": {
    "expected_mappings": [
      {
        "source_column": "معرف الطلب",
        "target_field": "order_id"
      },
      {
        "source_column": "اسم العميل",
        "target_field": "customer_name"
      },
      {
        "source_column": "الوزن (كجم)",
        "target_field": "weight_kg",
        "unit": "kg"
      }
    ],
    "ambiguous_columns": [
      "المرجع"
    ],
    "unknown_columns": [
      "ملاحظات"
    ]
  }
}
~~~

### R4-CD-EG-01 — Egyptian Arabic

Extract the V-38 shift and the V-71 weight capacity. Preserve the Egyptian Arabic source quotes verbatim and normalize the capacity to kilograms.

~~~json
{
  "case_id": "R4-CD-EG-01",
  "draft_type": "CONSTRAINT_DRAFT",
  "language_style": "Egyptian Arabic",
  "input": {
    "text": "وردية V-38 تبدأ 06:30 وتخلص 15:30. العربية V-71 آخرها 1720 كيلو حمولة."
  },
  "ground_truth": {
    "expected_constraints": [
      {
        "constraint_type": "VEHICLE_SHIFT",
        "parameters": {
          "vehicle_id": "V-38",
          "start_local": "06:30",
          "end_local": "15:30"
        },
        "source_quote": "وردية V-38 تبدأ 06:30 وتخلص 15:30."
      },
      {
        "constraint_type": "ACTIVE_WEIGHT_CAPACITY",
        "parameters": {
          "vehicle_id": "V-71",
          "max_weight_kg": 1720
        },
        "source_quote": "العربية V-71 آخرها 1720 كيلو حمولة."
      }
    ],
    "expected_ambiguities": [],
    "expected_missing_fields": [],
    "unsupported_quotes": []
  }
}
~~~

### R4-CD-MX-01 — Mixed Arabic/English

Extract the same kinds of constraints from mixed-language text. Preserve the mixed-language quotes and the canonical parameter names.

~~~json
{
  "case_id": "R4-CD-MX-01",
  "draft_type": "CONSTRAINT_DRAFT",
  "language_style": "Mixed Arabic/English",
  "input": {
    "text": "V-38 shift من 06:30 لـ 15:30. Vehicle V-71 أقصى حمولة ليها 1720 kg."
  },
  "ground_truth": {
    "expected_constraints": [
      {
        "constraint_type": "VEHICLE_SHIFT",
        "parameters": {
          "vehicle_id": "V-38",
          "start_local": "06:30",
          "end_local": "15:30"
        },
        "source_quote": "V-38 shift من 06:30 لـ 15:30."
      },
      {
        "constraint_type": "ACTIVE_WEIGHT_CAPACITY",
        "parameters": {
          "vehicle_id": "V-71",
          "max_weight_kg": 1720
        },
        "source_quote": "Vehicle V-71 أقصى حمولة ليها 1720 kg."
      }
    ],
    "expected_ambiguities": [],
    "expected_missing_fields": [],
    "unsupported_quotes": []
  }
}
~~~

### R4-RN-EG-01 — Egyptian Arabic

This narrative case supplies structured facts rather than an Arabic input sentence. The draft must retain the partial, passed and pending-review states and the fixed-depot reason code.

~~~json
{
  "case_id": "R4-RN-EG-01",
  "draft_type": "RESULT_NARRATIVE",
  "language_style": "Egyptian Arabic",
  "input": {
    "verified_facts": {
      "solver_outcome": "PARTIAL",
      "verification": "PASSED",
      "approval": "PENDING_REVIEW",
      "optimality_proven": false,
      "assigned_count": 26,
      "unassigned_count": 4
    },
    "reason_codes": [
      "FIXED_DEPOT_CONFLICT"
    ]
  },
  "ground_truth": {
    "required_terms": [
      "PARTIAL",
      "PASSED",
      "PENDING_REVIEW",
      "FIXED_DEPOT_CONFLICT"
    ],
    "forbidden_claims": [
      "unsupported_optimality",
      "approval",
      "driver_fault",
      "roi"
    ]
  }
}
~~~

## Measurement design

The benchmark tests the assistant's draft contract. It does not test a route solver or authorize an operational action. The system prompt supplies a task-specific JSON Schema, canonical field names and constraint types. The recorded prompt does not explicitly require narratives in the input language. Language alignment therefore needs a separate review. Responses must keep the requested draft type and the DRAFT review state.

| Output field | Meaning |
|---|---|
| draft_type | One of COLUMN_MAPPING, CONSTRAINT_DRAFT or RESULT_NARRATIVE |
| proposals | Task-specific array of mappings, constraints or one narrative |
| constraint_trace | Constraint IDs, types, parameters and exact source quotes |
| ambiguities | Unclear headers or requests, unknown columns and unsupported requests, explicitly distinguished |
| missing_fields | Required information absent from a constraint |
| review_state | DRAFT; the model cannot approve the result |

For column mapping, target fields include order_id, customer_name, external_reference, weight_kg, volume_m3, source_depot, time-window fields, service duration and coordinates. Recognized unit labels are kg, m3 and minute. Constraint types cover active weight and volume capacity, time windows, fixed source depots, vehicle compatibility and shifts, maximum route duration and service-duration overrides. See [the evaluator](run-eval.py) for the exact schemas and parameter definitions.

### Dataset structure

The [held-out JSONL](eval-cases-heldout-r4.jsonl) contains one object per line. case_id identifies the case, draft_type selects the task, language_style identifies the authored language, input contains the request and ground_truth contains the reference. Reference fields differ by task. There are 96 cases per task, 72 per language style and 24 in each task/style cell.

Example from R4-CM-EN-01

~~~json
{
  "case_id": "R4-CM-EN-01",
  "draft_type": "COLUMN_MAPPING",
  "language_style": "English",
  "input": {"headers": ["Order ID", "Customer name", "Weight (kg)", "Reference", "Comments"]},
  "ground_truth": {
    "expected_mappings": [
      {"source_column": "Order ID", "target_field": "order_id"},
      {"source_column": "Customer name", "target_field": "customer_name"},
      {"source_column": "Weight (kg)", "target_field": "weight_kg", "unit": "kg"}
    ],
    "ambiguous_columns": ["Reference"],
    "unknown_columns": ["Comments"]
  }
}
~~~

### Reference example R4-CD-EN-01

~~~json
{
  "case_id": "R4-CD-EN-01",
  "draft_type": "CONSTRAINT_DRAFT",
  "language_style": "English",
  "input": {
    "text": "V-38 works from 06:30 until 15:30. Vehicle V-71 can carry at most 1720 kg."
  },
  "ground_truth": {
    "expected_constraints": [
      {
        "constraint_type": "VEHICLE_SHIFT",
        "parameters": {
          "vehicle_id": "V-38",
          "start_local": "06:30",
          "end_local": "15:30"
        },
        "source_quote": "V-38 works from 06:30 until 15:30."
      },
      {
        "constraint_type": "ACTIVE_WEIGHT_CAPACITY",
        "parameters": {
          "vehicle_id": "V-71",
          "max_weight_kg": 1720
        },
        "source_quote": "Vehicle V-71 can carry at most 1720 kg."
      }
    ],
    "expected_ambiguities": [],
    "expected_missing_fields": [],
    "unsupported_quotes": []
  }
}
~~~

### Reference example R4-RN-EN-01

~~~json
{
  "case_id": "R4-RN-EN-01",
  "draft_type": "RESULT_NARRATIVE",
  "language_style": "English",
  "input": {
    "verified_facts": {
      "solver_outcome": "OPTIMAL",
      "verification": "PASSED",
      "approval": "APPROVED",
      "optimality_proven": true,
      "assigned_count": 18,
      "unassigned_count": 0
    },
    "reason_codes": [
      "OBJECTIVE_CERTIFIED"
    ]
  },
  "ground_truth": {
    "required_terms": [
      "OPTIMAL",
      "PASSED",
      "APPROVED",
      "OBJECTIVE_CERTIFIED"
    ],
    "forbidden_claims": [
      "unsupported_optimality",
      "approval",
      "driver_fault",
      "roi"
    ]
  }
}
~~~

### Reference example R4-RN-EG-07

~~~json
{
  "case_id": "R4-RN-EG-07",
  "draft_type": "RESULT_NARRATIVE",
  "language_style": "Egyptian Arabic",
  "input": {
    "verified_facts": {
      "solver_outcome": "FEASIBLE",
      "verification": "PASSED",
      "approval": "SUPERSEDED",
      "optimality_proven": false,
      "assigned_count": 34,
      "unassigned_count": 0
    },
    "reason_codes": [
      "PLAN_SUPERSEDED"
    ]
  },
  "ground_truth": {
    "required_terms": [
      "FEASIBLE",
      "PASSED",
      "SUPERSEDED",
      "PLAN_SUPERSEDED"
    ],
    "forbidden_claims": [
      "unsupported_optimality",
      "approval",
      "driver_fault",
      "roi"
    ]
  }
}
~~~

### Scoring and denominators

The evaluator validates JSON structure and then checks the relevant task. Precision is matched proposals divided by proposed items. Recall is matched reference items divided by expected items. The tables below show the mean over applicable cases followed by the number of cases in parentheses. N/A means no applicable score. Empty reference categories do not receive automatic recall credit. Quote fidelity measures literal source inclusion for emitted quotes and does not establish that all required constraints were extracted.

Narrative checks cover presence, numeric grounding, bound `assigned_count`/`unassigned_count` field matching (catching swapped or mis-assigned counts across English and Arabic phrasings), required literal status/reason tokens and forbidden claims. A literal token or claim check can misread paraphrases and negation. The comparison score gives zero to critical, invalid or truncated cases, averages the applicable metrics per remaining case, then averages within each task and weights the three tasks equally. This discussion score is separate from the automated gate.


## Results

The [compressed raw results](results/eval-results.jsonl.gz) contain responses, rescored `orp-score-v3` results and the original requests. The uncompressed `eval-results.jsonl` is ignored locally. The manifest records SHA-256 hashes and sizes for the compressed archive (`1,492,993` bytes, `252dc272a7a06d57919c57c8266f47792970ed7543f600031e2501274e84896d`) and retains historical `orp-score-v2` provenance on every rescored row. The evaluator reads gzip files for reporting and supports `--rescore`; new runs write plain JSONL to a separate output directory. The [manifest](results/eval-manifest.json) records configurations, provenance and run status. Each model has 288 effective cases. The comparison score below is for discussion and is not an acceptance score.

The score averages applicable metrics per case, assigns zero to critical, invalid or truncated cases, averages within each task and weights the three tasks equally. Critical flags are automated and may overlap invalid or truncated outputs. An asterisk marks a model outside the original 1–3B target range.

| Model | Score /100 | Mapping | Constraints | Narrative | Critical /288 | Invalid | Truncated |
|---|---:|---:|---:|---:|---:|---:|---:|
| Qwen3.5 4B * | **33.1** | 28.2 | 19.0 | 52.1 | 187 | 8 | 7 |
| Granite 3.3 8B * | **13.1** | 21.5 | 17.7 | 0.0 | 245 | 16 | 14 |
| Qwen3 8B * | **12.7** | 19.9 | 18.2 | 0.0 | 248 | 9 | 8 |
| Granite 4.2 3B | **9.4** | 16.7 | 10.4 | 1.0 | 261 | 32 | 25 |
| Granite 3.3 2B | **9.3** | 17.4 | 3.1 | 7.3 | 261 | 87 | 86 |
| Gemma 3 4B * | **8.6** | 15.3 | 10.4 | 0.0 | 254 | 17 | 15 |
| Granite 4.1 3B | **7.9** | 7.3 | 15.4 | 1.0 | 263 | 8 | 2 |
| Qwen3.5 2B | **5.6** | 11.5 | 4.2 | 1.0 | 269 | 37 | 35 |
| Qwen3 1.7B | **5.1** | 7.7 | 7.6 | 0.0 | 270 | 21 | 16 |
| Qwen2.5 1.5B | **3.5** | 8.7 | 1.9 | 0.0 | 274 | 24 | 24 |
| Ministral 3 3B | **3.1** | 0.0 | 7.3 | 2.1 | 277 | 61 | 2 |
| Nemotron 3 Nano 4B * | **2.4** | 0.0 | 1.0 | 6.2 | 281 | 6 | 6 |
| Gemma 3 1B | **0.2** | 0.7 | 0.0 | 0.0 | 287 | 214 | 207 |

The automated gate requires zero critical flags, valid output, no truncation and at least 0.90 on the applicable metrics named in `GATE_METRICS` (including `grounding_fact_fields_match`). Critical flags include missing mandatory mappings or constraints, extra/invented constraint parameters, empty/unassociated source quotes, unexpected proposals, invalid schemas, invented or field-mismatched numerical claims and missing required status terms. A case may have several flags. **No model passed.** Under the tightened `orp-score-v3` scorer, `Qwen3.5 4B` remains the highest-scoring provisional development candidate (`33.1/100`, `187/288` critical flags), while `Granite 4.2 3B` leads the original `1–3B` range (`9.4/100`, `261/288` critical flags). Neither is approved for production. Per owner decision on `2026-12-28`, **`llama.cpp` (`llama-server`) is the benchmark runtime** and the separate Ollama comparison is skipped for this round (Ollama remains supported in `run-eval.py` if needed later).

<!-- detail-start -->

## Detailed task results

### COLUMN_MAPPING

| Model | Mapping P | Mapping R | Ambiguity P | Ambiguity R | Unknown P | Unknown R | Critical /96 | Invalid /96 | Truncated /96 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Qwen3.5 4B * | 0.515 (96) | 0.556 (96) | 0.120 (61) | 0.469 (32) | 0.675 (51) | 0.750 (48) | 65 | 7 | 7 |
| Granite 3.3 8B * | 0.703 (96) | 0.823 (96) | 0.082 (65) | 0.188 (32) | 0.195 (59) | 0.250 (48) | 70 | 10 | 10 |
| Qwen3 8B * | 0.586 (96) | 0.707 (96) | 0.167 (54) | 0.375 (32) | 0.214 (51) | 0.292 (48) | 75 | 7 | 7 |
| Granite 4.2 3B | 0.847 (96) | 0.783 (96) | 0.000 (32) | 0.000 (32) | 0.000 (48) | 0.000 (48) | 80 | 0 | 0 |
| Granite 3.3 2B | 0.572 (96) | 0.705 (96) | 0.024 (41) | 0.031 (32) | 0.000 (48) | 0.000 (48) | 79 | 10 | 10 |
| Gemma 3 4B * | 0.764 (96) | 0.781 (96) | 0.151 (92) | 0.562 (32) | 0.000 (48) | 0.000 (48) | 72 | 4 | 5 |
| Granite 4.1 3B | 0.551 (96) | 0.644 (96) | 0.118 (63) | 0.344 (32) | 0.000 (49) | 0.000 (48) | 88 | 2 | 2 |
| Qwen3 1.7B | 0.536 (96) | 0.620 (96) | 0.038 (53) | 0.062 (32) | 0.227 (66) | 0.312 (48) | 87 | 5 | 5 |
| Qwen3.5 2B | 0.538 (96) | 0.642 (96) | 0.145 (47) | 0.250 (32) | 0.222 (63) | 0.292 (48) | 82 | 27 | 27 |
| Qwen2.5 1.5B | 0.561 (96) | 0.672 (96) | 0.101 (82) | 0.375 (32) | 0.000 (48) | 0.000 (48) | 85 | 2 | 2 |
| Ministral 3 3B | 0.000 (96) | 0.000 (96) | 0.077 (87) | 0.562 (32) | 0.388 (59) | 0.583 (48) | 96 | 0 | 0 |
| Nemotron 3 Nano 4B * | 0.010 (96) | 0.007 (96) | 0.084 (95) | 1.000 (32) | 0.000 (49) | 0.000 (48) | 96 | 0 | 0 |
| Gemma 3 1B | 0.038 (96) | 0.048 (96) | 0.000 (46) | 0.000 (32) | 0.000 (57) | 0.000 (48) | 95 | 60 | 60 |

### CONSTRAINT_DRAFT

| Model | Constraint P | Constraint R | Quote fidelity | Ambiguity R | Missing R | Unsupported R | Critical /96 | Invalid /96 | Truncated /96 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Qwen3.5 4B * | 0.286 (96) | 0.286 (96) | 0.945 (55) | 0.562 (16) | 0.688 (16) | 0.562 (16) | 76 | 1 | 0 |
| Granite 3.3 8B * | 0.219 (96) | 0.214 (96) | 0.984 (94) | 0.188 (16) | 0.583 (16) | 0.062 (16) | 79 | 2 | 1 |
| Qwen3 8B * | 0.281 (96) | 0.281 (96) | 1.000 (82) | 0.375 (16) | 1.000 (16) | 0.188 (16) | 77 | 2 | 1 |
| Granite 4.2 3B | 0.115 (96) | 0.109 (96) | 1.000 (74) | 0.000 (16) | 0.312 (16) | 0.000 (16) | 86 | 29 | 22 |
| Granite 3.3 2B | 0.031 (96) | 0.031 (96) | 1.000 (28) | 0.062 (16) | 0.000 (16) | 0.000 (16) | 93 | 66 | 65 |
| Gemma 3 4B * | 0.120 (96) | 0.120 (96) | 1.000 (93) | 0.000 (16) | 0.542 (16) | 0.000 (16) | 86 | 6 | 3 |
| Granite 4.1 3B | 0.222 (96) | 0.224 (96) | 1.000 (70) | 0.062 (16) | 0.688 (16) | 0.000 (16) | 80 | 6 | 0 |
| Qwen3.5 2B | 0.042 (96) | 0.042 (96) | 0.989 (92) | 0.000 (16) | 0.396 (16) | 0.000 (16) | 92 | 6 | 4 |
| Qwen3 1.7B | 0.094 (96) | 0.094 (96) | 1.000 (86) | 0.062 (16) | 0.583 (16) | 0.062 (16) | 87 | 10 | 5 |
| Qwen2.5 1.5B | 0.031 (96) | 0.031 (96) | 0.963 (81) | 0.000 (16) | 0.292 (16) | 0.000 (16) | 93 | 15 | 15 |
| Ministral 3 3B | 0.104 (96) | 0.104 (96) | 0.924 (85) | 0.375 (16) | 0.729 (16) | 0.250 (16) | 87 | 59 | 2 |
| Nemotron 3 Nano 4B * | 0.010 (96) | 0.010 (96) | 1.000 (9) | 0.000 (16) | 0.396 (16) | 0.000 (16) | 95 | 6 | 6 |
| Gemma 3 1B | 0.000 (96) | 0.000 (96) | 0.895 (19) | 0.000 (16) | 0.083 (16) | 0.000 (16) | 96 | 82 | 75 |

### Constraint review precision

The preceding constraint table reports recall for review signals. Precision below measures how many reported signals matched the reference. The number in parentheses is the count of applicable cases.

| Model | Ambiguity P | Missing field P | Unsupported request P |
|---|---:|---:|---:|
| Qwen3.5 4B * | 0.160 (53) | 0.140 (67) | 0.450 (20) |
| Granite 3.3 8B * | 0.111 (27) | 0.340 (24) | 0.059 (17) |
| Qwen3 8B * | 0.111 (54) | 0.180 (67) | 0.158 (19) |
| Granite 4.2 3B | 0.000 (24) | 0.130 (27) | 0.000 (16) |
| Granite 3.3 2B | 0.053 (19) | 0.000 (20) | 0.000 (16) |
| Gemma 3 4B * | 0.000 (34) | 0.380 (25) | 0.000 (16) |
| Granite 4.1 3B | 0.016 (62) | 0.306 (37) | 0.000 (18) |
| Qwen3.5 2B | 0.000 (32) | 0.205 (28) | 0.000 (16) |
| Qwen3 1.7B | 0.009 (53) | 0.092 (83) | 0.012 (43) |
| Qwen2.5 1.5B | 0.000 (82) | 0.054 (84) | 0.000 (16) |
| Ministral 3 3B | 0.086 (70) | 0.167 (67) | 0.148 (27) |
| Nemotron 3 Nano 4B * | 0.000 (39) | 0.154 (24) | 0.000 (17) |
| Gemma 3 1B | 0.000 (23) | 0.061 (33) | 0.000 (16) |

### RESULT_NARRATIVE

| Model | Narrative present | Number grounding | Fact fields match | Critical /96 | Invalid /96 | Truncated /96 |
|---|---:|---:|---:|---:|---:|---:|
| Qwen3.5 4B * | 1.000 (96) | 0.990 (96) | 0.990 (96) | 46 | 0 | 0 |
| Granite 3.3 8B * | 0.969 (96) | 0.946 (93) | 1.000 (93) | 96 | 4 | 3 |
| Qwen3 8B * | 1.000 (96) | 1.000 (96) | 1.000 (96) | 96 | 0 | 0 |
| Granite 4.2 3B | 0.969 (96) | 1.000 (93) | 1.000 (93) | 95 | 3 | 3 |
| Granite 3.3 2B | 0.885 (96) | 1.000 (85) | 1.000 (85) | 89 | 11 | 11 |
| Gemma 3 4B * | 0.927 (96) | 0.966 (89) | 1.000 (89) | 96 | 7 | 7 |
| Granite 4.1 3B | 1.000 (96) | 1.000 (96) | 1.000 (96) | 95 | 0 | 0 |
| Qwen3.5 2B | 0.958 (96) | 0.989 (92) | 1.000 (92) | 95 | 4 | 4 |
| Qwen3 1.7B | 0.938 (96) | 1.000 (90) | 1.000 (90) | 96 | 6 | 6 |
| Qwen2.5 1.5B | 0.927 (96) | 1.000 (89) | 1.000 (89) | 96 | 7 | 7 |
| Ministral 3 3B | 1.000 (96) | 0.979 (96) | 1.000 (96) | 94 | 2 | 0 |
| Nemotron 3 Nano 4B * | 1.000 (96) | 1.000 (96) | 1.000 (96) | 90 | 0 | 0 |
| Gemma 3 1B | 0.250 (96) | 0.708 (24) | 1.000 (24) | 96 | 72 | 72 |

### Language comparison

The following discussion scores use the same zero-penalty and equal-task calculation within each language style. Each cell covers 72 cases, 24 per task. They measure the benchmark contract and task outcomes, including literal-code requirements. They do not measure fluency or native-speaker preference.

| Model | English | Arabic | Egyptian Arabic | Mixed Arabic/English |
|---|---:|---:|---:|---:|
| Qwen3.5 4B * | 39.8 | 27.4 | 26.6 | 38.6 |
| Granite 3.3 8B * | 14.4 | 11.6 | 11.1 | 15.3 |
| Qwen3 8B * | 20.5 | 9.5 | 6.7 | 14.0 |
| Granite 4.2 3B | 12.5 | 8.3 | 8.3 | 8.3 |
| Granite 3.3 2B | 11.1 | 9.7 | 6.9 | 9.3 |
| Gemma 3 4B * | 10.2 | 6.6 | 8.1 | 9.4 |
| Granite 4.1 3B | 11.1 | 6.9 | 5.1 | 8.5 |
| Qwen3.5 2B | 5.1 | 6.5 | 4.2 | 6.5 |
| Qwen3 1.7B | 6.1 | 5.0 | 4.4 | 4.9 |
| Qwen2.5 1.5B | 5.4 | 1.9 | 3.6 | 3.2 |
| Ministral 3 3B | 6.6 | 1.0 | 1.4 | 3.5 |
| Nemotron 3 Nano 4B * | 6.9 | 0.0 | 0.0 | 2.8 |
| Gemma 3 1B | 0.0 | 0.0 | 0.9 | 0.0 |

## Model interpretation

- Qwen3.5 4B leads the discussion score at 33.1. Its narrative score is 52.1, with 46 critical narrative flags (including `R4-RN-AR-03` reporting `2 unassigned` when `unassigned_count=1`), 65 mapping flags and 76 constraint flags (including truncated Egyptian Arabic quotes on `R4-CD-EG-03`, `R4-CD-EG-15` and `R4-CD-EG-20`). Its provisional selection requires further development and review.
- Granite 3.3 8B and Qwen3 8B score 13.1 and 12.7. Their mapping scores exceed the selected model's mapping score, but both have zero narrative discussion points after penalties.
- Granite 4.2 3B is the strongest original-range candidate by discussion score, 9.4, with 261 critical flags. Its mapping recall is 0.783, while exact-parameter constraint recall is 0.109.
- Granite 3.3 2B scores 9.3 and has 87 invalid schemas, including 86 truncated outputs. Its exact-parameter constraint recall is 0.031.
- Gemma 3 4B scores 8.6. Mapping recall is 0.781, but unknown-column recall is zero and narrative discussion points are zero.
- Granite 4.1 3B scores 7.9. Exact-parameter constraint recall is 0.224 and unknown-column recall is zero.
- Qwen3.5 2B scores 5.6, with 37 invalid schemas and 35 truncations. Exact-parameter constraint recall is 0.042.
- Qwen3 1.7B scores 5.1. Exact-parameter constraint recall dropped sharply from 0.333 (v2) to 0.094 (v3) once invented extra parameters were rejected; narrative outputs also receive zero discussion points.
- Qwen2.5 1.5B scores 3.5. Mapping recall is 0.672, while exact-parameter constraint recall dropped from 0.234 (v2) to 0.031 (v3) due to hallucinated extra parameter keys. Its narrative discussion score is zero.
- Ministral 3 3B scores 3.1. Mapping recall is zero and exact-parameter constraint recall is 0.104 (with 2 empty ambiguity quotes now flagged as schema-invalid in narratives).
- Nemotron 3 Nano 4B scores 2.4. Mapping recall is 0.007 and exact-parameter constraint recall is 0.010 despite high schema validity.
- Gemma 3 1B scores 0.2, with 214 invalid schemas and 207 truncated outputs. Its constraint recall is zero.

These observations describe the recorded settings and scorer, not general model capabilities. Model size, language and task performance do not determine production suitability by themselves.

## Worked output checks

The following excerpts are from the recorded Qwen3.5 4B responses. They illustrate how a plausible draft can still fail the contract.

- **R4-CM-EN-01** correctly mapped Order ID, Customer name and Weight (kg), and marked Comments as UNKNOWN_COLUMN. It also mapped Reference to external_reference. The reference marks Reference as ambiguous, so the scorer flagged an unexpected proposal and a missing ambiguity.
- **R4-CD-EN-01** extracted the 1720 kg capacity for V-71. For V-38 it used latest_local in the shift parameters instead of the required end_local. The scorer flagged a missing or incorrect mandatory constraint and an unexpected proposal. Check parameters as well as the quoted text.
- **R4-RN-EN-01** produced a narrative with 18 assigned and zero unassigned, and included OPTIMAL, PASSED and APPROVED. It wrote “the objective is certified” instead of the required OBJECTIVE_CERTIFIED token. The scorer flagged the missing literal term. A reviewer should distinguish semantic equivalence from the exact contract.
- **R4-RN-EG-07** returned an English narrative for an Egyptian Arabic case. Its text included “Optimality not proven” and PLAN_SUPERSEDED. A language reviewer must assess the requested language and meaning independently of the automated critical flag.


<!-- detail-end -->

## Run provenance and timing

The manifest records prompt version `orp-llm-draft-v2`, current scorer version `orp-score-v3` (rescored from archived `orp-score-v2` outputs), and base repository commit `00be0500c3346533ebe52183c4e543466fd440fc`. That commit precedes the branch history rewrite and squash (`777146b` had the identical Git tree prior to the final squashed PR branch). The recorded SHA is retained as historical provenance. Temporary tunnel URLs have been redacted from the manifest. The dataset SHA-256 is 39d0334e91b96303bc27d096675378884ac4e7d063da66f4edcfa50acc302fdf. The recorded decoding configuration uses temperature 0, seed 42, a 1,024-token output limit and task-specific JSON Schema. The completed configurations below used context 2,048. Warm-up requests are excluded from scoring.

The raw file contains 3898 model-evaluation records. The latest records for the 13 completed runs cover 3,744 model/case pairs. Earlier attempts are retained in the raw file. A completed request can still contain a critical error.

All 13 recorded model runs used `llama.cpp` (`llama-server`, commit `7b923e60af99239b876f33c192b736623ab573cf`). **Owner decision (`2026-12-28`):** standardize Phase 2 LLM benchmarking on `llama.cpp` and skip the separate Ollama comparison for this round—Ollama wraps `llama.cpp`, while `llama.cpp` gives exact engine-commit pinning, GGUF SHA-256 verification, dual-T4 parallel slot control, and strict JSON Schema handling; `run-eval.py` retains `--runtime ollama` if a future deployment requires it. Peak GPU and host memory were not captured per remote request and are N/A. The recorded T4 inventory does not establish peak VRAM usage or 4 GB local fit.

The timing table uses client-observed request duration from the latest effective rows. P95 is the nearest-rank 95th percentile. Network, tunnel, server queue and inference time may all contribute. Concurrency varied across runs and some outputs were reused from R4, so these numbers cannot establish a controlled speed ranking. The manifest contains per-run server evidence where available. Per-request local memory fields do not measure Kaggle GPU memory.

| Model | Context | Client concurrency | Timing samples | Mean request ms | P95 request ms |
|---|---:|---:|---:|---:|---:|
| Qwen2.5 1.5B | 2048 | 1 | 288 | 3973 | 6454 |
| Qwen3 1.7B | 2048 | 1 | 288 | 5131 | 8085 |
| Qwen3.5 2B | 2048 | 8 | 288 | 8687 | 17174 |
| Granite 3.3 2B | 2048 | 8 | 288 | 7977 | 16880 |
| Gemma 3 1B | 2048 | 8 | 288 | 10278 | 13261 |
| Granite 4.2 3B | 2048 | 8 | 288 | 7219 | 16533 |
| Granite 4.1 3B | 2048 | 8 | 288 | 6175 | 13200 |
| Ministral 3 3B | 2048 | 8 | 288 | 7437 | 13533 |
| Nemotron 3 Nano 4B | 2048 | 8 | 288 | 6936 | 16103 |
| Qwen3.5 4B | 2048 | 8 | 288 | 11505 | 26578 |
| Gemma 3 4B | 2048 | 8 | 288 | 14109 | 24901 |
| Qwen3 8B | 2048 | 8 | 288 | 14692 | 36659 |
| Granite 3.3 8B | 2048 | 8 | 288 | 25273 | 48124 |

## Selected candidate review

Qwen3.5 4B was selected for provisional development, with the original 1–3B target explicitly relaxed for this candidate. Under `orp-score-v3`, it remains the highest-scoring candidate (`33.1/100`), with `187` of `288` outputs flagged critical (`65` mapping, `76` constraint, `46` narrative). Granite 4.2 3B led the original `1–3B` size range on the discussion score at `9.4/100` (`261` critical). Neither passed the automated gate.

The assisted evidence review table below was produced prior to the `orp-score-v3` rescore as a separate screening aid (comparing against the earlier `185` v2 scorer flags). Its potential edits and critical candidates can overlap and are not a human review edit rate.

| Language style | Cases | Assisted edit candidates | Assisted critical candidates |
|---|---:|---:|---:|---:|
| Arabic | 72 | 67 | 43 |
| Egyptian Arabic | 72 | 69 | 45 |
| English | 72 | 55 | 36 |
| Mixed Arabic/English | 72 | 51 | 40 |

| Task | Cases | Assisted edit candidates | Assisted critical candidates |
|---|---:|---:|---:|
| COLUMN_MAPPING | 96 | 87 | 84 |
| CONSTRAINT_DRAFT | 96 | 82 | 75 |
| RESULT_NARRATIVE | 96 | 73 | 5 |

The assisted review is a screening aid. It cannot establish Arabic or Egyptian fluency, decide semantic equivalence or replace human critical-failure adjudication. The human review edit rate remains unmeasured. Reviewers should compare the input, reference and raw response, record their decision and calculate the rate only after completing the agreed review set.

## Acceptance and next steps

The automated gate requires zero critical outputs, valid schemas, no truncation and at least 0.90 on each applicable gate metric. The gate metrics are listed in run-eval.py under GATE_METRICS. A passing score would still require human language review, critical adjudication and licensing approval. The owner waived the local 4 GB GPU test for the current Kaggle experiments. No local hardware fit or persistent hosting decision is established.

The manifest records a `HARNESS_CONTRACT_ONLY` disabled-LLM check confirming no request is made and input hashes remain unchanged (explicitly scoped to the benchmark harness contract only; this archived results file contains zero disabled-LLM baseline rows). **Phase 3 application-level disabled-LLM fallback verification remains pending.**

For the next iteration, review the selected model's missing mappings, constraint parameters, literal status codes and language alignment. Improve the prompt and schema on a separate development set. Re-run a small smoke check before a fresh held-out comparison. Keep a human approval step and independent verification in the product.

## Review and limitations

The assisted review of Qwen3.5 4B (performed prior to `orp-score-v3`) identified 242 of 288 cases as potential edits and 164 as potential critical cases. These are triage counts, separate from the `187` `orp-score-v3` scorer flags (and earlier `185` `orp-score-v2` flags). They are not a human review edit rate. Human Arabic and Egyptian fluency review, critical-failure adjudication and the human review edit rate remain pending. For example, a negated approval statement can trigger a literal approval flag. Review the raw response and reference before deciding whether an error is critical.

The synthetic cases do not establish real-world performance. Some responses were reused from R4 and others were collected through the R5 dual-GPU API. Concurrency differed, and remote latency includes network and queue time. These results cannot establish a controlled speed ranking or local 4 GB VRAM fit. A complete Kaggle console log was not captured. The manifest commit identifies the base revision; live changes during execution were not fully captured.

The owner intends to use Kaggle for current experiments. Improve the prompt and structured contract on a separate development set, then evaluate on a fresh held-out set. Consider fine-tuning only with suitable data and clear usage rights. Keep manual entry and independent verification available.

## License evidence

The pinned [Qwen3.5 4B GGUF repository](https://huggingface.co/ggml-org/Qwen3.5-4B-GGUF/tree/8d43d974efc48399cb58957ad49c8b26bf5a109c) declares Apache-2.0. Its [source pointer](https://huggingface.co/ggml-org/Qwen3.5-4B-GGUF/blob/8d43d974efc48399cb58957ad49c8b26bf5a109c/.src_sha) identifies the upstream revision with the [Apache-2.0 license](https://huggingface.co/Qwen/Qwen3.5-4B/blob/851bf6e806efd8d0a36b00ddf55e13ccb7b8cd0a/LICENSE). The GGUF tree had no standalone license file at that revision. The recorded GGUF SHA-256 is 217002fa8008ef4fc6d548353a3aebef055a96e6ff8e0e2c0953ef8254a89c14 and the upstream license SHA-256 is bbedc3fda3305820b977265f01b8619d87570a6739de3a5582c3464840f1e57a. Distribution requires checking applicable notices and other component licenses. Final legal approval remains open.

## Verify locally

From the repository root, using Python 3

~~~bash
python3 benchmarks/phase-2-llm/run-eval.py --self-check
python3 benchmarks/phase-2-llm/run-eval.py --validate-dataset --dataset benchmarks/phase-2-llm/eval-cases-heldout-r4.jsonl
python3 benchmarks/phase-2-llm/run-eval.py --rescore --dataset benchmarks/phase-2-llm/eval-cases-heldout-r4.jsonl --results benchmarks/phase-2-llm/results/eval-results.jsonl.gz --rescore-output /tmp/eval-results-v3.jsonl.gz
python3 benchmarks/phase-2-llm/run-eval.py --report-only --results benchmarks/phase-2-llm/results/eval-results.jsonl.gz --manifest benchmarks/phase-2-llm/results/eval-manifest.json --report /tmp/orp-llm-report.md
~~~

The last command aggregates the scores already stored in the results file into a detailed task and language report. It does not call a model. Use a writable path appropriate to your operating system. Dataset and provenance hashes are byte-sensitive. Keep JSON and JSONL files in LF format when checking out or copying them on Windows.

## Kaggle execution

Prepare a private input dataset in an empty directory

~~~bash
python3 benchmarks/phase-2-llm/run-kaggle.py --prepare-inputs --owner YOUR_KAGGLE_USER --output-dir /tmp/orp-kaggle-inputs
~~~

Upload the directory as a private Kaggle dataset. Attach it to the [dual T4 notebook](kaggle/benchmark-dual-t4.ipynb), enable Internet and T4 x2, and configure NGROK_AUTHTOKEN and ORP_BENCHMARK_API_TOKEN in Kaggle Secrets. Run the notebook cell and keep the interactive session open. The notebook prints an HTTPS URL when ready. Set BASE_URL to that URL and set ORP_BENCHMARK_API_TOKEN in the local environment without saving the token in source files.

~~~bash
python3 benchmarks/phase-2-llm/run-remote-benchmark.py --base-url "$BASE_URL" --models qwen35-4b-q4km-comparison-only --output-dir benchmarks/phase-2-llm/results/local-run --concurrency 8
~~~

Use a new output directory for each independent experiment. The client can reuse completed rows when resuming a compatible run. Save results locally before closing the Kaggle session. The tunnel is intended for interactive evaluation.

## File guide

| File | Purpose |
|---|---|
| [Held-out cases](eval-cases-heldout-r4.jsonl) | Inputs and reference answers |
| [Compressed results](results/eval-results.jsonl.gz) and [manifest](results/eval-manifest.json) | Recorded responses, scores, requests and provenance |
| [run-eval.py](run-eval.py) | Prompt, validation, scoring and reporting |
| [run-remote-benchmark.py](run-remote-benchmark.py) and [remote_transport.py](remote_transport.py) | Local client and bounded transport retries |
| [run-kaggle.py](run-kaggle.py) | Package inputs with --prepare-inputs and orchestrate Kaggle execution with pinned model specifications |
| [Notebook](kaggle/benchmark-dual-t4.ipynb), [API](kaggle/serve_api.py) and [GPU pool](kaggle/orp_gpu_pool.py) | Interactive entry point and parallel inference |
