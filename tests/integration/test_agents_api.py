"""tests/integration/test_agents_api.py"""

from __future__ import annotations

import pytest

from tests.support.auth import create_user


@pytest.fixture
async def env(env_with_provider):
    yield env_with_provider


async def test_create_and_list(env):
    c, _, auth = env
    r = await c.post(
        "/api/agents",
        headers=auth,
        json={
            "name": "bot",
            "config": {"providers": ["openai"], "default_model": "openai:gpt-4o"},
        },
    )
    assert r.status_code == 201
    agent_id = r.json()["id"]

    r = await c.get("/api/agents", headers=auth)
    assert any(a["id"] == agent_id for a in r.json())


async def test_list_survives_text_datetime_updated_at(env):
    c, srv, auth = env
    created = await c.post(
        "/api/agents",
        headers=auth,
        json={"name": "dirty-ts"},
    )
    assert created.status_code == 201, created.text
    agent_id = created.json()["agent_id"]
    local = f"/api/agents/{agent_id}/avatar"
    with srv.services.db.transaction() as conn:
        conn.execute(
            "UPDATE agents SET updated_at = ?, icon_url = ? WHERE agent_id = ?",
            ("2026-10-08 17:56:48", local, agent_id),
        )
    listed = await c.get("/api/agents", headers=auth)
    assert listed.status_code == 200, listed.text
    row = next(a for a in listed.json() if a["agent_id"] == agent_id)
    assert row["icon_url"].startswith(f"{local}?v=")


async def test_agent_runtime_fields_are_first_class_api_fields(env):
    c, _, auth = env
    r = await c.post(
        "/api/agents",
        headers=auth,
        json={
            "name": "runtime-config",
            "max_iters": 17,
            "max_input_length": 64_000,
            "temperature": 0.4,
            "top_p": 0.9,
            "max_tokens": 2048,
        },
    )
    assert r.status_code == 201
    created = r.json()
    agent_id = created["agent_id"]
    assert created["max_iters"] == 17
    assert created["max_input_length"] == 64_000
    assert created["temperature"] == 0.4
    assert created["top_p"] == 0.9
    assert created["max_tokens"] == 2048
    assert "max_iters" not in created["config"]

    r = await c.patch(
        f"/api/agents/{agent_id}",
        headers=auth,
        json={"max_iters": 23, "temperature": None},
    )
    assert r.status_code == 200
    updated = r.json()
    assert updated["max_iters"] == 23
    assert updated["temperature"] is None
    assert "max_iters" not in updated["config"]
    assert "temperature" not in updated["config"]


async def test_agent_call_guard_fields_round_trip(env):
    c, _, auth = env
    r = await c.post(
        "/api/agents",
        headers=auth,
        json={
            "name": "call-guard",
            "tool_call_run_limit": 12,
            "model_retry_max_retries": 4,
            "tool_retry_enabled": False,
        },
    )
    assert r.status_code == 201, r.text
    created = r.json()
    agent_id = created["agent_id"]
    assert created["tool_call_run_limit"] == 12
    assert created["model_retry_max_retries"] == 4
    assert created["tool_retry_enabled"] is False
    assert created["tool_call_limit_enabled"] is None
    assert created["tool_retry_max_retries"] is None
    assert "tool_call_run_limit" not in created["config"]
    assert "tool_retry_enabled" not in created["config"]

    r = await c.patch(
        f"/api/agents/{agent_id}",
        headers=auth,
        json={
            "tool_call_limit_enabled": False,
            "tool_call_run_limit": None,
            "tool_retry_enabled": None,
        },
    )
    assert r.status_code == 200, r.text
    updated = r.json()
    assert updated["tool_call_limit_enabled"] is False
    assert updated["tool_call_run_limit"] is None
    assert updated["tool_retry_enabled"] is None
    assert updated["model_retry_max_retries"] == 4

    r = await c.post(
        "/api/agents",
        headers=auth,
        json={
            "name": "call-guard-invalid",
            "model_retry_initial_delay": 30,
            "model_retry_max_delay": 2,
        },
    )
    assert r.status_code == 422


