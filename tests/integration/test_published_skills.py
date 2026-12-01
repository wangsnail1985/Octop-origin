"""Published skill HTTP API integration coverage (技能广场 · 用户分享)."""

from __future__ import annotations

from typing import Any

import pytest

from tests.support.auth import create_user

SAMPLE_SKILL = """---
name: share-me
description: A skill shared through the plaza
---

Share me.
"""


@pytest.fixture
async def env(env_with_agent: tuple[Any, Any, dict[str, str], str]):
    yield env_with_agent


async def _skill(
    client: Any,
    auth: dict[str, str],
    agent_id: str,
    slug: str = "share-me",
) -> None:
    r = await client.post(
        f"/api/agents/{agent_id}/skills",
        headers=auth,
        json={"name": slug, "content": SAMPLE_SKILL},
    )
    assert r.status_code == 201, r.text


async def _peer_with_agent(
    env: tuple[Any, Any, dict[str, str], str],
) -> tuple[dict[str, str], str]:
    client, _srv, admin_auth, _owner_agent = env
    peer_auth = await create_user(client, admin_auth, username="skill_peer")
    created = await client.post(
        "/api/agents/from-expert/default",
        headers=peer_auth,
        json={"name": "peer-agent"},
    )
    assert created.status_code == 201, created.text
    return peer_auth, created.json()["agent_id"]


async def test_publish_list_install_unpublish_roundtrip(env: Any) -> None:
    client, _srv, auth, agent_id = env
    await _skill(client, auth, agent_id)

    published = await client.post(
        f"/api/agents/{agent_id}/skills/share-me/publish",
        headers=auth,
        json={"name": "Share Me", "description": "plaza skill"},
    )
    assert published.status_code == 201, published.text
    body = published.json()
    skill_id = body["id"]
    assert body["creator_username"] == "admin"
    assert body["source_skill_slug"] == "share-me"

    # The source agent's skill listing now carries the published link.
    listed = await client.get(f"/api/agents/{agent_id}/skills", headers=auth)
    assert listed.status_code == 200
    mine = next(row for row in listed.json() if row["slug"] == "share-me")
    assert mine["published_skill_id"] == skill_id

    # Any signed-in user sees the plaza listing.
    peer_auth, peer_agent = await _peer_with_agent(env)
    plaza = await client.get("/api/skills/published", headers=peer_auth)
    assert plaza.status_code == 200, plaza.text
    assert [row["id"] for row in plaza.json()] == [skill_id]
    assert plaza.json()[0]["creator_username"] == "admin"

    # Peer installs into their own agent.
    installed = await client.post(
        f"/api/skills/published/{skill_id}/install",
        headers=peer_auth,
        json={"target_agent_id": peer_agent},
    )
    assert installed.status_code == 200, installed.text
    assert installed.json()["installed"] is True
    peer_skills = await client.get(f"/api/agents/{peer_agent}/skills", headers=peer_auth)
    assert any(row["slug"] == "share-me" for row in peer_skills.json())
    assert all(row.get("published_skill_id") is None for row in peer_skills.json())

    # Unpublish keeps the installed copy but empties the plaza.
    removed = await client.delete(f"/api/skills/published/{skill_id}", headers=auth)
    assert removed.status_code == 204, removed.text
    plaza_after = await client.get("/api/skills/published", headers=peer_auth)
    assert plaza_after.status_code == 200 and plaza_after.json() == []
    peer_skills = await client.get(f"/api/agents/{peer_agent}/skills", headers=peer_auth)
    assert any(row["slug"] == "share-me" for row in peer_skills.json())


async def test_republish_same_source_rejected(env: Any) -> None:
    client, _srv, auth, agent_id = env
    await _skill(client, auth, agent_id)
    first = await client.post(
        f"/api/agents/{agent_id}/skills/share-me/publish",
        headers=auth,
        json={"name": "Share Me"},
    )
    assert first.status_code == 201, first.text
    second = await client.post(
        f"/api/agents/{agent_id}/skills/share-me/publish",
        headers=auth,
        json={"name": "Share Me Again"},
    )
    assert second.status_code == 409, second.text
    assert second.json()["error"]["code"] == "PUBLISHED_SKILL_ALREADY_EXISTS"


async def test_install_conflict_requires_overwrite(env: Any) -> None:
    client, _srv, auth, agent_id = env
    await _skill(client, auth, agent_id)
    published = await client.post(
        f"/api/agents/{agent_id}/skills/share-me/publish",
        headers=auth,
        json={"name": "Share Me"},
    )
    skill_id = published.json()["id"]
    peer_auth, peer_agent = await _peer_with_agent(env)
    # Peer already has a skill with the same slug.
    await _skill(client, peer_auth, peer_agent)

    blocked = await client.post(
        f"/api/skills/published/{skill_id}/install",
        headers=peer_auth,
        json={"target_agent_id": peer_agent},
    )
    assert blocked.status_code == 409, blocked.text

    forced = await client.post(
        f"/api/skills/published/{skill_id}/install",
        headers=peer_auth,
        json={"target_agent_id": peer_agent, "overwrite": True},
    )
    assert forced.status_code == 200, forced.text


async def test_peer_cannot_install_into_owners_agent(env: Any) -> None:
    client, _srv, auth, agent_id = env
    await _skill(client, auth, agent_id)
    published = await client.post(
        f"/api/agents/{agent_id}/skills/share-me/publish",
        headers=auth,
        json={"name": "Share Me"},
    )
    skill_id = published.json()["id"]
    peer_auth, _peer_agent = await _peer_with_agent(env)
    forbidden = await client.post(
        f"/api/skills/published/{skill_id}/install",
        headers=peer_auth,
        json={"target_agent_id": agent_id},
    )
    assert forbidden.status_code == 403, forbidden.text


async def test_only_creator_or_admin_can_manage(env: Any) -> None:
    client, _srv, auth, agent_id = env
    await _skill(client, auth, agent_id)
    published = await client.post(
        f"/api/agents/{agent_id}/skills/share-me/publish",
        headers=auth,
        json={"name": "Share Me"},
    )
    skill_id = published.json()["id"]
    peer_auth, _peer_agent = await _peer_with_agent(env)

    refreshed_by_peer = await client.post(
        f"/api/skills/published/{skill_id}/refresh", headers=peer_auth
    )
    assert refreshed_by_peer.status_code == 403, refreshed_by_peer.text
    removed_by_peer = await client.delete(f"/api/skills/published/{skill_id}", headers=peer_auth)
    assert removed_by_peer.status_code == 403, removed_by_peer.text

    refreshed = await client.post(f"/api/skills/published/{skill_id}/refresh", headers=auth)
    assert refreshed.status_code == 200, refreshed.text
    assert refreshed.json()["id"] == skill_id


async def test_publish_unknown_skill_404(env: Any) -> None:
    client, _srv, auth, agent_id = env
    missing = await client.post(
        f"/api/agents/{agent_id}/skills/nope/publish",
        headers=auth,
        json={"name": "Nope"},
    )
    assert missing.status_code == 404, missing.text
