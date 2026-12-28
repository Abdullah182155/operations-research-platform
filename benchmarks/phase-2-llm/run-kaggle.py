#!/usr/bin/env python3
"""Kaggle GPU orchestrator for the ORP Phase 2 synthetic LLM benchmark."""
from __future__ import annotations

import hashlib
import argparse
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request
import zipfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path("/kaggle/working/orp-phase-2-llm")
RESULTS = Path("/kaggle/working/results")
LLAMA_DIR = Path("/kaggle/working/llama.cpp")
LLAMA_REF = "v1.2.0"
KERNEL_INPUT = Path("/kaggle/input/orp-phase-2-llm-benchmark-inputs")
MODEL_DIR = Path("/kaggle/working/models")
DATASETS = [{'name': 'final-heldout', 'filename': 'eval-cases-heldout-r4.jsonl'}]
# Compare all candidates at one context to keep this Kaggle batch under the full-matrix budget.
RUN_PROFILE = "smoke"
RUN_MODE = "serve-api"  # Switch to "benchmark" only for the Kaggle batch matrix.
SERVE_CONTEXT_LENGTH = 2048
SERVE_PROXY_PORT = 8181
SERVE_LLAMA_PORT = 8080
SERVE_MODEL_LABELS: tuple[str, ...] = ()  # Empty means expose the pinned candidate catalog.
API_TOKEN_SECRET_NAME = "ORP_BENCHMARK_API_TOKEN"
NGROK_TOKEN_SECRET_NAME = "NGROK_AUTHTOKEN"
CONTEXT_LENGTHS = (2048, 4096)
INPUT_DATASETS = ['eval-cases-heldout-r4.jsonl']
INPUT_CODE_FILES = ["run-kaggle.py", "run-eval.py", "serve_api.py", "orp_gpu_pool.py", "remote_transport.py", "README.md"]
MODEL_SPECS = [
    {
        "label": "qwen25-1-5b-q4km",
        "repo": "Qwen/Qwen2.5-1.5B-Instruct-GGUF",
        "revision": "91cad51170dc346986eccefdc2dd33a9da36ead9",
        "filename": "qwen2.5-1.5b-instruct-q4_k_m.gguf",
        "expected_sha256": "6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e",
        "license": "apache-2.0",
        "license_display": "Apache-2.0",
        "license_status": "Verify the repository LICENSE at this resolved revision.",
        "ollama_alias": "orp-qwen25-1-5b",
    },
    {
        "label": "qwen3-1-7b-q4km",
        "repo": "ggml-org/Qwen3-1.7B-GGUF",
        "revision": "daeb8e2d528a760970442092f6bf1e55c3b659eb",
        "filename": "Qwen3-1.7B-Q4_K_M.gguf",
        "expected_sha256": "d2387ca2dbfee2ffabce7120d3770dadca0b293052bc2f0e138fdc940d9bc7b5",
        "license": "apache-2.0",
        "license_display": "Apache-2.0",
        "license_status": "Model-card metadata; repository LICENSE was not found in the previous round.",
        "ollama_alias": "orp-qwen3-1-7b",
    },
    {
        "label": "qwen35-2b-q4km",
        "repo": "bartowski/Qwen_Qwen3.5-2B-GGUF",
        "revision": "8de6479d2743924f9dc499e3654d4e51ea0d4b9d",
        "filename": "Qwen_Qwen3.5-2B-Q4_K_M.gguf",
        "expected_sha256": "57a1085840f497d764a7fc5d346922dbde961efb54cc792ea81d694fd846a1d8",
        "license": "apache-2.0",
        "license_display": "Apache-2.0",
        "license_status": "Apache-2.0 model-card metadata at the pinned GGUF revision; repository LICENSE and legal review remain pending.",
        "ollama_alias": "orp-qwen35-2b",
    },
    {
        "label": "granite-33-2b-q4km",
        "repo": "ibm-granite/granite-3.3-2b-instruct-GGUF",
        "revision": "7cdf86ccd1f1bb3491c9b7017b033f2e51367397",
        "filename": "granite-3.3-2b-instruct-Q4_K_M.gguf",
        "expected_sha256": None,
        "license": "apache-2.0",
        "license_display": "Apache-2.0",
        "license_status": "Candidate; verify the model and GGUF terms at this resolved revision.",
        "ollama_alias": "orp-granite33-2b",
    },
    {
        "label": "gemma3-1b-q4km",
        "repo": "ggml-org/gemma-3-1b-it-GGUF",
        "filename": "gemma-3-1b-it-Q4_K_M.gguf",
        "expected_sha256": None,
        "license": "gemma",
        "license_display": "Gemma Terms of Use",
        "license_status": "Custom terms; legal review pending.",
        "ollama_alias": "orp-gemma3-1b",
    },
    {
        "label": "granite42-3b-q4km",
        "repo": "ibm-granite/granite-4.2-3b-GGUF",
        "revision": "c40945d71cd90f249a56985e8155551a9188dc30",
        "filename": "granite-4.2-3b-Q4_K_M.gguf",
        "expected_sha256": None,
        "license": "apache-2.0",
        "license_display": "Apache-2.0",
        "license_status": "Candidate; verify repository evidence at this resolved revision.",
        "ollama_alias": "orp-granite42-3b",
    },
    {
        "label": "granite41-3b-q4km",
        "repo": "ibm-granite/granite-4.1-3b-GGUF",
        "filename": "granite-4.1-3b-Q4_K_M.gguf",
        "expected_sha256": None,
        "license": "apache-2.0",
        "license_display": "Apache-2.0",
        "license_status": "Candidate; verify repository evidence at the resolved revision.",
        "ollama_alias": "orp-granite41-3b",
    },
    {
        "label": "ministral3-3b-q4km",
        "repo": "mistralai/Ministral-3-3B-Instruct-2512-GGUF",
        "filename": "Ministral-3-3B-Instruct-2512-Q4_K_M.gguf",
        "expected_sha256": None,
        "license": "apache-2.0",
        "license_display": "Apache-2.0",
        "license_status": "Candidate; verify repository evidence at the resolved revision.",
        "ollama_alias": "orp-ministral3-3b",
    },
    {
        "label": "nemotron3-nano-4b-q4km-comparison-only",
        "repo": "nvidia/NVIDIA-Nemotron-3-Nano-4B-GGUF",
        "revision": "18d83da545bdfde657afff71123d7ffc8965edfa",
        "filename": "NVIDIA-Nemotron3-Nano-4B-Q4_K_M.gguf",
        "expected_sha256": "be5d9a656a51922f24f1f09a759cebb694e1f5d9728bf0ef9f8c972c5a0b5ef2",
        "license": "nvidia-nemotron-open-model-license",
        "accepted_card_licenses": ("nvidia-nemotron-open-model-license", "other"),
        "license_display": "NVIDIA Nemotron Open Model License",
        "license_marker": "NVIDIA Nemotron Open Model License",
        "license_status": "Hub card metadata may report 'other'; the model page names the NVIDIA Nemotron Open Model License, the repository LICENSE is empty, and legal review remains pending.",
        "selection_scope": "comparison-only: 4B exceeds the 1B-3B target band; official model card lists English as the supported language",
        "ollama_alias": "orp-nemotron3-nano-4b",
    },
]

