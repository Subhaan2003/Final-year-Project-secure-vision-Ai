"""Command-line tools. Run from the backend folder, e.g.:

    python -m app.cli create-admin --email you@example.com --name "Your Name"
    python -m app.cli seed-demo
    python -m app.cli setup-storage
    python -m app.cli create-machine --property <property-id> --save
    python -m app.cli retention-cleanup
    python -m app.cli outbox
"""

import argparse
import getpass
import logging
import sys
import uuid
from collections.abc import Sequence
from datetime import timedelta
from pathlib import Path

import pyotp
from sqlalchemy import insert, make_url, select
from sqlalchemy.orm import Session

from app import clock
from app.cameras import apply_health, set_credentials
from app.config import get_settings
from app.crypto import hash_token, new_token
from app.db import new_session
from app.maintenance import CleanupFailed, delete_expired_tokens, evidence_cleanup
from app.models import AiSettings, Camera, OnPremMachine, OutboxEmail, Profile, Property, UserPreferences
from app.schemas import email as check_email
from app.schemas import full_name as check_name
from app.schemas import password_problem
from app.supabase import SupabaseClient, SupabaseError, get_supabase

SIMULATOR_ENV = Path(__file__).resolve().parent.parent / ".env.simulator"


def _supabase_user(supabase: SupabaseClient, email: str, password: str) -> str:
    """Creates the Supabase Auth user (email confirmed), or returns the existing one's id."""
    try:
        return supabase.admin_create_user(email, password)
    except SupabaseError as exc:
        existing = supabase.admin_find_user_id(email)
        if existing is None:
            raise
        print(f"  {email} already exists in Supabase Auth ({exc.code}); its password is updated.")
        supabase.admin_update_user(existing, {"password": password, "email_confirm": True})
        return existing


def _create_profile(db: Session, supabase: SupabaseClient, *, email: str, name: str, password: str, role: str,
                    phone: str = "", status: str = "active", new_only: bool = False) -> Profile:
    """With `new_only`, an account that Supabase Auth already has is an error and is never changed."""
    user_id = supabase.admin_create_user(email, password) if new_only else _supabase_user(supabase, email, password)
    user = Profile(id=uuid.UUID(user_id), role=role, full_name=name, email=email, phone=phone, status=status,
                   password_set_at=clock.now())
    user.preferences = UserPreferences(live_layout="2x2")
    db.add(user)
    db.flush()
    return user


def cmd_create_admin(args: argparse.Namespace) -> int:
    email = check_email(args.email)
    name = check_name(args.name)
    if args.password_stdin:
        password = sys.stdin.readline().rstrip("\r\n")
    else:
        password = getpass.getpass("Password for the new Administrator: ")
        if getpass.getpass("Type it again: ") != password:
            print("The passwords do not match.")
            return 1
    problem = password_problem(password)
    if problem:
        print(f"Password not accepted: {problem}")
        return 1
    with new_session() as db:
        if db.scalar(select(Profile).where(Profile.email == email)):
            print(f"An account with {email} already exists.")
            return 1
        _create_profile(db, get_supabase(), email=email, name=name, password=password, role="Administrator")
        db.commit()
    print(f"Administrator {email} created. Sign in at {get_settings().web_origin}/login")
    return 0


def _machine_for(db: Session, prop: Property, name: str) -> str:
    token = new_token()
    # Only these columns, so that it also works while the database is one migration behind this code.
    db.execute(insert(OnPremMachine).values(id=uuid.uuid4(), property_id=prop.id, name=name,
                                            token_hash=hash_token(token), created_at=clock.now()))
    return token


def _save_simulator_token(token: str) -> None:
    SIMULATOR_ENV.write_text(f"MACHINE_TOKEN={token}\n", encoding="utf-8")
    print(f"  Machine token saved to {SIMULATOR_ENV.name} (git-ignored) for the simulator.")


def cmd_create_machine(args: argparse.Namespace) -> int:
    with new_session() as db:
        try:
            prop = db.get(Property, uuid.UUID(args.property))
        except ValueError:
            prop = None
        if prop is None:
            print("No property with that id.")
            return 1
        token = _machine_for(db, prop, args.name)
        db.commit()
    print(f"Machine token for '{prop.name}' (shown once; give it to the on-premises machine):\n{token}")
    if args.save:
        _save_simulator_token(token)
    return 0


DEMO_PASSWORDS = {"admin": "Admin@12345", "homeowner": "Homeowner@123"}


def _database_is_local() -> bool:
    url = make_url(get_settings().sqlalchemy_url())
    # These options would connect to another server than the one in the address.
    return url.host in ("localhost", "127.0.0.1", "::1") and not {"host", "hostaddr", "service"} & set(url.query)


