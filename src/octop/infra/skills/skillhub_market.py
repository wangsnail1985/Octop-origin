"""Bundled skill market (formerly the Tencent SkillHub HTTP client).

The marketplace is frozen into the repository: ``market/local_skills.json``
holds ~100 curated free skills (office / documents / general, no API key) and
``market/packages/<slug>.zip`` their archives. No remote SkillHub host is
contacted; the public functions keep the previous names so routers and the
dashboard API stay stable.
"""

from __future__ import annotations

import io
import json
import stat
import threading
import zipfile
from pathlib import Path, PurePosixPath
from typing import Any

from octop.infra.skills.skillhub_common import (
    MAX_ZIP_COMPRESSION_RATIO,
    MAX_ZIP_ENTRIES,
    MAX_ZIP_UNCOMPRESSED_BYTES,
)
from octop.infra.utils.utf8_text import (
    InvalidSkillManifestEncodingError,
    coerce_utf8_text_bytes,
)

_MAX_ZIP_ENTRIES = MAX_ZIP_ENTRIES
_MAX_ZIP_UNCOMPRESSED_BYTES = MAX_ZIP_UNCOMPRESSED_BYTES
_MAX_ZIP_COMPRESSION_RATIO = MAX_ZIP_COMPRESSION_RATIO
_READ_CHUNK = 64 * 1024

_MARKET_DIR = Path(__file__).with_name("market")
_CATALOG_PATH = _MARKET_DIR / "local_skills.json"
_PACKAGES_DIR = _MARKET_DIR / "packages"

RANKING_TYPES = ("hot", "featured", "newest", "recommended", "trending", "paid")
# Section sizes for the local rankings payload.
_SECTION_SIZES = {"hot": 60, "featured": 24, "newest": 60, "recommended": 60, "trending": 60}

_cache_lock = threading.Lock()
_catalog_cache: list[dict[str, Any]] | None = None


class SkillHubMarketError(RuntimeError):
    """A skill market request failed."""


class SkillHubSkillNotFound(SkillHubMarketError):
    """The skill is not present in the bundled catalog."""


class SkillHubMarketTimeout(SkillHubMarketError):
    """Kept for API compatibility; the bundled market never times out."""


def skill_market_failure_status(exc: BaseException) -> int:
    """HTTP status for a failed skill-market request."""
    if isinstance(exc, SkillHubSkillNotFound):
        return 404
    if isinstance(exc, SkillHubMarketTimeout):
        return 504
    return 502


class SkillHubPackageError(SkillHubMarketError):
    """A bundled skill package failed validation."""


class SkillHubPackageTooLarge(SkillHubPackageError):
    """A bundled skill package exceeded a safety limit."""


