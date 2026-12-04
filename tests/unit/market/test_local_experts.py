"""Bundled expert market: curated office / docs / general catalog, no network."""

from __future__ import annotations

import socket

import pytest

from octop.infra.market import (
    clear_market_cache,
    get_market_expert,
    list_market_experts,
    list_market_plugins,
)


@pytest.fixture(autouse=True)
def _isolated_catalog() -> None:
    clear_market_cache()


def test_expert_market_never_touches_network(monkeypatch: pytest.MonkeyPatch) -> None:
    def boom(*args: object, **kwargs: object) -> None:
        raise AssertionError("bundled market must not open a socket")

    monkeypatch.setattr(socket, "create_connection", boom)
    items, scenes = list_market_experts()
    assert len(items) == 21
    assert scenes == ["office", "docs", "general"]


def test_scene_counts_match_selection() -> None:
    items, _ = list_market_experts()
    counts = dict.fromkeys(("office", "docs", "general"), 0)
    for item in items:
        counts[item["scene"]] += 1
    assert counts == {"office": 8, "docs": 6, "general": 7}


def test_snapshot_icons_are_all_local() -> None:
    items, _ = list_market_experts()
    for item in items:
        icon_url = item.get("icon_url")
        assert isinstance(icon_url, str)
        assert icon_url.startswith("/experts/avatars/")
        assert not icon_url.startswith("http")


def test_snapshot_packages_are_bundled() -> None:
    items, _ = list_market_experts()
    for item in items:
        download = item.get("download_url")
        assert isinstance(download, str)
        assert download.startswith("bundled:packages/experts/")


def test_detail_served_from_snapshot() -> None:
    expert = get_market_expert("office-automation")
    assert expert is not None
    assert expert["scene"] == "docs"
    assert expert["label"]["zh"] == "小办 · 办公自动化"
    assert get_market_expert("wechat-ops") is None
    assert get_market_expert("does-not-exist-anywhere") is None


def test_plugin_catalog_is_bundled_and_offline() -> None:
    plugins = list_market_plugins()
    assert len(plugins) == 27
    for plugin in plugins:
        assert plugin["download_url"].startswith("bundled:packages/plugins/")
        icon = plugin.get("icon")
        if icon:
            assert icon.startswith("/market/plugins/")
