"""setup, run, stop and status as real programs, and a search for secrets in everything they write."""

import base64
import json
import os
import signal
import subprocess
import sys
import time
import uuid
from collections.abc import Iterator
from pathlib import Path
from urllib.parse import quote

import httpx
import pytest

from securevision_onprem import instance, settings
from securevision_onprem.__main__ import cmd_setup
from securevision_onprem.api import check_address
from tests.conftest import (
    PASSWORD,
    TOKEN,
    USER,
    CameraServer,
    FakeBackend,
    FakeTailscale,
    free_port,
    programs,
    wait_for,
)

GATE = "11111111-1111-4111-8111-111111111111"

ROOT = Path(__file__).resolve().parent.parent


class Program:
    def __init__(self, folder: Path, port: int, tailscale: FakeTailscale) -> None:
        self.folder, self.tailscale = folder / "data", tailscale
        # Its own lock name and folder: a real service on this computer is never touched.
        self.env = os.environ | {"ONPREM_DATA_DIR": str(self.folder), "MACHINE_TOKEN": TOKEN,
                                 "ONPREM_TEST_INSTANCE": f"onprem-test-{uuid.uuid4().hex}",
                                 "ONPREM_API_URL": f"http://127.0.0.1:{port}",
                                 "ONPREM_TEST_TAILSCALE": json.dumps(tailscale.command)}
        self.output = folder / "output.txt"
        self.started: list[subprocess.Popen[bytes]] = []

    def start(self) -> subprocess.Popen[bytes]:
        with self.output.open("ab") as out:
            process = subprocess.Popen([sys.executable, "-m", "securevision_onprem", "run"], cwd=ROOT, env=self.env,
                                       stdout=out, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL)
        self.started.append(process)
        return process

    def helpers(self) -> dict[int, str]:
        """MediaMTX and Tailscale, as far as this copy of the service started them."""
        return programs(str(self.folder / "mediamtx.json")) | {
            pid: line for pid, line in programs(str(self.tailscale.folder)).items() if "--https=443" in line}

    def __call__(self, command: str, **extra: str) -> tuple[int, str]:
        done = subprocess.run([sys.executable, "-m", "securevision_onprem", command], cwd=ROOT, env=self.env | extra,
                              capture_output=True, encoding="utf-8", timeout=60, stdin=subprocess.DEVNULL)
        return done.returncode, done.stdout + done.stderr


@pytest.fixture
def program(tmp_path: Path, backend: FakeBackend, tailscale: FakeTailscale) -> Iterator[Program]:
    p = Program(tmp_path, backend.port, tailscale)
    yield p
    for process in p.started:
        if process.poll() is None:
            p("stop")
            process.kill()
            process.wait()


