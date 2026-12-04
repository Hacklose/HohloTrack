"""In-memory WebSocket signaling relay for support sessions."""

import asyncio
from dataclasses import dataclass

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.database import DatabaseUnavailable
from app.v1 import storage

router = APIRouter(prefix="/api/v1", tags=["v1-signaling"])

ALLOWED = frozenset({"offer", "answer", "ice", "bye", "text"})


@dataclass
class Connection:
    kind: str
    token: str
    ws: WebSocket
    server_closed: bool = False


class ConnectionManager:
    """Tracks live signal connections per session and relays between them."""

    def __init__(self):
        self._conns = {}

    def connect(self, session_id: str, kind: str, token: str, ws: WebSocket) -> Connection:
        conn = Connection(kind, token, ws)
        self._conns.setdefault(session_id, []).append(conn)
        return conn

    def disconnect(self, session_id: str, ws: WebSocket) -> None:
        bucket = self._conns.get(session_id)
        if bucket:
            remaining = [c for c in bucket if c.ws is not ws]
            if len(remaining) != len(bucket):
                bucket[:] = remaining
                if not bucket:
                    del self._conns[session_id]

    def has_kind(self, session_id: str, kind: str) -> bool:
        return any(c.kind == kind for c in self._conns.get(session_id, []))

    def _others(self, session_id: str, ws: WebSocket):
        return [c for c in self._conns.get(session_id, []) if c.ws is not ws]

    async def broadcast_to_others(self, session_id: str, ws: WebSocket, message: dict) -> None:
        for c in self._others(session_id, ws):
            await c.ws.send_json(message)

    async def close_others(self, session_id: str, ws: WebSocket) -> None:
        for c in self._others(session_id, ws):
            c.server_closed = True
            await c.ws.close()

    async def close_token(self, token: str) -> None:
        for bucket in list(self._conns.values()):
            for c in list(bucket):
                if c.token == token:
                    await c.ws.close()


manager = ConnectionManager()


def _extract_token(websocket: WebSocket) -> tuple[str | None, bool]:
    """Return (token, from_subprotocol) from the Authorization header or WS subprotocol."""
    authorization = websocket.headers.get("authorization")
    if authorization:
        scheme, _, token = authorization.partition(" ")
        if scheme == "Bearer" and token:
            return token, False
    subprotocol = websocket.headers.get("sec-websocket-protocol")
    if subprotocol:
        return subprotocol, True
    return None, False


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
    token, from_subprotocol = _extract_token(websocket)
    if token is None:
        await websocket.close(code=4001)
        return
    row = storage.find_token(token)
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

    kind = row["kind"]
    if manager.has_kind(session_id, kind):
        await websocket.close(code=4002)
        return

    # Register before accept: has_kind + connect are synchronous, so no event-loop
    # yield separates them. This closes the TOCTOU race where two concurrent
    # connects of the same kind could both pass has_kind before either registered.
    conn = manager.connect(session_id, kind, token, websocket)
    try:
        if from_subprotocol:
            await websocket.accept(subprotocol=token)
        else:
            await websocket.accept()
    except Exception:
        manager.disconnect(session_id, websocket)
        raise
    if kind == "device":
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
        if not normal_close and not conn.server_closed:
            await asyncio.to_thread(_end_and_log_disconnect, session_id)
