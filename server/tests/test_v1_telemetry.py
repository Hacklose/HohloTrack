from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app import main
from app.v1 import auth, storage, telemetry


def test_networks_frozenset():
    assert telemetry.NETWORKS == frozenset({"wifi", "cellular", "ethernet", "none", "other", "unknown"})


@pytest.fixture
def telemetry_api(monkeypatch):
    state = {"telemetry": [], "devices": [
        {"id": "d1", "participant_id": "p1", "label": "Android", "last_seen_at": None},
        {"id": "d2", "participant_id": "p2", "label": "Tablet", "last_seen_at": None},
    ]}

    def save_telemetry(device_id, battery_percent, charging, network, collected_at):
        row = {
            "id": f"t{len(state['telemetry'])}",
            "device_id": device_id,
            "battery_percent": battery_percent,
            "charging": charging,
            "network": network,
            "collected_at": collected_at,
        }
        state["telemetry"].append(row)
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
