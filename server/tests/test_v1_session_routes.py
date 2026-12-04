from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app import main
from app.v1 import auth, storage

NOW = datetime.now(timezone.utc)

_FIELDS = {
    "confirmed_at": None, "connected_at": None, "activated_at": None,
    "ended_at": None, "end_reason": None,
}


@pytest.fixture
def session_api(monkeypatch):
    state = {"sessions": {}}

    def create_session(session_id, device_id, participant_id, mode):
        row = {
            "id": session_id, "device_id": device_id, "participant_id": participant_id,
            "mode": mode, "state": "draft", "created_at": NOW, **_FIELDS,
        }
        state["sessions"][session_id] = row
        return row

    def get_session(session_id):
        return state["sessions"].get(session_id)

    def update_session_state(session_id, new_state, **fields):
        row = state["sessions"][session_id]
        row["state"] = new_state
        row.update(fields)
        return row

    def record_event(session_id, kind, payload):
        state.setdefault("events", []).append((session_id, kind, payload))

    for name, fn in {
        "create_session": create_session,
        "get_session": get_session,
        "update_session_state": update_session_state,
        "record_event": record_event,
    }.items():
        monkeypatch.setattr(storage, name, fn)

    device_token = {"kind": "device", "device_id": "d1", "participant_id": "p1"}
    main.app.dependency_overrides[auth.require_device] = lambda: device_token
    main.app.dependency_overrides[auth.require_web] = lambda: {"kind": "web", "device_id": None, "participant_id": "p1"}
    main.app.dependency_overrides[auth.require_token] = lambda: device_token

    yield TestClient(main.app), state
    main.app.dependency_overrides.clear()


def test_session_lifecycle(session_api):
    client, _ = session_api
    r = client.post("/api/v1/devices/me/support-sessions", json={"mode": "screen"})
    assert r.status_code == 201
    sid = r.json()["id"]
    assert r.json()["state"] == "draft"

    r = client.post(f"/api/v1/support-sessions/{sid}/confirm")
    assert r.status_code == 200
    assert r.json()["state"] == "awaiting_consent"

    r = client.post(f"/api/v1/support-sessions/{sid}/connect")
    assert r.status_code == 200
    assert r.json()["state"] == "connecting"

    r = client.post(f"/api/v1/support-sessions/{sid}/activate")
    assert r.status_code == 200
    assert r.json()["state"] == "active"


def test_end_is_idempotent(session_api):
    client, _ = session_api
    sid = client.post("/api/v1/devices/me/support-sessions", json={"mode": "camera"}).json()["id"]
    r = client.post(f"/api/v1/support-sessions/{sid}/end", json={"reason": "user_stopped"})
    assert r.status_code == 200
    assert r.json()["state"] == "ended"
    assert r.json()["end_reason"] == "user_stopped"

    r2 = client.post(f"/api/v1/support-sessions/{sid}/end", json={"reason": "system_stopped"})
    assert r2.status_code == 200
    assert r2.json()["end_reason"] == "user_stopped"


def test_end_rejects_invalid_reason(session_api):
    client, _ = session_api
    sid = client.post("/api/v1/devices/me/support-sessions", json={"mode": "mic"}).json()["id"]
    assert client.post(f"/api/v1/support-sessions/{sid}/end", json={"reason": "nope"}).status_code == 422


def test_create_rejects_invalid_mode(session_api):
    client, _ = session_api
    assert client.post("/api/v1/devices/me/support-sessions", json={"mode": "audio"}).status_code == 422


def test_confirm_foreign_session_is_404(session_api):
    client, state = session_api
    state["sessions"]["s9"] = {
        "id": "s9", "device_id": "d9", "participant_id": "p9", "mode": "screen", "state": "draft",
    }
    assert client.post("/api/v1/support-sessions/s9/confirm").status_code == 404


def test_end_foreign_device_is_404(session_api):
    client, state = session_api
    state["sessions"]["s9"] = {
        "id": "s9", "device_id": "d9", "participant_id": "p9", "mode": "screen", "state": "draft",
    }
    assert client.post("/api/v1/support-sessions/s9/end", json={"reason": "user_stopped"}).status_code == 404
