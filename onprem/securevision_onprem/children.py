"""Other programs (MediaMTX, Tailscale) that this service starts. They end together with the service, also
when it crashes or is killed: the operating system takes care of that."""

import ctypes
import signal
import subprocess
import sys
from collections.abc import Sequence
from ctypes import wintypes
from pathlib import Path

_job: int | None = None  # stays open until this process ends


class _Limits(ctypes.Structure):
    """JOBOBJECT_EXTENDED_LIMIT_INFORMATION"""

    _fields_ = (("times", ctypes.c_int64 * 2), ("flags", wintypes.DWORD), ("sizes", ctypes.c_size_t * 2),
                ("active", wintypes.DWORD), ("affinity", ctypes.c_size_t), ("classes", wintypes.DWORD * 2),
                ("io", ctypes.c_uint64 * 6), ("memory", ctypes.c_size_t * 4))


def _tie_to_this_process() -> None:
    """Windows: a "job" that kills everything in it when its last handle closes, so when we end."""
    global _job
    if sys.platform != "win32" or _job is not None:
        return
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateJobObjectW.restype = kernel.GetCurrentProcess.restype = wintypes.HANDLE
    kernel.SetInformationJobObject.argtypes = (wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD)
    kernel.AssignProcessToJobObject.argtypes = (wintypes.HANDLE, wintypes.HANDLE)
    job = kernel.CreateJobObjectW(None, None)
    kill_on_close, extended_limits = 0x2000, 9
    limits = _Limits(flags=kill_on_close)
    # This process is in the job too, so every program it starts is in it from its first moment.
    if (not job or not kernel.SetInformationJobObject(job, extended_limits, ctypes.byref(limits), ctypes.sizeof(limits))
            or not kernel.AssignProcessToJobObject(job, kernel.GetCurrentProcess())):
        raise OSError(f"Windows error {ctypes.get_last_error()}")
    _job = job


def _die_with_parent() -> None:
    """Linux (tests only): runs in the new process before the program starts."""
    set_parent_death_signal = 1
    ctypes.CDLL(None).prctl(set_parent_death_signal, getattr(signal, "SIGKILL", 9))


def start(command: Sequence[str | Path]) -> subprocess.Popen[bytes]:
    """Starts a program without a window. Its output is thrown away: it may contain addresses.
    On Linux, call this from a thread that lives as long as the program."""
    _tie_to_this_process()
    if sys.platform == "win32":
        return subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,  # noqa: S603
                                stderr=subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW)
    return subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,  # noqa: S603
                            stderr=subprocess.DEVNULL, preexec_fn=_die_with_parent)


def ask(command: Sequence[str | Path], timeout: float) -> str | None:
    """Runs a short command and returns what it says, or None if it fails."""
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)  # Windows only
    try:
        done = subprocess.run(command, stdin=subprocess.DEVNULL, capture_output=True, timeout=timeout,  # noqa: S603
                              encoding="utf-8", errors="replace", creationflags=flags, check=False)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return done.stdout if done.returncode == 0 else None


def end(process: subprocess.Popen[bytes]) -> None:
    if process.poll() is None:
        process.kill()
    process.wait(10)
