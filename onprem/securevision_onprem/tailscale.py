"""The public https address, made by Tailscale Funnel. Without Tailscale there is no live video, and everything
else keeps working.

Funnel runs as a child program in the foreground. Tailscale closes the public address by itself as soon as
that program ends, so the address is also gone after a crash.
"""

import json
import logging
import os
import shutil
import subprocess
import sys
import threading
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx

from securevision_onprem import children

log = logging.getLogger(__name__)

NOT_INSTALLED = "Tailscale is not installed on this computer (see README, \"Live video\")."
NOT_RUNNING = "Tailscale is not running. Start the Tailscale app."
NOT_SIGNED_IN = "Nobody is signed in to Tailscale on this computer. Open the Tailscale app and sign in."
SWITCHED_OFF = "Tailscale is switched off. Open the Tailscale app and choose Connect."
NO_HTTPS = ("HTTPS is off for your Tailscale account. Open https://login.tailscale.com/admin/dns and turn on MagicDNS "
            "and HTTPS Certificates.")
NO_FUNNEL = ("Funnel is not allowed yet for this computer. Run this once in a terminal and open the link it shows: "
             "tailscale funnel 443")
FUNNEL_FAILED = ("Tailscale could not open the public address. Another program may use it: run "
                 "\"tailscale funnel status\" in a terminal.")
NO_ANSWER_YET = "The public address does not answer yet. The first time this can take 10 minutes."


@dataclass(frozen=True)
class Pace:
    """Seconds."""

    look: float = 15
    # The program must run this long before the address counts as open.
    settle: float = 2
    command: float = 10


def find_tailscale() -> list[str] | None:
    test = os.environ.get("ONPREM_TEST_TAILSCALE")  # a stand-in for the tests
    if test is not None:
        return list(json.loads(test)) or None
    found = shutil.which("tailscale")
    if not found and sys.platform == "win32":
        path = Path(os.environ.get("PROGRAMFILES", r"C:\Program Files")) / "Tailscale" / "tailscale.exe"
        found = str(path) if path.exists() else None
    return [found] if found else None


def look_at(status: dict[str, Any]) -> tuple[str | None, str | None]:
    """(host name, None) when Funnel can be used, or (None, what is missing)."""
    state = status.get("BackendState")
    if state in ("NeedsLogin", "NeedsMachineAuth", "NoState"):
        return None, NOT_SIGNED_IN
    if state != "Running":
        return None, SWITCHED_OFF if state == "Stopped" else NOT_RUNNING
    me = status.get("Self") or {}
    allowed = set(me.get("CapMap") or {}) | set(me.get("Capabilities") or [])
    name = str(me.get("DNSName") or "").rstrip(".").lower()
    if "https" not in allowed or not name:
        return None, NO_HTTPS
    return (name, None) if "funnel" in allowed else (None, NO_FUNNEL)


class PublicAddress:
    """Keeps the address open while the service runs. `address` is None while it is not open."""

    def __init__(self, gate_port: int, hello: str, on_change: Callable[[], None],
                 command: Sequence[str] | None, pace: Pace | None = None) -> None:
        self.address: str | None = None
        self.problem: str | None = "Opening the public address…"
        self._port = gate_port
        self._hello = hello  # what our own gate answers, to be sure that the address leads to us
        self._on_change = on_change
        self._command = command
        self._pace = pace or Pace()
        self._answers = False
        self._stop = threading.Event()
        self._funnel: subprocess.Popen[bytes] | None = None
        self._thread = threading.Thread(target=self._run, name="tailscale", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self._thread.join(self._pace.command * 2 + 5)

    def _set(self, address: str | None, problem: str | None) -> None:
        if (address, problem) == (self.address, self.problem) or self._stop.is_set():
            return
        self.address, self.problem = address, problem
        if problem:
            log.warning("No live video: %s", problem) if address is None else log.info(problem)
        else:
            log.info("Live video is ready. The public address is open.")
        self._on_change()

    def _run(self) -> None:
        try:
            while not self._stop.is_set():
                self._set(*self._step())
                self._stop.wait(self._pace.look)
        finally:
            self._close()

    def _step(self) -> tuple[str | None, str | None]:
        if not self._command:
            return None, NOT_INSTALLED
        text = children.ask([*self._command, "status", "--json", "--peers=false"], self._pace.command)
        try:
            host, problem = look_at(json.loads(text or ""))
        except (ValueError, AttributeError, TypeError):
            host, problem = None, NOT_RUNNING
        if host is None:
            self._close()
            return None, problem
        if self._funnel is None or self._funnel.poll() is not None:
            self._answers = False
            self._funnel = children.start([*self._command, "funnel", "--yes", "--https=443",
                                           f"http://127.0.0.1:{self._port}"])
            self._stop.wait(self._pace.settle)
        if self._funnel.poll() is not None:
            return None, FUNNEL_FAILED
        address = f"https://{host}"
        # Asking also makes Tailscale fetch the certificate, so the first viewer does not have to wait for it.
        self._answers = self._answers or self._reaches_us(address)
        return address, None if self._answers else NO_ANSWER_YET

    def _reaches_us(self, address: str) -> bool:
        try:
            return httpx.get(f"{address}/hello", timeout=self._pace.command).text == self._hello
        except httpx.HTTPError:
            return False

    def _close(self) -> None:
        """Ends the program and looks whether Tailscale really closed the address."""
        if self._funnel is None or not self._command:
            return
        children.end(self._funnel)
        self._funnel = None
        deadline = time.monotonic() + 3
        while time.monotonic() < deadline:
            settings = children.ask([*self._command, "funnel", "status", "--json"], self._pace.command)
            if settings is None or f"127.0.0.1:{self._port}" not in settings:
                return
            time.sleep(0.2)
        log.warning("Tailscale still shows the public address. To close it, run: tailscale funnel reset")