def test_start_one_copy_status_stop_and_no_secrets(own_cameras: CameraServer, backend: FakeBackend, program: Program) -> None:
    own_cameras.start("small", "h265")
    backend.add("Front gate", own_cameras.connection("small"), camera_id=GATE)
    backend.add("Wrong password", own_cameras.connection("small", "Wr0ng-Secret"))
    backend.add("New camera", own_cameras.connection("h265"))
    backend.add("Nothing there", own_cameras.connection("nothing-here"))
    assert program("status") == (1, "The service is NOT running. Start it with start.cmd.\n")
    assert program("stop") == (0, "The service is not running.\n")

    first = program.start()
    wait_for(lambda: len(backend.last()) == 4)
    backend.add_job("j", GATE, own_cameras.connection("small", "Wr0ng-Secret"), "connection_change")
    wait_for(lambda: backend.result("j"))

    code, text = program("run")  # a second copy
    assert code == 3 and "already running" in text and first.poll() is None

    def status() -> str:
        return program("status")[1]

    wait_for(lambda: "Front gate: Receiving video" in status())
    text = status()
    assert "Backend: Connected" in text and "Wrong password: The camera rejected the username or password." in text
    assert "New camera: The camera sends H.265." in text
    assert own_cameras.viewers() == 1

    # Somebody watches, so MediaMTX and Tailscale are busy too.
    gate = wait_for(program.tailscale.public, what="public address")
    watching, guess = backend.watch(GATE), "b" * 43 + "." + "c" * 32
    def ask(what: str, token: str) -> httpx.Response:
        return httpx.get(f"{gate}/cameras/{GATE}/{what}", headers={"Authorization": f"Bearer {token}"})
    wait_for(lambda: ask("session", watching).text == '{"state": "live"}')
    assert ask("video.m3u8", watching).is_success and ask("picture.jpg", watching).is_success
    assert ask("session", guess).status_code == 401
    assert own_cameras.viewers() == 2
    running = program.helpers()
    assert sum("mediamtx" in line.lower().split("mediamtx.json")[0] for line in running.values()) == 1
    text += status() + "".join(running.values()) + (program.folder / "mediamtx.json").read_text(encoding="utf-8")
    assert "Live video: The public address does not answer yet." in text  # its name exists only in this test

    started = time.monotonic()
    assert program("stop") == (0, "The service has stopped. All camera connections and the public address are closed.\n")
    assert time.monotonic() - started < 15
    assert first.wait(5) == 0
    wait_for(lambda: own_cameras.viewers() == 0, seconds=2)
    assert program("status")[0] == 1
    assert program.helpers() == {} and program.tailscale.public() is None

    written = program.output.read_text(encoding="utf-8", errors="replace") + text
    files = [f for f in program.folder.rglob("*") if f.is_file()]
    assert [f.name for f in files] == ["onprem.log"]  # status.json and stop.request are gone
    written += files[0].read_text(encoding="utf-8")
    assert "Front gate: Receiving video" in written  # we really looked at the log
    for secret in (TOKEN, PASSWORD, "Wr0ng-Secret", watching, guess):
        for form in (secret, quote(secret, safe=""), quote(secret), base64.b64encode(secret.encode()).decode()):
            assert form not in written
    assert "rtsp://" not in written and str(own_cameras.port) not in written
    assert base64.b64encode(f"{USER}:{PASSWORD}".encode()).decode() not in written
    assert "Traceback" not in written

    again = program.start()  # it can start again
    wait_for(lambda: program("status")[0] == 0)
    assert program("stop")[0] == 0 and again.wait(5) == 0


def service_pid(program: Program) -> int:
    """In a Windows venv the real Python is a child of the program we started."""
    wait_for(lambda: (program.folder / "status.json").exists())
    return int((program.folder / "status.json").read_text(encoding="utf-8").split('"pid": ')[1].split(",")[0])


def test_a_crash_releases_the_lock_and_leaves_nothing_behind(own_cameras: CameraServer, backend: FakeBackend,
                                                             program: Program) -> None:
    own_cameras.start("small")
    backend.add("Front gate", own_cameras.connection("small"), camera_id=GATE)
    program.start()
    wait_for(program.tailscale.public)
    before = program.helpers()
    assert len(before) >= 2
    os.kill(service_pid(program), getattr(signal, "SIGKILL", signal.SIGTERM))
    wait_for(lambda: program("status")[0] == 1)
    wait_for(lambda: program.helpers() == {}, seconds=5, what="MediaMTX and Tailscale ended too")
    assert program.tailscale.public() is None
    wait_for(lambda: own_cameras.viewers() == 0, seconds=2)
    program.start()
    wait_for(lambda: len(program.helpers()) == len(before), what="MediaMTX and Tailscale run again")
    assert program.tailscale.public() and program("status")[0] == 0


def freeze(pid: int) -> None:
    if sys.platform == "win32":
        import ctypes
        handle = ctypes.windll.kernel32.OpenProcess(0x0800, False, pid)  # only the right to suspend
        assert ctypes.windll.ntdll.NtSuspendProcess(handle) == 0
        ctypes.windll.kernel32.CloseHandle(handle)
    else:
        os.kill(pid, signal.SIGSTOP)


def test_stop_ends_a_frozen_service(program: Program, monkeypatch: pytest.MonkeyPatch) -> None:
    process = program.start()
    wait_for(program.tailscale.public)
    freeze(service_pid(program))
    monkeypatch.setattr(instance, "NAME", program.env["ONPREM_TEST_INSTANCE"])
    assert "so it was ended" in instance.stop_running(program.folder, patience=1)
    process.wait(5)
    assert list(program.folder.glob("*.json")) == []
    wait_for(lambda: program.helpers() == {} and program.tailscale.public() is None, seconds=8)
    program.start()
    wait_for(lambda: program("status")[0] == 0)


