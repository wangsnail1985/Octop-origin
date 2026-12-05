"""Instance-wide memory ownership scope.

``memory_scope`` decides where structured memory lives:

* ``agent`` (default) — one store per agent, the pre-existing behaviour.
* ``user`` — one store per speaking user; agents hold no memory of their own
  and only read the current user's store. Requires an ``octop-harness`` build
  that understands ``memory_scope`` (the internal fork); the PyPI release
  simply receives no extra kwargs and keeps agent scope.
"""

from __future__ import annotations

from collections.abc import Callable, Container
from typing import Any

from octop.infra.utils.paths import PathLayout

MEMORY_SCOPE_KEY = "memory_scope"
MEMORY_SCOPE_AGENT = "agent"
MEMORY_SCOPE_USER = "user"
USER_MEMORY_DIRNAME = "users"
USER_MEMORY_NAMESPACE_PREFIX = "user_"


def resolve_memory_scope(settings_get: Callable[[str], Any]) -> str:
    """Read the instance memory scope.

    Default is ``user``: one store per speaking account, experts hold no
    memory of their own. Only an explicit ``agent`` keeps per-agent stores.
    """
    raw = str(settings_get(MEMORY_SCOPE_KEY) or "").strip().lower()
    return MEMORY_SCOPE_AGENT if raw == MEMORY_SCOPE_AGENT else MEMORY_SCOPE_USER


def memory_scope_harness_kwargs(
    settings_get: Callable[[str], Any],
    *,
    paths: PathLayout,
    supported_fields: Container[str],
) -> dict[str, Any]:
    """Harness ``HarnessAgentConfig`` kwargs for the configured memory scope.

    Returns an empty dict when the installed harness does not support
    ``memory_scope`` so the PyPI release keeps working unchanged.
    """
    if "memory_scope" not in supported_fields:
        return {}
    if resolve_memory_scope(settings_get) != MEMORY_SCOPE_USER:
        return {"memory_scope": MEMORY_SCOPE_AGENT}
    return {
        "memory_scope": MEMORY_SCOPE_USER,
        "memory_user_store_dir": str(paths.root / USER_MEMORY_DIRNAME),
        "memory_user_namespace_prefix": USER_MEMORY_NAMESPACE_PREFIX,
    }
