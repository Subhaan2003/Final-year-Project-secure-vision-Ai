"""Who may watch: checks the 5-minute live-view tokens of the web app (LM-04), and slows down guessing."""

import hashlib
import hmac
import ipaddress
import re
import threading
import time
from dataclasses import dataclass, field

from securevision_onprem.api import ApiProblem, BackendApi

_SHAPE = re.compile(r"[A-Za-z0-9_-]{43}\.[0-9a-f]{32}")


@dataclass(frozen=True)
class Rules:
    """Seconds, except `wrong_tokens`."""

    # A yes of the backend counts this long, so access ends about this soon after a sign-out.
    check_again: float = 10
    # If the backend cannot be reached: its last yes counts this long.
    without_backend: float = 30
    backend_retry: float = 3
    # Wrong tokens from one internet address in `window` before it gets only "too many".
    wrong_tokens: int = 20
    window: float = 60


@dataclass
class _Known:
    """What the backend said about one token."""

    lock: threading.Lock = field(default_factory=threading.Lock)
    viewer: str | None = None
    reason: str | None = None  # why not: "invalid" or "privacy"
    checked: float = float("-inf")  # the last answer of the backend
    tried: float = float("-inf")
    ends: float = float("inf")


class Denied(Exception):
    """`reason`: invalid, privacy or unknown (the backend cannot be asked)."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


class TokenCheck:
    def __init__(self, api: BackendApi, machine_token: str, rules: Rules) -> None:
        self._api = api
        self._key = hashlib.sha256(machine_token.encode()).hexdigest().encode()
        self._rules = rules
        self._known: dict[str, _Known] = {}
        self._lock = threading.Lock()

    def is_signed(self, token: str, camera_id: str) -> bool:
        """Only the backend can make such a token, and it fits only this camera. Costs nothing, so made-up
        tokens never reach the backend."""
        if not _SHAPE.fullmatch(token):
            return False
        value, _, signature = token.partition(".")
        right = hmac.new(self._key, f"live:{camera_id}:{value}".encode(), hashlib.sha256).hexdigest()[:32]
        return hmac.compare_digest(right, signature)

    def viewer(self, token: str, camera_id: str) -> str:
        """Who has this (signed) token. Raises Denied. Asks the backend at most once per `check_again`."""
        with self._lock:
            self._forget_old()
            known = self._known.setdefault(token, _Known())
        with known.lock:  # many requests at once: only one of them asks
            now = time.monotonic()
            fresh = now - known.checked < self._rules.check_again
            final = known.reason == "invalid" or now >= known.ends
            if not fresh and not final and now - known.tried >= self._rules.backend_retry:
                self._ask(known, token, camera_id)
                now = known.tried = time.monotonic()
            if known.reason == "invalid" or now >= known.ends:
                raise Denied("invalid")
            if now - known.checked >= max(self._rules.without_backend, self._rules.check_again):
                raise Denied("unknown")
            if known.reason or known.viewer is None:
                raise Denied(known.reason or "unknown")
            return known.viewer

    def _ask(self, known: _Known, token: str, camera_id: str) -> None:
        try:
            answer = self._api.stream_access(token, camera_id)
        except ApiProblem:
            return
        known.checked = time.monotonic()
        known.viewer = answer.viewer
        known.reason = None if answer.allowed and answer.viewer else answer.reason or "invalid"
        if answer.allowed:
            known.ends = known.checked + answer.expires_in

    def _forget_old(self) -> None:
        """A token lives 5 minutes. After 10 the backend may be asked about it again."""
        if len(self._known) > 50:
            now = time.monotonic()
            self._known = {t: k for t, k in self._known.items() if now - max(k.checked, k.tried) < 600}


class WrongTokens:
    """Counts wrong tokens per internet address."""

    LARGEST = 2000

    def __init__(self, rules: Rules) -> None:
        self._rules = rules
        self._seen: dict[str, tuple[float, int]] = {}
        self._lock = threading.Lock()

    def too_many(self, address: str) -> bool:
        """Call it for every wrong token."""
        try:  # one home or server often has a whole /64 block of IPv6 addresses
            if ":" in address:
                address = str(ipaddress.ip_network(f"{address}/64", strict=False))
        except ValueError:
            address = "?"
        now = time.monotonic()
        with self._lock:
            since, count = self._seen.get(address, (now, 0))
            if now - since >= self._rules.window:
                since, count = now, 0
            if len(self._seen) >= self.LARGEST and address not in self._seen:
                self._seen.clear()  # a very large attack: start again instead of using more memory
            self._seen[address] = (since, count + 1)
            return count >= self._rules.wrong_tokens