async def test_agent_compaction_is_per_expert_and_preserved(env):
    c, _, auth = env
    r = await c.post(
        "/api/agents",
        headers=auth,
        json={
            "name": "compaction-config",
            "compaction": {
                "trigger_fraction": 0.7,
                "keep_fraction": 0.2,
                "trim_tokens": 4000,
            },
        },
    )
    assert r.status_code == 201, r.text
    created = r.json()
    agent_id = created["agent_id"]
    assert created["compaction"] == {
        "trigger_fraction": 0.7,
        "keep_fraction": 0.2,
        "trim_tokens": 4000,
    }
    assert "compaction" not in created["config"]

    r = await c.patch(
        f"/api/agents/{agent_id}",
        headers=auth,
        json={"config": {"plugins": {}}},
    )
    assert r.status_code == 200, r.text
    assert r.json()["compaction"]["trigger_fraction"] == 0.7

    r = await c.patch(
        f"/api/agents/{agent_id}",
        headers=auth,
        json={"compaction": {"enabled": False}},
    )
    assert r.status_code == 200, r.text
    assert r.json()["compaction"] == {"enabled": False}

    r = await c.patch(
        f"/api/agents/{agent_id}",
        headers=auth,
        json={"compaction": None},
    )
    assert r.status_code == 200, r.text
    assert r.json()["compaction"] is None

    r = await c.post(
        "/api/agents",
        headers=auth,
        json={"name": "compaction-invalid", "compaction": {"keep_fraction": 0.9}},
    )
    assert r.status_code == 422


async def test_create_keeps_legacy_runtime_values_from_config(env):
    c, _, auth = env
    r = await c.post(
        "/api/agents",
        headers=auth,
        json={"name": "legacy-runtime-config", "config": {"max_iters": 19}},
    )
    assert r.status_code == 201
    created = r.json()
    assert created["max_iters"] == 19
    assert "max_iters" not in created["config"]


async def test_start_stop(env):
    """Stop unloads harness runtime; start brings it back."""
    c, _, auth = env
    r = await c.post(
        "/api/agents",
        headers=auth,
        json={
            "name": "bot",
            "config": {"providers": ["openai"], "default_model": "openai:gpt-4o"},
        },
    )
    body = r.json()
    agent_id = body["agent_id"]

    r = await c.get(f"/api/agents/{agent_id}/status", headers=auth)
    assert r.json()["state"] == "running"

    r = await c.post(f"/api/agents/{agent_id}/stop", headers=auth)
    assert r.status_code == 204

    r = await c.get(f"/api/agents/{agent_id}/status", headers=auth)
    assert r.json()["state"] == "stopped"

    r = await c.post(f"/api/agents/{agent_id}/start", headers=auth)
    assert r.status_code == 204

    r = await c.get(f"/api/agents/{agent_id}/status", headers=auth)
    assert r.json()["state"] == "running"

    rows = (await c.get("/api/agents", headers=auth)).json()
    assert any(a["agent_id"] == agent_id for a in rows)


async def test_status_endpoint(env):
    c, _, auth = env
    r = await c.post(
        "/api/agents",
        headers=auth,
        json={
            "name": "bot",
            "config": {"providers": ["openai"], "default_model": "openai:gpt-4o"},
        },
    )
    agent_id = r.json()["agent_id"]
    r = await c.get(f"/api/agents/{agent_id}/status", headers=auth)
    assert r.status_code == 200
    assert "state" in r.json()


async def test_icon_and_color_round_trip(env):
    """icon_name and color stored as first-class fields must appear in GET /agents."""
    c, _srv, auth = env
    r = await c.post(
        "/api/agents",
        headers=auth,
        json={
            "name": "icon-test",
            "config": {"icon_name": "zap", "color": "#6366f1"},
        },
    )
    assert r.status_code == 201
    agent_id = r.json()["id"]

    rows = (await c.get("/api/agents", headers=auth)).json()
    agent = next(a for a in rows if a["id"] == agent_id)
    assert agent["icon_name"] == "zap"
    assert agent["color"] == "#6366f1"


async def test_regular_user_can_list_storage_backends(env):
    """Regular authenticated users can GET /api/storage-backends."""
    c, _srv, auth = env
    r = await c.get("/api/storage-backends", headers=auth)
    assert r.status_code == 200
    assert isinstance(r.json(), list)


