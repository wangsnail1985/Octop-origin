"""部门管理员权限矩阵：创建矩阵、部门范围与操作收口。

方案口径：
- 管理员只能创建系统管理员或部门管理员（部门角色 + ``users`` 权限强制注入）。
- 部门普通用户只能由本部门部门管理员创建；权限取模板并剥离 admin 类目。
- 部门管理员只能查看/停用启用/重置密码/解锁本部门用户；删除、MFA 重置、
  资料编辑是管理员专属；系统管理员账户对部门管理员完全不可触碰。
"""

from __future__ import annotations

from tests.support.auth import (
    TEST_PASSWORD,
    _department_manager_auth,
    ensure_department_role,
)


async def _make_department(c, auth: dict[str, str], *, name: str) -> tuple[str, dict[str, str]]:
    """创建部门角色 + 该部门的部门管理员，返回 (role_id, manager_auth)。"""
    role_id = await ensure_department_role(c, auth, name=name, permissions=["browser"])
    manager_auth = await _department_manager_auth(c, auth, role_id, TEST_PASSWORD)
    return role_id, manager_auth


async def test_admin_cannot_create_builtin_user_role(env):
    c, _srv, auth = env
    r = await c.post(
        "/api/users",
        headers=auth,
        json={"username": "u1", "password": TEST_PASSWORD, "role": "user"},
    )
    assert r.status_code == 400


async def test_admin_cannot_patch_role_to_builtin_user(env):
    c, _srv, auth = env
    role_id, _mgr = await _make_department(c, auth, name="矩阵甲")
    r = await c.post(
        "/api/users",
        headers=auth,
        json={"username": "victim", "password": TEST_PASSWORD, "role": role_id},
    )
    uid = r.json()["id"]
    r = await c.patch(f"/api/users/{uid}", headers=auth, json={"role": "user"})
    assert r.status_code == 400


async def test_admin_create_department_manager_injects_users(env):
    c, _srv, auth = env
    role_id = await ensure_department_role(c, auth, name="矩阵乙", permissions=["browser"])
    r = await c.post(
        "/api/users",
        headers=auth,
        json={
            "username": "mgr-inject",
            "password": TEST_PASSWORD,
            "role": role_id,
            "permissions": ["browser"],
        },
    )
    assert r.status_code == 201, r.text
    row = r.json()
    # body permissions 被忽略：users 强制注入
    assert "users" in row["permissions"]
    assert "browser" in row["permissions"]


async def test_admin_create_admin_role(env):
    c, _srv, auth = env
    r = await c.post(
        "/api/users",
        headers=auth,
        json={"username": "second-admin", "password": TEST_PASSWORD, "role": "admin"},
    )
    assert r.status_code == 201, r.text
    assert r.json()["role"] == "admin"


async def test_manager_creates_own_member_template_permissions(env):
    c, _srv, auth = env
    role_id, manager_auth = await _make_department(c, auth, name="矩阵丙")
    r = await c.post(
        "/api/users",
        headers=manager_auth,
        json={"username": "member-c", "password": TEST_PASSWORD, "role": role_id},
    )
    assert r.status_code == 201, r.text
    row = r.json()
    assert row["role"] == role_id
    # 模板权限剥离 admin 类目：browser 保留、users 不注入
    assert row["permissions"] == ["browser"]


async def test_manager_cannot_create_other_department_or_plain_role(env):
    c, _srv, auth = env
    role_a, manager_a = await _make_department(c, auth, name="矩阵丁")
    role_b = await ensure_department_role(c, auth, name="矩阵戊", permissions=["browser"])

    r = await c.post(
        "/api/users",
        headers=manager_a,
        json={"username": "intruder", "password": TEST_PASSWORD, "role": role_b},
    )
    assert r.status_code == 403

    r = await c.post(
        "/api/users",
        headers=manager_a,
        json={"username": "plain", "password": TEST_PASSWORD, "role": "user"},
    )
    assert r.status_code == 403


async def test_manager_list_scoped_to_department(env):
    c, _srv, auth = env
    role_a, manager_a = await _make_department(c, auth, name="矩阵己")
    role_b = await ensure_department_role(c, auth, name="矩阵庚", permissions=["browser"])
    await c.post(
        "/api/users",
        headers=manager_a,
        json={"username": "mem-a1", "password": TEST_PASSWORD, "role": role_a},
    )
    await c.post(
        "/api/users",
        headers=auth,
        json={"username": "mem-b1", "password": TEST_PASSWORD, "role": role_b},
    )

    rows = (await c.get("/api/users", headers=manager_a)).json()
    manager_username = (await c.get("/api/auth/me", headers=manager_a)).json()["username"]
    usernames = {row["username"] for row in rows}
    assert usernames == {manager_username, "mem-a1"}


async def test_manager_patch_only_enable_disable(env):
    c, _srv, auth = env
    role_id, manager_auth = await _make_department(c, auth, name="矩阵辛")
    r = await c.post(
        "/api/users",
        headers=manager_auth,
        json={"username": "mem-g", "password": TEST_PASSWORD, "role": role_id},
    )
    uid = r.json()["id"]

    ok = await c.patch(f"/api/users/{uid}", headers=manager_auth, json={"disabled": True})
    assert ok.status_code == 200, ok.text
    assert ok.json()["disabled"] is True

    for payload in (
        {"disabled": True, "display_name": "X"},
        {"role": "admin"},
        {"permissions": ["users"]},
        {"display_name": "X"},
    ):
        denied = await c.patch(f"/api/users/{uid}", headers=manager_auth, json=payload)
        assert denied.status_code == 403, payload

    reenabled = await c.patch(f"/api/users/{uid}", headers=manager_auth, json={"disabled": False})
    assert reenabled.status_code == 200
    assert reenabled.json()["disabled"] is False


