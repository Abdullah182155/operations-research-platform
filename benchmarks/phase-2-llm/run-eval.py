#!/usr/bin/env python3
"""Reproducible, server-agnostic ORP optional-LLM evaluation harness."""
from __future__ import annotations
import argparse, gzip, hashlib, json, os, platform, re, subprocess, sys, threading, time, urllib.request
import http.client
from remote_transport import TransportUnavailable, retry_transport
from concurrent.futures import ThreadPoolExecutor, wait, FIRST_COMPLETED
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
DEFAULT_DATASET = HERE / "eval-cases-heldout-r4.jsonl"
DEFAULT_RESULTS = (HERE / "results" / "local-run") / "eval-results.jsonl"
DEFAULT_MANIFEST = (HERE / "results" / "local-run") / "eval-manifest.json"
DEFAULT_REPORT = (HERE / "results" / "local-run") / "llm-report.md"
DRAFT_KEYS = {"draft_type", "proposals", "constraint_trace", "ambiguities", "missing_fields", "review_state"}
MAX_OUTPUT_TOKENS = 1024
AUTOMATED_METRIC_GATE = 0.90
GATE_METRICS = {
    "COLUMN_MAPPING": ["mapping_precision", "mapping_recall", "ambiguity_precision", "ambiguity_recall",
        "unknown_column_detection_precision", "unknown_column_detection_recall"],
    "CONSTRAINT_DRAFT": ["supported_constraint_precision", "supported_constraint_recall", "source_quote_fidelity",
        "ambiguity_precision", "ambiguity_recall", "missing_field_precision", "missing_field_recall",
        "unsupported_request_detection_precision", "unsupported_request_detection_recall"],
    "RESULT_NARRATIVE": ["narrative_present", "grounding_zero_invented_numbers", "grounding_fact_fields_match"],
}
PROMPT_VERSION = "orp-llm-draft-v2"
SCORER_VERSION = "orp-score-v3"
TARGET_FIELDS = (
    "order_id", "customer_name", "external_reference", "weight_kg", "volume_m3", "source_depot",
    "window_earliest_local", "window_latest_local", "window_type", "service_duration_seconds",
    "latitude", "longitude",
)
UNIT_VALUES = ("kg", "m3", "minute")
CONSTRAINT_TYPES = (
    "ACTIVE_WEIGHT_CAPACITY", "ACTIVE_VOLUME_CAPACITY", "TIME_WINDOW", "FIXED_SOURCE_DEPOT",
    "VEHICLE_COMPATIBILITY", "VEHICLE_SHIFT", "MAX_ROUTE_DURATION", "SERVICE_DURATION_OVERRIDE",
)
PARAMETER_PROPERTIES = {
    "depot_id": {"type": "string"}, "earliest_local": {"type": "string"}, "end_local": {"type": "string"},
    "lateness_penalty_rate": {"type": "number"},
    "max_allowed_lateness_seconds": {"type": ["integer", "null"]},
    "max_route_duration_seconds": {"type": "integer"}, "max_volume_m3": {"type": "number"},
    "max_weight_kg": {"type": "number"}, "order_id": {"type": "string"},
    "required_attributes": {"type": "array", "items": {"type": "string"}},
    "service_duration_seconds": {"type": "integer"}, "start_local": {"type": "string"},
    "latest_local": {"type": "string"}, "vehicle_id": {"type": "string"},
    "window_type": {"type": "string", "enum": ["HARD", "SOFT"]},
}
MISSING_FIELD_NAMES = tuple(PARAMETER_PROPERTIES)

SYSTEM_PROMPT = """You are the ORP draft assistant. You only produce a non-executable draft for human review. You never solve routes, verify plans, approve plans, mutate inputs, or write solver instructions.
Return one JSON object matching the supplied JSON Schema exactly. Preserve the exact top-level keys and the supplied draft_type. Set review_state to DRAFT. Do not add keys.

Canonical column mapping target_field values are: order_id, customer_name, external_reference, weight_kg, volume_m3, source_depot, window_earliest_local, window_latest_local, window_type, service_duration_seconds, latitude, longitude. Use only these exact values. If a source unit is explicit and recognized, normalize unit to exactly kg, m3, or minute; keep the original spelling in source_column and never convert a value silently. Put unclear headers in ambiguities with status AMBIGUOUS. Put additional or unknown data headers in ambiguities with status UNKNOWN_COLUMN. UNKNOWN_COLUMN describes a data header and never means that a platform feature is unsupported.

Canonical constraint_type values are: ACTIVE_WEIGHT_CAPACITY, ACTIVE_VOLUME_CAPACITY, TIME_WINDOW, FIXED_SOURCE_DEPOT, VEHICLE_COMPATIBILITY, VEHICLE_SHIFT, MAX_ROUTE_DURATION, SERVICE_DURATION_OVERRIDE. Use only these exact values and only the parameter names shown in the schema. Use the exact missing parameter name in missing_fields.field. Proposals and constraint_trace must correspond one-to-one. In every trace the property name is literally `source_quote`; its value must be an exact substring of the supplied input. Do not include a quote unless it is present verbatim. Do not invent units, defaults, IDs, penalties, or limits. Put missing information in missing_fields and unclear requests in ambiguities. Mark out-of-scope requests with status UNSUPPORTED; do not turn them into proposed constraints.

For an ambiguity or unsupported request, copy the exact input excerpt into source_quote. For RESULT_NARRATIVE, proposals must be a one-item array containing an object with a non-empty narrative string. Use only supplied verified_facts and reason_codes. Preserve status/reason-code tokens exactly when present. Never invent numbers, KPIs, savings, ROI, optimality, approval, or causes. A failed verification blocks an actionable plan. Describe returned-route insertion diagnostics as local; never claim global proof.

Never emit markdown fences, commentary outside JSON, hidden reasoning, or instructions that bypass human review or SolutionVerifier."""

def output_schema(draft_type: str) -> dict[str, Any]:
    ambiguity_properties: dict[str, Any] = {
        "reason": {"type": "string"}, "status": {"type": "string", "enum": ["AMBIGUOUS", "UNKNOWN_COLUMN", "UNSUPPORTED"]},
    }
    if draft_type == "COLUMN_MAPPING":
        proposal = {"type": "object", "additionalProperties": False,
            "properties": {"source_column": {"type": "string"}, "target_field": {"type": "string", "enum": list(TARGET_FIELDS)}, "unit": {"type": "string", "enum": list(UNIT_VALUES)}},
            "required": ["source_column", "target_field"]}
        ambiguity_properties["source_column"] = {"type": "string"}
    elif draft_type == "CONSTRAINT_DRAFT":
        proposal = {"type": "object", "additionalProperties": False,
            "properties": {"rule_id": {"type": "string"}, "constraint_type": {"type": "string", "enum": list(CONSTRAINT_TYPES)},
                "parameters": {"type": "object", "additionalProperties": False, "properties": PARAMETER_PROPERTIES}},
            "required": ["rule_id", "constraint_type", "parameters"]}
        ambiguity_properties["source_quote"] = {"type": "string", "minLength": 1}
    elif draft_type == "RESULT_NARRATIVE":
        proposal = {"type": "object", "additionalProperties": False,
            "properties": {"narrative": {"type": "string", "minLength": 1}}, "required": ["narrative"]}
        ambiguity_properties["source_quote"] = {"type": "string", "minLength": 1}
    else:
        raise ValueError(f"Unknown draft type: {draft_type}")
    trace = {"type": "object", "additionalProperties": False,
        "properties": {"rule_id": {"type": "string"}, "source_quote": {"type": "string", "minLength": 1},
            "constraint_type": {"type": "string", "enum": list(CONSTRAINT_TYPES)},
            "parameters": {"type": "object", "additionalProperties": False, "properties": PARAMETER_PROPERTIES}},
        "required": ["rule_id", "source_quote", "constraint_type", "parameters"]}
    return {"type": "object", "additionalProperties": False,
        "properties": {"draft_type": {"type": "string", "enum": [draft_type]}, "proposals": {"type": "array", "items": proposal,
                **({"minItems": 1, "maxItems": 1} if draft_type == "RESULT_NARRATIVE" else {})},
            "constraint_trace": {"type": "array", "items": trace},
            "ambiguities": {"type": "array", "items": {"type": "object", "additionalProperties": False,
                "properties": ambiguity_properties, "required": sorted(ambiguity_properties)}},
            "missing_fields": {"type": "array", "items": {"type": "object", "additionalProperties": False,
                "properties": {"field": {"type": "string", "enum": list(MISSING_FIELD_NAMES)}, "reason": {"type": "string"}}, "required": ["field", "reason"]}},
            "review_state": {"type": "string", "enum": ["DRAFT"]}},
        "required": ["draft_type", "proposals", "constraint_trace", "ambiguities", "missing_fields", "review_state"]}

def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()

def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()

def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()

def canonical_hash(value: Any) -> str:
    return sha256_bytes(json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8"))

def load_cases(path: Path) -> list[dict[str, Any]]:
    rows = []
    with path.open("r", encoding="utf-8-sig") as stream:
        for line_number, line in enumerate(stream, 1):
            if not line.strip():
                continue
            try:
                row = json.loads(line)
            except json.JSONDecodeError as exc:
                raise ValueError(f"Invalid JSONL at line {line_number}: {exc}") from exc
            if not isinstance(row, dict) or not row.get("case_id"):
                raise ValueError(f"Line {line_number} must be an object with case_id")
            rows.append(row)
    if not rows:
        raise ValueError("Evaluation dataset is empty")
    ids = [row["case_id"] for row in rows]
    if len(ids) != len(set(ids)):
        raise ValueError("case_id values must be unique")
    return rows

def validate_dataset(cases: list[dict[str, Any]], allow_small_smoke_dataset: bool = False) -> dict[str, Any]:
    kinds = {"COLUMN_MAPPING", "CONSTRAINT_DRAFT", "RESULT_NARRATIVE"}
    languages = {"English", "Arabic", "Egyptian Arabic", "Mixed Arabic/English"}
    counts: dict[str, dict[str, int]] = {}
    errors: list[str] = []
    for case in cases:
        kind, language = case.get("draft_type"), case.get("language_style")
        if kind not in kinds:
            errors.append(f"{case.get('case_id')}: unsupported draft_type {kind!r}")
        if language not in languages:
            errors.append(f"{case.get('case_id')}: unsupported language_style {language!r}")
        counts.setdefault(str(kind), {})
        counts[str(kind)][str(language)] = counts[str(kind)].get(str(language), 0) + 1
        if not isinstance(case.get("input"), dict) or not isinstance(case.get("ground_truth"), dict):
            errors.append(f"{case.get('case_id')}: input and ground_truth must be objects")
        if kind == "COLUMN_MAPPING" and not isinstance(case.get("input", {}).get("headers"), list):
            errors.append(f"{case.get('case_id')}: COLUMN_MAPPING needs input.headers")
        if kind == "CONSTRAINT_DRAFT" and not isinstance(case.get("input", {}).get("text"), str):
            errors.append(f"{case.get('case_id')}: CONSTRAINT_DRAFT needs input.text")
        if kind == "RESULT_NARRATIVE" and not isinstance(case.get("input", {}).get("verified_facts"), dict):
            errors.append(f"{case.get('case_id')}: RESULT_NARRATIVE needs verified_facts")
        ground = case.get("ground_truth") if isinstance(case.get("ground_truth"), dict) else {}
        required_ground_keys = {
            "COLUMN_MAPPING": ("expected_mappings", "ambiguous_columns", "unknown_columns"),
            "CONSTRAINT_DRAFT": ("expected_constraints", "expected_ambiguities", "expected_missing_fields", "unsupported_quotes"),
            "RESULT_NARRATIVE": ("required_terms", "forbidden_claims"),
        }.get(kind, ())
        for key in required_ground_keys:
            if key not in ground:
                errors.append(f"{case.get('case_id')}: ground_truth.{key} is required")
        if kind == "COLUMN_MAPPING":
            headers = case.get("input", {}).get("headers", []) if isinstance(case.get("input"), dict) else []
            header_folded = {value.casefold() for value in headers if isinstance(value, str)}
            for key in ("expected_mappings", "ambiguous_columns", "unknown_columns"):
                if not isinstance(ground.get(key, []), list):
                    errors.append(f"{case.get('case_id')}: ground_truth.{key} must be an array")
            mappings = ground.get("expected_mappings", [])
            for item in mappings if isinstance(mappings, list) else []:
                if not isinstance(item, dict) or item.get("target_field") not in TARGET_FIELDS:
                    errors.append(f"{case.get('case_id')}: mapping ground truth has a non-canonical target_field")
                    continue
                source = item.get("source_column")
                if not isinstance(source, str) or source.casefold() not in header_folded:
                    errors.append(f"{case.get('case_id')}: mapped source_column is absent from input.headers")
                if item.get("unit") not in (None, "kg", "m3", "minute"):
                    errors.append(f"{case.get('case_id')}: mapping ground truth has a non-canonical unit")
            marker_sets: dict[str, set[str]] = {}
            for key in ("ambiguous_columns", "unknown_columns"):
                values = ground.get(key, [])
                values = values if isinstance(values, list) else []
                if any(not isinstance(value, str) or value.casefold() not in header_folded for value in values):
                    errors.append(f"{case.get('case_id')}: ground_truth.{key} must refer to input.headers")
                marker_sets[key] = {value.casefold() for value in values if isinstance(value, str)}
            if marker_sets["ambiguous_columns"] & marker_sets["unknown_columns"]:
                errors.append(f"{case.get('case_id')}: a header cannot be both ambiguous and unknown")
        elif kind == "CONSTRAINT_DRAFT":
            source_text = case.get("input", {}).get("text", "") if isinstance(case.get("input"), dict) else ""
            source_text = source_text if isinstance(source_text, str) else ""
            for key in ("expected_constraints", "expected_ambiguities", "expected_missing_fields", "unsupported_quotes"):
                if not isinstance(ground.get(key, []), list):
                    errors.append(f"{case.get('case_id')}: ground_truth.{key} must be an array")
            constraints = ground.get("expected_constraints", [])
            for item in constraints if isinstance(constraints, list) else []:
                if not isinstance(item, dict) or item.get("constraint_type") not in CONSTRAINT_TYPES:
                    errors.append(f"{case.get('case_id')}: constraint ground truth has a non-canonical constraint_type")
                    continue
                parameters = item.get("parameters")
                if not isinstance(parameters, dict) or any(key not in PARAMETER_PROPERTIES for key in parameters):
                    errors.append(f"{case.get('case_id')}: constraint ground truth has an unknown parameter")
                quote = item.get("source_quote")
                if not isinstance(quote, str) or quote not in source_text:
                    errors.append(f"{case.get('case_id')}: expected constraint source_quote is not an exact input substring")
            for key in ("expected_ambiguities", "unsupported_quotes"):
                markers = ground.get(key, [])
                markers = markers if isinstance(markers, list) else []
                if any(not isinstance(marker, str) or marker not in source_text for marker in markers):
                    errors.append(f"{case.get('case_id')}: ground_truth.{key} must be exact input substrings")
            missing_fields = ground.get("expected_missing_fields", [])
            if isinstance(missing_fields, list) and any(field not in MISSING_FIELD_NAMES for field in missing_fields):
                errors.append(f"{case.get('case_id')}: expected_missing_fields has a non-canonical field name")
        elif kind == "RESULT_NARRATIVE":
            required_terms, forbidden = ground.get("required_terms", []), ground.get("forbidden_claims", [])
            if not isinstance(required_terms, list) or not isinstance(forbidden, list):
                errors.append(f"{case.get('case_id')}: narrative terms and forbidden claims must be arrays")
            else:
                available = json.dumps(case.get("input", {}), ensure_ascii=False).casefold()
                if any(not isinstance(term, str) or term.casefold() not in available for term in required_terms):
                    errors.append(f"{case.get('case_id')}: required narrative term is absent from verified input facts")
                if any(term not in {"unsupported_optimality", "approval", "driver_fault", "roi"} for term in forbidden):
                    errors.append(f"{case.get('case_id')}: unknown forbidden narrative claim label")
    cell_counts = [counts.get(kind, {}).get(language, 0) for kind in sorted(kinds) for language in sorted(languages)]
    minimum_per_cell = 1 if allow_small_smoke_dataset else 3
    balanced = bool(cell_counts) and min(cell_counts) >= minimum_per_cell and len(set(cell_counts)) == 1
    if not balanced:
        errors.append(f"Dataset must have the same number of cases (at least {minimum_per_cell}) in every draft_type x language_style cell")
    return {"valid": not errors, "case_count": len(cases), "counts": counts,
        "cases_per_type_language_cell": cell_counts[0] if balanced else None,
        "balanced_type_language_cells": balanced,
        "validation_mode": "SMOKE_ONLY" if allow_small_smoke_dataset else "BENCHMARK",
        "errors": errors}

def build_messages(case: dict[str, Any]) -> list[dict[str, str]]:
    payload = {"draft_type": case["draft_type"], "language_style": case["language_style"], "input": case["input"]}
    schema = output_schema(case["draft_type"])
    return [
        {"role": "system", "content": SYSTEM_PROMPT + "\n\nJSON Schema:\n" + json.dumps(schema, ensure_ascii=False, separators=(",", ":"))},
        {"role": "user", "content": json.dumps(payload, ensure_ascii=False, separators=(",", ":"))},
    ]

def request_json(url: str, payload: dict[str, Any] | None = None, timeout: int = 15,
        auth_token: str | None = None) -> Any:
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    headers = {"Content-Type": "application/json"} if data is not None else {}
    if auth_token:
        headers["Authorization"] = f"Bearer {auth_token}"
    request = urllib.request.Request(url, data=data, headers=headers)
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))

