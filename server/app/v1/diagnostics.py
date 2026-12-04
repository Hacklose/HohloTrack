"""v1 diagnostics summary for the web panel."""

from typing import Any, Optional

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.v1 import auth, storage

router = APIRouter(prefix="/api/v1", tags=["v1-diagnostics"])


@router.get("/diagnostics")
def diagnostics(token: dict = Depends(auth.require_web)) -> dict[str, Any]:
    participant_id = token["participant_id"]
    devices = storage.list_devices(participant_id)
    sessions = storage.list_sessions(participant_id)

    device_rows = []
    for d in devices:
        snapshot = storage.latest_telemetry(d["id"])
        active = next(
            (s for s in sessions if s["device_id"] == d["id"] and s["state"] != "ended"), None
        )
        device_rows.append({
            "id": d["id"],
            "label": d["label"],
            "last_seen_at": d.get("last_seen_at"),
            "latest_snapshot": snapshot,
            "active_session": active,
        })

    events = []
    for s in sessions:
        events.extend(storage.list_events(s["id"]))

    return {"devices": device_rows, "events": events}