async def test_manager_cannot_disable_self(env):
    c, _srv, auth = env
    _role_id, manager_auth = await _make_department(c, auth, name="矩阵壬")
    me = (await c.get("/api/auth/me", headers=manager_auth)).json()
    r = await c.patch(f"/api/users/{me['id']}", headers=manager_auth, json={"disabled": True})
    assert r.status_code == 403


async def test_manager_cannot_touch_admin_accounts(env):
    c, _srv, auth = env
    _role_id, manager_auth = await _make_department(c, auth, name="矩阵癸")
    admin_id = next(
        row["id"]
        for row in (await c.get("/api/users", headers=auth)).json()
        if row["role"] == "admin"
    )

    r = await c.get(f"/api/users/{admin_id}", headers=auth)
    assert r.status_code == 200  # 管理员自己可以
    assert (await c.get(f"/api/users/{admin_id}", headers=manager_auth)).status_code == 403
    assert (
        await c.patch(f"/api/users/{admin_id}", headers=manager_auth, json={"disabled": True})
    ).status_code == 403
    assert (
        await c.post(
            f"/api/users/{admin_id}/reset-password",
            headers=manager_auth,
            json={"new_password": "Hacked123"},
        )
    ).status_code == 403
    assert (await c.delete(f"/api/users/{admin_id}", headers=manager_auth)).status_code == 403


async def test_manager_cannot_delete_but_admin_can(env):
    c, _srv, auth = env
    role_id, manager_auth = await _make_department(c, auth, name="矩阵子")
    r = await c.post(
        "/api/users",
        headers=manager_auth,
        json={"username": "mem-j", "password": TEST_PASSWORD, "role": role_id},
    )
    uid = r.json()["id"]

    denied = await c.delete(f"/api/users/{uid}", headers=manager_auth)
    assert denied.status_code == 403

    allowed = await c.delete(f"/api/users/{uid}", headers=auth)
    assert allowed.status_code == 204


async def test_manager_reset_password_and_unlock_own_member(env):
    c, _srv, auth = env
    role_id, manager_auth = await _make_department(c, auth, name="矩阵丑")
    r = await c.post(
        "/api/users",
        headers=manager_auth,
        json={"username": "mem-k", "password": TEST_PASSWORD, "role": role_id},
    )
    uid = r.json()["id"]

    reset = await c.post(
        f"/api/users/{uid}/reset-password",
        headers=manager_auth,
        json={"new_password": "NewPass99"},
    )
    assert reset.status_code == 204

    unlock = await c.post(f"/api/users/{uid}/unlock-login", headers=manager_auth)
    assert unlock.status_code == 204

    # 新密码可登录
    login = await c.post("/api/auth/login", json={"username": "mem-k", "password": "NewPass99"})
    assert login.status_code == 200


async def test_manager_cannot_reset_mfa(env):
    c, _srv, auth = env
    role_id, manager_auth = await _make_department(c, auth, name="矩阵寅")
    r = await c.post(
        "/api/users",
        headers=manager_auth,
        json={"username": "mem-l", "password": TEST_PASSWORD, "role": role_id},
    )
    uid = r.json()["id"]
    denied = await c.delete(f"/api/users/{uid}/mfa", headers=manager_auth)
    assert denied.status_code == 403
    allowed = await c.delete(f"/api/users/{uid}/mfa", headers=auth)
    assert allowed.status_code == 204


async def test_manager_batch_only_enable_disable_own_department(env):
    c, _srv, auth = env
    role_a, manager_a = await _make_department(c, auth, name="矩阵卯")
    role_b = await ensure_department_role(c, auth, name="矩阵辰", permissions=["browser"])
    uid_a = (
        await c.post(
            "/api/users",
            headers=manager_a,
            json={"username": "mem-m", "password": TEST_PASSWORD, "role": role_a},
        )
    ).json()["id"]
    uid_b = (
        await c.post(
            "/api/users",
            headers=auth,
            json={"username": "mem-n", "password": TEST_PASSWORD, "role": role_b},
        )
    ).json()["id"]

    disable = await c.post(
        "/api/users/batch",
        headers=manager_a,
        json={"user_ids": [uid_a], "action": "disable"},
    )
    assert disable.status_code == 200
    assert disable.json()["succeeded"] == 1

    cross = await c.post(
        "/api/users/batch",
        headers=manager_a,
        json={"user_ids": [uid_b], "action": "disable"},
    )
    assert cross.json()["succeeded"] == 0
    assert cross.json()["results"][0]["code"] == "FORBIDDEN"

    delete = await c.post(
        "/api/users/batch",
        headers=manager_a,
        json={"user_ids": [uid_a], "action": "delete"},
    )
    assert delete.json()["succeeded"] == 0


async def test_invite_admin_routes_removed(env):
    c, _srv, auth = env
    # 创建/列表/吊销路由已下线：POST 落到 users 路由的同路径上无 POST 方法 → 405；
    # GET 被 /{user_id}(int) 遮蔽为 422。两者都不再返回任何邀请数据。
    assert (await c.post("/api/users/invites", headers=auth, json={"note": "x"})).status_code == 405
    assert (await c.get("/api/users/invites", headers=auth)).status_code == 422
