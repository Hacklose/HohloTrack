from uuid import uuid4

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app import main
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


def test_revoke_token_then_401(monkeypatch):
    rows = {
        "live-token": {
            "token": "live-token", "participant_id": "p1",
            "kind": "web", "device_id": None, "revoked_at": None,
        },
    }

    def find_token(token):
        return dict(rows[token]) if token in rows else None

    def revoke_token(token):
        if token in rows:
            rows[token] = {**rows[token], "revoked_at": "2026-01-01T00:00:00Z"}

    monkeypatch.setattr(storage, "find_token", find_token)
    monkeypatch.setattr(storage, "revoke_token", revoke_token)

    client = TestClient(main.app)
    response = client.post("/api/v1/tokens/revoke", headers={"Authorization": "Bearer live-token"})
    assert response.status_code == 204
    assert response.content == b""

    with pytest.raises(HTTPException) as exc:
        auth.require_token("Bearer live-token")
    assert exc.value.status_code == 401


# --- Real-PostgreSQL integration tests (skip when no DB is reachable). ---


@pytest.fixture
def pg():
    from app.database import DatabaseUnavailable, check_database

    try:
        check_database()
    except DatabaseUnavailable as exc:
        pytest.skip(f"PostgreSQL not reachable: {exc}")
    return storage


def _cleanup_participant(participant_id: str) -> None:
    with storage.connection() as conn:
        conn.execute("DELETE FROM v1_tokens WHERE participant_id = %s", (participant_id,))
        conn.execute("DELETE FROM v1_participants WHERE id = %s", (participant_id,))


def test_revoke_token_sets_revoked_at(pg):
    participant_id = str(uuid4())
    try:
        storage.create_participant(participant_id)
        token = storage.issue_token(participant_id, "web")
        assert storage.find_token(token)["revoked_at"] is None
        storage.revoke_token(token)
        assert storage.find_token(token)["revoked_at"] is not None
    finally:
        _cleanup_participant(participant_id)
