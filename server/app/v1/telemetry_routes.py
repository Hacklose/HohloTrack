"""v1 telemetry: device snapshot ingest and read."""

from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.v1 import auth, storage, telemetry

router = APIRouter(prefix="/api/v1", tags=["v1-telemetry"])


class SnapshotRequest(BaseModel):
    battery_percent: int = Field(ge=0, le=100)
    charging: Optional[bool] = None
    network: str
    screen_w: int = Field(1080, ge=1)
    screen_h: int = Field(2400, ge=1)


class SnapshotResponse(BaseModel):
    id: str
    battery_percent: int
    charging: Optional[bool]
    network: str
    collected_at: datetime
    screen_w: int
    screen_h: int


class DeviceResponse(BaseModel):
    id: str
    label: str
    last_seen_at: Optional[datetime] = None


@router.post("/devices/me/snapshot", status_code=201, response_model=SnapshotResponse)
def post_snapshot(req: SnapshotRequest, token: dict = Depends(auth.require_device)) -> SnapshotResponse:
    if req.network not in telemetry.NETWORKS:
        raise HTTPException(422, "Invalid network")
    row = storage.save_telemetry(
        token["device_id"], req.battery_percent, req.charging, req.network,
        datetime.now(timezone.utc), req.screen_w, req.screen_h,
    )
    return SnapshotResponse(**row)


@router.get("/devices/me/snapshot/latest", response_model=SnapshotResponse)
def get_latest_snapshot(token: dict = Depends(auth.require_device)) -> SnapshotResponse:
    row = storage.latest_telemetry(token["device_id"])
    if row is None:
        raise HTTPException(404, "No snapshot")
    return SnapshotResponse(**row)


@router.get("/devices/me", response_model=list[DeviceResponse])
def list_my_devices(token: dict = Depends(auth.require_web)) -> list[DeviceResponse]:
    return [DeviceResponse(**d) for d in storage.list_devices(token["participant_id"])]
