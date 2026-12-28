#!/usr/bin/env python3
"""Run the local ORP scorer against the authenticated Kaggle model API."""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from remote_transport import TransportUnavailable, retry_transport
from typing import Any

HERE = Path(__file__).resolve().parent
DEFAULT_DATASET = HERE / "eval-cases-heldout-r4.jsonl"
DEFAULT_OUTPUT = HERE / "results" / "local-run"
TOKEN_ENV_DEFAULT = "ORP_BENCHMARK_API_TOKEN"


def api_request(base_url: str, route: str, token: str, payload: dict[str, Any] | None = None,
        timeout: int = 60) -> dict[str, Any]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
    if data is not None:
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(base_url.rstrip("/") + route, data=data, headers=headers,
        method="POST" if data is not None else "GET")
    try:
        def fetch():
            with urllib.request.urlopen(request, timeout=timeout) as response:
                return json.loads(response.read().decode("utf-8"))
        result = retry_transport(fetch, route)
    except urllib.error.HTTPError as exc:
        detail = exc.read(2000).decode("utf-8", errors="replace")
        raise RuntimeError(f"Remote API returned HTTP {exc.code} for {route}: {detail}") from exc
    if not isinstance(result, dict):
        raise ValueError(f"Remote API returned a non-object response for {route}")
    return result


def local_commit() -> str:
    result = subprocess.run(["git", "-c", f"safe.directory={HERE.parents[1].as_posix()}", "rev-parse", "HEAD"],
        cwd=HERE.parents[1], capture_output=True, text=True, timeout=5, check=False)
    return result.stdout.strip() if result.returncode == 0 else "unknown"