MODEL_SPECS.extend([{'label': 'qwen35-4b-q4km-comparison-only',
  'repo': 'ggml-org/Qwen3.5-4B-GGUF',
  'revision': '8d43d974efc48399cb58957ad49c8b26bf5a109c',
  'filename': 'Qwen3.5-4B-Q4_K_M.gguf',
  'expected_sha256': '217002fa8008ef4fc6d548353a3aebef055a96e6ff8e0e2c0953ef8254a89c14',
  'license': 'apache-2.0',
  'license_display': 'Apache-2.0',
  'license_status': 'Model-card metadata and repository evidence recorded at download. Legal '
                    'review pending.',
  'selection_scope': 'Comparison only. Measure actual memory before considering local deployment.',
  'ollama_alias': 'orp-qwen35-4b'},
 {'label': 'gemma3-4b-q4km-comparison-only',
  'repo': 'ggml-org/gemma-3-4b-it-GGUF',
  'revision': 'ab31416aceb30cd095cb34cc27eea120940964e4',
  'filename': 'gemma-3-4b-it-Q4_K_M.gguf',
  'expected_sha256': '882e8d2db44dc554fb0ea5077cb7e4bc49e7342a1f0da57901c0802ea21a0863',
  'license': 'gemma',
  'license_display': 'Gemma Terms of Use',
  'license_status': 'Gemma custom terms. Legal review pending.',
  'selection_scope': 'Comparison only. Measure actual memory before considering local deployment.',
  'ollama_alias': 'orp-gemma3-4b'},
 {'label': 'qwen3-8b-q4km-comparison-only',
  'repo': 'Qwen/Qwen3-8B-GGUF',
  'revision': '7c41481f57cb95916b40956ab2f0b139b296d974',
  'filename': 'Qwen3-8B-Q4_K_M.gguf',
  'expected_sha256': 'd98cdcbd03e17ce47681435b5150e34c1417f50b5c0019dd560e4882c5745785',
  'license': 'apache-2.0',
  'license_display': 'Apache-2.0',
  'license_status': 'Model-card metadata and repository evidence recorded at download. Legal '
                    'review pending.',
  'selection_scope': 'Quality reference above the local 4 GB VRAM target.',
  'ollama_alias': 'orp-qwen3-8b'},
 {'label': 'granite33-8b-q4km-comparison-only',
  'repo': 'ibm-granite/granite-3.3-8b-instruct-GGUF',
  'revision': 'e40e9dd739c7be00fa965c16ce167088190ce114',
  'filename': 'granite-3.3-8b-instruct-Q4_K_M.gguf',
  'expected_sha256': '77bcee066a76dcdd10d0d123c87e32c8ec2c74e31b6ffd87ebee49c9ac215dca',
  'license': 'apache-2.0',
  'license_display': 'Apache-2.0',
  'license_status': 'Pinned revision includes IBM model-card Apache-2.0 metadata. Repository '
                    'LICENSE verification and legal review remain pending.',
  'selection_scope': 'Quality reference above the local 4 GB VRAM target.',
  'ollama_alias': 'orp-granite33-8b'}])

