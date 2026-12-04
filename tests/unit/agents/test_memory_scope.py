"""Memory scope settings → harness config kwargs."""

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


def test_defaults_to_agent_scope() -> None:
    assert resolve_memory_scope(_settings({})) == MEMORY_SCOPE_AGENT
    assert resolve_memory_scope(_settings({MEMORY_SCOPE_KEY: "nonsense"})) == MEMORY_SCOPE_AGENT


def test_user_scope_passes_user_store_dir(tmp_path: Path) -> None:
    paths = PathLayout(tmp_path / "octop-home")
    kwargs = memory_scope_harness_kwargs(
        _settings({MEMORY_SCOPE_KEY: "USER"}),
        paths=paths,
        supported_fields={"memory_scope", "memory_user_store_dir"},
    )
    assert kwargs["memory_scope"] == MEMORY_SCOPE_USER
    assert kwargs["memory_user_store_dir"] == str(tmp_path / "octop-home" / "users")
    assert kwargs["memory_user_namespace_prefix"] == "user_"


def test_agent_scope_is_explicit_when_supported(tmp_path: Path) -> None:
    paths = PathLayout(tmp_path / "octop-home")
    kwargs = memory_scope_harness_kwargs(
        _settings({}),
        paths=paths,
        supported_fields={"memory_scope"},
    )
    assert kwargs == {"memory_scope": MEMORY_SCOPE_AGENT}


def test_pypi_harness_gets_no_scope_kwargs(tmp_path: Path) -> None:
    """The released harness does not know memory_scope; stay unchanged there."""
    paths = PathLayout(tmp_path / "octop-home")
    kwargs = memory_scope_harness_kwargs(
        _settings({MEMORY_SCOPE_KEY: "user"}),
        paths=paths,
        supported_fields={"memory_enabled"},
    )
    assert kwargs == {}
