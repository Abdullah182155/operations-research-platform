"""Bounded retries for transient failures of the authenticated benchmark tunnel."""
from __future__ import annotations

import http.client
import io
import random
import ssl
import time
import urllib.error


class TransportUnavailable(RuntimeError):
    """The remote transport remained unavailable after bounded retries."""


def retryable(exc: BaseException) -> bool:
    if isinstance(exc, urllib.error.HTTPError):
        if exc.code in (429, 502, 503, 504):
            return True
        if exc.code == 404:
            body = exc.read(2048)
            exc.fp = io.BytesIO(body)
            return b"ERR_NGROK_3200" in body
        return False
    reason = exc.reason if isinstance(exc, urllib.error.URLError) else exc
    if isinstance(reason, ssl.SSLCertVerificationError):
        return False
    return isinstance(exc, (urllib.error.URLError, http.client.HTTPException,
                            TimeoutError, ConnectionError, ssl.SSLError))


def retry_transport(operation, label: str, attempts: int = 5):
    for attempt in range(1, attempts + 1):
        try:
            return operation()
        except Exception as exc:
            if not retryable(exc):
                raise
            if attempt == attempts:
                raise TransportUnavailable(f"{label} failed after {attempts} attempts: {exc}") from exc
            delay = min(2 ** attempt, 20) * random.uniform(0.8, 1.2)
            print(f"[transport] {label}: {type(exc).__name__}; retry {attempt + 1}/{attempts} in {delay:.1f}s", flush=True)
            time.sleep(delay)