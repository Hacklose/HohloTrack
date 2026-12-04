import asyncio
import time
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app import main
from app.v1 import auth, storage

SESSION = {
    "id": "s1", "device_id": "d1", "participant_id": "p1",
    "mode": "screen", "state": "active",
    "created_at": None, "confirmed_at": None, "connected_at": None,
    "activated_at": None, "ended_at": None, "end_reason": None,
}

TOKENS = {
    "devtok": {"token": "devtok", "participant_id": "p1", "kind": "device", "device_id": "d1", "revoked_at": None},
    "webtok": {"token": "webtok", "participant_id": "p1", "kind": "web", "device_id": None, "revoked_at": None},
}


def _eventually(predicate, timeout: float = 2.0) -> bool:
    """Poll until predicate() is truthy (the WS teardown runs off-thread)."""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(0.01)
    return predicate()


@pytest.fixture
def signaling(monkeypatch):
    state = SimpleNamespace(ended=[], events=[], touched=[])
    monkeypatch.setattr(storage, "find_token", lambda t: TOKENS.get(t))
    monkeypatch.setattr(storage, "get_session", lambda s: SESSION if s == "s1" else None)
    monkeypatch.setattr(storage, "record_event", lambda sid, kind, payload: state.events.append((sid, kind, payload)))
    monkeypatch.setattr(
        storage, "end_session_if_active", lambda sid, reason: state.ended.append((sid, reason)) or None
    )
    monkeypatch.setattr(storage, "touch_device", lambda did: state.touched.append(did))
    from app.v1.signaling import manager
    manager._conns.clear()
    return SimpleNamespace(client=TestClient(main.app), state=state)


def test_allowlist_ignores_unknown_type(signaling):
    client = signaling.client
    with client.websocket_connect(
        "/api/v1/support-sessions/s1/signal", headers={"Authorization": "Bearer devtok"},
    ) as device:
        with client.websocket_connect(
            "/api/v1/support-sessions/s1/signal", subprotocols=["webtok"],
        ) as web:
            device.send_json({"type": "chat", "data": "ignored"})
            device.send_json({"type": "offer", "sdp": "x"})
            assert web.receive_json() == {"type": "offer", "sdp": "x"}


def test_invalid_token_is_closed(signaling):
    client = signaling.client
    with pytest.raises(WebSocketDisconnect) as exc:
        with client.websocket_connect(
            "/api/v1/support-sessions/s1/signal", headers={"Authorization": "Bearer bad"},
        ):
            pass
    assert exc.value.code == 4001


def test_retransmission_between_two_participants(signaling):
    client = signaling.client
    with client.websocket_connect(
        "/api/v1/support-sessions/s1/signal", headers={"Authorization": "Bearer devtok"},
    ) as device:
        with client.websocket_connect(
            "/api/v1/support-sessions/s1/signal", subprotocols=["webtok"],
        ) as web:
            device.send_json({"type": "ice", "candidate": "c1"})
            assert web.receive_json() == {"type": "ice", "candidate": "c1"}
            web.send_json({"type": "answer", "sdp": "y"})
            assert device.receive_json() == {"type": "answer", "sdp": "y"}


def test_bye_reaches_other_participant(signaling):
    client = signaling.client
    with client.websocket_connect(
        "/api/v1/support-sessions/s1/signal", headers={"Authorization": "Bearer devtok"},
    ) as device:
        with client.websocket_connect(
            "/api/v1/support-sessions/s1/signal", subprotocols=["webtok"],
        ) as web:
            device.send_json({"type": "bye"})
            assert web.receive_json() == {"type": "bye"}


def test_ws_disconnect_ends_session(signaling):
    s = signaling
    with s.client.websocket_connect(
        "/api/v1/support-sessions/s1/signal", headers={"Authorization": "Bearer devtok"},
    ):
        pass  # exit without sending "bye" -> unclean disconnect

    assert _eventually(lambda: ("s1", "connection_lost") in s.state.ended)
    assert _eventually(lambda: ("s1", "disconnect", {"reason": "connection_lost"}) in s.state.events)


def test_device_connect_touches_last_seen(signaling):
    s = signaling
    with s.client.websocket_connect(
        "/api/v1/support-sessions/s1/signal", headers={"Authorization": "Bearer devtok"},
    ):
        pass

    assert _eventually(lambda: "d1" in s.state.touched)


