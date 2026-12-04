"""v1 diagnostics summary for the web panel."""

from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.v1 import auth, sessions, storage

router = APIRouter(prefix="/api/v1", tags=["v1-diagnostics"])

# A device is "online" when its freshest activity anchor is within this window.
# Invariant: ONLINE_TTL_SECONDS must be >= 2x the Android SnapshotSender intervalMs (30s), so a live device never flickers offline due to post latency.
ONLINE_TTL_SECONDS = 60


def _is_online(last_seen_at, collected_at) -> bool:
    """Freshness check on the newest available anchor (last_seen_at first).

    Postgres returns timezone-aware datetimes; mocked fixtures may return
    naive ones. Naive datetimes are treated as UTC so both compare safely.
    A future timestamp (modest clock skew) counts as fresh.
    """
    anchor = last_seen_at if last_seen_at is not None else collected_at
    if anchor is None:
        return False
    if anchor.tzinfo is None:
        anchor = anchor.replace(tzinfo=timezone.utc)
    else:
        anchor = anchor.astimezone(timezone.utc)
    return (datetime.now(timezone.utc) - anchor).total_seconds() <= ONLINE_TTL_SECONDS


@router.get("/diagnostics")
def diagnostics(token: dict = Depends(auth.require_web)) -> dict[str, Any]:
    participant_id = token["participant_id"]
    devices = storage.list_devices(participant_id)
    session_rows = storage.list_sessions(participant_id)

    device_rows = []
    for d in devices:
        snapshot = storage.latest_telemetry(d["id"])
        active = next(
            (s for s in session_rows if s["device_id"] == d["id"] and s["state"] in sessions.ACTIVE_STATES),
            None,
        )
        device_rows.append({
            "id": d["id"],
            "label": d["label"],
            "last_seen_at": d.get("last_seen_at"),
            "online": _is_online(d.get("last_seen_at"), snapshot["collected_at"] if snapshot else None),
            "latest_snapshot": snapshot,
            "active_session": active,
        })

    events = []
    for s in session_rows:
        events.extend(storage.list_events(s["id"]))

    return {"devices": device_rows, "events": events}
