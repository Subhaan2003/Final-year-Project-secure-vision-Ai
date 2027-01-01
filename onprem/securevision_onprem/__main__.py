"""Commands. On Windows use setup.cmd, start.cmd, stop.cmd and status.cmd.

    python -m securevision_onprem setup | run | stop | status
"""

import argparse
import getpass
import logging
import os
import signal
import sys
import threading

from securevision_onprem import VERSION, instance, settings
from securevision_onprem.api import ApiProblem, BackendApi, check_address
from securevision_onprem.detection import create_detector
from securevision_onprem.get_mediamtx import PROGRAM
from securevision_onprem.live import LiveVideo
from securevision_onprem.logs import set_up_logs
from securevision_onprem.service import Service
from securevision_onprem.tailscale import find_tailscale

log = logging.getLogger("securevision_onprem")
ALREADY_RUNNING = 3


def cmd_setup() -> int:
    if instance.is_running():
        print("The service is running. Run stop.cmd first.")
        return 1
    print("Setup of the on-premises service.\n")
    try:
        old_address, old_token = settings.load()
        print("It is already set up. Press Enter to keep a saved value.\n")
    except ValueError:
        old_address = old_token = ""
    try:
        address = check_address(input("Address of the backend API (https://...): ").strip() or old_address)
    except ValueError as exc:
        print(exc)
        return 1
    print("\nNow paste the machine token and press Enter. You will not see it.")
    print("(Pasting does not work? Click the right mouse button in this window.)")
    token = getpass.getpass("Machine token: ").strip()
    if not token and address == old_address:  # never send the saved token to a new address
        token = old_token
    if not token.isascii() or not token or " " in token:
        print("This is not a machine token. Nothing was saved.")
        return 1
    api = BackendApi(address, token)
    try:
        cameras = api.cameras()
    except ApiProblem as problem:
        print(f"\n{problem}\nNothing was saved.")
        return 1
    finally:
        api.close()
    settings.save(address, token)
    print(f"\nSaved. The token is encrypted for your Windows account. The backend knows {len(cameras)} "
          f"{'camera' if len(cameras) == 1 else 'cameras'} at this property.\nStart the service with start.cmd.")
    return 0


def cmd_run() -> int:
    lock = instance.InstanceLock()
    if not lock.take_within(2):
        print("The service is already running on this computer. Only one copy may run at a time.\n"
              "See it with status.cmd, or end it with stop.cmd.")
        return ALREADY_RUNNING
    try:
        address, token = settings.load()
        api = BackendApi(address, token)
    except ValueError as exc:
        print(exc)
        return 1
    folder = settings.data_folder()
    instance.clear_files(folder)
    set_up_logs(folder, token)

    stop = threading.Event()
    for name in ("SIGINT", "SIGTERM", "SIGBREAK"):
        if hasattr(signal, name):
            signal.signal(getattr(signal, name), lambda *_: stop.set())
    service = Service(api, create_detector(), live=LiveVideo(api, token, folder, PROGRAM, find_tailscale()))
    log.info("Secure Vision AI on-premises service %s started. Stop it with stop.cmd.", VERSION)
    service.start()
    while not stop.wait(0.5) and not instance.stop_requested(folder):
        instance.write_status(folder, {"pid": os.getpid(), "version": VERSION, **service.summary()})
    log.info("Stopping…")
    clean = service.stop()
    api.close()
    log.info("Stopped. All camera connections and the public address are closed." if clean
             else "Stopped. A camera did not answer, so its connection was cut.")
    instance.clear_files(folder)
    logging.shutdown()
    sys.stdout.flush()
    # A connection test may still wait for a camera. Ending the process closes that connection too,
    # and releases the lock.
    os._exit(0)


def cmd_stop() -> int:
    text = instance.stop_running(settings.data_folder())
    print(text)
    return 1 if "could not" in text else 0


def cmd_status() -> int:
    if not instance.is_running():
        print("The service is NOT running. Start it with start.cmd.")
        return 1
    status = instance.read_status(settings.data_folder())
    if status is None:
        print("The service is running, but there is no status yet (or it belongs to another Windows account).")
        return 0
    print(f"The service is running ({status['version']}).\nBackend: {status['backend']}\n"
          f"Live video: {status.get('live_video')}\n")
    for camera in status["cameras"]:
        print(f"  {camera['name']}: {camera['state']}")
    if not status["cameras"]:
        print("  No cameras yet. Add them in the web app.")
    return 0


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):  # camera names may have any letters
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(prog="securevision_onprem", description="Secure Vision AI on-premises service")
    commands = {"setup": cmd_setup, "run": cmd_run, "stop": cmd_stop, "status": cmd_status}
    parser.add_argument("command", choices=commands)
    try:
        return commands[parser.parse_args().command]()
    except (EOFError, KeyboardInterrupt):  # Ctrl+C or no keyboard, e.g. during setup
        print("\nCancelled.")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
