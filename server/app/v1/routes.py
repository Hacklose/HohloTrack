"""v1 product API: minimal secure pairing without registration."""

from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.v1 import pairing, storage

router = APIRouter(prefix="/api/v1", tags=["v1"])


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


@router.post("/pair", status_code=201, response_model=PairResponse)
def create_pair() -> PairResponse:
    participant_id = str(uuid4())
    code = pairing.generate_code()
    expires_at = _now() + timedelta(seconds=pairing.CODE_TTL_SECONDS)
    storage.create_participant(participant_id)
    storage.create_pairing(participant_id, code, expires_at)
    web_token = storage.issue_token(participant_id, "web")
    return PairResponse(
        code=code, participant_id=participant_id, web_token=web_token, expires_at=expires_at
    )


@router.post("/pair/claim", response_model=ClaimResponse)
def claim_pair(req: ClaimRequest) -> ClaimResponse:
    row = storage.find_pairing(req.code)
    if row is None:
        raise HTTPException(404, "Unknown pairing code")
    if row["claimed_at"] is not None or _now() > row["expires_at"]:
        raise HTTPException(409, "Pairing code no longer valid")
    device_id = str(uuid4())
    storage.create_device(device_id, row["participant_id"], "Android")
    storage.mark_pairing_claimed(req.code, device_id)
    device_token = storage.issue_token(row["participant_id"], "device", device_id=device_id)
    return ClaimResponse(device_id=device_id, device_token=device_token)