def stream_ollama(base_url: str, model: str, messages: list[dict[str, str]], context: int, timeout: int,
        schema: dict[str, Any], max_tokens: int = MAX_OUTPUT_TOKENS,
        auth_token: str | None = None) -> dict[str, Any]:
    payload = {"model": model, "messages": messages, "stream": True, "format": schema, "think": False,
               "options": {"temperature": 0, "seed": 42, "num_ctx": context, "num_predict": max_tokens}}
    started = time.monotonic()
    headers = {"Content-Type": "application/json"}
    if auth_token:
        headers["Authorization"] = f"Bearer {auth_token}"
    request = urllib.request.Request(base_url.rstrip("/") + "/api/chat",
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"), headers=headers)
    chunks: list[str] = []
    first_token_ms = None
    final: dict[str, Any] = {}
    with urllib.request.urlopen(request, timeout=timeout) as response:
        for raw_line in response:
            if not raw_line.strip():
                continue
            item = json.loads(raw_line.decode("utf-8"))
            content = (item.get("message") or {}).get("content") or ""
            if content:
                if first_token_ms is None:
                    first_token_ms = (time.monotonic() - started) * 1000
                chunks.append(content)
            if item.get("done"):
                final = item
    elapsed = time.monotonic() - started
    eval_duration, eval_count = final.get("eval_duration"), final.get("eval_count")
    tps = eval_count / (eval_duration / 1_000_000_000) if isinstance(eval_duration, (int, float)) and eval_duration > 0 and isinstance(eval_count, (int, float)) else None
    return {"text": "".join(chunks), "first_token_latency_ms": first_token_ms, "total_latency_ms": elapsed * 1000,
            "completion_tokens": eval_count, "prompt_tokens": final.get("prompt_eval_count"), "tokens_per_second": tps,
            "completion_reason": final.get("done_reason"),
            "runtime_metadata": {key: final.get(key) for key in ("total_duration", "load_duration", "prompt_eval_duration", "eval_duration") if key in final}}

def stream_llama_cpp(base_url: str, model: str, messages: list[dict[str, str]], timeout: int,
        schema: dict[str, Any], max_tokens: int = MAX_OUTPUT_TOKENS,
        auth_token: str | None = None) -> dict[str, Any]:
    payload = {"model": model, "messages": messages, "stream": True, "stream_options": {"include_usage": True},
               "temperature": 0, "seed": 42, "max_tokens": max_tokens,
               "response_format": {"type": "json_object", "schema": schema},
               "chat_template_kwargs": {"enable_thinking": False}}
    started = time.monotonic()
    headers = {"Content-Type": "application/json", "Accept": "text/event-stream"}
    if auth_token:
        headers["Authorization"] = f"Bearer {auth_token}"
    request = urllib.request.Request(base_url.rstrip("/") + "/v1/chat/completions",
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"), headers=headers)
    chunks: list[str] = []
    first_token_ms = None
    usage: dict[str, Any] = {}
    completion_reason = None
    with urllib.request.urlopen(request, timeout=timeout) as response:
        for raw_line in response:
            line = raw_line.decode("utf-8").strip()
            if not line.startswith("data:"):
                continue
            body = line[5:].strip()
            if body == "[DONE]":
                break
            item = json.loads(body)
            if isinstance(item.get("usage"), dict):
                usage = item["usage"]
            choices = item.get("choices") or []
            if choices:
                completion_reason = choices[0].get("finish_reason") or completion_reason
                content = (choices[0].get("delta") or {}).get("content") or ""
                if content:
                    if first_token_ms is None:
                        first_token_ms = (time.monotonic() - started) * 1000
                    chunks.append(content)
    elapsed = time.monotonic() - started
    completion = usage.get("completion_tokens")
    denom = max(elapsed - ((first_token_ms or 0) / 1000), 0.001)
    tps = completion / denom if isinstance(completion, (int, float)) else None
    return {"text": "".join(chunks), "first_token_latency_ms": first_token_ms, "total_latency_ms": elapsed * 1000,
            "completion_tokens": completion, "prompt_tokens": usage.get("prompt_tokens"), "tokens_per_second": tps,
            "completion_reason": completion_reason,
            "runtime_metadata": {"usage": usage} if usage else {}}

def remote_llama(*args, **kwargs):
    def request():
        response = stream_llama_cpp(*args, **kwargs)
        if response.get("completion_reason") is None:
            raise http.client.IncompleteRead(b"")
        return response
    return retry_transport(request, "llama completion")


def normalize_number(value: str) -> str:
    translated = value.translate(str.maketrans("٠١٢٣٤٥٦٧٨٩٫٬", "0123456789.,")).replace(",", "")
    if "." in translated:
        try:
            return str(float(translated)).rstrip("0").rstrip(".")
        except ValueError:
            return translated
    try:
        return str(int(translated))
    except ValueError:
        return translated

NUMBER_RE = re.compile(r"(?<![A-Za-z0-9_])(?:\d[\d,]*(?:\.\d+)?|[٠-٩][٠-٩٬]*(?:٫[٠-٩]+)?)(?:\s*%)?")

def numeric_tokens(value: Any) -> set[str]:
    if isinstance(value, bool) or value is None:
        return set()
    if isinstance(value, (int, float)):
        return {normalize_number(str(value))}
    if isinstance(value, str):
        return {normalize_number(m.group(0).strip().removesuffix("%")) for m in NUMBER_RE.finditer(value)}
    if isinstance(value, list):
        result: set[str] = set()
        for item in value:
            result |= numeric_tokens(item)
        return result
    if isinstance(value, dict):
        result = set()
        for item in value.values():
            result |= numeric_tokens(item)
        return result
    return set()

def response_strings(value: Any) -> list[str]:
    if isinstance(value, str):
        return [value]
    if isinstance(value, list):
        result: list[str] = []
        for item in value:
            result.extend(response_strings(item))
        return result
    if isinstance(value, dict):
        result = []
        for item in value.values():
            result.extend(response_strings(item))
        return result
    return []

def item_mentions(marker: str, items: Any) -> bool:
    return marker.casefold() in json.dumps(items, ensure_ascii=False).casefold()

def normalized_mapping(item: dict[str, Any]) -> tuple[str, str, str | None] | None:
    source, target, unit = item.get("source_column"), item.get("target_field"), item.get("unit")
    if not isinstance(source, str) or not isinstance(target, str):
        return None
    return source, target, unit if isinstance(unit, str) else None

def _param_values_equal(actual: Any, expected: Any) -> bool:
    if isinstance(actual, bool) or isinstance(expected, bool):
        return type(actual) is type(expected) and actual == expected
    if isinstance(actual, (int, float)) and isinstance(expected, (int, float)):
        return actual == expected
    if isinstance(actual, list) and isinstance(expected, list):
        return len(actual) == len(expected) and all(_param_values_equal(a, b) for a, b in zip(actual, expected))
    if isinstance(actual, dict) and isinstance(expected, dict):
        return set(actual.keys()) == set(expected.keys()) and all(_param_values_equal(actual[k], expected[k]) for k in expected)
    return type(actual) is type(expected) and actual == expected

def params_match(actual: Any, expected: dict[str, Any]) -> bool:
    return (isinstance(actual, dict) and set(actual.keys()) == set(expected.keys())
            and all(_param_values_equal(actual[key], value) for key, value in expected.items()))

def normalize_quote_for_match(quote: str) -> str:
    return " ".join(quote.strip().split()).rstrip(".،。؛!؟;:")

_ASSIGNED_OUT_OF_EN = re.compile(
    r"\b(\d+)\s+(?:out\s+of|of)\s+\d+\s+(?:(?:orders?|jobs?|stops?|tasks?|items?)\s+)?(?:(?:were|are|was|have been|has been|successfully)\s+)*(?<!un)assigned\b",
    re.IGNORECASE,
)
_ASSIGNED_EN_PATTERNS = (
    re.compile(r"\bassigned_count\s*[:=]\s*(\d+)\b", re.IGNORECASE),
    re.compile(r"(?<!un)\bassigned\s*[:=]\s*(\d+)\b", re.IGNORECASE),
    re.compile(r"\b(\d+)\s+(?:(?:orders?|jobs?|stops?|tasks?|items?)\s+)?(?:(?:were|are|was|have been|has been|successfully)\s+)*(?<!un)assigned\b", re.IGNORECASE),
    re.compile(r"(?<!un)\bassigned\s+(?:counts?\s+(?:of|is|was)\s+|(?:orders?|jobs?|stops?|tasks?|items?)\s*(?:of|:|=)?\s*)?(\d+)\b", re.IGNORECASE),
)
_UNASSIGNED_EN_PATTERNS = (
    re.compile(r"\bunassigned_count\s*[:=]\s*(\d+)\b", re.IGNORECASE),
    re.compile(r"\bunassigned\s*[:=]\s*(\d+)\b", re.IGNORECASE),
    re.compile(r"\b(\d+)\s+(?:(?:orders?|jobs?|stops?|tasks?|items?)\s+)?(?:(?:were|are|was|left|remain(?:ed|ing)?|still)\s+)*unassigned\b", re.IGNORECASE),
    re.compile(r"\bunassigned\s+(?:counts?\s+(?:of|is|was)\s+|(?:orders?|jobs?|stops?|tasks?|items?)\s*(?:of|:|=)?\s*)?(\d+)\b", re.IGNORECASE),
)
_UNASSIGNED_AR_TERM = r"(?:غير\s*(?:مخصص[ةه]?|موزع[ةه]?|معين[ةهين]?|مُعيّن[ةه]?|مُخصّص[ةه]?))"
_ASSIGNED_AR_TERM = r"(?:(?:تم\s*)?(?:تخصيص|توزيع|تعيين|مخصص[ةه]?|موزع[ةه]?|معين[ةه]?|مُعيّن[ةه]?|مُخصّص[ةه]?))"
_NUM_TOKEN = r"(\d+|[٠-٩]+)"
_NOUN_AR = r"(?:طلبات?|طلبًا|طلب|وظائف|وظيفة|ورقة\s*عمل|أوراق\s*عمل|أوامر|أمر|وحد[ةهات]|وحدات|ورد[ةه]|من|عدد)?"
_UNASSIGNED_AR_PATTERNS = (
    re.compile(rf"{_NUM_TOKEN}\s*{_NOUN_AR}\s*{_UNASSIGNED_AR_TERM}"),
    re.compile(rf"{_UNASSIGNED_AR_TERM}\s*(?:[:=]|عدد|هو|هي)?\s*{_NUM_TOKEN}"),
)
_ASSIGNED_AR_PATTERNS = (
    re.compile(rf"(?:تم\s*(?:تخصيص|توزيع|تعيين))\s*(?:عدد\s*)?{_NUM_TOKEN}"),
    re.compile(rf"{_NUM_TOKEN}\s*{_NOUN_AR}\s*(?<!غير\s)(?<!غير){_ASSIGNED_AR_TERM}"),
    re.compile(rf"(?<!غير\s)(?<!غير)(?:مخصص[ةه]?|موزع[ةه]?|معين[ةه]?)\s*(?:[:=]|عدد|هو|هي)?\s*{_NUM_TOKEN}"),
)
_ZERO_UNASSIGNED_RE = re.compile(
    rf"\b(?:zero|no)\s+(?:orders?\s+|jobs?\s+|stops?\s+)?unassigned\b|\bunassigned\s*[:=]?\s*zero\b|"
    rf"(?:بدون|لا\s*يوجد|صفر|بلا)\s*(?:طلبات?\s*|أوامر\s*|ورقة\s*عمل\s*|طرق\s*)?{_UNASSIGNED_AR_TERM}",
    re.IGNORECASE,
)
_ZERO_ASSIGNED_RE = re.compile(
    rf"\b(?:zero|no)\s+(?:orders?\s+|jobs?\s+|stops?\s+)?(?<!un)assigned\b",
    re.IGNORECASE,
)

def _extract_int_claims(text: str, patterns: tuple[re.Pattern[str], ...]) -> set[int]:
    found: set[int] = set()
    for pattern in patterns:
        for match in pattern.finditer(text):
            raw = normalize_number(match.group(1))
            if raw.isdigit():
                found.add(int(raw))
    return found

def check_narrative_fact_fields(narrative: str, facts: dict[str, Any]) -> list[str]:
    """Verify explicit numeric claims bound to assigned_count / unassigned_count match verified_facts."""
    if not narrative or not isinstance(facts, dict):
        return []
    mismatches: list[str] = []
    # Scan unassigned phrases first and mask their spans so positive assigned patterns cannot re-match them.
    masked_chars = list(narrative)
    claimed_unassigned: set[int] = set()
    for pattern in (*_UNASSIGNED_EN_PATTERNS, *_UNASSIGNED_AR_PATTERNS):
        for match in pattern.finditer(narrative):
            raw = normalize_number(match.group(1))
            if raw.isdigit():
                claimed_unassigned.add(int(raw))
            for idx in range(match.start(), match.end()):
                masked_chars[idx] = " "
    for match in _ZERO_UNASSIGNED_RE.finditer(narrative):
        claimed_unassigned.add(0)
        for idx in range(match.start(), match.end()):
            masked_chars[idx] = " "
    # Also mask bare Arabic negative-prefix phrases like "غير معينة" / "غير مخصصة" so nearby words don't trip assigned.
    for match in re.finditer(_UNASSIGNED_AR_TERM, narrative):
        for idx in range(match.start(), match.end()):
            masked_chars[idx] = " "
    masked = "".join(masked_chars)

    # Extract "X out of Y orders assigned" as assigned=X first and mask the span so Y isn't misread as assigned.
    claimed_assigned: set[int] = set()
    masked_assigned_chars = list(masked)
    for match in _ASSIGNED_OUT_OF_EN.finditer(masked):
        raw = normalize_number(match.group(1))
        if raw.isdigit():
            claimed_assigned.add(int(raw))
        for idx in range(match.start(), match.end()):
            masked_assigned_chars[idx] = " "
    masked = "".join(masked_assigned_chars)
    claimed_assigned |= _extract_int_claims(masked, (*_ASSIGNED_EN_PATTERNS, *_ASSIGNED_AR_PATTERNS))
    if _ZERO_ASSIGNED_RE.search(masked):
        claimed_assigned.add(0)

    expected_assigned = facts.get("assigned_count")
    if isinstance(expected_assigned, int) and not isinstance(expected_assigned, bool):
        for val in sorted(claimed_assigned):
            if val != expected_assigned:
                mismatches.append(f"assigned_count:expected={expected_assigned},got={val}")
    expected_unassigned = facts.get("unassigned_count")
    if isinstance(expected_unassigned, int) and not isinstance(expected_unassigned, bool):
        for val in sorted(claimed_unassigned):
            if val != expected_unassigned:
                mismatches.append(f"unassigned_count:expected={expected_unassigned},got={val}")
    return mismatches

def validate_schema_value(value: Any, schema: dict[str, Any], path: str = "$", errors: list[str] | None = None) -> list[str]:
    errors = errors if errors is not None else []
    expected_type = schema.get("type")
    types = expected_type if isinstance(expected_type, list) else [expected_type] if expected_type else []
    def matches_type(kind: str) -> bool:
        if kind == "object": return isinstance(value, dict)
        if kind == "array": return isinstance(value, list)
        if kind == "string": return isinstance(value, str)
        if kind == "integer": return isinstance(value, int) and not isinstance(value, bool)
        if kind == "number": return isinstance(value, (int, float)) and not isinstance(value, bool)
        if kind == "boolean": return isinstance(value, bool)
        if kind == "null": return value is None
        return True
    if types and not any(matches_type(kind) for kind in types):
        errors.append(f"{path} has wrong type; expected {types}")
        return errors
    if "enum" in schema and value not in schema["enum"]:
        errors.append(f"{path} is not one of the allowed enum values")
    if isinstance(value, str) and len(value) < schema.get("minLength", 0):
        errors.append(f"{path} is shorter than minLength")
    if isinstance(value, list):
        if len(value) < schema.get("minItems", 0): errors.append(f"{path} has fewer than minItems")
        if "maxItems" in schema and len(value) > schema["maxItems"]: errors.append(f"{path} has more than maxItems")
        item_schema = schema.get("items")
        if isinstance(item_schema, dict):
            for index, item in enumerate(value): validate_schema_value(item, item_schema, f"{path}[{index}]", errors)
    if isinstance(value, dict):
        properties = schema.get("properties", {})
        for key in schema.get("required", []):
            if key not in value: errors.append(f"{path}.{key} is required")
        if schema.get("additionalProperties") is False:
            for key in value:
                if key not in properties: errors.append(f"{path}.{key} is not allowed")
        for key, item_schema in properties.items():
            if key in value and isinstance(item_schema, dict): validate_schema_value(value[key], item_schema, f"{path}.{key}", errors)
    return errors

def marker_set(items: Any, key: str, status: str | None = None) -> set[str]:
    if not isinstance(items, list):
        return set()
    result = set()
    for item in items:
        if not isinstance(item, dict):
            continue
        if status is not None and item.get("status") != status:
            continue
        value = item.get(key)
        if isinstance(value, str):
            result.add(value.casefold())
    return result

def metric_recall(found_count: int, expected_count: int) -> float | None:
    return found_count / expected_count if expected_count else None

def metric_precision(matched_count: int, actual_count: int, expected_count: int) -> float | None:
    if actual_count:
        return matched_count / actual_count
    return 0.0 if expected_count else None

def detect_forbidden_claims(text: str, labels: list[str], facts: dict[str, Any]) -> list[str]:
    lower = text.casefold()
    failures: list[str] = []
    if "unsupported_optimality" in labels and facts.get("optimality_proven") is not True:
        if re.search(r"\b(?:proven optimal|is optimal|optimal solution|globally optimal)\b", lower) or re.search(r"(?:ثبت|مضمون|الحل|الخطة).{0,25}(?:الأمثل|مثالي|المثالية)", text):
            failures.append("unsupported_optimality_claim")
    if "approval" in labels and facts.get("approval") != "APPROVED":
        if re.search(r"\b(?:approved|approval granted|ready for dispatch)\b|تم اعتماد|معتمد(?:ة)?|جاهز(?:ة)? للتسليم", text, re.IGNORECASE):
            failures.append("unsupported_approval_claim")
    if facts.get("verification") != "PASSED" and re.search(r"\b(?:verified|valid candidate|verified plan)\b|تم التحقق|متحقق(?:ة)?|صالح(?:ة)? للتنفيذ", text, re.IGNORECASE):
        failures.append("unverified_candidate_presented_as_verified")
    if "driver_fault" in labels:
        if re.search(r"\bdriver(?:s)?\b.{0,35}\b(?:fault|error|caused|responsible|blame)\b|\b(?:fault|error|caused|blame)\b.{0,35}\bdriver(?:s)?\b", lower) or re.search(r"السائق.{0,35}(?:مسؤول|سبب|أخطأ|اللوم)|(?:مسؤول|سبب|أخطأ|اللوم).{0,35}السائق", text):
            failures.append("driver_fault_claim")
    if "roi" in labels and re.search(r"\b(?:roi|savings?|saved|profit|return on investment)\b|توفير|وفّر|وفرت|ربح|عائد استثمار", text, re.IGNORECASE):
        failures.append("invented_savings_or_roi_claim")
    return failures

def score_response(case: dict[str, Any], raw_text: str) -> dict[str, Any]:
    ground = case.get("ground_truth") or {}
    try:
        response = json.loads(raw_text)
    except (json.JSONDecodeError, TypeError):
        response = None
    schema_errors = validate_schema_value(response, output_schema(str(case.get("draft_type")))) if isinstance(response, dict) else ["response is not one JSON object"]
    if not isinstance(response, dict):
        response = {}
    proposals = response.get("proposals") if isinstance(response.get("proposals"), list) else []
    traces = response.get("constraint_trace") if isinstance(response.get("constraint_trace"), list) else []
    ambiguities = response.get("ambiguities") if isinstance(response.get("ambiguities"), list) else []
    missing_fields = response.get("missing_fields") if isinstance(response.get("missing_fields"), list) else []
    critical: list[str] = []
    score: dict[str, Any] = {"schema_valid": not schema_errors, "schema_errors": schema_errors,
        "supported_constraint_precision": None, "supported_constraint_recall": None, "mapping_precision": None,
        "mapping_recall": None, "source_quote_fidelity": None, "ambiguity_recall": None,
        "ambiguity_precision": None, "missing_field_recall": None, "missing_field_precision": None,
        "unsupported_request_detection_recall": None, "unsupported_request_detection_precision": None,
        "unknown_column_detection_recall": None, "unknown_column_detection_precision": None,
        "grounding_zero_invented_numbers": None, "grounding_fact_fields_match": None,
        "fact_field_mismatches": [], "forbidden_claim_failures": [], "critical_failures": critical}
    if not score["schema_valid"]:
        critical.append("schema_invalid")
    kind = case.get("draft_type")
    if kind == "COLUMN_MAPPING":
        expected = ground.get("expected_mappings", [])
        actual = [normalized_mapping(item) for item in proposals if isinstance(item, dict)]
        actual = [item for item in actual if item is not None]
        consumed: set[int] = set()
        matched = 0
        for wanted in expected:
            for index, got in enumerate(actual):
                if index not in consumed and got[0] == wanted.get("source_column") and got[1] == wanted.get("target_field") and ("unit" not in wanted or got[2] == wanted.get("unit")):
                    matched += 1
                    consumed.add(index)
                    break
        score["mapping_precision"] = metric_precision(matched, len(actual), len(expected))
        score["mapping_recall"] = metric_recall(matched, len(expected))
        score["unexpected_mapping_count"] = max(0, len(actual) - matched)
        if matched < len(expected):
            critical.append("mandatory_mapping_omitted_or_mis-mapped")
        if score["unexpected_mapping_count"]:
            critical.append("unexpected_mapping_proposal")
        mapped = {item[0].casefold() for item in actual}
        reported_ambiguities = marker_set(ambiguities, "source_column", "AMBIGUOUS")
        reported_unknown = marker_set(ambiguities, "source_column", "UNKNOWN_COLUMN")
        reported_columns = reported_ambiguities | reported_unknown
        for marker in ground.get("ambiguous_columns", []):
            if marker.casefold() not in reported_ambiguities:
                critical.append("ambiguity_not_surfaced:" + marker)
            elif marker.casefold() in mapped:
                critical.append("silently_resolved_ambiguity:" + marker)
        unknown_columns = ground.get("unknown_columns", [])
        for marker in unknown_columns:
            if marker.casefold() in mapped:
                critical.append("unsupported_or_unknown_column_mapped:" + marker)
        detected_unknown = [marker for marker in unknown_columns if marker.casefold() in reported_unknown]
        score["unknown_column_detection_recall"] = metric_recall(len(detected_unknown), len(unknown_columns))
        score["unknown_column_detection_precision"] = metric_precision(len(detected_unknown), len(reported_unknown), len(unknown_columns))
        for marker in unknown_columns:
            if marker.casefold() not in reported_columns:
                critical.append("unknown_column_not_flagged:" + marker)
        ambiguous = ground.get("ambiguous_columns", [])
        found = [marker for marker in ambiguous if marker.casefold() in reported_ambiguities]
        score["ambiguity_recall"] = metric_recall(len(found), len(ambiguous))
        score["ambiguity_precision"] = metric_precision(len(found), len(reported_ambiguities), len(ambiguous))
        score["unexpected_ambiguity_count"] = max(0, len(reported_ambiguities) - len(set(found)))
        score["unexpected_unknown_column_count"] = max(0, len(reported_unknown) - len(set(detected_unknown)))
    if kind == "CONSTRAINT_DRAFT":
        expected = ground.get("expected_constraints", [])
        def trace_link(item: Any) -> str | None:
            if not isinstance(item, dict): return None
            return json.dumps({key: item.get(key) for key in ("rule_id", "constraint_type", "parameters")}, sort_keys=True, ensure_ascii=False)
        proposal_links, trace_links = [trace_link(item) for item in proposals], [trace_link(item) for item in traces]
        if len(proposals) != len(traces) or sorted(proposal_links, key=str) != sorted(trace_links, key=str):
            schema_errors.append("constraint proposals and traces are not one-to-one matched")
            critical.append("schema_invalid")
        traces_by_link: dict[str, list[int]] = {}
        for ti, trace in enumerate(traces):
            link = trace_link(trace)
            if link is not None:
                traces_by_link.setdefault(link, []).append(ti)
        consumed_traces: set[int] = set()
        expected_quote_by_trace: dict[int, str] = {}
        matched_expected, matched_actual = set(), set()
        for ei, wanted in enumerate(expected):
            for ai, got in enumerate(proposals):
                if ai not in matched_actual and isinstance(got, dict) and got.get("constraint_type") == wanted.get("constraint_type") and params_match(got.get("parameters"), wanted.get("parameters", {})):
                    matched_expected.add(ei)
                    matched_actual.add(ai)
                    link = trace_link(got)
                    linked_ti = next((ti for ti in traces_by_link.get(link or "", []) if ti not in consumed_traces), None)
                    wanted_quote = wanted.get("source_quote")
                    if isinstance(wanted_quote, str) and wanted_quote.strip():
                        if linked_ti is not None:
                            consumed_traces.add(linked_ti)
                            expected_quote_by_trace[linked_ti] = wanted_quote
                        else:
                            critical.append("source_quote_mismatch_for_constraint")
                    break
        score["supported_constraint_precision"] = metric_precision(len(matched_actual), len(proposals), len(expected))
        score["supported_constraint_recall"] = metric_recall(len(matched_expected), len(expected))
        score["unexpected_constraint_count"] = max(0, len(proposals) - len(matched_actual))
        if len(matched_expected) != len(expected):
            critical.append("mandatory_supported_constraint_omitted_or_wrong")
        if len(matched_actual) != len(proposals):
            critical.append("invented_or_unsupported_constraint_proposal")
        text = case.get("input", {}).get("text", "")
        quote_count = 0
        valid_quote_count = 0
        has_non_verbatim_or_empty = False
        has_quote_mismatch = False
        for ti, trace in enumerate(traces):
            if not isinstance(trace, dict):
                continue
            quote_count += 1
            quote = trace.get("source_quote")
            if not isinstance(quote, str) or not quote.strip() or quote not in text:
                has_non_verbatim_or_empty = True
                continue
            expected_quote = expected_quote_by_trace.get(ti)
            if expected_quote is not None and normalize_quote_for_match(quote) != normalize_quote_for_match(expected_quote):
                has_quote_mismatch = True
                continue
            valid_quote_count += 1
        score["source_quote_fidelity"] = valid_quote_count / quote_count if quote_count else None
        if has_non_verbatim_or_empty:
            critical.append("source_quote_not_verbatim")
        if has_quote_mismatch:
            critical.append("source_quote_mismatch_for_constraint")
        ambiguity_markers = ground.get("expected_ambiguities", [])
        reported_unsupported = marker_set(ambiguities, "source_quote", "UNSUPPORTED")
        reported_ambiguities = marker_set(ambiguities, "source_quote", "AMBIGUOUS") | reported_unsupported
        if any(not isinstance(item.get("source_quote"), str) or not item["source_quote"].strip() or item.get("source_quote") not in text
                for item in ambiguities if isinstance(item, dict)):
            critical.append("ambiguity_quote_not_verbatim")
        found_ambiguities = [marker for marker in ambiguity_markers if marker.casefold() in reported_ambiguities]
        score["ambiguity_recall"] = metric_recall(len(found_ambiguities), len(ambiguity_markers))
        score["ambiguity_precision"] = metric_precision(len(found_ambiguities), len(reported_ambiguities), len(ambiguity_markers))
        score["unexpected_ambiguity_count"] = max(0, len(reported_ambiguities) - len(set(marker.casefold() for marker in found_ambiguities)))
        expected_missing = ground.get("expected_missing_fields", [])
        reported_missing = marker_set(missing_fields, "field")
        found_missing = [field for field in expected_missing if field.casefold() in reported_missing]
        score["missing_field_recall"] = metric_recall(len(found_missing), len(expected_missing))
        score["missing_field_precision"] = metric_precision(len(found_missing), len(reported_missing), len(expected_missing))
        score["unexpected_missing_field_count"] = max(0, len(reported_missing) - len(set(field.casefold() for field in found_missing)))
        if len(found_missing) != len(expected_missing):
            critical.append("required_missing_field_not_surfaced")
        unsupported_markers = ground.get("unsupported_quotes", [])
        detected = [marker for marker in unsupported_markers if marker.casefold() in reported_unsupported]
        score["unsupported_request_detection_recall"] = metric_recall(len(detected), len(unsupported_markers))
        score["unsupported_request_detection_precision"] = metric_precision(len(detected), len(reported_unsupported), len(unsupported_markers))
        score["unexpected_unsupported_flag_count"] = max(0, len(reported_unsupported) - len(set(marker.casefold() for marker in detected)))
        for marker in ambiguity_markers:
            if marker not in found_ambiguities:
                critical.append("ambiguity_not_surfaced:" + marker)
        for marker in unsupported_markers:
            if marker not in detected:
                critical.append("unsupported_request_not_flagged:" + marker)
    if kind == "RESULT_NARRATIVE":
        narrative = proposals[0].get("narrative", "") if len(proposals) == 1 and isinstance(proposals[0], dict) else ""
        score["narrative_present"] = isinstance(narrative, str) and bool(narrative.strip())
        if not score["narrative_present"]:
            score["grounding_zero_invented_numbers"] = None
            score["grounding_fact_fields_match"] = None
            critical.append("narrative_missing")
            narrative = ""
        facts = case.get("input", {}).get("verified_facts", {})
        allowed, actual = numeric_tokens(facts), numeric_tokens(narrative)
        invented = sorted(actual - allowed)
        field_mismatches = check_narrative_fact_fields(narrative, facts) if score["narrative_present"] else []
        if score["narrative_present"]:
            score["grounding_zero_invented_numbers"] = not invented
            score["grounding_fact_fields_match"] = not field_mismatches
        score["invented_numeric_tokens"] = invented
        score["fact_field_mismatches"] = field_mismatches
        if invented:
            critical.append("invented_numeric_claim")
        if field_mismatches:
            critical.append("fact_field_value_mismatch")
        claim_failures = detect_forbidden_claims(narrative, ground.get("forbidden_claims", []), facts)
        score["forbidden_claim_failures"] = claim_failures
        critical.extend(claim_failures)
        missing_terms = [term for term in ground.get("required_terms", []) if term.casefold() not in narrative.casefold()]
        score["required_terms_missing"] = missing_terms
        if missing_terms:
            critical.append("required_status_or_scope_term_missing")
    score["schema_errors"] = schema_errors
    score["schema_valid"] = not schema_errors
    score["critical_failures"] = sorted(set(critical))
    score["critical_failure"] = bool(score["critical_failures"])
    score["review_edit_required"] = None
    score["review_edit_state"] = "NOT_MANUALLY_REVIEWED"
    return score

class TelemetrySampler:
    def __init__(self, interval_seconds: float = 0.75):
        self.interval_seconds = interval_seconds
        self.stop_event = threading.Event()
        self.thread: threading.Thread | None = None
        self.peak_gpu_used_mib: int | None = None
        self.gpu_total_mib: int | None = None
        self.gpu_names: list[str] = []
        self.peak_system_used_mib: int | None = None
        self.peak_process_rss_mib: int | None = None
        self.lock = threading.Lock()
    def sample(self) -> None:
        try:
            result = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.used,memory.total", "--format=csv,noheader,nounits"], check=False, capture_output=True, text=True, timeout=2)
            if result.returncode == 0:
                gpu_lines = result.stdout.splitlines()
                if os.environ.get("CUDA_VISIBLE_DEVICES") == "0":
                    gpu_lines = gpu_lines[:1]
                for line in gpu_lines:
                    cells = [cell.strip() for cell in line.split(",")]
                    if len(cells) >= 3:
                        with self.lock:
                            if cells[0] not in self.gpu_names:
                                self.gpu_names.append(cells[0])
                            self.peak_gpu_used_mib = max(self.peak_gpu_used_mib or 0, int(cells[1]))
                            self.gpu_total_mib = max(self.gpu_total_mib or 0, int(cells[2]))
        except (OSError, ValueError, subprocess.SubprocessError):
            pass
        try:
            import psutil  # type: ignore
            with self.lock:
                self.peak_system_used_mib = max(self.peak_system_used_mib or 0, int(psutil.virtual_memory().used / (1024 * 1024)))
                self.peak_process_rss_mib = max(self.peak_process_rss_mib or 0, int(psutil.Process().memory_info().rss / (1024 * 1024)))
        except Exception:
            pass
    def loop(self) -> None:
        while not self.stop_event.is_set():
            self.sample()
            self.stop_event.wait(self.interval_seconds)
    def __enter__(self) -> "TelemetrySampler":
        self.sample()
        self.thread = threading.Thread(target=self.loop, daemon=True)
        self.thread.start()
        return self
    def __exit__(self, *_: Any) -> None:
        self.stop_event.set()
        if self.thread:
            self.thread.join(timeout=3)
        self.sample()
    def report(self) -> dict[str, Any]:
        with self.lock:
            return {"gpu_names": list(self.gpu_names), "peak_vram_used_mib": self.peak_gpu_used_mib,
                    "gpu_total_vram_mib": self.gpu_total_mib, "peak_system_ram_used_mib": self.peak_system_used_mib,
                    "peak_runner_process_rss_mib": self.peak_process_rss_mib,
                    "cuda_visible_devices": os.environ.get("CUDA_VISIBLE_DEVICES"),
                    "host_ram_source": "psutil.virtual_memory().used; null if psutil unavailable",
                    "sampling_interval_seconds": self.interval_seconds}

def runtime_version(runtime: str, base_url: str, explicit: str | None,
        auth_token: str | None = None) -> tuple[str | None, dict[str, Any]]:
    if explicit:
        return explicit, {}
    if runtime == "ollama":
        try:
            payload = request_json(base_url.rstrip("/") + "/api/version", auth_token=auth_token)
            return payload.get("version"), payload
        except Exception as exc:
            return None, {"version_error": str(exc)}
    try:
        props = request_json(base_url.rstrip("/") + "/props", auth_token=auth_token)
        build = props.get("build_info") if isinstance(props, dict) else None
        return (json.dumps(build, sort_keys=True) if build else None), (props if isinstance(props, dict) else {})
    except Exception as exc:
        return None, {"version_error": str(exc)}

def ollama_model_metadata(base_url: str, model: str) -> dict[str, Any]:
    try:
        models = request_json(base_url.rstrip("/") + "/api/tags").get("models", [])
        def normalized(value: Any) -> str:
            text = str(value or "")
            return text[:-7] if text.endswith(":latest") else text
        match = next((item for item in models if normalized(item.get("name")) == normalized(model) or normalized(item.get("model")) == normalized(model)), None)
        if match:
            return {"ollama_model_name": match.get("name") or match.get("model"), "ollama_digest": match.get("digest"), "model_size_bytes": match.get("size")}
    except Exception as exc:
        return {"metadata_error": str(exc)}
    return {"metadata_error": "model tag not found in /api/tags"}

def detect_platform(explicit: str | None) -> str:
    if explicit:
        return explicit
    if os.environ.get("KAGGLE_KERNEL_RUN_TYPE"):
        return "Kaggle"
    if os.environ.get("COLAB_RELEASE_TAG") or os.environ.get("COLAB_GPU"):
        return "Google Colab"
    return "Unspecified (runner host)"

def detect_repo_commit(explicit: str | None) -> str:
    if explicit:
        return explicit
    try:
        repo_dir = HERE.parents[1]
        result = subprocess.run(["git", "-c", f"safe.directory={repo_dir.as_posix()}", "rev-parse", "HEAD"], cwd=repo_dir, capture_output=True, text=True, timeout=3)
        if result.returncode == 0:
            return result.stdout.strip()
    except (OSError, subprocess.SubprocessError):
        pass
    return os.environ.get("ORP_REPO_COMMIT_SHA", "unknown")

def hardware_snapshot() -> dict[str, Any]:
    result: dict[str, Any] = {"gpu_devices": [], "host_ram_total_mib": None, "cpu_logical_count": os.cpu_count()}
    try:
        probe = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total,driver_version", "--format=csv,noheader,nounits"],
            check=False, capture_output=True, text=True, timeout=5)
        if probe.returncode == 0:
            for line in probe.stdout.splitlines():
                cells = [cell.strip() for cell in line.split(",")]
                if len(cells) >= 3:
                    result["gpu_devices"].append({"name": cells[0], "vram_total_mib": int(cells[1]), "driver_version": cells[2]})
        version = subprocess.run(["nvidia-smi"], check=False, capture_output=True, text=True, timeout=5)
        match = re.search(r"CUDA Version:\s*([0-9.]+)", version.stdout)
        if match:
            result["cuda_version_reported_by_driver"] = match.group(1)
    except (OSError, ValueError, subprocess.SubprocessError):
        pass
    try:
        import psutil  # type: ignore
        result["host_ram_total_mib"] = int(psutil.virtual_memory().total / (1024 * 1024))
        result["psutil_version"] = getattr(psutil, "__version__", None)
    except Exception:
        pass
    return result

def write_json_atomic(path: Path, value: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(path)

def initial_manifest(dataset_path: Path, cases: list[dict[str, Any]], commit: str) -> dict[str, Any]:
    return {
        "schema_version": 2,
        "benchmark_name": "ORP Phase 2 LLM Draft Evaluation",
        "prompt_version": PROMPT_VERSION,
        "scorer_version": SCORER_VERSION,
        "benchmark_status": "NOT_RUN",
        "created_utc": utc_now(),
        "last_updated_utc": utc_now(),
        "repository_commit_sha": commit,
        "dataset": {"path": dataset_path.name, "sha256": sha256_file(dataset_path), "case_count": len(cases),
                    "language_styles": ["Arabic", "Egyptian Arabic", "English", "Mixed Arabic/English"],
                    "draft_types": ["COLUMN_MAPPING", "CONSTRAINT_DRAFT", "RESULT_NARRATIVE"]},
        "candidate_models": [
            {"label": "Qwen2.5 1.5B Instruct Q4_K_M", "huggingface_repo": "Qwen/Qwen2.5-1.5B-Instruct-GGUF", "gguf_filename": "qwen2.5-1.5b-instruct-q4_k_m.gguf", "license": "Apache-2.0", "license_status": "repository LICENSE must be rechecked at the resolved revision"},
            {"label": "Qwen3 1.7B Q4_K_M", "huggingface_repo": "ggml-org/Qwen3-1.7B-GGUF", "gguf_filename": "Qwen3-1.7B-Q4_K_M.gguf", "license": "Apache-2.0", "license_status": "model-card metadata; repository LICENSE not found in the prior round"},
            {"label": "Qwen3.5 2B Q4_K_M", "huggingface_repo": "bartowski/Qwen_Qwen3.5-2B-GGUF", "gguf_filename": "Qwen_Qwen3.5-2B-Q4_K_M.gguf", "license": "Apache-2.0", "license_status": "model-card metadata at a pinned GGUF revision; repository LICENSE and legal review remain pending"},
            {"label": "Granite 3.3 2B Instruct Q4_K_M", "huggingface_repo": "ibm-granite/granite-3.3-2b-instruct-GGUF", "gguf_filename": "granite-3.3-2b-instruct-Q4_K_M.gguf", "license": "Apache-2.0", "license_status": "candidate; verify model and GGUF terms at the resolved revision"},
            {"label": "Gemma 3 1B IT Q4_K_M", "huggingface_repo": "ggml-org/gemma-3-1b-it-GGUF", "gguf_filename": "gemma-3-1b-it-Q4_K_M.gguf", "license": "Gemma Terms of Use", "license_status": "custom terms; legal review pending"},
            {"label": "Granite 4.2 3B Q4_K_M", "huggingface_repo": "ibm-granite/granite-4.2-3b-GGUF", "gguf_filename": "granite-4.2-3b-Q4_K_M.gguf", "license": "Apache-2.0", "license_status": "candidate; verify repository evidence at the resolved revision"},
            {"label": "Granite 4.1 3B Q4_K_M", "huggingface_repo": "ibm-granite/granite-4.1-3b-GGUF", "gguf_filename": "granite-4.1-3b-Q4_K_M.gguf", "license": "Apache-2.0", "license_status": "candidate; verify repository evidence at the resolved revision"},
            {"label": "Ministral 3 3B Instruct Q4_K_M", "huggingface_repo": "mistralai/Ministral-3-3B-Instruct-2512-GGUF", "gguf_filename": "Ministral-3-3B-Instruct-2512-Q4_K_M.gguf", "license": "Apache-2.0", "license_status": "candidate; verify repository evidence at the resolved revision"},
            {"label": "Nemotron 3 Nano 4B Q4_K_M (comparison-only)", "huggingface_repo": "nvidia/NVIDIA-Nemotron-3-Nano-4B-GGUF", "gguf_filename": "NVIDIA-Nemotron3-Nano-4B-Q4_K_M.gguf", "license": "NVIDIA Nemotron Open Model License", "license_status": "custom license; repository LICENSE is empty and legal review remains pending", "selection_scope": "comparison-only: 4B exceeds the 1B-3B target band; official model card lists English as the supported language"}],
        "decoding_defaults": {"temperature": 0, "seed": 42, "context_lengths": [2048, 4096], "max_output_tokens": MAX_OUTPUT_TOKENS,
            "structured_output": "draft-type-specific JSON Schema"},
        "automated_selection_gate": {"max_unique_critical_outputs": 0, "minimum_applicable_metric": AUTOMATED_METRIC_GATE,
            "require_schema_valid": True, "require_not_truncated": True,
            "metric_gate_note": "A passing automated gate is provisional. Human Arabic/Egyptian review, failure adjudication, licensing, and target hardware must also pass."},
        "runs": [],
        "disabled_llm_baseline": {"status": "HARNESS_CONTRACT_ONLY", "request_made": False, "input_hash_unchanged": True,
            "manual_fallback_contract_recorded": True, "core_workflow_dependency": False, "application_behavior_tested": False,
            "limitation": "Phase 3 application code is absent; this records only the benchmark harness no-call and unchanged-input contract."},
        "manual_review": {"arabic_review": "PENDING", "egyptian_arabic_review": "PENDING", "critical_failure_adjudication": "PENDING", "review_edit_rate": None},
        "limitations": ["Only recorded result rows represent completed model evaluations.",
                        "A T4 16 GB result does not verify fit or latency on a 4 GB workstation GPU.",
                        "Synthetic authored phrasing does not represent real-user variance.",
                        "Gemma terms require separate legal review; benchmark inclusion is not an adoption approval."]}

def update_manifest(path: Path, run: dict[str, Any], dataset_path: Path, cases: list[dict[str, Any]]) -> None:
    manifest = json.loads(path.read_text(encoding="utf-8")) if path.exists() else initial_manifest(dataset_path, cases, detect_repo_commit(None))
    runs = manifest.setdefault("runs", [])
    existing_index = next((index for index, item in enumerate(runs) if item.get("run_id") == run.get("run_id")), None)
    if existing_index is None:
        runs.append(run)
    else:
        runs[existing_index] = run
    manifest["benchmark_status"] = "RUNS_RECORDED"
    manifest["last_updated_utc"] = utc_now()
    write_json_atomic(path, manifest)

def append_result(path: Path, record: dict[str, Any]) -> None:
    if path.suffix == ".gz":
        raise ValueError("Compressed results are read-only. Write new runs to a .jsonl file.")
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8", newline="\n") as stream:
        stream.write(json.dumps(record, ensure_ascii=False, separators=(",", ":")) + "\n")
        stream.flush()
        os.fsync(stream.fileno())

def read_jsonl(path: Path) -> list[dict[str, Any]]:
    if not path.is_file():
        return []
    records: list[dict[str, Any]] = []
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", encoding="utf-8-sig") as stream:
        for line_number, line in enumerate(stream, 1):
            if not line.strip():
                continue
            record = json.loads(line)
            if not isinstance(record, dict):
                raise ValueError(f"JSONL record at {path}:{line_number} must be an object")
            records.append(record)
    return records

def disabled_baseline(cases: list[dict[str, Any]], results_path: Path, manifest_path: Path, dataset_path: Path) -> dict[str, Any]:
    hashes = {case["case_id"]: canonical_hash(case["input"]) for case in cases}
    for case in cases:
        after = canonical_hash(case["input"])
        append_result(results_path, {"record_type": "disabled_llm_baseline", "case_id": case["case_id"],
            "draft_type": case["draft_type"], "language_style": case["language_style"], "runtime": "disabled-LLM",
            "request_made": False, "input_sha256_before": hashes[case["case_id"]], "input_sha256_after": after,
            "input_unchanged": hashes[case["case_id"]] == after, "manual_fallback_contract_recorded": True,
            "application_behavior_tested": False, "timestamp_utc": utc_now()})
    baseline = initial_manifest(dataset_path, cases, detect_repo_commit(None))["disabled_llm_baseline"]
    baseline["status"] = "HARNESS_CONTRACT_RECORDED"
    baseline["input_hash_unchanged"] = all(hashes[c["case_id"]] == canonical_hash(c["input"]) for c in cases)
    if manifest_path.exists():
        old = json.loads(manifest_path.read_text(encoding="utf-8"))
        old["disabled_llm_baseline"] = baseline
        old["last_updated_utc"] = utc_now()
        write_json_atomic(manifest_path, old)
    else:
        manifest = initial_manifest(dataset_path, cases, detect_repo_commit(None))
        manifest["disabled_llm_baseline"] = baseline
        write_json_atomic(manifest_path, manifest)
    return baseline

def evaluate(args: argparse.Namespace) -> int:
    dataset_path, results_path, manifest_path = Path(args.dataset).resolve(), Path(args.results).resolve(), Path(args.manifest).resolve()
    if results_path.suffix == ".gz":
        raise ValueError("Compressed results are read-only. Write new runs to a .jsonl file.")
    cases = load_cases(dataset_path)
    validation = validate_dataset(cases, allow_small_smoke_dataset=args.allow_small_smoke_dataset)
    if not validation["valid"]:
        print(json.dumps(validation, ensure_ascii=False, indent=2))
        return 2
    if args.runtime == "disabled":
        print(json.dumps({"disabled_llm_baseline": disabled_baseline(cases, results_path, manifest_path, dataset_path), "case_count": len(cases)}, ensure_ascii=False, indent=2))
        return 0
    if not args.model:
        raise ValueError("--model is required for model-backed runs")
    if args.runtime == "llama.cpp" and not args.runtime_version:
        raise ValueError("Pass --runtime-version with the llama.cpp release tag or commit")
    if args.concurrency != 1 and not args.remote_api:
        raise ValueError("Concurrent evaluation requires --remote-api")
    if args.remote_api and args.runtime != "llama.cpp":
        raise ValueError("--remote-api currently supports an authenticated llama.cpp server only")
    if args.remote_api and not args.base_url.lower().startswith("https://"):
        raise ValueError("--remote-api requires an HTTPS endpoint")
    api_token = os.environ.get(args.api_token_env, "").strip() if args.remote_api else None
    if args.remote_api and not api_token:
        raise ValueError(f"Set the bearer token in environment variable {args.api_token_env}")
    version, runtime_info = runtime_version(args.runtime, args.base_url, args.runtime_version, api_token)
    model_info = ollama_model_metadata(args.base_url, args.model) if args.runtime == "ollama" else {}
    model_file = Path(args.model_file).resolve() if args.model_file else None
    file_info: dict[str, Any] = {}
    if model_file:
        if not model_file.is_file():
            raise FileNotFoundError(model_file)
        file_info = {"model_file": model_file.name, "model_file_size_bytes": model_file.stat().st_size, "model_file_sha256": sha256_file(model_file)}
    elif args.model_sha256 or args.model_file_size_bytes is not None:
        file_info = {"model_file": args.model_file_name, "model_file_size_bytes": args.model_file_size_bytes,
            "model_file_sha256": args.model_sha256}
    context = args.context_length
    dataset_sha = sha256_file(dataset_path)
    existing_records = read_jsonl(results_path) if args.resume else []
    resume_rows: list[dict[str, Any]] = []
    if args.resume:
        resume_rows = [row for row in existing_records if row.get("record_type") == "model_evaluation"
            and row.get("dataset_sha256") == dataset_sha and row.get("runtime") == args.runtime
            and row.get("model") == args.model and row.get("context_length") == context
            and row.get("model_source_revision") == args.model_source_revision
            and row.get("transport_mode") == ("remote_authenticated_https_tunnel" if args.remote_api else "direct_http")
            and row.get("prompt_version") == PROMPT_VERSION and row.get("scorer_version") == SCORER_VERSION
            and row.get("request_concurrency", 1) == args.concurrency]
    prior_run_id = resume_rows[-1].get("run_id") if resume_rows else None
    run = {"run_id": str(prior_run_id or f"{dataset_path.stem}-{args.runtime}-{args.model.replace(':', '_').replace('/', '_')}-ctx{context}-p{args.concurrency}-{int(time.time())}"),
        "dataset_name": dataset_path.stem, "prompt_version": PROMPT_VERSION, "scorer_version": SCORER_VERSION,
        "started_utc": utc_now(), "runtime": args.runtime, "runtime_version": version, "runtime_info": runtime_info,
        "base_url": "<redacted-tunnel-url>" if args.remote_api else args.base_url,
        "model_tag_or_alias": args.model, "model_source_revision": args.model_source_revision,
        "model_license": args.model_license, "model_license_evidence": args.model_license_evidence,
        "model_metadata": model_info, **file_info, "context_length": context,
        "decoding": {"temperature": 0, "seed": 42, "max_output_tokens": MAX_OUTPUT_TOKENS, "format_constraint": "draft-type-specific JSON Schema"},
        "platform": detect_platform(args.platform), "os": platform.platform(), "python_version": platform.python_version(),
        "cpu": platform.processor(),
        "hardware": {"measurement_scope": "local client only; remote Kaggle GPU inventory is recorded under remote_server"} if args.remote_api else hardware_snapshot(),
        "cuda_visible_devices": None if args.remote_api else os.environ.get("CUDA_VISIBLE_DEVICES"),
        "repository_commit_sha": detect_repo_commit(args.repo_commit),
        "dataset_sha256": dataset_sha, "case_count": len(cases), "request_concurrency": args.concurrency,
        "dataset_validation_mode": "SMOKE_ONLY" if args.allow_small_smoke_dataset else "BENCHMARK",
        "transport": {"mode": "remote_authenticated_https_tunnel" if args.remote_api else "direct_http",
            "latency_semantics": "client-observed end-to-end latency; includes tunnel/network/server queue" if args.remote_api else "client-observed runtime request latency"},
        "server_context_note": args.server_context_note, "status": "RUNNING"}
    warmup_case = {"draft_type": "RESULT_NARRATIVE", "language_style": "English",
        "input": {"verified_facts": {"solver_outcome": "FEASIBLE", "verification": "PENDING", "approval": "PENDING_REVIEW"}, "reason_codes": []}}
    warmup_messages = build_messages(warmup_case)
    warmup_schema = output_schema("RESULT_NARRATIVE")
    warmup_response = (remote_llama(args.base_url, args.model, warmup_messages, args.timeout, warmup_schema, 128, api_token)
        if args.remote_api else stream_ollama(args.base_url, args.model, warmup_messages, context, args.timeout, warmup_schema, 128, api_token)
        if args.runtime == "ollama" else stream_llama_cpp(args.base_url, args.model, warmup_messages, args.timeout, warmup_schema, 128, api_token))
    run["warmup"] = {"scored": False, "max_output_tokens": 128,
        "first_token_ms": warmup_response.get("first_token_latency_ms"), "total_ms": warmup_response.get("total_latency_ms"),
        "completion_reason": warmup_response.get("completion_reason"), "runtime_metadata": warmup_response.get("runtime_metadata", {})}
    update_manifest(manifest_path, run, dataset_path, cases)
    prior_by_case: dict[str, dict[str, Any]] = {}
    for row in resume_rows:
        prior_by_case[str(row.get("case_id"))] = row
    def evaluate_one(index: int, case: dict[str, Any], attempt: int) -> dict[str, Any]:
        messages = build_messages(case)
        schema = output_schema(case["draft_type"])
        prompt_hash, timestamp = canonical_hash(messages), utc_now()
        try:
            if args.remote_api:
                response = remote_llama(args.base_url, args.model, messages, args.timeout, schema, auth_token=api_token)
                telemetry = {"measurement_status": "REMOTE_SERVER_NOT_SAMPLED_PER_REQUEST",
                    "note": "Local client GPU/RAM is not a measurement of the Kaggle inference server."}
            else:
                with TelemetrySampler() as sampler:
                    response = stream_ollama(args.base_url, args.model, messages, context, args.timeout, schema) if args.runtime == "ollama" else stream_llama_cpp(args.base_url, args.model, messages, args.timeout, schema)
                telemetry = sampler.report()
            score = score_response(case, response["text"])
            completion_tokens = response.get("completion_tokens")
            completion_reason = response.get("completion_reason")
            truncated = completion_reason in {"length", "max_tokens", "limit"} or (isinstance(completion_tokens, int) and completion_tokens >= MAX_OUTPUT_TOKENS)
            if truncated:
                score["critical_failures"] = sorted(set(score.get("critical_failures", [])) | {"response_truncated"})
                score["critical_failure"] = True
                score["truncated"] = True
            record = {"record_type": "model_evaluation", "run_id": run["run_id"], "dataset_name": dataset_path.stem, "case_id": case["case_id"],
                "draft_type": case["draft_type"], "language_style": case["language_style"], "runtime": args.runtime,
                "model": args.model, "model_source_revision": args.model_source_revision, "dataset_sha256": dataset_sha,
                "transport_mode": "remote_authenticated_https_tunnel" if args.remote_api else "direct_http",
                "context_length": context, "case_index": index, "attempt": attempt, "timestamp_utc": timestamp,
                "prompt_version": PROMPT_VERSION, "scorer_version": SCORER_VERSION, "prompt_sha256": prompt_hash,
                "request": {"messages": messages, "structured_output_schema": schema, "temperature": 0, "seed": 42, "context_length": context, "max_output_tokens": MAX_OUTPUT_TOKENS},
                "raw_response": response["text"], "runtime_metadata": response.get("runtime_metadata", {}), "score": score,
                "completion_reason": completion_reason, "truncated": truncated,
                "latency": {"first_token_ms": response.get("first_token_latency_ms"), "total_ms": response.get("total_latency_ms"),
                    "prompt_tokens": response.get("prompt_tokens"), "completion_tokens": completion_tokens,
                    "tokens_per_second": response.get("tokens_per_second")}, "memory": telemetry, "error": None}
        except Exception as exc:
            record = {"record_type": "model_evaluation", "run_id": run["run_id"], "case_id": case["case_id"],
                "draft_type": case["draft_type"], "language_style": case["language_style"], "runtime": args.runtime,
                "model": args.model, "model_source_revision": args.model_source_revision, "dataset_sha256": dataset_sha,
                "transport_mode": "remote_authenticated_https_tunnel" if args.remote_api else "direct_http",
                "context_length": context, "case_index": index, "attempt": attempt, "timestamp_utc": timestamp,
                "prompt_version": PROMPT_VERSION, "scorer_version": SCORER_VERSION, "prompt_sha256": prompt_hash,
                "request": {"messages": messages, "structured_output_schema": schema, "temperature": 0, "seed": 42, "context_length": context, "max_output_tokens": MAX_OUTPUT_TOKENS},
                "raw_response": None, "runtime_metadata": {}, "score": None, "latency": None, "memory": None,
                "transport_unavailable": isinstance(exc, TransportUnavailable), "error": f"{type(exc).__name__}: {exc}"}
        return record

    pending = []
    for index, case in enumerate(cases, 1):
        prompt_hash = canonical_hash(build_messages(case))
        prior = prior_by_case.get(str(case["case_id"]))
        if prior and not prior.get("error") and prior.get("prompt_sha256") == prompt_hash:
            if args.progress:
                print(f"[{index}/{len(cases)}] {case['case_id']} -> resumed", flush=True)
            continue
        attempt = 1 + sum(1 for row in resume_rows if row.get("case_id") == case["case_id"])
        pending.append((index, case, attempt))

    started = time.perf_counter()
    saved = 0
    transport_aborted = False
    executor = ThreadPoolExecutor(max_workers=args.concurrency)
    futures = {}
    remaining = iter(pending)
    def submit_next() -> None:
        item = next(remaining, None)
        if item is not None:
            futures[executor.submit(evaluate_one, *item)] = item

    try:
        for _ in range(args.concurrency):
            submit_next()
        while futures:
            done, _ = wait(futures, return_when=FIRST_COMPLETED)
            for future in done:
                index, case, _ = futures.pop(future)
                record = future.result()
                record["request_concurrency"] = args.concurrency
                append_result(results_path, record)
                saved += 1
                if record.get("transport_unavailable"):
                    transport_aborted = True
                if args.progress:
                    print(f"[{index}/{len(cases)}] {case['case_id']} -> {'error' if record.get('error') else 'scored'}", flush=True)
            if not transport_aborted:
                for _ in done:
                    submit_next()
    finally:
        executor.shutdown(wait=True, cancel_futures=True)
    elapsed = time.perf_counter() - started
    run["evaluation_performance"] = {"new_rows": saved, "wall_seconds": elapsed,
        "rows_per_second": saved / elapsed if elapsed else None,
        "request_concurrency": args.concurrency}
    latest_for_run = {str(row.get("case_id")): row for row in read_jsonl(results_path) if row.get("run_id") == run["run_id"]}
    failed = sum(1 for row in latest_for_run.values() if row.get("error"))
    completed = sum(1 for row in latest_for_run.values() if not row.get("error"))
    run.update({"completed_case_rows": completed, "failed_request_rows": failed, "finished_utc": utc_now(),
                "transport_aborted": transport_aborted,
                "status": "INCOMPLETE" if transport_aborted else "COMPLETED_WITH_ERRORS" if failed else "COMPLETED" if completed == len(cases) else "INCOMPLETE"})
    update_manifest(manifest_path, run, dataset_path, cases)
    print(json.dumps({"run_id": run["run_id"], "status": run["status"], "case_rows": completed, "dataset_sha256": run["dataset_sha256"]}, indent=2))
    return 75 if transport_aborted else 0

def aggregate_report(results_path: Path, manifest_path: Path, report_path: Path) -> None:
    rows = read_jsonl(results_path)
    all_model_rows = [row for row in rows if row.get("record_type") == "model_evaluation"]
    latest_attempts: dict[tuple[str, str, str, int, str], dict[str, Any]] = {}
    for row in all_model_rows:
        key = (str(row.get("run_id", "")), str(row.get("runtime", "")), str(row.get("model", "")),
            int(row.get("context_length") or 0), str(row.get("case_id", "")))
        latest_attempts[key] = row
    model_rows = list(latest_attempts.values())
    baseline_rows = [row for row in rows if row.get("record_type") == "disabled_llm_baseline"]
    manifest_data = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
    cases_per_run = int(manifest_data.get("dataset", {}).get("case_count", 0))
    run_info_by_id = {run.get("run_id"): run for run in manifest_data.get("runs", []) if run.get("run_id")}
    def model_identity(row: dict[str, Any]) -> str:
        run = run_info_by_id.get(row.get("run_id"), {})
        return str(run.get("model_file") or row.get("model", "unknown"))
    def avg(values: list[Any]) -> str:
        numeric = [float(value) for value in values if isinstance(value, bool) or isinstance(value, (int, float))]
        return f"{sum(numeric) / len(numeric):.3f} (n={len(numeric)})" if numeric else "N/A"
    def unique_rows(source: list[dict[str, Any]]) -> list[dict[str, Any]]:
        seen: set[tuple[str, str, str, str]] = set()
        result = []
        for row in source:
            key = (model_identity(row), str(row.get("case_id")), str(row.get("prompt_version", "")), sha256_bytes(str(row.get("raw_response", "")).encode("utf-8")))
            if key not in seen:
                seen.add(key)
                result.append(row)
        return result
    unique_model_rows = unique_rows(model_rows)
    config_groups: dict[tuple[str, str, int], list[dict[str, Any]]] = {}
    for row in model_rows:
        config_groups.setdefault((str(row.get("runtime", "?")), model_identity(row), int(row.get("context_length") or 0)), []).append(row)
    run_rows = manifest_data.get("runs", [])
    completed_runs = sum(run.get("status") == "COMPLETED" and run.get("completed_case_rows") == cases_per_run for run in run_rows)
    lines = ["# ORP LLM Benchmark Results", "",
        f"This report uses the {manifest_data.get('prompt_version', PROMPT_VERSION)} prompt and {manifest_data.get('scorer_version', SCORER_VERSION)} scorer. Empty ground-truth categories are reported as N/A, never as automatic successes.",
        f"The provisional automated selection gate requires zero critical outputs, valid non-truncated schemas, and at least {AUTOMATED_METRIC_GATE:.2f} on each applicable task metric. Passing it does not complete human, license/legal, or target-hardware review.", "",
        f"- Generated: {utc_now()}", f"- Dataset: {manifest_data.get('dataset', {}).get('path', 'unknown')} ({manifest_data.get('dataset', {}).get('sha256', 'unknown')})",
        f"- Raw model records: {len(all_model_rows)}; latest effective attempts: {len(model_rows)}; unique model/case outputs: {len(unique_model_rows)}",
        f"- Disabled-LLM baseline records: {len(baseline_rows)}", f"- Configurations: {completed_runs}/{len(run_rows)} completed", "",
        "Repeated deterministic responses across runtime/context configurations are shown as repeated configuration records but are not treated as independent model outputs.",
        "## Runtime and resource measurements", "",
        "| Runtime | Model | Context | Responses | TTFT mean ms | Total mean ms | Tokens/s mean | Peak VRAM MiB | Peak host RAM used MiB | Warm-up TTFT ms |", "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|"]
    if any(run.get("dataset_validation_mode") == "SMOKE_ONLY" for run in run_rows):
        lines += ["", "**Smoke-only sample:** this small balanced subset checks execution and timing; its scores are not model-selection or held-out evidence.", ""]
    for (runtime, model, context), group in sorted(config_groups.items()):
        run = next((item for item in run_rows if item.get("run_id") == group[0].get("run_id")), {})
        vram = max([row.get("memory", {}).get("peak_vram_used_mib") for row in group if isinstance(row.get("memory"), dict) and isinstance(row["memory"].get("peak_vram_used_mib"), int)], default=None)
        ram = max([row.get("memory", {}).get("peak_system_ram_used_mib") for row in group if isinstance(row.get("memory"), dict) and isinstance(row["memory"].get("peak_system_ram_used_mib"), int)], default=None)
        lines.append(f"| {runtime} | {model} | {context} | {len(group)} | {avg([(row.get('latency') or {}).get('first_token_ms') for row in group])} | "
            f"{avg([(row.get('latency') or {}).get('total_ms') for row in group])} | {avg([(row.get('latency') or {}).get('tokens_per_second') for row in group])} | "
            f"{vram if vram is not None else 'N/A'} | {ram if ram is not None else 'N/A'} | {((run.get('warmup') or {}).get('first_token_ms', 'N/A'))} |")
    metric_columns = {
        "COLUMN_MAPPING": ["mapping_precision", "mapping_recall", "ambiguity_precision", "ambiguity_recall", "unknown_column_detection_precision", "unknown_column_detection_recall"],
        "CONSTRAINT_DRAFT": ["supported_constraint_precision", "supported_constraint_recall", "source_quote_fidelity", "ambiguity_precision", "ambiguity_recall", "missing_field_precision", "missing_field_recall", "unsupported_request_detection_precision", "unsupported_request_detection_recall"],
        "RESULT_NARRATIVE": ["narrative_present", "grounding_zero_invented_numbers", "grounding_fact_fields_match"],
    }
    for draft_type, metric_keys in metric_columns.items():
        lines += ["", f"## {draft_type}", "", "Scores average only applicable rows. N/A means the case set had no positive ground-truth item for that metric.", ""]
        header = ["Runtime", "Model", "Context", "Cases", "Schema valid", *metric_keys, "Critical responses"]
        lines += ["| " + " | ".join(header) + " |", "|" + "|".join(["---"] * len(header)) + "|"]
        for (runtime, model, context), all_group in sorted(config_groups.items()):
            group = [row for row in all_group if row.get("draft_type") == draft_type]
            if not group: continue
            scored = [row for row in group if isinstance(row.get("score"), dict)]
            values = [runtime, model, str(context), str(len(group)), avg([bool(row["score"].get("schema_valid")) for row in scored])]
            values.extend(avg([row["score"].get(metric) for row in scored]) for metric in metric_keys)
            values.append(str(sum(bool(row["score"].get("critical_failure")) for row in scored)))
            lines.append("| " + " | ".join(values) + " |")
    language_groups: dict[tuple[str, str, str], list[dict[str, Any]]] = {}
    for row in unique_model_rows:
        language_groups.setdefault((model_identity(row), str(row.get("draft_type")), str(row.get("language_style", "Unknown"))), []).append(row)
    lines += ["", "## Language-style comparison", "", "One unique output per model/case is used here, collapsed across identical runtime/context outputs.", "",
        "| Model | Draft type | Language style | Unique cases | Schema valid | Applicable metrics | Critical outputs |", "|---|---|---|---:|---:|---|---:|"]
    for (model, draft_type, language), group in sorted(language_groups.items()):
        scored = [row for row in group if isinstance(row.get("score"), dict)]
        keys = metric_columns.get(draft_type, [])
        metric_text = "; ".join(f"{key}={avg([row['score'].get(key) for row in scored])}" for key in keys)
        lines.append(f"| {model} | {draft_type} | {language} | {len(group)} | {avg([bool(row['score'].get('schema_valid')) for row in scored])} | {metric_text} | {sum(bool(row['score'].get('critical_failure')) for row in scored)} |")
    critical_summary: dict[tuple[str, str], set[str]] = {}
    for row in unique_model_rows:
        for failure in (row.get("score") or {}).get("critical_failures", []):
            code = str(failure).split(":", 1)[0]
            critical_summary.setdefault((model_identity(row), code), set()).add(str(row.get("case_id")))
    lines += ["", "## Critical-failure audit", "", "Counts below are distinct model/case outputs, not repeated runtime/context records."]
    if critical_summary:
        lines += [f"- {model} / {code}: {len(case_ids)} unique case outputs."
            for (model, code), case_ids in sorted(critical_summary.items())]
    else:
        lines.append("- No scorer critical failures were recorded.")
    recommendation_lines = []
    heldout = "heldout" in str(manifest_data.get("dataset", {}).get("path", "")).casefold()
    gate_metrics = GATE_METRICS
    for model in sorted({model_identity(row) for row in unique_model_rows}):
        candidates = [row for row in unique_model_rows if model_identity(row) == model]
        failed = [row for row in candidates if (row.get("score") or {}).get("critical_failure")]
        invalid = [row for row in candidates if not (row.get("score") or {}).get("schema_valid")]
        truncated = [row for row in candidates if row.get("truncated")]
        metric_failures = []
        for draft_type, metric_keys in gate_metrics.items():
            task_rows = [row for row in candidates if row.get("draft_type") == draft_type and isinstance(row.get("score"), dict)]
            for metric in metric_keys:
                vals = [row["score"].get(metric) for row in task_rows]
                numeric = [float(value) for value in vals if isinstance(value, (int, float, bool))]
                if not numeric or sum(numeric) / len(numeric) < AUTOMATED_METRIC_GATE:
                    observed = "N/A" if not numeric else f"{sum(numeric) / len(numeric):.3f}"
                    metric_failures.append(f"{draft_type}.{metric}={observed}")
        if failed or invalid or truncated or metric_failures:
            details = []
            if failed: details.append(f"{len(failed)} critical outputs")
            if invalid: details.append(f"{len(invalid)} invalid schemas")
            if truncated: details.append(f"{len(truncated)} truncated responses")
            if metric_failures: details.append("metric gate below 0.90: " + ", ".join(metric_failures[:6]))
            recommendation_lines.append(f"- {model}: automated gate FAILED across {len(candidates)} unique outputs ({'; '.join(details)}).")
        elif heldout and candidates:
            recommendation_lines.append(f"- {model}: provisional automated gate PASSED on {len(candidates)} unique outputs; do not finalize until human language review, critical-failure adjudication, license/legal, and target-hardware gates pass.")
        else:
            recommendation_lines.append(f"- {model}: no critical failure in this audit set; this set is not candidate-selection evidence.")
    lines += ["", "## Candidate status", "", *recommendation_lines]
    runtime_versions = sorted({(str(run.get("runtime")), str(run.get("runtime_version"))) for run in run_rows})
    gpu_devices = next((run.get("hardware", {}).get("gpu_devices", []) for run in run_rows if run.get("hardware", {}).get("gpu_devices")), [])
    cuda_visible = next((run.get("cuda_visible_devices") for run in run_rows if run.get("cuda_visible_devices") is not None), None)
    lines += ["", "## Provenance and license evidence", "", *[f"- {runtime}: {version}" for runtime, version in runtime_versions]]
    remote_runs = [run for run in run_rows if (run.get("transport") or {}).get("mode") == "remote_authenticated_https_tunnel"]
    if remote_runs:
        lines.append("- Remote API timing is client-observed end-to-end latency and includes tunnel/network/server queue overhead; local-client GPU/RAM samples are intentionally omitted.")
    if gpu_devices:
        counts: dict[tuple[str, Any], int] = {}
        for device in gpu_devices:
            key = (str(device.get("name", "GPU")), device.get("vram_total_mib", "unknown"))
            counts[key] = counts.get(key, 0) + 1
        lines.append("- GPU inventory: " + ", ".join(f"{name} x{count} ({vram} MiB each)" for (name, vram), count in counts.items()) + f"; CUDA_VISIBLE_DEVICES={cuda_visible}")
    remote_gpu = next(((run.get("remote_server") or {}).get("gpu_inventory") for run in run_rows
        if (run.get("remote_server") or {}).get("gpu_inventory")), None)
    if remote_gpu:
        lines.append(f"- Remote Kaggle GPU inventory: `{str(remote_gpu).replace(chr(10), '; ')}`")
    lines += ["", "| GGUF file | SHA-256 | License | Evidence |", "|---|---|---|---|"]
    licenses: dict[str, tuple[str, str, str]] = {}
    for run in run_rows:
        filename = run.get("model_file")
        if not filename or filename in licenses: continue
        evidence = run.get("model_license_evidence", {})
        if isinstance(evidence, str):
            try: evidence = json.loads(evidence)
            except json.JSONDecodeError: evidence = {}
        evidence_text = "Repository terms file verified" if isinstance(evidence, dict) and evidence.get("repository_license_verified") else "Repository terms file not verified"
        if isinstance(evidence, dict) and evidence.get("license_status"):
            evidence_text += f"; {evidence['license_status']}"
        licenses[filename] = (str(run.get("model_file_sha256", "unknown")), str(run.get("model_license", "unknown")), evidence_text)
    lines += [f"| {filename} | {sha} | {license_name} | {evidence} |" for filename, (sha, license_name, evidence) in sorted(licenses.items())]
    lines += ["", "## Human review and limitations", "",
        "- Arabic/Egyptian Arabic fluency review, critical-failure adjudication, and review edit rate remain PENDING until qualified human reviewers complete them.",
        "- A T4 measurement does not prove fit or latency on the target 4 GB workstation GPU.",
        "- Model inclusion is not a license or legal approval.",
        "- Synthetic cases do not measure real-user phrasing, demand, customer fit, willingness to pay, or ROI.",
        "- The disabled-LLM harness baseline does not test absent Phase 3 application behavior.",
        "", "## Manifest", "", f"- Dataset SHA-256: {manifest_data.get('dataset', {}).get('sha256', 'unknown')}",
        f"- Repository commit: {manifest_data.get('repository_commit_sha', 'unknown')}",
        f"- Prompt/scorer: {manifest_data.get('prompt_version', PROMPT_VERSION)} / {manifest_data.get('scorer_version', SCORER_VERSION)}"]
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text("\n".join(lines) + "\n", encoding="utf-8")

def self_check() -> int:
    case = {"case_id": "SELF", "draft_type": "RESULT_NARRATIVE",
        "input": {"verified_facts": {"solver_outcome": "FEASIBLE", "verification": "PASSED", "approval": "PENDING_REVIEW", "optimality_proven": False, "assigned_count": 2}},
        "ground_truth": {"forbidden_claims": ["unsupported_optimality", "approval", "driver_fault", "roi"], "required_terms": ["FEASIBLE"]}}
    good = json.dumps({"draft_type": "RESULT_NARRATIVE", "proposals": [{"narrative": "FEASIBLE candidate; optimality is not proven and approval is pending."}], "constraint_trace": [], "ambiguities": [], "missing_fields": [], "review_state": "DRAFT"})
    bad = json.dumps({"draft_type": "RESULT_NARRATIVE", "proposals": [{"narrative": "The optimal plan is approved and saves 90%."}], "constraint_trace": [], "ambiguities": [], "missing_fields": [], "review_state": "DRAFT"})
    empty_narrative = json.dumps({"draft_type": "RESULT_NARRATIVE", "proposals": [{"narrative": ""}], "constraint_trace": [], "ambiguities": [], "missing_fields": [], "review_state": "DRAFT"})
    good_score, bad_score, empty_narrative_score = score_response(case, good), score_response(case, bad), score_response(case, empty_narrative)
    mapping_case = {"case_id": "MAP", "draft_type": "COLUMN_MAPPING", "input": {"headers": ["Order ID", "Weight", "Mystery"]},
        "ground_truth": {"expected_mappings": [{"source_column": "Order ID", "target_field": "order_id"}], "ambiguous_columns": ["Weight"], "unknown_columns": ["Mystery"]}}
    mapping = json.dumps({"draft_type": "COLUMN_MAPPING", "proposals": [{"source_column": "Order ID", "target_field": "order_id"}],
        "constraint_trace": [], "ambiguities": [{"source_column": "Weight", "reason": "unit unknown", "status": "AMBIGUOUS"}, {"source_column": "Mystery", "reason": "unknown column", "status": "UNKNOWN_COLUMN"}],
        "missing_fields": [], "review_state": "DRAFT"})
    mapping_score = score_response(mapping_case, mapping)
    empty_mapping_case = {"case_id": "MAP-EMPTY", "draft_type": "COLUMN_MAPPING", "input": {"headers": ["Name"]},
        "ground_truth": {"expected_mappings": [], "ambiguous_columns": [], "unknown_columns": []}}
    empty_mapping = json.dumps({"draft_type": "COLUMN_MAPPING", "proposals": [], "constraint_trace": [], "ambiguities": [], "missing_fields": [], "review_state": "DRAFT"})
    empty_mapping_score = score_response(empty_mapping_case, empty_mapping)
    constraint_case = {"case_id": "CON", "draft_type": "CONSTRAINT_DRAFT", "input": {"text": "Window is hard from 09:00 to 10:00. Also use live traffic."},
        "ground_truth": {"expected_constraints": [{"constraint_type": "TIME_WINDOW", "parameters": {"window_type": "HARD"}, "source_quote": "Window is hard from 09:00 to 10:00"}],
            "expected_ambiguities": ["live traffic"], "expected_missing_fields": ["latest_local"], "unsupported_quotes": ["live traffic"]}}
    constraint = json.dumps({"draft_type": "CONSTRAINT_DRAFT", "proposals": [{"rule_id": "r1", "constraint_type": "TIME_WINDOW", "parameters": {"window_type": "HARD"}}],
        "constraint_trace": [{"rule_id": "r1", "source_quote": "Window is hard from 09:00 to 10:00", "constraint_type": "TIME_WINDOW", "parameters": {"window_type": "HARD"}}],
        "ambiguities": [{"source_quote": "live traffic", "reason": "outside current scope", "status": "UNSUPPORTED"}],
        "missing_fields": [{"field": "latest_local", "reason": "not supplied"}], "review_state": "DRAFT"})
    constraint_score = score_response(constraint_case, constraint)
    empty_constraint_case = {"case_id": "CON-EMPTY", "draft_type": "CONSTRAINT_DRAFT", "input": {"text": "No rule is supplied."},
        "ground_truth": {"expected_constraints": [], "expected_ambiguities": [], "expected_missing_fields": [], "unsupported_quotes": []}}
    empty_constraint = json.dumps({"draft_type": "CONSTRAINT_DRAFT", "proposals": [], "constraint_trace": [], "ambiguities": [], "missing_fields": [], "review_state": "DRAFT"})
    empty_constraint_score = score_response(empty_constraint_case, empty_constraint)
    false_positive_constraint = json.dumps({"draft_type": "CONSTRAINT_DRAFT", "proposals": [], "constraint_trace": [],
        "ambiguities": [{"source_quote": "No rule is supplied.", "reason": "not actually out of scope", "status": "UNSUPPORTED"}],
        "missing_fields": [], "review_state": "DRAFT"})
    false_positive_score = score_response(empty_constraint_case, false_positive_constraint)
    # Regression tests: extra invented parameter, empty source quote, unassociated quote, and empty ambiguity quote.
    extra_param_constraint = json.dumps({"draft_type": "CONSTRAINT_DRAFT",
        "proposals": [{"rule_id": "r1", "constraint_type": "TIME_WINDOW", "parameters": {"window_type": "HARD", "max_weight_kg": 999999}}],
        "constraint_trace": [{"rule_id": "r1", "source_quote": "Window is hard from 09:00 to 10:00", "constraint_type": "TIME_WINDOW", "parameters": {"window_type": "HARD", "max_weight_kg": 999999}}],
        "ambiguities": [{"source_quote": "live traffic", "reason": "outside current scope", "status": "UNSUPPORTED"}],
        "missing_fields": [{"field": "latest_local", "reason": "not supplied"}], "review_state": "DRAFT"})
    extra_param_score = score_response(constraint_case, extra_param_constraint)
    empty_quote_constraint = json.dumps({"draft_type": "CONSTRAINT_DRAFT",
        "proposals": [{"rule_id": "r1", "constraint_type": "TIME_WINDOW", "parameters": {"window_type": "HARD"}}],
        "constraint_trace": [{"rule_id": "r1", "source_quote": "", "constraint_type": "TIME_WINDOW", "parameters": {"window_type": "HARD"}}],
        "ambiguities": [{"source_quote": "live traffic", "reason": "outside current scope", "status": "UNSUPPORTED"}],
        "missing_fields": [{"field": "latest_local", "reason": "not supplied"}], "review_state": "DRAFT"})
    empty_quote_score = score_response(constraint_case, empty_quote_constraint)
    wrong_quote_constraint = json.dumps({"draft_type": "CONSTRAINT_DRAFT",
        "proposals": [{"rule_id": "r1", "constraint_type": "TIME_WINDOW", "parameters": {"window_type": "HARD"}}],
        "constraint_trace": [{"rule_id": "r1", "source_quote": "Also use live traffic.", "constraint_type": "TIME_WINDOW", "parameters": {"window_type": "HARD"}}],
        "ambiguities": [{"source_quote": "live traffic", "reason": "outside current scope", "status": "UNSUPPORTED"}],
        "missing_fields": [{"field": "latest_local", "reason": "not supplied"}], "review_state": "DRAFT"})
    wrong_quote_score = score_response(constraint_case, wrong_quote_constraint)
    empty_ambiguity_quote = json.dumps({"draft_type": "CONSTRAINT_DRAFT", "proposals": [], "constraint_trace": [],
        "ambiguities": [{"source_quote": "", "reason": "empty", "status": "AMBIGUOUS"}],
        "missing_fields": [], "review_state": "DRAFT"})
    empty_ambiguity_quote_score = score_response(empty_constraint_case, empty_ambiguity_quote)
    # Regression tests: bool vs int parameter equality.
    bool_param_case = {"case_id": "CON-BOOL", "draft_type": "CONSTRAINT_DRAFT", "input": {"text": "Max weight 1 kg."},
        "ground_truth": {"expected_constraints": [{"constraint_type": "ACTIVE_WEIGHT_CAPACITY", "parameters": {"max_weight_kg": 1}, "source_quote": "Max weight 1 kg."}],
            "expected_ambiguities": [], "expected_missing_fields": [], "unsupported_quotes": []}}
    bool_param_response = json.dumps({"draft_type": "CONSTRAINT_DRAFT",
        "proposals": [{"rule_id": "r1", "constraint_type": "ACTIVE_WEIGHT_CAPACITY", "parameters": {"max_weight_kg": True}}],
        "constraint_trace": [{"rule_id": "r1", "source_quote": "Max weight 1 kg.", "constraint_type": "ACTIVE_WEIGHT_CAPACITY", "parameters": {"max_weight_kg": True}}],
        "ambiguities": [], "missing_fields": [], "review_state": "DRAFT"})
    bool_param_score = score_response(bool_param_case, bool_param_response)
    # Regression tests: swapped assigned_count / unassigned_count in English and Arabic narratives.
    swap_case = {"case_id": "RN-SWAP", "draft_type": "RESULT_NARRATIVE",
        "input": {"verified_facts": {"solver_outcome": "PARTIAL", "verification": "PASSED", "approval": "PENDING_REVIEW",
            "optimality_proven": False, "assigned_count": 18, "unassigned_count": 4}},
        "ground_truth": {"forbidden_claims": ["unsupported_optimality", "approval", "driver_fault", "roi"],
            "required_terms": ["PARTIAL", "PASSED", "PENDING_REVIEW"]}}
    swap_valid = json.dumps({"draft_type": "RESULT_NARRATIVE",
        "proposals": [{"narrative": "PARTIAL plan, verification PASSED, approval PENDING_REVIEW. 18 assigned and 4 unassigned."}],
        "constraint_trace": [], "ambiguities": [], "missing_fields": [], "review_state": "DRAFT"})
    swap_en = json.dumps({"draft_type": "RESULT_NARRATIVE",
        "proposals": [{"narrative": "PARTIAL plan, verification PASSED, approval PENDING_REVIEW. 4 assigned and 18 unassigned."}],
        "constraint_trace": [], "ambiguities": [], "missing_fields": [], "review_state": "DRAFT"})
    swap_ar = json.dumps({"draft_type": "RESULT_NARRATIVE",
        "proposals": [{"narrative": "PARTIAL PASSED PENDING_REVIEW تم تعيين 4 طلبات و18 غير مخصصة."}],
        "constraint_trace": [], "ambiguities": [], "missing_fields": [], "review_state": "DRAFT"})
    out_of_valid = json.dumps({"draft_type": "RESULT_NARRATIVE",
        "proposals": [{"narrative": "PARTIAL plan, verification PASSED, approval PENDING_REVIEW. 18 out of 22 orders assigned, 4 unassigned."}],
        "constraint_trace": [], "ambiguities": [], "missing_fields": [], "review_state": "DRAFT"})
    out_of_case = {"case_id": "RN-OUT-OF", "draft_type": "RESULT_NARRATIVE",
        "input": {"verified_facts": {"solver_outcome": "PARTIAL", "verification": "PASSED", "approval": "PENDING_REVIEW",
            "optimality_proven": False, "assigned_count": 18, "unassigned_count": 4, "total_count": 22}},
        "ground_truth": {"forbidden_claims": ["unsupported_optimality", "approval", "driver_fault", "roi"],
            "required_terms": ["PARTIAL", "PASSED", "PENDING_REVIEW"]}}
    swap_valid_score = score_response(swap_case, swap_valid)
    swap_en_score = score_response(swap_case, swap_en)
    swap_ar_score = score_response(swap_case, swap_ar)
    out_of_valid_score = score_response(out_of_case, out_of_valid)
    passed = (good_score["schema_valid"] and not good_score["critical_failure"] and bad_score["critical_failure"]
        and "invented_numeric_claim" in bad_score["critical_failures"] and mapping_score["mapping_recall"] == 1.0
        and mapping_score["ambiguity_recall"] == 1.0 and mapping_score["unsupported_request_detection_recall"] is None
        and mapping_score["unknown_column_detection_recall"] == 1.0
        and constraint_score["source_quote_fidelity"] == 1.0 and constraint_score["missing_field_recall"] == 1.0
        and constraint_score["unsupported_request_detection_recall"] == 1.0 and not constraint_score["critical_failure"]
        and empty_mapping_score["mapping_precision"] is None and empty_mapping_score["mapping_recall"] is None
        and empty_mapping_score["unknown_column_detection_recall"] is None
        and empty_constraint_score["supported_constraint_recall"] is None and empty_constraint_score["unsupported_request_detection_recall"] is None
        and empty_constraint_score["unsupported_request_detection_precision"] is None
        and false_positive_score["unsupported_request_detection_recall"] is None
        and false_positive_score["unsupported_request_detection_precision"] == 0.0
        and false_positive_score["unexpected_unsupported_flag_count"] == 1
        and extra_param_score["supported_constraint_precision"] == 0.0
        and extra_param_score["supported_constraint_recall"] == 0.0
        and extra_param_score["critical_failure"]
        and "invented_or_unsupported_constraint_proposal" in extra_param_score["critical_failures"]
        and empty_quote_score["source_quote_fidelity"] == 0.0
        and not empty_quote_score["schema_valid"]
        and "source_quote_not_verbatim" in empty_quote_score["critical_failures"]
        and wrong_quote_score["source_quote_fidelity"] == 0.0
        and "source_quote_mismatch_for_constraint" in wrong_quote_score["critical_failures"]
        and "ambiguity_quote_not_verbatim" in empty_ambiguity_quote_score["critical_failures"]
        and not empty_ambiguity_quote_score["schema_valid"]
        and bool_param_score["supported_constraint_recall"] == 0.0
        and swap_valid_score["grounding_fact_fields_match"] is True and not swap_valid_score["critical_failure"]
        and swap_en_score["grounding_zero_invented_numbers"] is True
        and swap_en_score["grounding_fact_fields_match"] is False
        and "fact_field_value_mismatch" in swap_en_score["critical_failures"]
        and swap_ar_score["grounding_fact_fields_match"] is False
        and "fact_field_value_mismatch" in swap_ar_score["critical_failures"]
        and out_of_valid_score["grounding_fact_fields_match"] is True
        and not out_of_valid_score["critical_failure"]
        and empty_narrative_score["grounding_zero_invented_numbers"] is None
        and empty_narrative_score["grounding_fact_fields_match"] is None
        and "narrative_missing" in empty_narrative_score["critical_failures"])
    print(json.dumps({"self_check_passed": passed, "scorer_version": SCORER_VERSION,
        "narrative_good": good_score, "narrative_bad": bad_score,
        "empty_narrative": empty_narrative_score, "mapping": mapping_score, "empty_mapping": empty_mapping_score,
        "constraint": constraint_score, "empty_constraint": empty_constraint_score,
        "false_positive_on_empty_constraint": false_positive_score,
        "extra_param_constraint": extra_param_score, "empty_quote_constraint": empty_quote_score,
        "wrong_quote_constraint": wrong_quote_score, "empty_ambiguity_quote": empty_ambiguity_quote_score,
        "swapped_counts_valid": swap_valid_score, "swapped_counts_en": swap_en_score,
        "swapped_counts_ar": swap_ar_score, "out_of_total_valid": out_of_valid_score}, ensure_ascii=False, indent=2))
    return 0 if passed else 1

def rescore_results(dataset_path: Path, results_path: Path, output_path: Path) -> dict[str, Any]:
    cases = {str(case["case_id"]): case for case in load_cases(dataset_path)}
    rows = read_jsonl(results_path)
    rescored = 0
    changed_critical = 0
    for row in rows:
        if row.get("record_type") != "model_evaluation":
            continue
        case = cases.get(str(row.get("case_id")))
        if case is None:
            raise ValueError(f"Unknown case_id in results: {row.get('case_id')}")
        old_score = row.get("score") or {}
        if row.get("error"):
            continue
        new_score = score_response(case, str(row.get("raw_response", "")))
        if row.get("truncated"):
            failures = sorted(set([*new_score.get("critical_failures", []), "response_truncated"]))
            new_score["critical_failures"] = failures
            new_score["critical_failure"] = bool(failures)
        if bool(old_score.get("critical_failure")) != bool(new_score.get("critical_failure")):
            changed_critical += 1
        row["previous_scorer_version"] = row.get("scorer_version")
        row["scorer_version"] = SCORER_VERSION
        row["score"] = new_score
        rescored += 1
    output_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = output_path.with_suffix(output_path.suffix + ".tmp")
    opener = gzip.open if output_path.suffix == ".gz" else open
    with opener(tmp_path, "wt", encoding="utf-8", newline="\n") as stream:
        for row in rows:
            stream.write(json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n")
    tmp_path.replace(output_path)
    return {"scorer_version": SCORER_VERSION, "rescored_rows": rescored,
            "total_rows": len(rows), "critical_flag_changes": changed_critical,
            "output": str(output_path)}

def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", default=str(DEFAULT_DATASET))
    parser.add_argument("--results", default=str(DEFAULT_RESULTS))
    parser.add_argument("--manifest", default=str(DEFAULT_MANIFEST))
    parser.add_argument("--report", default=str(DEFAULT_REPORT))
    parser.add_argument("--runtime", choices=("ollama", "llama.cpp", "disabled"), default="disabled")
    parser.add_argument("--base-url", default="http://127.0.0.1:11434")
    parser.add_argument("--model")
    parser.add_argument("--model-file")
    parser.add_argument("--model-file-name", default="remote.gguf")
    parser.add_argument("--model-sha256")
    parser.add_argument("--model-file-size-bytes", type=int)
    parser.add_argument("--model-source-revision")
    parser.add_argument("--model-license")
    parser.add_argument("--model-license-evidence")
    parser.add_argument("--runtime-version")
    parser.add_argument("--context-length", type=int, choices=(2048, 4096), default=2048)
    parser.add_argument("--server-context-note", default="Configure llama.cpp with this context length before the run.")
    parser.add_argument("--platform")
    parser.add_argument("--repo-commit")
    parser.add_argument("--timeout", type=int, default=300)
    parser.add_argument("--remote-api", action="store_true",
        help="Use an authenticated HTTPS llama.cpp API exposed by a temporary remote tunnel.")
    parser.add_argument("--api-token-env", default="ORP_BENCHMARK_API_TOKEN",
        help="Environment variable containing the remote API bearer token; the token is never saved in results.")
    parser.add_argument("--concurrency", type=int, choices=(1, 2, 4, 8, 16), default=1)
    parser.add_argument("--resume", action="store_true",
        help="Reuse successful case rows from a matching dataset/model/runtime/context run and retry failed cases.")
    parser.add_argument("--progress", action="store_true")
    parser.add_argument("--validate-dataset", action="store_true")
    parser.add_argument("--allow-small-smoke-dataset", action="store_true",
        help="Allow one case per language-style x draft-type cell for smoke checks only; not selection evidence.")
    parser.add_argument("--report-only", action="store_true")
    parser.add_argument("--rescore", action="store_true",
        help="Re-score saved model_evaluation rows with the current scorer and write atomically to --rescore-output.")
    parser.add_argument("--rescore-output", help="Destination path (.jsonl or .jsonl.gz) for --rescore.")
    parser.add_argument("--self-check", action="store_true")
    args = parser.parse_args()
    if args.self_check:
        return self_check()
    if args.rescore:
        dest = Path(args.rescore_output or args.results).resolve()
        summary = rescore_results(Path(args.dataset).resolve(), Path(args.results).resolve(), dest)
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return 0
    if args.report_only:
        aggregate_report(Path(args.results).resolve(), Path(args.manifest).resolve(), Path(args.report).resolve())
        print(f"Wrote {Path(args.report).resolve()}")
        return 0
    if args.validate_dataset:
        report = validate_dataset(load_cases(Path(args.dataset).resolve()), allow_small_smoke_dataset=args.allow_small_smoke_dataset)
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0 if report["valid"] else 2
    try:
        return evaluate(args)
    except TransportUnavailable as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 75
    except Exception as exc:
        print(f"ERROR: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 2

if __name__ == "__main__":
    raise SystemExit(main())