async def test_create_rejects_workspace_outside_scoped_root(env, tmp_path):
    """A scoped root_dir jails the agent — a workspace outside it must fail create."""
    c, _, auth = env
    jail = tmp_path / "jail"
    jail.mkdir()
    r = await c.post(
        "/api/agents",
        headers=auth,
        json={
            "name": "escaped-workspace",
            "config": {
                "backend": {
                    "type": "local_shell",
                    "root_dir": str(jail),
                    "virtual_mode": True,
                },
                "workspace_dir": str(tmp_path / "elsewhere"),
            },
        },
    )
    assert r.status_code == 400, r.text
    err = r.json()["error"]
    assert err["code"] == "WORKSPACE_OUTSIDE_BACKEND_ROOT"
    assert err["details"]["root"] == str(jail.resolve())


async def test_create_accepts_workspace_inside_scoped_root(env, tmp_path):
    c, _, auth = env
    jail = tmp_path / "jail"
    jail.mkdir()
    r = await c.post(
        "/api/agents",
        headers=auth,
        json={
            "name": "inside-workspace",
            "config": {
                "backend": {
                    "type": "local_shell",
                    "root_dir": str(jail),
                    "virtual_mode": True,
                },
            },
        },
    )
    assert r.status_code == 201, r.text
    agent_id = r.json()["agent_id"]
    detail = await c.get(f"/api/agents/{agent_id}", headers=auth)
    assert detail.status_code == 200, detail.text
    assert detail.json()["config"]["workspace_dir"] == f"/.octop/workspaces/{agent_id}"