def run(command: list[str], *, cwd: Path | None = None, env: dict[str, str] | None = None) -> str:
    printable = " ".join(command)
    print(f"+ {printable}", flush=True)
    try:
        result = subprocess.run(command, cwd=str(cwd) if cwd else None, env=env, check=True, text=True,
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    except subprocess.CalledProcessError as exc:
        if exc.stdout:
            print(f"Command failed (exit {exc.returncode}); captured output follows:\n{exc.stdout[-30000:]}", flush=True)
        raise
    if result.stdout:
        print(result.stdout[-12000:], flush=True)
    return result.stdout

def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()

def find_input() -> Path:
    required = [*INPUT_DATASETS, *INPUT_CODE_FILES, "benchmark-provenance.json"]
    runner_input = Path(__file__).resolve().parent
    if all((runner_input / name).is_file() for name in required):
        return runner_input
    if all((KERNEL_INPUT / name).is_file() for name in required):
        return KERNEL_INPUT
    for runner in Path("/kaggle/input").glob("**/run-eval.py"):
        candidate = runner.parent
        if all((candidate / name).is_file() for name in required):
            return candidate
    raise FileNotFoundError("Kaggle input dataset must contain all evaluation datasets, the versioned runner files, README.md, and benchmark-provenance.json")

def read_jsonl_records(path: Path) -> list[dict[str, object]]:
    records = []
    with path.open("r", encoding="utf-8-sig") as stream:
        for line_number, line in enumerate(stream, 1):
            if line.strip():
                record = json.loads(line)
                if not isinstance(record, dict):
                    raise ValueError(f"JSONL record at {path}:{line_number} must be an object")
                records.append(record)
    return records

def write_stratified_smoke_dataset(source_path: Path, destination_path: Path) -> list[dict[str, object]]:
    cases = read_jsonl_records(source_path)
    strata: dict[tuple[str, str], list[dict[str, object]]] = {}
    for case in cases:
        key = (str(case.get("language_style", "")), str(case.get("draft_type", "")))
        strata.setdefault(key, []).append(case)
    language_styles = sorted({str(case.get("language_style", "")) for case in cases})
    draft_types = sorted({str(case.get("draft_type", "")) for case in cases})
    expected = [(language, draft_type) for language in language_styles for draft_type in draft_types]
    missing = [key for key in expected if not strata.get(key)]
    if missing or len(language_styles) != 4 or len(draft_types) != 3:
        raise ValueError(f"Audit dataset must contain all 4 language styles x 3 draft types; missing={missing}")
    selected = [min(strata[key], key=lambda case: str(case["case_id"])) for key in expected]
    destination_path.parent.mkdir(parents=True, exist_ok=True)
    destination_path.write_text("".join(json.dumps(case, ensure_ascii=False) + "\n" for case in selected), encoding="utf-8")
    print(json.dumps({"smoke_case_count": len(selected), "case_ids": [case["case_id"] for case in selected],
        "strata": [{"language_style": language, "draft_type": draft_type} for language, draft_type in expected]}, ensure_ascii=False), flush=True)
    return selected

def estimate_full_run_seconds(phase_timings: dict[str, float], invocation_timings: list[dict[str, object]],
        selected_datasets: list[dict[str, str]], smoke_case_count: int) -> dict[str, object]:
    full_case_counts = {dataset["name"]: len(read_jsonl_records(ROOT / dataset["filename"])) for dataset in DATASETS}
    total_full_cases = sum(full_case_counts.values())
    case_multiplier = total_full_cases / max(1, smoke_case_count)
    dataset_multiplier = len(DATASETS) / max(1, len(selected_datasets))
    request_seconds = sum(float(item.get("request_seconds", 0.0)) for item in invocation_timings)
    warmup_and_startup_seconds = sum(float(item.get("warmup_and_startup_seconds", 0.0)) for item in invocation_timings)
    setup_seconds = sum(float(phase_timings.get(key, 0.0)) for key in (
        "prerequisites", "llama_cpp_build", "model_download", "ollama_install_and_import"))
    baseline_seconds = float(phase_timings.get("disabled_baseline", 0.0))
    report_seconds = float(phase_timings.get("report_generation", 0.0)) * dataset_multiplier
    estimated_seconds = (setup_seconds + baseline_seconds * case_multiplier
        + request_seconds * case_multiplier + warmup_and_startup_seconds * dataset_multiplier + report_seconds)
    variable_seconds = max(0.0, estimated_seconds - setup_seconds)
    return {
        "estimate_kind": "measured smoke extrapolation; not a queue or session guarantee",
        "smoke_case_count": smoke_case_count,
        "full_dataset_case_counts": full_case_counts,
        "full_case_count": total_full_cases,
        "case_multiplier": case_multiplier,
        "dataset_multiplier_for_per_run_startup": dataset_multiplier,
        "configurations_per_dataset": len(MODEL_SPECS) * 2,
        "measured_setup_seconds": setup_seconds,
        "measured_smoke_request_seconds": request_seconds,
        "measured_smoke_warmup_and_startup_seconds": warmup_and_startup_seconds,
        "measured_smoke_disabled_baseline_seconds": baseline_seconds,
        "estimated_full_wide_2048_seconds": estimated_seconds,
        "estimated_full_wide_2048_range_seconds": {
            "low": setup_seconds + variable_seconds * 0.75,
            "high": setup_seconds + variable_seconds * 1.5,
        },
        "range_note": "Range applies a 0.75x-1.5x multiplier to measured variable work to cover output-length and throughput differences. Kaggle queue delays and session interruptions are not included.",
    }

def wait_http(url: str, timeout: int = 180) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=3):
                return
        except Exception:
            time.sleep(1)
    raise TimeoutError(f"Service did not become healthy at {url}")

def install_prerequisites() -> None:
    run(["bash", "-lc", "apt-get update -y && DEBIAN_FRONTEND=noninteractive apt-get install -y git cmake build-essential libcurl4-openssl-dev cuda-driver-dev-13-0 zstd"])
    run(["bash", "-lc", "dpkg -L cuda-driver-dev-13-0 | grep -E '/libcuda\\.so' || true; ldconfig -p | grep -E 'libcuda\\.so' || true"])
    run([sys.executable, "-m", "pip", "install", "--quiet", "huggingface_hub", "psutil"])

