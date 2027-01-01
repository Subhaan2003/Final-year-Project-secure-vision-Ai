"""Log file and window. The code never logs addresses or secrets; this removes them if it ever did."""

import logging
import re
import sys
import threading
from logging.handlers import RotatingFileHandler
from pathlib import Path
from types import TracebackType

_SECRETS = re.compile(r"(?:rtsps?://|Bearer\s+|Basic\s+|Digest\s+|password\s*[=:]\s*)\S+", re.IGNORECASE)


class SafeFormatter(logging.Formatter):
    def __init__(self, token: str) -> None:
        super().__init__("%(asctime)s %(levelname)-7s %(message)s", "%Y-%m-%d %H:%M:%S")
        self._token = token

    def format(self, record: logging.LogRecord) -> str:
        text = super().format(record)
        if self._token:
            text = text.replace(self._token, "<hidden>")
        return _SECRETS.sub("<hidden>", text)


def set_up_logs(folder: Path, token: str) -> None:
    formatter = SafeFormatter(token)
    file = RotatingFileHandler(folder / "onprem.log", maxBytes=1_000_000, backupCount=3, encoding="utf-8")
    handlers: list[logging.Handler] = [file, logging.StreamHandler(sys.stdout)]
    for handler in handlers:
        handler.setFormatter(formatter)
    logging.basicConfig(level=logging.INFO, handlers=handlers, force=True)
    for noisy in ("httpx", "httpcore", "libav"):
        logging.getLogger(noisy).setLevel(logging.ERROR)
    sys.excepthook = _report_crash
    threading.excepthook = lambda args: _report_crash(args.exc_type, args.exc_value, args.exc_traceback)


def _report_crash(kind: type[BaseException], error: BaseException | None, trace: TracebackType | None) -> None:
    """Where it happened, but never the error text: that may contain a camera password."""
    while trace is not None and trace.tb_next is not None:
        trace = trace.tb_next
    place = f" in {Path(trace.tb_frame.f_code.co_filename).name}:{trace.tb_lineno}" if trace else ""
    logging.getLogger("securevision_onprem").critical("Unexpected problem: %s%s", kind.__name__, place)
