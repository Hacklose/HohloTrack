"""v1 support-session lifecycle routes."""

from datetime import datetime, timezone
from typing import Optional
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.v1 import auth, channel, sessions, storage

router = APIRouter(prefix="/api/v1", tags=["v1-sessions"])


class CreateSessionRequest(BaseModel):
    mode: str


class EndSessionRequest(BaseModel):
    reason: str


class SessionResponse(BaseModel):
    id: str
    device_id: str
    participant_id: str
    mode: str
    state: str
    created_at: datetime
    confirmed_at: Optional[datetime] = None
    connected_at: Optional[datetime] = None
    activated_at: Optional[datetime] = None
    ended_at: Optional[datetime] = None
    end_reason: Optional[str] = None


def _now() -> datetime:
    return datetime.now(timezone.utc)


@router.get("/support-sessions", response_model=list[SessionResponse])
def list_sessions(token: dict = Depends(auth.require_web)) -> list[dict]:
    """All non-ended support sessions for the panel's participant (camera+mic run
    concurrently, so the panel needs every live session, not just the first)."""
    rows = storage.list_sessions(token["participant_id"])
    return [row for row in rows if row["state"] != "ended"]


@router.post("/devices/me/support-sessions", status_code=201, response_model=SessionResponse)
async def create_session(req: CreateSessionRequest, token: dict = Depends(auth.require_token)) -> SessionResponse:
    if req.mode not in sessions.MODES:
        raise HTTPException(422, "Invalid mode")
    device_id = token.get("device_id")
    if device_id is None:
        # A web token owns its participant's devices, not one device: take the first.
        owned = storage.list_devices(token["participant_id"])
        if not owned:
            raise HTTPException(409, "Participant has no paired device")
        device_id = owned[0]["id"]
    row = storage.create_session(str(uuid4()), device_id, token["participant_id"], req.mode)
    if row is None:
        raise HTTPException(409, f"Device already has an active {req.mode} session")
    # Tell the device's persistent channel to join this session by its id.
    await channel.manager.push(
        device_id, "device", {"type": "session", "id": row["id"], "mode": row["mode"]},
    )
    import logging
    logging.getLogger("uvicorn.error").info(
        "pushed session %s (%s) to device %s (device channel present: %s)",
        row["id"], row["mode"], device_id, channel.manager.has_kind(device_id, "device"),
    )
    if req.mode in sessions.DATA_MODES:
        # Data modes are answered by a single channel snapshot and have no consent/
        # connect/activate lifecycle; close the row immediately so a later request
        # of the same mode is not blocked by a lingering "draft" session.
        row = storage.end_session_if_active(row["id"], "completed") or row
    return SessionResponse(**row)


def _owned_session(session_id: str, token: dict) -> dict:
    session = storage.get_session(session_id)
    if session is None or session["device_id"] != token["device_id"]:
        raise HTTPException(404, "Session not found")
    return session


def _transition(session_id: str, event: str, session: dict, **fields) -> dict:
    try:
        next_state = sessions.transition(session["state"], event)
    except ValueError:
        raise HTTPException(409, "Invalid state transition")
    row = storage.transition_session(session_id, session["state"], next_state, **fields)
    if row is None:
        raise HTTPException(409, "Concurrent state transition")
    storage.record_event(session_id, event, {"from": session["state"], "to": next_state})
    return row


@router.post("/support-sessions/{session_id}/confirm", response_model=SessionResponse)
def confirm(session_id: str, token: dict = Depends(auth.require_device)) -> SessionResponse:
    session = _owned_session(session_id, token)
    return SessionResponse(**_transition(session_id, "confirm", session, confirmed_at=_now()))


@router.post("/support-sessions/{session_id}/connect", response_model=SessionResponse)
def connect(session_id: str, token: dict = Depends(auth.require_device)) -> SessionResponse:
    session = _owned_session(session_id, token)
    return SessionResponse(**_transition(session_id, "connect", session, connected_at=_now()))


@router.post("/support-sessions/{session_id}/activate", response_model=SessionResponse)
def activate(session_id: str, token: dict = Depends(auth.require_device)) -> SessionResponse:
    session = _owned_session(session_id, token)
    return SessionResponse(**_transition(session_id, "activate", session, activated_at=_now()))


@router.post("/support-sessions/{session_id}/end", response_model=SessionResponse)
async def end_session(session_id: str, req: EndSessionRequest, token: dict = Depends(auth.require_token)) -> SessionResponse:
    if req.reason not in sessions.END_REASONS:
        raise HTTPException(422, "Invalid end reason")
    session = storage.get_session(session_id)
    if session is None:
        raise HTTPException(404, "Session not found")
    if token.get("kind") == "device":
        if session["device_id"] != token["device_id"]:
            raise HTTPException(404, "Session not found")
    elif session["participant_id"] != token["participant_id"]:
        raise HTTPException(404, "Session not found")
    if session["state"] == "ended":
        return SessionResponse(**session)
    row = storage.end_session_if_active(session_id, req.reason)
    if row is None:
        row = storage.get_session(session_id)
        if row is None:
            raise HTTPException(404, "Session not found")
    else:
        storage.record_event(session_id, "end", {"reason": req.reason})
        # Tell the device to tear down its peer now. This is defense-in-depth: the
        # signaling relay already forwards a "bye"/socket-close, but if that is lost
        # (or the panel ended via REST before the receiver closed) the device would
        # otherwise stay "active" and block every new session until TTL expiry.
        await channel.manager.push(
            session["device_id"], "device",
            {"type": "sessionEnded", "id": session_id, "reason": req.reason},
        )
    return SessionResponse(**row)