def test_ws_auth_via_header(signaling):
    client = signaling.client
    with client.websocket_connect(
        "/api/v1/support-sessions/s1/signal", headers={"Authorization": "Bearer devtok"},
    ) as device:
        with client.websocket_connect(
            "/api/v1/support-sessions/s1/signal", subprotocols=["webtok"],
        ) as web:
            device.send_json({"type": "offer", "sdp": "header-auth"})
            assert web.receive_json() == {"type": "offer", "sdp": "header-auth"}


def test_ws_rejects_third_participant(signaling):
    client = signaling.client
    with client.websocket_connect(
        "/api/v1/support-sessions/s1/signal", headers={"Authorization": "Bearer devtok"},
    ) as device:
        with client.websocket_connect(
            "/api/v1/support-sessions/s1/signal", subprotocols=["webtok"],
        ) as web:
            with pytest.raises(WebSocketDisconnect) as exc:
                with client.websocket_connect(
                    "/api/v1/support-sessions/s1/signal", headers={"Authorization": "Bearer devtok"},
                ):
                    pass
            assert exc.value.code == 4002


def test_ws_same_kind_concurrent_only_one_admitted(signaling):
    from app.v1.signaling import signal

    class StubWebSocket:
        def __init__(self, headers):
            self.headers = headers
            self.accepted = False
            self.closed_code = None

        async def accept(self, subprotocol=None):
            self.accepted = True
            await asyncio.sleep(0)  # yield so the TOCTOU window between has_kind and connect is exposed

        async def close(self, code=1000):
            self.closed_code = code

        async def receive_json(self):
            raise WebSocketDisconnect()

    async def drive():
        a = StubWebSocket({"authorization": "Bearer devtok"})
        b = StubWebSocket({"authorization": "Bearer devtok"})
        await asyncio.gather(signal(a, "s1"), signal(b, "s1"))
        return a, b

    a, b = asyncio.run(drive())
    admitted = [ws for ws in (a, b) if ws.accepted]
    rejected = [ws for ws in (a, b) if ws.closed_code == 4002]
    assert len(admitted) == 1, f"expected exactly one admitted, got {len(admitted)}"
    assert len(rejected) == 1, f"expected exactly one 4002 close, got {len(rejected)}"


def test_ws_token_in_query_rejected(signaling):
    client = signaling.client
    with pytest.raises(WebSocketDisconnect) as exc:
        with client.websocket_connect("/api/v1/support-sessions/s1/signal?token=devtok"):
            pass
    assert exc.value.code == 4001


def test_revoke_closes_live_ws(signaling, monkeypatch):
    def revoke_token(token):
        if token in TOKENS:
            TOKENS[token] = {**TOKENS[token], "revoked_at": "2026-01-01T00:00:00Z"}

    monkeypatch.setattr(storage, "revoke_token", revoke_token)
    client = signaling.client
    with client.websocket_connect(
        "/api/v1/support-sessions/s1/signal", headers={"Authorization": "Bearer devtok"},
    ) as device:
        response = client.post("/api/v1/tokens/revoke", headers={"Authorization": "Bearer devtok"})
        assert response.status_code == 204
        with pytest.raises(WebSocketDisconnect):
            device.receive_json()


def test_diagnostics_returns_summary(monkeypatch):
    monkeypatch.setattr(storage, "list_devices", lambda pid: [
        {"id": "d1", "label": "Android", "last_seen_at": None},
    ])
    monkeypatch.setattr(storage, "latest_telemetry", lambda did: {
        "id": "t1", "battery_percent": 78, "charging": True, "network": "wifi", "collected_at": None,
    })
    monkeypatch.setattr(storage, "list_sessions", lambda pid: [SESSION])
    monkeypatch.setattr(storage, "list_events", lambda sid, limit=20: [
        {"id": "e1", "kind": "confirm", "payload": None},
    ])
    main.app.dependency_overrides[auth.require_web] = lambda: {"kind": "web", "device_id": None, "participant_id": "p1"}

    client = TestClient(main.app)
    response = client.get("/api/v1/diagnostics")
    assert response.status_code == 200
    data = response.json()
    assert data["devices"][0]["id"] == "d1"
    assert data["devices"][0]["latest_snapshot"]["battery_percent"] == 78
    assert data["events"][0]["kind"] == "confirm"
    main.app.dependency_overrides.clear()
