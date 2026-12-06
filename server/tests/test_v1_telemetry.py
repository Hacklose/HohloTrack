from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app import main
from app.v1 import auth, diagnostics, storage, telemetry


def test_networks_frozenset():
    assert telemetry.NETWORKS == frozenset({"wifi", "cellular", "ethernet", "none", "other", "unknown"})


@pytest.fixture
def telemetry_api(monkeypatch):
    state = {"telemetry": [], "devices": [
        {"id": "d1", "participant_id": "p1", "label": "Android", "last_seen_at": None},
        {"id": "d2", "participant_id": "p2", "label": "Tablet", "last_seen_at": None},
    ]}

    def save_telemetry(device_id, battery_percent, charging, network, collected_at, screen_w=1080, screen_h=2400):
        row = {
            "id": f"t{len(state['telemetry'])}",
            "device_id": device_id,
            "battery_percent": battery_percent,
            "charging": charging,
            "network": network,
            "collected_at": collected_at,
            "screen_w": screen_w,
            "screen_h": screen_h,
        }
        state["telemetry"].append(row)
        for d in state["devices"]:
            if d["id"] == device_id:
                d["last_seen_at"] = collected_at
        return row

    def latest_telemetry(device_id):
        rows = [r for r in state["telemetry"] if r["device_id"] == device_id]
        return rows[-1] if rows else None

    def list_devices(participant_id):
        return [d for d in state["devices"] if d["participant_id"] == participant_id]

    for name, fn in {
        "save_telemetry": save_telemetry,
        "latest_telemetry": latest_telemetry,
        "list_devices": list_devices,
        "list_sessions": lambda pid, limit=20: [],
        "list_events": lambda sid, limit=20: [],
    }.items():
        monkeypatch.setattr(storage, name, fn)

    main.app.dependency_overrides[auth.require_device] = lambda: {
        "kind": "device", "device_id": "d1", "participant_id": "p1",
    }
    main.app.dependency_overrides[auth.require_web] = lambda: {
        "kind": "web", "device_id": None, "participant_id": "p1",
    }

    yield TestClient(main.app), state
    main.app.dependency_overrides.clear()


def test_post_snapshot_echoes_fields(telemetry_api):
    client, state = telemetry_api
    response = client.post(
        "/api/v1/devices/me/snapshot",
        json={"battery_percent": 78, "charging": True, "network": "wifi"},
    )
    assert response.status_code == 201
    data = response.json()
    assert data["battery_percent"] == 78
    assert data["charging"] is True
    assert data["network"] == "wifi"
    assert data["id"] and data["collected_at"]
    assert len(state["telemetry"]) == 1


def test_post_snapshot_carries_screen_metrics(telemetry_api):
    client, _ = telemetry_api
    response = client.post(
        "/api/v1/devices/me/snapshot",
        json={
            "battery_percent": 78, "charging": True, "network": "wifi",
            "screen_w": 1080, "screen_h": 2400,
        },
    )
    assert response.status_code == 201
    data = response.json()
    assert data["screen_w"] == 1080
    assert data["screen_h"] == 2400


def test_diagnostics_snapshot_carries_screen_metrics(telemetry_api):
    client, _ = telemetry_api
    client.post(
        "/api/v1/devices/me/snapshot",
        json={
            "battery_percent": 78, "charging": True, "network": "wifi",
            "screen_w": 1080, "screen_h": 2400,
        },
    )
    data = client.get("/api/v1/diagnostics").json()
    snapshot = data["devices"][0]["latest_snapshot"]
    assert snapshot["screen_w"] == 1080
    assert snapshot["screen_h"] == 2400


def test_post_snapshot_rejects_battery_out_of_range(telemetry_api):
    client, state = telemetry_api
    for bad in (-1, 101):
        response = client.post(
            "/api/v1/devices/me/snapshot",
            json={"battery_percent": bad, "charging": None, "network": "wifi"},
        )
        assert response.status_code == 422
    assert state["telemetry"] == []


def test_post_snapshot_rejects_unknown_network(telemetry_api):
    client, state = telemetry_api
    response = client.post(
        "/api/v1/devices/me/snapshot",
        json={"battery_percent": 50, "charging": False, "network": "5g"},
    )
    assert response.status_code == 422
    assert state["telemetry"] == []


def test_get_latest_snapshot_404_when_empty(telemetry_api):
    client, _ = telemetry_api
    assert client.get("/api/v1/devices/me/snapshot/latest").status_code == 404


def test_get_latest_snapshot_matches_post(telemetry_api):
    client, _ = telemetry_api
    client.post("/api/v1/devices/me/snapshot", json={"battery_percent": 78, "charging": True, "network": "wifi"})
    response = client.get("/api/v1/devices/me/snapshot/latest")
    assert response.status_code == 200
    data = response.json()
    assert data["battery_percent"] == 78
    assert data["network"] == "wifi"


def test_list_devices_returns_participant_devices(telemetry_api):
    client, _ = telemetry_api
    response = client.get("/api/v1/devices/me")
    assert response.status_code == 200
    data = response.json()
    assert [d["id"] for d in data] == ["d1"]
    assert data[0]["label"] == "Android"


