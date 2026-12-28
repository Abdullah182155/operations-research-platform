#!/usr/bin/env python3
"""Temporary authenticated OpenAI-compatible API for a Kaggle LLM benchmark."""
from __future__ import annotations

import hmac
import json
import sys
import subprocess
import threading
import time
import urllib.request
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Callable
from urllib.error import HTTPError


# Load the GPU pool next to this versioned API module.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from orp_gpu_pool import LlamaModelManager


def _handler(manager: LlamaModelManager, api_token: str):
    class AuthenticatedHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, fmt: str, *args: object) -> None:
            # Keep prompt bodies and authorization headers out of Kaggle logs.
            path = self.path.split("?", 1)[0]
            print(f"[remote-api] {self.command} {path} - {fmt % args}", flush=True)

        def _json(self, status: int, payload: object) -> None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _authorized(self) -> bool:
            expected = f"Bearer {api_token}"
            if hmac.compare_digest(self.headers.get("Authorization", ""), expected):
                return True
            self._json(401, {"error": "unauthorized"})
            return False

        def _body(self, max_bytes: int = 4 * 1024 * 1024) -> bytes:
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError as exc:
                raise ValueError("Invalid Content-Length") from exc
            if length < 0 or length > max_bytes:
                raise ValueError(f"Request body exceeds {max_bytes} bytes")
            return self.rfile.read(length) if length else b""

        def do_GET(self) -> None:
            if not self._authorized():
                return
            if self.path == "/__orp__/models":
                self._json(200, {"models": manager.catalog()})
                return
            if self.path == "/__orp__/status":
                self._json(200, manager.status())
                return
            if self.path not in {"/health", "/props", "/v1/models"}:
                self._json(404, {"error": "route not found"})
                return
            self._forward()

        def do_POST(self) -> None:
            if not self._authorized():
                return
            if self.path == "/__orp__/load-model":
                try:
                    payload = json.loads(self._body().decode("utf-8"))
                    label = str(payload.get("model", "")) if isinstance(payload, dict) else ""
                    self._json(200, manager.load(label))
                except Exception as exc:
                    self._json(400, {"error": f"{type(exc).__name__}: {exc}"})
                return
            if self.path != "/v1/chat/completions":
                self._json(404, {"error": "route not found"})
                return
            self._forward()

        def _forward(self) -> None:
            response_started = False
            try:
                body = self._body() if self.command == "POST" else None
                headers = {name: self.headers[name] for name in ("Content-Type", "Accept") if self.headers.get(name)}
                with manager.request_slot() as worker_port:
                    request = urllib.request.Request(f"http://127.0.0.1:{worker_port}{self.path}",
                        data=body, headers=headers, method=self.command)
                    try:
                        upstream = urllib.request.urlopen(request, timeout=1800)
                    except HTTPError as exc:
                        upstream = exc
                    with upstream:
                        self.send_response(upstream.status)
                        for name in ("Content-Type", "Cache-Control"):
                            if upstream.headers.get(name):
                                self.send_header(name, upstream.headers[name])
                        self.send_header("Transfer-Encoding", "chunked")
                        self.send_header("Cache-Control", "no-store")
                        self.end_headers()
                        response_started = True
                        while True:
                            chunk = upstream.read1(65536)
                            if not chunk:
                                break
                            self.wfile.write(f"{len(chunk):X}\r\n".encode("ascii"))
                            self.wfile.write(chunk)
                            self.wfile.write(b"\r\n")
                            self.wfile.flush()
                        self.wfile.write(b"0\r\n\r\n")
            except (BrokenPipeError, ConnectionResetError):
                return
            except Exception as exc:
                if not response_started:
                    try:
                        self._json(502, {"error": f"upstream request failed: {type(exc).__name__}"})
                    except Exception:
                        pass

    return AuthenticatedHandler


def _secret(name: str) -> str:
    try:
        from kaggle_secrets import UserSecretsClient
        value = UserSecretsClient().get_secret(name)
    except Exception as exc:
        raise RuntimeError(f"Add Kaggle Secret {name!r} before starting the temporary API.") from exc
    if not value or len(value) < 24:
        raise RuntimeError(f"Kaggle Secret {name!r} must contain at least 24 characters.")
    return value


def run_remote_api(models: list[dict[str, Any]], llama_dir: Path, llama_commit: str,
        context_length: int, model_labels: tuple[str, ...], api_token_secret: str,
        ngrok_token_secret: str, proxy_port: int = 8181, llama_port: int = 8080,
        resolve_model: Callable[[dict[str, Any]], dict[str, Any]] | None = None) -> None:
    selected_labels = list(model_labels) if model_labels else [str(model["label"]) for model in models]
    model_by_label = {str(model["label"]): model for model in models}
    missing = [label for label in selected_labels if label not in model_by_label]
    if missing:
        raise ValueError(f"Unknown model labels requested for the API: {missing}")
    selected_models = [model_by_label[label] for label in selected_labels]
    api_token = _secret(api_token_secret)
    ngrok_token = _secret(ngrok_token_secret)
    manager = LlamaModelManager(selected_models, llama_dir, llama_commit, context_length, llama_port, resolve_model)

    install = subprocess.run([sys.executable, "-m", "pip", "install", "--quiet", "pyngrok"],
        capture_output=True, text=True, check=False, timeout=300)
    if install.returncode:
        raise RuntimeError(f"Could not install pyngrok: {install.stderr[-3000:]}")
    from pyngrok import conf, ngrok
    conf.get_default().auth_token = ngrok_token

    server = ThreadingHTTPServer(("127.0.0.1", proxy_port), _handler(manager, api_token))
    server.daemon_threads = True
    thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.5}, daemon=True)
    tunnel = None
    try:
        manager.load(selected_labels[0])
        thread.start()
        tunnel = ngrok.connect(addr=str(proxy_port), proto="http")
        print(json.dumps({"remote_api_ready": True, "base_url": tunnel.public_url,
            "models_available": selected_labels, "context_length": context_length,
            "gpu_ids": manager.gpu_ids, "slots_per_gpu": manager.slots,
            "max_concurrent_requests": len(manager.gpu_ids) * manager.slots,
            "authentication": "Bearer token required; token is not printed or written to files",
            "recommended_dataset": "Use the held-out dataset for the uploaded benchmark round.",
            "api_routes": ["/__orp__/models", "/__orp__/status", "/__orp__/load-model", "/v1/chat/completions"]}, indent=2), flush=True)
        print("Keep the Kaggle interactive session running while the local benchmark client is active.", flush=True)
        # Keep the API available so a failed model load can be followed by another load.
        while thread.is_alive():
            time.sleep(10)
        raise RuntimeError("The benchmark API listener stopped unexpectedly.")
    except KeyboardInterrupt:
        print("Stopping the temporary API server.", flush=True)
    finally:
        if thread.is_alive():
            server.shutdown()
        server.server_close()
        manager.close()
        if tunnel is not None:
            try:
                ngrok.disconnect(tunnel.public_url)
                ngrok.kill()
            except Exception:
                pass
