"""One-shot file relay for the self-hosted panel.

The device uploads a file's bytes to ``POST /api/v1/files/{id}`` (device token),
then tells the panel where to fetch it over the pairing channel. The panel pulls
it from ``GET /api/v1/files/{id}`` (web token). Files are staged on the local
disk under the OS temp dir and expire after a short TTL; nothing is stored in
Postgres and nothing is indexed or shared.
"""

import os
import tempfile
import time
import urllib.parse
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse

from app.v1 import storage
from app.v1.auth import require_device, require_web

router = APIRouter(prefix="/api/v1", tags=["v1-files"])

_TTL_SECONDS = 600
_MAX_TOTAL_BYTES = 512 * 1024 * 1024  # 512 MiB hard cap for all staged files combined.

# file_id -> {path, name, mime, size, device_id, expires_at}
_STORE: dict[str, dict] = {}
_TOTAL_BYTES = 0


def _drop(file_id: str) -> None:
    global _TOTAL_BYTES
    meta = _STORE.pop(file_id, None)
    if meta is None:
        return
    _TOTAL_BYTES -= meta["size"]
    try:
        os.unlink(meta["path"])
    except OSError:
        pass


def _sweep(now: float) -> None:
    for file_id in [f for f, m in _STORE.items() if m["expires_at"] < now]:
        _drop(file_id)


@router.post("/files/{file_id}")
async def upload_file(file_id: str, request: Request, token: dict = Depends(require_device)) -> dict:
    """Device uploads raw bytes; name/mime travel in headers (URL-encoded name)."""
    global _TOTAL_BYTES
    name = urllib.parse.unquote(request.headers.get("x-file-name", "file"))
    mime = request.headers.get("x-file-mime", "application/octet-stream")
    fd, path = tempfile.mkstemp(prefix="companion-file-", suffix=".bin")
    size = 0
    try:
        with os.fdopen(fd, "wb") as out:
            async for chunk in request.stream():
                size += len(chunk)
                if _TOTAL_BYTES + size > _MAX_TOTAL_BYTES:
                    raise HTTPException(413, "file too large")
                out.write(chunk)
        _sweep(time.time())
        _STORE[file_id] = {
            "path": path,
            "name": name,
            "mime": mime,
            "size": size,
            "device_id": token["device_id"],
            "expires_at": time.time() + _TTL_SECONDS,
        }
        _TOTAL_BYTES += size
        return {"ok": True, "file_id": file_id, "size": size}
    except BaseException:
        try:
            os.unlink(path)
        except OSError:
            pass
        raise


@router.get("/files/{file_id}")
async def download_file(file_id: str, token: dict = Depends(require_web)) -> FileResponse:
    """Web downloads a staged file; only the participant who owns the device may read it."""
    meta = _STORE.get(file_id)
    if meta is None:
        raise HTTPException(404, "file not found or expired")
    owned = storage.list_devices(token["participant_id"])
    if not any(d["id"] == meta["device_id"] for d in owned):
        raise HTTPException(403, "not your file")
    return FileResponse(meta["path"], media_type=meta["mime"], filename=meta["name"])
