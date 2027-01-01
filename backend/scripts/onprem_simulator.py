"""SIMULATOR - stands in for the on-premises machine when there is no camera.

The real service is in /onprem: it opens each camera's RTSP stream on the home
network and reports to the backend. This script only PRETENDS to do that, with
the same demo rules as the web's mock mode:
  - an address whose host contains "unreachable" or ends in ".invalid" -> no response
  - the camera password "wrong"                                          -> wrong password
  - anything else                                                        -> connected

It uses the real machine endpoints (/api/v1/machine/...) with a machine token,
so the backend side is exactly what the real service uses.

DO NOT run it together with the real service for the same property: both report
camera status and would overwrite each other. --send-events and --upload-snapshot
are fine, because they report no status.

    python scripts/onprem_simulator.py                 # report every 5 seconds
    python scripts/onprem_simulator.py --once          # one round, then exit
    python scripts/onprem_simulator.py --force <camera-id>=no_response   # make one camera drop
    python scripts/onprem_simulator.py --upload-snapshot <camera-id>     # test Storage upload
    python scripts/onprem_simulator.py --send-events <camera-id>         # one event of every type
    python scripts/onprem_simulator.py --send-events <camera-id> --minutes-ago 90   # as if sent late

Events are marked as simulated, and their picture is a drawing with the word SIMULATED on it.
A type is skipped when its AI feature is off or the camera has no zone of the right kind.

The token comes from MACHINE_TOKEN or backend/.env.simulator (written by
`python -m app.cli seed-demo` or `create-machine --save`). Camera credentials are
never printed.
"""

import argparse
import os
import struct
import sys
import time
import uuid
import zlib
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import httpx

# Shown to Administrators on System health.
VERSION = "simulator-1.0"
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


# 5 x 7 dots per letter, one number per row.
LETTERS = {
    "S": (15, 16, 16, 14, 1, 1, 30), "I": (14, 4, 4, 4, 4, 4, 14), "M": (17, 27, 21, 21, 17, 17, 17),
    "U": (17, 17, 17, 17, 17, 17, 14), "L": (16, 16, 16, 16, 16, 16, 31), "A": (14, 17, 17, 31, 17, 17, 17),
    "T": (31, 4, 4, 4, 4, 4, 4), "E": (31, 16, 16, 30, 16, 16, 31), "D": (30, 17, 17, 17, 17, 17, 30),
}


def placeholder_png(color: tuple[int, int, int] = (90, 98, 110), width: int = 640, height: int = 360) -> bytes:
    """A plain test image with the word SIMULATED on it (no people, no camera footage)."""
    word, dot = "SIMULATED", 8
    left, top = (width - (len(word) * 6 - 1) * dot) // 2, (height - 7 * dot) // 2
    raw = bytearray()
    for y in range(height):
        row = bytearray(bytes(color) * width)
        line = (y - top) // dot
        if 0 <= line < 7:
            for n, letter in enumerate(word):
                for column in range(5):
                    if LETTERS[letter][line] >> (4 - column) & 1:
                        x = left + (n * 6 + column) * dot
                        row[x * 3:(x + dot) * 3] = b"\xff" * (dot * 3)
        raw += b"\x00" + row

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(bytes(raw)))
            + chunk(b"IEND", b""))


def one_round(api: httpx.Client, forced: dict[str, str]) -> None:
    cameras = api.get("/machine/cameras").raise_for_status().json()["items"]
    reports = []
    for cam in cameras:
        health = forced.get(cam["id"]) or probe(cam["rtsp_url"], cam["password"])
        reports.append({"camera_id": cam["id"], "health": health})
        print(f"  {cam['name']:<20} {health}{'  (privacy mode)' if cam['privacy_mode'] else ''}")
    api.post("/machine/status", json={"cameras": reports, "software_version": VERSION}).raise_for_status()
    for job in api.get("/machine/jobs").raise_for_status().json()["items"]:
        health = forced.get(job["camera_id"]) or probe(job["rtsp_url"], job["password"])
        api.post(f"/machine/jobs/{job['id']}/result", json={"health": health}).raise_for_status()
        print(f"  answered {job['kind']} for camera {job['camera_id'][:8]}: {health}")


def upload_snapshot(api: httpx.Client, camera_id: str, color: tuple[int, int, int] = (90, 98, 110)) -> str:
    res = api.post("/machine/evidence/upload-url",
                   json={"camera_id": camera_id, "kind": "snapshot", "content_type": "image/png"})
    res.raise_for_status()
    target = res.json()
    up = httpx.put(target["upload_url"], content=placeholder_png(color), headers={"Content-Type": "image/png"},
                   timeout=30)
    up.raise_for_status()
    return str(target["evidence_id"])