def download_models(model_specs: list[dict[str, object]]) -> list[dict[str, object]]:
    from huggingface_hub import HfApi, hf_hub_download
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    api = HfApi()
    resolved = []
    for spec in model_specs:
        requested_revision = spec.get("revision", "main")
        info = api.model_info(spec["repo"], revision=requested_revision, files_metadata=True)
        revision = info.sha
        card_data = getattr(info, "card_data", None)
        card_license = None
        if card_data is not None:
            try:
                card_license = card_data.get("license")
            except Exception:
                card_license = getattr(card_data, "license", None)
        siblings = getattr(info, "siblings", []) or []
        license_names = [getattr(item, "rfilename", "") for item in siblings]
        license_name = next((name for name in license_names if Path(name).name.casefold() in {"license", "license.txt", "license.md", "terms", "terms.txt", "terms.md"}), None)
        readme_name = next((name for name in license_names if Path(name).name.casefold() in {"readme.md", "model_card.md"}), None)
        card_license_source = "Hugging Face model-card metadata"
        # Some repositories publish the license only in README front matter. HfApi can
        # return card_data=None for those files even though the pinned revision has it.
        if not card_license and readme_name:
            readme_path = Path(hf_hub_download(
                repo_id=spec["repo"], filename=readme_name, revision=revision,
                local_dir=str(MODEL_DIR)))
            readme_text = readme_path.read_text(encoding="utf-8", errors="replace")
            front_matter = readme_text.split("---", 2)
            if len(front_matter) >= 3 and front_matter[0].strip() == "":
                for line in front_matter[1].splitlines():
                    key, separator, value = line.partition(":")
                    if separator and key.strip().casefold() == "license":
                        card_license = value.split("#", 1)[0].strip().strip("'\"") or None
                        if card_license:
                            card_license_source = "Hugging Face README model-card metadata at resolved revision"
                        break
        accepted_card_licenses = {str(value).casefold() for value in spec.get("accepted_card_licenses", (spec["license"],))}
        if card_license and str(card_license).casefold() not in accepted_card_licenses:
            raise RuntimeError(f"Unexpected model-card license for {spec['repo']}: {card_license!r}")
        file_info = next((item for item in siblings if getattr(item, "rfilename", None) == spec["filename"]), None)
        lfs_info = getattr(file_info, "lfs", None) if file_info is not None else None
        upstream_sha = (lfs_info.get("sha256") if isinstance(lfs_info, dict) else getattr(lfs_info, "sha256", None)) if lfs_info is not None else None
        upstream_size = getattr(file_info, "size", None) if file_info is not None else None
        license_record: dict[str, object] = {
            "license_source": card_license_source,
            "model_card_license": card_license,
            "license_status": spec["license_status"],
            "license_repository_file": license_name,
            "repository_license_verified": False,
        }
        if license_name:
            license_path = Path(hf_hub_download(repo_id=spec["repo"], filename=license_name, revision=revision, local_dir=str(MODEL_DIR)))
            license_text = license_path.read_text(encoding="utf-8", errors="replace")
            if spec["license"] == "apache-2.0":
                matches_expected = "apache license" in license_text[:4096].casefold() and "version 2.0" in license_text[:4096].casefold()
            elif spec.get("license_marker"):
                matches_expected = str(spec["license_marker"]).casefold() in license_text.casefold()
            else:
                matches_expected = bool(license_text.strip())
            license_record.update({
                "license_source": "Hugging Face repository terms file at resolved revision" if matches_expected else card_license_source,
                "license_repository_file_sha256": sha256_file(license_path),
                "repository_license_verified": matches_expected,
            })
            if license_text.strip() and not matches_expected:
                raise RuntimeError(f"Repository terms do not match expected license for {spec['repo']}: {license_name}")
        if not card_license and not license_record["repository_license_verified"]:
            raise RuntimeError(f"No usable license evidence at resolved revision for {spec['repo']}")
        path = Path(hf_hub_download(repo_id=spec["repo"], filename=spec["filename"], revision=revision, local_dir=str(MODEL_DIR)))
        measured_sha = sha256_file(path)
        expected_sha = spec.get("expected_sha256") or upstream_sha
        if expected_sha and measured_sha != expected_sha:
            raise RuntimeError(f"GGUF integrity mismatch for {spec['filename']}: expected {expected_sha}, got {measured_sha}")
        if upstream_size and path.stat().st_size != upstream_size:
            raise RuntimeError(f"GGUF size mismatch for {spec['filename']}: expected {upstream_size}, got {path.stat().st_size}")
        record = {
            **spec,
            "resolved_revision": revision,
            "requested_revision": requested_revision,
            "resolved_license": card_license or spec["license"],
            "upstream_file_sha256": upstream_sha,
            "integrity_evidence": "pinned expected SHA-256" if spec.get("expected_sha256") else "Hugging Face file metadata SHA-256" if upstream_sha else "download measured; upstream SHA-256 unavailable",
            **license_record,
            "file_path": str(path),
            "file_size_bytes": path.stat().st_size,
            "sha256": measured_sha,
        }
        resolved.append(record)
        print(json.dumps({key: value for key, value in record.items() if key != "file_path"}, indent=2), flush=True)
    return resolved

def install_ollama() -> subprocess.Popen[str]:
    run(["bash", "-lc", "curl -fsSL https://ollama.com/install.sh | sh"])
    run(["ollama", "--version"])
    log = Path("/kaggle/working/ollama.log").open("w", encoding="utf-8")
    process = subprocess.Popen(["ollama", "serve"], stdout=log, stderr=subprocess.STDOUT, text=True, start_new_session=True)
    wait_http("http://127.0.0.1:11434/api/version")
    return process

