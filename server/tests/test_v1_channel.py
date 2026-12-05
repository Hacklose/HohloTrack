"""Persistent pairing channel (device ⇄ web), relayed outside support sessions."""

from datetime import datetime, timezone
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app import main
from app.v1 import storage


TOKENS = {
    "devtok": {
        "token": "devtok", "participant_id": "p1", "kind": "device",
        "device_id": "d1", "revoked_at": None,
    },
    "webtok": {
        "token": "webtok", "participant_id": "p1", "kind": "web",
        "device_id": None, "revoked_at": None,
    },
}

DEVICE_ROWS = [{"id": "d1", "label": "Android", "last_seen_at": None}]

NOW = datetime.now(timezone.utc)


@pytest.fixture
def channel(monkeypatch):
    state = SimpleNamespace(touched=[])
    monkeypatch.setattr(storage, "find_token", lambda t: TOKENS.get(t))
    monkeypatch.setattr(storage, "list_devices", lambda pid: list(DEVICE_ROWS))
    monkeypatch.setattr(storage, "touch_device", lambda did: state.touched.append(did))
    from app.v1.channel import manager
    manager._slots.clear()
    return SimpleNamespace(client=TestClient(main.app), state=state)


def _device(client):
    return client.websocket_connect(
        "/api/v1/devices/me/channelsignal", headers={"Authorization": "Bearer devtok"},
    )


def _web(client):
    return client.websocket_connect("/api/v1/channelsignal", subprotocols=["webtok"])


def test_both_ends_connect(channel):
    client = channel.client
    with _device(client) as device:
        with _web(client):
            assert device  # accepted alongside the web client


def test_web_click_reaches_device(channel):
    client = channel.client
    with _device(client) as device:
        with _web(client) as web:
            web.send_json({"type": "click", "x": 5, "y": 7})
            assert device.receive_json() == {"type": "click", "x": 5, "y": 7}


def test_device_notify_reaches_web(channel):
    client = channel.client
    with _device(client) as device:
        with _web(client) as web:
            device.send_json({"type": "notify", "title": "SMS", "text": "hi"})
            assert web.receive_json() == {"type": "notify", "title": "SMS", "text": "hi"}


def test_unknown_type_is_ignored(channel):
    client = channel.client
    with _device(client) as device:
        with _web(client) as web:
            device.send_json({"type": "bogus", "data": "x"})
            device.send_json({"type": "swipe", "x1": 0, "y1": 1, "x2": 0, "y2": 9})
            assert web.receive_json() == {"type": "swipe", "x1": 0, "y1": 1, "x2": 0, "y2": 9}


def test_extra_web_client_evicts_previous(channel):
    client = channel.client
    with _device(client) as device:
        with _web(client) as first:
            with _web(client) as second:
                second.send_json({"type": "type", "text": "hi"})
                assert device.receive_json() == {"type": "type", "text": "hi"}
                with pytest.raises(WebSocketDisconnect):
                    first.receive_json()


def test_invalid_token_is_closed(channel):
    client = channel.client
    with pytest.raises(WebSocketDisconnect) as exc:
        with client.websocket_connect(
            "/api/v1/devices/me/channelsignal", headers={"Authorization": "Bearer nope"},
        ):
            pass
    assert exc.value.code == 4001


def test_device_connect_touches_last_seen(channel):
    s = channel
    with s.client.websocket_connect(
        "/api/v1/devices/me/channelsignal", headers={"Authorization": "Bearer devtok"},
    ):
        pass
    assert s.state.touched == ["d1"]


def test_panel_created_session_pushes_to_device_channel(channel, monkeypatch):
    from app.v1 import auth

    def fake_create(session_id, device_id, participant_id, mode):
        return {
            "id": session_id, "device_id": device_id, "participant_id": participant_id,
            "mode": mode, "state": "draft", "created_at": NOW,
        }

    monkeypatch.setattr(storage, "create_session", fake_create)
    main.app.dependency_overrides[auth.require_token] = lambda: {
        "kind": "web", "device_id": None, "participant_id": "p1",
    }
    client = channel.client
    try:
        with _device(client) as device:
            r = client.post("/api/v1/devices/me/support-sessions", json={"mode": "screen"})
            assert r.status_code == 201
            assert device.receive_json() == {
                "type": "session", "id": r.json()["id"], "mode": "screen",
            }
    finally:
        main.app.dependency_overrides.clear()


def test_web_without_paired_device_is_closed(channel, monkeypatch):
    monkeypatch.setattr(storage, "list_devices", lambda pid: [])
    client = channel.client
    with pytest.raises(WebSocketDisconnect) as exc:
        with _web(client):
            pass
    assert exc.value.code == 4004
