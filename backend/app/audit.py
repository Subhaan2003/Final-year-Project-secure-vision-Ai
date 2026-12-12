"""Audit log (UP-02, UP-06, UP-10, CM-09)."""

from typing import Any

from sqlalchemy.orm import Session

from app.models import AuditEntry, Profile


def add_audit(
    db: Session,
    actor: Profile,
    action: str,
    target_type: str,
    target_id: str | None,
    target_label: str,
    details: dict[str, Any] | None = None,
) -> None:
    db.add(
        AuditEntry(
            actor_id=actor.id,
            actor_name=actor.full_name,
            action=action,
            target_type=target_type,
            target_id=target_id,
            target_label=target_label,
            details=details or {},
        )
    )


def diff(before: dict[str, Any], after: dict[str, Any]) -> dict[str, Any]:
    """{field: {from, to}} for fields whose value changed."""
    return {
        key: {"from": before.get(key), "to": value}
        for key, value in after.items()
        if value is not None and before.get(key) != value
    }


def user_label(u: Profile) -> str:
    return f"{u.full_name} ({u.email})"
