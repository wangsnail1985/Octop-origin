"""Published skill templates — one row per user-published skill."""

from __future__ import annotations

from dataclasses import dataclass

from octop.infra.db.pool import DatabasePool
from octop.infra.db.repos._base import DbRow, map_rows, now_ts


@dataclass(frozen=True)
class PublishedSkillRow:
    id: str
    pk: int
    slug: str
    name: str
    description: str
    created_by: str
    source_agent_id: str | None
    source_skill_slug: str
    icon_url: str
    created_at: int
    updated_at: int

    @classmethod
    def from_row(cls, r: DbRow) -> PublishedSkillRow:
        return cls(
            id=str(r["published_skill_id"]),
            pk=int(r["id"]),
            slug=r["slug"],
            name=r["name"],
            description=r["description"],
            created_by=r["created_by"],
            source_agent_id=r["source_agent_id"],
            source_skill_slug=r["source_skill_slug"],
            icon_url=r["icon_url"],
            created_at=int(r["created_at"]),
            updated_at=int(r["updated_at"]),
        )


class PublishedSkillRepo:
    def __init__(self, db: DatabasePool) -> None:
        self._db = db

    def list_all(self) -> list[PublishedSkillRow]:
        with self._db.connect() as conn:
            rows = conn.execute("SELECT * FROM published_skills ORDER BY name").fetchall()
        return map_rows(rows, PublishedSkillRow)

    def get(self, skill_id: str) -> PublishedSkillRow | None:
        with self._db.connect() as conn:
            r = conn.execute(
                "SELECT * FROM published_skills WHERE published_skill_id = ?",
                (skill_id,),
            ).fetchone()
        return PublishedSkillRow.from_row(r) if r else None

    def get_by_slug(self, slug: str) -> PublishedSkillRow | None:
        with self._db.connect() as conn:
            r = conn.execute(
                "SELECT * FROM published_skills WHERE slug = ?",
                (slug,),
            ).fetchone()
        return PublishedSkillRow.from_row(r) if r else None

    def get_by_source(
        self, source_agent_id: str, source_skill_slug: str
    ) -> PublishedSkillRow | None:
        with self._db.connect() as conn:
            r = conn.execute(
                "SELECT * FROM published_skills WHERE source_agent_id = ? "
                "AND source_skill_slug = ? ORDER BY created_at LIMIT 1",
                (source_agent_id, source_skill_slug),
            ).fetchone()
        return PublishedSkillRow.from_row(r) if r else None

    def list_by_source_agent(self, source_agent_id: str) -> list[PublishedSkillRow]:
        with self._db.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM published_skills WHERE source_agent_id = ? ORDER BY created_at",
                (source_agent_id,),
            ).fetchall()
        return map_rows(rows, PublishedSkillRow)

    def create(
        self,
        *,
        id: str,
        slug: str,
        name: str,
        description: str = "",
        created_by: str,
        source_agent_id: str | None = None,
        source_skill_slug: str = "",
        icon_url: str = "",
    ) -> PublishedSkillRow:
        ts = now_ts()
        with self._db.transaction() as conn:
            conn.execute(
                "INSERT INTO published_skills("
                "published_skill_id, slug, name, description, created_by, "
                "source_agent_id, source_skill_slug, icon_url, created_at, updated_at"
                ") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    id,
                    slug,
                    name,
                    description,
                    created_by,
                    source_agent_id,
                    source_skill_slug,
                    icon_url,
                    ts,
                    ts,
                ),
            )
        row = self.get(id)
        if row is None:
            raise RuntimeError(f"published skill insert failed: {id}")
        return row

    def update_snapshot_meta(
        self,
        skill_id: str,
        *,
        description: str | None = None,
        name: str | None = None,
        icon_url: str | None = None,
    ) -> PublishedSkillRow:
        """Refresh listing metadata and bump ``updated_at`` after a snapshot rewrite."""
        fields: list[str] = ["updated_at = ?"]
        values: list[object] = [now_ts()]
        if description is not None:
            fields.append("description = ?")
            values.append(description)
        if name is not None:
            fields.append("name = ?")
            values.append(name)
        if icon_url is not None:
            fields.append("icon_url = ?")
            values.append(icon_url)
        values.append(skill_id)
        with self._db.transaction() as conn:
            conn.execute(
                f"UPDATE published_skills SET {', '.join(fields)} WHERE published_skill_id = ?",
                tuple(values),
            )
        row = self.get(skill_id)
        if row is None:
            raise RuntimeError(f"published skill update failed: {skill_id}")
        return row

    def delete(self, skill_id: str) -> None:
        with self._db.transaction() as conn:
            conn.execute(
                "DELETE FROM published_skills WHERE published_skill_id = ?",
                (skill_id,),
            )
