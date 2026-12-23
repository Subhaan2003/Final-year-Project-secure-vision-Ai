"""A small SMTP server on 127.0.0.1 with real STARTTLS, so tests never send real email."""

import base64
import contextlib
import ipaddress
import socketserver
import ssl
import threading
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from email import message_from_bytes, policy
from email.message import EmailMessage
from pathlib import Path
from typing import Any

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID


def make_certificate(folder: Path) -> Path:
    """A throw-away self-signed certificate (and key) for 127.0.0.1."""
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "fake smtp")])
    now = datetime.now(UTC)
    cert = (
        x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(days=1)).not_valid_after(now + timedelta(days=1))
        .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]), False)
        .add_extension(x509.BasicConstraints(ca=True, path_length=None), True)
        .sign(key, hashes.SHA256())
    )
    path = folder / "smtp.pem"
    path.write_bytes(
        key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
        + cert.public_bytes(serialization.Encoding.PEM)
    )
    return path


@dataclass
class Received:
    sender: str
    recipient: str
    encrypted: bool
    message: EmailMessage


@dataclass
class FakeSmtp:
    username: str
    password: str
    certificate: Path
    offer_starttls: bool = True
    refuse_data: bool = False  # answers 550 and repeats the email's text, like some spam filters
    inbox: list[Received] = field(default_factory=list)
    plaintext_logins: int = 0
    # While `hold` is not set the server says nothing (a slow or stuck mail server).
    hold: threading.Event = field(default_factory=threading.Event)
    contacted: threading.Event = field(default_factory=threading.Event)
    port: int = 0
    _server: socketserver.ThreadingTCPServer | None = None

    def start(self) -> None:
        self.hold.set()
        fake = self

        class Handler(socketserver.StreamRequestHandler):
            def handle(self) -> None:
                with contextlib.suppress(OSError):  # the client went away
                    fake._talk(self)

        server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), Handler)
        server.daemon_threads = True
        self._server = server
        self.port = server.server_address[1]
        threading.Thread(target=server.serve_forever, daemon=True).start()

    def stop(self) -> None:
        self.hold.set()
        if self._server is not None:
            self._server.shutdown()
            self._server.server_close()

    def _talk(self, h: Any) -> None:
        reader, sock, encrypted = h.rfile, h.connection, False
        sender = recipient = ""

        def say(line: str) -> None:
            sock.sendall(line.encode() + b"\r\n")

        self.contacted.set()
        self.hold.wait(30)
        say("220 fake")
        while raw := reader.readline():
            line = raw.decode().strip()
            verb = line.split(" ")[0].upper()
            if verb == "EHLO":
                say("250-fake")
                if self.offer_starttls and not encrypted:
                    say("250-STARTTLS")
                say("250 AUTH PLAIN")
            elif verb == "STARTTLS" and self.offer_starttls:
                say("220 go")
                context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
                context.load_cert_chain(self.certificate)
                sock = context.wrap_socket(sock, server_side=True)
                reader, encrypted = sock.makefile("rb"), True
            elif verb == "AUTH":
                self.plaintext_logins += not encrypted
                _, user, password = base64.b64decode(line.split(" ")[2]).decode().split("\0")
                ok = (user, password) == (self.username, self.password)
                say("235 ok" if ok else f"535 bad login {password}")
            elif verb == "MAIL":
                sender = line.split("<")[1].split(">")[0]
                say("250 ok")
            elif verb == "RCPT":
                recipient = line.split("<")[1].split(">")[0]
                say("250 ok")
            elif verb == "DATA":
                say("354 go")
                data = b""
                while (part := reader.readline()) not in (b".\r\n", b""):
                    data += part[1:] if part.startswith(b".") else part
                message = message_from_bytes(data, policy=policy.default)
                assert isinstance(message, EmailMessage)
                if self.refuse_data:
                    text = message.get_body(("plain",))
                    say("550 refused: " + " ".join(text.get_content().split() if text else []))
                else:
                    self.inbox.append(Received(sender, recipient, encrypted, message))
                    say("250 ok")
            elif verb == "QUIT":
                say("221 bye")
                return
            else:
                say("502 no")