async def test_patch_heals_workspace_drifted_outside_scoped_root(env, tmp_path):
    """Saving a config whose scoped root no longer contains the workspace remaps it."""
    c, _, auth = env
    created = await c.post(
        "/api/agents",
        headers=auth,
        json={"name": "drifted-workspace"},
    )
    assert created.status_code == 201, created.text
    agent_id = created.json()["agent_id"]
    detail = await c.get(f"/api/agents/{agent_id}", headers=auth)
    config = detail.json()["config"]
    kept_workspace = config["workspace_dir"]
    assert kept_workspace

    jail = tmp_path / "jail"
    jail.mkdir()
    config["backend"] = {
        "type": "local_shell",
        "root_dir": str(jail),
        "virtual_mode": True,
    }
    patched = await c.patch(
        f"/api/agents/{agent_id}",
        headers=auth,
        json={"config": config},
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["config"]["workspace_dir"] == f"/.octop/workspaces/{agent_id}"


async def test_user_scope_memory_routes_to_user_store(env, tmp_path, monkeypatch):
    """user scope: the memory dashboard reads the account's store, not the agent's."""
    monkeypatch.setenv("OCTOP_HOME", str(tmp_path))
    c, srv, auth = env
    created = await c.post("/api/agents", headers=auth, json={"name": "user-memory"})
    assert created.status_code == 201, created.text
    agent_id = created.json()["agent_id"]

    scope = await c.get("/api/memory/scope", headers=auth)
    assert scope.status_code == 200
    assert scope.json()["scope"] == "user"

    srv.services.settings_repo.set("memory_scope", "user")
    try:
        scope = await c.get("/api/memory/scope", headers=auth)
        assert scope.json()["scope"] == "user"

        listed = await c.post(
            f"/api/agents/{agent_id}/memory/atoms/list",
            headers=auth,
            json={},
        )
        assert listed.status_code == 200, listed.text
        assert listed.json()["items"] == []

        # The user store is created on demand under OCTOP_HOME/users/<id>/.
        users_dir = tmp_path / "users"
        assert users_dir.is_dir()
        assert list(users_dir.iterdir())
    finally:
        srv.services.settings_repo.set("memory_scope", "agent")


async def test_user_scope_memory_is_isolated_between_users(env, tmp_path):
    """Two users on the same expert must never see each other's memory (G2)."""
    c, srv, admin_auth = env
    created = await c.post("/api/agents", headers=admin_auth, json={"name": "shared-expert"})
    assert created.status_code == 201, created.text
    agent_id = created.json()["agent_id"]

    user_a = await create_user(c, admin_auth, username="mem-a")
    user_b = await create_user(c, admin_auth, username="mem-b")

    srv.services.settings_repo.set("memory_scope", "user")
    try:
        users = await c.get("/api/users", headers=admin_auth)
        id_by_name = {row["username"]: row["id"] for row in users.json()}
        a_id = id_by_name["mem-a"]

        from octop_memory.core import Memory  # noqa: PLC0415

        from octop.api.common.memory_client import user_memory_store_path  # noqa: PLC0415

        db_a = user_memory_store_path(a_id)
        db_a.parent.mkdir(parents=True, exist_ok=True)
        Memory(
            namespace=f"user_{a_id}", backend="sqlite", backend_config={"db_path": str(db_a)}
        ).store(
            "A 的私有偏好：喜欢周五提交周报",
            topic="偏好",
            kind="Preference",
        )

        list_a = await c.post(f"/api/agents/{agent_id}/memory/atoms/list", headers=user_a, json={})
        list_b = await c.post(f"/api/agents/{agent_id}/memory/atoms/list", headers=user_b, json={})
        assert list_a.status_code == 200, list_a.text
        assert list_b.status_code == 200, list_b.text
        assert list_a.json()["total"] == 1
        assert list_b.json()["total"] == 0, "user B must not see user A's memory"

        # A non-admin cannot pivot to another store through as_user.
        spoof = await c.post(
            f"/api/agents/{agent_id}/memory/atoms/list?as_user={a_id}",
            headers=user_b,
            json={},
        )
        assert spoof.status_code == 200
        assert spoof.json()["total"] == 0
    finally:
        srv.services.settings_repo.set("memory_scope", "agent")


async def test_memory_scope_settings_admin_only(env):
    """Admin can flip memory_scope; non-admins cannot."""
    c, srv, admin_auth = env
    before = await c.get("/api/settings/memory-scope", headers=admin_auth)
    assert before.status_code == 200
    assert before.json()["scope"] == "user"

    member = await create_user(c, admin_auth, username="scope-member")
    denied = await c.put(
        "/api/settings/memory-scope",
        headers=member,
        json={"scope": "agent"},
    )
    assert denied.status_code == 403

    switched = await c.put(
        "/api/settings/memory-scope",
        headers=admin_auth,
        json={"scope": "agent"},
    )
    assert switched.status_code == 200
    assert switched.json()["scope"] == "agent"
    try:
        visible = await c.get("/api/memory/scope", headers=member)
        assert visible.json()["scope"] == "agent"
    finally:
        restored = await c.put(
            "/api/settings/memory-scope",
            headers=admin_auth,
            json={"scope": "user"},
        )
        assert restored.json()["scope"] == "user"


async def test_user_scope_manual_docs_live_in_user_store(env, tmp_path):
    """USER.md/MEMORY.md writes go to the account dir; users cannot see each other's."""
    c, srv, admin_auth = env
    created = await c.post("/api/agents", headers=admin_auth, json={"name": "manual-docs"})
    assert created.status_code == 201, created.text
    agent_id = created.json()["agent_id"]

    user_a = await create_user(c, admin_auth, username="docs-a")
    srv.services.settings_repo.set("memory_scope", "user")
    try:
        put = await c.put(
            f"/api/agents/{agent_id}/memory/user",
            headers=user_a,
            json={"content": "# 关于我\n\nA 的个人档案"},
        )
        assert put.status_code == 200, put.text
        assert put.json()["exists"] is True

        got = await c.get(f"/api/agents/{agent_id}/memory/user", headers=user_a)
        assert got.status_code == 200
        assert "A 的个人档案" in got.json()["content"]

        # The file must live under OCTOP_HOME/users/<uid>/USER.md.
        from octop.infra.utils.paths import PathLayout  # noqa: PLC0415

        users_dir = PathLayout.from_env().root / "users"
        written = list(users_dir.glob("*/USER.md"))
        assert len(written) == 1
        assert "A 的个人档案" in written[0].read_text(encoding="utf-8")
        for doc in written:
            doc.unlink()
    finally:
        srv.services.settings_repo.set("memory_scope", "agent")
