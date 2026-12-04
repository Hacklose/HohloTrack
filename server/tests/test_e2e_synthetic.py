"""Synthetic end-to-end integration test: device -> server -> web, real Postgres.

Drives the REAL FastAPI routes and REAL PostgreSQL storage (no monkeypatching)
through the full product contract: pair -> claim -> snapshot -> session
lifecycle -> WebSocket signaling -> diagnostics -> end, plus cross-participant
token isolation. Skips (not fails) only when PostgreSQL is unreachable.
"""

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app import main
from app.v1 import storage
from app.v1.signaling import manager


@pytest.fixture
def pg():
    from app.database import DatabaseUnavailable, check_database

    try:
        check_database()
    except DatabaseUnavailable as exc:
        pytest.skip(f"PostgreSQL not reachable: {exc}")
    return storage


def _cleanup_participant(participant_id: str) -> None:
    """Delete only the fresh uuid4 rows this test created, in FK-safe order.

    Extends the session-routes cleanup with v1_telemetry (the snapshot this
    flow ingests) and deletes tokens before devices (device tokens reference
    their device). Scoped entirely by participant_id, so pre-existing data is
    never touched.
    """
    with storage.connection() as conn:
        conn.execute(
            "DELETE FROM v1_session_events WHERE session_id IN "
            "(SELECT id FROM v1_support_sessions WHERE participant_id = %s)",
            (participant_id,),
        )
        conn.execute("DELETE FROM v1_support_sessions WHERE participant_id = %s", (participant_id,))
        conn.execute(
            "DELETE FROM v1_telemetry WHERE device_id IN "
            "(SELECT id FROM v1_devices WHERE participant_id = %s)",
            (participant_id,),
        )
        conn.execute("DELETE FROM v1_tokens WHERE participant_id = %s", (participant_id,))
        conn.execute("DELETE FROM v1_devices WHERE participant_id = %s", (participant_id,))
        conn.execute("DELETE FROM v1_pairing_codes WHERE participant_id = %s", (participant_id,))
        conn.execute("DELETE FROM v1_participants WHERE id = %s", (participant_id,))


def _clear_signaling() -> None:
    manager._conns.clear()


