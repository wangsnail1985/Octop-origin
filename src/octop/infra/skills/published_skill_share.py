"""User-published skill snapshots (「技能广场 · 用户分享」).

Mirrors the published-expert flow, scoped to one skill directory:
publish snapshots the source agent's ``skills/<slug>/`` files into
``control_files`` (namespace ``published_skill``), the listing row lands in
``published_skills``, and install copies the snapshot into the installer's
own agent workspace. Publishing is instance-internal: every signed-in user
sees the listing; only the creator (or an admin) may refresh or unpublish,
and unpublishing never touches copies already installed elsewhere.
"""

from __future__ import annotations

from typing import Any

from octop.infra.agents.subagents.catalog import slugify
from octop.infra.db.repos.control_files import ControlFileRepo
from octop.infra.db.repos.published_skills import PublishedSkillRepo, PublishedSkillRow
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.skills.install import commit_skill_install
from octop.infra.skills.skill_packages import ResolvedSkillPackage
from octop.infra.skills.skill_transfer import read_workspace_skill_files
from octop.infra.utils.ulid import new_ulid

_MUTATE_FORBIDDEN = "only the creator or an admin can manage a published skill"


def assert_can_mutate_published_skill(row: PublishedSkillRow, user: Any) -> None:
    if not (user.is_admin or str(user.id) == row.created_by):
        raise OctopError(ErrorCode.FORBIDDEN, _MUTATE_FORBIDDEN, status=403)


def _resolve_published_skill_slug(repo: PublishedSkillRepo, name: str) -> str:
    """Derive a unique listing slug from *name* (auto -2/-3 on conflicts)."""
    requested = slugify(name) or "skill"
    candidate = requested
    suffix = 2
    while repo.get_by_slug(candidate) is not None:
        candidate = f"{requested}-{suffix}"
        suffix += 1
    return candidate


async def publish_skill(
    *,
    repo: PublishedSkillRepo,
    control_file_repo: ControlFileRepo,
    workspace: Any,
    source_agent_id: str,
    source_skill_slug: str,
    user: Any,
    name: str | None = None,
    description: str | None = None,
    icon_url: str | None = None,
) -> PublishedSkillRow:
    """Snapshot one workspace skill and list it for every signed-in user."""
    existing = repo.get_by_source(source_agent_id, source_skill_slug)
    if existing is not None:
        raise OctopError.localized(
            ErrorCode.PUBLISHED_SKILL_ALREADY_EXISTS,
            name=existing.name,
            details={"name": existing.name},
        )
    files = await read_workspace_skill_files(workspace, source_skill_slug)

    display = (name or source_skill_slug).strip() or source_skill_slug
    slug = _resolve_published_skill_slug(repo, display)
    skill_id = new_ulid()
    control_file_repo.replace_tree(
        ControlFileRepo.PUBLISHED_SKILL,
        skill_id,
        [(relative, content) for relative, content in files],
    )
    try:
        return repo.create(
            id=skill_id,
            slug=slug,
            name=display,
            description=(description or "").strip(),
            created_by=str(user.id),
            source_agent_id=source_agent_id,
            source_skill_slug=source_skill_slug,
            icon_url=(icon_url or "").strip(),
        )
    except Exception:
        control_file_repo.delete_owner(ControlFileRepo.PUBLISHED_SKILL, skill_id)
        raise


async def refresh_published_skill(
    *,
    repo: PublishedSkillRepo,
    control_file_repo: ControlFileRepo,
    workspace: Any,
    row: PublishedSkillRow,
) -> PublishedSkillRow:
    """Re-export the source skill over the stored snapshot (creator or admin)."""
    files = await read_workspace_skill_files(workspace, row.source_skill_slug)
    control_file_repo.replace_tree(
        ControlFileRepo.PUBLISHED_SKILL,
        row.id,
        [(relative, content) for relative, content in files],
    )
    return repo.update_snapshot_meta(row.id)


def unpublish_published_skill(
    *,
    repo: PublishedSkillRepo,
    control_file_repo: ControlFileRepo,
    row: PublishedSkillRow,
    user: Any,
) -> None:
    """Remove the listing + snapshot. Installed copies are never touched."""
    assert_can_mutate_published_skill(row, user)
    repo.delete(row.id)
    control_file_repo.delete_owner(ControlFileRepo.PUBLISHED_SKILL, row.id)


async def install_published_skill(
    *,
    repo: PublishedSkillRepo,
    control_file_repo: ControlFileRepo,
    row: PublishedSkillRow,
    target: Any,
    overwrite: bool = False,
) -> ResolvedSkillPackage:
    """Copy the stored snapshot into the installer's agent workspace."""
    files = control_file_repo.list_files(ControlFileRepo.PUBLISHED_SKILL, row.id)
    if not files:
        raise OctopError(ErrorCode.NOT_FOUND, "published skill snapshot is missing", status=404)
    package = ResolvedSkillPackage(
        slug=row.source_skill_slug,
        files=tuple(files),
        source="published",
    )
    return await commit_skill_install(target, package, overwrite=overwrite, enable=True)