def _catalog() -> list[dict[str, Any]]:
    global _catalog_cache
    with _cache_lock:
        if _catalog_cache is not None:
            return _catalog_cache
        try:
            payload = json.loads(_CATALOG_PATH.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise SkillHubMarketError("bundled skill catalog is unreadable") from exc
        items = payload.get("items") if isinstance(payload, dict) else None
        if not isinstance(items, list):
            raise SkillHubMarketError("bundled skill catalog is invalid")
        rows = [item for item in items if isinstance(item, dict)]
        rows.sort(key=lambda item: int(item.get("downloads") or 0), reverse=True)
        _catalog_cache = rows
        return rows


def clear_local_cache() -> None:
    """Drop the in-process catalog cache (tests)."""
    global _catalog_cache
    with _cache_lock:
        _catalog_cache = None


def _haystack(item: dict[str, Any]) -> str:
    parts = [
        str(item.get("slug") or ""),
        str(item.get("displayName") or ""),
        str(item.get("name") or ""),
        str(item.get("summary") or ""),
        str(item.get("description") or ""),
        " ".join(str(tag) for tag in item.get("tags") or ()),
        str(item.get("category") or ""),
    ]
    return " ".join(parts).casefold()


async def search_skillhub(
    query: str,
    *,
    limit: int = 50,
    host: str | None = None,
    timeout: float = 10.0,
) -> list[dict[str, Any]]:
    """Search the bundled skill catalog (``host``/``timeout`` kept for compat)."""
    del host, timeout
    needle = (query or "").strip().casefold()
    items = _catalog()
    if needle:
        items = [item for item in items if needle in _haystack(item)]
    return [dict(item) for item in items[: max(1, min(limit, 100))]]


def _section(kind: str) -> list[dict[str, Any]]:
    items = _catalog()
    if kind == "newest":
        return sorted(
            items,
            key=lambda item: int(item.get("updated_at") or 0),
            reverse=True,
        )[: _SECTION_SIZES[kind]]
    if kind == "paid":
        return []
    if kind == "featured":
        return items[: _SECTION_SIZES[kind]]
    return items[: _SECTION_SIZES[kind]]


async def fetch_skillhub_rankings(
    ranking_type: str,
    *,
    host: str | None = None,
    timeout: float = 10.0,
) -> dict[str, Any]:
    """Return local ranking sections in the previous SkillHub payload shape."""
    del host, timeout
    names = list(RANKING_TYPES) if ranking_type == "all" else [ranking_type]
    rankings: dict[str, dict[str, Any]] = {}
    for name in names:
        if name not in RANKING_TYPES:
            continue
        rows = [dict(item) for item in _section(name)]
        rankings[name] = {"section": name, "skills": rows, "total": len(rows)}
    if not rankings:
        raise SkillHubMarketError(f"Unsupported ranking type: {ranking_type}")
    return {"rankings": rankings}


def _safe_zip_path(filename: str) -> str:
    normalized = filename.replace("\\", "/")
    path = PurePosixPath(normalized)
    if (
        not normalized
        or "\x00" in normalized
        or path.is_absolute()
        or ".." in path.parts
        or (path.parts and path.parts[0].endswith(":"))
    ):
        raise SkillHubPackageError(f"Unsafe zip path entry: {filename}")
    clean = path.as_posix()
    if clean in {"", "."}:
        raise SkillHubPackageError(f"Invalid zip path entry: {filename}")
    return clean.rstrip("/")


def _validate_zip(zf: zipfile.ZipFile) -> list[tuple[zipfile.ZipInfo, str]]:
    infos = zf.infolist()
    if len(infos) > _MAX_ZIP_ENTRIES:
        raise SkillHubPackageTooLarge("Skill package has too many entries")

    total_uncompressed = 0
    seen: set[str] = set()
    validated: list[tuple[zipfile.ZipInfo, str]] = []
    for member in infos:
        clean = _safe_zip_path(member.filename)
        if clean in seen:
            raise SkillHubPackageError(f"Duplicate zip path entry: {member.filename}")
        seen.add(clean)

        mode = member.external_attr >> 16
        file_type = stat.S_IFMT(mode)
        if stat.S_ISLNK(mode) or file_type not in {0, stat.S_IFREG, stat.S_IFDIR}:
            raise SkillHubPackageError(f"Unsupported zip entry type: {member.filename}")
        if member.flag_bits & 0x1:
            raise SkillHubPackageError(f"Encrypted zip entry is not supported: {member.filename}")
        if member.file_size < 0:
            raise SkillHubPackageError(f"Invalid zip entry size: {member.filename}")

        total_uncompressed += member.file_size
        if total_uncompressed > _MAX_ZIP_UNCOMPRESSED_BYTES:
            raise SkillHubPackageTooLarge("Skill package uncompressed size exceeds 64 MB")
        compressed = member.compress_size or 0
        if (
            compressed > 0
            and member.file_size > 1024 * 1024
            and member.file_size / compressed > _MAX_ZIP_COMPRESSION_RATIO
        ):
            raise SkillHubPackageTooLarge(f"Zip compression ratio is too high: {member.filename}")
        validated.append((member, clean))
    return validated


def _read_zip_member(zf: zipfile.ZipFile, member: zipfile.ZipInfo) -> bytes:
    chunks: list[bytes] = []
    total = 0
    with zf.open(member) as source:
        while True:
            chunk = source.read(_READ_CHUNK)
            if not chunk:
                break
            total += len(chunk)
            if total > member.file_size or total > _MAX_ZIP_UNCOMPRESSED_BYTES:
                raise SkillHubPackageTooLarge(f"Zip entry is too large: {member.filename}")
            chunks.append(chunk)
    if total != member.file_size:
        raise SkillHubPackageError(f"Zip entry size mismatch: {member.filename}")
    return b"".join(chunks)


def parse_skillhub_package(payload: bytes) -> list[tuple[str, bytes]]:
    """Validate a skill ZIP and return workspace-relative file payloads."""
    try:
        with zipfile.ZipFile(io.BytesIO(payload)) as zf:
            files: list[tuple[str, bytes]] = []
            for member, clean in _validate_zip(zf):
                if member.is_dir():
                    continue
                raw = _read_zip_member(zf, member)
                try:
                    files.append((clean, coerce_utf8_text_bytes(raw, path=clean)))
                except InvalidSkillManifestEncodingError as exc:
                    raise SkillHubPackageError(str(exc)) from exc
    except SkillHubPackageError:
        raise
    except (OSError, RuntimeError, zipfile.BadZipFile, zipfile.LargeZipFile) as exc:
        raise SkillHubPackageError("Skill package is not a valid ZIP archive") from exc

    names = {name for name, _content in files}
    if "SKILL.md" not in names:
        top_levels = {name.split("/", 1)[0] for name in names}
        if len(top_levels) == 1:
            wrapper = next(iter(top_levels))
            prefix = f"{wrapper}/"
            if f"{prefix}SKILL.md" in names:
                files = [(name[len(prefix) :], content) for name, content in files]

    if not files or "SKILL.md" not in {name for name, _content in files}:
        raise SkillHubPackageError("Skill package does not contain a root SKILL.md")
    return files


def download_skillhub_package_files(
    slug: str,
    *,
    host: str | None = None,
    timeout: float = 30.0,
) -> list[tuple[str, bytes]]:
    """Read one bundled skill archive (``host``/``timeout`` kept for compat)."""
    del host, timeout
    safe_slug = slug.strip()
    if not safe_slug or "/" in safe_slug or "\\" in safe_slug or ".." in safe_slug:
        raise SkillHubSkillNotFound(f"Unknown skill: {slug}")
    path = _PACKAGES_DIR / f"{safe_slug}.zip"
    try:
        payload = path.read_bytes()
    except OSError as exc:
        raise SkillHubSkillNotFound(f"Skill package not bundled: {slug}") from exc
    return parse_skillhub_package(payload)


async def download_skillhub_package(
    slug: str,
    *,
    host: str | None = None,
    timeout: float = 30.0,
) -> list[tuple[str, bytes]]:
    """Download (from the bundled archive) and validate one skill package."""
    return download_skillhub_package_files(slug, host=host, timeout=timeout)


__all__ = [
    "RANKING_TYPES",
    "SkillHubMarketError",
    "SkillHubMarketTimeout",
    "SkillHubPackageError",
    "SkillHubPackageTooLarge",
    "SkillHubSkillNotFound",
    "clear_local_cache",
    "download_skillhub_package",
    "download_skillhub_package_files",
    "fetch_skillhub_rankings",
    "parse_skillhub_package",
    "search_skillhub",
    "skill_market_failure_status",
]