# Event type -> the AI switch it needs, the kind of zone it happens in, and the colour of its picture.
EVENTS: dict[str, tuple[str, str | None, tuple[int, int, int]]] = {
    "person": ("person_tracking", None, (70, 90, 120)),
    "zone_entry": ("unauthorized_entry", "restricted", (130, 60, 60)),
    "line_crossing": ("unauthorized_entry", "line", (130, 95, 40)),
    "loitering": ("suspicious_activity", "loitering", (95, 70, 125)),
    "face_obscured": ("suspicious_activity", None, (60, 60, 66)),
    "fire_smoke": ("fire_smoke", None, (165, 80, 30)),
}

# With these answers the event will never be accepted, so the machine drops it. After anything else
# (no answer, 5xx, 401) it keeps the event and sends it again with the same event_id.
DROP = {"CAMERA_NOT_FOUND", "PRIVACY_MODE", "FEATURE_OFF", "EVENT_IN_FUTURE", "EVENT_TOO_OLD", "ZONE_NOT_FOUND",
        "ZONE_MISMATCH", "EVIDENCE_NOT_FOUND", "VALIDATION_ERROR"}


def error_code(res: httpx.Response) -> str:
    try:
        return str(res.json()["error"]["code"])
    except (ValueError, KeyError, TypeError):
        return ""


def send_event(api: httpx.Client, event: dict[str, Any], attempts: int = 3, wait: float = 2.0) -> str:
    """Sends one event and says in words what happened."""
    problem = ""
    for attempt in range(attempts):
        if attempt:
            time.sleep(wait)
        try:
            res = api.post("/machine/events", json=event)
        except httpx.HTTPError as exc:
            problem = type(exc).__name__
            continue
        if res.is_success:
            body = res.json()
            return f"{'already saved' if body['duplicate'] else 'saved'} as {body['id']}"
        problem = error_code(res) or f"HTTP {res.status_code}"
        if problem in DROP:
            return f"rejected ({problem}), dropped"
    return f"not sent after {attempts} tries ({problem})"


def send_events(api: httpx.Client, camera_id: str, minutes_ago: float) -> int:
    cameras = api.get("/machine/cameras").raise_for_status().json()["items"]
    camera = next((c for c in cameras if c["id"] == camera_id), None)
    if camera is None:
        print("This machine has no camera with that id. Its cameras:")
        for c in cameras:
            print(f"  {c['id']}  {c['name']}")
        return 1
    if camera["privacy_mode"]:
        print(f"Privacy mode is on for {camera['name']}, so nothing is sent.")
        return 1
    print(f"SIMULATED events for {camera['name']}:")
    start = datetime.now(UTC) - timedelta(minutes=minutes_ago)
    for n, (event_type, (feature, zone_kind, color)) in enumerate(EVENTS.items()):
        zone = next((z for z in camera["zones"] if z["kind"] == zone_kind), None)
        if not camera["ai_features"][feature] or (event_type == "face_obscured" and not camera["face_obscured"]):
            print(f"  {event_type:<14} skipped: this AI feature is off")
            continue
        if zone_kind and zone is None:
            print(f"  {event_type:<14} skipped: draw a zone of the kind '{zone_kind}' first")
            continue
        event = {
            "event_id": str(uuid.uuid4()), "type": event_type, "camera_id": camera_id,
            "occurred_at": (start - timedelta(seconds=n)).isoformat(),
            "confidence": round(0.93 - 0.06 * n, 2), "simulated": True,
        }
        if zone:
            event["zone_id"] = zone["id"]
        if event_type == "loitering":
            event["loitering_seconds"] = 95
        try:
            event["evidence_id"] = upload_snapshot(api, camera_id, color)
        except httpx.HTTPError as exc:  # the event matters more than its picture
            print(f"  {event_type:<14} picture not uploaded: {type(exc).__name__}")
        print(f"  {event_type:<14} {send_event(api, event)}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="SIMULATED on-premises machine (demo only)")
    parser.add_argument("--api", default=os.environ.get("API_BASE_URL", "http://localhost:8000/api/v1"))
    parser.add_argument("--interval", type=float, default=5.0)
    parser.add_argument("--once", action="store_true")
    parser.add_argument("--force", action="append", default=[], metavar="CAMERA_ID=HEALTH",
                        help="override one camera: ok, no_response or auth_failed")
    parser.add_argument("--upload-snapshot", metavar="CAMERA_ID")
    parser.add_argument("--send-events", metavar="CAMERA_ID", help="send one simulated event of every type")
    parser.add_argument("--minutes-ago", type=float, default=0, help="with --send-events: how long ago they happened")
    args = parser.parse_args()

    forced = dict(item.split("=", 1) for item in args.force)
    api = httpx.Client(base_url=args.api, headers={"Authorization": f"Bearer {machine_token()}"}, timeout=15)
    if args.upload_snapshot:
        print(f"Uploaded a placeholder snapshot. Evidence id: {upload_snapshot(api, args.upload_snapshot)}")
        return 0
    if args.send_events:
        return send_events(api, args.send_events, args.minutes_ago)
    print("SIMULATED on-premises machine - reporting camera status (Ctrl+C to stop)")
    print("Do not run it together with the real service (/onprem) for the same property.")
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
