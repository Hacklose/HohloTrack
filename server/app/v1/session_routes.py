"""v1 support-session lifecycle routes."""

from datetime import datetime, timezone
from typing import Optional
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.v1 import auth, sessions, storage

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


@router.post("/devices/me/support-sessions", status_code=201, response_model=SessionResponse)
def create_session(req: CreateSessionRequest, token: dict = Depends(auth.require_device)) -> SessionResponse:
    if req.mode not in sessions.MODES:
        raise HTTPException(422, "Invalid mode")
    row = storage.create_session(str(uuid4()), token["device_id"], token["participant_id"], req.mode)
    return SessionResponse(**row)


def _owned_session(session_id: str, token: dict) -> dict:
    session = storage.get_session(session_id)
    if session is None or session["device_id"] != token["device_id"]:
        raise HTTPException(404, "Session not found")
    return session


@router.post("/support-sessions/{session_id}/confirm", response_model=SessionResponse)
def confirm(session_id: str, token: dict = Depends(auth.require_device)) -> SessionResponse:
    session = _owned_session(session_id, token)
    try:
        next_state = sessions.transition(session["state"], "confirm")
    except ValueError:
        raise HTTPException(409, "Invalid state transition")
    return SessionResponse(**storage.update_session_state(session_id, next_state, confirmed_at=_now()))


@router.post("/support-sessions/{session_id}/connect", response_model=SessionResponse)
def connect(session_id: str, token: dict = Depends(auth.require_device)) -> SessionResponse:
    session = _owned_session(session_id, token)
    try:
        next_state = sessions.transition(session["state"], "connect")
    except ValueError:
        raise HTTPException(409, "Invalid state transition")
    return SessionResponse(**storage.update_session_state(session_id, next_state, connected_at=_now()))


@router.post("/support-sessions/{session_id}/activate", response_model=SessionResponse)
def activate(session_id: str, token: dict = Depends(auth.require_device)) -> SessionResponse:
    session = _owned_session(session_id, token)
    try:
        next_state = sessions.transition(session["state"], "activate")
    except ValueError:
        raise HTTPException(409, "Invalid state transition")
    return SessionResponse(**storage.update_session_state(session_id, next_state, activated_at=_now()))


@router.post("/support-sessions/{session_id}/end", response_model=SessionResponse)
def end_session(session_id: str, req: EndSessionRequest, token: dict = Depends(auth.require_token)) -> SessionResponse:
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
    return SessionResponse(**storage.update_session_state(session_id, "ended", ended_at=_now(), end_reason=req.reason))
