"""Persistent device ⇄ web channel relay (lives outside support sessions)."""

import logging
from dataclasses import dataclass

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.v1 import storage

_log = logging.getLogger("uvicorn.error")

router = APIRouter(prefix="/api/v1", tags=["v1-channel"])

CHANNEL_TYPES = frozenset({
    "screenshot", "notify", "click", "longpress", "scroll", "swipe", "type",
    "global", "session", "sessionEnded", "text", "clipboard", "location", "files",
    "sms", "contacts", "calllog", "record", "recordDone", "history",
    "fileGet", "fileReady", "switchCamera",
})


@dataclass
class Connection:
    kind: str
    token: str
    ws: WebSocket
    server_closed: bool = False


class ChannelManager:
    """One live connection per (device, kind); relays each kind to the other."""

    def __init__(self):
        self._slots: dict[str, dict[str, Connection]] = {}

    def connect(self, device_id: str, kind: str, token: str, ws: WebSocket) -> Connection:
        bucket = self._slots.setdefault(device_id, {})
        conn = Connection(kind, token, ws)
        bucket[kind] = conn
        return conn

    def disconnect(self, device_id: str, kind: str, ws: WebSocket) -> None:
        bucket = self._slots.get(device_id)
        slot = bucket.get(kind) if bucket is not None else None
        if slot is not None and slot.ws is ws:
            del bucket[kind]
            if not bucket:
                del self._slots[device_id]

    def has_kind(self, device_id: str, kind: str) -> bool:
        return kind in self._slots.get(device_id, {})

    def other(self, device_id: str, ws: WebSocket) -> Connection | None:
        for conn in self._slots.get(device_id, {}).values():
            if conn.ws is not ws:
                return conn
        return None

    async def relay(self, device_id: str, ws: WebSocket, message: dict) -> None:
        target = self.other(device_id, ws)
        if target is not None:
            await target.ws.send_json(message)

    async def push(self, device_id: str, kind: str, message: dict) -> None:
        conn = self._slots.get(device_id, {}).get(kind)
        if conn is not None:
            await conn.ws.send_json(message)

    async def evict(self, device_id: str, kind: str) -> None:
        conn = self._slots.get(device_id, {}).get(kind)
        if conn is not None:
            conn.server_closed = True
            await conn.ws.close()

    async def close_token(self, token: str) -> None:
        for bucket in self._slots.values():
            for conn in list(bucket.values()):
                if conn.token == token:
                    await conn.ws.close()


manager = ChannelManager()


def _extract_token(websocket: WebSocket) -> tuple[str | None, bool]:
    """Return (token, from_subprotocol) from Authorization header or WS subprotocol."""
    authorization = websocket.headers.get("authorization")
    if authorization:
        scheme, _, token = authorization.partition(" ")
        if scheme == "Bearer" and token:
            return token, False
    subprotocol = websocket.headers.get("sec-websocket-protocol")
    if subprotocol:
        return subprotocol, True
    return None, False


async def _serve(
    websocket: WebSocket, device_id: str, kind: str, token: str, from_subprotocol: bool,
) -> None:
    if manager.has_kind(device_id, kind):
        # The newest client of a kind wins: the previous one is closed.
        await manager.evict(device_id, kind)
    conn = manager.connect(device_id, kind, token, websocket)
    _log.info("channel %s connected for device %s", kind, device_id)
    try:
        if from_subprotocol:
            await websocket.accept(subprotocol=token)
        else:
            await websocket.accept()
    except Exception:
        manager.disconnect(device_id, kind, websocket)
        raise
    if kind == "device":
        storage.touch_device(device_id)
    normal_close = False
    try:
        while True:
            message = await websocket.receive_json()
            mtype = message.get("type")
            if mtype not in CHANNEL_TYPES:
                continue
            _log.info(
                "channel relay %s -> %s (device %s) type=%s",
                kind,
                "web" if kind == "device" else "device",
                device_id[:8],
                mtype,
            )
            await manager.relay(device_id, websocket, message)
            if mtype == "bye":
                normal_close = True
                break
    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect(device_id, kind, websocket)
        _log.info(
            "channel %s disconnected for device %s (normal=%s server_closed=%s)",
            kind, device_id, normal_close, conn.server_closed,
        )
        # Do NOT cascade-close the peer here. Closing the web side when the device
        # dropped (and vice versa) turned a single device-channel flap into a
        # mutual device<->web reconnect loop: each drop forced the other side to
        # reconnect, which re-triggered the first side's drop. Each side reconnects
        # independently, and session pushes already check has_kind() before
        # relaying, so an absent peer is handled without tearing the other down.


@router.websocket("/devices/me/channelsignal")
async def device_channel(websocket: WebSocket) -> None:
    token, from_subprotocol = _extract_token(websocket)
    if token is None:
        await websocket.close(code=4001)
        return
    row = storage.find_token(token)
    if row is None or row.get("revoked_at") is not None:
        await websocket.close(code=4001)
        return
    if row.get("kind") != "device":
        await websocket.close(code=4004)
        return
    await _serve(
        websocket, row["device_id"], "device", token, from_subprotocol,
    )


@router.websocket("/channelsignal")
async def web_channel(websocket: WebSocket) -> None:
    token, from_subprotocol = _extract_token(websocket)
    if token is None:
        await websocket.close(code=4001)
        return
    row = storage.find_token(token)
    if row is None or row.get("revoked_at") is not None:
        await websocket.close(code=4001)
        return
    if row.get("kind") != "web":
        await websocket.close(code=4004)
        return
    owned = storage.list_devices(row["participant_id"])
    if not owned:
        await websocket.close(code=4004)
        return
    await _serve(websocket, owned[0]["id"], "web", token, from_subprotocol)
