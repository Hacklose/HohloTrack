"""In-memory WebSocket signaling relay for support sessions."""

import asyncio

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.database import DatabaseUnavailable
from app.v1 import storage

router = APIRouter(prefix="/api/v1", tags=["v1-signaling"])

ALLOWED = frozenset({"offer", "answer", "ice", "bye", "text"})


class ConnectionManager:
    """Tracks live signal connections per session and relays between them."""

    def __init__(self):
        self._conns = {}

    async def connect(self, session_id: str, ws: WebSocket) -> None:
        self._conns.setdefault(session_id, []).append(ws)

    def disconnect(self, session_id: str, ws: WebSocket) -> None:
        bucket = self._conns.get(session_id)
        if bucket and ws in bucket:
            bucket.remove(ws)
            if not bucket:
                del self._conns[session_id]

    def _others(self, session_id: str, ws: WebSocket):
        return [o for o in self._conns.get(session_id, []) if o is not ws]

    async def broadcast_to_others(self, session_id: str, ws: WebSocket, message: dict) -> None:
        for other in self._others(session_id, ws):
            await other.send_json(message)

    async def close_others(self, session_id: str, ws: WebSocket) -> None:
        for other in self._others(session_id, ws):
            await other.close()


manager = ConnectionManager()


def _end_and_log_disconnect(session_id: str) -> None:
    """Non-fatal DB work for an unclean disconnect (runs in a worker thread).

    Runs off the event loop so a down database can never block or crash the
    relay; each storage call is individually non-fatal on a DB outage.
    """
    try:
        storage.end_session_if_active(session_id, "connection_lost")
    except DatabaseUnavailable:
        pass
    try:
        storage.record_event(session_id, "disconnect", {"reason": "connection_lost"})
    except DatabaseUnavailable:
        pass


@router.websocket("/support-sessions/{session_id}/signal")
async def signal(websocket: WebSocket, session_id: str) -> None:
    token = websocket.query_params.get("token")
    row = storage.find_token(token) if token else None
    if row is None or row.get("revoked_at") is not None:
        await websocket.close(code=4001)
        return
    session = storage.get_session(session_id)
    if session is None or session.get("state") == "ended":
        await websocket.close(code=4004)
        return
    if row.get("kind") == "device":
        if session.get("device_id") != row.get("device_id"):
            await websocket.close(code=4004)
            return
    elif session.get("participant_id") != row.get("participant_id"):
        await websocket.close(code=4004)
        return

    await websocket.accept()
    await manager.connect(session_id, websocket)
    if row.get("kind") == "device":
        storage.touch_device(row["device_id"])
    normal_close = False
    try:
        while True:
            message = await websocket.receive_json()
            if message.get("type") not in ALLOWED:
                continue
            await manager.broadcast_to_others(session_id, websocket, message)
            if message.get("type") == "bye":
                normal_close = True
                break
    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect(session_id, websocket)
        await manager.close_others(session_id, websocket)
        if not normal_close:
            await asyncio.to_thread(_end_and_log_disconnect, session_id)
