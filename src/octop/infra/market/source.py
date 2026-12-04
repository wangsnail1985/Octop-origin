"""Bundled market catalogs.

Both expert and plugin catalogs ship with the repository: the deployment no
longer contacts any remote portal. ``local_experts.json`` holds the curated
expert set (administrative office / document processing / general daily) and
``local_plugins.json`` the bundled plugin catalog; their archives live under
``packages/`` next to this module.
"""

from __future__ import annotations

import json
import logging
import threading
from pathlib import Path
from typing import Any

from octop.infra.market.errors import PortalMarketError
from octop.infra.market.normalize import sort_recent

logger = logging.getLogger(__name__)

_CATALOG_FILES = {
    "experts": "local_experts.json",
    "plugins": "local_plugins.json",
}

_cache_lock = threading.Lock()
_catalogs: dict[str, list[dict[str, Any]]] = {}

# Bundled asset roots (archives are read by install paths).
PACKAGES_DIR = Path(__file__).with_name("packages")
EXPERT_PACKAGES_DIR = PACKAGES_DIR / "experts"
PLUGIN_PACKAGES_DIR = PACKAGES_DIR / "plugins"


def clear_market_cache() -> None:
    """Drop the in-process catalog cache. Tests call this between cases."""
    with _cache_lock:
        _catalogs.clear()


def bundled_archive(scope: str, filename: str) -> Path:
    """Return the bundled archive path for one market package."""
    root = EXPERT_PACKAGES_DIR if scope == "experts" else PLUGIN_PACKAGES_DIR
    return root / filename


def cached(scope: str) -> list[dict[str, Any]]:
    """Return one bundled catalog scope (``experts`` or ``plugins``)."""
    filename = _CATALOG_FILES.get(scope)
    if filename is None:
        raise PortalMarketError(f"unknown market scope {scope!r}")
    with _cache_lock:
        existing = _catalogs.get(scope)
        if existing is not None:
            return existing
        items = _load_catalog(filename, scope)
        _catalogs[scope] = items
        return items


def _load_catalog(filename: str, scope: str) -> list[dict[str, Any]]:
    path = Path(__file__).with_name(filename)
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise PortalMarketError(f"bundled {scope} catalog is unreadable") from exc
    items = payload.get("items") if isinstance(payload, dict) else None
    if not isinstance(items, list):
        raise PortalMarketError(f"bundled {scope} catalog is invalid")
    logger.info("serving bundled %s catalog (%d items)", scope, len(items))
    return sort_recent([item for item in items if isinstance(item, dict)])
