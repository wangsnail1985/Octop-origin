"""Unit tests for PublishedSkillRepo and migration 028."""

from __future__ import annotations

import sqlite3
from pathlib import Path

import pytest

from octop.infra.db.migrate import run_migrations
from octop.infra.db.pool import SqlitePool
from octop.infra.db.repos.published_skills import PublishedSkillRepo


@pytest.fixture
def db(tmp_path: Path) -> SqlitePool:
    pool = SqlitePool(tmp_path / "octop.db")
    run_migrations(pool)
    return pool


def test_published_skills_table_exists(db: SqlitePool) -> None:
    with db.connect() as conn:
        names = {
            r["name"] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
        }
        v = conn.execute("SELECT version FROM _schema_version").fetchone()[0]
        cols = {r["name"] for r in conn.execute("PRAGMA table_info(published_skills)").fetchall()}
    assert "published_skills" in names
    assert v == 28
    assert {
        "published_skill_id",
        "slug",
        "name",
        "description",
        "created_by",
        "source_agent_id",
        "source_skill_slug",
        "icon_url",
        "created_at",
        "updated_at",
    } <= cols


def test_published_skill_repo_create_get_list_delete(db: SqlitePool) -> None:
    repo = PublishedSkillRepo(db)
    row = repo.create(
        id="01TESTSKILL00000000000000",
        slug="file-reader",
        name="File Reader",
        description="Reads files",
        created_by="user-1",
        source_agent_id="agent-abc",
        source_skill_slug="file-reader",
        icon_url="",
    )
    assert row.id == "01TESTSKILL00000000000000"
    assert row.slug == "file-reader"
    assert row.source_skill_slug == "file-reader"

    fetched = repo.get(row.id)
    assert fetched is not None and fetched.name == "File Reader"
    assert [r.id for r in repo.list_all()] == [row.id]

    repo.delete(row.id)
    assert repo.get(row.id) is None
    assert repo.list_all() == []


def test_published_skill_repo_unique_slug(db: SqlitePool) -> None:
    repo = PublishedSkillRepo(db)
    repo.create(
        id="01TESTSKILL00000000000001",
        slug="dup-slug",
        name="First",
        created_by="user-1",
        source_agent_id="agent-a",
        source_skill_slug="first",
    )
    with pytest.raises(sqlite3.IntegrityError):
        repo.create(
            id="01TESTSKILL00000000000002",
            slug="dup-slug",
            name="Second",
            created_by="user-2",
            source_agent_id="agent-b",
            source_skill_slug="second",
        )


def test_published_skill_repo_get_by_source_and_update_meta(db: SqlitePool) -> None:
    repo = PublishedSkillRepo(db)
    repo.create(
        id="01TESTSKILL00000000000003",
        slug="reader",
        name="Reader",
        created_by="user-1",
        source_agent_id="agent-a",
        source_skill_slug="reader",
    )
    repo.create(
        id="01TESTSKILL00000000000004",
        slug="writer",
        name="Writer",
        created_by="user-1",
        source_agent_id="agent-a",
        source_skill_slug="writer",
    )
    other = repo.create(
        id="01TESTSKILL00000000000005",
        slug="other",
        name="Other",
        created_by="user-2",
        source_agent_id="agent-b",
        source_skill_slug="other",
    )

    found = repo.get_by_source("agent-a", "writer")
    assert found is not None and found.id == "01TESTSKILL00000000000004"
    assert repo.get_by_source("agent-a", "missing") is None

    mine = repo.list_by_source_agent("agent-a")
    assert sorted(r.slug for r in mine) == ["reader", "writer"]
    assert [r.slug for r in repo.list_by_source_agent("agent-b")] == ["other"]

    updated = repo.update_snapshot_meta(
        "01TESTSKILL00000000000004", name="Writer v2", description="updated"
    )
    assert updated.name == "Writer v2"
    assert updated.description == "updated"
    assert updated.updated_at >= other.updated_at