def test_not_set_up(program: Program) -> None:
    code, text = program("run", MACHINE_TOKEN="", ONPREM_API_URL="")
    assert (code, text) == (1, "This computer is not set up yet. Run setup.cmd first.\n")


@pytest.mark.skipif(sys.platform != "win32", reason="Windows encrypts the token")
def test_saved_token_is_encrypted(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ONPREM_DATA_DIR", str(tmp_path))
    monkeypatch.delenv("MACHINE_TOKEN", raising=False)
    monkeypatch.delenv("ONPREM_API_URL", raising=False)
    settings.save("https://api.example.com/api/v1", TOKEN)
    assert TOKEN.encode() not in b"".join(f.read_bytes() for f in tmp_path.iterdir())
    assert settings.load() == ("https://api.example.com/api/v1", TOKEN)
    (tmp_path / "token.bin").write_bytes(b"something else")
    with pytest.raises(ValueError, match=r"Run setup\.cmd again"):
        settings.load()


@pytest.mark.skipif(sys.platform != "win32", reason="Windows encrypts the token")
def test_setup(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str], backend: FakeBackend) -> None:
    monkeypatch.setenv("ONPREM_DATA_DIR", str(tmp_path))
    monkeypatch.setattr(instance, "NAME", f"onprem-test-{uuid.uuid4().hex}")
    address = f"http://127.0.0.1:{backend.port}"

    def setup(address: str, token: str) -> tuple[int, str]:
        monkeypatch.setattr("builtins.input", lambda _: address)
        monkeypatch.setattr("getpass.getpass", lambda _: token)
        return cmd_setup(), capsys.readouterr().out

    for address_, token, problem in ((address, "wrong", "does not accept the machine token"), (address, "", "not a machine token"),
                                     ("http://example.com", TOKEN, "must start with https"),
                                     (f"http://127.0.0.1:{free_port()}", TOKEN, "cannot be reached")):
        code, text = setup(address_, token)
        assert code == 1 and problem in text and list(tmp_path.iterdir()) == []  # nothing is saved
    code, text = setup(address, f" {TOKEN} ")
    assert code == 0 and "0 cameras" in text and TOKEN not in text
    monkeypatch.delenv("MACHINE_TOKEN", raising=False)
    monkeypatch.delenv("ONPREM_API_URL", raising=False)
    assert settings.load() == (f"{address}/api/v1", TOKEN)
    # Again, with Enter: the saved values stay. But the saved token never goes to another address.
    code, text = setup("", "")
    assert code == 0 and "Press Enter to keep" in text and settings.load() == (f"{address}/api/v1", TOKEN)
    assert "not a machine token" in setup("https://api.example.com", "")[1]
    lock = instance.InstanceLock()
    assert lock.take() and "Run stop.cmd first" in setup(address, TOKEN)[1]
    lock.release()


@pytest.mark.parametrize(("good", "expected"), [
    ("https://api.example.com/", "https://api.example.com/api/v1"),
    (" https://api.example.com/api/v1 ", "https://api.example.com/api/v1"),
    ("http://localhost:8000", "http://localhost:8000/api/v1"),
])
def test_address(good: str, expected: str) -> None:
    assert check_address(good) == expected


@pytest.mark.parametrize("bad", ["", "api.example.com", "http://api.example.com", "http://localhost.evil.com",
                                 "https://user:pw@api.example.com", "https://[bad", "ftp://localhost"])
def test_address_must_be_https(bad: str) -> None:
    with pytest.raises(ValueError, match="address"):
        check_address(bad)


def test_log_hides_secrets_even_if_the_code_makes_a_mistake(tmp_path: Path) -> None:
    import logging

    from securevision_onprem.logs import SafeFormatter
    line = SafeFormatter(TOKEN).format(logging.LogRecord(
        "x", logging.INFO, "", 1, f"open rtsp://u:{quote(PASSWORD)}@10.0.0.1/a failed, token {TOKEN}, Bearer abc", None, None))
    assert line.endswith("open <hidden> failed, token <hidden>, <hidden>")
