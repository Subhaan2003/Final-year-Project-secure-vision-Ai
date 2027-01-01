"""Only one copy at a time on this computer, and a clean stop from another window."""

import contextlib
import ctypes
import json
import os
import signal
import sys
import tempfile
import time
from pathlib import Path
from typing import IO, Any

from securevision_onprem.mediamtx import CONFIG_FILE

# Tests use their own name, so that they never touch the real service.
NAME = os.environ.get("ONPREM_TEST_INSTANCE", "SecureVisionOnPrem")

ALREADY_EXISTS, ACCESS_DENIED = 183, 5


class InstanceLock:
    """Held while the service runs. Windows releases it by itself when the process ends, also after a crash."""

    def __init__(self) -> None:
        self._held: int | IO[str] | None = None

    def take(self) -> bool:
        if sys.platform == "win32":
            kernel = ctypes.WinDLL("kernel32", use_last_error=True)
            kernel.CreateMutexW.restype = ctypes.c_void_p
            # "Global": also for other Windows accounts on this computer.
            handle = kernel.CreateMutexW(None, False, f"Global\\{NAME}")
            error = ctypes.get_last_error()
            if handle and error == ALREADY_EXISTS:
                kernel.CloseHandle(ctypes.c_void_p(handle))
                return False
            if not handle:
                if error == ACCESS_DENIED:  # another account has it
                    return False
                raise OSError(f"Windows error {error}")
            self._held = handle
            return True
        import fcntl

        file = open(Path(tempfile.gettempdir()) / f"{NAME}.lock", "w")  # noqa: SIM115 - stays open
        try:
            fcntl.flock(file, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            file.close()
            return False
        self._held = file
        return True

    def take_within(self, patience: float) -> bool:
        """is_running() holds the lock for a moment (status.cmd, stop.cmd), so one refusal proves nothing."""
        deadline = time.monotonic() + patience
        while not self.take():
            if time.monotonic() >= deadline:
                return False
            time.sleep(0.1)
        return True

    def release(self) -> None:
        if isinstance(self._held, int):
            if sys.platform == "win32":
                ctypes.WinDLL("kernel32").CloseHandle(ctypes.c_void_p(self._held))
        elif self._held is not None:
            self._held.close()
        self._held = None


def is_running() -> bool:
    lock = InstanceLock()
    free = lock.take()
    lock.release()
    return not free


# --- files: status.json (the service writes, status.cmd reads) and stop.request ---------------------


def write_status(folder: Path, summary: dict[str, Any]) -> None:
    temporary = folder / "status.tmp"
    temporary.write_text(json.dumps(summary, ensure_ascii=False, indent=1), encoding="utf-8")
    with contextlib.suppress(PermissionError):  # status.cmd is reading it right now; the next write comes soon
        temporary.replace(folder / "status.json")


def read_status(folder: Path) -> dict[str, Any] | None:
    try:
        data = json.loads((folder / "status.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def clear_files(folder: Path) -> None:
    for name in ("status.json", "stop.request", CONFIG_FILE):
        (folder / name).unlink(missing_ok=True)


def stop_requested(folder: Path) -> bool:
    return (folder / "stop.request").exists()


def stop_running(folder: Path, patience: float = 25) -> str:
    """Asks the service to stop and waits. Returns what happened, in words."""
    if not is_running():
        return "The service is not running."
    (folder / "stop.request").touch()
    if _ended(patience):
        return "The service has stopped. All camera connections and the public address are closed."
    status = read_status(folder)
    pid = status.get("pid") if status else None
    # The lock is still held, so this process still exists and the number belongs to it.
    if isinstance(pid, int) and is_running():
        os.kill(pid, getattr(signal, "SIGKILL", signal.SIGTERM))  # on Windows SIGTERM also ends it at once
        if _ended(5):
            clear_files(folder)
            return ("The service did not answer, so it was ended. All camera connections and the public address "
                    "are closed.")
    return "The service could not be stopped. It may belong to another Windows account."


def _ended(patience: float) -> bool:
    deadline = time.monotonic() + patience
    while time.monotonic() < deadline:
        if not is_running():
            return True
        time.sleep(0.2)
    return False
