"""Serve one copy of the selected model per GPU with bounded request slots."""
from __future__ import annotations

import os
import socket
import subprocess
import threading
import time
import urllib.request
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Callable, Iterator


class LlamaModelManager:
    def __init__(self, models: list[dict[str, Any]], llama_dir: Path, llama_commit: str,
            context_length: int, llama_port: int = 8080,
            resolve_model: Callable[[dict[str, Any]], dict[str, Any]] | None = None):
        self.models = {str(model["label"]): model for model in models}
        self.binary = llama_dir / "build" / "bin" / "llama-server"
        self.llama_dir, self.llama_commit = llama_dir, llama_commit
        self.context_length, self.llama_port = context_length, llama_port
        self.resolve_model = resolve_model
        self.gpu_ids = tuple(int(x.strip()) for x in os.getenv("ORP_GPU_IDS", "0,1").split(","))
        self.slots = int(os.getenv("ORP_SLOTS_PER_GPU", "4"))
        if not self.gpu_ids or len(set(self.gpu_ids)) != len(self.gpu_ids) or min(self.gpu_ids) < 0:
            raise ValueError("ORP_GPU_IDS must contain distinct nonnegative GPU indices")
        if self.slots not in (1, 2, 4, 8):
            raise ValueError("ORP_SLOTS_PER_GPU must be 1, 2, 4, or 8")
        if not self.binary.is_file():
            raise FileNotFoundError(self.binary)
        inventory = subprocess.run(["nvidia-smi", "--query-gpu=index,name,memory.total", "--format=csv,noheader,nounits"],
            capture_output=True, text=True, check=True, timeout=10).stdout.strip()
        available = {int(line.split(",", 1)[0].strip()) for line in inventory.splitlines()}
        if not set(self.gpu_ids).issubset(available):
            raise RuntimeError(f"Requested GPUs {self.gpu_ids}; inventory is {inventory}")
        self.inventory = inventory
        self.condition = threading.Condition()
        self.load_lock = threading.Lock()
        self.switching = False
        self.processes: list[subprocess.Popen[str]] = []
        self.logs: list[Any] = []
        self.active: list[int] = [0] * len(self.gpu_ids)
        self.current_label: str | None = None
        self.loaded_utc: str | None = None
        self.last_load_seconds: float | None = None
        self.next_worker = 0

    @staticmethod
    def public_model_info(model: dict[str, Any]) -> dict[str, Any]:
        keys = ("label", "repo", "resolved_revision", "filename", "sha256", "file_size_bytes",
            "license_display", "license_source", "license_status", "model_card_license",
            "license_repository_file", "license_repository_file_sha256", "repository_license_verified",
            "integrity_evidence", "upstream_file_sha256")
        return {key: model.get(key) for key in keys}

    def catalog(self) -> list[dict[str, Any]]:
        return [self.public_model_info(model) for model in self.models.values()]

    def status(self, load_seconds: float | None = None) -> dict[str, Any]:
        model = self.models.get(self.current_label or "")
        return {"current_model": self.public_model_info(model) if model else None,
            "context_length": self.context_length, "llama_cpp_commit": self.llama_commit,
            "gpu_inventory": self.inventory, "gpu_ids": self.gpu_ids, "slots_per_gpu": self.slots,
            "max_concurrent_requests": len(self.gpu_ids) * self.slots,
            "workers_alive": [p.poll() is None for p in self.processes],
            "loaded_utc": self.loaded_utc,
            "model_load_seconds": self.last_load_seconds if load_seconds is None else load_seconds}

    def _stop_workers(self) -> None:
        for process in self.processes:
            if process.poll() is None:
                process.terminate()
        for process in self.processes:
            try:
                process.wait(timeout=20)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=10)
        self.processes.clear()
        for log in self.logs:
            log.close()
        self.logs.clear()

    def _wait_ready(self, process: subprocess.Popen[str], port: int, log_path: Path) -> None:
        deadline = time.monotonic() + 300
        while time.monotonic() < deadline:
            if process.poll() is not None:
                tail = log_path.read_text(encoding="utf-8", errors="replace")[-6000:]
                raise RuntimeError(f"llama-server exited on port {port}: {tail}")
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=2):
                    return
            except OSError:
                time.sleep(1)
        raise TimeoutError(f"llama-server did not become ready on port {port}")

    def load(self, label: str) -> dict[str, Any]:
        if label not in self.models:
            raise ValueError(f"Unknown model label: {label}")
        with self.load_lock:
            started = time.perf_counter()
            if self.current_label == label and len(self.processes) == len(self.gpu_ids) and all(p.poll() is None for p in self.processes):
                return self.status(load_seconds=0.0)
            if self.resolve_model is not None:
                self.models[label] = self.resolve_model(self.models[label])
            with self.condition:
                self.switching = True
                while any(self.active):
                    self.condition.wait(timeout=1)
            try:
                self._stop_workers()
                self.current_label = None
                model = self.models[label]
                for worker, gpu in enumerate(self.gpu_ids):
                    port = self.llama_port + worker
                    with socket.socket() as check:
                        check.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                        check.bind(("127.0.0.1", port))
                    log_path = Path(f"/kaggle/working/llama-server-api-gpu{gpu}.log")
                    log = log_path.open("w", encoding="utf-8")
                    self.logs.append(log)
                    env = os.environ.copy()
                    env["CUDA_DEVICE_ORDER"] = "PCI_BUS_ID"
                    env["CUDA_VISIBLE_DEVICES"] = str(gpu)
                    command = [str(self.binary), "-m", str(model["file_path"]),
                        "-c", str(self.context_length * self.slots), "--parallel", str(self.slots),
                        "-ngl", "99", "--split-mode", "none", "--host", "127.0.0.1",
                        "--port", str(port), "--alias", label, "--jinja"]
                    process = subprocess.Popen(command, cwd=str(self.llama_dir), env=env,
                        stdout=log, stderr=subprocess.STDOUT, text=True, start_new_session=True)
                    self.processes.append(process)
                    self._wait_ready(process, port, log_path)
                self.current_label = label
                self.loaded_utc = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
                self.last_load_seconds = time.perf_counter() - started
                return self.status()
            except BaseException:
                self._stop_workers()
                self.current_label = None
                raise
            finally:
                with self.condition:
                    self.switching = False
                    self.condition.notify_all()

    @contextmanager
    def request_slot(self) -> Iterator[int]:
        with self.condition:
            while self.switching or all(n >= self.slots for n in self.active):
                self.condition.wait()
            if not self.current_label or len(self.processes) != len(self.gpu_ids) or any(p.poll() is not None for p in self.processes):
                raise RuntimeError("A GPU worker is unavailable. Reload the model before retrying.")
            count = len(self.active)
            worker = min(range(count), key=lambda i: (self.active[i], (i - self.next_worker) % count))
            self.active[worker] += 1
            self.next_worker = (worker + 1) % count
        try:
            yield self.llama_port + worker
        finally:
            with self.condition:
                self.active[worker] -= 1
                self.condition.notify_all()

    def close(self) -> None:
        with self.load_lock:
            with self.condition:
                self.switching = True
                while any(self.active):
                    self.condition.wait(timeout=1)
            self._stop_workers()