def write_manifest_remote_info(manifest_path: Path, model_label: str,
        model_load: dict[str, Any], session_id: str) -> None:
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    current = model_load.get("current_model") or {}
    run_info = next((run for run in reversed(manifest.get("runs", []))
        if run.get("model_tag_or_alias") == model_label and run.get("status") in {"RUNNING", "COMPLETED", "COMPLETED_WITH_ERRORS", "INCOMPLETE"}), None)
    if run_info is not None:
        run_info["remote_server"] = {
            "transport": "ngrok HTTPS authenticated tunnel",
            "session_id": session_id,
            "gpu_inventory": model_load.get("gpu_inventory"),
            "llama_cpp_commit": model_load.get("llama_cpp_commit"),
            "model_loaded_utc": model_load.get("loaded_utc"),
            "model_load_seconds": model_load.get("model_load_seconds"),
            "context_length": model_load.get("context_length"),
            "model_file_sha256": current.get("sha256"),
            "gpu_ids": model_load.get("gpu_ids"), "slots_per_gpu": model_load.get("slots_per_gpu"),
            "max_concurrent_requests": model_load.get("max_concurrent_requests"),
        }
    manifest.setdefault("remote_api_sessions", []).append({
        "session_id": session_id,
        "model": model_label,
        "model_load_seconds": model_load.get("model_load_seconds"),
        "gpu_inventory": model_load.get("gpu_inventory"),
        "llama_cpp_commit": model_load.get("llama_cpp_commit"),
        "gpu_ids": model_load.get("gpu_ids"), "slots_per_gpu": model_load.get("slots_per_gpu"),
        "recorded_utc_epoch": int(time.time()),
    })
    manifest["last_updated_utc"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    temporary = manifest_path.with_suffix(manifest_path.suffix + ".tmp")
    temporary.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(manifest_path)


def run_model(args: argparse.Namespace, model: dict[str, Any], token: str,
        session_id: str) -> tuple[str, dict[str, Any]]:
    label = str(model.get("label", ""))
    if not label:
        raise ValueError("Model catalog entry has no label")
    print(f"Loading {label} on Kaggle GPU...", flush=True)
    loaded = api_request(args.base_url, "/__orp__/load-model", token,
        {"model": label}, timeout=args.model_load_timeout)
    current = loaded.get("current_model") or {}
    if current.get("label") != label:
        raise RuntimeError(f"Kaggle confirmed the wrong model: expected {label}, got {current.get('label')}")
    if loaded.get("context_length") != args.context_length:
        raise RuntimeError(f"Context mismatch: Kaggle server uses {loaded.get('context_length')}, client requested {args.context_length}")
    if int(loaded.get("max_concurrent_requests") or 0) < args.concurrency or not all(loaded.get("workers_alive") or [False]):
        raise RuntimeError("GPU workers are unavailable or do not support requested concurrency")
    runtime_version = str(loaded.get("llama_cpp_commit") or "")
    if not runtime_version:
        raise RuntimeError("The Kaggle API did not return the llama.cpp commit")
    license_evidence = {key: current.get(key) for key in (
        "license_source", "license_status", "model_card_license", "license_repository_file",
        "license_repository_file_sha256", "repository_license_verified", "integrity_evidence",
        "upstream_file_sha256") if current.get(key) is not None}
    output = args.output_dir
    manifest_path = output / "eval-manifest.json"
    if manifest_path.is_file():
        prior = json.loads(manifest_path.read_text(encoding="utf-8"))
        previous = [r for r in prior.get("runs", []) if r.get("model_tag_or_alias") == label
                    and r.get("context_length") == args.context_length]
        if previous and previous[-1].get("model_source_revision") != current.get("resolved_revision"):
            raise ValueError(f"Resolved revision changed for {label}; refusing to mix model versions.")
    output.mkdir(parents=True, exist_ok=True)
    command = [sys.executable, str(HERE / "run-eval.py"),
        "--runtime", "llama.cpp", "--base-url", args.base_url,
        "--model", label, "--model-file-name", str(current.get("filename") or "remote.gguf"),
        "--model-sha256", str(current.get("sha256") or ""),
        "--model-source-revision", str(current.get("resolved_revision") or ""),
        "--model-license", str(current.get("license_display") or "unknown"),
        "--model-license-evidence", json.dumps(license_evidence, ensure_ascii=False, sort_keys=True),
        "--runtime-version", runtime_version, "--context-length", str(args.context_length),
        "--dataset", str(args.dataset), "--results", str(output / "eval-results.jsonl"),
        "--manifest", str(output / "eval-manifest.json"), "--report", str(output / "llm-report.md"),
        "--platform", "Kaggle T4 via authenticated HTTPS tunnel", "--repo-commit", local_commit(),
        "--timeout", str(args.request_timeout), "--remote-api", "--api-token-env", args.token_env,
        "--progress", "--concurrency", str(args.concurrency)]
    file_size = current.get("file_size_bytes")
    if isinstance(file_size, int):
        command += ["--model-file-size-bytes", str(file_size)]
    if args.smoke:
        command.append("--allow-small-smoke-dataset")
    if not args.no_resume:
        command.append("--resume")
    result = subprocess.run(command, cwd=HERE, check=False)
    if result.returncode not in (0, 75):
        raise RuntimeError(f"Local evaluator failed for {label} with exit code {result.returncode}")
    manifest_path = output / "eval-manifest.json"
    if result.returncode == 75:
        if manifest_path.is_file():
            saved = json.loads(manifest_path.read_text(encoding="utf-8"))
            if any(r.get("model_tag_or_alias") == label for r in saved.get("runs", [])):
                write_manifest_remote_info(manifest_path, label, loaded, session_id)
        raise TransportUnavailable(f"Connection interrupted while evaluating {label}. Saved rows can be resumed.")
    write_manifest_remote_info(manifest_path, label, loaded, session_id)
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    model_runs = [run for run in manifest.get("runs", []) if run.get("model_tag_or_alias") == label]
    if not model_runs:
        raise RuntimeError(f"No manifest run was written for {label}")
    latest = model_runs[-1]
    print(json.dumps({"model": label, "run_id": latest.get("run_id"),
        "status": latest.get("status"), "completed_case_rows": latest.get("completed_case_rows"),
        "failed_request_rows": latest.get("failed_request_rows"),
        "model_load_seconds": loaded.get("model_load_seconds")}, indent=2), flush=True)
    if result.returncode == 75 or latest.get("transport_aborted"):
        raise TransportUnavailable(f"Connection interrupted while evaluating {label}. Saved rows can be resumed.")
    return str(latest.get("status")), loaded


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", required=True, help="HTTPS base URL printed by the Kaggle notebook.")
    parser.add_argument("--dataset", type=Path, default=DEFAULT_DATASET)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--models", nargs="*", help="Optional model labels; default is every exposed candidate.")
    parser.add_argument("--context-length", type=int, choices=(2048, 4096), default=2048)
    parser.add_argument("--request-timeout", type=int, default=900)
    parser.add_argument("--model-load-timeout", type=int, default=1800)
    parser.add_argument("--token-env", default=TOKEN_ENV_DEFAULT)
    parser.add_argument("--concurrency", type=int, choices=(1, 2, 4, 8, 16), default=8)
    parser.add_argument("--smoke", action="store_true", help="Allow a small pilot dataset; results are not selection evidence.")
    parser.add_argument("--no-resume", action="store_true", help="Run all cases again instead of reusing saved successful rows.")
    args = parser.parse_args()
    # The evaluator runs with HERE as its working directory. Resolve paths
    # against the caller's directory before passing them to that process.
    args.dataset = args.dataset.expanduser().resolve()
    args.output_dir = args.output_dir.expanduser().resolve()
    if not args.base_url.lower().startswith("https://"):
        raise ValueError("The remote Kaggle API must use its HTTPS tunnel URL")
    if not args.dataset.is_file():
        raise FileNotFoundError(args.dataset)
    token = os.environ.get(args.token_env, "").strip()
    if not token:
        raise RuntimeError(f"Set {args.token_env} in the local environment; do not put the token in a command argument or file.")

    catalog_response = api_request(args.base_url, "/__orp__/models", token, timeout=30)
    catalog = catalog_response.get("models")
    if not isinstance(catalog, list) or not catalog:
        raise RuntimeError("Kaggle returned an empty or invalid pinned model catalog")
    by_label = {str(item.get("label")): item for item in catalog if isinstance(item, dict)}
    labels = args.models or list(by_label)
    unknown = [label for label in labels if label not in by_label]
    if unknown:
        raise ValueError(f"Model labels are not exposed by this Kaggle session: {unknown}")
    status = api_request(args.base_url, "/__orp__/status", token, timeout=30)
    if int(status.get("max_concurrent_requests") or 0) < args.concurrency or len(status.get("gpu_ids") or []) < 2:
        raise RuntimeError("R5 dual-GPU API not detected or requested concurrency exceeds capacity")
    print(json.dumps({"gpu_ids": status.get("gpu_ids"), "slots_per_gpu": status.get("slots_per_gpu"), "client_concurrency": args.concurrency}), flush=True)
    session_id = str(status.get("loaded_utc") or f"session-{int(time.time())}")
    failed: list[str] = []
    for label in labels:
        try:
            run_status, _ = run_model(args, by_label[label], token, session_id)
            if run_status != "COMPLETED":
                failed.append(f"{label}: {run_status}")
        except TransportUnavailable as exc:
            failed.append(f"{label}: {exc}")
            print(f"Stopping the batch to preserve progress: {exc}", file=sys.stderr, flush=True)
            break
        except (RuntimeError, ValueError, OSError, subprocess.SubprocessError) as exc:
            failed.append(f"{label}: {type(exc).__name__}: {exc}")
            print(f"Model failed, continuing with remaining models: {label}: {exc}", file=sys.stderr, flush=True)

    manifest = args.output_dir / "eval-manifest.json"
    if manifest.is_file():
        report_command = [sys.executable, str(HERE / "run-eval.py"), "--report-only",
            "--results", str(args.output_dir / "eval-results.jsonl"), "--manifest", str(manifest),
            "--report", str(args.output_dir / "llm-report.md")]
        report_result = subprocess.run(report_command, cwd=HERE, check=False)
        if report_result.returncode:
            raise RuntimeError("Could not generate the local benchmark report")
    print(json.dumps({"dataset": str(args.dataset.resolve()),
        "models_requested": labels, "failed_or_incomplete_models": failed,
        "results": str(args.output_dir / "eval-results.jsonl"),
        "manifest": str(args.output_dir / "eval-manifest.json"),
        "report": str(args.output_dir / "llm-report.md")}, indent=2), flush=True)
    return 1 if failed else 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"ERROR: {type(exc).__name__}: {exc}", file=sys.stderr, flush=True)
        raise SystemExit(1)
