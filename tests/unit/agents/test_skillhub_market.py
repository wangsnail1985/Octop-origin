"""SkillHub skillset marketplace is disabled on this deployment."""

from __future__ import annotations

import socket

import pytest

from octop.infra.agents.experts import skillhub_market as skillset


def test_skillset_browse_is_disabled_without_network(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def boom(*args: object, **kwargs: object) -> None:
        raise AssertionError("skillset market must not open a socket")

    monkeypatch.setattr(socket, "create_connection", boom)
    with pytest.raises(skillset.SkillHubMarketError):
        skillset.fetch_skillsets()


def test_skillset_scenes_are_empty_when_disabled() -> None:
    with pytest.raises(skillset.SkillHubMarketError):
        skillset.list_skillset_scenes()


def test_skillset_slug_validation_still_works() -> None:
    assert skillset.validate_skillset_slug("office-pack") == "office-pack"
    with pytest.raises(skillset.SkillHubMarketError):
        skillset.validate_skillset_slug("../escape")
