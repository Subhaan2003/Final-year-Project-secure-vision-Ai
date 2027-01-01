"""Downloads MediaMTX (the streaming gateway) into onprem/.tools and checks that the file is the right one.

setup.cmd runs it: python -m securevision_onprem.get_mediamtx
In the automated tests a second MediaMTX also plays the role of the cameras.
"""

import hashlib
import io
import sys
import tarfile
import urllib.request
import zipfile
from pathlib import Path

VERSION = "1.23.0"
# From the checksums.sha256 file of the official release.
FILES = {
    "win32": ("windows_amd64.zip", "4bd2a2d5347c9644faa1479aacfb6bd7d376870f4b27a60de829ac8d3c5a1534"),
    "linux": ("linux_amd64.tar.gz", "cd82c51ba450f2a495a54e3a2780c63cfe06fc2686ef453171b71759f1c30bbc"),
}
FOLDER = Path(__file__).resolve().parent.parent / ".tools" / f"mediamtx-{VERSION}"
PROGRAM = FOLDER / ("mediamtx.exe" if sys.platform == "win32" else "mediamtx")


def main() -> int:
    if PROGRAM.exists():
        print(f"MediaMTX {VERSION} is already there.")
        return 0
    if sys.platform not in FILES:
        print("MediaMTX is only set up here for Windows and Linux (64-bit).")
        return 1
    name, expected = FILES[sys.platform]
    address = f"https://github.com/bluenviron/mediamtx/releases/download/v{VERSION}/mediamtx_v{VERSION}_{name}"
    print(f"Downloading MediaMTX {VERSION}...")
    with urllib.request.urlopen(address, timeout=120) as answer:
        data = answer.read()
    if hashlib.sha256(data).hexdigest() != expected:
        print("The downloaded file is not the official one (wrong checksum). Nothing was saved.")
        return 1
    # Only the program itself is taken out of the archive.
    if name.endswith(".zip"):
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            program = archive.read(PROGRAM.name)
    else:
        with tarfile.open(fileobj=io.BytesIO(data)) as archive:
            file = archive.extractfile(PROGRAM.name)
            assert file is not None  # noqa: S101
            program = file.read()
    FOLDER.mkdir(parents=True, exist_ok=True)
    PROGRAM.write_bytes(program)
    PROGRAM.chmod(0o755)
    print(f"Saved in {FOLDER}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
