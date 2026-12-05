"""Memory scope settings → harness config kwargs.

Default scope is ``user``: one memory store per speaking account, experts hold
no memory of their own. An explicit ``memory_scope=agent`` setting keeps the
legacy per-agent stores.
"""

from __future__ import annotations

from pathlib import Path

from octop.infra.agents.memory.scope import (
    MEMORY_SCOPE_AGENT,
    MEMORY_SCOPE_KEY,
    MEMORY_SCOPE_USER,
    memory_scope_harness_kwargs,
    resolve_memory_scope,
)
from octop.infra.utils.paths import PathLayout


def _settings(values: dict[str, str]):
    return values.get


def test_defaults_to_user_scope(tmp_path: Path) -> None:
    paths = PathLayout(tmp_path / "octop-home")
    kwargs = memory_scope_harness_kwargs(
        _settings({}),
        paths=paths,
        supported_fields={"memory_scope", "memory_user_store_dir"},
    )
    assert resolve_memory_scope(_settings({})) == MEMORY_SCOPE_USER
    assert kwargs["memory_scope"] == MEMORY_SCOPE_USER
    assert kwargs["memory_user_store_dir"] == str(tmp_path / "octop-home" / "users")


def test_explicit_agent_scope_keeps_legacy_stores(tmp_path: Path) -> None:
    paths = PathLayout(tmp_path / "octop-home")
    kwargs = memory_scope_harness_kwargs(
        _settings({MEMORY_SCOPE_KEY: "agent"}),
        paths=paths,
        supported_fields={"memory_scope"},
    )
    assert kwargs == {"memory_scope": MEMORY_SCOPE_AGENT}


def test_unrecognized_value_falls_back_to_user_scope(tmp_path: Path) -> None:
    assert resolve_memory_scope(_settings({MEMORY_SCOPE_KEY: "nonsense"})) == MEMORY_SCOPE_USER


def test_pypi_harness_gets_no_scope_kwargs(tmp_path: Path) -> None:
    """The released harness does not know memory_scope; stay unchanged there."""
    paths = PathLayout(tmp_path / "octop-home")
    kwargs = memory_scope_harness_kwargs(
        _settings({}),
        paths=paths,
        supported_fields={"memory_enabled"},
    )
    assert kwargs == {}
