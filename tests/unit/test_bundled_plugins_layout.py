from __future__ import annotations

from pathlib import Path

import pytest

from octop.infra.agents.plugins.bundled import default_bundled_plugins_root
from octop.infra.agents.plugins.manager import PluginManager
from octop.infra.agents.plugins.seed import seed_bundled_plugins
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.market import clear_market_cache


def _catalog_ids() -> set[str]:
    root = default_bundled_plugins_root()
    found: set[str] = set()
    for child in root.iterdir():
        if not child.is_dir() or child.name.startswith("_"):
            continue
        if (child / "plugin.yaml").is_file():
            found.add(child.name)
    return found


def test_in_tree_plugin_catalog_is_empty() -> None:
    assert _catalog_ids() == set()


def test_seed_does_not_auto_install_real_catalog(tmp_path: Path) -> None:
    plugins_dir = tmp_path / "plugins"
    config_path = tmp_path / "config.json"
    copied = seed_bundled_plugins(
        bundled_root=default_bundled_plugins_root(),
        plugins_dir=plugins_dir,
        config_path=config_path,
    )
    assert copied == []
    assert list(plugins_dir.iterdir()) == [] if plugins_dir.exists() else True


def test_install_path_copies_fixture_plugin(tmp_path: Path) -> None:
    plugins_dir = tmp_path / "plugins"
    config_path = tmp_path / "config.json"
    mgr = PluginManager(plugins_dir=plugins_dir, config_path=config_path)
    sample = Path(__file__).resolve().parents[1] / "fixtures" / "plugins" / "echo-tool"
    loaded = mgr.install_path(sample)
    assert loaded.manifest.id == sample.name
    assert (plugins_dir / sample.name / "plugin.yaml").is_file()


def test_list_market_reads_bundled_catalog(tmp_path: Path) -> None:
    clear_market_cache()
    mgr = PluginManager(plugins_dir=tmp_path / "plugins", config_path=tmp_path / "config.json")
    rows = mgr.list_market("zh")
    assert {row["id"] for row in rows} >= {"fortune", "weather", "hot-topics"}


def test_list_market_never_touches_network(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    clear_market_cache()
    import socket

    def boom(*args: object, **kwargs: object) -> None:
        raise AssertionError("bundled plugin market must not open a socket")

    monkeypatch.setattr(socket, "create_connection", boom)
    mgr = PluginManager(plugins_dir=tmp_path / "plugins", config_path=tmp_path / "config.json")
    assert mgr.list_market("zh")


def test_install_from_market_uses_bundled_archive(tmp_path: Path) -> None:
    clear_market_cache()
    plugins_dir = tmp_path / "plugins"
    mgr = PluginManager(plugins_dir=plugins_dir, config_path=tmp_path / "config.json")
    loaded = mgr.install_from_market("fortune")
    assert loaded.manifest.id == "fortune"
    assert (plugins_dir / "fortune" / "plugin.yaml").is_file()


def test_install_from_market_rejects_unknown_id(tmp_path: Path) -> None:
    clear_market_cache()
    plugins_dir = tmp_path / "plugins"
    mgr = PluginManager(plugins_dir=plugins_dir, config_path=tmp_path / "config.json")
    with pytest.raises(OctopError) as raised:
        mgr.install_from_market("not-a-real-plugin")
    assert raised.value.code is ErrorCode.NOT_FOUND
    assert not (plugins_dir / "not-a-real-plugin").exists()
