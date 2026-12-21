"""Fetch the official OSRM Linux image as a local runtime, without Docker.

Only regular files and safe relative links under the runtime directories are
unpacked. Run with Python 3.12 on Linux. No image entrypoint is executed.
"""

import hashlib
import json
import os
from pathlib import Path
import subprocess
import tarfile
import urllib.request

ROOT = Path(os.environ.get("ORP_BENCH_ROOT", Path.home() / ".local/share/orp-phase2"))
REPO = "project-osrm/osrm-backend"
IMAGE_DIGEST = "sha256:641770fc71eb46209353a547143b13237bb63bd984cc38ddaa20f6c666bda8dd"
BASE = f"https://ghcr.io/v2/{REPO}"
ACCEPT = ", ".join(("application/vnd.oci.image.index.v1+json",
                    "application/vnd.docker.distribution.manifest.list.v2+json",
                    "application/vnd.oci.image.manifest.v1+json",
                    "application/vnd.docker.distribution.manifest.v2+json"))


def request(url, headers=None):
    return urllib.request.urlopen(urllib.request.Request(url, headers=headers or {}), timeout=120)


def main():
    digest_file = ROOT / "osrm-image-digest.txt"
    if (digest_file.exists() and digest_file.read_text().strip() == IMAGE_DIGEST
            and (ROOT / "osrm-image/usr/local/bin/osrm-extract").exists()):
        print(f"OSRM image {IMAGE_DIGEST} already extracted")
        return
    with request(f"https://ghcr.io/token?scope=repository:{REPO}:pull") as response:
        token = json.load(response)["token"]
    headers = {"Authorization": f"Bearer {token}", "Accept": ACCEPT}

    def manifest(ref):
        with request(f"{BASE}/manifests/{ref}", headers) as response:
            return json.load(response), response.headers.get("Docker-Content-Digest")

    index, digest = manifest(IMAGE_DIGEST)
    if "manifests" in index:
        selected = next(item for item in index["manifests"]
                        if item.get("platform", {}).get("os") == "linux"
                        and item.get("platform", {}).get("architecture") == "amd64")
        index, digest = manifest(selected["digest"])
    root = ROOT / "osrm-image"
    root.mkdir(parents=True, exist_ok=True)
    allowed = ("usr/local/bin/", "usr/local/lib/", "usr/lib/", "lib/", "lib64/", "opt/")
    for layer in index["layers"]:
        expected = layer["digest"].split(":", 1)[1]
        archive = ROOT / f"layer-{expected}.tar.gz"
        if not archive.exists() or archive.stat().st_size != layer["size"]:
            print(f"Downloading layer {expected} ({layer['size']} bytes)", flush=True)
            subprocess.run(["curl", "--fail", "--location", "--retry", "5", "--continue-at", "-",
                            "--header", f"Authorization: Bearer {token}", "--output", str(archive),
                            f"{BASE}/blobs/{layer['digest']}"], check=True)
        with archive.open("rb") as stream:
            actual = hashlib.file_digest(stream, "sha256").hexdigest()
        if actual != expected:
            raise ValueError(f"Layer checksum mismatch: {archive}")
        with tarfile.open(archive) as tar:
            members = [member for member in tar.getmembers()
                       if member.name.removeprefix("./").startswith(allowed)
                       and (member.isfile() or member.isdir() or member.issym() or member.islnk())
                       and "/.wh." not in member.name]
            tar.extractall(root, members=members, filter="data")
        archive.unlink()
    digest_file.write_text(str(digest) + "\n")
    print(f"Extracted {digest} to {root}")


if __name__ == "__main__":
    main()
