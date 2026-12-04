"""Bearer-token authentication for the v1 API."""

from fastapi import Depends, Header, HTTPException

from app.v1 import storage


def require_token(authorization: str | None = Header(default=None)) -> dict:
    """Resolve the Authorization header to a live v1 token row (or 401)."""
    if not authorization:
        raise HTTPException(401, "Missing Authorization header")
    scheme, _, token = authorization.partition(" ")
    if scheme != "Bearer" or not token:
        raise HTTPException(401, "Invalid Authorization header")
    row = storage.find_token(token)
    if row is None or row.get("revoked_at") is not None:
        raise HTTPException(401, "Invalid token")
    return row


def require_device(token: dict = Depends(require_token)) -> dict:
    if token.get("kind") != "device":
        raise HTTPException(401, "Device token required")
    return token


def require_web(token: dict = Depends(require_token)) -> dict:
    if token.get("kind") != "web":
        raise HTTPException(401, "Web token required")
    return token
