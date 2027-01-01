"""Files of this service, its address and its machine token.

The token is the only secret that is saved: encrypted by Windows (DPAPI), so only the same Windows
account on the same computer can read it. Camera addresses and passwords are never saved.
"""

import ctypes
import os
import sys
from pathlib import Path


def data_folder() -> Path:
    """%LOCALAPPDATA%\\SecureVision\\OnPrem, outside the repository."""
    own = os.environ.get("ONPREM_DATA_DIR")
    if own:
        folder = Path(own)
    elif sys.platform == "win32":
        folder = Path(os.environ["LOCALAPPDATA"]) / "SecureVision" / "OnPrem"
    else:
        folder = Path.home() / ".local" / "share" / "securevision-onprem"
    folder.mkdir(parents=True, exist_ok=True)
    return folder


class _Blob(ctypes.Structure):
    _fields_ = (("size", ctypes.c_ulong), ("data", ctypes.POINTER(ctypes.c_char)))


def _dpapi(function: str, data: bytes) -> bytes:
    """Windows encrypts or decrypts for the current account."""
    if sys.platform != "win32":
        raise OSError("The machine token can only be saved on Windows. Use the variable MACHINE_TOKEN.")
    source = _Blob(len(data), ctypes.cast(ctypes.create_string_buffer(data, len(data)), ctypes.POINTER(ctypes.c_char)))
    result = _Blob()
    no_windows = 1  # never ask the user anything
    if not getattr(ctypes.windll.crypt32, function)(ctypes.byref(source), None, None, None, None, no_windows,
                                                    ctypes.byref(result)):
        raise OSError("Windows could not protect or read the machine token.")
    try:
        return ctypes.string_at(result.data, result.size)
    finally:
        ctypes.windll.kernel32.LocalFree(ctypes.cast(result.data, ctypes.c_void_p))


def save(address: str, token: str) -> None:
    folder = data_folder()
    (folder / "token.bin").write_bytes(_dpapi("CryptProtectData", token.encode()))
    (folder / "address.txt").write_text(address + "\n", encoding="utf-8")


def load() -> tuple[str, str]:
    """(address, token). The variables ONPREM_API_URL and MACHINE_TOKEN win; they are for tests."""
    folder = data_folder()
    address, token = os.environ.get("ONPREM_API_URL", ""), os.environ.get("MACHINE_TOKEN", "")
    try:
        address = address or (folder / "address.txt").read_text(encoding="utf-8").strip()
        token = token or _dpapi("CryptUnprotectData", (folder / "token.bin").read_bytes()).decode()
    except FileNotFoundError:
        raise ValueError("This computer is not set up yet. Run setup.cmd first.") from None
    except (OSError, UnicodeDecodeError):
        raise ValueError("The saved machine token cannot be read with this Windows account. "
                         "Run setup.cmd again.") from None
    return address, token
