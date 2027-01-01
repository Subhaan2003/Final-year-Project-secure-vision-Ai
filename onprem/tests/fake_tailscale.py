"""Plays the Tailscale program in the tests: fake_tailscale.py <folder> <arguments of the real program>.

Like the real one, `funnel` without --bg keeps the address open only while the program runs.
"""

import json
import os
import sys
import time
from pathlib import Path


def lives(pid: int) -> bool:
    if sys.platform == "win32":
        import ctypes
        handle = ctypes.windll.kernel32.OpenProcess(0x1000, False, pid)
        code = ctypes.c_ulong()
        alive = bool(handle) and bool(ctypes.windll.kernel32.GetExitCodeProcess(handle, ctypes.byref(code)))
        ctypes.windll.kernel32.CloseHandle(handle)
        return alive and code.value == 259
    try:
        os.kill(pid, 0)
    except OSError:
        return False
    return not Path(f"/proc/{pid}/stat").read_text().rpartition(")")[2].startswith(" Z")


def main(folder: Path, *args: str) -> int:
    settings = json.loads((folder / "tailscaled.json").read_text())
    if args == ("status", "--json", "--peers=false"):
        print(json.dumps(settings["status"]))
    elif args == ("funnel", "status", "--json"):
        open_now = {}
        for file in folder.glob("*.funnel"):
            if lives(int(file.stem)):
                open_now[file.stem] = json.loads(file.read_text())
            else:
                file.unlink(missing_ok=True)  # its number may soon belong to another program
        print(json.dumps({"Foreground": open_now} if open_now else {}))
    elif args[:3] == ("funnel", "--yes", "--https=443") and len(args) == 4:
        if settings["busy"]:
            print("error: foreground already exists under this port", file=sys.stderr)
            return 1
        name = settings["status"]["Self"]["DNSName"].rstrip(".") + ":443"
        temporary = folder / f"{os.getpid()}.new"
        temporary.write_text(json.dumps({"Web": {name: {"Handlers": {"/": {"Proxy": args[3]}}}}, "AllowFunnel": {name: True}}))
        temporary.replace(folder / f"{os.getpid()}.funnel")
        print("Available on the internet:\n\nPress Ctrl+C to exit.", flush=True)
        while True:
            time.sleep(1)
    else:
        print(f"unknown: {args}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main(Path(sys.argv[1]), *sys.argv[2:]))
