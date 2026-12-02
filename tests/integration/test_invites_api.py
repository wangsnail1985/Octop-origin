"""Integration tests for the legacy public invite validate/redeem endpoints.

Invite creation was removed: admins create users directly (system
administrators / department managers). The public endpoints stay so codes
issued before the removal still resolve — tests create invites through
``InviteService`` directly, and assert the admin CRUD routes are gone.
"""

from __future__ import annotations

import json

from octop.infra.agents.experts.default_agent import default_home_local_backend
from octop.infra.users.invites import InviteService
from octop.infra.utils.host_dirs import host_fs_tree_root


async def test_invite_admin_routes_removed(env) -> None:
    c, _srv, auth = env
    # POST 落到 users 路由同路径且无 POST 方法 → 405；GET 被 /{user_id}(int) 遮蔽 → 422。
    assert (await c.post("/api/users/invites", headers=auth, json={"note": "x"})).status_code == 405
    assert (await c.get("/api/users/invites", headers=auth)).status_code == 422


async def test_redeem_service_created_invite_one_time(env) -> None:
    c, srv, auth = env
    row = InviteService(srv.services).create(
        created_by=1,
        actor_username="admin",
        note="legacy invite",
        expires_in_days=7,
    )
    code = row.code

    # Public validate — no auth
    v = await c.post("/api/auth/invite/validate", json={"code": code})
    assert v.status_code == 200
    assert v.json()["ok"] is True

    redeem = await c.post(
        "/api/auth/invite/redeem",
        json={
            "code": code,
            "username": "bob_invitee",
            "password": "InvitePass12",
            "display_name": "Bob",
        },
    )
    assert redeem.status_code == 200, redeem.text
    body = redeem.json()
    assert body["access_token"]
    assert body["user"]["username"] == "bob_invitee"
    assert body["user"]["role"] == "user"
    assert body["user"]["permissions"] == []

    me = await c.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {body['access_token']}"},
    )
    assert me.status_code == 200
    assert me.json()["username"] == "bob_invitee"

    # Same default expert as setup wizard (general-assistant), not pinned to ``main``.
    agents = await c.get(
        "/api/agents",
        headers={"Authorization": f"Bearer {body['access_token']}"},
    )
    assert agents.status_code == 200, agents.text
    bob_agents = agents.json()
    assert len(bob_agents) == 1
    assert bob_agents[0]["template_name"] == "general-assistant"
    assert bob_agents[0]["agent_id"] != "main"
    assert srv.app_runtime is not None
    bob_row = srv.app_runtime.agent_registry.get_row(bob_agents[0]["agent_id"])
    assert bob_row is not None
    bob_cfg = json.loads(bob_row.config_json or "{}")
    assert bob_cfg["backend"] == default_home_local_backend()
    assert bob_cfg["backend"]["root_dir"] == host_fs_tree_root()
    assert bob_cfg["workspace_dir"] == str(
        srv.paths.agent_workspace(bob_agents[0]["agent_id"]).resolve()
    )

    again = await c.post(
        "/api/auth/invite/redeem",
        json={
            "code": code,
            "username": "other_user",
            "password": "InvitePass12",
        },
    )
    assert again.status_code == 409
    assert again.json()["error"]["code"] == "INVITE_USED"

    # One-time: the redeemed invite shows status "used".
    listed = InviteService(srv.services).list_all()
    row = next(x for x in listed if x["code"] == code)
    assert row["status"] == "used"


async def test_redeem_revoked_invite_rejected(env) -> None:
    c, srv, _auth = env
    row = InviteService(srv.services).create(
        created_by=1,
        actor_username="admin",
    )
    InviteService(srv.services).revoke(int(row.id), actor_username="admin")

    v = await c.post("/api/auth/invite/validate", json={"code": row.code})
    assert v.status_code == 410
    assert v.json()["error"]["code"] == "INVITE_REVOKED"
