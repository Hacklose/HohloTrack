from datetime import datetime, timezone
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app import main
from app.database import DatabaseUnavailable
from app.v1 import auth, sessions, storage

NOW = datetime.now(timezone.utc)

_FIELDS = {
    "confirmed_at": None, "connected_at": None, "activated_at": None,
    "ended_at": None, "end_reason": None,
}


@pytest.fixture
def session_api(monkeypatch):
    state = {"sessions": {}}

    def create_session(session_id, device_id, participant_id, mode):
        for row in state["sessions"].values():
            if (
                row["device_id"] == device_id
                and row["mode"] == mode
                and row["state"] != "ended"
            ):
                return None
        row = {
            "id": session_id, "device_id": device_id, "participant_id": participant_id,
            "mode": mode, "state": "draft", "created_at": NOW, **_FIELDS,
        }
        state["sessions"][session_id] = row
        return dict(row)

    def get_session(session_id):
        row = state["sessions"].get(session_id)
        return dict(row) if row is not None else None

    def transition_session(session_id, expected_state, next_state, **fields):
        row = state["sessions"].get(session_id)
        if row is None or row["state"] != expected_state:
            return None
        row["state"] = next_state
        row.update(fields)
        return dict(row)

    def end_session_if_active(session_id, reason):
        row = state["sessions"].get(session_id)
        if row is None or row["state"] == "ended":
            return None
        row["state"] = "ended"
        row["ended_at"] = NOW
        row["end_reason"] = reason
        return dict(row)

    def record_event(session_id, kind, payload):
        state.setdefault("events", []).append((session_id, kind, payload))

    def list_devices(participant_id):
        return [{"id": "d1", "label": "T", "last_seen_at": NOW}]

    def list_sessions(participant_id):
        return [dict(row) for row in state["sessions"].values()]

    for name, fn in {
        "create_session": create_session,
        "list_devices": list_devices,
        "list_sessions": list_sessions,
        "get_session": get_session,
        "transition_session": transition_session,
        "end_session_if_active": end_session_if_active,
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


def test_end_then_activate_conflict_409(session_api, monkeypatch):
    client, state = session_api
    sid = client.post("/api/v1/devices/me/support-sessions", json={"mode": "screen"}).json()["id"]
    client.post(f"/api/v1/support-sessions/{sid}/confirm")
    client.post(f"/api/v1/support-sessions/{sid}/connect")  # state == "connecting"

    # A concurrent end wins between activate's read and its write.
    state["sessions"][sid]["state"] = "ended"
    real_get_session = storage.get_session

    def stale_get(session_id):
        row = real_get_session(session_id)
        if row is not None:
            row = dict(row)
            row["state"] = "connecting"  # stale pre-end snapshot
        return row

    monkeypatch.setattr(storage, "get_session", stale_get)
    r = client.post(f"/api/v1/support-sessions/{sid}/activate")
    assert r.status_code == 409
    assert state["sessions"][sid]["state"] == "ended"


def test_single_active_session_per_mode(session_api):
    client, _ = session_api
    r1 = client.post("/api/v1/devices/me/support-sessions", json={"mode": "screen"})
    assert r1.status_code == 201

    r2 = client.post("/api/v1/devices/me/support-sessions", json={"mode": "camera"})
    assert r2.status_code == 201

    r3 = client.post("/api/v1/devices/me/support-sessions", json={"mode": "camera"})
    assert r3.status_code == 409

    sid = r2.json()["id"]
    client.post(f"/api/v1/support-sessions/{sid}/end", json={"reason": "user_stopped"})

    r4 = client.post("/api/v1/devices/me/support-sessions", json={"mode": "camera"})
    assert r4.status_code == 201


def test_lifecycle_events_recorded(session_api):
    client, state = session_api
    sid = client.post("/api/v1/devices/me/support-sessions", json={"mode": "screen"}).json()["id"]
    client.post(f"/api/v1/support-sessions/{sid}/confirm")
    client.post(f"/api/v1/support-sessions/{sid}/connect")
    client.post(f"/api/v1/support-sessions/{sid}/activate")
    client.post(f"/api/v1/support-sessions/{sid}/end", json={"reason": "user_stopped"})

    events = state["events"]
    assert [kind for _, kind, _ in events] == ["confirm", "connect", "activate", "end"]
    assert events[0][2] == {"from": "draft", "to": "awaiting_consent"}
    assert events[1][2] == {"from": "awaiting_consent", "to": "connecting"}
    assert events[2][2] == {"from": "connecting", "to": "active"}
    assert events[3][2] == {"reason": "user_stopped"}


def test_db_down_returns_503(monkeypatch):
    def boom(*args, **kwargs):
        raise DatabaseUnavailable("db down")

    monkeypatch.setattr(storage, "create_session", boom)
    main.app.dependency_overrides[auth.require_token] = lambda: {
        "kind": "device", "device_id": "d1", "participant_id": "p1",
    }
    client = TestClient(main.app, raise_server_exceptions=False)
    r = client.post("/api/v1/devices/me/support-sessions", json={"mode": "screen"})
    assert r.status_code == 503
    assert r.json() == {"detail": "Database unavailable"}
    main.app.dependency_overrides.clear()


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
        conn.execute(
            "DELETE FROM v1_session_events WHERE session_id IN "
            "(SELECT id FROM v1_support_sessions WHERE participant_id = %s)",
            (participant_id,),
        )
        conn.execute("DELETE FROM v1_support_sessions WHERE participant_id = %s", (participant_id,))
        conn.execute("DELETE FROM v1_devices WHERE participant_id = %s", (participant_id,))
        conn.execute("DELETE FROM v1_tokens WHERE participant_id = %s", (participant_id,))
        conn.execute("DELETE FROM v1_pairing_codes WHERE participant_id = %s", (participant_id,))
        conn.execute("DELETE FROM v1_participants WHERE id = %s", (participant_id,))


def test_stale_session_expired_by_sweeper(pg):
    participant_id = str(uuid4())
    device_a = str(uuid4())
    device_b = str(uuid4())
    try:
        storage.create_participant(participant_id)
        storage.create_device(device_a, participant_id, "a")
        storage.create_device(device_b, participant_id, "b")
        stale = storage.create_session(str(uuid4()), device_a, participant_id, "screen")
        fresh = storage.create_session(str(uuid4()), device_b, participant_id, "screen")
        with storage.connection() as conn:
            conn.execute(
                "UPDATE v1_support_sessions SET activated_at = now() - make_interval(secs => %s) "
                "WHERE id = %s",
                (sessions.SESSION_TTL_SECONDS + 1, stale["id"]),
            )
        expired = storage.expire_stale_sessions(sessions.SESSION_TTL_SECONDS)
        assert expired == 1
        assert storage.get_session(stale["id"])["state"] == "ended"
        assert storage.get_session(stale["id"])["end_reason"] == "expired"
        assert storage.get_session(fresh["id"])["state"] == "draft"
    finally:
        _cleanup_participant(participant_id)


def test_create_session_concurrent_single_active(pg):
    participant_id = str(uuid4())
    device_id = str(uuid4())
    try:
        storage.create_participant(participant_id)
        storage.create_device(device_id, participant_id, "d")
        with ThreadPoolExecutor(max_workers=8) as pool:
            rows = list(pool.map(
                lambda _: storage.create_session(str(uuid4()), device_id, participant_id, "screen"),
                range(8),
            ))
        created = [r for r in rows if r is not None]
        assert len(created) == 1
        assert created[0]["device_id"] == device_id
    finally:
        _cleanup_participant(participant_id)


def test_control_runs_alongside_screen(session_api):
    client, _ = session_api
    r = client.post("/api/v1/devices/me/support-sessions", json={"mode": "screen"})
    assert r.status_code == 201
    r = client.post("/api/v1/devices/me/support-sessions", json={"mode": "control"})
    assert r.status_code == 201
    r = client.post("/api/v1/devices/me/support-sessions", json={"mode": "screen"})
    assert r.status_code == 409


def test_panel_creates_session_for_its_device(session_api):
    client, _ = session_api
    main.app.dependency_overrides[auth.require_token] = lambda: {
        "kind": "web", "device_id": None, "participant_id": "p1",
    }
    r = client.post("/api/v1/devices/me/support-sessions", json={"mode": "screen"})
    assert r.status_code == 201
    assert r.json()["device_id"] == "d1"
    assert r.json()["participant_id"] == "p1"


def test_list_sessions_returns_concurrent_modes(session_api):
    client, _ = session_api
    camera = client.post("/api/v1/devices/me/support-sessions", json={"mode": "camera"}).json()
    mic = client.post("/api/v1/devices/me/support-sessions", json={"mode": "mic"}).json()
    for sid in (camera["id"], mic["id"]):
        client.post(f"/api/v1/support-sessions/{sid}/confirm")
        client.post(f"/api/v1/support-sessions/{sid}/connect")
        client.post(f"/api/v1/support-sessions/{sid}/activate")

    r = client.get("/api/v1/support-sessions")
    assert r.status_code == 200
    assert sorted(row["mode"] for row in r.json()) == ["camera", "mic"]


def test_list_sessions_excludes_ended(session_api):
    client, _ = session_api
    sid = client.post("/api/v1/devices/me/support-sessions", json={"mode": "screen"}).json()["id"]
    client.post(f"/api/v1/support-sessions/{sid}/end", json={"reason": "user_stopped"})

    r = client.get("/api/v1/support-sessions")
    assert r.status_code == 200
    assert r.json() == []