def test_online_expires_after_ttl(monkeypatch):
    now = datetime.now(timezone.utc)
    stale = now - timedelta(seconds=diagnostics.ONLINE_TTL_SECONDS + 1)
    naive_now = now.replace(tzinfo=None)  # fixtures may return naive datetimes

    monkeypatch.setattr(storage, "list_devices", lambda pid: [
        {"id": "stale", "label": "Stale", "last_seen_at": stale},
        {"id": "fresh", "label": "Fresh", "last_seen_at": now},
        {"id": "snapshot-fresh", "label": "SnapshotFresh", "last_seen_at": None},
        {"id": "snapshot-stale", "label": "SnapshotStale", "last_seen_at": None},
        {"id": "naive-fresh", "label": "NaiveFresh", "last_seen_at": naive_now},
        {"id": "never", "label": "Never", "last_seen_at": None},
    ])

    snapshots = {
        "stale": {"id": "t1", "battery_percent": 10, "charging": None, "network": "wifi", "collected_at": stale},
        "fresh": {"id": "t2", "battery_percent": 10, "charging": None, "network": "wifi", "collected_at": stale},
        "snapshot-fresh": {"id": "t3", "battery_percent": 10, "charging": None, "network": "wifi", "collected_at": now},
        "snapshot-stale": {"id": "t4", "battery_percent": 10, "charging": None, "network": "wifi", "collected_at": stale},
        "naive-fresh": {"id": "t5", "battery_percent": 10, "charging": None, "network": "wifi", "collected_at": None},
        "never": None,
    }
    monkeypatch.setattr(storage, "latest_telemetry", lambda did: snapshots[did])
    monkeypatch.setattr(storage, "list_sessions", lambda pid: [])
    monkeypatch.setattr(storage, "list_events", lambda sid, limit=20: [])
    main.app.dependency_overrides[auth.require_web] = lambda: {
        "kind": "web", "device_id": None, "participant_id": "p1",
    }

    client = TestClient(main.app)
    data = client.get("/api/v1/diagnostics").json()
    online = {d["id"]: d["online"] for d in data["devices"]}
    assert online == {
        "stale": False,
        "fresh": True,
        "snapshot-fresh": True,
        "snapshot-stale": False,
        "naive-fresh": True,
        "never": False,
    }
    main.app.dependency_overrides.clear()


def test_online_stays_up_at_35s_offline_at_61s(monkeypatch):
    # Regression for the Android telemetry cadence: SnapshotSender posts every
    # 30s, so last_seen_at/collected_at can age to ~35s (interval + latency)
    # before the next post. At TTL 30 that flips a live device to offline every
    # cycle; TTL 60 (2x the interval) keeps it online, and it must still go
    # offline once the window is actually exceeded (61s).
    now = datetime.now(timezone.utc)
    live = now - timedelta(seconds=35)
    expired = now - timedelta(seconds=61)

    monkeypatch.setattr(storage, "list_devices", lambda pid: [
        {"id": "live", "label": "Live", "last_seen_at": live},
        {"id": "live-snapshot", "label": "LiveSnapshot", "last_seen_at": None},
        {"id": "expired", "label": "Expired", "last_seen_at": expired},
    ])
    snapshots = {
        "live": {"id": "t1", "battery_percent": 10, "charging": None, "network": "wifi", "collected_at": live},
        "live-snapshot": {"id": "t2", "battery_percent": 10, "charging": None, "network": "wifi", "collected_at": live},
        "expired": {"id": "t3", "battery_percent": 10, "charging": None, "network": "wifi", "collected_at": expired},
    }
    monkeypatch.setattr(storage, "latest_telemetry", lambda did: snapshots[did])
    monkeypatch.setattr(storage, "list_sessions", lambda pid: [])
    monkeypatch.setattr(storage, "list_events", lambda sid, limit=20: [])
    main.app.dependency_overrides[auth.require_web] = lambda: {
        "kind": "web", "device_id": None, "participant_id": "p1",
    }

    client = TestClient(main.app)
    data = client.get("/api/v1/diagnostics").json()
    online = {d["id"]: d["online"] for d in data["devices"]}
    assert online == {
        "live": True,
        "live-snapshot": True,
        "expired": False,
    }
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
            "DELETE FROM v1_telemetry WHERE device_id IN "
            "(SELECT id FROM v1_devices WHERE participant_id = %s)",
            (participant_id,),
        )
        conn.execute("DELETE FROM v1_devices WHERE participant_id = %s", (participant_id,))
        conn.execute("DELETE FROM v1_tokens WHERE participant_id = %s", (participant_id,))
        conn.execute("DELETE FROM v1_participants WHERE id = %s", (participant_id,))


def test_last_seen_at_written_on_snapshot(pg):
    participant_id = str(uuid4())
    device_id = str(uuid4())
    try:
        storage.create_participant(participant_id)
        storage.create_device(device_id, participant_id, "d")
        storage.save_telemetry(device_id, 78, True, "wifi", datetime.now(timezone.utc))
        devices = storage.list_devices(participant_id)
        assert len(devices) == 1
        assert devices[0]["last_seen_at"] is not None
    finally:
        _cleanup_participant(participant_id)
