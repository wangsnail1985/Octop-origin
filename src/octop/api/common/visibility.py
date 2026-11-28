"""Shared ``department`` visibility resolution for resource routers.

``department`` is a UI-level alias: it persists as ``groups`` containing the
resource owner's role-synced group, so permission checks stay group-based.
"""

from __future__ import annotations

from typing import Any

from octop.infra.errors import ErrorCode, OctopError
from octop.infra.users.role_groups import resolve_department_group


def resolve_department_visibility(
    server: Any,
    *,
    visibility: str,
    group_ids: list[str] | None,
    owner_user_id: int,
) -> tuple[str, list[str] | None]:
    """Map ``department`` onto the owner's role group; anything else passes through."""
    if visibility != "department":
        return visibility, group_ids
    services = getattr(server, "services", None)
    repos = getattr(services, "repos", None) if services is not None else None
    user_manager = getattr(server, "user_manager", None)
    if repos is None or user_manager is None:
        raise OctopError(ErrorCode.FORBIDDEN, "department share is unavailable", status=400)
    owner = user_manager.get_row(owner_user_id)
    role_id = str(getattr(owner, "role", "") or "") if owner is not None else ""
    group = resolve_department_group(repos, role_id=role_id or None)
    return "groups", [group.user_group_id]