def test_end_to_end_synthetic_flow(pg):
    _clear_signaling()
    client = TestClient(main.app)

    pair = client.post("/api/v1/pair")
    assert pair.status_code == 201
    pairing = pair.json()
    participant_id = pairing["participant_id"]
    web_token = pairing["web_token"]
    web_headers = {"Authorization": f"Bearer {web_token}"}

    try:
        claim = client.post("/api/v1/pair/claim", json={"code": pairing["code"]})
        assert claim.status_code == 200
        claimed = claim.json()
        device_id = claimed["device_id"]
        device_token = claimed["device_token"]
        device_headers = {"Authorization": f"Bearer {device_token}"}

        # Device ingests a telemetry snapshot.
        snapshot = client.post(
            "/api/v1/devices/me/snapshot",
            headers=device_headers,
            json={"battery_percent": 80, "charging": True, "network": "wifi"},
        )
        assert snapshot.status_code == 201

        # Session lifecycle: draft -> awaiting_consent -> connecting -> active.
        created = client.post(
            "/api/v1/devices/me/support-sessions",
            headers=device_headers,
            json={"mode": "screen"},
        )
        assert created.status_code == 201
        session_id = created.json()["id"]
        assert created.json()["state"] == "draft"

        assert client.post(
            f"/api/v1/support-sessions/{session_id}/confirm", headers=device_headers
        ).json()["state"] == "awaiting_consent"
        assert client.post(
            f"/api/v1/support-sessions/{session_id}/connect", headers=device_headers
        ).json()["state"] == "connecting"
        assert client.post(
            f"/api/v1/support-sessions/{session_id}/activate", headers=device_headers
        ).json()["state"] == "active"

        # WebSocket signaling: device authenticates via header, web via subprotocol.
        signal_url = f"/api/v1/support-sessions/{session_id}/signal"
        with client.websocket_connect(signal_url, headers=device_headers) as device:
            with client.websocket_connect(signal_url, subprotocols=[web_token]) as web:
                device.send_json({"type": "offer", "sdp": "synthetic-offer"})
                assert web.receive_json() == {"type": "offer", "sdp": "synthetic-offer"}
                device.send_json({"type": "ice", "candidate": "candidate-1"})
                assert web.receive_json() == {"type": "ice", "candidate": "candidate-1"}
                device.send_json({"type": "text", "data": "hello web"})
                assert web.receive_json() == {"type": "text", "data": "hello web"}
                web.send_json({"type": "answer", "sdp": "synthetic-answer"})
                assert device.receive_json() == {"type": "answer", "sdp": "synthetic-answer"}
                # Graceful leave: device sends bye; session must stay active.
                device.send_json({"type": "bye"})
                assert web.receive_json() == {"type": "bye"}

        # Web panel reads the active session and fresh telemetry.
        diagnostics = client.get("/api/v1/diagnostics", headers=web_headers)
        assert diagnostics.status_code == 200
        data = diagnostics.json()

        assert len(data["devices"]) == 1
        device_row = data["devices"][0]
        assert device_row["id"] == device_id
        assert device_row["online"] is True
        assert device_row["latest_snapshot"] is not None
        assert device_row["latest_snapshot"]["battery_percent"] == 80
        assert device_row["active_session"] is not None
        assert device_row["active_session"]["state"] == "active"
        assert device_row["active_session"]["mode"] == "screen"

        kinds = [event["kind"] for event in data["events"]]
        assert "confirm" in kinds
        assert "connect" in kinds
        assert "activate" in kinds
        assert "end" not in kinds
        assert "disconnect" not in kinds
        assert "text" not in kinds  # synthetic text is relayed, never persisted

        # Web ends the session.
        ended = client.post(
            f"/api/v1/support-sessions/{session_id}/end",
            headers=web_headers,
            json={"reason": "user_stopped"},
        )
        assert ended.status_code == 200
        assert ended.json()["state"] == "ended"

        # An ended session is no longer "active", and the end is recorded.
        diagnostics_after = client.get("/api/v1/diagnostics", headers=web_headers)
        assert diagnostics_after.status_code == 200
        data_after = diagnostics_after.json()
        assert data_after["devices"][0]["active_session"] is None
        kinds_after = [event["kind"] for event in data_after["events"]]
        assert "end" in kinds_after
    finally:
        _cleanup_participant(participant_id)


def test_foreign_token_isolation(pg):
    _clear_signaling()
    client = TestClient(main.app)

    participant_ids = []
    try:
        # Participant A: pair, claim, and an active session.
        pair_a = client.post("/api/v1/pair").json()
        participant_ids.append(pair_a["participant_id"])
        claim_a = client.post("/api/v1/pair/claim", json={"code": pair_a["code"]}).json()
        a_headers = {"Authorization": f"Bearer {claim_a['device_token']}"}
        session_id = client.post(
            "/api/v1/devices/me/support-sessions", headers=a_headers, json={"mode": "screen"}
        ).json()["id"]
        client.post(f"/api/v1/support-sessions/{session_id}/confirm", headers=a_headers)
        client.post(f"/api/v1/support-sessions/{session_id}/connect", headers=a_headers)
        client.post(f"/api/v1/support-sessions/{session_id}/activate", headers=a_headers)

        # Participant B: a separate pairing with its own web token.
        pair_b = client.post("/api/v1/pair").json()
        participant_ids.append(pair_b["participant_id"])
        b_web_headers = {"Authorization": f"Bearer {pair_b['web_token']}"}

        # B sees none of A's devices.
        b_diagnostics = client.get("/api/v1/diagnostics", headers=b_web_headers)
        assert b_diagnostics.status_code == 200
        assert b_diagnostics.json()["devices"] == []

        # B's web token cannot end A's session.
        assert client.post(
            f"/api/v1/support-sessions/{session_id}/end",
            headers=b_web_headers,
            json={"reason": "user_stopped"},
        ).status_code == 404

        # B's device token sees no snapshot of its own.
        claim_b = client.post("/api/v1/pair/claim", json={"code": pair_b["code"]}).json()
        b_device_headers = {"Authorization": f"Bearer {claim_b['device_token']}"}
        assert client.get(
            "/api/v1/devices/me/snapshot/latest", headers=b_device_headers
        ).status_code == 404
    finally:
        for participant_id in participant_ids:
            _cleanup_participant(participant_id)