def cmd_seed_demo(_: argparse.Namespace) -> int:
    """Demo data like the web's mock mode. No real people, photos or cameras. Local database only: the
    passwords are public. Accounts that already exist are never changed."""
    if not _database_is_local():
        print("Refused: seed-demo only works with a database on this computer (localhost), because the demo "
              "passwords are public. Nothing was changed.")
        return 1
    supabase = get_supabase()
    with new_session() as db:
        existing = {e for e in db.scalars(select(Profile.email))}

        def person(email: str, name: str, role: str, phone: str = "", status: str = "active") -> Profile | None:
            if email in existing:
                print(f"  {email} already exists, skipped.")
                return None
            if supabase.admin_find_user_id(email) is not None:
                print(f"  {email} already exists in Supabase Auth, skipped and not changed.")
                return None
            password = DEMO_PASSWORDS["admin" if role == "Administrator" else "homeowner"]
            user = _create_profile(db, supabase, email=email, name=name, password=password, role=role,
                                   phone=phone, status=status, new_only=True)
            print(f"  {role} {email} / {password}")
            return user

        print("Accounts:")
        person("admin@securevision.test", "Platform Administrator", "Administrator")
        ayesha = person("ayesha@example.com", "Ayesha Khan", "Homeowner", "+92 300 1234567")
        bilal = person("bilal@example.com", "Bilal Ahmed", "Homeowner", "+92 321 5550101")
        sara = person("sara@example.com", "Sara Malik", "Homeowner", "+92 333 7654321", status="deactivated")
        if sara is not None:
            supabase.admin_update_user(str(sara.id), {"ban_duration": "876000h"})

        token = None
        if ayesha is not None:
            home = Property(owner_id=ayesha.id, name="Home", address="House 12, Street 4, DHA Phase 5", city="Lahore")
            db.add_all([home, Property(owner_id=ayesha.id, name="Parents' house",
                                       address="45-B, Block C, Model Town", city="Lahore")])
            for order, (name, label, ip, password, features) in enumerate((
                ("Front gate", "Gate", "192.168.1.20", "cam-pass-1", (True, True, True, True)),
                ("Backyard", "Lawn", "192.168.1.21", "cam-pass-2", (True, False, False, True)),
            )):
                created = clock.now() + timedelta(seconds=order)
                camera = Camera(property=home, name=name, location_label=label, created_at=created, updated_at=created)
                camera.ai = AiSettings(person_tracking=features[0], unauthorized_entry=features[1],
                                       suspicious_activity=features[2], fire_smoke=features[3])
                set_credentials(camera, f"rtsp://{ip}:554/stream1", "viewer", password)
                apply_health(camera, "ok")
                db.add(camera)
            db.flush()
            token = _machine_for(db, home, "Ayesha's home machine (simulated)")
        if bilal is not None:
            db.add(Property(owner_id=bilal.id, name="Home", address="House 7, Street 22, F-8/3", city="Islamabad"))
        db.commit()

        if bilal is not None:
            secret = _enable_demo_2fa(db, supabase, bilal)
            print(f"  bilal@example.com has 2FA on. Add this key to an authenticator app: {secret}")
    if token:
        print("On-premises machine for Ayesha's Home created (simulated).")
        _save_simulator_token(token)
    print("Done.")
    return 0


def _enable_demo_2fa(db: Session, supabase: SupabaseClient, user: Profile) -> str:
    session = supabase.sign_in_password(user.email, DEMO_PASSWORDS["homeowner"])
    enrollment = supabase.mfa_enroll(session.access_token)
    supabase.mfa_challenge_and_verify(session.access_token, enrollment.factor_id, pyotp.TOTP(enrollment.secret).now())
    supabase.logout(session.access_token)
    user.totp_enabled, user.totp_factor_id = True, enrollment.factor_id
    db.commit()
    return enrollment.secret


def cmd_setup_storage(_: argparse.Namespace) -> int:
    bucket = get_settings().evidence_bucket
    created = get_supabase().storage_create_bucket(bucket)
    print(f"Bucket '{bucket}' {'created' if created else 'already exists'} (PRIVATE: no public access).")
    return 0


def cmd_retention_cleanup(_: argparse.Namespace) -> int:
    with new_session() as db:
        tokens = delete_expired_tokens(db)
        try:
            run = evidence_cleanup(db, get_supabase())
        except CleanupFailed:
            print(f"Deleted {tokens} expired tokens. Storage did not delete all old evidence files. Try again later.")
            return 1
    print(f"Deleted {run.files_deleted} old evidence files and {tokens} expired tokens.")
    return 0


def cmd_outbox(args: argparse.Namespace) -> int:
    """Shows captured emails (EMAIL_MODE=outbox)."""
    if get_settings().email_mode == "smtp":
        print("EMAIL_MODE is smtp: new emails are really sent and are not saved here.")
    with new_session() as db:
        rows = db.scalars(select(OutboxEmail).order_by(OutboxEmail.sent_at.desc()).limit(args.limit)).all()
    if not rows:
        print("The outbox is empty.")
    for e in rows:
        print(f"\n{clock.iso(e.sent_at)}  To: {e.to_email}\n{e.subject}\n{e.link}")
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    logging.getLogger("httpx").setLevel(logging.WARNING)
    parser = argparse.ArgumentParser(prog="python -m app.cli", description="Secure Vision AI backend tools")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("create-admin", help="create the first Administrator account")
    p.add_argument("--email", required=True)
    p.add_argument("--name", required=True)
    p.add_argument("--password-stdin", action="store_true", help="read the password from standard input")
    p.set_defaults(func=cmd_create_admin)

    p = sub.add_parser("seed-demo", help="demo accounts, properties and cameras; local database only")
    p.set_defaults(func=cmd_seed_demo)

    p = sub.add_parser("setup-storage", help="create the private 'evidence' Storage bucket")
    p.set_defaults(func=cmd_setup_storage)

    p = sub.add_parser("create-machine", help="create an on-premises machine token for a property")
    p.add_argument("--property", required=True, help="property id")
    p.add_argument("--name", default="On-premises machine")
    p.add_argument("--save", action="store_true", help="also save it to .env.simulator for the simulator")
    p.set_defaults(func=cmd_create_machine)

    p = sub.add_parser("retention-cleanup", help="delete evidence older than the retention setting")
    p.set_defaults(func=cmd_retention_cleanup)

    p = sub.add_parser("outbox", help="show captured emails (set-password and reset links)")
    p.add_argument("--limit", type=int, default=5)
    p.set_defaults(func=cmd_outbox)

    args = parser.parse_args(argv)
    try:
        return int(args.func(args))
    except ValueError as exc:
        print(f"Not accepted: {exc}")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
