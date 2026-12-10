"""SIMULATOR - stands in for the on-premises machine, which does not exist yet.

The real machine will open each camera's RTSP stream on the home network, run
the AI, and report to the backend. This script only PRETENDS to do that, with
the same demo rules as the web's mock mode:
  - an address whose host contains "unreachable" or ends in ".invalid" -> no response
  - the camera password "wrong"                                          -> wrong password
  - anything else                                                        -> connected

It uses the real machine endpoints (/api/v1/machine/...) with a machine token,
so the backend side is exactly what the real machine will use.

    python scripts/onprem_simulator.py                 # report every 5 seconds
    python scripts/onprem_simulator.py --once          # one round, then exit
    python scripts/onprem_simulator.py --force <camera-id>=no_response   # make one camera drop
    python scripts/onprem_simulator.py --upload-snapshot <camera-id>     # test Storage upload

The token comes from MACHINE_TOKEN or backend/.env.simulator (written by
`python -m app.cli seed-demo` or `create-machine --save`). Camera credentials are
never printed.
"""

import argparse
import os
import struct
import sys
import time
import zlib
from pathlib import Path
from urllib.parse import urlsplit

import httpx

ENV_FILE = Path(__file__).resolve().parent.parent / ".env.simulator"


def machine_token() -> str:
    token = os.environ.get("MACHINE_TOKEN", "")
    if not token and ENV_FILE.exists():
        for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
            if line.startswith("MACHINE_TOKEN="):
                token = line.split("=", 1)[1].strip()
    if not token:
        sys.exit("No machine token. Run `python -m app.cli seed-demo` or `create-machine --save` first.")
    return token


def probe(rtsp_url: str, password: str) -> str:
    """Demo rules only - no network connection is made."""
    host = (urlsplit(rtsp_url).hostname or "").lower()
    if "unreachable" in host or host.endswith(".invalid"):
        return "no_response"
    if password == "wrong":
        return "auth_failed"
    return "ok"


def placeholder_png(width: int = 320, height: int = 180) -> bytes:
    """A plain grey test image (no people, no camera footage)."""
    row = b"\x00" + bytes([90, 98, 110]) * width
    raw = row * height

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


def one_round(api: httpx.Client, forced: dict[str, str]) -> None:
    cameras = api.get("/machine/cameras").raise_for_status().json()["items"]
    reports = []
    for cam in cameras:
        health = forced.get(cam["id"]) or probe(cam["rtsp_url"], cam["password"])
        reports.append({"camera_id": cam["id"], "health": health})
        print(f"  {cam['name']:<20} {health}{'  (privacy mode)' if cam['privacy_mode'] else ''}")
    if reports:
        api.post("/machine/status", json={"cameras": reports}).raise_for_status()
    for job in api.get("/machine/jobs").raise_for_status().json()["items"]:
        health = forced.get(job["camera_id"]) or probe(job["rtsp_url"], job["password"])
        api.post(f"/machine/jobs/{job['id']}/result", json={"health": health}).raise_for_status()
        print(f"  answered {job['kind']} for camera {job['camera_id'][:8]}: {health}")


def upload_snapshot(api: httpx.Client, camera_id: str) -> None:
    res = api.post("/machine/evidence/upload-url",
                   json={"camera_id": camera_id, "kind": "snapshot", "content_type": "image/png"})
    res.raise_for_status()
    target = res.json()
    up = httpx.put(target["upload_url"], content=placeholder_png(), headers={"Content-Type": "image/png"},
                   timeout=30)
    up.raise_for_status()
    print(f"Uploaded a placeholder snapshot. Evidence id: {target['evidence_id']}")


def main() -> int:
    parser = argparse.ArgumentParser(description="SIMULATED on-premises machine (demo only)")
    parser.add_argument("--api", default=os.environ.get("API_BASE_URL", "http://localhost:8000/api/v1"))
    parser.add_argument("--interval", type=float, default=5.0)
    parser.add_argument("--once", action="store_true")
    parser.add_argument("--force", action="append", default=[], metavar="CAMERA_ID=HEALTH",
                        help="override one camera: ok, no_response or auth_failed")
    parser.add_argument("--upload-snapshot", metavar="CAMERA_ID")
    args = parser.parse_args()

    forced = dict(item.split("=", 1) for item in args.force)
    api = httpx.Client(base_url=args.api, headers={"Authorization": f"Bearer {machine_token()}"}, timeout=15)
    if args.upload_snapshot:
        upload_snapshot(api, args.upload_snapshot)
        return 0
    print("SIMULATED on-premises machine - reporting camera status (Ctrl+C to stop)")
    while True:
        try:
            one_round(api, forced)
        except httpx.HTTPError as exc:
            print(f"  backend not reachable: {type(exc).__name__}")
        if args.once:
            return 0
        time.sleep(args.interval)


if __name__ == "__main__":
    raise SystemExit(main())
