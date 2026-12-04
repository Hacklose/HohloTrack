import pytest
from fastapi import HTTPException

from app.v1 import auth, storage


@pytest.fixture
def token_store(monkeypatch):
    rows = {
        "device-token": {"token": "device-token", "participant_id": "p1", "kind": "device", "device_id": "d1", "revoked_at": None},
        "web-token": {"token": "web-token", "participant_id": "p1", "kind": "web", "device_id": None, "revoked_at": None},
        "revoked-token": {"token": "revoked-token", "participant_id": "p1", "kind": "web", "device_id": None, "revoked_at": "2026-01-01T00:00:00Z"},
    }
    monkeypatch.setattr(storage, "find_token", lambda t: rows.get(t))
    return rows


def test_require_token_returns_row(token_store):
    row = auth.require_token("Bearer device-token")
    assert row["kind"] == "device"


def test_require_token_rejects_missing_header():
    with pytest.raises(HTTPException) as exc:
        auth.require_token(None)
    assert exc.value.status_code == 401


def test_require_token_rejects_non_bearer_scheme():
    with pytest.raises(HTTPException) as exc:
        auth.require_token("Basic abc")
    assert exc.value.status_code == 401


def test_require_token_rejects_unknown_token(token_store):
    with pytest.raises(HTTPException) as exc:
        auth.require_token("Bearer nope")
    assert exc.value.status_code == 401


def test_require_token_rejects_revoked_token(token_store):
    with pytest.raises(HTTPException) as exc:
        auth.require_token("Bearer revoked-token")
    assert exc.value.status_code == 401


def test_require_device_accepts_device_kind():
    row = auth.require_device({"kind": "device", "device_id": "d1"})
    assert row["device_id"] == "d1"


def test_require_device_rejects_web_kind():
    with pytest.raises(HTTPException) as exc:
        auth.require_device({"kind": "web"})
    assert exc.value.status_code == 401


def test_require_web_accepts_web_kind():
    row = auth.require_web({"kind": "web"})
    assert row["kind"] == "web"


def test_require_web_rejects_device_kind():
    with pytest.raises(HTTPException) as exc:
        auth.require_web({"kind": "device"})
    assert exc.value.status_code == 401
