"""v1 product API: minimal secure pairing without registration."""

import asyncio
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.v1 import auth, pairing, storage
from app.v1.signaling import manager

router = APIRouter(prefix="/api/v1", tags=["v1"])

PAIRING_CODE_RETRY_ATTEMPTS = 10


class PairResponse(BaseModel):
    code: str
    participant_id: str
    web_token: str
    expires_at: datetime


class ClaimRequest(BaseModel):
    code: str


class ClaimResponse(BaseModel):
    device_id: str
    device_token: str


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _mint_pairing_code(participant_id: str, expires_at: datetime) -> str:
    for _ in range(PAIRING_CODE_RETRY_ATTEMPTS):
        code = pairing.generate_code()
        try:
            storage.create_pairing(participant_id, code, expires_at)
            return code
        except storage.PairingCodeCollision:
            continue
    raise HTTPException(503, "Could not allocate a unique pairing code")


@router.post("/pair", status_code=201, response_model=PairResponse)
def create_pair() -> PairResponse:
    participant_id = str(uuid4())
    expires_at = _now() + timedelta(seconds=pairing.CODE_TTL_SECONDS)
    storage.create_participant(participant_id)
    code = _mint_pairing_code(participant_id, expires_at)
    web_token = storage.issue_token(participant_id, "web")
    return PairResponse(
        code=code, participant_id=participant_id, web_token=web_token, expires_at=expires_at
    )


@router.post("/pair/claim", response_model=ClaimResponse)
def claim_pair(req: ClaimRequest) -> ClaimResponse:
    row = storage.find_pairing(req.code)
    if row is None:
        raise HTTPException(404, "Unknown pairing code")
    if row.get("locked_until") is not None and _now() < row["locked_until"]:
        raise HTTPException(429, "Too many failed attempts")
    if row["claimed_at"] is not None or _now() > row["expires_at"]:
        if storage.record_failed_attempt(req.code) >= pairing.MAX_FAILED_ATTEMPTS:
            raise HTTPException(429, "Too many failed attempts")
        raise HTTPException(409, "Pairing code no longer valid")
    device_id = str(uuid4())
    participant_id = storage.claim_pairing(req.code, device_id)
    if participant_id is None:
        # find_pairing saw a valid row but the atomic gate lost: concurrent claim.
        raise HTTPException(409, "Pairing code no longer valid")
    storage.create_device(device_id, participant_id, "Android")
    device_token = storage.issue_token(participant_id, "device", device_id=device_id)
    return ClaimResponse(device_id=device_id, device_token=device_token)


@router.post("/tokens/revoke", status_code=204)
async def revoke_token(token: dict = Depends(auth.require_token)) -> None:
    """Revoke the presented token and proactively close any live socket using it."""
    await asyncio.to_thread(storage.revoke_token, token["token"])
    await manager.close_token(token["token"])