def ollama_import_models(models: list[dict[str, object]]) -> None:
    for spec in models:
        modelfile = ROOT / f"Modelfile-{spec['label']}"
        modelfile.write_text(f"FROM {spec['file_path']}\n", encoding="utf-8")
        run(["ollama", "create", str(spec["ollama_alias"]), "-f", str(modelfile)])

def dataset_paths(dataset: dict[str, str]) -> tuple[Path, Path, Path, Path]:
    output_dir = RESULTS / dataset["name"]
    return ROOT / dataset["filename"], output_dir / "eval-results.jsonl", output_dir / "eval-manifest.json", output_dir / "llm-report.md"

def invoke_runner(runtime: str, spec: dict[str, object], context: int, source_commit: str,
        dataset: dict[str, str], llama_commit: str | None = None) -> dict[str, object]:
    runner = ROOT / "run-eval.py"
    dataset_path, result_path, manifest_path, _ = dataset_paths(dataset)
    command = [
        sys.executable, str(runner), "--runtime", runtime,
        "--base-url", "http://127.0.0.1:11434" if runtime == "ollama" else "http://127.0.0.1:8080",
        "--model", str(spec["ollama_alias"] if runtime == "ollama" else "orp-model"),
        "--model-file", str(spec["file_path"]),
        "--model-source-revision", str(spec["resolved_revision"]),
        "--model-license", str(spec["license_display"]),
        "--model-license-evidence", json.dumps({key: spec[key] for key in (
            "license_source", "license_status", "model_card_license", "license_repository_file",
            "license_repository_file_sha256", "repository_license_verified", "integrity_evidence", "upstream_file_sha256"
        ) if key in spec}, sort_keys=True),
        "--dataset", str(dataset_path),
        "--platform", "Kaggle",
        "--repo-commit", source_commit,
        "--context-length", str(context),
        "--results", str(result_path),
        "--manifest", str(manifest_path),
        "--progress",
    ]
    if llama_commit:
        command += ["--runtime-version", llama_commit]
    if RUN_PROFILE == "smoke":
        command.append("--allow-small-smoke-dataset")
    started = time.perf_counter()
    run(command, cwd=ROOT)
    elapsed_seconds = time.perf_counter() - started
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    run_info = next((item for item in reversed(manifest.get("runs", []))
        if item.get("runtime") == runtime and item.get("model_source_revision") == spec["resolved_revision"]
        and item.get("context_length") == context), None)
    if run_info is None:
        raise RuntimeError(f"Completed invocation did not record a manifest run for {runtime}/{spec['label']}")
    run_id = run_info["run_id"]
    result_records = [item for item in read_jsonl_records(result_path) if item.get("run_id") == run_id]
    failed_records = sum(item.get("error") is not None for item in result_records)
    expected_case_count = len(read_jsonl_records(dataset_path))
    if run_info.get("status") != "COMPLETED" or len(result_records) != expected_case_count or failed_records:
        raise RuntimeError(f"Incomplete model run for {runtime}/{spec['label']}: status={run_info.get('status')}, "
            f"rows={len(result_records)}/{expected_case_count}, failed={failed_records}")
    request_seconds = sum(float((item.get("latency") or {}).get("total_ms") or 0.0) / 1000 for item in result_records)
    warmup_seconds = float((run_info.get("warmup") or {}).get("total_ms") or 0.0) / 1000
    return {
        "runtime": runtime,
        "model": spec["label"],
        "dataset": dataset["name"],
        "case_count": len(result_records),
        "elapsed_seconds": elapsed_seconds,
        "request_seconds": request_seconds,
        "warmup_seconds": warmup_seconds,
        "warmup_and_startup_seconds": max(0.0, elapsed_seconds - request_seconds),
    }

def run_llama_server(spec: dict[str, object], context: int, source_commit: str, llama_commit: str,
        dataset: dict[str, str]) -> dict[str, object]:
    binary = LLAMA_DIR / "build" / "bin" / "llama-server"
    command = [str(binary), "-m", str(spec["file_path"]), "-c", str(context), "-ngl", "99",
        "--host", "127.0.0.1", "--port", "8080", "--alias", "orp-model", "--parallel", "1", "--jinja"]
    print("+ " + " ".join(command), flush=True)
    log = Path("/kaggle/working/llama-server.log").open("w", encoding="utf-8")
    process = subprocess.Popen(command, cwd=str(LLAMA_DIR), stdout=log, stderr=subprocess.STDOUT, text=True, start_new_session=True)
    started = time.perf_counter()
    timing_record: dict[str, object] | None = None
    try:
        wait_http("http://127.0.0.1:8080/health", timeout=300)
        timing_record = invoke_runner("llama.cpp", spec, context, source_commit, dataset, llama_commit)
    finally:
        process.terminate()
        try:
            process.wait(timeout=20)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=10)
        log.close()
    if timing_record is None:
        raise RuntimeError(f"llama.cpp invocation produced no timing record for {spec['label']}")
    timing_record["elapsed_seconds"] = time.perf_counter() - started
    timing_record["warmup_and_startup_seconds"] = max(0.0,
        float(timing_record["elapsed_seconds"]) - float(timing_record["request_seconds"]))
    return timing_record

