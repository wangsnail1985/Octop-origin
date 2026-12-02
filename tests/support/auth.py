"""Auth and bootstrap helpers for HTTP integration tests."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import httpx

from octop.infra.setup.password_file import WIZARD_FILE_NAME, read_password

# Meets ``validate_password_policy`` (letter + digit, length ≥ 8).
TEST_PASSWORD = "TestPass12"


def _wizard_password_home(home: Path) -> Path:
    """Resolve wizard password dir: file lives at ``~/octop-login.txt``, not under ``~/.octop/``."""
    for cand in (home, home.parent, Path.home()):
        if (cand / WIZARD_FILE_NAME).exists():
            return cand
    return home


async def wizard_token(client: httpx.AsyncClient, home: Path) -> str:
    pw = read_password(_wizard_password_home(home))
    assert pw is not None
    r = await client.post("/api/setup/verify-password", json={"password": pw})
    r.raise_for_status()
    return r.json()["wizard_token"]


async def bootstrap_admin(
    client: httpx.AsyncClient,
    home: Path,
    *,
    username: str = "admin",
    password: str = TEST_PASSWORD,
) -> httpx.Response:
    """Run verify-password → initial-admin → finish (creates default ``main`` agent)."""
    pw = read_password(_wizard_password_home(home))
    assert pw is not None, "wizard password file missing"
    tok_resp = await client.post("/api/setup/verify-password", json={"password": pw})
    tok = tok_resp.json()["wizard_token"]
    r = await client.post(
        "/api/setup/initial-admin",
        json={"username": username, "password": password},
        headers={"Authorization": f"Bearer {tok}"},
    )
    r.raise_for_status()
    finish = await client.post(
        "/api/setup/finish",
        json={"provider_draft": None},
        headers={"Authorization": f"Bearer {tok}"},
    )
    finish.raise_for_status()
    return r


async def login(
    client: httpx.AsyncClient,
    *,
    username: str = "admin",
    password: str = TEST_PASSWORD,
) -> str:
    r = await client.post("/api/auth/login", json={"username": username, "password": password})
    r.raise_for_status()
    return r.json()["access_token"]


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def auth_header(
    client: httpx.AsyncClient,
    *,
    username: str = "admin",
    password: str = TEST_PASSWORD,
) -> dict[str, str]:
    return bearer(await login(client, username=username, password=password))


async def seed_openai_provider(
    client: httpx.AsyncClient,
    auth: dict[str, str],
    *,
    name: str = "openai",
    api_key: str = "k",
) -> None:
    r = await client.post(
        "/api/admin/providers",
        headers=auth,
        json={
            "name": name,
            "kind": "openai",
            "base_url": "https://api.openai.com/v1",
            "api_key": api_key,
            "models": [
                {
                    "id": "gpt-4o",
                    "name": "GPT-4o",
                    "enabled": True,
                    "input": ["text"],
                    "thinking": False,
                }
            ],
        },
    )
    r.raise_for_status()


async def create_agent(
    client: httpx.AsyncClient,
    auth: dict[str, str],
    *,
    name: str = "bot",
    config: dict[str, Any] | None = None,
) -> str:
    body = {
        "name": name,
        "config": config or {"providers": ["openai"], "default_model": "openai:gpt-4o"},
    }
    r = await client.post("/api/agents", headers=auth, json=body)
    r.raise_for_status()
    data = r.json()
    return data.get("agent_id") or data["id"]


async def ensure_department_role(
    client: httpx.AsyncClient,
    admin_auth: dict[str, str],
    *,
    name: str = "QA Dept",
    permissions: list[str] | None = None,
) -> str:
    """Create (or reuse) a department role and return its public id.

    Department plain users must be created by a department manager (admins
    cannot create them directly), so user fixtures resolve through a role.
    """
    from octop.infra.users.permissions import BASELINE_PERMISSIONS

    listed = await client.get("/api/users/roles", headers=admin_auth)
    listed.raise_for_status()
    for row in listed.json():
        if row.get("user_role_name") == name:
            return row["user_role_id"]
    body: dict[str, object] = {
        "user_role_name": name,
        "permissions": (
            sorted(permissions) if permissions is not None else sorted(BASELINE_PERMISSIONS)
        ),
    }
    created = await client.post("/api/users/roles", headers=admin_auth, json=body)
    created.raise_for_status()
    return created.json()["user_role_id"]


async def _department_manager_auth(
    client: httpx.AsyncClient,
    admin_auth: dict[str, str],
    role_id: str,
    password: str,
) -> dict[str, str]:
    """Auth header for the manager fixture of ``role_id`` (admin-created)."""
    username = f"mgr-{role_id.lower()[:12]}"
    listed = await client.get("/api/users", headers=admin_auth)
    listed.raise_for_status()
    for row in listed.json():
        if row["username"] == username:
            if row.get("disabled"):
                reenable = await client.patch(
                    f"/api/users/{row['id']}",
                    headers=admin_auth,
                    json={"disabled": False},
                )
                reenable.raise_for_status()
            return await auth_header(client, username=username, password=password)
    r = await client.post(
        "/api/users",
        headers=admin_auth,
        json={"username": username, "password": password, "role": role_id},
    )
    r.raise_for_status()
    return await auth_header(client, username=username, password=password)


async def create_plain_user(
    client: httpx.AsyncClient,
    admin_auth: dict[str, str],
    *,
    username: str,
    password: str = TEST_PASSWORD,
    display_name: str | None = None,
    permissions: list[str] | None = None,
) -> dict[str, Any]:
    """Create a department plain user (two-hop: role → manager → member).

    Admins can only create administrators / department managers, so the
    member is created by the department manager of the resolved role and
    inherits the role template's permissions (minus admin-category keys).
    Returns the created user row.
    """
    role_id = await ensure_department_role(
        client,
        admin_auth,
        name=(
            f"QA Dept {abs(hash(tuple(sorted(permissions)))) % 10000}"
            if permissions is not None
            else "QA Dept"
        ),
        permissions=permissions,
    )
    manager_auth = await _department_manager_auth(client, admin_auth, role_id, password)
    member_body: dict[str, object] = {
        "username": username,
        "password": password,
        "role": role_id,
    }
    if display_name is not None:
        member_body["display_name"] = display_name
    r = await client.post(
        "/api/users",
        headers=manager_auth,
        json=member_body,
    )
    r.raise_for_status()
    created = r.json()
    # 停用脚手架管理员，让成员账户数（如 audience 统计）只算真实成员。
    listed = await client.get("/api/users", headers=admin_auth)
    listed.raise_for_status()
    for row in listed.json():
        if row["username"] == username:
            member_row = row
            break
    else:
        member_row = None
    if member_row is not None:
        for row in listed.json():
            if (
                row["username"].startswith("mgr-")
                and row["role"] == role_id
                and not row["disabled"]
            ):
                await client.patch(
                    f"/api/users/{row['id']}",
                    headers=admin_auth,
                    json={"disabled": True},
                )
                break
    return member_row if member_row is not None else created


async def create_user(
    client: httpx.AsyncClient,
    admin_auth: dict[str, str],
    *,
    username: str,
    password: str = TEST_PASSWORD,
    role: str = "user",
    permissions: list[str] | None = None,
) -> dict[str, str]:
    if role == "user":
        await create_plain_user(
            client,
            admin_auth,
            username=username,
            password=password,
            permissions=permissions,
        )
        return await auth_header(client, username=username, password=password)
    body: dict[str, object] = {
        "username": username,
        "password": password,
        "role": role,
    }
    r = await client.post(
        "/api/users",
        headers=admin_auth,
        json=body,
    )
    r.raise_for_status()
    return await auth_header(client, username=username, password=password)


async def ensure_users(
    client: httpx.AsyncClient,
    admin_auth: dict[str, str],
    *usernames: str,
    password: str = TEST_PASSWORD,
) -> dict[str, dict[str, str]]:
    auths: dict[str, dict[str, str]] = {}
    for username in usernames:
        auths[username] = await create_user(
            client,
            admin_auth,
            username=username,
            password=password,
        )
    return auths


async def resolve_user_id(
    client: httpx.AsyncClient,
    admin_auth: dict[str, str],
    username: str,
) -> int:
    users = (await client.get("/api/users", headers=admin_auth)).json()
    return next(u["id"] for u in users if u["username"] == username)


async def create_provider(
    client: httpx.AsyncClient,
    auth: dict[str, str],
    *,
    name: str = "openai",
    kind: str = "openai",
    api_key: str = "k",
    **extra: Any,
) -> dict[str, Any]:
    body: dict[str, Any] = {"name": name, "kind": kind, "api_key": api_key, **extra}
    r = await client.post("/api/admin/providers", headers=auth, json=body)
    r.raise_for_status()
    return r.json()
