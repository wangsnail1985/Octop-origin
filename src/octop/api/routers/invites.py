"""Public invite validate/redeem.

Invite creation was removed: users are created by admins (system
administrators / department managers) directly. The redeem endpoint stays so
codes issued before the removal still resolve; no new invites can exist.
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field

from octop.api.common.client_ip import resolve_client_ip
from octop.api.deps import get_server, sign_token
from octop.api.routers.auth import _user_json
from octop.infra.users.invites import (
    InviteService,
    check_invite_rate_limit,
)
from octop.infra.utils.locale import resolve_request_locale

public_router = APIRouter()


def _service(server: Any) -> InviteService:
    return InviteService(server.services)


def _client_id(request: Request) -> str:
    """Trusted client address for invite rate limiting (see ``resolve_client_ip``)."""
    return resolve_client_ip(request)


class InviteValidateBody(BaseModel):
    code: str = Field(min_length=1, max_length=64)


class InviteRedeemBody(BaseModel):
    code: str = Field(min_length=1, max_length=64)
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=200)
    display_name: str | None = Field(default=None, max_length=128)
    email: str | None = Field(default=None, max_length=254)


@public_router.post("/validate", summary="Validate an invite code")
async def validate_invite(
    body: InviteValidateBody,
    request: Request,
    server: Any = Depends(get_server),
) -> dict[str, Any]:
    check_invite_rate_limit(_client_id(request))
    return _service(server).validate(body.code)


@public_router.post("/redeem", summary="Redeem an invite and create a user")
async def redeem_invite(
    body: InviteRedeemBody,
    request: Request,
    server: Any = Depends(get_server),
) -> dict[str, Any]:
    """Create a regular user from a one-time invite and return a login token.

    Also bootstraps the same default ``general-assistant`` expert as the setup
    wizard (auto-allocated agent id; setup pins ``main`` for the first admin).
    """
    check_invite_rate_limit(_client_id(request))
    locale = resolve_request_locale(request)
    user = await server.user_manager.create_from_invite(
        code=body.code,
        username=body.username,
        password=body.password,
        display_name=body.display_name,
        email=body.email,
        locale=locale,
    )
    from octop.infra.agents.experts.default_agent import try_bootstrap_default_agent

    await try_bootstrap_default_agent(server, user_id=user.id, locale=user.locale)
    server.services.user_repo.touch_last_login(user.id)
    from octop.infra.auth.tokens import PURPOSE_ACCESS

    secret = server.services.secret_repo.get("jwt")
    ttl = server.services.config.access_token_ttl_seconds
    row = server.services.user_repo.get(user.id)
    mfa_version = int(row.mfa_version) if row is not None else 0
    password_version = int(row.password_version) if row is not None else 0
    token = sign_token(
        secret,
        sub=user.id,
        uname=user.username,
        role=user.role,
        purpose=PURPOSE_ACCESS,
        ttl_seconds=ttl,
        mfa_version=mfa_version,
        password_version=password_version,
    )
    return {
        "access_token": token,
        "token_type": "Bearer",
        "expires_in": ttl,
        "user": _user_json(user, locale=user.locale),
    }