def create_output_archive(selected_models: list[dict[str, object]],
        selected_datasets: list[dict[str, str]], selected_contexts: tuple[int, ...],
        run_status: str, phase_timings: dict[str, float],
        invocation_timings: list[dict[str, object]], failure_reason: str | None = None) -> Path:
    smoke_case_count = sum(len(read_jsonl_records(ROOT / dataset["filename"])) for dataset in selected_datasets
        if (ROOT / dataset["filename"]).is_file())
    full_estimate = estimate_full_run_seconds(phase_timings, invocation_timings, selected_datasets, smoke_case_count) if RUN_PROFILE == "smoke" and run_status == "COMPLETED" else None
    summary_path = RESULTS / "run-summary.json"
    summary_path.write_text(json.dumps({
        "run_status": run_status,
        "failure_reason": failure_reason,
        "run_mode": RUN_MODE,
        "run_profile": RUN_PROFILE,
        "models": [spec["label"] for spec in selected_models],
        "datasets": selected_datasets,
        "context_lengths": selected_contexts,
        "expected_run_configurations": len(selected_models) * len(selected_datasets) * len(selected_contexts) * 2,
        "expected_model_rows": len(selected_models) * len(selected_datasets) * len(selected_contexts) * 2 * smoke_case_count,
        "run_eval_sha256": sha256_file(ROOT / "run-eval.py") if (ROOT / "run-eval.py").is_file() else None,
        "phase_timings_seconds": phase_timings,
        "invocation_timings": invocation_timings,
        "estimated_full_run": full_estimate,
    }, indent=2) + "\n", encoding="utf-8")
    archive_path = Path("/kaggle/working/orp-llm-benchmark-artifacts.zip")
    with zipfile.ZipFile(archive_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(RESULTS.rglob("*")):
            if path.is_file():
                archive.write(path, path.relative_to(Path("/kaggle/working")).as_posix())
        for filename in ("ollama.log", "llama-server.log"):
            path = Path("/kaggle/working") / filename
            if path.is_file():
                archive.write(path, path.name)
    return archive_path

def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(errors="backslashreplace")
    os.environ["CUDA_VISIBLE_DEVICES"] = "0"
    if not os.environ.get("KAGGLE_KERNEL_RUN_TYPE"):
        print("Warning: this orchestrator is intended for a Kaggle kernel.", flush=True)
    if not shutil.which("nvidia-smi"):
        raise RuntimeError("No NVIDIA GPU runtime found. Select the Kaggle T4 GPU accelerator.")
    input_root = find_input()
    model_specs = list(MODEL_SPECS)
    if RUN_MODE == "serve-api":
        selected_models = [spec for spec in model_specs if not SERVE_MODEL_LABELS or spec["label"] in SERVE_MODEL_LABELS]
        if not selected_models:
            raise ValueError("SERVE_MODEL_LABELS must select at least one pinned model")
        selected_datasets = []
        selected_contexts = (SERVE_CONTEXT_LENGTH,)
    elif RUN_MODE != "benchmark":
        raise ValueError("RUN_MODE must be 'benchmark' or 'serve-api'")
    elif RUN_PROFILE == "smoke":
        selected_models = MODEL_SPECS
        selected_datasets = [{"name": "smoke-stratified-12", "filename": "eval-cases-smoke.jsonl"}]
        selected_contexts = (2048,)
    elif RUN_PROFILE == "wide-2048":
        selected_models = MODEL_SPECS
        selected_datasets = DATASETS
        selected_contexts = (2048,)
    elif RUN_PROFILE == "full":
        selected_models = MODEL_SPECS
        selected_datasets = DATASETS
        selected_contexts = CONTEXT_LENGTHS
    else:
        raise ValueError("RUN_PROFILE must be 'smoke', 'wide-2048', or 'full'")
    print(json.dumps({
        "run_mode": RUN_MODE,
        "run_profile": RUN_PROFILE,
        "models": [spec["label"] for spec in selected_models],
        "datasets": selected_datasets,
        "context_lengths": selected_contexts,
    }, indent=2), flush=True)
    ROOT.mkdir(parents=True, exist_ok=True)
    RESULTS.mkdir(parents=True, exist_ok=True)
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    for name in (*INPUT_CODE_FILES, *INPUT_DATASETS):
        shutil.copy2(input_root / name, ROOT / name)
    smoke_case_count = 0
    if RUN_MODE == "benchmark" and RUN_PROFILE == "smoke":
        smoke_case_count = len(write_stratified_smoke_dataset(ROOT / "eval-cases-heldout-r4.jsonl", ROOT / "eval-cases-smoke.jsonl"))
    provenance = input_root / "benchmark-provenance.json"
    if not provenance.is_file():
        raise FileNotFoundError("benchmark-provenance.json is required in the private Kaggle input dataset")
    provenance_data = json.loads(provenance.read_text(encoding="utf-8"))
    source_commit = provenance_data.get("repository_commit_sha", "")
    if len(source_commit) != 40 or any(char not in "0123456789abcdef" for char in source_commit.casefold()):
        raise ValueError("benchmark-provenance.json must contain a full 40-character repository commit SHA")
    expected_dataset_shas = provenance_data.get("datasets")
    if not isinstance(expected_dataset_shas, dict):
        raise ValueError("benchmark-provenance.json must map each dataset filename to its SHA-256")
    for filename in INPUT_DATASETS:
        measured_dataset_sha = sha256_file(input_root / filename)
        expected_dataset_sha = expected_dataset_shas.get(filename)
        if measured_dataset_sha != expected_dataset_sha:
            raise RuntimeError(f"Synthetic dataset SHA-256 mismatch for {filename}: expected {expected_dataset_sha}, got {measured_dataset_sha}")
    expected_source_shas = provenance_data.get("source_files_sha256")
    if not isinstance(expected_source_shas, dict):
        raise ValueError("benchmark-provenance.json must include source_files_sha256 for the versioned runner files")
    for filename in INPUT_CODE_FILES:
        measured_source_sha = sha256_file(input_root / filename)
        if measured_source_sha != expected_source_shas.get(filename):
            raise RuntimeError(f"Source-file SHA-256 mismatch for {filename}: expected {expected_source_shas.get(filename)}, got {measured_source_sha}")
    os.environ["ORP_REPO_COMMIT_SHA"] = source_commit
    print(json.dumps({
        "platform": "Kaggle", "source_commit": source_commit, "llama_cpp_ref": LLAMA_REF,
        "python": sys.version, "gpu_inventory": subprocess.run(["nvidia-smi"], check=False, capture_output=True, text=True).stdout,
    }, indent=2), flush=True)
    ollama_process: subprocess.Popen[str] | None = None
    phase_timings: dict[str, float] = {}
    invocation_timings: list[dict[str, object]] = []
    run_status = "FAILED"
    failure_reason: str | None = None
    try:
        phase_started = time.perf_counter()
        install_prerequisites()
        phase_timings["prerequisites"] = time.perf_counter() - phase_started
        phase_started = time.perf_counter()
        if (LLAMA_DIR / ".git").is_dir():
            existing_ref = run(["git", "describe", "--tags", "--exact-match"], cwd=LLAMA_DIR).strip()
            if existing_ref != LLAMA_REF:
                raise RuntimeError(f"Preserved llama.cpp checkout is at {existing_ref!r}, expected {LLAMA_REF!r}")
        else:
            if LLAMA_DIR.exists():
                shutil.rmtree(LLAMA_DIR)
            run(["git", "clone", "--depth", "1", "--branch", LLAMA_REF, "https://github.com/ggml-org/llama.cpp.git", str(LLAMA_DIR)])
        llama_commit = run(["git", "rev-parse", "HEAD"], cwd=LLAMA_DIR).strip()
        binary = LLAMA_DIR / "build" / "bin" / "llama-server"
        if binary.is_file():
            print(f"Reusing existing llama-server build: {binary}", flush=True)
        else:
            run(["bash", "-lc", "command -v nvcc || true; nvcc --version 2>&1 || true; ls -ld /usr/local/cuda* 2>&1 || true; nvidia-smi"])
            nvcc_path = shutil.which("nvcc")
            if not nvcc_path:
                raise RuntimeError("CUDA compiler nvcc is required to build the llama.cpp GPU backend")
            cuda_root = Path(nvcc_path).resolve().parent.parent
            driver_candidates = [
                cuda_root / "targets" / "x86_64-linux" / "lib" / "stubs" / "libcuda.so",
                Path("/usr/lib/x86_64-linux-gnu/libcuda.so.1"),
                Path("/usr/lib64/libcuda.so.1"),
                Path("/usr/local/nvidia/lib64/libcuda.so.1"),
            ]
            driver_library = next((candidate.resolve() for candidate in driver_candidates if candidate.is_file()), None)
            if driver_library is None:
                checked = ", ".join(str(candidate) for candidate in driver_candidates)
                raise FileNotFoundError(f"CUDA driver library is missing; checked: {checked}")
            run(["cmake", "-S", str(LLAMA_DIR), "-B", str(LLAMA_DIR / "build"), "-DGGML_CUDA=ON",
                "-DCMAKE_BUILD_TYPE=Release", f"-DCUDA_cuda_driver_LIBRARY={driver_library}"])
            run(["cmake", "--build", str(LLAMA_DIR / "build"), "--config", "Release", "--target", "llama-server", "-j2"])
        run([str(LLAMA_DIR / "build" / "bin" / "llama-server"), "--version"])
        phase_timings["llama_cpp_build"] = time.perf_counter() - phase_started
        phase_started = time.perf_counter()
        models = selected_models if RUN_MODE == "serve-api" else download_models(selected_models)
        phase_timings["model_download"] = time.perf_counter() - phase_started
        if RUN_MODE == "serve-api":
            api_spec = importlib.util.spec_from_file_location("orp_versioned_serve_api", ROOT / "serve_api.py")
            if api_spec is None or api_spec.loader is None:
                raise RuntimeError("Cannot load the versioned API server")
            api_module = importlib.util.module_from_spec(api_spec)
            api_spec.loader.exec_module(api_module)
            api_module.run_remote_api(models, LLAMA_DIR, llama_commit, SERVE_CONTEXT_LENGTH,
                SERVE_MODEL_LABELS, API_TOKEN_SECRET_NAME, NGROK_TOKEN_SECRET_NAME,
                proxy_port=SERVE_PROXY_PORT, llama_port=SERVE_LLAMA_PORT,
                resolve_model=lambda model: download_models([model])[0])
            run_status = "STOPPED"
            return 0
        env = os.environ.copy()
        env["ORP_REPO_COMMIT_SHA"] = source_commit
        phase_started = time.perf_counter()
        for dataset in selected_datasets:
            _, result_path, manifest_path, _ = dataset_paths(dataset)
            run([sys.executable, str(ROOT / "run-eval.py"), "--runtime", "disabled", "--platform", "Kaggle",
                "--repo-commit", source_commit, "--dataset", str(ROOT / dataset["filename"]),
                "--results", str(result_path), "--manifest", str(manifest_path),
                *( ["--allow-small-smoke-dataset"] if RUN_PROFILE == "smoke" else [] )], cwd=ROOT, env=env)
            baseline = json.loads(manifest_path.read_text(encoding="utf-8")).get("disabled_llm_baseline", {})
            if baseline.get("request_made") is not False or baseline.get("input_hash_unchanged") is not True:
                raise RuntimeError(f"Disabled-LLM baseline contract failed for {dataset['name']}: {baseline}")
        phase_timings["disabled_baseline"] = time.perf_counter() - phase_started
        phase_started = time.perf_counter()
        ollama_process = install_ollama()
        ollama_import_models(models)
        phase_timings["ollama_install_and_import"] = time.perf_counter() - phase_started
        for dataset in selected_datasets:
            for spec in models:
                for context in selected_contexts:
                    invocation_started = time.perf_counter()
                    timing_record = invoke_runner("ollama", spec, context, source_commit, dataset)
                    run(["ollama", "stop", str(spec["ollama_alias"])])
                    timing_record["elapsed_seconds"] = time.perf_counter() - invocation_started
                    timing_record["warmup_and_startup_seconds"] = max(0.0,
                        float(timing_record["elapsed_seconds"]) - float(timing_record["request_seconds"]))
                    invocation_timings.append(timing_record)
        for dataset in selected_datasets:
            for spec in models:
                for context in selected_contexts:
                    invocation_timings.append(run_llama_server(spec, context, source_commit, llama_commit, dataset))
        phase_started = time.perf_counter()
        for dataset in selected_datasets:
            _, result_path, manifest_path, report_path = dataset_paths(dataset)
            run([sys.executable, str(ROOT / "run-eval.py"), "--report-only",
                "--results", str(result_path), "--manifest", str(manifest_path),
                "--report", str(report_path)], cwd=ROOT)
        phase_timings["report_generation"] = time.perf_counter() - phase_started
        run_status = "COMPLETED"
    except Exception as exc:
        failure_reason = f"{type(exc).__name__}: {exc}"
        raise
    finally:
        shutdown_started = time.perf_counter()
        if ollama_process is not None:
            ollama_process.terminate()
            try:
                ollama_process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                ollama_process.kill()
        phase_timings["shutdown"] = time.perf_counter() - shutdown_started
        try:
            if RUN_MODE == "serve-api":
                print(f"Temporary Kaggle API ended with status {run_status}.", flush=True)
            else:
                archive_path = create_output_archive(selected_models, selected_datasets, selected_contexts,
                    run_status, phase_timings, invocation_timings, failure_reason)
                print(f"Benchmark profile {RUN_PROFILE} ended with status {run_status}.", flush=True)
                print(f"Download archive: {archive_path}", flush=True)
        except Exception as archive_exc:
            print(f"Could not create result archive: {type(archive_exc).__name__}: {archive_exc}", flush=True)
            if run_status == "COMPLETED":
                raise
        if run_status == "COMPLETED" and RUN_MODE == "benchmark":
            shutil.rmtree(MODEL_DIR, ignore_errors=True)
            shutil.rmtree(LLAMA_DIR, ignore_errors=True)
        elif run_status == "FAILED":
            print("Preserving model and llama.cpp files for diagnosis or a retry in this live session.", flush=True)
    print(f"Benchmark profile {RUN_PROFILE} completed. Artifacts are in /kaggle/working/results.", flush=True)
    return 0

def prepare_inputs(owner: str, output_dir: Path) -> None:
    """Stage the private input dataset without starting a Kaggle session."""
    source_dir = Path(__file__).resolve().parent
    repo = source_dir.parents[1]
    target = output_dir.expanduser().resolve()
    if target.exists() and any(target.iterdir()):
        raise SystemExit(f"Refusing to overwrite nonempty directory: {target}")
    commit = subprocess.run(
        ["git", "-c", f"safe.directory={repo.as_posix()}", "rev-parse", "HEAD"],
        cwd=repo, capture_output=True, text=True, check=True,
    ).stdout.strip()
    if len(commit) != 40:
        raise SystemExit("Expected a full repository commit SHA")
    sources = {
        "run-kaggle.py": source_dir / "run-kaggle.py",
        "serve_api.py": source_dir / "kaggle" / "serve_api.py",
        "orp_gpu_pool.py": source_dir / "kaggle" / "orp_gpu_pool.py",
        "run-eval.py": source_dir / "run-eval.py",
        "remote_transport.py": source_dir / "remote_transport.py",
        "README.md": source_dir / "benchmark-guide.md",
    }
    target.mkdir(parents=True, exist_ok=True)
    for name, source in {**{n: source_dir / n for n in INPUT_DATASETS}, **sources}.items():
        shutil.copyfile(source, target / name)
    provenance = {
        "repository_commit_sha": commit,
        "repository_worktree_dirty": True,
        "created_utc": datetime.now(timezone.utc).isoformat(),
        "datasets": {name: sha256_file(target / name) for name in INPUT_DATASETS},
        "source_files_sha256": {name: sha256_file(target / name) for name in sources},
        "benchmark_scope": "synthetic-only; R5 dual-GPU interactive API and local scorer",
    }
    (target / "benchmark-provenance.json").write_text(
        json.dumps(provenance, indent=2) + "\n", encoding="utf-8")
    metadata = {
        "title": "ORP Phase 2 LLM Benchmark R5 Inputs",
        "id": f"{owner}/orp-phase-2-llm-benchmark-r5-inputs",
        "licenses": [{"name": "other"}],
        "description": "Private synthetic ORP benchmark inputs. Not for redistribution.",
    }
    (target / "dataset-metadata.json").write_text(
        json.dumps(metadata, indent=2) + "\n", encoding="utf-8")
    print(f"Prepared {target}")


def cli() -> int:
    if not sys.argv[1:]:
        return main()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prepare-inputs", action="store_true", required=True)
    parser.add_argument("--owner", required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    prepare_inputs(args.owner, args.output_dir)
    return 0


if __name__ == "__main__":
    raise SystemExit(cli())
